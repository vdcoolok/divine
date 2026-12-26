//! Apple Music provider (port of Mochy's Apple Music module).
//!
//! Authentication uses the MusicKit web pair: a developer JWT scraped from the
//! Apple Music web player bundle as `Authorization: Bearer ...` plus the
//! account's `media-user-token` captured at sign-in.
//!
//! Full Apple Music streams are FairPlay/Widevine DRM protected and cannot be
//! decoded by WebKitGTK/GStreamer, so playback resolves catalog preview clips
//! (`previews[].url`) when available and otherwise falls back to matching the
//! track on YouTube Music in the Tauri layer.

use crate::Provider;
use anyhow::{anyhow, bail, Result};
use base64::Engine;
use divine_core::auth::{AuthState, AuthStore};
use divine_core::models::{Playlist, Track, TrackSource};
use reqwest::blocking::{Client, RequestBuilder};
use reqwest::header::{
    HeaderMap, HeaderValue, ACCEPT, ACCEPT_LANGUAGE, AUTHORIZATION, CONTENT_TYPE, ORIGIN,
    REFERER, USER_AGENT,
};
use serde_json::{json, Value};
use std::collections::HashSet;
use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

const AMP_BASE: &str = "https://amp-api.music.apple.com";
const WEB_BASE: &str = "https://music.apple.com";
const WEB_UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";
const TOKEN_REFRESH_MARGIN_MS: i64 = 60_000;

#[derive(Debug, Clone)]
pub struct AppleMusic {
    auth: Arc<AuthStore>,
    http: Client,
}

#[derive(Debug, Clone)]
pub struct AppleMusicAccount {
    pub storefront: String,
    pub name: String,
}

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn jwt_payload(token: &str) -> Option<String> {
    let part = token.split('.').nth(1)?;
    let bytes = base64::engine::general_purpose::URL_SAFE_NO_PAD
        .decode(part)
        .or_else(|_| base64::engine::general_purpose::URL_SAFE.decode(part))
        .ok()?;
    String::from_utf8(bytes).ok()
}

pub fn jwt_expiry_ms(token: &str) -> i64 {
    let Some(payload) = jwt_payload(token) else {
        return 0;
    };
    let Ok(value) = serde_json::from_str::<Value>(&payload) else {
        return 0;
    };
    value
        .get("exp")
        .and_then(|v| v.as_i64())
        .map(|seconds| seconds.saturating_mul(1000))
        .unwrap_or(0)
}

fn token_is_fresh(token: &str) -> bool {
    !token.is_empty() && jwt_expiry_ms(token) > now_ms() + TOKEN_REFRESH_MARGIN_MS
}

fn is_jwt_char(b: u8) -> bool {
    b.is_ascii_alphanumeric() || b == b'-' || b == b'_' || b == b'.'
}

fn find_jwts(text: &str) -> Vec<String> {
    let bytes = text.as_bytes();
    let mut out = Vec::new();
    let mut i = 0;
    while i + 3 < bytes.len() {
        if bytes[i] == b'e' && bytes[i + 1] == b'y' && bytes[i + 2] == b'J' {
            let mut end = i + 3;
            while end < bytes.len() && is_jwt_char(bytes[end]) {
                end += 1;
            }
            if let Ok(token) = std::str::from_utf8(&bytes[i..end]) {
                let parts: Vec<&str> = token.split('.').collect();
                if parts.len() == 3
                    && !parts[0].is_empty()
                    && parts[1].starts_with("eyJ")
                    && !parts[2].is_empty()
                {
                    out.push(token.to_string());
                }
            }
            i = end;
        } else {
            i += 1;
        }
    }
    out
}

