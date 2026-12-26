//! Spotify provider: TOTP web token exchange + GraphQL pathfinder queries.
//! Stream resolution uses Spotify's preview URLs when available and falls back
//! to matching the full track on YouTube Music.

use crate::{youtube_music::YouTubeMusic, Provider};
use anyhow::{anyhow, bail, Result};
use divine_core::auth::{AuthState, AuthStore};
use divine_core::models::{Album, Artist, Playlist, Track, TrackSource};
use reqwest::blocking::{Client, RequestBuilder};
use reqwest::header::{HeaderMap, HeaderValue, ACCEPT, AUTHORIZATION, CONTENT_TYPE, COOKIE, ORIGIN, REFERER, USER_AGENT};
use serde_json::{json, Value};
use sha1::{Digest, Sha1};
use std::collections::HashSet;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

const SPOTIFY_TOKEN_URL: &str = "https://open.spotify.com/api/token";
const SPOTIFY_SERVER_TIME_URL: &str = "https://open.spotify.com/api/server-time";
const SPOTIFY_TOTP_SECRETS_URL: &str =
    "https://gist.githubusercontent.com/sonic-liberation/22ed9c6ba463899e933427f7de1f0eef/raw/nuances.json";
const SPOTIFY_GQL_URL: &str = "https://api-partner.spotify.com/pathfinder/v2/query";
const SPOTIFY_REST_BASE: &str = "https://api.spotify.com/v1";

const HASH_PROFILE: &str = "53bcb064f6cd18c23f752bc324a791194d20df612d8e1239c735144ab0399ced";
const HASH_LIBRARY_V3: &str = "973e511ca44261fda7eebac8b653155e7caee3675abb4fb110cc1b8c78b091c3";
const HASH_FETCH_PLAYLIST: &str = "346811f856fb0b7e4f6c59f8ebea78dd081c6e2fb01b77c954b26259d5fc6763";
const HASH_FETCH_LIBRARY_TRACKS: &str =
    "087278b20b743578a6262c2b0b4bcd20d879c503cc359a2285baf083ef944240";
const HASH_SEARCH_DESKTOP: &str = "4801118d4a100f756e833d33984436a3899cff359c532f8fd3aaf174b60b3b49";
const HASH_HOME: &str = "23e37f2e58d82d567f27080101d36609009d8c3676457b1086cb0acc55b72a5d";

const DESKTOP_UAS: &[&str] = &[
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36",
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36",
];

#[derive(Debug, Clone)]
pub struct Spotify {
    auth: Arc<AuthStore>,
    http: Client,
}

#[derive(Debug, Clone)]
pub struct SpotifyAccount {
    pub id: String,
    pub name: String,
    pub thumbnail: Option<String>,
}

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn desktop_ua() -> &'static str {
    let idx = (now_ms() as usize / 1000) % DESKTOP_UAS.len();
    DESKTOP_UAS[idx]
}

fn base32_decode(input: &str) -> Option<Vec<u8>> {
    let cleaned: Vec<u8> = input
        .bytes()
        .filter(|b| !b.is_ascii_whitespace() && *b != b'=')
        .collect();
    if cleaned.is_empty() {
        return None;
    }
    let mut out = Vec::with_capacity(cleaned.len() * 5 / 8);
    let mut buffer: u32 = 0;
    let mut bits: u32 = 0;
    for b in cleaned {
        let val = match b {
            b'A'..=b'Z' => (b - b'A') as u32,
            b'a'..=b'z' => (b - b'a') as u32,
            b'2'..=b'7' => (b - b'2' + 26) as u32,
            _ => return None,
        };
        buffer = (buffer << 5) | val;
        bits += 5;
        if bits >= 8 {
            bits -= 8;
            out.push(((buffer >> bits) & 0xff) as u8);
        }
    }
    Some(out)
}

fn hmac_sha1(key: &[u8], msg: &[u8]) -> [u8; 20] {
    let mut k = [0u8; 64];
    if key.len() > 64 {
        let digest = Sha1::digest(key);
        k[..20].copy_from_slice(&digest);
    } else {
        k[..key.len()].copy_from_slice(key);
    }
    let mut ipad = [0x36u8; 64];
    let mut opad = [0x5cu8; 64];
    for i in 0..64 {
        ipad[i] ^= k[i];
        opad[i] ^= k[i];
    }
    let mut inner = Sha1::new();
    inner.update(ipad);
    inner.update(msg);
    let inner_digest = inner.finalize();

    let mut outer = Sha1::new();
    outer.update(opad);
    outer.update(inner_digest);
    let outer_digest = outer.finalize();
    let mut out = [0u8; 20];
    out.copy_from_slice(&outer_digest);
    out
}

fn hotp(secret: &[u8], counter: u64, digits: u32) -> u32 {
    let msg = counter.to_be_bytes();
    let hash = hmac_sha1(secret, &msg);
    let offset = (hash[19] & 0x0f) as usize;
    let code = ((hash[offset] as u32 & 0x7f) << 24)
        | ((hash[offset + 1] as u32) << 16)
        | ((hash[offset + 2] as u32) << 8)
        | (hash[offset + 3] as u32);
    code % 10u32.pow(digits)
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

fn image_from_sources(sources: &Value) -> Option<String> {
    let arr = sources.as_array()?;
    let mut best: Option<(u64, String)> = None;
    for item in arr {
        let Some(url) = item.get("url").and_then(|u| u.as_str()) else {
            continue;
        };
        if url.is_empty() {
            continue;
        }
        let width = item.get("width").and_then(|w| w.as_u64()).unwrap_or(0);
        if best.as_ref().map(|(w, _)| width > *w).unwrap_or(true) {
            best = Some((width, url.to_string()));
        }
    }
    best.map(|(_, u)| u)
}

/// Best-effort image extraction across GraphQL response shapes.
fn find_image_url(value: &Value) -> Option<String> {
    let mut sources = Vec::new();
    find_all(value, "sources", &mut sources);
    for s in sources {
        if let Some(url) = image_from_sources(s) {
            return Some(url);
        }
    }
    let mut images = Vec::new();
    find_all(value, "images", &mut images);
    for imgs in images {
        if let Some(arr) = imgs.as_array() {
            if let Some(url) = arr
                .iter()
                .filter_map(|i| i.get("url").and_then(|u| u.as_str()))
                .next()
            {
                return Some(url.to_string());
            }
        }
    }
    None
}

fn parse_gql_artists(data: &Value) -> String {
    let mut names = Vec::new();
    if let Some(items) = data
        .pointer("/artists/items")
        .and_then(|v| v.as_array())
    {
        for item in items {
            if let Some(name) = item
                .pointer("/profile/name")
                .and_then(|v| v.as_str())
                .or_else(|| item.get("name").and_then(|v| v.as_str()))
            {
                if !name.is_empty() {
                    names.push(name.to_string());
                }
            }
        }
    }
    if names.is_empty() {
        if let Some(arr) = data.get("artists").and_then(|v| v.as_array()) {
            for item in arr {
                if let Some(name) = item.get("name").and_then(|v| v.as_str()) {
                    if !name.is_empty() {
                        names.push(name.to_string());
                    }
                }
            }
        }
    }
    names.join(", ")
}

fn parse_gql_track(data: &Value, uri_override: Option<&str>) -> Option<Track> {
    let uri = uri_override
        .map(|s| s.to_string())
        .or_else(|| data.get("uri").and_then(|v| v.as_str()).map(|s| s.to_string()))
        .or_else(|| data.get("_uri").and_then(|v| v.as_str()).map(|s| s.to_string()))
        .unwrap_or_default();
    let id = uri.rsplit(':').next().unwrap_or("").trim().to_string();
    let title = data
        .get("name")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_string();
    if id.is_empty() || title.is_empty() {
        return None;
    }
    let artist = parse_gql_artists(data);
    let album = data
        .pointer("/albumOfTrack/name")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let thumbnail = data
        .pointer("/albumOfTrack/coverArt")
        .and_then(find_image_url);
    let duration_ms = data
        .pointer("/trackDuration/totalMilliseconds")
        .and_then(|v| v.as_u64())
        .or_else(|| data.pointer("/duration/totalMilliseconds").and_then(|v| v.as_u64()))
        .or_else(|| data.get("durationMs").and_then(|v| v.as_u64()))
        .or_else(|| data.get("duration_ms").and_then(|v| v.as_u64()))
        .or_else(|| data.get("duration").and_then(|v| v.as_u64()).map(|s| s * 1000))
        .unwrap_or(0) as u32;
    Some(Track {
        id: format!("spotify:{id}"),
        title,
        artist,
        album,
        duration_ms,
        thumbnail,
        color: None,
        source: TrackSource::Spotify,
        stream_url: None,
    })
}

fn parse_rest_track(data: &Value) -> Option<Track> {
    let id = data.get("id").and_then(|v| v.as_str())?.to_string();
    let title = data.get("name").and_then(|v| v.as_str())?.to_string();
    let artist = data
        .get("artists")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|a| a.get("name").and_then(|n| n.as_str()))
                .collect::<Vec<_>>()
                .join(", ")
        })
        .unwrap_or_default();
    let album = data
        .pointer("/album/name")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let thumbnail = data
        .pointer("/album/images")
        .and_then(find_image_url);
    let duration_ms = data
        .get("duration_ms")
        .and_then(|v| v.as_u64())
        .unwrap_or(0) as u32;
    Some(Track {
        id: format!("spotify:{id}"),
        title,
        artist,
        album,
        duration_ms,
        thumbnail,
        color: None,
        source: TrackSource::Spotify,
        stream_url: None,
    })
}

