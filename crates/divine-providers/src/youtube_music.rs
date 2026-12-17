//! YouTube Music provider using InnerTube (WEB_REMIX browse/search + IOS player).

use crate::Provider;
use anyhow::{anyhow, bail, Result};
use divine_core::auth::{AuthState, AuthStore};
use divine_core::models::{Playlist, Track, TrackSource};
use reqwest::blocking::Client;
use reqwest::header::{HeaderMap, HeaderValue, AUTHORIZATION, CONTENT_TYPE, COOKIE, USER_AGENT};
use serde_json::{json, Value};
use sha1::{Digest, Sha1};
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};

const WEB_UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";
const WEB_CLIENT_NAME: &str = "67";
const WEB_CLIENT_VERSION: &str = "1.20260707.12.00";
const WEB_ORIGIN: &str = "https://music.youtube.com";
const WEB_USER_AGENT_TV: &str = WEB_UA;

const IOS_UA: &str =
    "com.google.ios.youtube/20.11.6 (iPhone10,4; U; CPU iOS 16_7_7 like Mac OS X)";
const IOS_CLIENT_NAME: &str = "5";
const IOS_CLIENT_VERSION: &str = "20.11.6";

const SEARCH_PARAMS: &str = "EgWKAQIIAWoKEAkQBRAKEAMQBA%3D%3D";

#[derive(Debug, Clone)]
pub struct YouTubeMusic {
    auth: Arc<AuthStore>,
    http: Client,
}

#[derive(Debug, Clone)]
pub struct YtAccount {
    pub name: String,
    pub thumbnail: Option<String>,
}

fn hex_sha1(input: &str) -> String {
    let mut hasher = Sha1::new();
    hasher.update(input.as_bytes());
    hasher
        .finalize()
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

fn cookie_value(cookies: &str, name: &str) -> Option<String> {
    cookies
        .split(';')
        .filter_map(|part| {
            let mut kv = part.trim().splitn(2, '=');
            let k = kv.next()?.trim();
            let v = kv.next()?.trim();
            if k == name && !v.is_empty() {
                Some(v.to_string())
            } else {
                None
            }
        })
        .last()
}

fn find_all<'a>(value: &'a Value, key: &str, out: &mut Vec<&'a Value>) {
    match value {
        Value::Object(map) => {
            if let Some(v) = map.get(key) {
                out.push(v);
            }
            for v in map.values() {
                find_all(v, key, out);
            }
        }
        Value::Array(arr) => {
            for v in arr {
                find_all(v, key, out);
            }
        }
        _ => {}
    }
}

fn find_first<'a>(value: &'a Value, key: &str) -> Option<&'a Value> {
    let mut out = Vec::new();
    find_all(value, key, &mut out);
    out.into_iter().next()
}

fn text_of(value: &Value) -> String {
    match value {
        Value::String(s) => s.clone(),
        Value::Object(map) => {
            if let Some(runs) = map.get("runs").and_then(|r| r.as_array()) {
                return runs
                    .iter()
                    .map(|run| run.get("text").and_then(|t| t.as_str()).unwrap_or(""))
                    .collect::<String>();
            }
            for key in ["simpleText", "text", "content", "transformedLabel"] {
                if let Some(s) = map.get(key).and_then(|v| v.as_str()) {
                    return s.to_string();
                }
            }
            String::new()
        }
        Value::Array(arr) => arr.iter().map(text_of).collect::<Vec<_>>().join(""),
        _ => String::new(),
    }
}

fn thumb_from(value: &Value) -> Option<String> {
    let candidates = [
        "/thumbnail/musicThumbnailRenderer/thumbnail/thumbnails",
        "/thumbnail/thumbnails",
        "/thumbnailRenderer/musicThumbnailRenderer/thumbnail/thumbnails",
        "/thumbnail/musicThumbnailViewModelRenderer/thumbnail/thumbnails",
        "/thumbnails",
    ];
    for path in candidates {
        if let Some(arr) = value.pointer(path).and_then(|v| v.as_array()) {
            if let Some(url) = arr
                .iter()
                .rev()
                .find_map(|t| t.get("url").and_then(|u| u.as_str()))
            {
                if !url.is_empty() {
                    // Prefer moderately sized thumbnails when a width is encoded in the URL.
                    let trimmed = url
                        .replace("w120-h120", "w544-h544")
                        .replace("w60-h60", "w544-h544");
                    return Some(trimmed);
                }
            }
        }
    }
    if let Some(s) = value.get("thumbnail").and_then(|t| t.as_str()) {
        if !s.is_empty() {
            return Some(s.to_string());
        }
    }
    None
}

