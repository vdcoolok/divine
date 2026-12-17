//! YouTube Music provider using InnerTube (WEB_REMIX browse/search + multi-client player).

use crate::Provider;
use anyhow::{anyhow, bail, Result};
use divine_core::auth::{
    delegated_session_id_or_none, normalize_data_sync_id, youtube_login_cookie_value, AuthState,
    AuthStore, YouTubeAuthContext,
};
use divine_core::models::{Album, Artist, Playlist, Track, TrackSource};
use reqwest::blocking::Client;
use reqwest::header::{HeaderMap, HeaderValue, CONTENT_TYPE, USER_AGENT};
use serde_json::{json, Value};
use sha1::{Digest, Sha1};
use std::collections::HashSet;
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

const WEB_REMIX_UA: &str =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0";
const WEB_CHROME_UA: &str =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";
const WEB_ORIGIN: &str = "https://music.youtube.com";
const WEB_REFERER: &str = "https://music.youtube.com/";
const YOUTUBE_ORIGIN: &str = "https://www.youtube.com";
const YOUTUBE_REFERER: &str = "https://www.youtube.com/";

const IOS_CLIENT_NAME: &str = "5";

const SEARCH_PARAMS: &str = "EgWKAQIIAWoKEAkQBRAKEAMQBA%3D%3D";

const CLIENT_TIMEOUT: Duration = Duration::from_secs(7);
const PROBE_TIMEOUT: Duration = Duration::from_secs(4);
const TOTAL_PLAY_TIMEOUT: Duration = Duration::from_secs(25);
const LIBRARY_COMPLETION_MAX_REQUESTS: usize = 500;


#[derive(Debug, Clone, Copy)]
struct YtClient {
    client_name: &'static str,
    client_id: &'static str,
    client_version: &'static str,
    user_agent: &'static str,
    origin: &'static str,
    referer: &'static str,
    supports_cookie_auth: bool,
}

const WEB_REMIX: YtClient = YtClient {
    client_name: "WEB_REMIX",
    client_id: "67",
    client_version: "1.20260707.12.00",
    user_agent: WEB_REMIX_UA,
    origin: WEB_ORIGIN,
    referer: WEB_REFERER,
    supports_cookie_auth: true,
};

const WEB_SWITCHER: YtClient = YtClient {
    client_name: "WEB",
    client_id: "1",
    client_version: "2.20260708.00.00",
    user_agent: WEB_CHROME_UA,
    origin: YOUTUBE_ORIGIN,
    referer: YOUTUBE_REFERER,
    supports_cookie_auth: true,
};

#[derive(Debug, Clone, Copy)]
struct PlayerClient {
    key: &'static str,
    client_name: &'static str,
    client_id: &'static str,
    client_version: &'static str,
    user_agent: &'static str,
    origin: &'static str,
    referer: &'static str,
    supports_cookie_auth: bool,
}


const PLAYER_CLIENTS: [PlayerClient; 7] = [
    PlayerClient {
        key: "VISIONOS",
        client_name: "VISIONOS",
        client_id: "101",
        client_version: "1.02",
        user_agent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15",
        origin: YOUTUBE_ORIGIN,
        referer: YOUTUBE_REFERER,
        supports_cookie_auth: false,
    },
    PlayerClient {
        key: "ANDROID_VR",
        client_name: "ANDROID_VR",
        client_id: "28",
        client_version: "1.65.10",
        user_agent: "com.google.android.apps.youtube.vr.oculus/1.65.10 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip",
        origin: YOUTUBE_ORIGIN,
        referer: YOUTUBE_REFERER,
        supports_cookie_auth: false,
    },
    PlayerClient {
        key: "IOS",
        client_name: "IOS",
        client_id: IOS_CLIENT_NAME,
        client_version: "21.26.4",
        user_agent: "com.google.ios.youtube/21.26.4 (iPhone16,2; U; CPU iOS 18_3_2;)",
        origin: YOUTUBE_ORIGIN,
        referer: YOUTUBE_REFERER,
        supports_cookie_auth: false,
    },
    PlayerClient {
        key: "ANDROID",
        client_name: "ANDROID",
        client_id: "3",
        client_version: "21.26.364",
        user_agent: "com.google.android.youtube/21.26.364 (Linux; U; Android 11) gzip",
        origin: YOUTUBE_ORIGIN,
        referer: YOUTUBE_REFERER,
        supports_cookie_auth: false,
    },
    PlayerClient {
        key: "TV",
        client_name: "TVHTML5",
        client_id: "7",
        client_version: "7.20260707.07.00",
        user_agent: "Mozilla/5.0(SMART-TV; Linux; Tizen 4.0.0.2) AppleWebkit/605.1.15 (KHTML, like Gecko) SamsungBrowser/9.2 TV Safari/605.1.15",
        origin: YOUTUBE_ORIGIN,
        referer: "https://www.youtube.com/tv",
        supports_cookie_auth: true,
    },
    PlayerClient {
        key: "YTMUSIC",
        client_name: "WEB_REMIX",
        client_id: "67",
        client_version: "1.20260707.12.00",
        user_agent: WEB_REMIX_UA,
        origin: WEB_ORIGIN,
        referer: WEB_REFERER,
        supports_cookie_auth: true,
    },
    PlayerClient {
        key: "WEB",
        client_name: "WEB",
        client_id: "1",
        client_version: "2.20260708.00.00",
        user_agent: WEB_CHROME_UA,
        origin: YOUTUBE_ORIGIN,
        referer: YOUTUBE_REFERER,
        supports_cookie_auth: true,
    },
];

fn client_context(client: &PlayerClient) -> Value {
    match client.key {
        "VISIONOS" => json!({
            "clientName": client.client_name,
            "clientVersion": client.client_version,
            "deviceMake": "Apple",
            "deviceModel": "RealityDevice17,1",
            "osName": "visionOS",
            "osVersion": "26.5.23O471",
            "hl": "en",
            "gl": "US",
        }),
        "ANDROID_VR" => json!({
            "clientName": client.client_name,
            "clientVersion": client.client_version,
            "deviceMake": "Oculus",
            "deviceModel": "Quest 3",
            "osName": "Android",
            "osVersion": "12L",
            "androidSdkVersion": 32,
            "hl": "en",
            "gl": "US",
        }),
        "IOS" => json!({
            "clientName": client.client_name,
            "clientVersion": client.client_version,
            "deviceMake": "Apple",
            "deviceModel": "iPhone10,4",
            "osName": "iOS",
            "osVersion": "16.7.7.20H330",
            "hl": "en",
            "gl": "US",
        }),
        "ANDROID" => json!({
            "clientName": client.client_name,
            "clientVersion": client.client_version,
            "androidSdkVersion": 36,
            "osName": "Android",
            "osVersion": "16",
            "deviceMake": "samsung",
            "deviceModel": "SM-S908E",
            "hl": "en",
            "gl": "US",
        }),
        _ => json!({
            "clientName": client.client_name,
            "clientVersion": client.client_version,
            "hl": "en",
            "gl": "US",
        }),
    }
}

#[derive(Debug, Clone)]
pub struct YouTubeMusic {
    auth: Arc<AuthStore>,
    http: Client,
}

#[derive(Debug, Clone)]
pub struct YouTubeAccountInfo {
    pub name: String,
    pub email: Option<String>,
    pub channel_handle: Option<String>,
    pub thumbnail: Option<String>,
}

#[derive(Debug, Clone)]
pub enum LibraryItem {
    Track(Track),
    Playlist(Playlist),
    Album(Album),
    Artist(Artist),
}

impl LibraryItem {
    pub fn id(&self) -> &str {
        match self {
            LibraryItem::Track(t) => &t.id,
            LibraryItem::Playlist(p) => &p.id,
            LibraryItem::Album(a) => &a.id,
            LibraryItem::Artist(a) => &a.id,
        }
    }
}

#[derive(Debug, Clone, Default)]
pub struct LibraryPage {
    pub items: Vec<LibraryItem>,
    pub continuation: Option<String>,
    pub title: Option<String>,
}

// --- JSON helpers ---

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