fn find_script_paths(html: &str) -> Vec<String> {
    let mut out = Vec::new();
    let bytes = html.as_bytes();
    let mut i = 0;
    while i + 8 < bytes.len() {
        if &bytes[i..i + 8] == b"/assets/" {
            let mut end = i + 8;
            while end < bytes.len() {
                let b = bytes[end];
                if b == b'"' || b == b'\'' || b == b' ' || b == b'\n' || b == b'\r' || b == b'<' || b == b'>' {
                    break;
                }
                end += 1;
            }
            if let Ok(path) = std::str::from_utf8(&bytes[i..end]) {
                if path.ends_with(".js")
                    && (path.contains("/index-")
                        || path.contains("/index~")
                        || path.contains("/index_")
                        || path.contains("/main."))
                    && !out.iter().any(|existing| existing == path)
                {
                    out.push(path.to_string());
                }
            }
            i = end;
        } else {
            i += 1;
        }
    }
    out
}

fn artwork_url(template: &str) -> String {
    template
        .replace("{w}", "600")
        .replace("{h}", "600")
        .replace("{c}", "bb")
        .replace("{f}", "jpg")
}

fn artwork_from(attrs: &Value) -> Option<String> {
    attrs
        .pointer("/artwork/url")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .map(artwork_url)
}

fn preview_from(attrs: &Value) -> Option<String> {
    attrs
        .get("previews")
        .and_then(|v| v.as_array())
        .and_then(|arr| arr.first())
        .and_then(|p| p.get("url"))
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
}

fn parse_track_item(item: &Value) -> Option<Track> {
    let attrs = item.get("attributes")?;
    let title = attrs.get("name").and_then(|v| v.as_str())?.trim().to_string();
    if title.is_empty() {
        return None;
    }
    let catalog = item.pointer("/relationships/catalog/data/0");
    let catalog_attrs = catalog.and_then(|c| c.get("attributes"));
    let catalog_id = catalog
        .and_then(|c| c.get("id"))
        .and_then(|v| v.as_str())
        .map(|s| s.to_string())
        .or_else(|| {
            attrs
                .pointer("/playParams/catalogId")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string())
        })
        .or_else(|| {
            item.get("id")
                .and_then(|v| v.as_str())
                .filter(|s| !s.is_empty() && s.chars().all(|c| c.is_ascii_digit()))
                .map(|s| s.to_string())
        });
    let raw_id = catalog_id
        .clone()
        .or_else(|| item.get("id").and_then(|v| v.as_str()).map(|s| s.to_string()))?;
    let artist = attrs
        .get("artistName")
        .and_then(|v| v.as_str())
        .or_else(|| catalog_attrs.and_then(|a| a.get("artistName")).and_then(|v| v.as_str()))
        .unwrap_or("")
        .to_string();
    let album = attrs
        .get("albumName")
        .and_then(|v| v.as_str())
        .or_else(|| catalog_attrs.and_then(|a| a.get("albumName")).and_then(|v| v.as_str()))
        .unwrap_or("")
        .to_string();
    let duration_ms = attrs
        .get("durationInMillis")
        .and_then(|v| v.as_u64())
        .or_else(|| {
            catalog_attrs
                .and_then(|a| a.get("durationInMillis"))
                .and_then(|v| v.as_u64())
        })
        .unwrap_or(0) as u32;
    let thumbnail = artwork_from(attrs).or_else(|| catalog_attrs.and_then(artwork_from));
    let preview = preview_from(attrs).or_else(|| catalog_attrs.and_then(preview_from));
    Some(Track {
        id: format!("apple:{raw_id}"),
        title,
        artist,
        album,
        duration_ms,
        thumbnail,
        color: None,
        source: TrackSource::AppleMusic,
        stream_url: preview,
    })
}