fn find_first_video_id(value: &Value) -> Option<String> {
    let mut out = Vec::new();
    find_all(value, "watchEndpoint", &mut out);
    for endpoint in out {
        if let Some(id) = endpoint.get("videoId").and_then(|v| v.as_str()) {
            if !id.is_empty() {
                return Some(id.to_string());
            }
        }
    }
    None
}

fn parse_duration_text(text: &str) -> u32 {
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return 0;
    }
    let parts: Vec<&str> = trimmed.split(':').collect();
    if parts.len() > 3 || parts.iter().any(|p| !p.chars().all(|c| c.is_ascii_digit())) {
        return 0;
    }
    let mut seconds: u64 = 0;
    for p in parts {
        seconds = seconds * 60 + p.parse::<u64>().unwrap_or(0);
    }
    (seconds * 1000).min(u32::MAX as u64) as u32
}

fn is_duration_text(text: &str) -> bool {
    let t = text.trim();
    !t.is_empty()
        && t.contains(':')
        && t.chars().all(|c| c.is_ascii_digit() || c == ':')
}

fn is_year_like(text: &str) -> bool {
    let t = text.trim();
    t.len() == 4 && t.chars().all(|c| c.is_ascii_digit())
}

fn parse_responsive_item(item: &Value) -> Option<Track> {
    let columns = item.get("flexColumns")?.as_array()?;
    let mut col_texts: Vec<String> = Vec::new();
    for col in columns {
        let renderer = col.get("musicResponsiveListItemFlexColumnRenderer")?;
        col_texts.push(
            renderer
                .get("text")
                .map(text_of)
                .unwrap_or_default()
                .trim()
                .to_string(),
        );
    }
    let title = col_texts.first().cloned().unwrap_or_default();
    if title.is_empty() {
        return None;
    }
    let meta = col_texts.get(1).cloned().unwrap_or_default();

    let fixed_text = item
        .get("fixedColumns")
        .and_then(|f| f.as_array())
        .and_then(|cols| cols.last())
        .and_then(|c| c.get("musicResponsiveListItemFixedColumnRenderer"))
        .and_then(|r| r.get("text"))
        .map(text_of)
        .unwrap_or_default();

    let mut duration_ms = parse_duration_text(&fixed_text);
    let mut parts: Vec<String> = meta
        .split(" • ")
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();
    if duration_ms == 0 {
        if let Some(last) = parts.last() {
            if is_duration_text(last) {
                duration_ms = parse_duration_text(last);
                parts.pop();
            }
        }
    }
    let artist = parts.first().cloned().unwrap_or_default();
    let album = parts
        .iter()
        .skip(1)
        .filter(|p| !is_year_like(p) && !matches!(p.as_str(), "Single" | "EP" | "Album"))
        .cloned()
        .collect::<Vec<_>>()
        .join(" • ");

    let video_id = item
        .pointer("/playlistItemData/videoId")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string())
        .or_else(|| find_first_video_id(item))?;
    if video_id.is_empty() {
        return None;
    }

    Some(Track {
        id: format!("ytmusic:{video_id}"),
        title,
        artist,
        album,
        duration_ms,
        thumbnail: thumb_from(item),
        color: None,
        source: TrackSource::YouTubeMusic,
        stream_url: None,
    })
}

struct TwoRow {
    track: Option<Track>,
    playlist_raw_id: Option<String>,
    title: String,
    subtitle: String,
    thumbnail: Option<String>,
}

