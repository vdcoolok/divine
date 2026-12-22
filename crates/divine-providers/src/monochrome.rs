//! Monochrome provider: catalog search plus session-gated lossless listen URLs.

use crate::TrackStream;
use anyhow::{anyhow, bail, Result};
use divine_core::auth::{load_json, save_json};
use divine_core::models::{Album, Artist, Track, TrackSource};
use reqwest::blocking::Client;
use reqwest::header::{HeaderMap, ACCEPT, LOCATION, RETRY_AFTER};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashSet;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

pub const API_ROOT: &str = "https://apiv2.monochrome.st";
pub const SESSION_ENDPOINT: &str = "https://apiv2.monochrome.st/session";
pub const RENEW_MARGIN_SECS: i64 = 30 * 60;

const SEARCH_TIMEOUT: Duration = Duration::from_secs(15);
const LISTEN_TIMEOUT: Duration = Duration::from_secs(20);
const SESSION_TIMEOUT: Duration = Duration::from_secs(20);
const MAX_RATE_LIMIT_WAITS: u32 = 6;
const USER_AGENT_VALUE: &str =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct MonochromeSessionStatus {
    pub has_session: bool,
    pub expires: i64,
    pub valid: bool,
    pub needs_refresh: bool,
}

#[derive(Debug, Clone, Default, Serialize)]
pub struct MonochromeCatalog {
    pub tracks: Vec<Track>,
    pub artists: Vec<Artist>,
    pub releases: Vec<Album>,
}