fn parse_playlist_item(item: &Value) -> Option<Playlist> {
    let id = item.get("id").and_then(|v| v.as_str())?.to_string();
    let attrs = item.get("attributes")?;
    let name = attrs
        .get("name")
        .and_then(|v| v.as_str())
        .unwrap_or("Untitled playlist")
        .to_string();
    let description = attrs
        .pointer("/description/standard")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let thumbnail = artwork_from(attrs);
    let track_count = attrs
        .get("trackCount")
        .and_then(|v| v.as_u64())
        .unwrap_or(0) as u32;
    let owner = attrs
        .get("curatorName")
        .and_then(|v| v.as_str())
        .unwrap_or("Apple Music")
        .to_string();
    Some(Playlist {
        id: format!("apple:{id}"),
        name,
        description,
        thumbnail,
        track_count,
        source: TrackSource::AppleMusic,
        owner,
    })
}

impl AppleMusic {
    pub fn new(auth: Arc<AuthStore>) -> Self {
        let http = Client::builder()
            .timeout(Duration::from_secs(20))
            .connect_timeout(Duration::from_secs(10))
            .build()
            .unwrap_or_else(|_| Client::new());
        Self { auth, http }
    }

    fn snapshot(&self) -> AuthState {
        self.auth.snapshot()
    }

    fn user_token(&self) -> Option<String> {
        self.snapshot()
            .apple_music_user_token
            .map(|v| v.trim().to_string())
            .filter(|v| !v.is_empty())
    }

    fn storefront(&self) -> String {
        self.snapshot()
            .apple_music_storefront
            .map(|v| v.trim().to_ascii_lowercase())
            .filter(|v| !v.is_empty())
            .unwrap_or_else(|| "us".to_string())
    }

    /// Scrape the current developer JWT from the Apple Music web player bundle.
    fn refresh_developer_token(&self) -> Result<String> {
        let page = self
            .http
            .get(format!("{WEB_BASE}/us/new"))
            .header(USER_AGENT, WEB_UA)
            .header(ACCEPT_LANGUAGE, "en-US,en;q=0.9")
            .send()?;
        if !page.status().is_success() {
            bail!("Apple Music web page failed ({})", page.status().as_u16());
        }
        let html = page.text().unwrap_or_default();
        let mut paths = find_script_paths(&html);
        if paths.is_empty() {
            paths.push("/assets/index.js".to_string());
        }
        let mut best: Option<(bool, String)> = None;
        for path in paths.into_iter().take(12) {
            let resp = match self
                .http
                .get(format!("{WEB_BASE}{path}"))
                .header(USER_AGENT, WEB_UA)
                .header(ACCEPT_LANGUAGE, "en-US,en;q=0.9")
                .send()
            {
                Ok(resp) if resp.status().is_success() => resp,
                _ => continue,
            };
            let script = resp.text().unwrap_or_default();
            for token in find_jwts(&script) {
                if !token_is_fresh(&token) {
                    continue;
                }
                let preferred = jwt_payload(&token)
                    .map(|p| p.contains("AMPWebPlay"))
                    .unwrap_or(false);
                let replace = match &best {
                    None => true,
                    Some((best_preferred, _)) => preferred && !best_preferred,
                };
                if replace {
                    best = Some((preferred, token));
                    if preferred {
                        break;
                    }
                }
            }
            if best.as_ref().map(|(preferred, _)| *preferred).unwrap_or(false) {
                break;
            }
        }
        let (_, token) =
            best.ok_or_else(|| anyhow!("Could not find an Apple Music developer token"))?;
        let stored = token.clone();
        self.auth.update(|s| {
            s.apple_music_developer_token = Some(stored.clone());
        });
        Ok(token)
    }

    fn developer_token(&self) -> Result<String> {
        if let Some(token) = self.snapshot().apple_music_developer_token {
            if token_is_fresh(&token) {
                return Ok(token);
            }
        }
        self.refresh_developer_token()
    }