fn parse_two_row(item: &Value) -> Option<TwoRow> {
    let title = item.get("title").map(text_of).unwrap_or_default();
    if title.is_empty() {
        return None;
    }
    let subtitle = item.get("subtitle").map(text_of).unwrap_or_default();
    let thumbnail = thumb_from(item);

    let nav = item.get("navigationEndpoint");
    let watch_video = nav
        .and_then(|n| n.pointer("/watchEndpoint/videoId"))
        .and_then(|v| v.as_str())
        .map(|s| s.to_string())
        .or_else(|| find_first_video_id(item));
    let browse_id = nav
        .and_then(|n| n.pointer("/browseEndpoint/browseId"))
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());

    let mut playlist_raw_id = None;
    if let Some(bid) = &browse_id {
        if let Some(rest) = bid.strip_prefix("VL") {
            if !rest.is_empty() {
                playlist_raw_id = Some(rest.to_string());
            }
        } else if bid.starts_with("RD") {
            playlist_raw_id = Some(bid.clone());
        }
    }

    let track = if let Some(video_id) = watch_video.clone() {
        let artist = subtitle
            .split(" • ")
            .next()
            .unwrap_or("")
            .trim()
            .to_string();
        Some(Track {
            id: format!("ytmusic:{video_id}"),
            title: title.clone(),
            artist,
            album: String::new(),
            duration_ms: 0,
            thumbnail: thumbnail.clone(),
            color: None,
            source: TrackSource::YouTubeMusic,
            stream_url: None,
        })
    } else {
        None
    };

    Some(TwoRow {
        track,
        playlist_raw_id,
        title,
        subtitle,
        thumbnail,
    })
}

impl YouTubeMusic {
    pub fn new(auth: Arc<AuthStore>) -> Self {
        let http = Client::builder()
            .connect_timeout(std::time::Duration::from_secs(15))
            .timeout(std::time::Duration::from_secs(30))
            .build()
            .unwrap_or_else(|_| Client::new());
        Self { auth, http }
    }

    pub fn anonymous() -> Self {
        let path = std::env::temp_dir().join("divine-anon-auth.json");
        Self::new(Arc::new(AuthStore::open(path)))
    }

    fn web_context(snapshot: &AuthState) -> Value {
        let mut client = json!({
            "clientName": "WEB_REMIX",
            "clientVersion": WEB_CLIENT_VERSION,
            "hl": "en",
            "gl": "US",
        });
        if let Some(visitor) = &snapshot.youtube_visitor_data {
            if !visitor.is_empty() {
                client["visitorData"] = json!(visitor);
            }
        }
        json!({ "client": client })
    }

    fn apply_auth_headers(req: reqwest::blocking::RequestBuilder, snapshot: &AuthState) -> reqwest::blocking::RequestBuilder {
        let mut req = req;
        if let Some(cookies) = snapshot.youtube_cookies.as_deref() {
            if cookies.is_empty() {
                return req;
            }
            req = req.header(COOKIE, cookies);
            req = req.header("X-Goog-Api-Format-Version", "1");
            if let Some(visitor) = &snapshot.youtube_visitor_data {
                if !visitor.is_empty() {
                    req = req.header("X-Goog-Visitor-Id", visitor);
                }
            }
            if let Some(sapisid) = cookie_value(cookies, "SAPISID")
                .or_else(|| cookie_value(cookies, "__Secure-3PAPISID"))
                .or_else(|| cookie_value(cookies, "__Secure-1PAPISID"))
            {
                let ts = SystemTime::now()
                    .duration_since(UNIX_EPOCH)
                    .map(|d| d.as_secs())
                    .unwrap_or(0);
                let hash = hex_sha1(&format!("{ts} {sapisid} {WEB_ORIGIN}"));
                req = req.header(AUTHORIZATION, format!("SAPISIDHASH {ts}_{hash}"));
            }
            req = req.header("X-Goog-AuthUser", "0");
            if let Some(ds) = &snapshot.youtube_data_sync_id {
                let page_id = ds.split("||").next().map(str::trim).unwrap_or("");
                if !page_id.is_empty() && page_id != ds.trim() {
                    req = req.header("X-Goog-PageId", page_id);
                } else if !ds.trim().is_empty() {
                    req = req.header("X-Goog-PageId", ds.trim());
                }
            }
        }
        req
    }