#[derive(Debug, Clone, Serialize)]
pub struct MonochromeArtistDetail {
    pub artist: Artist,
    pub albums: Vec<Album>,
    pub tracks: Vec<Track>,
    pub bio: Option<String>,
    pub genres: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct MonochromeReleaseDetail {
    pub album: Album,
    pub tracks: Vec<Track>,
    pub description: Option<String>,
    pub label: Option<String>,
    pub release_type: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
struct StoredSession {
    session: String,
    expires: i64,
}

pub struct MonochromeSessionStore {
    path: PathBuf,
    state: Mutex<StoredSession>,
}

impl MonochromeSessionStore {
    pub fn open(path: impl Into<PathBuf>) -> Self {
        let path = path.into();
        let state: StoredSession = load_json(&path);
        Self {
            path,
            state: Mutex::new(state),
        }
    }

    pub fn memory() -> Self {
        Self {
            path: PathBuf::new(),
            state: Mutex::new(StoredSession::default()),
        }
    }

    fn status_of(stored: &StoredSession) -> MonochromeSessionStatus {
        let now = now_secs();
        let has_session = !stored.session.trim().is_empty();
        // A fresh empty session means the backend reported enforcement is off.
        let valid = stored.expires > now;
        let needs_refresh = !valid || stored.expires - RENEW_MARGIN_SECS <= now;
        MonochromeSessionStatus {
            has_session,
            expires: stored.expires,
            valid,
            needs_refresh,
        }
    }

    pub fn snapshot(&self) -> MonochromeSessionStatus {
        let guard = self.state.lock().unwrap_or_else(|e| e.into_inner());
        Self::status_of(&guard)
    }

    pub fn current_session(&self) -> Option<String> {
        let guard = self.state.lock().unwrap_or_else(|e| e.into_inner());
        if Self::status_of(&guard).valid {
            Some(guard.session.clone())
        } else {
            None
        }
    }

    fn store(&self, next: StoredSession) -> MonochromeSessionStatus {
        if !self.path.as_os_str().is_empty() {
            let _ = save_json(&self.path, &next);
        }
        let mut guard = self.state.lock().unwrap_or_else(|e| e.into_inner());
        *guard = next;
        Self::status_of(&guard)
    }

    pub fn exchange_token(&self, token: &str) -> Result<MonochromeSessionStatus, String> {
        let token = token.trim();
        if token.is_empty() {
            return Err("missing verification token".to_string());
        }
        let http = build_client(SESSION_TIMEOUT, true);
        let resp = http
            .post(SESSION_ENDPOINT)
            .header(ACCEPT, "application/json")
            .json(&json!({ "token": token }))
            .send()
            .map_err(|e| format!("monochrome session request failed: {e}"))?;
        let status = resp.status();
        let body = resp.text().unwrap_or_default();
        if !status.is_success() {
            return Err(format!(
                "monochrome session HTTP {}: {}",
                status.as_u16(),
                clip(&body, 180)
            ));
        }
        let value: Value = serde_json::from_str(&body)
            .map_err(|e| format!("invalid monochrome session response: {e}"))?;
        let session = value
            .get("session")
            .and_then(Value::as_str)
            .map(str::trim)
            .unwrap_or("");
        let now = now_secs();
        let expires = if session.is_empty() {
            // An empty session means the backend isn't enforcing right now; recheck later.
            now + RENEW_MARGIN_SECS + 600
        } else {
            let parsed = parse_expires(value.get("expires"))
                .map(|v| if v > 10_000_000_000 { v / 1000 } else { v })
                .unwrap_or(0);
            if parsed > now {
                parsed
            } else {
                now + 6 * 3600
            }
        };
        Ok(self.store(StoredSession {
            session: session.to_string(),
            expires,
        }))
    }

    pub fn clear(&self) -> MonochromeSessionStatus {
        self.store(StoredSession::default())
    }
}

pub struct Monochrome {
    session: Arc<MonochromeSessionStore>,
    http: Client,
    listen_http: Client,
}

impl Monochrome {
    pub fn new(session: Arc<MonochromeSessionStore>) -> Self {
        Self {
            session,
            http: build_client(SEARCH_TIMEOUT, true),
            listen_http: build_client(LISTEN_TIMEOUT, false),
        }
    }

    pub fn search(&self, query: &str, limit: u32) -> Result<Vec<Track>> {
        let q = query.trim();
        if q.is_empty() {
            return Ok(Vec::new());
        }
        let lim = limit.clamp(1, 100);
        let mut url = format!(
            "{API_ROOT}/catalog/search/tracks?q={}&limit={lim}",
            urlencoding::encode(q)
        );
        if let Some(session) = self.session.current_session() {
            if !session.is_empty() {
                url.push_str("&s=");
                url.push_str(&urlencoding::encode(&session));
            }
        }
        let resp = self
            .http
            .get(&url)
            .header(ACCEPT, "application/json")
            .send()
            .map_err(|e| anyhow!("monochrome search request failed: {e}"))?;
        let status = resp.status();
        if !status.is_success() {
            bail!("monochrome search HTTP {}", status.as_u16());
        }
        let value: Value = resp
            .json()
            .map_err(|e| anyhow!("invalid monochrome search response: {e}"))?;
        Ok(parse_search_tracks(&value, lim as usize))
    }

    fn catalog_url(&self, path_and_query: &str) -> String {
        let mut url = format!("{API_ROOT}{path_and_query}");
        if let Some(session) = self.session.current_session() {
            if !session.is_empty() {
                let sep = if url.contains('?') { '&' } else { '?' };
                url.push(sep);
                url.push_str("s=");
                url.push_str(&urlencoding::encode(&session));
            }
        }
        url
    }

    fn get_json(&self, path_and_query: &str, label: &str) -> Result<Value> {
        let url = self.catalog_url(path_and_query);
        let resp = self
            .http
            .get(&url)
            .header(ACCEPT, "application/json")
            .send()
            .map_err(|e| anyhow!("monochrome {label} request failed: {e}"))?;
        let status = resp.status();
        if !status.is_success() {
            bail!("monochrome {label} HTTP {}", status.as_u16());
        }
        resp.json()
            .map_err(|e| anyhow!("invalid monochrome {label} response: {e}"))
    }

    pub fn search_catalog(&self, query: &str, limit: u32) -> Result<MonochromeCatalog> {
        let q = query.trim();
        if q.is_empty() {
            return Ok(MonochromeCatalog::default());
        }
        let lim = limit.clamp(1, 100) as usize;
        let path = format!(
            "/catalog/search?q={}&limit={lim}",
            urlencoding::encode(q)
        );
        let value = self.get_json(&path, "catalog search")?;
        let tracks = parse_track_list(value.get("tracks"), lim, None, None);
        let artists = parse_artist_list(value.get("artists"), lim);
        let releases = parse_album_list(value.get("releases"), lim);
        Ok(MonochromeCatalog {
            tracks,
            artists,
            releases,
        })
    }

    pub fn artist_detail(&self, artist_id: &str) -> Result<MonochromeArtistDetail> {
        let raw_id = artist_id
            .trim()
            .strip_prefix("monochrome:")
            .unwrap_or(artist_id)
            .trim();
        if raw_id.is_empty() {
            bail!("missing Monochrome artist id");
        }
        let path = format!("/catalog/artists/{}", urlencoding::encode(raw_id));
        let value = self.get_json(&path, "artist")?;
        let mut artist = parse_artist_item(&value)
            .ok_or_else(|| anyhow!("invalid Monochrome artist response"))?;
        if artist.id.is_empty() || artist.id == "monochrome:" {
            artist.id = format!("monochrome:{raw_id}");
        }
        if artist.thumbnail.is_none() {
            artist.thumbnail = value
                .get("banner")
                .or_else(|| value.get("image"))
                .and_then(Value::as_str)
                .map(normalize_media_url);
        }
        let mut album_list: Vec<Album> = Vec::new();
        let mut seen_albums: HashSet<String> = HashSet::new();
        for key in ["releases", "albums", "singles", "compilations"] {
            if let Some(items) = value.get(key).and_then(Value::as_array) {
                for item in items {
                    if let Some(album) = parse_album_item(item) {
                        if seen_albums.insert(album.id.clone()) {
                            album_list.push(album);
                        }
                    }
                }
            }
        }
        album_list.sort_by(|a, b| {
            b.year
                .unwrap_or(0)
                .cmp(&a.year.unwrap_or(0))
                .then_with(|| a.title.to_lowercase().cmp(&b.title.to_lowercase()))
        });
        let top_tracks = value
            .get("topTracks")
            .or_else(|| value.get("tracks"))
            .and_then(Value::as_array)
            .map(|items| parse_track_items(items, 200, None, None))
            .unwrap_or_default();
        let bio = value_string(value.get("bio"))
            .or_else(|| value_string(value.get("biography")));
        let genres = value
            .get("genres")
            .and_then(Value::as_array)
            .map(|items| {
                items
                    .iter()
                    .filter_map(|item| value_string(Some(item)))
                    .take(12)
                    .collect::<Vec<_>>()
            })
            .unwrap_or_default();
        Ok(MonochromeArtistDetail {
            artist,
            albums: album_list,
            tracks: top_tracks,
            bio,
            genres,
        })
    }

    pub fn release_detail(&self, release_id: &str) -> Result<MonochromeReleaseDetail> {
        let raw_id = release_id
            .trim()
            .strip_prefix("monochrome:")
            .unwrap_or(release_id)
            .trim();
        if raw_id.is_empty() {
            bail!("missing Monochrome release id");
        }
        let path = format!("/catalog/releases/{}", urlencoding::encode(raw_id));
        let value = self.get_json(&path, "release")?;
        let source = value.get("release").unwrap_or(&value);
        let mut album = parse_album_item(source)
            .ok_or_else(|| anyhow!("invalid Monochrome release response"))?;
        if album.id.is_empty() || album.id == "monochrome:" {
            album.id = format!("monochrome:{raw_id}");
        }
        let fallback_art = album.thumbnail.clone();
        let tracks = parse_track_list(
            source.get("tracks").or_else(|| value.get("tracks")),
            500,
            Some(&album.title),
            fallback_art.as_deref(),
        );
        let description = value_string(source.get("description"));
        let label = value_string(source.get("label"));
        let release_type = value_string(source.get("releaseType"));
        Ok(MonochromeReleaseDetail {
            album,
            tracks,
            description,
            label,
            release_type,
        })
    }

    /// Match a track's metadata against the Monochrome catalog and return the
    /// highest scoring candidate at or above the shared match threshold. Does
    /// not require a playback session.
    pub fn find_best_match(
        &self,
        title: &str,
        artist: &str,
        album: &str,
        duration_ms: u32,
    ) -> Result<Option<Track>> {
        if title.trim().is_empty() {
            return Ok(None);
        }
        let queries = crate::youtube_music::build_match_queries(title, artist);
        let mut candidates: Vec<Track> = Vec::new();
        let mut seen_ids: HashSet<String> = HashSet::new();
        let mut last_error: Option<anyhow::Error> = None;
        let mut matched: Option<Track> = None;
        for query in &queries {
            match self.search(query, 12) {
                Ok(rows) => {
                    for candidate in rows {
                        if seen_ids.insert(candidate.id.clone()) {
                            candidates.push(candidate);
                        }
                    }
                    if let Some(found) = pick_best_match(
                        title,
                        artist,
                        album,
                        duration_ms,
                        candidates.clone(),
                    ) {
                        matched = Some(found);
                        break;
                    }
                }
                Err(err) => last_error = Some(err),
            }
        }
        if matched.is_none() {
            matched = pick_best_match(title, artist, album, duration_ms, candidates);
        }
        if matched.is_some() {
            return Ok(matched);
        }
        match last_error {
            Some(err) if !queries.is_empty() => Err(err),
            _ => Ok(None),
        }
    }

    pub fn get_track_stream_with_quality(
        &self,
        track_id: &str,
        quality: Option<&str>,
    ) -> Result<TrackStream> {
        let id = track_id
            .strip_prefix("monochrome:")
            .unwrap_or(track_id)
            .trim();
        if id.is_empty() {
            bail!("missing Monochrome track id");
        }
        let session = self.session.current_session().ok_or_else(|| {
            anyhow!("MONOCHROME_SESSION_REQUIRED: Monochrome verification is required")
        })?;
        let quality = quality_param(quality);
        let mut attempt = 0u32;
        let mut waits = 0u32;
        let mut last_error: Option<String> = None;
        while attempt < 4 {
            let mut url = format!(
                "{API_ROOT}/listen/{}?q={quality}",
                urlencoding::encode(id)
            );
            if !session.is_empty() {
                url.push_str("&s=");
                url.push_str(&urlencoding::encode(&session));
            }
            if attempt > 0 {
                url.push_str(&format!("&n={attempt}"));
            }
            let resp = match self.listen_http.get(&url).header(ACCEPT, "*/*").send() {
                Ok(resp) => resp,
                Err(e) => {
                    last_error = Some(format!("request failed: {e}"));
                    attempt += 1;
                    continue;
                }
            };
            let status = resp.status();
            if status.is_redirection() {
                let Some(location) = resp
                    .headers()
                    .get(LOCATION)
                    .and_then(|v| v.to_str().ok())
                    .map(str::trim)
                    .filter(|v| !v.is_empty())
                else {
                    bail!("monochrome listen redirect had no location");
                };
                let location = if location.starts_with('/') {
                    format!("{API_ROOT}{location}")
                } else {
                    location.to_string()
                };
                return Ok(TrackStream {
                    url: location,
                    user_agent: None,
                    referer: None,
                });
            }
            if status.as_u16() == 401 {
                self.session.clear();
                bail!(
                    "MONOCHROME_SESSION_REJECTED: Monochrome rejected the playback session (HTTP 401)"
                );
            }
            if status.as_u16() == 404 {
                bail!("track is unavailable on Monochrome");
            }
            if status.as_u16() == 429 && waits < MAX_RATE_LIMIT_WAITS {
                waits += 1;
                let secs = retry_after_secs(resp.headers()).unwrap_or(2).clamp(1, 15);
                std::thread::sleep(Duration::from_secs(secs));
                continue;
            }
            last_error = Some(format!("HTTP {}", status.as_u16()));
            attempt += 1;
        }
        bail!(
            "Monochrome listen failed: {}",
            last_error.unwrap_or_else(|| "no response".to_string())
        )
    }
}

const MONOCHROME_MATCH_ACCEPT_SCORE: i32 = 175;

fn pick_best_match(
    title: &str,
    artist: &str,
    album: &str,
    duration_ms: u32,
    candidates: Vec<Track>,
) -> Option<Track> {
    crate::youtube_music::rank_match_candidates(title, artist, album, duration_ms, candidates)
        .into_iter()
        .find(|(score, _)| *score >= MONOCHROME_MATCH_ACCEPT_SCORE)
        .map(|(_, track)| track)
}

fn build_client(timeout: Duration, follow_redirects: bool) -> Client {
    let mut builder = Client::builder()
        .connect_timeout(Duration::from_secs(10))
        .timeout(timeout)
        .user_agent(USER_AGENT_VALUE);
    if !follow_redirects {
        builder = builder.redirect(reqwest::redirect::Policy::none());
    }
    builder.build().unwrap_or_else(|_| Client::new())
}

fn now_secs() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

fn clip(value: &str, max: usize) -> String {
    let trimmed = value.trim();
    if trimmed.chars().count() <= max {
        trimmed.to_string()
    } else {
        trimmed.chars().take(max).collect()
    }
}

fn parse_expires(value: Option<&Value>) -> Option<i64> {
    match value? {
        Value::Number(n) => n
            .as_i64()
            .or_else(|| n.as_u64().and_then(|v| i64::try_from(v).ok()))
            .or_else(|| n.as_f64().map(|v| v as i64)),
        Value::String(s) => s.trim().parse::<i64>().ok(),
        _ => None,
    }
}

fn retry_after_secs(headers: &HeaderMap) -> Option<u64> {
    headers
        .get(RETRY_AFTER)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.trim().parse::<u64>().ok())
}

fn quality_param(quality: Option<&str>) -> &'static str {
    match quality.map(|q| q.trim().to_ascii_lowercase()) {
        Some(q) if q.contains("lossless") || q.contains("flac") => "lossless",
        Some(q) if q.contains("low") => "low",
        Some(q) if q.contains("high") || q.contains("medium") => "high",
        _ => "lossless",
    }
}