fn parse_playlist_track_count(data: &Value) -> u32 {
    let candidates = [
        "/content/totalCount",
        "/contents/totalCount",
        "/tracks/totalCount",
        "/tracksV2/totalCount",
        "/totalCount",
        "/trackCount",
        "/numTracks",
    ];
    for path in candidates {
        if let Some(n) = data.pointer(path).and_then(|v| v.as_u64()) {
            return n as u32;
        }
    }
    let mut found = Vec::new();
    find_all(data, "totalCount", &mut found);
    for value in found {
        if let Some(n) = value.as_u64() {
            return n as u32;
        }
    }
    0
}

fn parse_rest_playlist(data: &Value) -> Option<Playlist> {
    let id = data.get("id").and_then(|v| v.as_str())?.to_string();
    let name = data.get("name").and_then(|v| v.as_str())?.to_string();
    let description = data
        .get("description")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string());
    let thumbnail = data.get("images").and_then(find_image_url);
    let track_count = data
        .pointer("/tracks/total")
        .and_then(|v| v.as_u64())
        .unwrap_or(0) as u32;
    let owner = data
        .pointer("/owner/display_name")
        .and_then(|v| v.as_str())
        .or_else(|| data.pointer("/owner/id").and_then(|v| v.as_str()))
        .unwrap_or("Spotify")
        .to_string();
    Some(Playlist {
        id: format!("spotify:{id}"),
        name,
        description,
        thumbnail,
        track_count,
        source: TrackSource::Spotify,
        owner,
    })
}

impl Spotify {
    pub fn new(auth: Arc<AuthStore>) -> Self {
        let http = Client::builder()
            .connect_timeout(std::time::Duration::from_secs(15))
            .timeout(std::time::Duration::from_secs(30))
            .build()
            .unwrap_or_else(|_| Client::new());
        Self { auth, http }
    }