    fn post_raw(
        &self,
        path: &str,
        body: &Value,
        snapshot: &AuthState,
        with_auth: bool,
    ) -> Result<Value> {
        let url = format!("https://music.youtube.com/youtubei/v1/{path}?prettyPrint=false");
        let mut headers = HeaderMap::new();
        headers.insert(CONTENT_TYPE, HeaderValue::from_static("application/json"));
        headers.insert(USER_AGENT, HeaderValue::from_str(WEB_UA)?);
        headers.insert("X-Youtube-Client-Name", HeaderValue::from_static(WEB_CLIENT_NAME));
        headers.insert("X-Youtube-Client-Version", HeaderValue::from_str(WEB_CLIENT_VERSION)?);
        headers.insert("X-Origin", HeaderValue::from_static(WEB_ORIGIN));
        headers.insert("Origin", HeaderValue::from_static(WEB_ORIGIN));
        headers.insert("Referer", HeaderValue::from_static("https://music.youtube.com/"));

        let mut req = self.http.post(&url).headers(headers).json(body);
        if with_auth {
            req = Self::apply_auth_headers(req, snapshot);
        }
        let resp = req.send()?;
        let status = resp.status();
        let text = resp.text().unwrap_or_default();
        if !status.is_success() {
            let snippet = text.chars().take(200).collect::<String>();
            bail!("YouTube Music request failed ({}): {}", status.as_u16(), snippet);
        }
        serde_json::from_str::<Value>(&text)
            .map_err(|e| anyhow!("YouTube Music returned invalid JSON: {e}"))
    }

    /// Post with auth when available; falls back to anonymous for public browse/search.
    fn post_auto(&self, path: &str, body: Value, fallback_anon: bool) -> Result<Value> {
        let snapshot = self.auth.snapshot();
        let has_auth = snapshot.youtube_connected();
        if has_auth {
            match self.post_raw(path, &body, &snapshot, true) {
                Ok(v) => return Ok(v),
                Err(err) => {
                    if !fallback_anon {
                        return Err(err);
                    }
                }
            }
        }
        self.post_raw(path, &body, &snapshot, false)
    }

    fn post_auth(&self, path: &str, body: Value) -> Result<Value> {
        let snapshot = self.auth.snapshot();
        if !snapshot.youtube_connected() {
            bail!("YouTube Music is not connected");
        }
        self.post_raw(path, &body, &snapshot, true)
    }

    fn browse_body(&self, browse_id: &str, snapshot: &AuthState) -> Value {
        json!({
            "context": Self::web_context(snapshot),
            "browseId": browse_id,
        })
    }

    fn browse_raw(&self, browse_id: &str) -> Result<Value> {
        let snapshot = self.auth.snapshot();
        let body = self.browse_body(browse_id, &snapshot);
        self.post_auto("browse", body, true)
    }

    fn parse_playlist_page(raw_id: &str, resp: &Value) -> (Playlist, Vec<Track>) {
        let header = find_first(resp, "musicResponsiveHeaderRenderer")
            .or_else(|| find_first(resp, "musicEditablePlaylistDetailHeaderRenderer"));
        let title = header
            .and_then(|h| h.get("title"))
            .map(text_of)
            .filter(|t| !t.trim().is_empty())
            .unwrap_or_else(|| "YouTube Music Playlist".to_string());
        let subtitle = header
            .and_then(|h| h.get("subtitle"))
            .map(text_of)
            .unwrap_or_default();
        let owner = subtitle
            .split(" • ")
            .nth(1)
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "YouTube Music".to_string());
        let thumbnail = header.and_then(thumb_from);

        let mut tracks: Vec<Track> = Vec::new();
        let mut seen = std::collections::HashSet::new();

        let mut shelves = Vec::new();
        find_all(resp, "musicPlaylistShelfRenderer", &mut shelves);
        if !shelves.is_empty() {
            for shelf in shelves {
                let mut rows = Vec::new();
                if let Some(contents) = shelf.get("contents") {
                    find_all(contents, "musicResponsiveListItemRenderer", &mut rows);
                }
                for row in rows {
                    if let Some(track) = parse_responsive_item(row) {
                        if seen.insert(track.id.clone()) {
                            tracks.push(track);
                        }
                    }
                }
            }
        } else {
            let mut rows = Vec::new();
            find_all(resp, "musicResponsiveListItemRenderer", &mut rows);
            for row in rows {
                if let Some(track) = parse_responsive_item(row) {
                    if seen.insert(track.id.clone()) {
                        tracks.push(track);
                    }
                }
            }
        }