fn value_string(value: Option<&Value>) -> Option<String> {
    match value? {
        Value::String(s) => {
            let trimmed = s.trim();
            if trimmed.is_empty() {
                None
            } else {
                Some(trimmed.to_string())
            }
        }
        Value::Number(n) => Some(n.to_string()),
        _ => None,
    }
}

fn value_u64(value: &Value) -> Option<u64> {
    match value {
        Value::Number(n) => n.as_u64().or_else(|| n.as_f64().map(|v| v.max(0.0) as u64)),
        Value::String(s) => s.trim().parse::<u64>().ok(),
        _ => None,
    }
}

fn artist_names(item: &Value) -> String {
    if let Some(names) = item.get("artistNames").and_then(Value::as_array) {
        let joined: Vec<String> = names
            .iter()
            .filter_map(|v| v.as_str().map(str::trim).filter(|s| !s.is_empty()).map(str::to_string))
            .collect();
        if !joined.is_empty() {
            return joined.join(", ");
        }
    }
    if let Some(artists) = item.get("artists").and_then(Value::as_array) {
        let joined: Vec<String> = artists
            .iter()
            .filter_map(|a| {
                value_string(Some(a))
                    .or_else(|| value_string(a.get("name")))
                    .or_else(|| value_string(a.get("displayName")))
                    .or_else(|| value_string(a.get("artistName")))
            })
            .collect();
        if !joined.is_empty() {
            return joined.join(", ");
        }
    }
    value_string(item.get("artist")).unwrap_or_else(|| "Unknown Artist".to_string())
}