    fn cookie_header(snapshot: &AuthState) -> Option<String> {
        let sp_dc = snapshot.spotify_sp_dc.as_deref()?.trim();
        if sp_dc.is_empty() {
            return None;
        }
        let mut cookie = format!("sp_dc={sp_dc}");
        if let Some(sp_key) = snapshot.spotify_sp_key.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            cookie.push_str("; sp_key=");
            cookie.push_str(sp_key);
        }
        Some(cookie)
    }

    fn fetch_totp_secret(&self) -> Result<(String, u64)> {
        let resp = self
            .http
            .get(SPOTIFY_TOTP_SECRETS_URL)
            .header(USER_AGENT, desktop_ua())
            .header(ACCEPT, "application/json")
            .send()?;
        if !resp.status().is_success() {
            bail!("Failed to fetch Spotify TOTP secrets ({})", resp.status().as_u16());
        }
        let list: Value = resp.json()?;
        let entries = list
            .as_array()
            .ok_or_else(|| anyhow!("Spotify TOTP secrets response is not an array"))?;
        let mut best: Option<(u64, String)> = None;
        for entry in entries {
            let v = entry.get("v").and_then(|x| x.as_u64()).unwrap_or(0);
            let secret_raw = entry.get("s").and_then(|x| x.as_str()).unwrap_or("");
            let decoded = match base32_decode(secret_raw) {
                Some(d) if !d.is_empty() => d,
                _ => continue,
            };
            let _ = decoded;
            if best.as_ref().map(|(bv, _)| v > *bv).unwrap_or(true) {
                best = Some((v, secret_raw.trim().to_string()));
            }
        }
        let (v, secret) = best.ok_or_else(|| anyhow!("No valid Spotify TOTP secret found"))?;
        Ok((secret, v))
    }

    fn fetch_token(&self) -> Result<String> {
        let snapshot = self.auth.snapshot();
        let cookie = Self::cookie_header(&snapshot)
            .ok_or_else(|| anyhow!("Spotify is not connected (missing sp_dc cookie)"))?;
        let (secret_raw, version) = self.fetch_totp_secret()?;
        let secret = base32_decode(&secret_raw)
            .ok_or_else(|| anyhow!("Spotify TOTP secret could not be decoded"))?;

        let server_resp = self
            .http
            .get(SPOTIFY_SERVER_TIME_URL)
            .header(USER_AGENT, desktop_ua())
            .header(ACCEPT, "application/json")
            .send()?;
        let server_json: Value = server_resp.json()?;
        let server_time = server_json
            .get("serverTime")
            .and_then(|v| v.as_i64())
            .ok_or_else(|| anyhow!("Spotify server-time response missing serverTime"))?;
        let totp = hotp(&secret, (server_time.max(0) as u64) / 30, 6);
        let totp_str = format!("{totp:06}");

        let url = format!(
            "{SPOTIFY_TOKEN_URL}?reason=transport&productType=web-player&totp={totp_str}&totpServer={totp_str}&totpVer={version}"
        );
        let resp = self
            .http
            .get(&url)
            .header(USER_AGENT, desktop_ua())
            .header(ACCEPT, "application/json, text/plain, */*")
            .header("Accept-Language", "en")
            .header(COOKIE, cookie)
            .header(REFERER, "https://open.spotify.com/")
            .header(ORIGIN, "https://open.spotify.com")
            .header("App-Platform", "WebPlayer")
            .send()?;
        let status = resp.status();
        let text = resp.text().unwrap_or_default();
        if !status.is_success() {
            bail!(
                "Spotify token request failed ({}): {}",
                status.as_u16(),
                text.chars().take(200).collect::<String>()
            );
        }
        let json: Value = serde_json::from_str(&text)
            .map_err(|e| anyhow!("Spotify token response was not JSON: {e}"))?;
        let is_anonymous = json
            .get("isAnonymous")
            .and_then(|v| v.as_bool())
            .unwrap_or(false);
        let access_token = json
            .get("accessToken")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        if is_anonymous || access_token.is_empty() {
            bail!("Spotify rejected the login cookies (anonymous token returned)");
        }
        let expires = json
            .get("accessTokenExpirationTimestampMs")
            .and_then(|v| v.as_i64())
            .unwrap_or_else(|| now_ms() + 3_600_000);
        let client_id = json
            .get("clientId")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string());
        self.auth.update(|s| {
            s.spotify_access_token = Some(access_token.clone());
            s.spotify_token_expires_at = Some(expires);
            if client_id.is_some() {
                s.spotify_client_id = client_id;
            }
        });
        Ok(access_token)
    }

    fn ensure_token(&self) -> Result<String> {
        let snapshot = self.auth.snapshot();
        if !snapshot.spotify_connected() {
            bail!("Spotify is not connected");
        }
        if let (Some(token), Some(expires)) = (
            snapshot.spotify_access_token.clone(),
            snapshot.spotify_token_expires_at,
        ) {
            if !token.is_empty() && expires > now_ms() + 30_000 {
                return Ok(token);
            }
        }
        self.fetch_token()
    }

    fn gql(&self, operation: &str, hash: &str, variables: Value) -> Result<Value> {
        let token = self.ensure_token()?;
        let body = json!({
            "variables": variables,
            "operationName": operation,
            "extensions": {
                "persistedQuery": { "version": 1, "sha256Hash": hash }
            }
        });
        let resp = self
            .http
            .post(SPOTIFY_GQL_URL)
            .header(AUTHORIZATION, format!("Bearer {token}"))
            .header("app-platform", "WebPlayer")
            .header(USER_AGENT, desktop_ua())
            .header(ORIGIN, "https://open.spotify.com")
            .header(REFERER, "https://open.spotify.com/")
            .header(ACCEPT, "application/json")
            .header("Accept-Language", "en")
            .header(CONTENT_TYPE, "application/json;charset=UTF-8")
            .json(&body)
            .send()?;
        let status = resp.status();
        let text = resp.text().unwrap_or_default();
        if !status.is_success() {
            bail!(
                "Spotify GraphQL {} failed ({}): {}",
                operation,
                status.as_u16(),
                text.chars().take(200).collect::<String>()
            );
        }
        let value: Value = serde_json::from_str(&text)
            .map_err(|e| anyhow!("Spotify GraphQL {operation} returned invalid JSON: {e}"))?;
        if let Some(errors) = value.get("errors").and_then(|v| v.as_array()) {
            if !errors.is_empty() {
                let msg = errors
                    .first()
                    .and_then(|e| e.get("message"))
                    .and_then(|m| m.as_str())
                    .unwrap_or("unknown error");
                bail!("Spotify GraphQL {operation} error: {msg}");
            }
        }
        if value.get("data").map(|d| d.is_null()).unwrap_or(true) {
            bail!("Spotify GraphQL {operation} returned no data");
        }
        Ok(value)
    }

    fn rest_get(&self, path: &str, query: &[(&str, String)]) -> Result<Value> {
        let token = self.ensure_token()?;
        let url = format!("{SPOTIFY_REST_BASE}/{path}");
        let mut headers = HeaderMap::new();
        headers.insert(AUTHORIZATION, HeaderValue::from_str(&format!("Bearer {token}"))?);
        headers.insert(USER_AGENT, HeaderValue::from_str(desktop_ua())?);
        headers.insert(ACCEPT, HeaderValue::from_static("application/json"));
        headers.insert("app-platform", HeaderValue::from_static("WebPlayer"));
        headers.insert(ORIGIN, HeaderValue::from_static("https://open.spotify.com"));
        headers.insert(REFERER, HeaderValue::from_static("https://open.spotify.com/"));
        let mut req: RequestBuilder = self.http.get(&url).headers(headers);
        if !query.is_empty() {
            let pairs: Vec<(&str, &str)> = query.iter().map(|(k, v)| (*k, v.as_str())).collect();
            req = req.query(&pairs);
        }
        let resp = req.send()?;
        let status = resp.status();
        let text = resp.text().unwrap_or_default();
        if !status.is_success() {
            bail!(
                "Spotify API {path} failed ({}): {}",
                status.as_u16(),
                text.chars().take(200).collect::<String>()
            );
        }
        serde_json::from_str(&text).map_err(|e| anyhow!("Spotify API {path} invalid JSON: {e}"))
    }

    pub fn me(&self) -> Result<SpotifyAccount> {
        let gql_result = self.gql("profileAttributes", HASH_PROFILE, json!({})).and_then(|resp| {
            let profile = resp
                .pointer("/data/me/profile")
                .ok_or_else(|| anyhow!("profileAttributes response missing profile"))?;
            let uri = profile.get("uri").and_then(|v| v.as_str()).unwrap_or("");
            let id = uri.rsplit(':').next().unwrap_or("").to_string();
            let name = profile
                .get("name")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let thumbnail = profile.get("avatar").and_then(find_image_url);
            if name.is_empty() && id.is_empty() {
                bail!("profileAttributes response was empty");
            }
            Ok(SpotifyAccount {
                id,
                name: if name.is_empty() { "Spotify".to_string() } else { name },
                thumbnail,
            })
        });
        let account = match gql_result {
            Ok(a) => a,
            Err(_) => {
                let me = self.rest_get("me", &[])?;
                let id = me.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();
                let name = me
                    .get("display_name")
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.is_empty())
                    .unwrap_or("Spotify")
                    .to_string();
                let thumbnail = me.get("images").and_then(find_image_url);
                SpotifyAccount { id, name, thumbnail }
            }
        };
        self.auth.update(|s| {
            s.spotify_account_id = Some(account.id.clone());
            s.spotify_account_name = Some(account.name.clone());
            s.spotify_account_thumbnail = account.thumbnail.clone();
        });
        Ok(account)
    }

    fn gql_liked_page(&self, limit: u32, offset: u32) -> Result<(Vec<Track>, usize, usize)> {
        let resp = self.gql(
            "fetchLibraryTracks",
            HASH_FETCH_LIBRARY_TRACKS,
            json!({ "offset": offset, "limit": limit }),
        )?;
        let items = resp
            .pointer("/data/me/library/tracks/items")
            .and_then(|v| v.as_array())
            .ok_or_else(|| anyhow!("fetchLibraryTracks response missing items"))?;
        let total = resp
            .pointer("/data/me/library/tracks/totalCount")
            .and_then(|v| v.as_u64())
            .unwrap_or((offset as usize + items.len()) as u64) as usize;
        let mut tracks = Vec::new();
        for elem in items {
            let Some(wrapper) = elem.get("track") else {
                continue;
            };
            let Some(data) = wrapper.get("data") else {
                continue;
            };
            let uri = wrapper
                .get("_uri")
                .and_then(|v| v.as_str())
                .or_else(|| wrapper.get("uri").and_then(|v| v.as_str()));
            if let Some(track) = parse_gql_track(data, uri) {
                tracks.push(track);
            }
        }
        Ok((tracks, items.len(), total))
    }

    fn gql_playlist_page(
        &self,
        playlist_id: &str,
        limit: u32,
        offset: u32,
    ) -> Result<(Vec<Track>, usize, usize)> {
        let resp = self.gql(
            "fetchPlaylist",
            HASH_FETCH_PLAYLIST,
            json!({
                "uri": format!("spotify:playlist:{playlist_id}"),
                "offset": offset,
                "limit": limit,
                "enableWatchFeedEntrypoint": false
            }),
        )?;
        let content = resp
            .pointer("/data/playlistV2/content")
            .ok_or_else(|| anyhow!("fetchPlaylist response missing content"))?;
        let items = content
            .get("items")
            .and_then(|v| v.as_array())
            .ok_or_else(|| anyhow!("fetchPlaylist response missing content items"))?;
        let total = content
            .get("totalCount")
            .and_then(|v| v.as_u64())
            .map(|n| n as usize)
            .unwrap_or(offset as usize + items.len());
        let mut tracks = Vec::new();
        for elem in items {
            let wrapper = elem
                .get("itemV2")
                .or_else(|| elem.get("track"))
                .or_else(|| elem.get("data").map(|_| elem));
            let Some(wrapper) = wrapper else {
                continue;
            };
            if let Some(typename) = wrapper.get("__typename").and_then(|v| v.as_str()) {
                if typename != "Track" && typename != "TrackResponseWrapper" && typename != "LocalTrack" {
                    continue;
                }
            }
            let data = wrapper.get("data").unwrap_or(wrapper);
            if let Some(data_type) = data.get("__typename").and_then(|v| v.as_str()) {
                if data_type != "Track" {
                    continue;
                }
            }
            let uri = wrapper
                .get("_uri")
                .and_then(|v| v.as_str())
                .or_else(|| wrapper.get("uri").and_then(|v| v.as_str()))
                .or_else(|| data.get("_uri").and_then(|v| v.as_str()))
                .or_else(|| data.get("uri").and_then(|v| v.as_str()));
            if uri.map(|u| u.starts_with("spotify:local:")).unwrap_or(false) {
                continue;
            }
            if let Some(track) = parse_gql_track(data, uri) {
                tracks.push(track);
            }
        }
        Ok((tracks, items.len(), total))
    }

    fn rest_playlist_tracks(&self, id: &str, offset: u32, limit: u32) -> Result<(Vec<Track>, usize, usize)> {
        let resp = self.rest_get(
            &format!("playlists/{id}/tracks"),
            &[("limit", limit.to_string()), ("offset", offset.to_string())],
        )?;
        let items = resp
            .get("items")
            .and_then(|v| v.as_array())
            .ok_or_else(|| anyhow!("Spotify playlist tracks response missing items"))?;
        let total = resp
            .get("total")
            .and_then(|v| v.as_u64())
            .map(|n| n as usize)
            .unwrap_or(offset as usize + items.len());
        let mut tracks = Vec::new();
        for item in items {
            if let Some(track) = item.get("track").and_then(parse_rest_track) {
                tracks.push(track);
            }
        }
        Ok((tracks, items.len(), total))
    }

    /// Fetch one raw slice of a playlist for progressive paging.
    /// Returns `(tracks, raw_items_consumed, total_raw_items)`.
    pub fn playlist_tracks_page(
        &self,
        playlist_id: &str,
        offset: u32,
        limit: u32,
    ) -> Result<(Vec<Track>, u32, u32)> {
        let id = playlist_id.strip_prefix("spotify:").unwrap_or(playlist_id).trim();
        if id.is_empty() {
            bail!("missing Spotify playlist id");
        }
        let limit = limit.clamp(1, 50);
        match self.gql_playlist_page(id, limit, offset) {
            Ok((tracks, raw_count, total)) => Ok((tracks, raw_count as u32, total as u32)),
            Err(_) => {
                let (tracks, raw_count, total) = self.rest_playlist_tracks(id, offset, limit.clamp(1, 100))?;
                Ok((tracks, raw_count as u32, total as u32))
            }
        }
    }

    pub fn playlist_tracks(&self, playlist_id: &str) -> Result<Vec<Track>> {
        let id = playlist_id.strip_prefix("spotify:").unwrap_or(playlist_id).trim();
        if id.is_empty() {
            bail!("missing Spotify playlist id");
        }
        let gql = (|| -> Result<Vec<Track>> {
            let mut all = Vec::new();
            let mut offset = 0usize;
            let mut total = usize::MAX;
            for _ in 0..100 {
                let (tracks, raw_count, page_total) =
                    self.gql_playlist_page(id, 50, offset as u32)?;
                total = page_total;
                all.extend(tracks);
                offset += raw_count;
                if raw_count == 0 || offset >= total || all.len() >= 5000 {
                    break;
                }
            }
            if all.is_empty() && total > 0 {
                bail!("Spotify playlist {id} returned no playable tracks");
            }
            Ok(all)
        })();
        match gql {
            Ok(tracks) => Ok(tracks),
            Err(_) => {
                let mut all = Vec::new();
                let mut offset = 0usize;
                let mut total = usize::MAX;
                for _ in 0..100 {
                    let (tracks, raw_count, page_total) =
                        self.rest_playlist_tracks(id, offset as u32, 50)?;
                    total = page_total;
                    all.extend(tracks);
                    offset += raw_count;
                    if raw_count == 0 || offset >= total || all.len() >= 5000 {
                        break;
                    }
                }
                Ok(all)
            }
        }
    }

    fn gql_playlists_page(&self, limit: u32, offset: u32) -> Result<(Vec<Playlist>, usize, usize)> {
        let resp = self.gql(
            "libraryV3",
            HASH_LIBRARY_V3,
            json!({
                "filters": ["Playlists"],
                "order": null,
                "textFilter": "",
                "features": ["LIKED_SONGS", "YOUR_EPISODES_V2", "PRERELEASES", "EVENTS"],
                "limit": limit,
                "offset": offset,
                "flatten": true,
                "expandedFolders": [],
                "folderUri": null,
                "includeFoldersWhenFlattening": false
            }),
        )?;
        let library_data = resp
            .pointer("/data/me/libraryV3")
            .ok_or_else(|| anyhow!("libraryV3 response missing data"))?;
        let items = library_data
            .get("items")
            .and_then(|v| v.as_array())
            .ok_or_else(|| anyhow!("libraryV3 response missing items"))?;
        let total = library_data
            .get("totalCount")
            .and_then(|v| v.as_u64())
            .map(|n| n as usize)
            .unwrap_or(offset as usize + items.len());
        let mut playlists = Vec::new();
        for elem in items {
            let Some(wrapper) = elem.get("item") else {
                continue;
            };
            if wrapper.get("__typename").and_then(|v| v.as_str()).unwrap_or("")
                != "PlaylistResponseWrapper"
            {
                continue;
            }
            let Some(data) = wrapper.get("data") else {
                continue;
            };
            let uri = data
                .get("uri")
                .and_then(|v| v.as_str())
                .or_else(|| wrapper.get("_uri").and_then(|v| v.as_str()))
                .or_else(|| wrapper.get("uri").and_then(|v| v.as_str()))
                .unwrap_or("");
            let id = uri.rsplit(':').next().unwrap_or("").trim();
            if id.is_empty() {
                continue;
            }
            let name = data.get("name").and_then(|v| v.as_str()).unwrap_or("").to_string();
            if name.is_empty() {
                continue;
            }
            let owner = data
                .pointer("/ownerV2/data/name")
                .and_then(|v| v.as_str())
                .unwrap_or("Spotify")
                .to_string();
            let track_count = parse_playlist_track_count(data);
            playlists.push(Playlist {
                id: format!("spotify:{id}"),
                name,
                description: data
                    .get("description")
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.is_empty())
                    .map(|s| s.to_string()),
                thumbnail: data.get("images").and_then(find_image_url),
                track_count,
                source: TrackSource::Spotify,
                owner,
            });
        }
        Ok((playlists, items.len(), total))
    }

    pub fn playlist_info(&self, playlist_id: &str) -> Result<Playlist> {
        let id = playlist_id.strip_prefix("spotify:").unwrap_or(playlist_id).trim();
        if id.is_empty() {
            bail!("missing Spotify playlist id");
        }
        let gql_result = self
            .gql(
                "fetchPlaylist",
                HASH_FETCH_PLAYLIST,
                json!({
                    "uri": format!("spotify:playlist:{id}"),
                    "offset": 0,
                    "limit": 25,
                    "enableWatchFeedEntrypoint": true
                }),
            )
            .and_then(|resp| {
                let p = resp
                    .pointer("/data/playlistV2")
                    .ok_or_else(|| anyhow!("fetchPlaylist response missing playlistV2"))?;
                let name = p.get("name").and_then(|v| v.as_str()).unwrap_or("").to_string();
                if name.is_empty() {
                    bail!("playlist has no name");
                }
                let owner = p
                    .pointer("/ownerV2/data/name")
                    .and_then(|v| v.as_str())
                    .unwrap_or("Spotify")
                    .to_string();
                let thumbnail = p.get("images").and_then(find_image_url);
                let track_count = parse_playlist_track_count(p);
                Ok(Playlist {
                    id: format!("spotify:{id}"),
                    name,
                    description: p
                        .get("description")
                        .and_then(|v| v.as_str())
                        .filter(|s| !s.is_empty())
                        .map(|s| s.to_string()),
                    thumbnail,
                    track_count,
                    source: TrackSource::Spotify,
                    owner,
                })
            });
        match gql_result {
            Ok(p) => Ok(p),
            Err(_) => {
                let resp = self.rest_get(&format!("playlists/{id}"), &[])?;
                parse_rest_playlist(&resp).ok_or_else(|| anyhow!("Spotify playlist {id} not found"))
            }
        }
    }

    fn fetch_playlists(&self, fill_counts: bool) -> Result<Vec<Playlist>> {
        if !self.auth.snapshot().spotify_connected() {
            return Ok(Vec::new());
        }
        let gql = (|| -> Result<Vec<Playlist>> {
            let mut all = Vec::new();
            let mut offset = 0usize;
            let mut total = usize::MAX;
            for _ in 0..100 {
                let (playlists, raw_count, page_total) = self.gql_playlists_page(50, offset as u32)?;
                total = page_total;
                all.extend(playlists);
                offset += raw_count;
                if raw_count == 0 || offset >= total || all.len() >= 2000 {
                    break;
                }
            }
            Ok(all)
        })();
        match gql {
            Ok(mut playlists) => {
                if fill_counts {
                    self.fill_missing_counts(&mut playlists);
                }
                Ok(playlists)
            }
            Err(_) => {
                let mut all = Vec::new();
                let mut offset = 0usize;
                let mut total = usize::MAX;
                for _ in 0..100 {
                    let resp = self.rest_get(
                        "me/playlists",
                        &[("limit", "50".to_string()), ("offset", offset.to_string())],
                    )?;
                    let items = resp
                        .get("items")
                        .and_then(|v| v.as_array())
                        .ok_or_else(|| anyhow!("Spotify playlists response missing items"))?;
                    total = resp
                        .get("total")
                        .and_then(|v| v.as_u64())
                        .map(|n| n as usize)
                        .unwrap_or(offset + items.len());
                    for item in items {
                        if let Some(p) = parse_rest_playlist(item) {
                            all.push(p);
                        }
                    }
                    offset += items.len();
                    if items.is_empty() || offset >= total || all.len() >= 2000 {
                        break;
                    }
                }
                if fill_counts {
                    self.fill_missing_counts(&mut all);
                }
                Ok(all)
            }
        }
    }

    fn home_playlist_ids(&self) -> Result<Vec<String>> {
        let resp = self.gql(
            "home",
            HASH_HOME,
            json!({
                "homeEndUserIntegration": "INTEGRATION_WEB_PLAYER",
                "timeZone": "UTC",
                "sp_t": "",
                "facet": "",
                "sectionItemsLimit": 20,
                "includeEpisodeContentRatingsV2": false
            }),
        )?;
        let mut wrappers = Vec::new();
        find_all(&resp, "PlaylistResponseWrapper", &mut wrappers);
        let mut ids = Vec::new();
        for wrapper in wrappers {
            let inner = wrapper.get("data").unwrap_or(wrapper);
            let Some(uri) = inner.get("uri").and_then(|v| v.as_str()) else {
                continue;
            };
            if let Some(id) = uri.strip_prefix("spotify:playlist:") {
                if !id.is_empty() && !ids.contains(&id.to_string()) {
                    ids.push(id.to_string());
                }
            }
        }
        Ok(ids)
    }
    pub fn fill_missing_counts(&self, playlists: &mut [Playlist]) {
        let missing: Vec<(usize, String)> = playlists
            .iter()
            .enumerate()
            .filter(|(_, p)| p.track_count == 0)
            .map(|(i, p)| (i, p.id.clone()))
            .collect();
        if missing.is_empty() {
            return;
        }
        let results = Mutex::new(Vec::new());
        // Bounded worker pool: chunks of four used to spawn one thread per
        // chunk, which for a large library fired dozens of requests at once.
        let next = AtomicUsize::new(0);
        let workers = 6.min(missing.len());
        std::thread::scope(|scope| {
            for _ in 0..workers {
                scope.spawn(|| loop {
                    let index = next.fetch_add(1, Ordering::Relaxed);
                    let Some((position, id)) = missing.get(index) else {
                        break;
                    };
                    if let Ok(info) = self.playlist_info(id) {
                        if info.track_count > 0 {
                            if let Ok(mut guard) = results.lock() {
                                guard.push((*position, info.track_count));
                            }
                        }
                    }
                });
            }
        });
        if let Ok(guard) = results.into_inner() {
            for (index, count) in guard {
                if let Some(p) = playlists.get_mut(index) {
                    p.track_count = count;
                }
            }
        }
    }
}