        let playlist = Playlist {
            id: format!("ytmusic:{raw_id}"),
            name: title,
            description: if subtitle.is_empty() { None } else { Some(subtitle) },
            thumbnail,
            track_count: tracks.len() as u32,
            source: TrackSource::YouTubeMusic,
            owner,
        };
        (playlist, tracks)
    }

    fn playlist_page(&self, raw_id: &str, require_auth: bool) -> Result<(Playlist, Vec<Track>)> {
        let clean = raw_id
            .strip_prefix("ytmusic:")
            .unwrap_or(raw_id)
            .trim();
        if clean.is_empty() {
            bail!("missing playlist id");
        }
        let browse_id = if clean.starts_with("VL") {
            clean.to_string()
        } else {
            format!("VL{clean}")
        };
        let snapshot = self.auth.snapshot();
        let body = self.browse_body(&browse_id, &snapshot);
        let resp = if require_auth {
            self.post_auto("browse", body, true)?
        } else {
            self.post_raw("browse", &body, &snapshot, snapshot.youtube_connected())
                .or_else(|_| self.post_raw("browse", &body, &snapshot, false))?
        };
        Ok(Self::parse_playlist_page(clean, &resp))
    }

    pub fn account_info(&self) -> Result<YtAccount> {
        let snapshot = self.auth.snapshot();
        let body = json!({ "context": Self::web_context(&snapshot) });
        let resp = self.post_auth("account/account_menu", body)?;
        let header = find_first(&resp, "activeAccountHeaderRenderer")
            .ok_or_else(|| anyhow!("YouTube Music account menu did not include an account header"))?;
        let name = header
            .get("accountName")
            .or_else(|| header.get("channelHandle"))
            .map(text_of)
            .unwrap_or_default();
        if name.trim().is_empty() {
            bail!("YouTube Music account is not signed in");
        }
        let thumbnail = header.get("accountPhoto").and_then(thumb_from);
        Ok(YtAccount {
            name: name.trim().to_string(),
            thumbnail,
        })
    }

    pub fn home_page(&self) -> Result<Vec<Track>> {
        let resp = self.browse_raw("FEmusic_home")?;
        let mut tracks: Vec<Track> = Vec::new();
        let mut playlist_ids: Vec<String> = Vec::new();
        let mut seen_ids = std::collections::HashSet::new();

        let mut rows = Vec::new();
        find_all(&resp, "musicResponsiveListItemRenderer", &mut rows);
        for row in rows {
            if let Some(track) = parse_responsive_item(row) {
                if seen_ids.insert(track.id.clone()) {
                    tracks.push(track);
                }
            }
        }

        let mut two_rows = Vec::new();
        find_all(&resp, "musicTwoRowItemRenderer", &mut two_rows);
        for item in two_rows {
            if let Some(parsed) = parse_two_row(item) {
                if let Some(track) = parsed.track {
                    if seen_ids.insert(track.id.clone()) {
                        tracks.push(track);
                    }
                }
                if let Some(pid) = parsed.playlist_raw_id {
                    if !playlist_ids.contains(&pid) {
                        playlist_ids.push(pid);
                    }
                }
            }
        }

        // Home carousels are playlists/albums. Resolve the first two into real tracks.
        let mut resolved = 0usize;
        for pid in playlist_ids {
            if resolved >= 2 || tracks.len() >= 14 {
                break;
            }
            if let Ok((_, playlist_tracks)) = self.playlist_page(&pid, false) {
                for track in playlist_tracks.into_iter().take(8) {
                    if seen_ids.insert(track.id.clone()) {
                        tracks.push(track);
                    }
                }
                resolved += 1;
            }
        }

        Ok(tracks)
    }

    fn playlist_from_two_row(raw_id: &str, parsed: &TwoRow) -> Playlist {
        let count = parsed
            .subtitle
            .split(" • ")
            .find_map(|part| {
                let t = part.trim();
                if t.ends_with("songs") || t.ends_with("song") {
                    t.split_whitespace().next().and_then(|n| n.parse::<u32>().ok())
                } else {
                    None
                }
            })
            .unwrap_or(0);
        let owner = parsed
            .subtitle
            .split(" • ")
            .nth(1)
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "YouTube Music".to_string());
        Playlist {
            id: format!("ytmusic:{raw_id}"),
            name: parsed.title.clone(),
            description: if parsed.subtitle.is_empty() {
                None
            } else {
                Some(parsed.subtitle.clone())
            },
            thumbnail: parsed.thumbnail.clone(),
            track_count: count,
            source: TrackSource::YouTubeMusic,
            owner,
        }
    }

    /// Public playlist list from the home feed (used for guest / discovery).
    pub fn home_playlists(&self) -> Result<Vec<Playlist>> {
        let resp = self.browse_raw("FEmusic_home")?;
        let mut playlists: Vec<Playlist> = Vec::new();
        let mut seen = std::collections::HashSet::new();
        let mut two_rows = Vec::new();
        find_all(&resp, "musicTwoRowItemRenderer", &mut two_rows);
        for item in two_rows {
            if let Some(parsed) = parse_two_row(item) {
                if let Some(raw_id) = parsed.playlist_raw_id.clone() {
                    let playlist = Self::playlist_from_two_row(&raw_id, &parsed);
                    if seen.insert(playlist.id.clone()) {
                        playlists.push(playlist);
                    }
                }
            }
        }
        Ok(playlists)
    }

    /// Fetch a playlist's metadata and full track list in one browse call.
    pub fn playlist_bundle(&self, playlist_id: &str) -> Result<(Playlist, Vec<Track>)> {
        let require_auth = self.auth.snapshot().youtube_connected();
        self.playlist_page(playlist_id, require_auth)
    }

    pub fn library_playlists(&self) -> Result<Vec<Playlist>> {
        let snapshot = self.auth.snapshot();
        if !snapshot.youtube_connected() {
            bail!("YouTube Music is not connected");
        }
        let body = self.browse_body("FEmusic_liked_playlists", &snapshot);
        let resp = self.post_raw("browse", &body, &snapshot, true)?;
        let mut playlists: Vec<Playlist> = Vec::new();
        let mut seen = std::collections::HashSet::new();
        let mut two_rows = Vec::new();
        find_all(&resp, "musicTwoRowItemRenderer", &mut two_rows);
        for item in two_rows {
            if let Some(parsed) = parse_two_row(item) {
                if let Some(raw_id) = parsed.playlist_raw_id.clone() {
                    let playlist = Self::playlist_from_two_row(&raw_id, &parsed);
                    if seen.insert(playlist.id.clone()) {
                        playlists.push(playlist);
                    }
                }
            }
        }
        Ok(playlists)
    }

    fn player_request(&self, video_id: &str) -> Result<Value> {
        let url = "https://music.youtube.com/youtubei/v1/player?prettyPrint=false";
        let body = json!({
            "context": {
                "client": {
                    "clientName": "IOS",
                    "clientVersion": IOS_CLIENT_VERSION,
                    "deviceMake": "Apple",
                    "deviceModel": "iPhone10,4",
                    "osName": "iOS",
                    "osVersion": "16.7.7.20H330",
                    "hl": "en",
                    "gl": "US"
                },
                "user": { "lockedSafetyMode": false },
                "request": { "useSsl": true }
            },
            "playbackContext": {
                "contentPlaybackContext": { "html5Preference": "HTML5_PREF_WANTS" }
            },
            "videoId": video_id,
            "contentCheckOk": true,
            "racyCheckOk": true
        });
        let resp = self
            .http
            .post(url)
            .header(CONTENT_TYPE, "application/json")
            .header(USER_AGENT, IOS_UA)
            .header("X-Youtube-Client-Name", IOS_CLIENT_NAME)
            .header("X-Youtube-Client-Version", IOS_CLIENT_VERSION)
            .header("Origin", WEB_ORIGIN)
            .header("Referer", "https://music.youtube.com/")
            .json(&body)
            .send()?;
        let status = resp.status();
        let text = resp.text().unwrap_or_default();
        if !status.is_success() {
            bail!("YouTube Music player request failed ({}): {}", status.as_u16(), text.chars().take(200).collect::<String>());
        }
        serde_json::from_str::<Value>(&text).map_err(|e| anyhow!("YouTube Music player JSON error: {e}"))
    }
}