fn normalize_media_url(url: &str) -> String {
    let trimmed = url.trim();
    if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
        trimmed.to_string()
    } else if let Some(rest) = trimmed.strip_prefix("//") {
        format!("https://{rest}")
    } else if trimmed.starts_with('/') {
        format!("{API_ROOT}{trimmed}")
    } else {
        format!("{API_ROOT}/{trimmed}")
    }
}

fn parse_track_item(
    item: &Value,
    fallback_album: Option<&str>,
    fallback_art: Option<&str>,
) -> Option<Track> {
    if item.get("playable").and_then(Value::as_bool) == Some(false) {
        return None;
    }
    let raw_id = value_string(item.get("id"))
        .or_else(|| value_string(item.get("trackId")))?;
    let raw_id = raw_id.trim().trim_start_matches("monochrome:").to_string();
    if raw_id.is_empty() {
        return None;
    }
    let title = value_string(item.get("title"))?;
    let artist = artist_names(item);
    let album = value_string(item.get("albumTitle"))
        .or_else(|| value_string(item.pointer("/album/title")))
        .or_else(|| value_string(item.get("releaseTitle")))
        .or_else(|| fallback_album.map(str::to_string))
        .unwrap_or_default();
    let duration_ms = item
        .get("duration")
        .or_else(|| item.get("durationMs"))
        .and_then(value_u64)
        .unwrap_or(0)
        .min(u32::MAX as u64) as u32;
    let thumbnail = value_string(item.get("artwork"))
        .or_else(|| value_string(item.get("image")))
        .or_else(|| value_string(item.get("cover")))
        .map(|u| normalize_media_url(&u))
        .or_else(|| fallback_art.map(str::to_string));
    Some(Track {
        id: format!("monochrome:{raw_id}"),
        title,
        artist,
        album,
        duration_ms,
        thumbnail,
        color: None,
        source: TrackSource::Monochrome,
        stream_url: None,
    })
}