impl Spotify {
    /// Add or remove a track from the user's Spotify liked songs.
    pub fn set_liked(&self, track_id: &str, liked: bool) -> Result<()> {
        let id = track_id
            .strip_prefix("spotify:")
            .unwrap_or(track_id)
            .trim();
        if id.is_empty() {
            bail!("missing Spotify track id");
        }
        let token = self.ensure_token()?;
        let url = format!("{SPOTIFY_REST_BASE}/me/tracks");
        let req = if liked {
            self.http.put(&url)
        } else {
            self.http.delete(&url)
        };
        let resp = req
            .query(&[("ids", id)])
            .header(AUTHORIZATION, format!("Bearer {token}"))
            .header(USER_AGENT, desktop_ua())
            .header(ACCEPT, "application/json")
            .header("app-platform", "WebPlayer")
            .header(ORIGIN, "https://open.spotify.com")
            .header(REFERER, "https://open.spotify.com/")
            .send()?;
        let status = resp.status();
        if !status.is_success() {
            let text = resp.text().unwrap_or_default();
            bail!(
                "Spotify like update failed ({}): {}",
                status.as_u16(),
                text.chars().take(200).collect::<String>()
            );
        }
        Ok(())
    }
}

impl Spotify {
    pub fn get_track_stream(&self, track_id: &str) -> Result<crate::TrackStream> {
        self.get_track_stream_resolved(track_id).map(|(stream, _)| stream)
    }