/// Pick the best direct audio stream URL from an InnerTube player response.
pub fn pick_audio_url(player_response: &Value) -> Option<String> {
    let formats = player_response
        .pointer("/streamingData/adaptiveFormats")
        .and_then(|v| v.as_array())?;
    let mut best: Option<(u8, String)> = None;
    for fmt in formats {
        let mime = fmt.get("mimeType").and_then(|v| v.as_str()).unwrap_or("");
        if !mime.starts_with("audio/") {
            continue;
        }
        let Some(url) = fmt.get("url").and_then(|v| v.as_str()) else {
            continue;
        };
        if url.is_empty() {
            continue;
        }
        let itag = fmt.get("itag").and_then(|v| v.as_u64()).unwrap_or(0);
        let mime_score = if mime.contains("mp4") { 20 } else { 10 };
        let itag_score = match itag {
            140 => 100,
            139 => 90,
            251 => 80,
            250 => 70,
            249 => 60,
            _ => 0,
        };
        let score = (mime_score + itag_score) as u8;
        if best.as_ref().map(|(s, _)| score > *s).unwrap_or(true) {
            best = Some((score, url.to_string()));
        }
    }
    best.map(|(_, u)| u)
}

impl Provider for YouTubeMusic {
    fn name(&self) -> &str {
        "YouTube Music"
    }