fn parse_track_items(
    items: &[Value],
    limit: usize,
    fallback_album: Option<&str>,
    fallback_art: Option<&str>,
) -> Vec<Track> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for item in items {
        if out.len() >= limit {
            break;
        }
        let Some(track) = parse_track_item(item, fallback_album, fallback_art) else {
            continue;
        };
        let key = track.id.trim_start_matches("monochrome:").to_string();
        if seen.insert(key) {
            out.push(track);
        }
    }
    out
}

fn parse_track_list(
    value: Option<&Value>,
    limit: usize,
    fallback_album: Option<&str>,
    fallback_art: Option<&str>,
) -> Vec<Track> {
    let Some(items) = value.and_then(Value::as_array) else {
        return Vec::new();
    };
    parse_track_items(items, limit, fallback_album, fallback_art)
}

fn parse_search_tracks(value: &Value, limit: usize) -> Vec<Track> {
    parse_track_list(value.get("tracks"), limit, None, None)
}

fn parse_artist_item(item: &Value) -> Option<Artist> {
    let raw_id = value_string(item.get("artistId")).or_else(|| value_string(item.get("id")))?;
    let raw_id = raw_id.trim().trim_start_matches("monochrome:").to_string();
    if raw_id.is_empty() {
        return None;
    }
    let name = value_string(item.get("displayName"))
        .or_else(|| value_string(item.get("name")))
        .or_else(|| value_string(item.get("artistName")))?;
    let thumbnail = value_string(item.get("avatar"))
        .or_else(|| value_string(item.get("artwork")))
        .or_else(|| value_string(item.get("image")))
        .or_else(|| value_string(item.get("thumbnail")))
        .map(|u| normalize_media_url(&u));
    Some(Artist {
        id: format!("monochrome:{raw_id}"),
        name,
        thumbnail,
        source: TrackSource::Monochrome,
    })
}