    /// Resolve a stream and, when Spotify's preview endpoint is unavailable or
    /// returns no preview, also return the matched YouTube Music track id so
    /// callers can persist it and avoid re-searching on every play.
    pub fn get_track_stream_resolved(
        &self,
        track_id: &str,
    ) -> Result<(crate::TrackStream, Option<String>)> {
        let id = track_id
            .strip_prefix("spotify:")
            .unwrap_or(track_id)
            .trim();
        if id.is_empty() {
            bail!("missing Spotify track id");
        }
        let track = self.rest_get(&format!("tracks/{id}"), &[])?;
        if let Some(preview) = track
            .get("preview_url")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
        {
            return Ok((
                crate::TrackStream {
                    url: preview.to_string(),
                    user_agent: None,
                    referer: None,
                },
                None,
            ));
        }
        let title = track.get("name").and_then(|v| v.as_str()).unwrap_or("");
        let artist = track
            .get("artists")
            .and_then(|v| v.as_array())
            .and_then(|arr| arr.first())
            .and_then(|a| a.get("name"))
            .and_then(|v| v.as_str())
            .unwrap_or("");
        if title.is_empty() {
            bail!("Spotify track {id} has no preview and no metadata");
        }
        let artist = track
            .get("artists")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|a| a.get("name").and_then(|v| v.as_str()))
                    .collect::<Vec<_>>()
                    .join(", ")
            })
            .unwrap_or_else(|| artist.to_string());
        let album = track
            .pointer("/album/name")
            .and_then(|v| v.as_str())
            .unwrap_or("");
        let duration_ms = track
            .get("duration_ms")
            .and_then(|v| v.as_u64())
            .unwrap_or(0)
            .min(u32::MAX as u64) as u32;
        let yt = YouTubeMusic::new(self.auth.clone());
        let (stream, matched) = yt
            .resolve_best_match_stream(title, &artist, album, duration_ms)
            .map_err(|e| anyhow!("No playable match found for Spotify track {id}: {e}"))?;
        Ok((stream, Some(matched.id)))
    }

    fn search_desktop(&self, query: &str, limit: u32) -> Result<Value> {
        let q = query.trim();
        if q.is_empty() {
            bail!("missing search query");
        }
        self.gql(
            "searchDesktop",
            HASH_SEARCH_DESKTOP,
            json!({
                "searchTerm": q,
                "offset": 0,
                "limit": limit,
                "numberOfTopResults": 10,
                "includeAudiobooks": false,
                "includeArtistHasConcertsField": false,
                "includePreReleases": false,
                "includeLocalConcertsField": false,
                "includeAuthors": false
            }),
        )
    }

    pub fn artist_catalog(&self, name: &str) -> Result<(Artist, Vec<Album>, Vec<Track>)> {
        if !self.auth.snapshot().spotify_connected() {
            bail!("Spotify is not connected");
        }
        let q = name.trim();
        if q.is_empty() {
            bail!("missing artist name");
        }
        let resp = self.search_desktop(q, 50)?;
        let target_key = spotify_name_key(q);
        let mut matched_artist: Option<Artist> = None;
        let mut fallback_artist: Option<Artist> = None;
        if let Some(items) = resp
            .pointer("/data/searchV2/artists/items")
            .and_then(|v| v.as_array())
        {
            for item in items {
                let Some(data) = item.get("data") else {
                    continue;
                };
                if data.get("__typename").and_then(|v| v.as_str()).unwrap_or("") != "Artist" {
                    continue;
                }
                let Some(artist_name) = data
                    .pointer("/profile/name")
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                else {
                    continue;
                };
                let uri = data.get("uri").and_then(|v| v.as_str()).unwrap_or("");
                let id = uri.strip_prefix("spotify:artist:").unwrap_or(uri);
                if id.is_empty() {
                    continue;
                }
                let candidate = Artist {
                    id: format!("spotify:{id}"),
                    name: artist_name.to_string(),
                    thumbnail: data.get("visuals").and_then(find_image_url),
                    source: TrackSource::Spotify,
                };
                if spotify_name_key(artist_name) == target_key {
                    matched_artist = Some(candidate);
                    break;
                }
                if fallback_artist.is_none() {
                    fallback_artist = Some(candidate);
                }
            }
        }
        let artist = matched_artist
            .or(fallback_artist)
            .ok_or_else(|| anyhow!("artist not found on Spotify: {q}"))?;
        let artist_key = spotify_name_key(&artist.name);

        let mut albums: Vec<Album> = Vec::new();
        let mut seen_albums = HashSet::new();
        if let Some(items) = resp
            .pointer("/data/searchV2/albumsV2/items")
            .and_then(|v| v.as_array())
        {
            for item in items {
                let Some(data) = item.get("data") else {
                    continue;
                };
                if data.get("__typename").and_then(|v| v.as_str()).unwrap_or("") != "Album" {
                    continue;
                }
                let names = gql_artist_names(data);
                let Some(primary) = names.first() else {
                    continue;
                };
                if spotify_name_key(primary) != artist_key {
                    continue;
                }
                let uri = data.get("uri").and_then(|v| v.as_str()).unwrap_or("");
                let Some(id) = uri
                    .strip_prefix("spotify:album:")
                    .filter(|s| !s.is_empty())
                else {
                    continue;
                };
                let Some(title) = data
                    .get("name")
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                else {
                    continue;
                };
                let album_id = format!("spotify:{id}");
                if !seen_albums.insert(album_id.clone()) {
                    continue;
                }
                albums.push(Album {
                    id: album_id,
                    title: title.to_string(),
                    artist: if names.is_empty() {
                        artist.name.clone()
                    } else {
                        names.join(", ")
                    },
                    year: data
                        .pointer("/date/year")
                        .and_then(|v| v.as_u64())
                        .map(|n| n as u32),
                    thumbnail: data.get("coverArt").and_then(find_image_url),
                    source: TrackSource::Spotify,
                });
            }
        }

        let mut tracks: Vec<Track> = Vec::new();
        let mut seen_tracks = HashSet::new();
        if let Some(items) = resp
            .pointer("/data/searchV2/tracksV2/items")
            .and_then(|v| v.as_array())
        {
            for elem in items {
                let Some(wrapper) = elem.get("item") else {
                    continue;
                };
                if wrapper.get("__typename").and_then(|v| v.as_str()).unwrap_or("")
                    != "TrackResponseWrapper"
                {
                    continue;
                }
                let Some(data) = wrapper.get("data") else {
                    continue;
                };
                if data.get("__typename").and_then(|v| v.as_str()).unwrap_or("Track") != "Track" {
                    continue;
                }
                let names = gql_artist_names(data);
                if !names.iter().any(|n| spotify_name_key(n) == artist_key) {
                    continue;
                }
                let uri = wrapper
                    .get("_uri")
                    .and_then(|v| v.as_str())
                    .or_else(|| wrapper.get("uri").and_then(|v| v.as_str()))
                    .or_else(|| data.get("uri").and_then(|v| v.as_str()));
                if let Some(track) = parse_gql_track(data, uri) {
                    if seen_tracks.insert(track.id.clone()) {
                        tracks.push(track);
                    }
                }
            }
        }
        albums.sort_by(|a, b| {
            b.year
                .unwrap_or(0)
                .cmp(&a.year.unwrap_or(0))
                .then_with(|| a.title.to_lowercase().cmp(&b.title.to_lowercase()))
        });
        Ok((artist, albums, tracks))
    }

    pub fn album_detail(&self, title: &str, artist: &str) -> Result<(Album, Vec<Track>)> {
        if !self.auth.snapshot().spotify_connected() {
            bail!("Spotify is not connected");
        }
        let album_title = title.trim();
        if album_title.is_empty() {
            bail!("missing album title");
        }
        let artist_name = artist.trim();
        let query = if artist_name.is_empty() {
            album_title.to_string()
        } else {
            format!("{album_title} {artist_name}")
        };
        let resp = self.search_desktop(&query, 50)?;
        let title_key = spotify_name_key(album_title);
        let artist_key = spotify_name_key(artist_name);
        let artist_matches = |names: &[String]| {
            if artist_key.is_empty() {
                return true;
            }
            names.iter().any(|n| {
                let key = spotify_name_key(n);
                key == artist_key || credit_has_name(n, &artist_key)
            })
        };

        let mut album_meta: Option<Album> = None;
        if let Some(items) = resp
            .pointer("/data/searchV2/albumsV2/items")
            .and_then(|v| v.as_array())
        {
            for item in items {
                let Some(data) = item.get("data") else {
                    continue;
                };
                if data.get("__typename").and_then(|v| v.as_str()).unwrap_or("") != "Album" {
                    continue;
                }
                let names = gql_artist_names(data);
                if !artist_matches(&names) {
                    continue;
                }
                let Some(name) = data
                    .get("name")
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                else {
                    continue;
                };
                if spotify_name_key(name) != title_key {
                    continue;
                }
                let uri = data.get("uri").and_then(|v| v.as_str()).unwrap_or("");
                let id = uri.strip_prefix("spotify:album:").unwrap_or(uri);
                album_meta = Some(Album {
                    id: if id.is_empty() {
                        format!("spotify:album:{}", title_key.replace(' ', "-"))
                    } else {
                        format!("spotify:{id}")
                    },
                    title: name.to_string(),
                    artist: if names.is_empty() {
                        artist_name.to_string()
                    } else {
                        names.join(", ")
                    },
                    year: data
                        .pointer("/date/year")
                        .and_then(|v| v.as_u64())
                        .map(|n| n as u32),
                    thumbnail: data.get("coverArt").and_then(find_image_url),
                    source: TrackSource::Spotify,
                });
                break;
            }
        }

        let mut tracks: Vec<Track> = Vec::new();
        let mut seen_tracks = HashSet::new();
        if let Some(items) = resp
            .pointer("/data/searchV2/tracksV2/items")
            .and_then(|v| v.as_array())
        {
            for elem in items {
                let Some(wrapper) = elem.get("item") else {
                    continue;
                };
                if wrapper.get("__typename").and_then(|v| v.as_str()).unwrap_or("")
                    != "TrackResponseWrapper"
                {
                    continue;
                }
                let Some(data) = wrapper.get("data") else {
                    continue;
                };
                if data.get("__typename").and_then(|v| v.as_str()).unwrap_or("Track") != "Track" {
                    continue;
                }
                let album_name = data
                    .pointer("/albumOfTrack/name")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .trim();
                if spotify_name_key(album_name) != title_key {
                    continue;
                }
                let names = gql_artist_names(data);
                if !artist_matches(&names) {
                    continue;
                }
                let uri = wrapper
                    .get("_uri")
                    .and_then(|v| v.as_str())
                    .or_else(|| wrapper.get("uri").and_then(|v| v.as_str()))
                    .or_else(|| data.get("uri").and_then(|v| v.as_str()));
                if let Some(track) = parse_gql_track(data, uri) {
                    if seen_tracks.insert(track.id.clone()) {
                        tracks.push(track);
                    }
                }
            }
        }
        if tracks.is_empty() {
            bail!("no Spotify tracks found for album {album_title}");
        }
        let album = album_meta.unwrap_or_else(|| Album {
            id: format!("spotify:album:{}", title_key.replace(' ', "-")),
            title: album_title.to_string(),
            artist: artist_name.to_string(),
            year: None,
            thumbnail: tracks.first().and_then(|t| t.thumbnail.clone()),
            source: TrackSource::Spotify,
        });
        Ok((album, tracks))
    }
}