fn normalize_thumb_url(url: &str) -> String {
    if let Some(rest) = url.strip_prefix("//") {
        format!("https://{rest}")
    } else {
        url.to_string()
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
                    return Some(normalize_thumb_url(&trimmed));
                }
            }
        }
    }
    if let Some(s) = value.get("thumbnail").and_then(|t| t.as_str()) {
        if !s.is_empty() {
            return Some(normalize_thumb_url(s));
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

    let fixed_texts: Vec<String> = item
        .get("fixedColumns")
        .and_then(|f| f.as_array())
        .map(|cols| {
            cols.iter()
                .filter_map(|c| {
                    c.get("musicResponsiveListItemFlexColumnRenderer")
                        .or_else(|| c.get("musicResponsiveListItemFixedColumnRenderer"))
                        .and_then(|r| r.get("text"))
                        .map(text_of)
                })
                .collect()
        })
        .unwrap_or_default();
    let mut duration_ms = fixed_texts
        .iter()
        .find_map(|t| {
            let parsed = parse_duration_text(t);
            if parsed > 0 { Some(parsed) } else { None }
        })
        .unwrap_or(0);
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
    if duration_ms == 0 {
        // Search rows put the duration in a trailing metadata run.
        for group in col_texts.iter().skip(1).rev() {
            let segments: Vec<&str> = group.split(" • ").collect();
            for seg in segments.into_iter().rev() {
                if is_duration_text(seg) {
                    duration_ms = parse_duration_text(seg);
                    break;
                }
            }
            if duration_ms > 0 {
                break;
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

// --- Authenticated InnerTube ---

fn sha1_hex(input: &str) -> String {
    let mut hasher = Sha1::new();
    hasher.update(input.as_bytes());
    let digest = hasher.finalize();
    const HEX: &[u8; 16] = b"0123456789abcdef";
    let mut out = String::with_capacity(digest.len() * 2);
    for byte in digest {
        out.push(HEX[(byte >> 4) as usize] as char);
        out.push(HEX[(byte & 0x0f) as usize] as char);
    }
    out
}

fn yt_context(
    client: &YtClient,
    auth: &YouTubeAuthContext,
    data_sync_id: Option<&str>,
) -> Value {
    let mut client_obj = serde_json::Map::new();
    client_obj.insert("clientName".to_string(), json!(client.client_name));
    client_obj.insert("clientVersion".to_string(), json!(client.client_version));
    client_obj.insert("gl".to_string(), json!("US"));
    client_obj.insert("hl".to_string(), json!("en"));
    if let Some(visitor) = auth
        .visitor_data
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
    {
        client_obj.insert("visitorData".to_string(), json!(visitor));
    }
    let mut user_obj = serde_json::Map::new();
    user_obj.insert("lockedSafetyMode".to_string(), json!(false));
    if client.supports_cookie_auth {
        if let Some(delegated) = delegated_session_id_or_none(data_sync_id) {
            user_obj.insert("onBehalfOfUser".to_string(), json!(delegated));
        }
    }
    json!({
        "client": Value::Object(client_obj),
        "user": Value::Object(user_obj),
        "request": {
            "internalExperimentFlags": [],
            "useSsl": true,
        },
    })
}

fn context_for_state(client: &YtClient, auth: &YouTubeAuthContext, login: bool) -> Value {
    let data_sync = if login && client.supports_cookie_auth {
        auth.data_sync_id.as_deref()
    } else {
        None
    };
    yt_context(client, auth, data_sync)
}

fn primitive_text(value: &Value) -> Option<String> {
    match value {
        Value::String(s) => Some(s.clone()),
        Value::Number(n) => Some(n.to_string()),
        Value::Bool(b) => Some(b.to_string()),
        _ => None,
    }
}

fn bool_value(obj: &Value, key: &str) -> Option<bool> {
    let value = obj.get(key)?;
    match value {
        Value::Bool(b) => Some(*b),
        Value::String(s) => match s.trim().to_ascii_lowercase().as_str() {
            "true" => Some(true),
            "false" => Some(false),
            _ => None,
        },
        _ => None,
    }
}

fn collect_objects_named<'a>(value: &'a Value, name: &str, out: &mut Vec<&'a Value>) {
    match value {
        Value::Object(map) => {
            if let Some(found) = map.get(name) {
                if found.is_object() {
                    out.push(found);
                }
            }
            for v in map.values() {
                collect_objects_named(v, name, out);
            }
        }
        Value::Array(arr) => {
            for v in arr {
                collect_objects_named(v, name, out);
            }
        }
        _ => {}
    }
}

fn find_string_value(value: &Value, keys: &[&str]) -> Option<String> {
    match value {
        Value::Object(map) => {
            for key in keys {
                if let Some(text) = map.get(*key).and_then(primitive_text) {
                    let trimmed = text.trim();
                    if !trimmed.is_empty() {
                        return Some(trimmed.to_string());
                    }
                }
            }
            for v in map.values() {
                if let Some(found) = find_string_value(v, keys) {
                    return Some(found);
                }
            }
            None
        }
        Value::Array(arr) => {
            for v in arr {
                if let Some(found) = find_string_value(v, keys) {
                    return Some(found);
                }
            }
            None
        }
        _ => None,
    }
}

fn runs_first_text(value: &Value) -> Option<String> {
    let runs = value.get("runs")?.as_array()?;
    let text = runs.first()?.get("text")?.as_str()?.trim();
    if text.is_empty() {
        None
    } else {
        Some(text.to_string())
    }
}

fn last_thumbnail_url(value: &Value) -> Option<String> {
    let thumbs = value.get("thumbnails")?.as_array()?;
    thumbs
        .iter()
        .rev()
        .find_map(|t| t.get("url").and_then(|u| u.as_str()))
        .filter(|u| !u.trim().is_empty())
        .map(normalize_thumb_url)
}

fn account_renderer_from_menu(response: &Value) -> Option<&Value> {
    let actions = response.get("actions")?.as_array()?;
    for action in actions {
        if let Some(renderer) = action
            .pointer("/openPopupAction/popup/multiPageMenuRenderer/header/activeAccountHeaderRenderer")
        {
            return Some(renderer);
        }
    }
    None
}

pub fn parse_account_menu_response(response: &Value) -> Result<YouTubeAccountInfo> {
    let renderer = account_renderer_from_menu(response)
        .ok_or_else(|| anyhow!("Failed to get account info - user may not be logged in"))?;
    let name = renderer
        .get("accountName")
        .and_then(runs_first_text)
        .ok_or_else(|| anyhow!("Failed to get account info - user may not be logged in"))?;
    let email = renderer
        .get("email")
        .and_then(runs_first_text);
    let channel_handle = renderer
        .get("channelHandle")
        .and_then(runs_first_text);
    let thumbnail = renderer.get("accountPhoto").and_then(last_thumbnail_url);
    Ok(YouTubeAccountInfo {
        name,
        email,
        channel_handle,
        thumbnail,
    })
}

pub fn parse_account_data_sync_id_response(response: &Value) -> Result<String> {
    if let Some(main) = response
        .pointer("/responseContext/mainAppWebResponseContext/dataSyncId")
        .and_then(primitive_text)
    {
        if let Some(normalized) = normalize_data_sync_id(Some(&main)) {
            return Ok(normalized);
        }
    }

    let mut renderers = Vec::new();
    collect_objects_named(response, "accountItemRenderer", &mut renderers);
    let mut candidates: Vec<(bool, String)> = Vec::new();
    for renderer in renderers {
        let is_disabled = bool_value(renderer, "isDisabled").unwrap_or(false);
        let has_channel = bool_value(renderer, "hasChannel").unwrap_or(true);
        if is_disabled || !has_channel {
            continue;
        }
        let Some(service_endpoint) = renderer.get("serviceEndpoint") else {
            continue;
        };
        let data_sync_keys = ["datasyncId", "dataSyncId", "datasyncIdToken"];
        let direct_keys = [
            "onBehalfOfUser",
            "obfuscatedSelectedGaiaId",
            "obfuscatedGaiaId",
            "accountId",
            "delegatedSessionId",
        ];
        let fallback_keys = [
            "selectedSerializedDelegationContext",
            "serializedDelegationContext",
        ];
        let Some(raw) = find_string_value(service_endpoint, &data_sync_keys)
            .or_else(|| find_string_value(service_endpoint, &direct_keys))
            .or_else(|| find_string_value(service_endpoint, &fallback_keys))
        else {
            continue;
        };
        let Some(normalized) = normalize_data_sync_id(Some(&raw)) else {
            continue;
        };
        let is_selected = bool_value(renderer, "isSelected").unwrap_or(false);
        candidates.push((is_selected, normalized));
    }
    candidates.sort_by(|a, b| b.0.cmp(&a.0));
    candidates
        .into_iter()
        .next()
        .map(|(_, value)| value)
        .ok_or_else(|| anyhow!("Failed to get YouTube DataSyncId"))
}

// --- Library parsing ---

fn flex_column_texts(item: &Value) -> Vec<String> {
    let mut out = Vec::new();
    if let Some(cols) = item.get("flexColumns").and_then(|v| v.as_array()) {
        for col in cols {
            let renderer = col
                .get("musicResponsiveListItemFlexColumnRenderer")
                .or_else(|| col.get("musicResponsiveListItemFixedColumnRenderer"));
            out.push(
                renderer
                    .and_then(|r| r.get("text"))
                    .map(text_of)
                    .unwrap_or_default()
                    .trim()
                    .to_string(),
            );
        }
    }
    out
}

fn parse_song_count(text: &str) -> u32 {
    for part in text.split(" • ") {
        let t = part.trim();
        let lower = t.to_ascii_lowercase();
        if (lower.ends_with("songs") || lower.ends_with("song"))
            || (lower.ends_with("tracks") || lower.ends_with("track"))
        {
            if let Some(n) = t
                .split_whitespace()
                .next()
                .and_then(|n| n.replace(',', "").parse::<u32>().ok())
            {
                return n;
            }
        }
    }
    0
}

fn parse_playlist_meta(subtitle: &str) -> (String, u32) {
    let mut owner: Option<String> = None;
    let mut count = 0u32;
    for part in subtitle.split(" • ") {
        let t = part.trim();
        if t.is_empty() {
            continue;
        }
        let lower = t.to_ascii_lowercase();
        if lower.ends_with("songs")
            || lower.ends_with("song")
            || lower.ends_with("tracks")
            || lower.ends_with("track")
        {
            if let Some(n) = t
                .split_whitespace()
                .next()
                .and_then(|n| n.replace(',', "").parse::<u32>().ok())
            {
                count = n;
                continue;
            }
        }
        if matches!(
            lower.as_str(),
            "playlist" | "auto-generated" | "public" | "private" | "unlisted"
        ) || is_year_like(t)
        {
            continue;
        }
        if owner.is_none() {
            owner = Some(t.to_string());
        }
    }
    let owner = owner
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "YouTube Music".to_string());
    (owner, count)
}

fn nav_page_type(renderer: &Value) -> Option<&str> {
    renderer
        .pointer("/navigationEndpoint/browseEndpoint/browseEndpointContextSupportedConfigs/browseEndpointContextMusicConfig/pageType")
        .and_then(|v| v.as_str())
}

fn nav_browse_id(renderer: &Value) -> Option<&str> {
    renderer
        .pointer("/navigationEndpoint/browseEndpoint/browseId")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
}

fn metadata_text_from_flex(item: &Value) -> String {
    let columns = flex_column_texts(item);
    columns
        .iter()
        .skip(1)
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join(" • ")
}

fn album_artist_and_year(item: &Value) -> (String, Option<u32>) {
    let columns = flex_column_texts(item);
    let mut artists: Vec<String> = Vec::new();
    if let Some(runs) = item
        .pointer("/flexColumns/1/musicResponsiveListItemFlexColumnRenderer/text/runs")
        .and_then(|v| v.as_array())
    {
        for run in runs {
            let has_nav = run
                .pointer("/navigationEndpoint/browseEndpoint/browseId")
                .and_then(|v| v.as_str())
                .map(|s| !s.is_empty())
                .unwrap_or(false);
            if has_nav {
                if let Some(text) = run
                    .get("text")
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .filter(|s| !s.is_empty() && !is_year_like(s))
                {
                    if !artists.contains(&text.to_string()) {
                        artists.push(text.to_string());
                    }
                }
            }
        }
    }
    if artists.is_empty() {
        if let Some(meta) = columns.get(1) {
            if let Some(first) = meta
                .split(" • ")
                .map(str::trim)
                .find(|s| !s.is_empty() && !is_year_like(s))
            {
                artists.push(first.to_string());
            }
        }
    }
    let mut year = None;
    for column in columns.iter().skip(1) {
        for part in column.split(" • ") {
            if is_year_like(part) {
                if let Ok(y) = part.trim().parse::<u32>() {
                    year = Some(y);
                }
            }
        }
    }
    (artists.join(", "), year)
}

fn two_row_album_artist_and_year(item: &Value) -> (String, Option<u32>) {
    let mut artists: Vec<String> = Vec::new();
    if let Some(runs) = item
        .pointer("/subtitle/runs")
        .and_then(|v| v.as_array())
    {
        for run in runs {
            let has_nav = run
                .pointer("/navigationEndpoint/browseEndpoint/browseId")
                .and_then(|v| v.as_str())
                .map(|s| !s.is_empty())
                .unwrap_or(false);
            if has_nav {
                if let Some(text) = run
                    .get("text")
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                {
                    if !artists.contains(&text.to_string()) {
                        artists.push(text.to_string());
                    }
                }
            }
        }
    }
    let subtitle = item.get("subtitle").map(text_of).unwrap_or_default();
    let parts: Vec<&str> = subtitle
        .split(" • ")
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .collect();
    if artists.is_empty() {
        if let Some(first) = parts.first() {
            artists.push((*first).to_string());
        }
    }
    let year = parts
        .iter()
        .rev()
        .find_map(|p| if is_year_like(p) { p.parse::<u32>().ok() } else { None });
    (artists.join(", "), year)
}

fn parse_two_row_library_item(item: &Value) -> Option<LibraryItem> {
    let browse_id = nav_browse_id(item)?;
    if browse_id.starts_with("MPSP") || browse_id.starts_with("MPED") {
        return None;
    }
    let page_type = nav_page_type(item)?;
    let title = item
        .get("title")
        .map(text_of)
        .unwrap_or_default()
        .trim()
        .to_string();
    if title.is_empty() {
        return None;
    }
    let subtitle = item
        .get("subtitle")
        .map(text_of)
        .unwrap_or_default()
        .trim()
        .to_string();
    let thumbnail = thumb_from(item);
    match page_type {
        "MUSIC_PAGE_TYPE_ALBUM" | "MUSIC_PAGE_TYPE_AUDIOBOOK" => {
            let (artist, year) = two_row_album_artist_and_year(item);
            Some(LibraryItem::Album(Album {
                id: browse_id.to_string(),
                title,
                artist,
                year,
                thumbnail,
                source: TrackSource::YouTubeMusic,
            }))
        }
        "MUSIC_PAGE_TYPE_PLAYLIST" => {
            let raw = browse_id.strip_prefix("VL").unwrap_or(browse_id);
            if raw.is_empty() || raw == "SE" || raw == "LM" {
                return None;
            }
            let (owner, track_count) = parse_playlist_meta(&subtitle);
            Some(LibraryItem::Playlist(Playlist {
                id: format!("ytmusic:{raw}"),
                name: title,
                description: if subtitle.is_empty() {
                    None
                } else {
                    Some(subtitle)
                },
                thumbnail,
                track_count,
                source: TrackSource::YouTubeMusic,
                owner,
            }))
        }
        "MUSIC_PAGE_TYPE_ARTIST" | "MUSIC_PAGE_TYPE_LIBRARY_ARTIST" => {
            Some(LibraryItem::Artist(Artist {
                id: browse_id.to_string(),
                name: title,
                thumbnail,
                source: TrackSource::YouTubeMusic,
            }))
        }
        _ => None,
    }
}

fn find_watch_playlist_id(value: &Value) -> Option<String> {
    let mut endpoints = Vec::new();
    find_all(value, "watchPlaylistEndpoint", &mut endpoints);
    for endpoint in endpoints {
        if let Some(id) = endpoint
            .get("playlistId")
            .and_then(|v| v.as_str())
            .map(|s| s.strip_prefix("VL").unwrap_or(s).trim())
            .filter(|s| !s.is_empty())
        {
            return Some(id.to_string());
        }
    }
    None
}

fn parse_responsive_library_item(item: &Value) -> Option<LibraryItem> {
    let nav = item.get("navigationEndpoint");
    let page_type = nav_page_type(item).unwrap_or("");
    let browse_id = nav_browse_id(item);
    if browse_id
        .map(|s| s.starts_with("MPSP") || s.starts_with("MPED"))
        .unwrap_or(false)
    {
        return None;
    }
    let is_episode = nav
        .and_then(|n| {
            n.pointer("/watchEndpoint/watchEndpointMusicSupportedConfigs/watchEndpointMusicConfig/musicVideoType")
        })
        .and_then(|v| v.as_str())
        == Some("MUSIC_VIDEO_TYPE_PODCAST_EPISODE");
    if is_episode {
        return None;
    }
    let columns = flex_column_texts(item);
    let title = columns
        .first()
        .map(|s| s.trim().to_string())
        .unwrap_or_default();
    if title.is_empty() {
        return None;
    }
    let thumbnail = thumb_from(item);

    match page_type {
        "MUSIC_PAGE_TYPE_ARTIST" | "MUSIC_PAGE_TYPE_LIBRARY_ARTIST" => {
            let id = browse_id?.to_string();
            Some(LibraryItem::Artist(Artist {
                id,
                name: title,
                thumbnail,
                source: TrackSource::YouTubeMusic,
            }))
        }
        "MUSIC_PAGE_TYPE_ALBUM" | "MUSIC_PAGE_TYPE_AUDIOBOOK" => {
            let id = browse_id?.to_string();
            let (artist, year) = album_artist_and_year(item);
            Some(LibraryItem::Album(Album {
                id,
                title,
                artist,
                year,
                thumbnail,
                source: TrackSource::YouTubeMusic,
            }))
        }
        "MUSIC_PAGE_TYPE_PLAYLIST" => {
            let raw = browse_id
                .map(|s| s.strip_prefix("VL").unwrap_or(s).to_string())
                .or_else(|| {
                    nav.and_then(|n| n.pointer("/watchPlaylistEndpoint/playlistId"))
                        .and_then(|v| v.as_str())
                        .map(|s| s.strip_prefix("VL").unwrap_or(s).to_string())
                })
                .or_else(|| find_watch_playlist_id(item))?;
            let raw = raw.trim().to_string();
            if raw.is_empty() || raw == "SE" || raw == "LM" {
                return None;
            }
            let meta = metadata_text_from_flex(item);
            let (owner, track_count) = parse_playlist_meta(&meta);
            Some(LibraryItem::Playlist(Playlist {
                id: format!("ytmusic:{raw}"),
                name: title,
                description: if meta.is_empty() { None } else { Some(meta) },
                thumbnail,
                track_count,
                source: TrackSource::YouTubeMusic,
                owner,
            }))
        }
        _ => {
            let is_song = match nav {
                None | Some(Value::Null) => true,
                Some(n) => {
                    n.get("watchEndpoint").map(|v| !v.is_null()).unwrap_or(false)
                        || n.get("watchPlaylistEndpoint")
                            .map(|v| !v.is_null())
                            .unwrap_or(false)
                }
            };
            if is_song {
                let track = parse_responsive_item(item)?;
                Some(LibraryItem::Track(track))
            } else {
                None
            }
        }
    }
}

fn library_items_from_content(content: &Value) -> Vec<LibraryItem> {
    let mut out = Vec::new();
    if let Some(grid) = content.get("gridRenderer") {
        if let Some(items) = grid.get("items").and_then(|v| v.as_array()) {
            for item in items {
                if let Some(two) = item.get("musicTwoRowItemRenderer") {
                    if let Some(parsed) = parse_two_row_library_item(two) {
                        out.push(parsed);
                    }
                }
            }
        }
    }
    if let Some(carousel) = content.get("musicCarouselShelfRenderer") {
        if let Some(items) = carousel.get("contents").and_then(|v| v.as_array()) {
            for item in items {
                if let Some(two) = item.get("musicTwoRowItemRenderer") {
                    if let Some(parsed) = parse_two_row_library_item(two) {
                        out.push(parsed);
                    }
                }
            }
        }
    }
    if let Some(shelf) = content.get("musicShelfRenderer") {
        if let Some(items) = shelf.get("contents").and_then(|v| v.as_array()) {
            for item in items {
                if let Some(row) = item.get("musicResponsiveListItemRenderer") {
                    if let Some(parsed) = parse_responsive_library_item(row) {
                        out.push(parsed);
                    }
                }
            }
        }
    }
    if let Some(shelf) = content.get("musicPlaylistShelfRenderer") {
        if let Some(items) = shelf.get("contents").and_then(|v| v.as_array()) {
            for item in items {
                if let Some(row) = item.get("musicResponsiveListItemRenderer") {
                    if let Some(parsed) = parse_responsive_library_item(row) {
                        out.push(parsed);
                    }
                }
            }
        }
    }
    if let Some(section) = content.get("itemSectionRenderer") {
        if let Some(items) = section.get("contents").and_then(|v| v.as_array()) {
            for entry in items {
                if let Some(row) = entry.get("musicResponsiveListItemRenderer") {
                    if let Some(parsed) = parse_responsive_library_item(row) {
                        out.push(parsed);
                    }
                }
                if let Some(shelf) = entry.get("musicShelfRenderer") {
                    if let Some(rows) = shelf.get("contents").and_then(|v| v.as_array()) {
                        for row in rows {
                            if let Some(renderer) = row.get("musicResponsiveListItemRenderer") {
                                if let Some(parsed) = parse_responsive_library_item(renderer) {
                                    out.push(parsed);
                                }
                            }
                        }
                    }
                }
                if let Some(grid) = entry.get("gridRenderer") {
                    if let Some(rows) = grid.get("items").and_then(|v| v.as_array()) {
                        for row in rows {
                            if let Some(two) = row.get("musicTwoRowItemRenderer") {
                                if let Some(parsed) = parse_two_row_library_item(two) {
                                    out.push(parsed);
                                }
                            }
                        }
                    }
                }
            }
        }
    }
    out
}

fn contents_continuation(contents: Option<&Value>) -> Option<String> {
    let arr = contents?.as_array()?;
    for item in arr {
        if let Some(token) = item
            .pointer("/continuationItemRenderer/continuationEndpoint/continuationCommand/token")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            return Some(token.to_string());
        }
    }
    None
}

fn continuations_field(continuations: Option<&Value>) -> Option<String> {
    let arr = continuations?.as_array()?;
    let first = arr.first()?;
    let data = first
        .get("nextContinuationData")
        .or_else(|| first.get("nextRadioContinuationData"))?;
    data.get("continuation")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
}

fn first_continuation_token(resp: &Value) -> Option<String> {
    let mut found = Vec::new();
    find_all(resp, "continuationCommand", &mut found);
    for item in found {
        if let Some(t) = item
            .get("token")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            return Some(t.to_string());
        }
    }
    None
}

fn library_continuation_from_content(content: &Value) -> Option<String> {
    if let Some(grid) = content.get("gridRenderer") {
        if let Some(c) = continuations_field(grid.get("continuations")) {
            return Some(c);
        }
    }
    if let Some(shelf) = content.get("musicShelfRenderer") {
        if let Some(c) = contents_continuation(shelf.get("contents")) {
            return Some(c);
        }
        if let Some(c) = continuations_field(shelf.get("continuations")) {
            return Some(c);
        }
    }
    if let Some(shelf) = content.get("musicPlaylistShelfRenderer") {
        if let Some(c) = contents_continuation(shelf.get("contents")) {
            return Some(c);
        }
        if let Some(c) = continuations_field(shelf.get("continuations")) {
            return Some(c);
        }
    }
    if let Some(section) = content.get("itemSectionRenderer") {
        if let Some(entries) = section.get("contents").and_then(|v| v.as_array()) {
            for entry in entries {
                if let Some(shelf) = entry.get("musicShelfRenderer") {
                    if let Some(c) = contents_continuation(shelf.get("contents"))
                        .or_else(|| continuations_field(shelf.get("continuations")))
                    {
                        return Some(c);
                    }
                }
                if let Some(grid) = entry.get("gridRenderer") {
                    if let Some(c) = continuations_field(grid.get("continuations")) {
                        return Some(c);
                    }
                }
            }
        }
    }
    None
}

fn parse_library_page(browse_id: &str, response: &Value, tab_index: usize) -> Result<LibraryPage> {
    let contents = response
        .get("contents")
        .filter(|v| !v.is_null())
        .ok_or_else(|| anyhow!("Library response has no contents: {browse_id}"))?;
    let tabs: Vec<&Value> = contents
        .pointer("/singleColumnBrowseResultsRenderer/tabs")
        .or_else(|| contents.pointer("/twoColumnBrowseResultsRenderer/tabs"))
        .and_then(|v| v.as_array())
        .map(|arr| arr.iter().filter(|v| !v.is_null()).collect())
        .unwrap_or_default();
    let tab_section = |idx: usize| -> Option<&Value> {
        tabs.get(idx)?
            .pointer("/tabRenderer/content/sectionListRenderer")
    };
    let requested_section = tab_section(tab_index);
    let fallback_index = if tabs.len() < 3 { 1 } else { 2 };
    let primary_section = requested_section.or_else(|| tab_section(fallback_index));
    let mut sections: Vec<&Value> = Vec::new();
    if let Some(section) = primary_section {
        sections.push(section);
    }
    if let Some(section) = contents.get("sectionListRenderer") {
        sections.push(section);
    }
    if let Some(section) = contents
        .pointer("/twoColumnBrowseResultsRenderer/secondaryContents/sectionListRenderer")
    {
        sections.push(section);
    }
    if sections.is_empty() {
        bail!("Library response has no library section: {browse_id}");
    }
    let mut section_contents: Vec<&Value> = Vec::new();
    for section in &sections {
        if let Some(arr) = section.get("contents").and_then(|v| v.as_array()) {
            section_contents.extend(arr.iter());
        }
    }
    let mut items: Vec<LibraryItem> = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();
    for content in &section_contents {
        for item in library_items_from_content(content) {
            if seen.insert(item.id().to_string()) {
                items.push(item);
            }
        }
    }
    let continuation = section_contents
        .iter()
        .find_map(|c| library_continuation_from_content(c))
        .or_else(|| {
            sections
                .iter()
                .find_map(|s| continuations_field(s.get("continuations")))
        });
    let title = response
        .pointer("/header/musicHeaderRenderer/title/runs")
        .and_then(|v| v.as_array())
        .map(|runs| {
            runs.iter()
                .filter_map(|r| r.get("text").and_then(|t| t.as_str()))
                .collect::<String>()
        })
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    Ok(LibraryPage {
        items,
        continuation,
        title,
    })
}

fn parse_library_continuation(response: &Value) -> Result<LibraryPage> {
    let continuation_contents = response
        .get("continuationContents")
        .filter(|v| !v.is_null());
    let actions = response
        .get("onResponseReceivedActions")
        .and_then(|v| v.as_array());
    if continuation_contents.is_none() && actions.is_none() {
        bail!("Library continuation response has no contents");
    }

    let section_contents: Vec<&Value> = continuation_contents
        .and_then(|c| c.pointer("/sectionListContinuation/contents"))
        .and_then(|v| v.as_array())
        .map(|arr| arr.iter().collect())
        .unwrap_or_default();
    let mut items: Vec<LibraryItem> = Vec::new();
    for content in &section_contents {
        items.extend(library_items_from_content(content));
    }

    if let Some(grid_items) = continuation_contents
        .and_then(|c| c.pointer("/gridContinuation/items"))
        .and_then(|v| v.as_array())
    {
        for item in grid_items {
            if let Some(two) = item.get("musicTwoRowItemRenderer") {
                if let Some(parsed) = parse_two_row_library_item(two) {
                    items.push(parsed);
                }
            }
        }
    }

    if let Some(shelf) = continuation_contents
        .and_then(|c| c.pointer("/musicShelfContinuation/contents"))
        .and_then(|v| v.as_array())
    {
        for row in shelf {
            if let Some(renderer) = row.get("musicResponsiveListItemRenderer") {
                if let Some(parsed) = parse_responsive_library_item(renderer) {
                    items.push(parsed);
                }
            }
        }
    }

    if let Some(shelf) = continuation_contents
        .and_then(|c| c.pointer("/musicPlaylistShelfContinuation/contents"))
        .and_then(|v| v.as_array())
    {
        for row in shelf {
            if let Some(renderer) = row.get("musicResponsiveListItemRenderer") {
                if let Some(parsed) = parse_responsive_library_item(renderer) {
                    items.push(parsed);
                }
            }
        }
    }

    let action_contents: Vec<&Value> = actions
        .map(|arr| {
            arr.iter()
                .flat_map(|action| {
                    action
                        .pointer("/appendContinuationItemsAction/continuationItems")
                        .and_then(|v| v.as_array())
                        .into_iter()
                        .flatten()
                })
                .collect()
        })
        .unwrap_or_default();
    for row in &action_contents {
        if let Some(renderer) = row.get("musicResponsiveListItemRenderer") {
            if let Some(parsed) = parse_responsive_library_item(renderer) {
                items.push(parsed);
            }
        }
    }

    let continuation = section_contents
        .iter()
        .find_map(|c| library_continuation_from_content(c))
        .or_else(|| {
            continuation_contents
                .and_then(|c| continuations_field(c.pointer("/sectionListContinuation/continuations")))
        })
        .or_else(|| {
            continuation_contents
                .and_then(|c| continuations_field(c.pointer("/gridContinuation/continuations")))
        })
        .or_else(|| {
            continuation_contents.and_then(|c| {
                contents_continuation(c.pointer("/musicShelfContinuation/contents"))
            })
        })
        .or_else(|| {
            continuation_contents.and_then(|c| {
                continuations_field(c.pointer("/musicShelfContinuation/continuations"))
            })
        })
        .or_else(|| {
            continuation_contents.and_then(|c| {
                contents_continuation(c.pointer("/musicPlaylistShelfContinuation/contents"))
            })
        })
        .or_else(|| {
            continuation_contents.and_then(|c| {
                continuations_field(c.pointer("/musicPlaylistShelfContinuation/continuations"))
            })
        })
        .or_else(|| {
            for item in &action_contents {
                if let Some(token) = item
                    .pointer("/continuationItemRenderer/continuationEndpoint/continuationCommand/token")
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                {
                    return Some(token.to_string());
                }
            }
            None
        });

    Ok(LibraryPage {
        items,
        continuation,
        title: None,
    })
}

impl YouTubeMusic {
    pub fn new(auth: Arc<AuthStore>) -> Self {
        let http = Client::builder()
            .connect_timeout(Duration::from_secs(15))
            .timeout(Duration::from_secs(30))
            .build()
            .unwrap_or_else(|_| Client::new());
        Self { auth, http }
    }

    pub fn anonymous() -> Self {
        let path = std::env::temp_dir().join("divine-anon-auth.json");
        Self::new(Arc::new(AuthStore::open(path)))
    }

    fn post_inner(
        &self,
        client: &YtClient,
        endpoint: &str,
        body: &Value,
        auth: &YouTubeAuthContext,
        set_login: bool,
    ) -> Result<Value> {
        let url = format!(
            "{}/youtubei/v1/{}?prettyPrint=false",
            client.origin, endpoint
        );
        let mut headers = HeaderMap::new();
        headers.insert(CONTENT_TYPE, HeaderValue::from_static("application/json"));
        headers.insert(USER_AGENT, HeaderValue::from_str(client.user_agent)?);
        headers.insert(
            "X-Goog-Api-Format-Version",
            HeaderValue::from_static("1"),
        );
        headers.insert(
            "X-YouTube-Client-Name",
            HeaderValue::from_str(client.client_id)?,
        );
        headers.insert(
            "X-YouTube-Client-Version",
            HeaderValue::from_str(client.client_version)?,
        );
        headers.insert("X-Origin", HeaderValue::from_str(client.origin)?);
        headers.insert("Referer", HeaderValue::from_str(client.referer)?);
        if let Some(visitor) = auth
            .visitor_data
            .as_deref()
            .map(str::trim)
            .filter(|v| !v.is_empty())
        {
            headers.insert("X-Goog-Visitor-Id", HeaderValue::from_str(visitor)?);
        }
        if set_login && client.supports_cookie_auth {
            if let Some(cookie) = auth
                .cookie
                .as_deref()
                .map(str::trim)
                .filter(|v| !v.is_empty())
            {
                headers.insert("cookie", HeaderValue::from_str(cookie)?);
                if let Some(login_cookie) = youtube_login_cookie_value(Some(cookie)) {
                    let current_time = SystemTime::now()
                        .duration_since(UNIX_EPOCH)
                        .map(|d| d.as_secs())
                        .unwrap_or(0);
                    let sapisid_hash =
                        sha1_hex(&format!("{current_time} {login_cookie} {}", client.origin));
                    headers.insert(
                        "Authorization",
                        HeaderValue::from_str(&format!(
                            "SAPISIDHASH {current_time}_{sapisid_hash}"
                        ))?,
                    );
                    headers.insert("X-Goog-AuthUser", HeaderValue::from_static("0"));
                    if let Some(page_id) = delegated_session_id_or_none(auth.data_sync_id.as_deref())
                    {
                        headers.insert("X-Goog-PageId", HeaderValue::from_str(&page_id)?);
                    }
                }
            }
        }

        let resp = self.http.post(&url).headers(headers).json(body).send()?;
        let status = resp.status();
        let text = resp.text().unwrap_or_default();
        if !status.is_success() {
            let snippet = text.chars().take(200).collect::<String>();
            bail!(
                "YouTube Music request failed ({}): {}",
                status.as_u16(),
                snippet
            );
        }
        serde_json::from_str::<Value>(&text)
            .map_err(|e| anyhow!("YouTube Music returned invalid JSON: {e}"))
    }

    fn browse_request(&self, state: &AuthState, browse_id: &str) -> Result<Value> {
        let ctx = state.youtube_auth_context();
        let login = ctx.has_login_cookie();
        let body = json!({
            "context": context_for_state(&WEB_REMIX, &ctx, login),
            "browseId": browse_id,
        });
        self.post_inner(&WEB_REMIX, "browse", &body, &ctx, login)
    }

    fn browse_raw(&self, browse_id: &str) -> Result<Value> {
        let snapshot = self.auth.snapshot();
        self.browse_request(&snapshot, browse_id)
    }

    fn parse_playlist_rows(resp: &Value) -> Vec<Track> {
        let mut tracks: Vec<Track> = Vec::new();
        let mut seen = HashSet::new();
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
        tracks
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
        let (owner, meta_count) = parse_playlist_meta(&subtitle);
        let thumbnail = header.and_then(thumb_from);

        let tracks = Self::parse_playlist_rows(resp);

        let playlist = Playlist {
            id: format!("ytmusic:{raw_id}"),
            name: title,
            description: if subtitle.is_empty() {
                None
            } else {
                Some(subtitle)
            },
            thumbnail,
            track_count: if meta_count > 0 { meta_count } else { tracks.len() as u32 },
            source: TrackSource::YouTubeMusic,
            owner,
        };
        (playlist, tracks)
    }

    fn playlist_page(&self, raw_id: &str) -> Result<(Playlist, Vec<Track>)> {
        let clean = raw_id.strip_prefix("ytmusic:").unwrap_or(raw_id).trim();
        if clean.is_empty() {
            bail!("missing playlist id");
        }
        let browse_id = if clean.starts_with("VL") {
            clean.to_string()
        } else {
            format!("VL{clean}")
        };
        let snapshot = self.auth.snapshot();
        let resp = self.browse_request(&snapshot, &browse_id)?;
        Ok(Self::parse_playlist_page(clean, &resp))
    }

    pub fn playlist_first_page(&self, raw_id: &str) -> Result<(Playlist, Vec<Track>, Option<String>)> {
        let clean = raw_id.strip_prefix("ytmusic:").unwrap_or(raw_id).trim();
        if clean.is_empty() {
            bail!("missing playlist id");
        }
        let browse_id = if clean.starts_with("VL") {
            clean.to_string()
        } else {
            format!("VL{clean}")
        };
        let snapshot = self.auth.snapshot();
        let resp = self.browse_request(&snapshot, &browse_id)?;
        let (playlist, tracks) = Self::parse_playlist_page(clean, &resp);
        let continuation = first_continuation_token(&resp);
        Ok((playlist, tracks, continuation))
    }

    pub fn playlist_more(&self, continuation: &str) -> Result<(Vec<Track>, Option<String>)> {
        let token = continuation.trim();
        if token.is_empty() {
            return Ok((Vec::new(), None));
        }
        let snapshot = self.auth.snapshot();
        let ctx = snapshot.youtube_auth_context();
        let login = ctx.has_login_cookie();
        let body = json!({
            "context": context_for_state(&WEB_REMIX, &ctx, login),
            "continuation": token,
        });
        let resp = self.post_inner(&WEB_REMIX, "browse", &body, &ctx, login)?;
        let tracks = Self::parse_playlist_rows(&resp);
        let next = first_continuation_token(&resp);
        Ok((tracks, next))
    }

    /// Fetch and parse the account menu for the given auth state.
    pub fn account_info_for(&self, state: &AuthState) -> Result<YouTubeAccountInfo> {
        let ctx = state.youtube_auth_context();
        let body = json!({
            "context": context_for_state(&WEB_REMIX, &ctx, true),
            "deviceTheme": "DEVICE_THEME_SELECTED",
            "userInterfaceTheme": "USER_INTERFACE_THEME_DARK",
        });
        let resp = self.post_inner(&WEB_REMIX, "account/account_menu", &body, &ctx, true)?;
        parse_account_menu_response(&resp)
    }

    pub fn account_info(&self) -> Result<YouTubeAccountInfo> {
        self.account_info_for(&self.auth.snapshot())
    }

    /// Resolve the account data sync id via the account switcher endpoint.
    pub fn account_data_sync_id_for(&self, state: &AuthState) -> Result<String> {
        let ctx = state.youtube_auth_context();
        let body = json!({
            "context": context_for_state(&WEB_SWITCHER, &ctx, true),
            "requestType": "ACCOUNTS_LIST_REQUEST_TYPE_CHANNEL_SWITCHER",
            "callCircumstance": "SWITCHING_USERS_FULL",
        });
        let resp = self.post_inner(
            &WEB_SWITCHER,
            "account/accounts_list",
            &body,
            &ctx,
            true,
        )?;
        parse_account_data_sync_id_response(&resp)
    }

    pub fn account_data_sync_id(&self) -> Result<String> {
        self.account_data_sync_id_for(&self.auth.snapshot())
    }

    /// Authenticated WEB_REMIX library browse (single page).
    pub fn library(&self, browse_id: &str, tab_index: usize) -> Result<LibraryPage> {
        let snapshot = self.auth.snapshot();
        let ctx = snapshot.youtube_auth_context();
        let body = json!({
            "context": context_for_state(&WEB_REMIX, &ctx, true),
            "browseId": browse_id,
        });
        let resp = self.post_inner(&WEB_REMIX, "browse", &body, &ctx, true)?;
        parse_library_page(browse_id, &resp, tab_index)
    }

    /// Authenticated WEB_REMIX library continuation.
    pub fn library_continuation(&self, continuation: &str) -> Result<LibraryPage> {
        let snapshot = self.auth.snapshot();
        let ctx = snapshot.youtube_auth_context();
        let body = json!({
            "context": context_for_state(&WEB_REMIX, &ctx, true),
            "continuation": continuation,
        });
        let resp = self.post_inner(&WEB_REMIX, "browse", &body, &ctx, true)?;
        parse_library_continuation(&resp)
    }

    /// Fetch a complete library tab, following all continuations.
    pub fn library_all(&self, browse_id: &str) -> Result<LibraryPage> {
        let page = self.library(browse_id, 0)?;
        let mut items: Vec<LibraryItem> = Vec::new();
        let mut seen: HashSet<String> = HashSet::new();
        for item in page.items {
            if seen.insert(item.id().to_string()) {
                items.push(item);
            }
        }
        let title = page.title;
        let mut continuation = page.continuation;
        let mut seen_continuations: HashSet<String> = HashSet::new();
        let mut request_count = 0usize;
        while let Some(token) = continuation.take() {
            let token = token.trim().to_string();
            if token.is_empty() {
                break;
            }
            if request_count >= LIBRARY_COMPLETION_MAX_REQUESTS {
                bail!("Library continuation limit exceeded");
            }
            if !seen_continuations.insert(token.clone()) {
                bail!("Repeated library continuation");
            }
            request_count += 1;
            let next = self.library_continuation(&token)?;
            for item in next.items {
                if seen.insert(item.id().to_string()) {
                    items.push(item);
                }
            }
            continuation = next.continuation;
        }
        Ok(LibraryPage {
            items,
            continuation: None,
            title,
        })
    }

    pub fn home_page(&self) -> Result<Vec<Track>> {
        let resp = self.browse_raw("FEmusic_home")?;
        let mut tracks: Vec<Track> = Vec::new();
        let mut playlist_ids: Vec<String> = Vec::new();
        let mut seen_ids = HashSet::new();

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
            if let Ok((_, playlist_tracks)) = self.playlist_page(&pid) {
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
        let (owner, count) = parse_playlist_meta(&parsed.subtitle);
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
        let mut seen = HashSet::new();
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

    /// Saved albums from the signed-in YouTube Music library.
    pub fn library_albums(&self) -> Result<Vec<Album>> {
        let page = self.library_all("FEmusic_liked_albums")?;
        Ok(page
            .items
            .into_iter()
            .filter_map(|item| match item {
                LibraryItem::Album(album) => Some(album),
                _ => None,
            })
            .collect())
    }

    /// Subscribed artists from the signed-in YouTube Music library.
    pub fn library_artists(&self) -> Result<Vec<Artist>> {
        let page = self.library_all("FEmusic_library_corpus_artists")?;
        Ok(page
            .items
            .into_iter()
            .filter_map(|item| match item {
                LibraryItem::Artist(artist) => Some(artist),
                _ => None,
            })
            .collect())
    }

    /// Fetch a playlist's metadata and full track list in one browse call.
    pub fn playlist_bundle(&self, playlist_id: &str) -> Result<(Playlist, Vec<Track>)> {
        self.playlist_page(playlist_id)
    }

    fn ensure_visitor_data(&self, ctx: &YouTubeAuthContext) -> YouTubeAuthContext {
        if ctx
            .visitor_data
            .as_deref()
            .map(str::trim)
            .filter(|v| !v.is_empty())
            .is_some()
        {
            return ctx.clone();
        }
        let body = json!({
            "context": context_for_state(&WEB_REMIX, ctx, false),
            "browseId": "FEmusic_home",
        });
        let resolved = self
            .post_inner(&WEB_REMIX, "browse", &body, ctx, false)
            .ok()
            .and_then(|resp| {
                resp.pointer("/responseContext/visitorData")
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .filter(|v| !v.is_empty())
                    .map(str::to_string)
            });
        let Some(visitor) = resolved else {
            return ctx.clone();
        };
        let stored = visitor.clone();
        self.auth.update(|s| {
            s.youtube_visitor_data = Some(stored.clone());
        });
        let mut next = ctx.clone();
        next.visitor_data = Some(visitor);
        next
    }

    fn player_request(&self, video_id: &str, client: &PlayerClient) -> Result<Value> {
        let snapshot = self.auth.snapshot();
        let ctx = self.ensure_visitor_data(&snapshot.youtube_auth_context());
        let include_data_sync = client.supports_cookie_auth && ctx.has_playback_login_context();
        match self.execute_player_request(video_id, client, &ctx, include_data_sync) {
            Ok(value) => Ok(value),
            Err(failure) => {
                let message = failure.to_string();
                let is_bad_request = message.contains("player request failed (400");
                let is_invalid_argument = message.contains("INVALID_ARGUMENT")
                    || message.to_ascii_lowercase().contains("invalid argument");
                let origin_mismatch = message.to_ascii_lowercase().contains("origin doesn't match host");
                if include_data_sync && is_bad_request && is_invalid_argument && !origin_mismatch {
                    self.execute_player_request(video_id, client, &ctx, false)
                } else {
                    Err(failure)
                }
            }
        }
    }

    fn execute_player_request(
        &self,
        video_id: &str,
        client: &PlayerClient,
        ctx: &YouTubeAuthContext,
        include_data_sync: bool,
    ) -> Result<Value> {
        let url = format!("{}/youtubei/v1/player?prettyPrint=false", client.origin);
        let use_login = client.supports_cookie_auth && ctx.has_login_cookie();

        let mut client_obj = client_context(client);
        if let Some(visitor) = ctx
            .visitor_data
            .as_deref()
            .map(str::trim)
            .filter(|v| !v.is_empty())
        {
            if let Some(map) = client_obj.as_object_mut() {
                map.insert("visitorData".to_string(), json!(visitor));
            }
        }
        let mut user_obj = serde_json::Map::new();
        user_obj.insert("lockedSafetyMode".to_string(), json!(false));
        if use_login {
            let data_sync = if include_data_sync {
                ctx.data_sync_id.as_deref()
            } else {
                None
            };
            if let Some(delegated) = delegated_session_id_or_none(data_sync) {
                user_obj.insert("onBehalfOfUser".to_string(), json!(delegated));
            }
        }
        let body = json!({
            "context": {
                "client": client_obj,
                "user": Value::Object(user_obj),
                "request": {
                    "internalExperimentFlags": [],
                    "useSsl": true,
                },
            },
            "videoId": video_id,
            "contentCheckOk": true,
            "racyCheckOk": true,
        });

        let mut headers = HeaderMap::new();
        headers.insert(CONTENT_TYPE, HeaderValue::from_static("application/json"));
        headers.insert(USER_AGENT, HeaderValue::from_str(client.user_agent)?);
        headers.insert(
            "X-Goog-Api-Format-Version",
            HeaderValue::from_static("1"),
        );
        headers.insert(
            "X-YouTube-Client-Name",
            HeaderValue::from_str(client.client_id)?,
        );
        headers.insert(
            "X-YouTube-Client-Version",
            HeaderValue::from_str(client.client_version)?,
        );
        headers.insert("X-Origin", HeaderValue::from_str(client.origin)?);
        headers.insert("Referer", HeaderValue::from_str(client.referer)?);
        if let Some(visitor) = ctx
            .visitor_data
            .as_deref()
            .map(str::trim)
            .filter(|v| !v.is_empty())
        {
            headers.insert("X-Goog-Visitor-Id", HeaderValue::from_str(visitor)?);
        }
        if use_login {
            if let Some(cookie) = ctx
                .cookie
                .as_deref()
                .map(str::trim)
                .filter(|v| !v.is_empty())
            {
                headers.insert("cookie", HeaderValue::from_str(cookie)?);
                if let Some(login_cookie) = youtube_login_cookie_value(Some(cookie)) {
                    let current_time = SystemTime::now()
                        .duration_since(UNIX_EPOCH)
                        .map(|d| d.as_secs())
                        .unwrap_or(0);
                    let sapisid_hash =
                        sha1_hex(&format!("{current_time} {login_cookie} {}", client.origin));
                    headers.insert(
                        "Authorization",
                        HeaderValue::from_str(&format!(
                            "SAPISIDHASH {current_time}_{sapisid_hash}"
                        ))?,
                    );
                    headers.insert("X-Goog-AuthUser", HeaderValue::from_static("0"));
                    let page_id = if include_data_sync {
                        delegated_session_id_or_none(ctx.data_sync_id.as_deref())
                    } else {
                        None
                    };
                    if let Some(page_id) = page_id {
                        headers.insert("X-Goog-PageId", HeaderValue::from_str(&page_id)?);
                    }
                }
            }
        }

        let resp = self
            .http
            .post(&url)
            .timeout(CLIENT_TIMEOUT)
            .headers(headers)
            .json(&body)
            .send()?;
        let status = resp.status();
        let text = resp.text().unwrap_or_default();
        if !status.is_success() {
            bail!(
                "YouTube Music player request failed ({}): {}",
                status.as_u16(),
                text.chars().take(200).collect::<String>()
            );
        }
        serde_json::from_str::<Value>(&text)
            .map_err(|e| anyhow!("YouTube Music player JSON error: {e}"))
    }

    fn probe_stream_url(&self, url: &str, client: &PlayerClient) -> Result<()> {
        let resp = self
            .http
            .get(url)
            .timeout(PROBE_TIMEOUT)
            .header(USER_AGENT, client.user_agent)
            .header("Range", "bytes=0-1")
            .send()?;
        let status = resp.status();
        if !status.is_success() {
            bail!("stream check returned HTTP {}", status.as_u16());
        }
        // A start-only probe passes even when googlevideo restricts the URL to
        // a prefix window (~1 MiB) and rejects every later byte. Confirm that a
        // mid-file byte is fetchable so playback cannot stall past the prefix.
        let later = self
            .http
            .get(url)
            .timeout(PROBE_TIMEOUT)
            .header(USER_AGENT, client.user_agent)
            .header("Range", "bytes=1048576-1048577")
            .send()?;
        let later_status = later.status();
        // 416 means the track is shorter than 1 MiB; that is a valid full file.
        if later_status.is_success() || later_status.as_u16() == 416 {
            Ok(())
        } else {
            bail!("stream mid-file check returned HTTP {}", later_status.as_u16());
        }
    }

    fn resolve_track_stream(&self, id: &str) -> Result<crate::TrackStream> {
        let snapshot = self.auth.snapshot();
        let preferred = snapshot.youtube_preferred_client.clone();
        let mut order: Vec<&'static str> = PLAYER_CLIENTS.iter().map(|c| c.key).collect();
        // Only a preferred client that still serves arbitrary byte ranges is
        // trusted first; older builds persisted clients whose URLs are capped.
        if let Some(pref) = preferred.as_deref() {
            if pref == "VISIONOS" {
                if let Some(pos) = order.iter().position(|k| *k == pref) {
                    let key = order.remove(pos);
                    order.insert(0, key);
                }
            }
        }
        let started = Instant::now();
        let mut errors: Vec<String> = Vec::new();
        for key in order {
            if started.elapsed() > TOTAL_PLAY_TIMEOUT {
                break;
            }
            let Some(client) = PLAYER_CLIENTS.iter().find(|c| c.key == key) else {
                continue;
            };
            let result = (|| -> Result<crate::TrackStream> {
                let resp = self.player_request(id, client)?;
                let Some(url) = pick_audio_url(&resp) else {
                    let status = resp
                        .pointer("/playabilityStatus/status")
                        .and_then(|v| v.as_str())
                        .unwrap_or("UNKNOWN");
                    let reason = resp
                        .pointer("/playabilityStatus/reason")
                        .and_then(|v| v.as_str())
                        .unwrap_or("no audio stream returned");
                    bail!("{status}: {reason}");
                };
                self.probe_stream_url(&url, client)?;
                Ok(crate::TrackStream {
                    url,
                    user_agent: Some(client.user_agent.to_string()),
                    referer: Some(client.referer.to_string()),
                })
            })();
            match result {
                Ok(stream) => {
                    if preferred.as_deref() != Some(client.key) {
                        self.auth.update(|s| {
                            s.youtube_preferred_client = Some(client.key.to_string());
                        });
                    }
                    return Ok(stream);
                }
                Err(e) => errors.push(format!("{}: {}", client.key, e)),
            }
        }
        bail!(
            "No YouTube Music playback client returned a playable stream ({})",
            errors.join("; ")
        )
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

impl YouTubeMusic {
    pub fn get_track_stream(&self, track_id: &str) -> Result<crate::TrackStream> {
        let id = track_id
            .strip_prefix("ytmusic:")
            .unwrap_or(track_id)
            .trim();
        if id.is_empty() {
            bail!("missing YouTube Music video id");
        }
        self.resolve_track_stream(id)
    }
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
        let ctx = snapshot.youtube_auth_context();
        let login = ctx.has_login_cookie();
        let body = json!({
            "context": context_for_state(&WEB_REMIX, &ctx, login),
            "query": q,
            "params": SEARCH_PARAMS,
        });
        let resp = self.post_inner(&WEB_REMIX, "search", &body, &ctx, login)?;
        let mut rows = Vec::new();
        find_all(&resp, "musicResponsiveListItemRenderer", &mut rows);
        let mut tracks = Vec::new();
        let mut seen = HashSet::new();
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
        self.get_track_stream(track_id).map(|s| s.url)
    }

    fn get_library(&self) -> Result<Vec<Track>> {
        let snapshot = self.auth.snapshot();
        if !snapshot.youtube_connected() {
            return Ok(Vec::new());
        }
        let mut tracks: Vec<Track> = self
            .library_all("VLLM")?
            .items
            .into_iter()
            .filter_map(|item| match item {
                LibraryItem::Track(track) => Some(track),
                _ => None,
            })
            .collect();
        if tracks.is_empty() {
            tracks = self
                .library_all("FEmusic_liked_videos")?
                .items
                .into_iter()
                .filter_map(|item| match item {
                    LibraryItem::Track(track) => Some(track),
                    _ => None,
                })
                .collect();
        }
        Ok(tracks)
    }

    fn get_playlists(&self) -> Result<Vec<Playlist>> {
        let snapshot = self.auth.snapshot();
        if snapshot.youtube_connected() {
            let page = self.library_all("FEmusic_liked_playlists")?;
            return Ok(page
                .items
                .into_iter()
                .filter_map(|item| match item {
                    LibraryItem::Playlist(playlist) => Some(playlist),
                    _ => None,
                })
                .collect());
        }
        self.home_playlists()
    }

    fn import_playlist(&self, playlist_id: &str) -> Result<Playlist> {
        let (playlist, _) = self.playlist_page(playlist_id)?;
        Ok(playlist)
    }
}

impl YouTubeMusic {
    pub fn get_playlist_tracks(&self, playlist_id: &str) -> Result<Vec<Track>> {
        let (_, tracks) = self.playlist_page(playlist_id)?;
        Ok(tracks)
    }
}

#[allow(dead_code)]
pub fn preview_audio_url(_response: &Value) -> Option<String> {
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pick_audio_url_prefers_m4a_audio() {
        let resp = json!({
            "streamingData": {
                "adaptiveFormats": [
                    { "itag": 251, "mimeType": "audio/webm; codecs=\"opus\"", "url": "https://example/webm" },
                    { "itag": 140, "mimeType": "audio/mp4; codecs=\"mp4a.40.2\"", "url": "https://example/m4a" },
                    { "itag": 137, "mimeType": "video/mp4; codecs=\"avc1.640028\"", "url": "https://example/video" }
                ]
            }
        });
        assert_eq!(pick_audio_url(&resp).as_deref(), Some("https://example/m4a"));
    }

    #[test]
    fn pick_audio_url_ignores_ciphered_formats() {
        let resp = json!({
            "streamingData": {
                "adaptiveFormats": [
                    { "itag": 140, "mimeType": "audio/mp4", "signatureCipher": "s=abc" }
                ]
            }
        });
        assert_eq!(pick_audio_url(&resp), None);
    }

    #[test]
    fn sha1_matches_known_value() {
        assert_eq!(sha1_hex("abc"), "a9993e364706816aba3e25717850c26c9cd0d89d");
    }

    #[test]
    fn parses_account_menu() {
        let resp = json!({
            "actions": [{
                "openPopupAction": {
                    "popup": {
                        "multiPageMenuRenderer": {
                            "header": {
                                "activeAccountHeaderRenderer": {
                                    "accountName": {"runs": [{"text": "Test User"}]},
                                    "email": {"runs": [{"text": "test@example.com"}]},
                                    "channelHandle": {"runs": [{"text": "@test"}]},
                                    "accountPhoto": {"thumbnails": [{"url": "//lh3.googleusercontent.com/a"}]}
                                }
                            }
                        }
                    }
                }
            }]
        });
        let info = parse_account_menu_response(&resp).unwrap();
        assert_eq!(info.name, "Test User");
        assert_eq!(info.email.as_deref(), Some("test@example.com"));
        assert_eq!(info.channel_handle.as_deref(), Some("@test"));
        assert_eq!(info.thumbnail.as_deref(), Some("https://lh3.googleusercontent.com/a"));
    }

    #[test]
    fn parses_account_data_sync_id_selected_first() {
        let resp = json!({
            "onResponseReceivedActions": [{
                "appendContinuationItemsAction": {
                    "continuationItems": [
                        {"accountItemRenderer": {"isSelected": false, "serviceEndpoint": {"datasyncId": "old||user1"}}},
                        {"accountItemRenderer": {"isSelected": true, "serviceEndpoint": {"dataSyncId": "new||user2"}}},
                        {"accountItemRenderer": {"isDisabled": true, "isSelected": true, "serviceEndpoint": {"dataSyncId": "bad||user3"}}}
                    ]
                }
            }]
        });
        assert_eq!(parse_account_data_sync_id_response(&resp).unwrap(), "new||user2");
    }

    #[test]
    fn parses_responsive_library_song() {
        let row = json!({
            "flexColumns": [
                {"musicResponsiveListItemFlexColumnRenderer": {"text": {"runs": [{"text": "Song Title"}]}}},
                {"musicResponsiveListItemFlexColumnRenderer": {"text": {"runs": [{"text": "Artist • Album • 2024"}]}}}
            ],
            "fixedColumns": [
                {"musicResponsiveListItemFlexColumnRenderer": {"text": {"runs": [{"text": "3:21"}]}}}
            ],
            "playlistItemData": {"videoId": "abc123"},
            "navigationEndpoint": {"watchEndpoint": {"videoId": "abc123"}},
            "thumbnail": {"musicThumbnailRenderer": {"thumbnail": {"thumbnails": [{"url": "https://example/t.jpg"}]}}}
        });
        let item = parse_responsive_library_item(&row).unwrap();
        match item {
            LibraryItem::Track(t) => {
                assert_eq!(t.id, "ytmusic:abc123");
                assert_eq!(t.title, "Song Title");
                assert_eq!(t.artist, "Artist");
                assert_eq!(t.duration_ms, 201_000);
            }
            _ => panic!("expected track"),
        }
    }

    #[test]
    fn parses_two_row_library_playlist_and_artist() {
        let playlist = json!({
            "title": {"runs": [{"text": "My Playlist"}]},
            "subtitle": {"runs": [{"text": "10 songs"}]},
            "navigationEndpoint": {"browseEndpoint": {
                "browseId": "VLPL123",
                "browseEndpointContextSupportedConfigs": {"browseEndpointContextMusicConfig": {"pageType": "MUSIC_PAGE_TYPE_PLAYLIST"}}
            }}
        });
        match parse_two_row_library_item(&playlist).unwrap() {
            LibraryItem::Playlist(p) => {
                assert_eq!(p.id, "ytmusic:PL123");
                assert_eq!(p.name, "My Playlist");
                assert_eq!(p.track_count, 10);
            }
            _ => panic!("expected playlist"),
        }

        let artist = json!({
            "title": {"runs": [{"text": "Artist Name"}]},
            "subtitle": {"runs": [{"text": "Artist"}]},
            "navigationEndpoint": {"browseEndpoint": {
                "browseId": "UC123",
                "browseEndpointContextSupportedConfigs": {"browseEndpointContextMusicConfig": {"pageType": "MUSIC_PAGE_TYPE_ARTIST"}}
            }}
        });
        match parse_two_row_library_item(&artist).unwrap() {
            LibraryItem::Artist(a) => {
                assert_eq!(a.id, "UC123");
                assert_eq!(a.name, "Artist Name");
            }
            _ => panic!("expected artist"),
        }
    }
}