    fn send_request(
        &self,
        method: &str,
        url: &str,
        developer_token: &str,
        user_token: Option<&str>,
        body: Option<&Value>,
    ) -> Result<(u16, String)> {
        let mut headers = HeaderMap::new();
        headers.insert(
            AUTHORIZATION,
            HeaderValue::from_str(&format!("Bearer {developer_token}"))
                .map_err(|e| anyhow!("invalid Apple developer token header: {e}"))?,
        );
        headers.insert(ACCEPT, HeaderValue::from_static("application/json"));
        headers.insert(USER_AGENT, HeaderValue::from_static(WEB_UA));
        headers.insert(ACCEPT_LANGUAGE, HeaderValue::from_static("en-US,en;q=0.9"));
        headers.insert(ORIGIN, HeaderValue::from_static("https://music.apple.com"));
        headers.insert(REFERER, HeaderValue::from_static("https://music.apple.com/"));
        if let Some(user) = user_token.filter(|v| !v.is_empty()) {
            if let Ok(value) = HeaderValue::from_str(user) {
                headers.insert("Media-User-Token", value);
            }
        }
        if body.is_some() {
            headers.insert(CONTENT_TYPE, HeaderValue::from_static("application/json"));
        }
        let mut builder = match method {
            "GET" => self.http.get(url),
            "POST" => self.http.post(url),
            "PUT" => self.http.put(url),
            "DELETE" => self.http.delete(url),
            other => bail!("unsupported HTTP method {other}"),
        };
        builder = builder.headers(headers);
        if let Some(body) = body {
            builder = builder.json(body);
        }
        let resp = builder.send()?;
        let status = resp.status().as_u16();
        let text = resp.text().unwrap_or_default();
        Ok((status, text))
    }

    fn api_json_with_token(
        &self,
        method: &str,
        path: &str,
        body: Option<&Value>,
        require_user: bool,
    ) -> Result<Value> {
        let user = self.user_token();
        if require_user && user.is_none() {
            bail!("Apple Music is not connected");
        }
        let mut token = self.developer_token()?;
        let url = if path.starts_with("http://") || path.starts_with("https://") {
            path.to_string()
        } else {
            format!("{AMP_BASE}{path}")
        };
        let mut current_path = path.to_string();
        let mut attempt = 0;
        loop {
            let (status, text) = self.send_request(
                method,
                &url,
                &token,
                user.as_deref(),
                body,
            )?;
            if (status == 401 || status == 403) && attempt == 0 {
                attempt += 1;
                token = self.refresh_developer_token()?;
                continue;
            }
            // Some library endpoints reject `include=catalog` with 400 for web
            // tokens; retry once with the clean path.
            if status == 400
                && attempt == 0
                && current_path.contains("&include=catalog")
                && method == "GET"
            {
                attempt += 1;
                current_path = current_path.replace("&include=catalog", "");
                let retry_url = format!("{AMP_BASE}{current_path}");
                let (retry_status, retry_text) = self.send_request(
                    method,
                    &retry_url,
                    &token,
                    user.as_deref(),
                    body,
                )?;
                if retry_status == 401 || retry_status == 403 {
                    token = self.refresh_developer_token()?;
                    let (final_status, final_text) = self.send_request(
                        method,
                        &retry_url,
                        &token,
                        user.as_deref(),
                        body,
                    )?;
                    return Self::parse_api_response(&retry_url, final_status, &final_text);
                }
                return Self::parse_api_response(&retry_url, retry_status, &retry_text);
            }
            return Self::parse_api_response(path, status, &text);
        }
    }

    fn parse_api_response(path: &str, status: u16, text: &str) -> Result<Value> {
        if status == 204 || text.trim().is_empty() {
            return Ok(json!({}));
        }
        if !(200..300).contains(&status) {
            bail!(
                "Apple Music API {path} failed ({status}): {}",
                text.chars().take(200).collect::<String>()
            );
        }
        serde_json::from_str(text).map_err(|e| anyhow!("Apple Music API {path} invalid JSON: {e}"))
    }

    fn api_get(&self, path: &str, require_user: bool) -> Result<Value> {
        self.api_json_with_token("GET", path, None, require_user)
    }