fn spotify_name_key(value: &str) -> String {
    value
        .trim()
        .to_lowercase()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn credit_has_name(credit: &str, target_key: &str) -> bool {
    let credit_key = spotify_name_key(credit);
    if credit_key.is_empty() || target_key.is_empty() {
        return false;
    }
    if credit_key == target_key {
        return true;
    }
    let is_boundary = |c: Option<char>| c.map(|ch| !ch.is_alphanumeric()).unwrap_or(true);
    let mut offset = 0usize;
    while let Some(found) = credit_key[offset..].find(target_key) {
        let start = offset + found;
        let end = start + target_key.len();
        let before = credit_key[..start].chars().last();
        let after = credit_key[end..].chars().next();
        if is_boundary(before) && is_boundary(after) {
            return true;
        }
        offset = end;
        if offset >= credit_key.len() {
            break;
        }
    }
    false
}

fn gql_artist_names(data: &Value) -> Vec<String> {
    let mut names: Vec<String> = Vec::new();
    if let Some(items) = data
        .pointer("/artists/items")
        .and_then(|v| v.as_array())
    {
        for item in items {
            if let Some(name) = item
                .pointer("/profile/name")
                .and_then(|v| v.as_str())
                .or_else(|| item.get("name").and_then(|v| v.as_str()))
                .map(str::trim)
                .filter(|s| !s.is_empty())
            {
                if !names.iter().any(|existing| existing == name) {
                    names.push(name.to_string());
                }
            }
        }
    }
    if names.is_empty() {
        if let Some(arr) = data.get("artists").and_then(|v| v.as_array()) {
            for item in arr {
                if let Some(name) = item
                    .get("name")
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                {
                    if !names.iter().any(|existing| existing == name) {
                        names.push(name.to_string());
                    }
                }
            }
        }
    }
    names
}

impl Spotify {
    /// Playlists from the first pages only, without the per-playlist info
    /// requests that fill missing track counts. Startup UI needs the list fast;
    /// sync fills counts in the background.
    pub fn playlists_fast(&self) -> Result<Vec<Playlist>> {
        self.fetch_playlists(false)
    }
}

impl Provider for Spotify {
    fn name(&self) -> &str {
        "Spotify"
    }

    fn source(&self) -> TrackSource {
        TrackSource::Spotify
    }

    fn browse(&self) -> Result<Vec<Track>> {
        if !self.auth.snapshot().spotify_connected() {
            return Ok(Vec::new());
        }
        let mut tracks = self.get_library().unwrap_or_default();
        if !tracks.is_empty() {
            tracks.truncate(24);
            return Ok(tracks);
        }
        // Fall back to tracks from the user's home feed playlists.
        for id in self.home_playlist_ids().unwrap_or_default().into_iter().take(2) {
            if let Ok(mut list) = self.playlist_tracks(&id) {
                tracks.append(&mut list);
            }
            if tracks.len() >= 18 {
                break;
            }
        }
        tracks.truncate(24);
        Ok(tracks)
    }

    fn search(&self, query: &str, limit: u32) -> Result<Vec<Track>> {
        let q = query.trim();
        if q.is_empty() {
            return Ok(Vec::new());
        }
        let gql_result = self
            .gql(
                "searchDesktop",
                HASH_SEARCH_DESKTOP,
                json!({
                    "searchTerm": q,
                    "offset": 0,
                    "limit": limit,
                    "numberOfTopResults": 5,
                    "includeAudiobooks": false,
                    "includeArtistHasConcertsField": false,
                    "includePreReleases": false,
                    "includeLocalConcertsField": false,
                    "includeAuthors": false
                }),
            )
            .and_then(|resp| {
                let items = resp
                    .pointer("/data/searchV2/tracksV2/items")
                    .and_then(|v| v.as_array())
                    .ok_or_else(|| anyhow!("searchDesktop response missing tracksV2 items"))?;
                let mut tracks = Vec::new();
                for elem in items {
                    let Some(wrapper) = elem.get("item") else {
                        continue;
                    };
                    let typename = wrapper.get("__typename").and_then(|v| v.as_str()).unwrap_or("");
                    if typename != "TrackResponseWrapper" {
                        continue;
                    }
                    let Some(data) = wrapper.get("data") else {
                        continue;
                    };
                    if data.get("__typename").and_then(|v| v.as_str()).unwrap_or("Track") != "Track" {
                        continue;
                    }
                    let uri = wrapper
                        .get("_uri")
                        .and_then(|v| v.as_str())
                        .or_else(|| wrapper.get("uri").and_then(|v| v.as_str()));
                    if let Some(track) = parse_gql_track(data, uri) {
                        tracks.push(track);
                    }
                }
                if tracks.is_empty() {
                    bail!("search returned no tracks");
                }
                Ok(tracks)
            });
        match gql_result {
            Ok(tracks) => Ok(tracks),
            Err(_) => {
                let resp = self.rest_get(
                    "search",
                    &[
                        ("q", q.to_string()),
                        ("type", "track".to_string()),
                        ("limit", limit.to_string()),
                    ],
                )?;
                let items = resp
                    .pointer("/tracks/items")
                    .and_then(|v| v.as_array())
                    .ok_or_else(|| anyhow!("Spotify search response missing tracks"))?;
                Ok(items.iter().filter_map(parse_rest_track).collect())
            }
        }
    }

    fn get_track_url(&self, track_id: &str) -> Result<String> {
        self.get_track_stream(track_id).map(|s| s.url)
    }

    fn get_library(&self) -> Result<Vec<Track>> {
        if !self.auth.snapshot().spotify_connected() {
            return Ok(Vec::new());
        }
        let gql = (|| -> Result<Vec<Track>> {
            const PAGE: usize = 50;
            const MAX_TRACKS: usize = 5000;
            let (first_tracks, first_raw, total) = self.gql_liked_page(PAGE as u32, 0)?;
            let mut pages: Vec<(usize, Vec<Track>)> = vec![(0, first_tracks)];
            if first_raw > 0 && total > first_raw {
                // Offset paging is independent per page: fetch the rest in
                // parallel (bounded) instead of 100 sequential requests.
                let offsets: Vec<usize> = (PAGE..total.min(MAX_TRACKS))
                    .step_by(PAGE)
                    .collect();
                let next = AtomicUsize::new(0);
                let fetched = Mutex::new(Vec::new());
                let first_error: Mutex<Option<anyhow::Error>> = Mutex::new(None);
                let workers = 4.min(offsets.len());
                std::thread::scope(|scope| {
                    for _ in 0..workers {
                        scope.spawn(|| loop {
                            let index = next.fetch_add(1, Ordering::Relaxed);
                            let Some(offset) = offsets.get(index) else {
                                break;
                            };
                            match self.gql_liked_page(PAGE as u32, *offset as u32) {
                                Ok((tracks, raw_count, _)) => {
                                    if raw_count > 0 {
                                        if let Ok(mut guard) = fetched.lock() {
                                            guard.push((*offset, tracks));
                                        }
                                    }
                                }
                                Err(e) => {
                                    if let Ok(mut guard) = first_error.lock() {
                                        if guard.is_none() {
                                            *guard = Some(e);
                                        }
                                    }
                                    break;
                                }
                            }
                        });
                    }
                });
                if let Ok(guard) = first_error.into_inner() {
                    if let Some(err) = guard {
                        return Err(err);
                    }
                }
                if let Ok(mut fetched) = fetched.into_inner() {
                    fetched.sort_by_key(|(offset, _)| *offset);
                    pages.extend(fetched);
                }
            }
            let mut all = Vec::new();
            for (_, tracks) in pages {
                all.extend(tracks);
                if all.len() >= MAX_TRACKS {
                    all.truncate(MAX_TRACKS);
                    break;
                }
            }
            Ok(all)
        })();
        match gql {
            Ok(tracks) => Ok(tracks),
            Err(_) => {
                let mut all = Vec::new();
                let mut offset = 0usize;
                let mut total = usize::MAX;
                for _ in 0..100 {
                    let resp = self.rest_get(
                        "me/tracks",
                        &[("limit", "50".to_string()), ("offset", offset.to_string())],
                    )?;
                    let items = resp
                        .get("items")
                        .and_then(|v| v.as_array())
                        .ok_or_else(|| anyhow!("Spotify liked tracks response missing items"))?;
                    total = resp
                        .get("total")
                        .and_then(|v| v.as_u64())
                        .map(|n| n as usize)
                        .unwrap_or(offset + items.len());
                    for item in items {
                        if let Some(track) = item.get("track").and_then(parse_rest_track) {
                            all.push(track);
                        }
                    }
                    offset += items.len();
                    if items.is_empty() || offset >= total || all.len() >= 5000 {
                        break;
                    }
                }
                Ok(all)
            }
        }
    }

    fn get_playlists(&self) -> Result<Vec<Playlist>> {
        self.fetch_playlists(true)
    }

    fn import_playlist(&self, playlist_id: &str) -> Result<Playlist> {
        self.playlist_info(playlist_id)
    }
}