fn parse_artist_list(value: Option<&Value>, limit: usize) -> Vec<Artist> {
    let Some(items) = value.and_then(Value::as_array) else {
        return Vec::new();
    };
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for item in items {
        if out.len() >= limit {
            break;
        }
        let Some(artist) = parse_artist_item(item) else {
            continue;
        };
        if seen.insert(artist.id.clone()) {
            out.push(artist);
        }
    }
    out
}

fn release_year(item: &Value) -> Option<u32> {
    let date = value_string(item.get("releaseDate"))?;
    date.get(0..4)?.parse::<u32>().ok()
}

fn parse_album_item(item: &Value) -> Option<Album> {
    let raw_id = value_string(item.get("releaseId")).or_else(|| value_string(item.get("id")))?;
    let raw_id = raw_id.trim().trim_start_matches("monochrome:").to_string();
    if raw_id.is_empty() {
        return None;
    }
    let title = value_string(item.get("title"))?;
    let artist = artist_names(item);
    let thumbnail = value_string(item.get("artwork"))
        .or_else(|| value_string(item.get("cover")))
        .or_else(|| value_string(item.get("image")))
        .map(|u| normalize_media_url(&u));
    Some(Album {
        id: format!("monochrome:{raw_id}"),
        title,
        artist,
        year: release_year(item),
        thumbnail,
        source: TrackSource::Monochrome,
    })
}