    fn for_each_page(
        &self,
        first_path: &str,
        max_items: usize,
        require_user: bool,
        mut on_item: impl FnMut(&Value),
    ) -> Result<usize> {
        let mut next: Option<String> = Some(first_path.to_string());
        let mut pages = 0;
        let mut count = 0;
        while let Some(path) = next.take() {
            if pages >= 40 || count >= max_items {
                break;
            }
            pages += 1;
            let page = self.api_get(&path, require_user)?;
            let data = page.get("data").and_then(|v| v.as_array()).cloned().unwrap_or_default();
            if data.is_empty() {
                break;
            }
            for item in &data {
                if count >= max_items {
                    break;
                }
                on_item(item);
                count += 1;
            }
            let next_path = page
                .get("next")
                .and_then(|v| v.as_str())
                .filter(|s| s.starts_with("/v1/"))
                .map(|s| {
                    if s.contains("limit=") {
                        s.to_string()
                    } else if s.contains('?') {
                        format!("{s}&limit=100")
                    } else {
                        format!("{s}?limit=100")
                    }
                });
            if count < max_items {
                next = next_path;
            }
        }
        Ok(count)
    }

    /// Verify the stored credentials against Apple and capture the account storefront.
    pub fn me(&self) -> Result<AppleMusicAccount> {
        let response = self.api_get("/v1/me/storefront", true)?;
        let first = response
            .pointer("/data/0")
            .ok_or_else(|| anyhow!("Apple Music storefront response was empty"))?;
        let storefront = first
            .get("id")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| self.storefront());
        let storefront_name = first
            .pointer("/attributes/name")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string())
            .filter(|s| !s.is_empty());
        let label = match storefront_name {
            Some(name) => format!("Apple Music ({name})"),
            None => "Apple Music".to_string(),
        };
        let stored_sf = storefront.clone();
        let stored_label = label.clone();
        self.auth.update(|s| {
            s.apple_music_storefront = Some(stored_sf.clone());
            s.apple_music_account_name = Some(stored_label.clone());
        });
        Ok(AppleMusicAccount {
            storefront,
            name: label,
        })
    }

    pub fn get_library_tracks(&self) -> Result<Vec<Track>> {
        let mut seen = HashSet::new();
        let mut tracks = Vec::new();
        self.for_each_page(
            "/v1/me/library/songs?limit=100&include=catalog",
            1000,
            true,
            |item| {
                if let Some(track) = parse_track_item(item) {
                    if seen.insert(track.id.clone()) {
                        tracks.push(track);
                    }
                }
            },
        )?;
        Ok(tracks)
    }

    pub fn library_playlists(&self) -> Result<Vec<Playlist>> {
        let mut playlists = Vec::new();
        let mut seen = HashSet::new();
        self.for_each_page(
            "/v1/me/library/playlists?limit=100",
            500,
            true,
            |item| {
                if let Some(playlist) = parse_playlist_item(item) {
                    if seen.insert(playlist.id.clone()) {
                        playlists.push(playlist);
                    }
                }
            },
        )?;
        Ok(playlists)
    }

    pub fn playlist_info(&self, playlist_id: &str) -> Result<Playlist> {
        let clean = playlist_id.trim().strip_prefix("apple:").unwrap_or(playlist_id.trim());
        let sf = self.storefront();
        let path = if clean.starts_with("pl.") {
            format!("/v1/catalog/{sf}/playlists/{clean}")
        } else {
            format!("/v1/me/library/playlists/{clean}")
        };
        let response = self.api_get(&path, !clean.starts_with("pl."))?;
        let item = response
            .pointer("/data/0")
            .ok_or_else(|| anyhow!("Apple Music playlist {clean} not found"))?;
        parse_playlist_item(item).ok_or_else(|| anyhow!("Apple Music playlist {clean} was invalid"))
    }

    pub fn playlist_tracks(&self, playlist_id: &str) -> Result<Vec<Track>> {
        let clean = playlist_id.trim().strip_prefix("apple:").unwrap_or(playlist_id.trim());
        let sf = self.storefront();
        let (first_path, require_user) = if clean.starts_with("pl.") {
            (
                format!("/v1/catalog/{sf}/playlists/{clean}/tracks?limit=100"),
                false,
            )
        } else {
            (
                format!("/v1/me/library/playlists/{clean}/tracks?limit=100&include=catalog"),
                true,
            )
        };
        let mut seen = HashSet::new();
        let mut tracks = Vec::new();
        self.for_each_page(&first_path, 1000, require_user, |item| {
            if let Some(track) = parse_track_item(item) {
                if seen.insert(track.id.clone()) {
                    tracks.push(track);
                }
            }
        })?;
        Ok(tracks)
    }

    pub fn catalog_search(&self, query: &str, limit: u32) -> Result<Vec<Track>> {
        let clean = query.trim();
        if clean.is_empty() {
            return Ok(Vec::new());
        }
        let sf = self.storefront();
        let count = limit.clamp(1, 50);
        let term = urlencoding::encode(clean);
        let path = format!("/v1/catalog/{sf}/search?types=songs&limit={count}&term={term}");
        let response = self.api_get(&path, false)?;
        let mut tracks = Vec::new();
        if let Some(items) = response
            .pointer("/results/songs/data")
            .and_then(|v| v.as_array())
        {
            for item in items {
                if let Some(track) = parse_track_item(item) {
                    tracks.push(track);
                }
            }
        }
        Ok(tracks)
    }

    /// Resolve a fresh preview clip URL for a catalog or library song.
    pub fn preview_url(&self, track_id: &str) -> Result<Option<String>> {
        let clean = track_id.trim().strip_prefix("apple:").unwrap_or(track_id.trim());
        if clean.is_empty() {
            return Ok(None);
        }
        let sf = self.storefront();
        let path = if clean.starts_with("i.") {
            format!("/v1/me/library/songs/{clean}?include=catalog")
        } else {
            format!("/v1/catalog/{sf}/songs/{clean}")
        };
        let response = self.api_get(&path, clean.starts_with("i."))?;
        let Some(item) = response.pointer("/data/0") else {
            return Ok(None);
        };
        if let Some(preview) = item
            .pointer("/attributes/previews/0/url")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
        {
            return Ok(Some(preview.to_string()));
        }
        if let Some(preview) = item
            .pointer("/relationships/catalog/data/0/attributes/previews/0/url")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
        {
            return Ok(Some(preview.to_string()));
        }
        Ok(parse_track_item(item).and_then(|t| t.stream_url))
    }

    /// Mirror Mochy's `setTrackLiked`: Apple ratings API (`like` / `dislike`).
    pub fn set_liked(&self, track_id: &str, liked: bool) -> Result<()> {
        let clean = track_id.trim().strip_prefix("apple:").unwrap_or(track_id.trim());
        if clean.is_empty() || !clean.chars().all(|c| c.is_ascii_digit()) {
            bail!("Apple Music ratings require a catalog song id");
        }
        let path = format!("/v1/me/ratings/songs/{clean}");
        if liked {
            let body = json!({"type": "ratings", "attributes": {"value": 1}});
            self.api_json_with_token("PUT", &path, Some(&body), true)?;
        } else {
            self.api_json_with_token("DELETE", &path, None, true)?;
        }
        Ok(())
    }
}