    fn source(&self) -> TrackSource {
        TrackSource::YouTubeMusic
    }

    fn browse(&self) -> Result<Vec<Track>> {
        self.home_page()
    }

    fn search(&self, query: &str, limit: u32) -> Result<Vec<Track>> {
        let q = query.trim();
        if q.is_empty() {
            return Ok(Vec::new());
        }
        let snapshot = self.auth.snapshot();
        let body = json!({
            "context": Self::web_context(&snapshot),
            "query": q,
            "params": SEARCH_PARAMS,
        });
        let resp = self.post_auto("search", body, true)?;
        let mut rows = Vec::new();
        find_all(&resp, "musicResponsiveListItemRenderer", &mut rows);
        let mut tracks = Vec::new();
        let mut seen = std::collections::HashSet::new();
        for row in rows {
            if let Some(track) = parse_responsive_item(row) {
                if seen.insert(track.id.clone()) {
                    tracks.push(track);
                    if tracks.len() >= limit.max(1) as usize {
                        break;
                    }
                }
            }
        }
        if tracks.is_empty() {
            // Fallback: some responses surface tracks as two-row items.
            let mut two_rows = Vec::new();
            find_all(&resp, "musicTwoRowItemRenderer", &mut two_rows);
            for item in two_rows {
                if let Some(parsed) = parse_two_row(item) {
                    if let Some(track) = parsed.track {
                        if seen.insert(track.id.clone()) {
                            tracks.push(track);
                            if tracks.len() >= limit.max(1) as usize {
                                break;
                            }
                        }
                    }
                }
            }
        }
        Ok(tracks)
    }

    fn get_track_url(&self, track_id: &str) -> Result<String> {
        let id = track_id
            .strip_prefix("ytmusic:")
            .unwrap_or(track_id)
            .trim();
        if id.is_empty() {
            bail!("missing YouTube Music video id");
        }
        let resp = self.player_request(id)?;
        if let Some(url) = pick_audio_url(&resp) {
            return Ok(url);
        }
        let status = resp
            .pointer("/playabilityStatus/status")
            .and_then(|v| v.as_str())
            .unwrap_or("UNKNOWN");
        let reason = resp
            .pointer("/playabilityStatus/reason")
            .and_then(|v| v.as_str())
            .unwrap_or("no audio stream returned");
        bail!("YouTube Music playback unavailable ({status}): {reason}");
    }

    fn get_library(&self) -> Result<Vec<Track>> {
        let snapshot = self.auth.snapshot();
        if !snapshot.youtube_connected() {
            return Ok(Vec::new());
        }
        let (_, tracks) = self.playlist_page("LM", true)?;
        Ok(tracks)
    }

    fn get_playlists(&self) -> Result<Vec<Playlist>> {
        if !self.auth.snapshot().youtube_connected() {
            return Ok(Vec::new());
        }
        self.library_playlists()
    }

    fn import_playlist(&self, playlist_id: &str) -> Result<Playlist> {
        let (playlist, _) = self.playlist_page(playlist_id, false)?;
        Ok(playlist)
    }
}

impl YouTubeMusic {
    pub fn get_playlist_tracks(&self, playlist_id: &str) -> Result<Vec<Track>> {
        let (_, tracks) = self.playlist_page(playlist_id, false)?;
        Ok(tracks)
    }
}

#[allow(dead_code)]
pub fn preview_audio_url(_response: &Value) -> Option<String> {
    None
}

#[allow(dead_code)]
const _UNUSED_UA: &str = WEB_USER_AGENT_TV;