fn parse_album_list(value: Option<&Value>, limit: usize) -> Vec<Album> {
    let Some(items) = value.and_then(Value::as_array) else {
        return Vec::new();
    };
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for item in items {
        if out.len() >= limit {
            break;
        }
        let Some(album) = parse_album_item(item) else {
            continue;
        };
        if seen.insert(album.id.clone()) {
            out.push(album);
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_search_tracks_and_skips_unplayable_duplicates() {
        let value = json!({
            "tracks": [
                {
                    "id": "168399164252651520",
                    "title": "dirty little secret",
                    "artistNames": ["Artemas"],
                    "albumTitle": "i like the way you kiss me",
                    "artwork": "/default/proxy/mi/cover.jpg",
                    "duration": 181346,
                    "playable": true
                },
                {
                    "trackId": "168399164252651520",
                    "title": "duplicate",
                    "duration": 1
                },
                {
                    "id": 123456789012345678u64,
                    "title": "Other",
                    "artists": [{ "name": "Nessa Barrett" }],
                    "durationMs": "214840",
                    "playable": true
                },
                {
                    "id": "999",
                    "title": "blocked",
                    "playable": false
                }
            ]
        });
        let tracks = parse_search_tracks(&value, 10);
        assert_eq!(tracks.len(), 2);
        assert_eq!(tracks[0].id, "monochrome:168399164252651520");
        assert_eq!(tracks[0].artist, "Artemas");
        assert_eq!(tracks[0].album, "i like the way you kiss me");
        assert_eq!(tracks[0].duration_ms, 181346);
        assert_eq!(
            tracks[0].thumbnail.as_deref(),
            Some("https://apiv2.monochrome.st/default/proxy/mi/cover.jpg")
        );
        assert_eq!(tracks[0].source, TrackSource::Monochrome);
        assert_eq!(tracks[1].artist, "Nessa Barrett");
        assert_eq!(tracks[1].duration_ms, 214840);
    }

    #[test]
    fn session_store_persists_and_expires() {
        let path = std::env::temp_dir().join(format!(
            "divine-monochrome-test-{}-{}.json",
            std::process::id(),
            now_secs()
        ));
        let store = MonochromeSessionStore::open(&path);
        assert!(!store.snapshot().valid);
        assert!(store.snapshot().needs_refresh);
        assert_eq!(store.current_session(), None);

        let future = now_secs() + 6 * 3600;
        let status = store.store(StoredSession {
            session: "abc.def".to_string(),
            expires: future,
        });
        assert!(status.valid);
        assert!(status.has_session);
        assert!(!status.needs_refresh);
        assert_eq!(store.current_session().as_deref(), Some("abc.def"));

        let reloaded = MonochromeSessionStore::open(&path);
        assert_eq!(reloaded.current_session().as_deref(), Some("abc.def"));

        let near = MonochromeSessionStore::open(&path);
        near.store(StoredSession {
            session: "abc.def".to_string(),
            expires: now_secs() + 60,
        });
        let status = near.snapshot();
        assert!(status.valid);
        assert!(status.needs_refresh);

        near.clear();
        assert!(!near.snapshot().valid);
        assert_eq!(near.current_session(), None);

        let off = near.store(StoredSession {
            session: String::new(),
            expires: now_secs() + RENEW_MARGIN_SECS + 600,
        });
        assert!(!off.has_session);
        assert!(off.valid);
        assert!(!off.needs_refresh);
        assert_eq!(near.current_session().as_deref(), Some(""));

        let _ = std::fs::remove_file(&path);
        let _ = std::fs::remove_file(path.with_extension("json.tmp"));
    }

    #[test]
    fn maps_quality_tokens() {
        assert_eq!(quality_param(None), "lossless");
        assert_eq!(quality_param(Some("Lossless (FLAC)")), "lossless");
        assert_eq!(quality_param(Some("Low (96kbps)")), "low");
        assert_eq!(quality_param(Some("High (320kbps)")), "high");
        assert_eq!(quality_param(Some("low")), "low");
        assert_eq!(quality_param(Some("HIGH")), "high");
    }

    #[test]
    fn best_match_rejects_unrelated_and_picks_exact_track() {
        let track = |id: &str, title: &str, artist: &str, duration_ms: u32| Track {
            id: format!("monochrome:{id}"),
            title: title.to_string(),
            artist: artist.to_string(),
            album: "Album".to_string(),
            duration_ms,
            thumbnail: None,
            color: None,
            source: TrackSource::Monochrome,
            stream_url: None,
        };
        let candidates = vec![
            track("wrong", "Different Midnight", "Other Artist", 180_000),
            track("live", "Midnight (Live)", "Artist", 183_000),
            track("exact", "Midnight", "Artist", 182_400),
        ];
        let found = pick_best_match("Midnight", "Artist", "Album", 182_000, candidates).unwrap();
        assert_eq!(found.id, "monochrome:exact");
        let none = pick_best_match(
            "Midnight",
            "Artist",
            "Album",
            182_000,
            vec![track("wrong", "Different Midnight", "Other Artist", 180_000)],
        );
        assert!(none.is_none());
    }
}