fn first_track_fallback_browse(apple: &AppleMusic) -> Result<Vec<Track>> {
    apple.catalog_search("top songs", 20)
}

impl Provider for AppleMusic {
    fn name(&self) -> &str {
        "Apple Music"
    }

    fn source(&self) -> TrackSource {
        TrackSource::AppleMusic
    }

    fn browse(&self) -> Result<Vec<Track>> {
        first_track_fallback_browse(self)
    }

    fn search(&self, query: &str, limit: u32) -> Result<Vec<Track>> {
        self.catalog_search(query, limit)
    }

    fn get_track_url(&self, track_id: &str) -> Result<String> {
        self.preview_url(track_id)?
            .ok_or_else(|| anyhow!("Apple Music track has no preview clip"))
    }

    fn get_library(&self) -> Result<Vec<Track>> {
        self.get_library_tracks()
    }

    fn get_playlists(&self) -> Result<Vec<Playlist>> {
        self.library_playlists()
    }

    fn import_playlist(&self, playlist_id: &str) -> Result<Playlist> {
        self.playlist_info(playlist_id)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_jwts_from_script_text() {
        let token = "eyJhbGciOiJFUzI1NiJ9.eyJleHAiOjQxMDI0NDQ4MDAsImlzcyI6IkFNUFdlYlBsYXkifQ.c2lnbmF0dXJl";
        let text = format!("self.webToken = \"{token}\";");
        let found = find_jwts(&text);
        assert_eq!(found, vec![token.to_string()]);
        assert!(jwt_expiry_ms(token) > 4_000_000_000_000);
        assert!(jwt_payload(token).unwrap().contains("AMPWebPlay"));
    }

    #[test]
    fn finds_script_paths() {
        let html = r#"<script src="/assets/index~abc123.js"></script><script src="/assets/other.js"></script><link href="/assets/index~abc123.js">"#;
        let paths = find_script_paths(html);
        assert_eq!(paths, vec!["/assets/index~abc123.js".to_string()]);
    }

    #[test]
    fn parses_library_and_catalog_tracks() {
        let catalog = json!({
            "id": "12345",
            "type": "songs",
            "attributes": {
                "name": "Song",
                "artistName": "Artist",
                "albumName": "Album",
                "durationInMillis": 200000,
                "artwork": {"url": "https://is1.mzstatic.com/{w}x{h}bb.jpg"},
                "previews": [{"url": "https://audio.example/preview.m4a"}]
            }
        });
        let track = parse_track_item(&catalog).unwrap();
        assert_eq!(track.id, "apple:12345");
        assert_eq!(track.source, TrackSource::AppleMusic);
        assert_eq!(track.title, "Song");
        assert_eq!(track.thumbnail.as_deref(), Some("https://is1.mzstatic.com/600x600bb.jpg"));
        assert_eq!(track.stream_url.as_deref(), Some("https://audio.example/preview.m4a"));

        let library = json!({
            "id": "i.abc",
            "type": "library-songs",
            "attributes": {
                "name": "Library Song",
                "artistName": "Lib Artist",
                "albumName": "Lib Album",
                "durationInMillis": 180000,
                "playParams": {"catalogId": "999"}
            }
        });
        let track = parse_track_item(&library).unwrap();
        assert_eq!(track.id, "apple:999");
        assert_eq!(track.title, "Library Song");
        assert!(track.stream_url.is_none());

        let library_only = json!({
            "id": "i.next",
            "attributes": {"name": "Local Catalog Missing", "artistName": "A"}
        });
        let track = parse_track_item(&library_only).unwrap();
        assert_eq!(track.id, "apple:i.next");
    }

    #[test]
    fn parses_playlist_item() {
        let item = json!({
            "id": "p.123",
            "attributes": {
                "name": "My Playlist",
                "description": {"standard": "desc"},
                "artwork": {"url": "https://img/{w}x{h}.jpg"},
                "trackCount": 7,
                "curatorName": "Me"
            }
        });
        let playlist = parse_playlist_item(&item).unwrap();
        assert_eq!(playlist.id, "apple:p.123");
        assert_eq!(playlist.track_count, 7);
        assert_eq!(playlist.source, TrackSource::AppleMusic);
        assert_eq!(playlist.thumbnail.as_deref(), Some("https://img/600x600.jpg"));
    }
}
