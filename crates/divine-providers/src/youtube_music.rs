//! YouTube Music provider using InnerTube (WEB_REMIX browse/search + multi-client player).

use crate::Provider;
use anyhow::{anyhow, bail, Result};
use divine_core::auth::{
    delegated_session_id_or_none, normalize_data_sync_id, youtube_login_cookie_value, AuthState,
    AuthStore, YouTubeAuthContext,
};
use divine_core::models::{Album, Artist, Playlist, Track, TrackSource};
use reqwest::blocking::Client;
use reqwest::header::{HeaderMap, HeaderValue, CONTENT_RANGE, CONTENT_TYPE, USER_AGENT};
use serde_json::{json, Value};
use sha1::{Digest, Sha1};
use std::collections::HashSet;
use std::ffi::OsStr;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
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

const SEARCH_PARAMS: &str = "EgWKAQIIAQ%3D%3D";
const VIDEO_SEARCH_PARAMS: &str = "EgWKAQIQAWoKEAkQChAFEAMQBA%3D%3D";
const ARTIST_SEARCH_PARAMS: &str = "EgWKAQIgAQ%3D%3D";

const CLIENT_TIMEOUT: Duration = Duration::from_secs(7);
const PROBE_TIMEOUT: Duration = Duration::from_secs(4);
const TOTAL_PLAY_TIMEOUT: Duration = Duration::from_secs(25);
const YTDLP_ENV_VAR: &str = "DIVINE_YTDLP";
const YTDLP_TIMEOUT: Duration = Duration::from_secs(25);
const YTDLP_AVAILABLE_AT_MAX_SLEEP: Duration = Duration::from_secs(15);
const YTDLP_AVAILABLE_AT_MAX_TOTAL_SLEEP: Duration = Duration::from_secs(30);
const YTDLP_FORMAT_SELECTOR: &str = "18/best[ext=mp4][acodec!=none][vcodec!=none]";
const LIBRARY_COMPLETION_MAX_REQUESTS: usize = 500;
const YOUTUBE_PLAYLIST_MAX_PAGES: usize = 50;
const YOUTUBE_PLAYLIST_MAX_TRACKS: usize = 5000;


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


const PLAYER_CLIENTS: [PlayerClient; 8] = [
    PlayerClient {
        key: "IOS_PRODUCER",
        client_name: "IOS_PRODUCER",
        client_id: "92",
        client_version: "0.147.945",
        user_agent: "com.google.ios.youtubeproducer/0.147.945 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)",
        origin: YOUTUBE_ORIGIN,
        referer: YOUTUBE_REFERER,
        supports_cookie_auth: false,
    },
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
        "IOS_PRODUCER" => json!({
            "clientName": client.client_name,
            "clientVersion": client.client_version,
            "deviceMake": "Apple",
            "deviceModel": "iPhone16,2",
            "osName": "iPhone",
            "osVersion": "18.3.2.22D82",
            "hl": "en",
            "gl": "US",
        }),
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
    if parts.len() > 3
        || parts
            .iter()
            .any(|p| p.is_empty() || !p.chars().all(|c| c.is_ascii_digit()))
    {
        return 0;
    }
    let mut seconds: u64 = 0;
    for p in parts {
        let Ok(part) = p.parse::<u64>() else {
            return 0;
        };
        let Some(next) = seconds
            .checked_mul(60)
            .and_then(|s| s.checked_add(part))
        else {
            return 0;
        };
        seconds = next;
    }
    let Some(ms) = seconds.checked_mul(1000) else {
        return 0;
    };
    ms.min(u32::MAX as u64) as u32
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
        .split('•')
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
            let segments: Vec<&str> = group.split('•').collect();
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
        .filter(|p| {
            !is_year_like(p)
                && !matches!(p.as_str(), "Single" | "EP" | "Album")
                && !p.contains(" views")
                && !p.contains(" plays")
        })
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
        .pointer("/responseContext/mainAppWebResponseContext")
        .and_then(|context| {
            context
                .get("dataSyncId")
                .or_else(|| context.get("datasyncId"))
        })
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

fn radio_continuation_token(resp: &Value) -> Option<String> {
    for key in ["nextRadioContinuationData", "nextContinuationData"] {
        let mut nodes = Vec::new();
        collect_objects_named(resp, key, &mut nodes);
        for node in nodes {
            if let Some(token) = node
                .get("continuation")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
            {
                return Some(token.to_string());
            }
        }
    }
    None
}

fn parse_playlist_panel_track(renderer: &Value) -> Option<Track> {
    let video_id = renderer
        .get("videoId")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())?;
    let title = renderer
        .get("title")
        .map(text_of)
        .unwrap_or_default()
        .trim()
        .to_string();
    if title.is_empty() {
        return None;
    }
    let short_byline = renderer
        .get("shortBylineText")
        .map(text_of)
        .unwrap_or_default()
        .trim()
        .to_string();
    let byline = renderer
        .get("longBylineText")
        .map(text_of)
        .unwrap_or_default();
    let parts: Vec<&str> = byline
        .split(" • ")
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .collect();
    let mut artist = short_byline;
    if artist.is_empty() {
        artist = parts.first().copied().unwrap_or("").to_string();
    }
    let album = parts
        .get(1)
        .filter(|part| !is_year_like(part))
        .map(|part| (*part).to_string())
        .unwrap_or_default();
    let duration_ms = renderer
        .get("lengthText")
        .map(text_of)
        .map(|t| parse_duration_text(&t))
        .unwrap_or(0);
    Some(Track {
        id: format!("ytmusic:{video_id}"),
        title,
        artist,
        album,
        duration_ms,
        thumbnail: thumb_from(renderer),
        color: None,
        source: TrackSource::YouTubeMusic,
        stream_url: None,
    })
}

fn playlist_panel_tracks(resp: &Value, limit: usize) -> Vec<Track> {
    let mut renderers = Vec::new();
    collect_objects_named(resp, "playlistPanelVideoRenderer", &mut renderers);
    let mut tracks = Vec::new();
    let mut seen = HashSet::new();
    for renderer in renderers {
        if tracks.len() >= limit {
            break;
        }
        if let Some(track) = parse_playlist_panel_track(renderer) {
            if seen.insert(track.id.clone()) {
                tracks.push(track);
            }
        }
    }
    tracks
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

fn largest_thumbnail(thumbnails: &Value) -> Option<String> {
    let arr = thumbnails.as_array()?;
    arr.iter()
        .filter_map(|entry| {
            let url = entry.get("url").and_then(|v| v.as_str())?.trim();
            if url.is_empty() {
                return None;
            }
            let width = entry.get("width").and_then(|v| v.as_u64()).unwrap_or(0);
            Some((width, normalize_thumb_url(url)))
        })
        .max_by_key(|(width, _)| *width)
        .map(|(_, url)| url)
}

fn parse_youtube_lockup(lockup: &Value) -> Option<Track> {
    if lockup.get("contentType").and_then(|v| v.as_str()) != Some("LOCKUP_CONTENT_TYPE_VIDEO") {
        return None;
    }
    let video_id = lockup
        .get("contentId")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())?;
    let title = lockup
        .pointer("/metadata/lockupMetadataViewModel/title")
        .map(text_of)
        .unwrap_or_default()
        .trim()
        .to_string();
    if title.is_empty() {
        return None;
    }
    let artist = lockup
        .pointer("/metadata/lockupMetadataViewModel/metadata/contentMetadataViewModel/metadataRows/0/metadataParts/0/text")
        .map(text_of)
        .unwrap_or_default()
        .trim()
        .to_string();
    let duration_ms = lockup
        .pointer("/contentImage/thumbnailViewModel/overlays")
        .and_then(|v| v.as_array())
        .and_then(|overlays| {
            overlays.iter().find_map(|overlay| {
                overlay
                    .pointer("/thumbnailBottomOverlayViewModel/badges")
                    .and_then(|v| v.as_array())
                    .and_then(|badges| {
                        badges.iter().find_map(|badge| {
                            let text = badge
                                .pointer("/thumbnailBadgeViewModel/text")
                                .map(text_of)
                                .unwrap_or_default();
                            if is_duration_text(&text) {
                                Some(parse_duration_text(&text))
                            } else {
                                None
                            }
                        })
                    })
            })
        })
        .unwrap_or(0);
    let thumbnail = lockup
        .pointer("/contentImage/thumbnailViewModel/image/sources")
        .and_then(|v| largest_thumbnail(v));
    Some(Track {
        id: format!("youtube:{video_id}"),
        title,
        artist,
        album: String::new(),
        duration_ms,
        thumbnail,
        color: None,
        source: TrackSource::YouTube,
        stream_url: None,
    })
}

fn parse_youtube_lockup_tracks_in(roots: &[&Value]) -> Vec<Track> {
    let mut lockups = Vec::new();
    for root in roots {
        find_all(*root, "lockupViewModel", &mut lockups);
    }
    let mut tracks = Vec::new();
    let mut seen = HashSet::new();
    for lockup in lockups {
        if let Some(track) = parse_youtube_lockup(lockup) {
            if seen.insert(track.id.clone()) {
                tracks.push(track);
            }
        }
    }
    tracks
}

fn parse_youtube_lockup_tracks(resp: &Value) -> Vec<Track> {
    parse_youtube_lockup_tracks_in(&[resp])
}

fn token_from_continuation_item_node(node: &Value) -> Option<String> {
    node.pointer("/continuationCommand/innertubeCommand/continuationCommand/token")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

fn youtube_continuation_token_in(roots: &[&Value]) -> Option<String> {
    for root in roots {
        if let Some(token) = token_from_continuation_item_node(*root) {
            return Some(token);
        }
        let mut nodes = Vec::new();
        find_all(*root, "continuationItemViewModel", &mut nodes);
        if let Some(token) = nodes.into_iter().find_map(token_from_continuation_item_node) {
            return Some(token);
        }
    }
    None
}

fn youtube_continuation_token(resp: &Value) -> Option<String> {
    youtube_continuation_token_in(&[resp]).or_else(|| first_continuation_token(resp))
}

fn parse_video_count(text: &str) -> Option<u32> {
    if !text.to_ascii_lowercase().contains("video") {
        return None;
    }
    text.split_whitespace()
        .map(|token| token.trim_matches(|c: char| !c.is_ascii_digit() && c != ','))
        .find(|token| {
            !token.is_empty() && token.chars().all(|c| c.is_ascii_digit() || c == ',')
        })
        .and_then(|token| token.replace(',', "").parse::<u32>().ok())
}

fn youtube_header_video_count(resp: &Value) -> Option<u32> {
    let header = find_first(resp, "pageHeaderRenderer")?;
    let mut parts_arrays = Vec::new();
    find_all(header, "metadataParts", &mut parts_arrays);
    for parts in parts_arrays {
        let Some(part_items) = parts.as_array() else {
            continue;
        };
        for part in part_items {
            let text = part
                .get("text")
                .map(text_of)
                .unwrap_or_else(|| text_of(part));
            if let Some(count) = parse_video_count(&text) {
                return Some(count);
            }
        }
    }
    None
}

fn parse_youtube_playlist_page(
    raw_id: &str,
    resp: &Value,
) -> (Playlist, Vec<Track>, Option<String>) {
    let clean = raw_id.strip_prefix("youtube:").unwrap_or(raw_id).trim();
    let list_id = clean.strip_prefix("VL").unwrap_or(clean);
    let header = find_first(resp, "pageHeaderRenderer");
    let microformat = find_first(resp, "microformatDataRenderer");
    let title = header
        .and_then(|h| h.get("pageTitle"))
        .map(text_of)
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .or_else(|| {
            microformat
                .and_then(|m| m.get("title"))
                .map(text_of)
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
        })
        .unwrap_or_else(|| "YouTube Playlist".to_string());
    let owner = header
        .and_then(|h| {
            h.pointer(
                "/content/pageHeaderViewModel/metadata/contentMetadataViewModel/metadataRows/0/metadataParts/0/avatarStack/avatarStackViewModel/text",
            )
        })
        .map(text_of)
        .map(|s| {
            let trimmed = s.trim();
            trimmed
                .strip_prefix("by ")
                .unwrap_or(trimmed)
                .trim()
                .to_string()
        })
        .filter(|s| !s.is_empty() && !s.eq_ignore_ascii_case("by"))
        .unwrap_or_else(|| "YouTube".to_string());
    let description = microformat
        .and_then(|m| m.get("description"))
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let thumbnail = microformat
        .and_then(|m| m.pointer("/thumbnail/thumbnails"))
        .and_then(|v| largest_thumbnail(v));
    let tracks = parse_youtube_lockup_tracks(resp);
    let continuation = youtube_continuation_token(resp);
    let header_count = youtube_header_video_count(resp);
    let playlist = Playlist {
        id: format!("youtube:{list_id}"),
        name: title,
        description,
        thumbnail,
        track_count: header_count.unwrap_or(tracks.len() as u32),
        source: TrackSource::YouTube,
        owner,
    };
    (playlist, tracks, continuation)
}

fn youtube_continuation_items(resp: &Value) -> Vec<&Value> {
    let mut out = Vec::new();
    for key in ["onResponseReceivedActions", "onResponseReceivedEndpoints"] {
        let Some(actions) = resp.get(key).and_then(|v| v.as_array()) else {
            continue;
        };
        for action in actions {
            if let Some(items) = action
                .pointer("/appendContinuationItemsAction/continuationItems")
                .and_then(|v| v.as_array())
            {
                out.extend(items.iter());
            }
        }
    }
    out
}

fn parse_youtube_more_response(resp: &Value) -> (Vec<Track>, Option<String>) {
    let items = youtube_continuation_items(resp);
    let tracks = parse_youtube_lockup_tracks_in(&items);
    let continuation = youtube_continuation_token_in(&items);
    (tracks, continuation)
}

fn parse_youtube_video_rows(resp: &Value) -> Option<(String, String, u32, Option<String>)> {
    let details = resp.get("videoDetails")?;
    let title = details
        .get("title")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())?;
    let author = details
        .get("author")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .unwrap_or_default();
    let length_ms = {
        let raw = details.get("lengthSeconds");
        let seconds = raw
            .and_then(|v| v.as_str())
            .and_then(|s| s.trim().parse::<u64>().ok())
            .or_else(|| raw.and_then(|v| v.as_u64()))
            .unwrap_or(0);
        seconds.saturating_mul(1000).min(u32::MAX as u64) as u32
    };
    let thumbnail = resp
        .pointer("/thumbnail/thumbnails")
        .and_then(|v| largest_thumbnail(v))
        .or_else(|| {
            details
                .pointer("/thumbnail/thumbnails")
                .and_then(|v| largest_thumbnail(v))
        });
    Some((title, author, length_ms, thumbnail))
}

fn parse_youtube_oembed(resp: &Value) -> Option<(String, String, Option<String>)> {
    let title = resp
        .get("title")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())?;
    let author = resp
        .get("author_name")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .unwrap_or_default();
    let thumbnail = resp
        .get("thumbnail_url")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(normalize_thumb_url);
    Some((title, author, thumbnail))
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
        Self::new(Arc::new(AuthStore::memory()))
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
                    let auth_user = auth.auth_user.unwrap_or(0).to_string();
                    headers.insert("X-Goog-AuthUser", HeaderValue::from_str(&auth_user)?);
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

    pub fn youtube_playlist_first_page(
        &self,
        raw_id: &str,
    ) -> Result<(Playlist, Vec<Track>, Option<String>)> {
        let clean = raw_id.strip_prefix("youtube:").unwrap_or(raw_id).trim();
        let list_id = clean.strip_prefix("VL").unwrap_or(clean).trim();
        if list_id.is_empty() {
            bail!("missing YouTube playlist id");
        }
        let snapshot = self.auth.snapshot();
        let ctx = snapshot.youtube_auth_context();
        let login = ctx.has_login_cookie();
        let body = json!({
            "context": context_for_state(&WEB_SWITCHER, &ctx, login),
            "browseId": format!("VL{list_id}"),
        });
        let resp = self.post_inner(&WEB_SWITCHER, "browse", &body, &ctx, login)?;
        Ok(parse_youtube_playlist_page(list_id, &resp))
    }

    pub fn youtube_playlist_more(
        &self,
        continuation: &str,
    ) -> Result<(Vec<Track>, Option<String>)> {
        let token = continuation.trim();
        if token.is_empty() {
            return Ok((Vec::new(), None));
        }
        let snapshot = self.auth.snapshot();
        let ctx = snapshot.youtube_auth_context();
        let login = ctx.has_login_cookie();
        let body = json!({
            "context": context_for_state(&WEB_SWITCHER, &ctx, login),
            "continuation": token,
        });
        let resp = self.post_inner(&WEB_SWITCHER, "browse", &body, &ctx, login)?;
        Ok(parse_youtube_more_response(&resp))
    }

    pub fn youtube_playlist_bundle(&self, raw_id: &str) -> Result<(Playlist, Vec<Track>)> {
        let (mut playlist, mut tracks, continuation) = self.youtube_playlist_first_page(raw_id)?;
        let first_page_len = tracks.len() as u32;
        let mut seen: HashSet<String> = tracks.iter().map(|track| track.id.clone()).collect();
        let mut seen_continuations: HashSet<String> = HashSet::new();
        let mut pages = 1usize;
        let mut next = continuation;
        while let Some(token) = next.take() {
            let token = token.trim().to_string();
            if token.is_empty() {
                break;
            }
            if pages >= YOUTUBE_PLAYLIST_MAX_PAGES || tracks.len() >= YOUTUBE_PLAYLIST_MAX_TRACKS {
                break;
            }
            if !seen_continuations.insert(token.clone()) {
                break;
            }
            pages += 1;
            let (more, next_token) = self.youtube_playlist_more(&token)?;
            for track in more {
                if tracks.len() >= YOUTUBE_PLAYLIST_MAX_TRACKS {
                    break;
                }
                if seen.insert(track.id.clone()) {
                    tracks.push(track);
                }
            }
            next = next_token;
        }
        if playlist.track_count == first_page_len {
            playlist.track_count = tracks.len() as u32;
        }
        Ok((playlist, tracks))
    }

    fn fetch_youtube_oembed(&self, video_id: &str) -> Result<(String, String, Option<String>)> {
        let watch = format!("https://www.youtube.com/watch?v={video_id}");
        let watch_url = urlencoding::encode(&watch);
        let url = format!("https://www.youtube.com/oembed?url={watch_url}&format=json");
        let resp = self
            .http
            .get(&url)
            .timeout(CLIENT_TIMEOUT)
            .header(USER_AGENT, WEB_SWITCHER.user_agent)
            .send()?;
        let status = resp.status();
        let text = resp.text().unwrap_or_default();
        if !status.is_success() {
            bail!(
                "YouTube oEmbed request failed ({}): {}",
                status.as_u16(),
                text.chars().take(200).collect::<String>()
            );
        }
        let value: Value = serde_json::from_str(&text)
            .map_err(|e| anyhow!("YouTube oEmbed returned invalid JSON: {e}"))?;
        parse_youtube_oembed(&value).ok_or_else(|| anyhow!("YouTube oEmbed response missing title"))
    }

    pub fn youtube_video_playlist(&self, video_id: &str) -> Result<(Playlist, Vec<Track>)> {
        let clean = video_id.strip_prefix("youtube:").unwrap_or(video_id).trim();
        let clean = clean.strip_prefix("video:").unwrap_or(clean).trim();
        if clean.is_empty() {
            bail!("missing YouTube video id");
        }
        let mut details = None;
        for client in PLAYER_CLIENTS.iter() {
            if let Ok(resp) = self.player_request(clean, client) {
                if let Some(parsed) = parse_youtube_video_rows(&resp) {
                    details = Some(parsed);
                    break;
                }
            }
        }
        let (title, owner, duration_ms, thumbnail) = match details {
            Some(parsed) => parsed,
            None => {
                let (title, owner, thumbnail) = self.fetch_youtube_oembed(clean)?;
                (title, owner, 0, thumbnail)
            }
        };
        let track = Track {
            id: format!("youtube:{clean}"),
            title: title.clone(),
            artist: owner.clone(),
            album: String::new(),
            duration_ms,
            thumbnail: thumbnail.clone(),
            color: None,
            source: TrackSource::YouTube,
            stream_url: None,
        };
        let playlist = Playlist {
            id: format!("youtube:video:{clean}"),
            name: title,
            description: None,
            thumbnail,
            track_count: 1,
            source: TrackSource::YouTube,
            owner,
        };
        Ok((playlist, vec![track]))
    }

    /// Fetch the YouTube Music radio / watch-next queue seeded by a track.
    pub fn radio_tracks(
        &self,
        video_id: &str,
        limit: u32,
    ) -> Result<(Vec<Track>, Option<String>)> {
        let id = video_id.strip_prefix("ytmusic:").unwrap_or(video_id).trim();
        if id.is_empty() {
            bail!("missing YouTube Music video id");
        }
        let snapshot = self.auth.snapshot();
        let ctx = snapshot.youtube_auth_context();
        let login = ctx.has_login_cookie();
        let body_for = |authenticated: bool| {
            json!({
                "context": context_for_state(&WEB_REMIX, &ctx, authenticated),
                "videoId": id,
                "playlistId": format!("RDAMVM{id}"),
                "isAudioOnly": true,
                "tunerMode": "AUTOMATIC",
            })
        };
        let mut attempt = self.post_inner(&WEB_REMIX, "next", &body_for(login), &ctx, login);
        if attempt.is_err() && login {
            attempt = self.post_inner(&WEB_REMIX, "next", &body_for(false), &ctx, false);
        }
        let resp = attempt?;
        let tracks = playlist_panel_tracks(&resp, limit.max(1) as usize);
        Ok((tracks, radio_continuation_token(&resp)))
    }

    /// Fetch the next page of a YouTube Music radio / watch-next queue.
    pub fn radio_continuation(
        &self,
        continuation: &str,
        limit: u32,
    ) -> Result<(Vec<Track>, Option<String>)> {
        let token = continuation.trim();
        if token.is_empty() {
            bail!("missing YouTube Music radio continuation");
        }
        let snapshot = self.auth.snapshot();
        let ctx = snapshot.youtube_auth_context();
        let login = ctx.has_login_cookie();
        let body_for = |authenticated: bool| {
            json!({
                "context": context_for_state(&WEB_REMIX, &ctx, authenticated),
                "continuation": token,
                "enablePersistentPlaylistPanel": true,
                "isAudioOnly": true,
                "tunerMode": "AUTOMATIC",
            })
        };
        let mut attempt = self.post_inner(&WEB_REMIX, "next", &body_for(login), &ctx, login);
        if attempt.is_err() && login {
            attempt = self.post_inner(&WEB_REMIX, "next", &body_for(false), &ctx, false);
        }
        let resp = attempt?;
        let tracks = playlist_panel_tracks(&resp, limit.max(1) as usize);
        Ok((tracks, radio_continuation_token(&resp)))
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

        // Home carousels are playlists/albums. Resolve the first two side by
        // side so the home feed does not wait on them one after the other.
        if !playlist_ids.is_empty() && tracks.len() < 14 {
            let targets: Vec<String> = playlist_ids.into_iter().take(2).collect();
            let resolved = std::thread::scope(|scope| {
                let handles: Vec<_> = targets
                    .iter()
                    .map(|pid| scope.spawn(|| self.playlist_page(pid).map(|(_, rows)| rows)))
                    .collect();
                handles
                    .into_iter()
                    .map(|handle| handle.join().ok().and_then(|result| result.ok()))
                    .collect::<Vec<_>>()
            });
            for rows in resolved.into_iter().flatten() {
                for track in rows.into_iter().take(8) {
                    if seen_ids.insert(track.id.clone()) {
                        tracks.push(track);
                    }
                }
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

    /// Fetch a fresh anonymous visitor id. Used when the current visitor gets
    /// a range-capped stream URL from YouTube's player endpoint.
    fn refresh_visitor_data(&self) -> Option<String> {
        let snapshot = self.auth.snapshot();
        let mut ctx = snapshot.youtube_auth_context();
        ctx.visitor_data = None;
        let body = json!({
            "context": context_for_state(&WEB_REMIX, &ctx, false),
            "browseId": "FEmusic_home",
        });
        let visitor = self
            .post_inner(&WEB_REMIX, "browse", &body, &ctx, false)
            .ok()
            .and_then(|resp| {
                resp.pointer("/responseContext/visitorData")
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .filter(|v| !v.is_empty())
                    .map(str::to_string)
            })?;
        let stored = visitor.clone();
        self.auth.update(|s| {
            s.youtube_visitor_data = Some(stored);
        });
        Some(visitor)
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
                    let auth_user = ctx.auth_user.unwrap_or(0).to_string();
                    headers.insert("X-Goog-AuthUser", HeaderValue::from_str(&auth_user)?);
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

    fn probe_stream_url(
        &self,
        url: &str,
        client: &PlayerClient,
        content_length: Option<u64>,
    ) -> Result<()> {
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
        // Some player clients hand out URLs that only serve the first ~1 MiB
        // and return 403 for every later byte. Verify the tail of the stream so
        // a capped URL is rejected instead of stalling playback mid-track.
        let tail_check = match content_length {
            Some(total) if total > 0 => {
                let tail_start = total.saturating_sub(1);
                format!("bytes={tail_start}-{tail_start}")
            }
            _ => "bytes=1048576-1114111".to_string(),
        };
        let later = self
            .http
            .get(url)
            .timeout(PROBE_TIMEOUT)
            .header(USER_AGENT, client.user_agent)
            .header("Range", &tail_check)
            .send()?;
        let later_status = later.status();
        // 416 means the probe range starts past a short file; that is valid.
        if later_status.is_success() || later_status.as_u16() == 416 {
            Ok(())
        } else {
            bail!("stream end check returned HTTP {}", later_status.as_u16());
        }
    }

    fn probe_ytdlp_stream_url(&self, url: &str, user_agent: &str) -> Result<()> {
        let start = self
            .http
            .get(url)
            .timeout(PROBE_TIMEOUT)
            .header(USER_AGENT, user_agent)
            .header("Range", "bytes=0-1")
            .send()?;
        let start_status = start.status().as_u16();
        if start_status != 206 {
            bail!("yt-dlp stream start probe returned HTTP {start_status}");
        }
        let total = start
            .headers()
            .get(CONTENT_RANGE)
            .and_then(|value| value.to_str().ok())
            .and_then(parse_content_range_total)
            .ok_or_else(|| anyhow!("yt-dlp stream start probe missing content length"))?;
        if total == 0 {
            bail!("yt-dlp stream start probe reported empty stream");
        }
        let mid = total / 2;
        let tail = total.saturating_sub(1);
        for (label, position) in [("mid", mid), ("tail", tail)] {
            let range = format!("bytes={position}-{position}");
            let resp = self
                .http
                .get(url)
                .timeout(PROBE_TIMEOUT)
                .header(USER_AGENT, user_agent)
                .header("Range", range)
                .send()?;
            let status = resp.status().as_u16();
            if status != 206 {
                bail!("yt-dlp stream {label} probe returned HTTP {status}");
            }
        }
        Ok(())
    }

    fn resolve_track_stream(&self, id: &str) -> Result<crate::TrackStream> {
        self.resolve_track_stream_with_quality(id, None)
    }

    fn resolve_track_stream_with_quality(
        &self,
        id: &str,
        quality: Option<&str>,
    ) -> Result<crate::TrackStream> {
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
                for attempt in 0..2 {
                    let resp = self.player_request(id, client)?;
                    let Some((url, content_length)) = pick_audio_format_for_quality(&resp, quality) else {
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
                    match self.probe_stream_url(&url, client, content_length) {
                        Ok(()) => {
                            return Ok(crate::TrackStream {
                                url,
                                user_agent: Some(client.user_agent.to_string()),
                                referer: Some(client.referer.to_string()),
                            });
                        }
                        Err(err) if attempt == 0 => {
                            // A flagged visitor yields a range-capped URL. Get a
                            // fresh visitor id and retry once before moving on.
                            if self.refresh_visitor_data().is_none() {
                                return Err(err);
                            }
                        }
                        Err(err) => return Err(err),
                    }
                }
                unreachable!("player client attempt loop always returns")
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

    fn resolve_video_stream_via_ytdlp(&self, video_id: &str) -> Result<crate::TrackStream> {
        let binary = locate_ytdlp().ok_or_else(|| {
            anyhow!(
                "yt-dlp not found (install yt-dlp, set {YTDLP_ENV_VAR}, or place yt-dlp beside the executable)"
            )
        })?;
        let info = run_ytdlp_json(&binary, video_id)?;
        let current_unix = || {
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|d| d.as_secs())
                .unwrap_or(0)
        };
        wait_and_probe_ytdlp_stream(
            &info,
            current_unix,
            |duration| std::thread::sleep(duration),
            |url, user_agent| self.probe_ytdlp_stream_url(url, user_agent),
        )?;
        Ok(crate::TrackStream {
            url: info.url,
            user_agent: Some(info.user_agent),
            referer: Some(YOUTUBE_REFERER.to_string()),
        })
    }

    fn resolve_video_stream_via_innertube(&self, video_id: &str) -> Result<crate::TrackStream> {
        let snapshot = self.auth.snapshot();
        let preferred = snapshot.youtube_preferred_client.clone();
        let mut order: Vec<&'static str> = PLAYER_CLIENTS.iter().map(|c| c.key).collect();
        if let Some(pref) = preferred.as_deref() {
            if let Some(pos) = order.iter().position(|k| *k == pref) {
                let key = order.remove(pos);
                order.insert(0, key);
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
                for attempt in 0..2 {
                    let resp = self.player_request(video_id, client)?;
                    let Some((url, content_length)) = pick_video_format(&resp) else {
                        let status = resp
                            .pointer("/playabilityStatus/status")
                            .and_then(|v| v.as_str())
                            .unwrap_or("UNKNOWN");
                        let reason = resp
                            .pointer("/playabilityStatus/reason")
                            .and_then(|v| v.as_str())
                            .unwrap_or("no video stream returned");
                        bail!("{status}: {reason}");
                    };
                    match self.probe_stream_url(&url, client, content_length) {
                        Ok(()) => {
                            return Ok(crate::TrackStream {
                                url,
                                user_agent: Some(client.user_agent.to_string()),
                                referer: Some(client.referer.to_string()),
                            });
                        }
                        Err(err) if attempt == 0 => {
                            if self.refresh_visitor_data().is_none() {
                                return Err(err);
                            }
                        }
                        Err(err) => return Err(err),
                    }
                }
                unreachable!("video player client attempt loop always returns")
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
            "No YouTube playback client returned a playable video stream ({})",
            errors.join("; ")
        )
    }

    fn resolve_adaptive_video_stream(&self, video_id: &str) -> Result<crate::PairedTrackStream> {
        let mut order: Vec<&'static str> = vec!["IOS_PRODUCER", "VISIONOS"];
        for client in PLAYER_CLIENTS.iter() {
            if !order.contains(&client.key) {
                order.push(client.key);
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
            let result = (|| -> Result<crate::PairedTrackStream> {
                for attempt in 0..2 {
                    let resp = self.player_request(video_id, client)?;
                    let Some(pair) = pick_adaptive_media_pair(&resp) else {
                        let status = resp
                            .pointer("/playabilityStatus/status")
                            .and_then(|v| v.as_str())
                            .unwrap_or("UNKNOWN");
                        let reason = resp
                            .pointer("/playabilityStatus/reason")
                            .and_then(|v| v.as_str())
                            .unwrap_or("no adaptive video and audio streams returned");
                        bail!("{status}: {reason}");
                    };
                    let probe = self
                        .probe_stream_url(&pair.video_url, client, pair.video_content_length)
                        .and_then(|()| {
                            self.probe_stream_url(
                                &pair.audio_url,
                                client,
                                pair.audio_content_length,
                            )
                        });
                    match probe {
                        Ok(()) => {
                            let user_agent = Some(client.user_agent.to_string());
                            let referer = Some(client.referer.to_string());
                            return Ok(crate::PairedTrackStream {
                                video: crate::TrackStream {
                                    url: pair.video_url,
                                    user_agent: user_agent.clone(),
                                    referer: referer.clone(),
                                },
                                audio: crate::TrackStream {
                                    url: pair.audio_url,
                                    user_agent,
                                    referer,
                                },
                                quality: pair.quality,
                            });
                        }
                        Err(err) if attempt == 0 => {
                            if self.refresh_visitor_data().is_none() {
                                return Err(err);
                            }
                        }
                        Err(err) => return Err(err),
                    }
                }
                unreachable!("adaptive video player client attempt loop always returns")
            })();
            match result {
                Ok(stream) => return Ok(stream),
                Err(e) => errors.push(format!("{}: {}", client.key, e)),
            }
        }
        bail!(
            "No YouTube playback client returned playable adaptive video and audio streams ({})",
            errors.join("; ")
        )
    }

    pub fn get_adaptive_video_stream(
        &self,
        track_id: &str,
    ) -> Result<crate::PairedTrackStream> {
        let video_id = track_id
            .strip_prefix("youtube:")
            .unwrap_or(track_id)
            .trim();
        if video_id.is_empty() {
            bail!("missing YouTube video id");
        }
        self.resolve_adaptive_video_stream(video_id)
    }

    pub fn get_video_stream(&self, track_id: &str) -> Result<crate::TrackStream> {
        self.get_video_stream_with_resolvers(
            track_id,
            |id| self.resolve_video_stream_via_ytdlp(id),
            |id| self.resolve_video_stream_via_innertube(id),
        )
    }

    fn get_video_stream_with_resolvers<Ytdlp, InnerTube>(
        &self,
        track_id: &str,
        ytdlp_fn: Ytdlp,
        innertube_fn: InnerTube,
    ) -> Result<crate::TrackStream>
    where
        Ytdlp: FnOnce(&str) -> Result<crate::TrackStream>,
        InnerTube: FnOnce(&str) -> Result<crate::TrackStream>,
    {
        let video_id = track_id
            .strip_prefix("youtube:")
            .unwrap_or(track_id)
            .trim();
        if video_id.is_empty() {
            bail!("missing YouTube video id");
        }
        resolve_video_stream_with_fallback(video_id, ytdlp_fn, innertube_fn)
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct YtdlpStreamInfo {
    url: String,
    user_agent: String,
    available_at: u64,
}

fn parse_content_range_total(value: &str) -> Option<u64> {
    let trimmed = value.trim();
    let (range_part, total_part) = trimmed.rsplit_once('/')?;
    let mut parts = range_part.split_whitespace();
    let unit = parts.next()?;
    if !unit.eq_ignore_ascii_case("bytes") {
        return None;
    }
    let range = parts.next()?;
    if parts.next().is_some() {
        return None;
    }
    let (start, end) = range.split_once('-')?;
    start.parse::<u64>().ok()?;
    end.parse::<u64>().ok()?;
    total_part.trim().parse::<u64>().ok()
}

fn ytdlp_binary_name() -> &'static str {
    if cfg!(windows) {
        "yt-dlp.exe"
    } else {
        "yt-dlp"
    }
}

fn locate_ytdlp_in(
    env_override: Option<&Path>,
    exe_dir: Option<&Path>,
    path_var: Option<&OsStr>,
    binary_name: &str,
    is_file: impl Fn(&Path) -> bool,
) -> Option<PathBuf> {
    if let Some(path) = env_override {
        if !path.as_os_str().to_string_lossy().trim().is_empty() && is_file(path) {
            return Some(path.to_path_buf());
        }
    }
    if let Some(dir) = exe_dir {
        let candidate = dir.join(binary_name);
        if is_file(&candidate) {
            return Some(candidate);
        }
    }
    if let Some(path_var) = path_var {
        for dir in std::env::split_paths(path_var) {
            let candidate = dir.join(binary_name);
            if is_file(&candidate) {
                return Some(candidate);
            }
        }
    }
    None
}

fn locate_ytdlp() -> Option<PathBuf> {
    let env_override = std::env::var_os(YTDLP_ENV_VAR)
        .map(PathBuf::from)
        .filter(|path| !path.as_os_str().to_string_lossy().trim().is_empty());
    let exe_dir = std::env::current_exe()
        .ok()
        .and_then(|exe| exe.parent().map(Path::to_path_buf));
    let path_var = std::env::var_os("PATH");
    locate_ytdlp_in(
        env_override.as_deref(),
        exe_dir.as_deref(),
        path_var.as_deref(),
        ytdlp_binary_name(),
        |path| path.is_file(),
    )
}

fn ytdlp_command(binary: &Path, video_id: &str) -> Command {
    let mut command = Command::new(binary);
    command
        .env_remove("PYTHONHOME")
        .env_remove("PYTHONPATH")
        .env_remove("PYTHONSTARTUP")
        .env_remove("VIRTUAL_ENV")
        .arg("-J")
        .arg("--no-playlist")
        .arg("--no-warnings")
        .arg("-f")
        .arg(YTDLP_FORMAT_SELECTOR)
        .arg(format!("https://www.youtube.com/watch?v={video_id}"))
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    command
}

fn run_ytdlp_json(binary: &Path, video_id: &str) -> Result<YtdlpStreamInfo> {
    run_ytdlp_json_with_timeout(binary, video_id, YTDLP_TIMEOUT)
}

fn run_ytdlp_json_with_timeout(
    binary: &Path,
    video_id: &str,
    timeout: Duration,
) -> Result<YtdlpStreamInfo> {
    let mut child = ytdlp_command(binary, video_id)
        .spawn()
        .map_err(|err| anyhow!("failed to start yt-dlp ({}): {err}", binary.display()))?;
    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| anyhow!("failed to capture yt-dlp stdout"))?;
    let stderr = child
        .stderr
        .take()
        .ok_or_else(|| anyhow!("failed to capture yt-dlp stderr"))?;
    let stdout_reader = std::thread::spawn(move || {
        let mut buf = Vec::new();
        let mut reader = stdout;
        let _ = reader.read_to_end(&mut buf);
        buf
    });
    let stderr_reader = std::thread::spawn(move || {
        let mut buf = Vec::new();
        let mut reader = stderr;
        let _ = reader.read_to_end(&mut buf);
        buf
    });
    let deadline = Instant::now() + timeout;
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) => {
                if Instant::now() >= deadline {
                    let _ = child.kill();
                    let _ = child.wait();
                    bail!("yt-dlp timed out after {timeout:?}");
                }
                std::thread::sleep(Duration::from_millis(25));
            }
            Err(err) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(anyhow!("failed while waiting for yt-dlp: {err}"));
            }
        }
    };
    let stdout = stdout_reader.join().unwrap_or_default();
    let stderr = stderr_reader.join().unwrap_or_default();
    if !status.success() {
        let stderr_text = String::from_utf8_lossy(&stderr);
        let snippet: String = stderr_text.trim().chars().take(300).collect();
        if snippet.is_empty() {
            bail!("yt-dlp exited with status {status}");
        }
        bail!("yt-dlp exited with status {status}: {snippet}");
    }
    let stdout_text =
        String::from_utf8(stdout).map_err(|err| anyhow!("yt-dlp output was not valid UTF-8: {err}"))?;
    parse_ytdlp_json(&stdout_text)
}

fn validate_ytdlp_stream_url(raw: &str) -> Result<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        bail!("yt-dlp stream url is empty");
    }
    if trimmed.chars().any(|c| c.is_whitespace() || c.is_control() || c == '\\') {
        bail!("yt-dlp stream url contains invalid characters");
    }
    let Some(scheme_end) = trimmed.find("://") else {
        bail!("yt-dlp stream url is not https");
    };
    if !trimmed[..scheme_end].eq_ignore_ascii_case("https") {
        bail!("yt-dlp stream url is not https");
    }
    let rest = &trimmed[scheme_end + 3..];
    let authority_end = rest.find(['/', '?', '#']).unwrap_or(rest.len());
    let authority = &rest[..authority_end];
    if authority.is_empty() {
        bail!("yt-dlp stream url missing host");
    }
    if authority.contains('@') {
        bail!("yt-dlp stream url must not contain user info");
    }
    let host = if let Some((host, port)) = authority.rsplit_once(':') {
        if port.is_empty() || !port.chars().all(|c| c.is_ascii_digit()) {
            bail!("yt-dlp stream url has invalid port");
        }
        host
    } else {
        authority
    };
    if host.is_empty() || host.starts_with('[') || host.contains(':') {
        bail!("yt-dlp stream url has invalid host");
    }
    let host = host.to_ascii_lowercase();
    let allowed = host == "googlevideo.com"
        || (host.ends_with(".googlevideo.com")
            && !host.starts_with('.')
            && !host.contains(".."));
    if !allowed {
        bail!("yt-dlp stream url host is not googlevideo.com: {host}");
    }
    Ok(trimmed.to_string())
}

fn parse_ytdlp_json(stdout: &str) -> Result<YtdlpStreamInfo> {
    let value: Value = serde_json::from_str(stdout)
        .map_err(|err| anyhow!("yt-dlp output was not valid JSON: {err}"))?;
    let raw_url = value
        .get("url")
        .and_then(Value::as_str)
        .ok_or_else(|| anyhow!("yt-dlp output missing stream url"))?;
    let url = validate_ytdlp_stream_url(raw_url)?;
    let user_agent = value
        .pointer("/http_headers/User-Agent")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|ua| !ua.is_empty())
        .ok_or_else(|| anyhow!("yt-dlp output missing http_headers.User-Agent"))?;
    if user_agent.chars().any(char::is_control) {
        bail!("yt-dlp output http_headers.User-Agent contains control characters");
    }
    let available_at = match value.get("available_at") {
        None => 0,
        Some(Value::Number(number)) => {
            if let Some(n) = number.as_u64() {
                n
            } else if let Some(f) = number.as_f64() {
                if !f.is_finite() || f < 0.0 || f > u64::MAX as f64 {
                    bail!("yt-dlp output available_at is out of range");
                }
                f.floor() as u64
            } else {
                bail!("yt-dlp output available_at must be a non-negative number");
            }
        }
        Some(_) => bail!("yt-dlp output available_at must be a non-negative number"),
    };
    Ok(YtdlpStreamInfo {
        url,
        user_agent: user_agent.to_string(),
        available_at,
    })
}

fn wait_and_probe_ytdlp_stream<Now, Sleep, Probe>(
    info: &YtdlpStreamInfo,
    mut now_fn: Now,
    mut sleep_fn: Sleep,
    mut probe_fn: Probe,
) -> Result<()>
where
    Now: FnMut() -> u64,
    Sleep: FnMut(Duration),
    Probe: FnMut(&str, &str) -> Result<()>,
{
    let mut total_slept = Duration::ZERO;
    let now = now_fn();
    if info.available_at > now {
        let delay = Duration::from_secs(info.available_at - now);
        let sleep_for = delay.min(YTDLP_AVAILABLE_AT_MAX_SLEEP);
        if !sleep_for.is_zero() {
            sleep_fn(sleep_for);
            total_slept = total_slept.saturating_add(sleep_for);
        }
    }
    let first_error = match probe_fn(&info.url, &info.user_agent) {
        Ok(()) => return Ok(()),
        Err(err) => err,
    };
    let now = now_fn();
    if now >= info.available_at {
        return Err(first_error);
    }
    let remaining =
        Duration::from_secs(info.available_at - now).min(YTDLP_AVAILABLE_AT_MAX_SLEEP);
    let budget_left = YTDLP_AVAILABLE_AT_MAX_TOTAL_SLEEP.saturating_sub(total_slept);
    let second_sleep = remaining.min(budget_left);
    if second_sleep.is_zero() {
        return Err(first_error);
    }
    sleep_fn(second_sleep);
    probe_fn(&info.url, &info.user_agent)
}

fn resolve_video_stream_with_fallback<Ytdlp, InnerTube>(
    video_id: &str,
    ytdlp_fn: Ytdlp,
    innertube_fn: InnerTube,
) -> Result<crate::TrackStream>
where
    Ytdlp: FnOnce(&str) -> Result<crate::TrackStream>,
    InnerTube: FnOnce(&str) -> Result<crate::TrackStream>,
{
    let ytdlp_error = match ytdlp_fn(video_id) {
        Ok(stream) => return Ok(stream),
        Err(err) => err,
    };
    match innertube_fn(video_id) {
        Ok(stream) => Ok(stream),
        Err(innertube_error) => Err(anyhow!(
            "{innertube_error}; YouTube video playback requires yt-dlp (install yt-dlp, set {YTDLP_ENV_VAR}, or place yt-dlp beside the executable; yt-dlp: {ytdlp_error})"
        )),
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AdaptiveMediaPair {
    pub video_url: String,
    pub video_content_length: Option<u64>,
    pub audio_url: String,
    pub audio_content_length: Option<u64>,
    pub quality: String,
}

fn adaptive_format_str<'a>(fmt: &'a Value, key: &str) -> Option<&'a str> {
    fmt.get(key)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
}

fn adaptive_content_length(fmt: &Value) -> Option<u64> {
    fmt.get("contentLength")
        .and_then(Value::as_str)
        .and_then(|value| value.parse::<u64>().ok())
}

fn adaptive_video_rank(fmt: &Value) -> Option<(u8, u64, u64, String)> {
    let mime = adaptive_format_str(fmt, "mimeType")?;
    let base = mime.split(';').next()?.trim();
    if base != "video/mp4" || !mime.to_ascii_lowercase().contains("avc1") {
        return None;
    }
    let itag = fmt.get("itag").and_then(Value::as_u64);
    let height = fmt
        .get("height")
        .and_then(Value::as_u64)
        .filter(|height| *height > 0)
        .or_else(|| {
            let label = adaptive_format_str(fmt, "qualityLabel")?;
            label
                .strip_suffix('p')
                .or_else(|| label.strip_suffix('P'))
                .and_then(|value| value.parse::<u64>().ok())
                .filter(|height| *height > 0)
        });
    let quality = adaptive_format_str(fmt, "qualityLabel")
        .map(str::to_string)
        .or_else(|| height.map(|height| format!("{height}p")))
        .or_else(|| (itag == Some(136)).then(|| "720p".to_string()))
        .unwrap_or_else(|| "video".to_string());
    let bucket = if itag == Some(136) || height == Some(720) {
        0
    } else if height.is_some_and(|height| height < 720) {
        1
    } else if height.is_some_and(|height| height > 720) {
        2
    } else {
        3
    };
    let priority = 3u8.saturating_sub(bucket);
    let ranked_height = match bucket {
        2 => u64::MAX - height.unwrap_or(0),
        _ => height.unwrap_or(0),
    };
    let bitrate = fmt.get("bitrate").and_then(Value::as_u64).unwrap_or(0);
    Some((priority, ranked_height, bitrate, quality))
}

fn adaptive_audio_rank(fmt: &Value) -> Option<(u16, u64)> {
    let mime = adaptive_format_str(fmt, "mimeType")?;
    let base = mime.split(';').next()?.trim();
    if base != "audio/mp4" || !mime.to_ascii_lowercase().contains("mp4a") {
        return None;
    }
    let itag = fmt.get("itag").and_then(Value::as_u64).unwrap_or(0);
    let itag_score = match itag {
        140 => 100,
        139 => 90,
        _ => 10,
    };
    let bitrate = fmt.get("bitrate").and_then(Value::as_u64).unwrap_or(0);
    Some((itag_score, bitrate))
}

pub fn pick_adaptive_media_pair(player_response: &Value) -> Option<AdaptiveMediaPair> {
    let formats = player_response
        .pointer("/streamingData/adaptiveFormats")
        .and_then(Value::as_array)?;
    let mut best_video: Option<((u8, u64, u64), String, Option<u64>, String)> = None;
    let mut best_audio: Option<((u16, u64), String, Option<u64>)> = None;
    for fmt in formats {
        if let Some((bucket, height, bitrate, quality)) = adaptive_video_rank(fmt) {
            if let Some(url) = adaptive_format_str(fmt, "url") {
                let candidate = ((bucket, height, bitrate), url.to_string(), adaptive_content_length(fmt), quality);
                if best_video
                    .as_ref()
                    .map_or(true, |(best_rank, ..)| candidate.0 > *best_rank)
                {
                    best_video = Some(candidate);
                }
            }
        }
        if let Some(rank) = adaptive_audio_rank(fmt) {
            if let Some(url) = adaptive_format_str(fmt, "url") {
                let candidate = (rank, url.to_string(), adaptive_content_length(fmt));
                if best_audio
                    .as_ref()
                    .map_or(true, |(best_rank, ..)| candidate.0 > *best_rank)
                {
                    best_audio = Some(candidate);
                }
            }
        }
    }
    let (_, video_url, video_content_length, quality) = best_video?;
    let (_, audio_url, audio_content_length) = best_audio?;
    Some(AdaptiveMediaPair {
        video_url,
        video_content_length,
        audio_url,
        audio_content_length,
        quality,
    })
}

/// Pick the best direct audio stream URL and its declared length from an
/// InnerTube player response.
pub fn pick_audio_format(player_response: &Value) -> Option<(String, Option<u64>)> {
    pick_audio_format_for_quality(player_response, None)
}

/// Pick an audio stream constrained by an approximate quality ceiling
/// ("Low (96kbps)", "Medium (160kbps)", "High (320kbps)"). When no format
/// declares a bitrate within the ceiling, fall back to the best format.
pub fn pick_audio_format_for_quality(
    player_response: &Value,
    quality: Option<&str>,
) -> Option<(String, Option<u64>)> {
    let formats = player_response
        .pointer("/streamingData/adaptiveFormats")
        .and_then(|v| v.as_array())?;
    let max_bitrate = quality.and_then(|label| {
        let lower = label.to_ascii_lowercase();
        if lower.starts_with("low") {
            Some(96_000u64)
        } else if lower.starts_with("medium") {
            Some(160_000u64)
        } else {
            None
        }
    });
    let mut best: Option<(u8, String, Option<u64>)> = None;
    let mut best_capped: Option<(u8, String, Option<u64>)> = None;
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
        let content_length = fmt
            .get("contentLength")
            .and_then(|v| v.as_str())
            .and_then(|v| v.parse::<u64>().ok());
        let bitrate = fmt
            .get("bitrate")
            .or_else(|| fmt.get("averageBitrate"))
            .and_then(|v| v.as_u64());
        if best.as_ref().map(|(s, _, _)| score > *s).unwrap_or(true) {
            best = Some((score, url.to_string(), content_length));
        }
        if let (Some(cap), Some(bps)) = (max_bitrate, bitrate) {
            if bps <= cap
                && best_capped
                    .as_ref()
                    .map(|(s, _, _)| score > *s)
                    .unwrap_or(true)
            {
                best_capped = Some((score, url.to_string(), content_length));
            }
        }
    }
    best_capped.or(best).map(|(_, u, len)| (u, len))
}

pub fn pick_video_format(player_response: &Value) -> Option<(String, Option<u64>)> {
    let formats = player_response
        .pointer("/streamingData/formats")
        .and_then(|v| v.as_array())?;
    let mut best: Option<(bool, u64, String, Option<u64>)> = None;
    for fmt in formats {
        let mime = fmt.get("mimeType").and_then(|v| v.as_str()).unwrap_or("");
        if mime.split(';').next().unwrap_or("").trim() != "video/mp4" {
            continue;
        }
        let Some(url) = fmt.get("url").and_then(|v| v.as_str()) else {
            continue;
        };
        if url.is_empty() {
            continue;
        }
        let audio_quality: String = fmt
            .get("audioQuality")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .chars()
            .filter(|c| c.is_ascii_alphanumeric())
            .map(|c| c.to_ascii_uppercase())
            .collect();
        let has_audio_field = |key: &str| {
            fmt.get(key).is_some_and(|v| {
                v.as_u64().is_some_and(|n| n > 0)
                    || v.as_str()
                        .is_some_and(|s| !s.trim().is_empty())
            })
        };
        let has_audio = matches!(
            audio_quality.as_str(),
            "AUDIOQUALITYULTRALOW"
                | "AUDIOQUALITYLOW"
                | "AUDIOQUALITYMEDIUM"
                | "AUDIOQUALITYHIGH"
        ) || has_audio_field("audioChannels")
            || has_audio_field("audioSampleRate")
            || mime.contains("mp4a");
        if !has_audio {
            continue;
        }
        let is_18 = fmt.get("itag").and_then(|v| v.as_u64()) == Some(18);
        let bitrate = fmt.get("bitrate").and_then(|v| v.as_u64()).unwrap_or(0);
        let content_length = fmt
            .get("contentLength")
            .and_then(|v| v.as_str())
            .and_then(|v| v.parse::<u64>().ok());
        let better = match &best {
            None => true,
            Some((best_18, best_bitrate, _, _)) => {
                (is_18 && !*best_18) || (is_18 == *best_18 && bitrate > *best_bitrate)
            }
        };
        if better {
            best = Some((is_18, bitrate, url.to_string(), content_length));
        }
    }
    best.map(|(_, _, url, len)| (url, len))
}

/// Pick the best direct audio stream URL from an InnerTube player response.
pub fn pick_audio_url(player_response: &Value) -> Option<String> {
    pick_audio_format(player_response).map(|(u, _)| u)
}

const MATCH_NOISE_TOKENS: &[&str] = &[
    "official", "audio", "video", "lyrics", "lyric", "visualizer", "visualiser",
    "hd", "4k", "explicit", "clean", "mv", "topic", "full", "song", "music",
    "remaster", "remastered", "mono", "stereo", "the", "and", "a", "an",
];

const MATCH_TAG_KEYWORDS: &[&str] = &[
    "feat", "ft", "featuring", "with", "prod", "official", "audio", "video",
    "lyrics", "lyric", "visualizer", "visualiser", "remaster", "remastered",
    "explicit", "clean", "hd", "4k", "mv", "m/v", "version", "album", "single",
    "radio", "edit", "bonus", "deluxe", "sped", "slowed", "nightcore", "reverb",
    "8d", "live", "remix", "cover", "instrumental", "karaoke", "demo", "acoustic",
    "extended", "mashup", "reaction", "tutorial", "piano", "orchestral", "lofi",
    "lo-fi", "bootleg", "flip", "remake", "parody", "mono", "stereo", "tribute",
];

const MATCH_VARIANTS: &[(&str, &[&str])] = &[
    ("remix", &["remix", "rmx"]),
    ("live", &["live"]),
    ("cover", &["cover"]),
    ("instrumental", &["instrumental"]),
    ("karaoke", &["karaoke"]),
    ("sped", &["sped up", "spedup"]),
    ("slowed", &["slowed", "reverb"]),
    ("nightcore", &["nightcore"]),
    ("8d", &["8d"]),
    ("acoustic", &["acoustic"]),
    ("demo", &["demo"]),
    ("extended", &["extended"]),
    ("mashup", &["mashup"]),
    ("reaction", &["reaction"]),
    ("tutorial", &["tutorial"]),
    ("piano", &["piano"]),
    ("orchestral", &["orchestral"]),
    ("lofi", &["lofi", "lo-fi"]),
    ("bootleg", &["bootleg"]),
    ("parody", &["parody"]),
];

const MIN_MATCH_SCORE: i32 = 135;

fn fold_latin_char(ch: char) -> Option<char> {
    match ch {
        'À' | 'Á' | 'Â' | 'Ã' | 'Ä' | 'Å' | 'Ā' | 'Ă' | 'Ą' => Some('A'),
        'à' | 'á' | 'â' | 'ã' | 'ä' | 'å' | 'ā' | 'ă' | 'ą' => Some('a'),
        'Ç' | 'Ć' | 'Ĉ' | 'Ċ' | 'Č' => Some('C'),
        'ç' | 'ć' | 'ĉ' | 'ċ' | 'č' => Some('c'),
        'Ď' | 'Đ' => Some('D'),
        'ď' | 'đ' => Some('d'),
        'È' | 'É' | 'Ê' | 'Ë' | 'Ē' | 'Ĕ' | 'Ė' | 'Ę' | 'Ě' => Some('E'),
        'è' | 'é' | 'ê' | 'ë' | 'ē' | 'ĕ' | 'ė' | 'ę' | 'ě' => Some('e'),
        'Ĝ' | 'Ğ' | 'Ġ' | 'Ģ' => Some('G'),
        'ĝ' | 'ğ' | 'ġ' | 'ģ' => Some('g'),
        'Ĥ' | 'Ħ' => Some('H'),
        'ĥ' | 'ħ' => Some('h'),
        'Ì' | 'Í' | 'Î' | 'Ï' | 'Ĩ' | 'Ī' | 'Ĭ' | 'Į' | 'İ' => Some('I'),
        'ì' | 'í' | 'î' | 'ï' | 'ĩ' | 'ī' | 'ĭ' | 'į' | 'ı' => Some('i'),
        'Ĵ' => Some('J'),
        'ĵ' => Some('j'),
        'Ķ' => Some('K'),
        'ķ' => Some('k'),
        'Ĺ' | 'Ļ' | 'Ľ' | 'Ŀ' => Some('L'),
        'ĺ' | 'ļ' | 'ľ' | 'ŀ' => Some('l'),
        'Ñ' | 'Ń' | 'Ņ' | 'Ň' => Some('N'),
        'ñ' | 'ń' | 'ņ' | 'ň' => Some('n'),
        'Ò' | 'Ó' | 'Ô' | 'Õ' | 'Ö' | 'Ō' | 'Ŏ' | 'Ő' => Some('O'),
        'ò' | 'ó' | 'ô' | 'õ' | 'ö' | 'ō' | 'ŏ' | 'ő' => Some('o'),
        'Ŕ' | 'Ŗ' | 'Ř' => Some('R'),
        'ŕ' | 'ŗ' | 'ř' => Some('r'),
        'Ś' | 'Ŝ' | 'Ş' | 'Š' => Some('S'),
        'ś' | 'ŝ' | 'ş' | 'š' => Some('s'),
        'Ţ' | 'Ť' | 'Ŧ' => Some('T'),
        'ţ' | 'ť' | 'ŧ' => Some('t'),
        'Ù' | 'Ú' | 'Û' | 'Ü' | 'Ũ' | 'Ū' | 'Ŭ' | 'Ů' | 'Ű' | 'Ų' => Some('U'),
        'ù' | 'ú' | 'û' | 'ü' | 'ũ' | 'ū' | 'ŭ' | 'ů' | 'ű' | 'ų' => Some('u'),
        'Ŵ' => Some('W'),
        'ŵ' => Some('w'),
        'Ý' | 'Ÿ' | 'Ŷ' => Some('Y'),
        'ý' | 'ÿ' | 'ŷ' => Some('y'),
        'Ź' | 'Ż' | 'Ž' => Some('Z'),
        'ź' | 'ż' | 'ž' => Some('z'),
        _ => None,
    }
}

fn fold_latin(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for ch in value.chars() {
        match ch {
            '&' => out.push_str(" and "),
            '\'' | '\u{2018}' | '\u{2019}' | '`' => {}
            'ß' => out.push_str("ss"),
            'ẞ' => out.push_str("SS"),
            'æ' | 'Æ' => out.push_str("ae"),
            'œ' | 'Œ' => out.push_str("oe"),
            'ø' | 'Ø' => out.push('o'),
            'ð' | 'Ð' => out.push('d'),
            'ł' | 'Ł' => out.push('l'),
            'þ' | 'Þ' => out.push_str("th"),
            'ĳ' | 'Ĳ' => out.push_str("ij"),
            _ => {
                if let Some(ascii) = fold_latin_char(ch) {
                    out.push(ascii);
                } else if !(0x0300..=0x036F).contains(&(ch as u32)) {
                    out.push(ch);
                }
            }
        }
    }
    out.to_lowercase()
}

fn folded_tokens(value: &str) -> Vec<String> {
    let folded = fold_latin(value);
    let mut tokens = Vec::new();
    let mut current = String::new();
    for ch in folded.chars() {
        if ch.is_alphanumeric() {
            current.push(ch);
        } else if !current.is_empty() {
            tokens.push(std::mem::take(&mut current));
        }
    }
    if !current.is_empty() {
        tokens.push(current);
    }
    tokens
}

fn contains_keyword_phrase(tokens: &[String], phrase: &str) -> bool {
    let needle = folded_tokens(phrase);
    if needle.is_empty() || needle.len() > tokens.len() {
        return false;
    }
    tokens.windows(needle.len()).any(|window| window == needle.as_slice())
}

fn has_match_tag(value: &str) -> bool {
    let tokens = folded_tokens(value);
    MATCH_TAG_KEYWORDS
        .iter()
        .any(|keyword| contains_keyword_phrase(&tokens, keyword))
}

fn strip_title_noise_groups(value: &str) -> String {
    let chars: Vec<char> = value.chars().collect();
    let mut out = String::with_capacity(value.len());
    let mut i = 0usize;
    while i < chars.len() {
        let c = chars[i];
        let close = match c {
            '(' => Some(')'),
            '[' => Some(']'),
            '（' => Some('）'),
            '【' => Some('】'),
            _ => None,
        };
        if let Some(close) = close {
            if let Some(rel) = chars[i + 1..].iter().position(|x| *x == close) {
                let end = i + 1 + rel;
                let inner: String = chars[i + 1..end].iter().collect();
                if has_match_tag(&inner) {
                    out.push(' ');
                    i = end + 1;
                    continue;
                }
            }
        }
        out.push(c);
        i += 1;
    }
    // Drop a trailing edition/version descriptor after a spaced hyphen
    // ("Today - 2011 Remaster", "Song - Radio Edit") without truncating real
    // hyphenated title subtitles such as "Song - Part 1".
    let mut earliest: Option<(usize, usize)> = None;
    for sep in [" - ", " – ", " — ", " -", "- "] {
        if let Some(pos) = out.find(sep) {
            if pos > 0 && earliest.map(|(p, _)| pos < p).unwrap_or(true) {
                earliest = Some((pos, sep.len()));
            }
        }
    }
    if let Some((pos, sep_len)) = earliest {
        let after = &out[pos + sep_len..];
        if has_match_tag(after) {
            out.truncate(pos);
        }
    }
    out
}

fn is_distinguishing_group(inner: &str) -> bool {
    if inner.chars().any(|ch| ch.is_numeric()) {
        return true;
    }
    let tokens = folded_tokens(inner);
    ["part", "pt", "vol", "volume", "chapter", "act", "movement", "book", "scene", "opus"]
        .iter()
        .any(|keyword| contains_keyword_phrase(&tokens, keyword))
}

fn strip_bracket_groups(value: &str) -> String {
    let chars: Vec<char> = value.chars().collect();
    let mut out = String::with_capacity(value.len());
    let mut i = 0usize;
    while i < chars.len() {
        let close = match chars[i] {
            '(' => Some(')'),
            '[' => Some(']'),
            '（' => Some('）'),
            '【' => Some('】'),
            _ => None,
        };
        if let Some(close) = close {
            if let Some(rel) = chars[i + 1..].iter().position(|x| *x == close) {
                let end = i + 1 + rel;
                let inner: String = chars[i + 1..end].iter().collect();
                // Keep numeric or part/volume suffixes ("(Part 2)", "(Vol. 1)")
                // so sequels still compare as different titles; drop descriptive
                // brackets in any language so translated performance notes do
                // not block an otherwise exact title match.
                if !is_distinguishing_group(&inner) {
                    out.push(' ');
                    i = end + 1;
                    continue;
                }
            }
        }
        out.push(chars[i]);
        i += 1;
    }
    // Titles that are entirely a bracketed word ("(sic)", "(Intro)") must
    // keep their text instead of collapsing to an empty match token list.
    if !out.chars().any(|ch| ch.is_alphanumeric()) {
        return value.to_string();
    }
    out
}

fn distinguishing_groups(value: &str) -> Vec<Vec<String>> {
    let chars: Vec<char> = value.chars().collect();
    let mut groups = Vec::new();
    let mut i = 0usize;
    while i < chars.len() {
        let close = match chars[i] {
            '(' => Some(')'),
            '[' => Some(']'),
            '（' => Some('）'),
            '【' => Some('】'),
            _ => None,
        };
        if let Some(close) = close {
            if let Some(rel) = chars[i + 1..].iter().position(|x| *x == close) {
                let end = i + 1 + rel;
                let inner: String = chars[i + 1..end].iter().collect();
                if is_distinguishing_group(&inner) {
                    groups.push(folded_tokens(&inner));
                }
                i = end + 1;
                continue;
            }
        }
        i += 1;
    }
    groups.sort();
    groups
}

fn match_tokens(value: &str) -> Vec<String> {
    // Bracketed descriptors ("Official Audio", Hebrew performance notes) are
    // stripped for the base title comparison; variant words are scored
    // separately from the full title so live/remix/cover rows stay penalised.
    let cleaned = strip_bracket_groups(value);
    let tokens = folded_tokens(&cleaned);
    let mut out = Vec::new();
    let mut seen = HashSet::new();
    for token in tokens {
        if matches!(token.as_str(), "feat" | "ft" | "featuring") {
            break;
        }
        if MATCH_NOISE_TOKENS.contains(&token.as_str()) {
            continue;
        }
        if seen.insert(token.clone()) {
            out.push(token);
        }
    }
    out
}

fn artist_tokens(value: &str) -> Vec<String> {
    let tokens = folded_tokens(value);
    let mut out = Vec::new();
    let mut seen = HashSet::new();
    for token in tokens {
        if matches!(token.as_str(), "feat" | "ft" | "featuring") {
            break;
        }
        if matches!(token.as_str(), "the" | "and" | "a" | "an" | "with" | "vs") {
            continue;
        }
        if seen.insert(token.clone()) {
            out.push(token);
        }
    }
    out
}

fn title_variants(value: &str) -> HashSet<&'static str> {
    let tokens = folded_tokens(value);
    let mut out = HashSet::new();
    for (name, needles) in MATCH_VARIANTS {
        if needles
            .iter()
            .any(|needle| contains_keyword_phrase(&tokens, needle))
        {
            out.insert(*name);
        }
    }
    out
}

fn contains_token_sequence(haystack: &[String], needle: &[String]) -> bool {
    !needle.is_empty()
        && needle.len() <= haystack.len()
        && haystack
            .windows(needle.len())
            .any(|window| window == needle)
}

fn title_match_score(target_title: &str, candidate_title: &str) -> i32 {
    // "(Part 2)" vs "(Part 1)" or a missing "(Vol. 2)" is a different track,
    // even when the remaining title tokens overlap.
    if distinguishing_groups(target_title) != distinguishing_groups(candidate_title) {
        return 0;
    }
    let target = match_tokens(target_title);
    let candidate = match_tokens(candidate_title);
    if target.is_empty() || candidate.is_empty() {
        return 0;
    }
    if target == candidate {
        return 120;
    }
    if contains_token_sequence(&candidate, &target)
        || contains_token_sequence(&target, &candidate)
    {
        let target_joined = target.join("");
        let candidate_joined = candidate.join("");
        let shortest = target_joined.chars().count().min(candidate_joined.chars().count()) as f64;
        let longest = target_joined.chars().count().max(candidate_joined.chars().count()).max(1) as f64;
        let ratio = shortest / longest;
        return (72.0 + 48.0 * ratio).round() as i32;
    }
    let overlap = target
        .iter()
        .filter(|token| candidate.contains(token))
        .count();
    if overlap == 0 {
        return 0;
    }
    let recall = overlap as f64 / target.len() as f64;
    if recall < 0.6 {
        return 15;
    }
    let precision = overlap as f64 / candidate.len() as f64;
    (45.0 + 35.0 * recall + 25.0 * precision).round() as i32
}

fn artist_has_collab_separator(value: &str) -> bool {
    let lower = value.to_lowercase();
    lower.contains(',')
        || lower.contains('&')
        || lower.contains('/')
        || lower.contains(" feat")
        || lower.contains(" ft")
        || lower.contains(" featuring")
        || lower.contains(" with ")
        || lower.contains(" and ")
        || lower.contains(" vs ")
        || lower.contains(" x ")
}

fn artist_scripts_disjoint(target_artist: &str, candidate_artist: &str) -> bool {
    // YouTube Music credits a track in whichever script the catalogue entry
    // uses (Latin metadata vs Hebrew/Cyrillic/etc. artist display names).
    // Comparing tokens across scripts can never succeed, so treat the artist
    // as unverified instead of rejecting an otherwise exact title/duration.
    let has_latin = |value: &str| {
        value.chars().any(|ch| {
            ch.is_ascii_alphabetic() || (ch.is_alphabetic() && fold_latin_char(ch).is_some())
        })
    };
    let target_latin = has_latin(target_artist);
    let candidate_latin = has_latin(candidate_artist);
    target_latin != candidate_latin
}

fn artist_credit_keys(value: &str) -> Vec<String> {
    fn push_key(keys: &mut Vec<String>, chunk: &str) {
        let key = artist_tokens(chunk).concat();
        if !key.is_empty() && !keys.contains(&key) {
            keys.push(key);
        }
    }
    let mut keys = Vec::new();
    push_key(&mut keys, value);
    let mut chunk = String::new();
    let mut word = String::new();
    let finish_word = |word: &mut String, chunk: &mut String, keys: &mut Vec<String>| {
        if word.is_empty() {
            return;
        }
        let clean = word.trim_matches(|c: char| !c.is_alphanumeric()).to_string();
        word.clear();
        let connector = folded_tokens(&clean).join("");
        if matches!(
            connector.as_str(),
            "feat" | "ft" | "featuring" | "with" | "and" | "vs" | "x"
        ) {
            if !chunk.is_empty() {
                push_key(keys, chunk);
                chunk.clear();
            }
        } else if !clean.is_empty() {
            if !chunk.is_empty() {
                chunk.push(' ');
            }
            chunk.push_str(&clean);
        }
    };
    for ch in value.chars().chain(std::iter::once(' ')) {
        if ch.is_whitespace() {
            finish_word(&mut word, &mut chunk, &mut keys);
        } else if matches!(ch, ',' | '&' | '/' | ';' | '+') {
            finish_word(&mut word, &mut chunk, &mut keys);
            if !chunk.is_empty() {
                push_key(&mut keys, &chunk);
                chunk.clear();
            }
        } else {
            word.push(ch);
        }
    }
    if !chunk.is_empty() {
        push_key(&mut keys, &chunk);
    }
    keys
}

fn artist_match_score(target_artist: &str, candidate_artist: &str) -> i32 {
    let target = artist_tokens(target_artist);
    let candidate = artist_tokens(candidate_artist);
    if target.is_empty() || candidate.is_empty() {
        return 0;
    }
    if target == candidate || target.concat() == candidate.concat() {
        return 65;
    }
    let target_keys = artist_credit_keys(target_artist);
    let candidate_keys = artist_credit_keys(candidate_artist);
    if target_keys
        .iter()
        .any(|key| candidate_keys.iter().any(|other| other == key))
    {
        let target_multi = artist_has_collab_separator(target_artist) || target_keys.len() > 1;
        let candidate_multi =
            artist_has_collab_separator(candidate_artist) || candidate_keys.len() > 1;
        return if target_multi || candidate_multi { 40 } else { 65 };
    }
    let target_in_candidate = target.iter().all(|token| candidate.contains(token));
    let candidate_in_target = candidate.iter().all(|token| target.contains(token));
    if target_in_candidate {
        return if artist_has_collab_separator(candidate_artist) {
            40
        } else {
            -30
        };
    }
    if candidate_in_target {
        return if artist_has_collab_separator(target_artist) {
            25
        } else {
            -30
        };
    }
    if artist_scripts_disjoint(target_artist, candidate_artist) {
        return 0;
    }
    let shares_token = target.iter().any(|token| candidate.contains(token));
    let has_non_latin = |value: &str| {
        value.chars().any(|ch| {
            ch.is_alphabetic() && !ch.is_ascii() && fold_latin_char(ch).is_none()
        })
    };
    if shares_token && (has_non_latin(target_artist) || has_non_latin(candidate_artist)) {
        return 25;
    }
    -35
}

fn split_artist_title_prefix<'a>(title: &'a str, target_artist: &str) -> Option<(&'a str, &'a str)> {
    for (idx, ch) in title.char_indices() {
        if !matches!(ch, '-' | '–' | '—') {
            continue;
        }
        let before_space = title[..idx]
            .chars()
            .last()
            .map(char::is_whitespace)
            .unwrap_or(false);
        let after_idx = idx + ch.len_utf8();
        let after_space = title[after_idx..]
            .chars()
            .next()
            .map(char::is_whitespace)
            .unwrap_or(false);
        if !before_space && !after_space {
            continue;
        }
        let prefix = title[..idx].trim();
        let rest = title[after_idx..].trim();
        if prefix.is_empty() || rest.is_empty() {
            continue;
        }
        if artist_match_score(target_artist, prefix) >= 40 {
            return Some((prefix, rest));
        }
    }
    None
}

fn duration_match_score(target_duration_ms: u32, candidate_duration_ms: u32) -> i32 {
    if target_duration_ms == 0 || candidate_duration_ms == 0 {
        return 0;
    }
    let diff = (target_duration_ms as f64 - candidate_duration_ms as f64).abs() / 1000.0;
    if diff <= 1.5 {
        35
    } else if diff <= 3.0 {
        30
    } else if diff <= 5.0 {
        22
    } else if diff <= 10.0 {
        10
    } else if diff <= 20.0 {
        0
    } else {
        -(((diff - 20.0) * 1.5).min(40.0).round() as i32)
    }
}

fn album_match_score(target_album: &str, candidate_album: &str) -> i32 {
    let target = match_tokens(target_album);
    let candidate = match_tokens(candidate_album);
    if target.is_empty() || candidate.is_empty() {
        return 0;
    }
    let overlap = target
        .iter()
        .filter(|token| candidate.contains(token))
        .count();
    if overlap == 0 {
        0
    } else if target == candidate || overlap * 2 >= target.len().max(candidate.len()) {
        10
    } else {
        4
    }
}

fn variant_match_score(target_title: &str, candidate_title: &str) -> i32 {
    let target = title_variants(target_title);
    let candidate = title_variants(candidate_title);
    let mut score = 0;
    for variant in &candidate {
        if !target.contains(variant) {
            score -= 42;
        }
    }
    for variant in &target {
        if !candidate.contains(variant) {
            score -= 18;
        }
    }
    score
}

fn score_candidate(
    target_title: &str,
    target_artist: &str,
    target_album: &str,
    target_duration_ms: u32,
    candidate: &Track,
) -> Option<i32> {
    // Video search rows often title the upload "Artist - Track" while the
    // channel is the label ("SharpTone Records"). Recover the credit and the
    // actual title when the prefix matches the requested artist.
    let (title, artist) = match split_artist_title_prefix(&candidate.title, target_artist) {
        Some((prefix, rest)) => (rest, prefix),
        None => (candidate.title.as_str(), candidate.artist.as_str()),
    };
    let title_score = title_match_score(target_title, title);
    if title_score < 70 {
        return None;
    }
    let artist_score = artist_match_score(target_artist, artist);
    if artist_score < 0 && !artist.trim().is_empty() {
        return None;
    }
    let score = title_score
        + artist_score
        + duration_match_score(target_duration_ms, candidate.duration_ms)
        + album_match_score(target_album, &candidate.album)
        + variant_match_score(target_title, &candidate.title);
    Some(score)
}

pub(crate) fn rank_match_candidates(
    target_title: &str,
    target_artist: &str,
    target_album: &str,
    target_duration_ms: u32,
    candidates: Vec<Track>,
) -> Vec<(i32, Track)> {
    let mut ranked: Vec<(i32, Track)> = candidates
        .into_iter()
        .filter_map(|mut candidate| {
            if let Some((prefix, rest)) = split_artist_title_prefix(&candidate.title, target_artist) {
                let artist = prefix.to_string();
                let title = rest.to_string();
                candidate.artist = artist;
                candidate.title = title;
            }
            score_candidate(
                target_title,
                target_artist,
                target_album,
                target_duration_ms,
                &candidate,
            )
            .map(|score| (score, candidate))
        })
        .collect();
    ranked.sort_by(|a, b| {
        b.0.cmp(&a.0).then_with(|| {
            let da = if target_duration_ms > 0 && a.1.duration_ms > 0 {
                (target_duration_ms as i64 - a.1.duration_ms as i64).abs()
            } else {
                i64::MAX
            };
            let db = if target_duration_ms > 0 && b.1.duration_ms > 0 {
                (target_duration_ms as i64 - b.1.duration_ms as i64).abs()
            } else {
                i64::MAX
            };
            da.cmp(&db)
        })
    });
    let mut seen = HashSet::new();
    ranked.retain(|(_, track)| seen.insert(track.id.clone()));
    ranked
}

pub(crate) fn build_match_queries(title: &str, artist: &str) -> Vec<String> {
    let core_title = strip_title_noise_groups(title.trim())
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    let query_title = if core_title.is_empty() {
        title.trim().to_string()
    } else {
        core_title
    };
    let raw_artist = artist.trim();
    let performer = strip_featured_credit(raw_artist);
    let performer = if performer.is_empty() {
        raw_artist.to_string()
    } else {
        performer
    };
    let first_artist = performer
        .split([',', '&', '/', ';'])
        .next()
        .unwrap_or(&performer)
        .trim()
        .to_string();
    let collapse = |value: String| {
        value
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ")
    };
    let mut queries: Vec<String> = Vec::new();
    let mut push_query = |value: String| {
        let q = collapse(value);
        if !q.is_empty() && !queries.iter().any(|existing| existing == &q) {
            queries.push(q);
        }
    };
    if !performer.is_empty() {
        push_query(format!("{} {}", query_title, performer));
    } else {
        push_query(query_title.clone());
    }
    if !first_artist.is_empty() && first_artist != performer {
        push_query(format!("{} {}", query_title, first_artist));
    }
    if raw_artist != performer && !raw_artist.is_empty() {
        push_query(format!("{} {}", query_title, raw_artist));
    }
    push_query(query_title.clone());
    if !performer.is_empty() {
        push_query(format!("{} {} audio", query_title, performer));
    }
    // A title-only query catches catalogue rows whose artist is credited in a
    // script or alias that the normalized credit search cannot surface.
    queries
}

fn strip_featured_credit(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for word in value.split_whitespace() {
        let key = folded_tokens(word).join("");
        if matches!(key.as_str(), "feat" | "ft" | "featuring") {
            break;
        }
        if !out.is_empty() {
            out.push(' ');
        }
        out.push_str(word);
    }
    out
}


impl YouTubeMusic {
    /// Song-filtered YouTube Music search. Matching runs anonymously so the
    /// ranking matches the catalogue lookup rather than an account-personalised
    /// video feed; user-facing search keeps the signed-in context.
    fn search_request(&self, query: &str, limit: u32, authenticated: bool) -> Result<Vec<Track>> {
        self.search_request_with_params(query, limit, authenticated, SEARCH_PARAMS)
    }

    fn search_request_with_params(
        &self,
        query: &str,
        limit: u32,
        authenticated: bool,
        params: &str,
    ) -> Result<Vec<Track>> {
        let q = query.trim();
        if q.is_empty() {
            return Ok(Vec::new());
        }
        let snapshot = self.auth.snapshot();
        let ctx = snapshot.youtube_auth_context();
        let login = authenticated && ctx.has_login_cookie();
        let body = json!({
            "context": context_for_state(&WEB_REMIX, &ctx, login),
            "query": q,
            "params": params,
            // WEB_REMIX needs the audio-only marker to return song results in
            // the same order as the YouTube Music client.
            "isAudioOnly": true,
        });
        let resp = self.post_inner(&WEB_REMIX, "search", &body, &ctx, login)?;
        let mut rows = Vec::new();
        find_all(&resp, "musicResponsiveListItemRenderer", &mut rows);
        let max = limit.max(1) as usize;
        let mut tracks = Vec::new();
        let mut seen = HashSet::new();
        for row in rows {
            if let Some(track) = parse_responsive_item(row) {
                if seen.insert(track.id.clone()) {
                    tracks.push(track);
                    if tracks.len() >= max {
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
                            if tracks.len() >= max {
                                break;
                            }
                        }
                    }
                }
            }
        }
        Ok(tracks)
    }

    fn search_matching(&self, query: &str, limit: u32) -> Result<Vec<Track>> {
        match self.search_request(query, limit, false) {
            Ok(rows) => Ok(rows),
            // First catalogue search after a while can time out; one retry.
            Err(_) => self.search_request(query, limit, false),
        }
    }

    fn search_matching_videos(&self, query: &str, limit: u32) -> Result<Vec<Track>> {
        match self.search_request_with_params(query, limit, false, VIDEO_SEARCH_PARAMS) {
            Ok(rows) => Ok(rows),
            Err(_) => self.search_request_with_params(query, limit, false, VIDEO_SEARCH_PARAMS),
        }
    }

    /// Search for a track by metadata and return the highest scoring playable
    /// stream together with the selected catalogue entry. Unlike a first-result
    /// lookup this rejects wrong artists, unrelated titles and strongly
    /// penalises remixes/live/cover variants, so callers such as the Spotify
    /// fallback resolve the same intended song every time.
    pub fn resolve_best_match_stream(
        &self,
        title: &str,
        artist: &str,
        album: &str,
        duration_ms: u32,
    ) -> Result<(crate::TrackStream, Track)> {
        self.resolve_best_match_stream_with_quality(title, artist, album, duration_ms, None)
    }

    pub fn resolve_best_match_stream_with_quality(
        &self,
        title: &str,
        artist: &str,
        album: &str,
        duration_ms: u32,
        quality: Option<&str>,
    ) -> Result<(crate::TrackStream, Track)> {
        if title.trim().is_empty() {
            bail!("cannot resolve a stream without a track title");
        }
        // Match the reference lookup: strip bracketed title noise, search with
        // the artist credit, and take the song-filtered shelf. Titles and
        // credits with punctuation-heavy names ("Tyler, The Creator"), accents,
        // ampersands or featured guests need more than one query shape because
        // concatenating a naive first comma segment often hides the exact song.
        let queries = build_match_queries(title, artist);

        let mut candidates: Vec<Track> = Vec::new();
        let mut seen_ids: HashSet<String> = HashSet::new();
        let mut last_search_error = None;
        let mut ranked: Vec<(i32, Track)> = Vec::new();
        let mut collect = |extra: Vec<Track>, candidates: &mut Vec<Track>, seen_ids: &mut HashSet<String>| {
            for candidate in extra {
                if seen_ids.insert(candidate.id.clone()) {
                    candidates.push(candidate);
                }
            }
        };
        for query in &queries {
            match self.search_matching(query, 12) {
                Ok(extra) => {
                    collect(extra, &mut candidates, &mut seen_ids);
                    if !candidates.is_empty() {
                        ranked = rank_match_candidates(
                            title,
                            artist,
                            album,
                            duration_ms,
                            candidates.clone(),
                        );
                    }
                    if ranked.first().map(|(score, _)| *score >= 175).unwrap_or(false) {
                        break;
                    }
                }
                Err(err) => last_search_error = Some(err),
            }
        }
        let mut top_score = ranked.first().map(|(score, _)| *score).unwrap_or(0);
        if top_score < 175 {
            // The Songs shelf omits some catalogue entries that only exist as
            // official uploads / music videos ("Artist - Title" on the label
            // channel). Fall back to the Videos shelf and rank them with the
            // same title/artist/duration scorer.
            for query in &queries {
                match self.search_matching_videos(query, 12) {
                    Ok(extra) => {
                        collect(extra, &mut candidates, &mut seen_ids);
                        if !candidates.is_empty() {
                            ranked = rank_match_candidates(
                                title,
                                artist,
                                album,
                                duration_ms,
                                candidates.clone(),
                            );
                            top_score = ranked.first().map(|(score, _)| *score).unwrap_or(0);
                        }
                        if top_score >= 175 {
                            break;
                        }
                    }
                    Err(err) => last_search_error = Some(err),
                }
            }
        }
        if candidates.is_empty() {
            if let Some(err) = last_search_error {
                return Err(err);
            }
        }
        if top_score < MIN_MATCH_SCORE {
            bail!(
                "no confident YouTube Music match for \"{}\" by \"{}\"",
                title.trim(),
                artist.trim()
            );
        }
        let floor = MIN_MATCH_SCORE.max(top_score - 25);
        let mut last_error = String::new();
        for (score, candidate) in ranked.into_iter().filter(|(score, _)| *score >= floor).take(3) {
            match self.get_track_stream_with_quality(&candidate.id, quality) {
                Ok(stream) => return Ok((stream, candidate)),
                Err(err) => {
                    last_error = format!("{} ({}): {}", candidate.id, score, err);
                }
            }
        }
        bail!(
            "matched YouTube Music candidates had no playable stream: {}",
            if last_error.is_empty() {
                "none".to_string()
            } else {
                last_error
            }
        )
    }

    pub fn get_track_stream(&self, track_id: &str) -> Result<crate::TrackStream> {
        self.get_track_stream_with_quality(track_id, None)
    }

    pub fn get_track_stream_with_quality(
        &self,
        track_id: &str,
        quality: Option<&str>,
    ) -> Result<crate::TrackStream> {
        let id = track_id
            .strip_prefix("ytmusic:")
            .unwrap_or(track_id)
            .trim();
        if id.is_empty() {
            bail!("missing YouTube Music video id");
        }
        self.resolve_track_stream_with_quality(id, quality)
    }

    pub fn get_youtube_audio_stream_with_quality(
        &self,
        track_id: &str,
        quality: Option<&str>,
    ) -> Result<crate::TrackStream> {
        let id = track_id
            .strip_prefix("youtube:")
            .unwrap_or(track_id)
            .trim();
        if id.is_empty() {
            bail!("missing YouTube video id");
        }
        self.resolve_track_stream_with_quality(id, quality)
    }

    pub fn artist_catalog(&self, name: &str) -> Result<(Artist, Vec<Album>, Vec<Track>)> {
        let display = name.trim();
        if display.is_empty() {
            bail!("missing artist name");
        }
        let snapshot = self.auth.snapshot();
        let ctx = snapshot.youtube_auth_context();
        let login = ctx.has_login_cookie();
        let body = json!({
            "context": context_for_state(&WEB_REMIX, &ctx, login),
            "query": display,
            "params": ARTIST_SEARCH_PARAMS,
        });
        let resp = self.post_inner(&WEB_REMIX, "search", &body, &ctx, login)?;
        let mut rows = Vec::new();
        find_all(&resp, "musicResponsiveListItemRenderer", &mut rows);
        let target_key = match_name_key(display);
        let mut matched: Option<Artist> = None;
        let mut fallback: Option<Artist> = None;
        for row in rows {
            let page_type = nav_page_type(row).unwrap_or("");
            if page_type != "MUSIC_PAGE_TYPE_ARTIST" && page_type != "MUSIC_PAGE_TYPE_LIBRARY_ARTIST" {
                continue;
            }
            let Some(browse_id) = nav_browse_id(row) else {
                continue;
            };
            let Some(row_name) = flex_column_texts(row)
                .first()
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
            else {
                continue;
            };
            let candidate = Artist {
                id: browse_id.to_string(),
                name: row_name.clone(),
                thumbnail: thumb_from(row),
                source: TrackSource::YouTubeMusic,
            };
            if match_name_key(&row_name) == target_key {
                matched = Some(candidate);
                break;
            }
            if fallback.is_none() {
                fallback = Some(candidate);
            }
        }
        let artist = matched
            .or(fallback)
            .ok_or_else(|| anyhow!("artist not found on YouTube Music: {display}"))?;
        let browse = self.browse_raw(&artist.id)?;
        let mut albums: Vec<Album> = Vec::new();
        let mut seen_albums = HashSet::new();
        let mut carousels = Vec::new();
        find_all(&browse, "musicCarouselShelfRenderer", &mut carousels);
        for carousel in carousels {
            let header_title = carousel
                .pointer("/header/musicCarouselShelfBasicHeaderRenderer/title")
                .map(text_of)
                .unwrap_or_default();
            let header_key = header_title.trim().to_lowercase();
            let is_album_shelf = header_key.contains("album")
                || header_key.contains("single")
                || header_key == "eps"
                || header_key.contains("ep")
                || header_key.contains("release");
            if !is_album_shelf {
                continue;
            }
            let Some(items) = carousel.get("contents").and_then(|v| v.as_array()) else {
                continue;
            };
            for item in items {
                let Some(two_row) = item.get("musicTwoRowItemRenderer") else {
                    continue;
                };
                if let Some(album) = parse_artist_album_item(two_row, &artist.name) {
                    if seen_albums.insert(album.id.clone()) {
                        albums.push(album);
                    }
                }
            }
        }
        let mut tracks: Vec<Track> = Vec::new();
        let mut seen_tracks = HashSet::new();
        let mut shelves = Vec::new();
        find_all(&browse, "musicShelfRenderer", &mut shelves);
        let top_shelf = shelves.into_iter().find(|shelf| {
            shelf
                .get("title")
                .map(text_of)
                .map(|t| t.trim().eq_ignore_ascii_case("top songs"))
                .unwrap_or(false)
        });
        if let Some(shelf) = top_shelf {
            if let Some(items) = shelf.get("contents").and_then(|v| v.as_array()) {
                for item in items {
                    if let Some(row) = item.get("musicResponsiveListItemRenderer") {
                        if let Some(track) = parse_artist_song_row(row, &artist.name, "") {
                            if seen_tracks.insert(track.id.clone()) {
                                tracks.push(track);
                            }
                        }
                    }
                }
            }
            if let Some(all_id) = shelf
                .pointer("/bottomEndpoint/browseEndpoint/browseId")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
            {
                if let Ok(all_songs) = self.browse_raw(all_id) {
                    let mut song_rows = Vec::new();
                    find_all(&all_songs, "musicResponsiveListItemRenderer", &mut song_rows);
                    let mut full: Vec<Track> = Vec::new();
                    let mut full_seen = HashSet::new();
                    for row in song_rows {
                        if let Some(track) = parse_artist_song_row(row, &artist.name, "") {
                            if full_seen.insert(track.id.clone()) {
                                full.push(track);
                            }
                        }
                    }
                    if !full.is_empty() {
                        tracks = full;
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

    pub fn album_detail(
        &self,
        browse_id: &str,
        fallback_title: &str,
        fallback_artist: &str,
    ) -> Result<(Album, Vec<Track>)> {
        let id = browse_id.trim();
        if id.is_empty() {
            bail!("missing album browse id");
        }
        let browse = self.browse_raw(id)?;
        let header = find_first(&browse, "musicResponsiveHeaderRenderer");
        let title = header
            .and_then(|h| h.get("title"))
            .map(text_of)
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| fallback_title.trim().to_string());
        if title.is_empty() {
            bail!("album has no title");
        }
        let header_artist = header
            .and_then(|h| h.get("straplineTextOne"))
            .map(text_of)
            .unwrap_or_default();
        let artist = header_artist
            .split(" • ")
            .next()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .unwrap_or_else(|| fallback_artist.trim().to_string());
        let subtitle = header
            .and_then(|h| h.get("subtitle"))
            .map(text_of)
            .unwrap_or_default();
        let year = subtitle
            .split('•')
            .map(str::trim)
            .find_map(|part| if is_year_like(part) { part.parse::<u32>().ok() } else { None });
        let thumbnail = header.and_then(thumb_from);
        let mut rows = Vec::new();
        find_all(&browse, "musicResponsiveListItemRenderer", &mut rows);
        let mut tracks: Vec<Track> = Vec::new();
        let mut seen = HashSet::new();
        for row in rows {
            if let Some(track) = parse_artist_song_row(row, &artist, &title) {
                if seen.insert(track.id.clone()) {
                    tracks.push(track);
                }
            }
        }
        if tracks.is_empty() {
            bail!("album has no playable tracks");
        }
        let album = Album {
            id: id.to_string(),
            title,
            artist,
            year,
            thumbnail,
            source: TrackSource::YouTubeMusic,
        };
        let cover = album
            .thumbnail
            .clone()
            .or_else(|| tracks.iter().find_map(|t| t.thumbnail.clone()));
        for track in &mut tracks {
            if track.thumbnail.is_none() {
                track.thumbnail = cover.clone();
            }
        }
        Ok((album, tracks))
    }
}

fn match_name_key(value: &str) -> String {
    value
        .trim()
        .to_lowercase()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn is_play_count_text(text: &str) -> bool {
    let t = text.trim().to_lowercase();
    t.ends_with(" plays") || t.ends_with(" views") || t.ends_with(" monthly audience")
}

fn row_runs_text_by_page_type(item: &Value, page_type: &str) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    let Some(cols) = item.get("flexColumns").and_then(|v| v.as_array()) else {
        return out;
    };
    for col in cols {
        let Some(runs) = col
            .pointer("/musicResponsiveListItemFlexColumnRenderer/text/runs")
            .and_then(|v| v.as_array())
        else {
            continue;
        };
        for run in runs {
            let pt = run
                .pointer("/navigationEndpoint/browseEndpoint/browseEndpointContextSupportedConfigs/browseEndpointContextMusicConfig/pageType")
                .and_then(|v| v.as_str());
            if pt != Some(page_type) {
                continue;
            }
            if let Some(text) = run
                .get("text")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
            {
                if !out.iter().any(|existing| existing == text) {
                    out.push(text.to_string());
                }
            }
        }
    }
    out
}

fn duration_from_item(item: &Value, columns: &[String]) -> u32 {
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
    if let Some(ms) = fixed_texts.iter().find_map(|t| {
        let parsed = parse_duration_text(t);
        if parsed > 0 { Some(parsed) } else { None }
    }) {
        return ms;
    }
    for group in columns.iter().rev() {
        for seg in group.split(" • ").collect::<Vec<_>>().into_iter().rev() {
            if is_duration_text(seg) {
                let parsed = parse_duration_text(seg);
                if parsed > 0 {
                    return parsed;
                }
            }
        }
    }
    0
}

fn parse_artist_song_row(item: &Value, default_artist: &str, album_hint: &str) -> Option<Track> {
    let columns = flex_column_texts(item);
    let title = columns.first()?.trim().to_string();
    if title.is_empty() {
        return None;
    }
    let video_id = item
        .pointer("/playlistItemData/videoId")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .or_else(|| find_first_video_id(item))?;
    if video_id.is_empty() {
        return None;
    }
    let artist_runs = row_runs_text_by_page_type(item, "MUSIC_PAGE_TYPE_ARTIST");
    let artist = if !artist_runs.is_empty() {
        artist_runs.join(", ")
    } else {
        columns
            .get(1)
            .map(|s| s.trim().to_string())
            .filter(|s| {
                !s.is_empty()
                    && !is_duration_text(s)
                    && !is_play_count_text(s)
                    && !matches!(s.to_lowercase().as_str(), "song" | "single" | "album" | "ep")
            })
            .unwrap_or_else(|| default_artist.trim().to_string())
    };
    let album_runs = row_runs_text_by_page_type(item, "MUSIC_PAGE_TYPE_ALBUM");
    let album = if !album_hint.trim().is_empty() {
        album_hint.trim().to_string()
    } else if !album_runs.is_empty() {
        album_runs.join(", ")
    } else {
        columns
            .iter()
            .skip(2)
            .rev()
            .map(|s| s.trim())
            .find(|s| {
                !s.is_empty()
                    && !is_duration_text(s)
                    && !is_play_count_text(s)
                    && !matches!(s.to_lowercase().as_str(), "song" | "single" | "album" | "ep")
            })
            .unwrap_or("")
            .to_string()
    };
    let duration_ms = duration_from_item(item, &columns);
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

fn parse_artist_album_item(item: &Value, artist_name: &str) -> Option<Album> {
    let page_type = nav_page_type(item).unwrap_or("");
    if page_type != "MUSIC_PAGE_TYPE_ALBUM" && page_type != "MUSIC_PAGE_TYPE_AUDIOBOOK" {
        return None;
    }
    let browse_id = nav_browse_id(item)?;
    let title = item
        .get("title")
        .map(text_of)
        .unwrap_or_default()
        .trim()
        .to_string();
    if title.is_empty() {
        return None;
    }
    let subtitle = item.get("subtitle").map(text_of).unwrap_or_default();
    let year = subtitle
        .split('•')
        .map(str::trim)
        .find_map(|part| if is_year_like(part) { part.parse::<u32>().ok() } else { None });
    Some(Album {
        id: browse_id.to_string(),
        title,
        artist: artist_name.to_string(),
        year,
        thumbnail: thumb_from(item),
        source: TrackSource::YouTubeMusic,
    })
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
        self.search_request(query, limit, true)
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

    fn test_track(title: &str, artist: &str, album: &str, duration_ms: u32, id: &str) -> Track {
        Track {
            id: format!("ytmusic:{id}"),
            title: title.to_string(),
            artist: artist.to_string(),
            album: album.to_string(),
            duration_ms,
            thumbnail: None,
            color: None,
            source: TrackSource::YouTubeMusic,
            stream_url: None,
        }
    }

    #[test]
    fn match_ranker_prefers_exact_original_over_noisy_results() {
        let candidates = vec![
            test_track("Blinding Lights (Remix)", "The Weeknd", "After Hours", 200_000, "remix"),
            test_track("Blinding Lights", "Some Cover Artist", "Covers", 201_000, "cover"),
            test_track("Blinding Lights (Official Audio)", "The Weeknd", "After Hours", 200_040, "right"),
            test_track("Blinding Lights", "The Weeknd", "After Hours", 200_000, "album"),
        ];
        let ranked = rank_match_candidates("Blinding Lights", "The Weeknd", "After Hours", 200_040, candidates);
        assert_eq!(ranked[0].1.id, "ytmusic:right");
        assert!(ranked.iter().all(|(_, track)| track.id != "ytmusic:cover"));
        assert!(ranked[0].0 > ranked.iter().find(|(_, t)| t.id == "ytmusic:remix").unwrap().0);
    }

    #[test]
    fn match_ranker_rejects_wrong_artist_and_unrelated_title() {
        let candidates = vec![
            test_track("Blinding Lights", "Wrong Singer", "Other", 200_000, "wrong-artist"),
            test_track("Save Your Tears", "The Weeknd", "After Hours", 200_000, "wrong-title"),
        ];
        let ranked = rank_match_candidates("Blinding Lights", "The Weeknd", "After Hours", 200_000, candidates);
        assert!(ranked.is_empty());
    }

    #[test]
    fn match_ranker_uses_duration_to_separate_same_title() {
        let candidates = vec![
            test_track("Intro", "The xx", "xx", 130_000, "other-song"),
            test_track("Intro", "The xx", "xx", 127_000, "target"),
        ];
        let ranked = rank_match_candidates("Intro", "The xx", "xx", 127_200, candidates);
        assert_eq!(ranked[0].1.id, "ytmusic:target");
    }

    #[test]
    fn pick_audio_url_prefers_m4a_audio() {
        let resp = json!({
            "streamingData": {
                "adaptiveFormats": [
                    { "itag": 251, "mimeType": "audio/webm; codecs=\"opus\"", "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/webm" },
                    { "itag": 140, "mimeType": "audio/mp4; codecs=\"mp4a.40.2\"", "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/m4a" },
                    { "itag": 137, "mimeType": "video/mp4; codecs=\"avc1.640028\"", "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/video" }
                ]
            }
        });
        assert_eq!(pick_audio_url(&resp).as_deref(), Some("https://rr1---sn-4g5e6nsr.googlevideo.com/m4a"));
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
    fn pick_audio_format_respects_quality_ceiling() {
        let resp = json!({
            "streamingData": {
                "adaptiveFormats": [
                    { "itag": 140, "mimeType": "audio/mp4; codecs=\"mp4a.40.2\"", "bitrate": 256000, "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/high" },
                    { "itag": 251, "mimeType": "audio/webm; codecs=\"opus\"", "bitrate": 128000, "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/medium" },
                    { "itag": 249, "mimeType": "audio/webm; codecs=\"opus\"", "bitrate": 48000, "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/low" }
                ]
            }
        });
        assert_eq!(
            pick_audio_format_for_quality(&resp, Some("High (320kbps)")).map(|(u, _)| u).as_deref(),
            Some("https://rr1---sn-4g5e6nsr.googlevideo.com/high")
        );
        assert_eq!(
            pick_audio_format_for_quality(&resp, Some("Medium (160kbps)")).map(|(u, _)| u).as_deref(),
            Some("https://rr1---sn-4g5e6nsr.googlevideo.com/medium")
        );
        assert_eq!(
            pick_audio_format_for_quality(&resp, Some("Low (96kbps)")).map(|(u, _)| u).as_deref(),
            Some("https://rr1---sn-4g5e6nsr.googlevideo.com/low")
        );
    }

    #[test]
    fn pick_audio_format_falls_back_when_ceiling_has_no_match() {
        let resp = json!({
            "streamingData": {
                "adaptiveFormats": [
                    { "itag": 140, "mimeType": "audio/mp4; codecs=\"mp4a.40.2\"", "bitrate": 256000, "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/only-high" }
                ]
            }
        });
        assert_eq!(
            pick_audio_format_for_quality(&resp, Some("Low (96kbps)")).map(|(u, _)| u).as_deref(),
            Some("https://rr1---sn-4g5e6nsr.googlevideo.com/only-high")
        );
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
                                    "email": {"runs": [{"text": "noreply@youtube.com"}]},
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
        assert_eq!(info.email.as_deref(), Some("noreply@youtube.com"));
        assert_eq!(info.channel_handle.as_deref(), Some("@test"));
        assert_eq!(info.thumbnail.as_deref(), Some("https://lh3.googleusercontent.com/a"));
    }

    #[test]
    fn parses_account_data_sync_id_from_response_context() {
        let resp = json!({
            "responseContext": {
                "mainAppWebResponseContext": {
                    "datasyncId": "100075373140527032560||",
                    "loggedOut": false
                }
            }
        });
        assert_eq!(
            parse_account_data_sync_id_response(&resp).unwrap(),
            "100075373140527032560"
        );
        let camel = json!({
            "responseContext": {
                "mainAppWebResponseContext": {
                    "dataSyncId": "del%7C%7Cuser"
                }
            }
        });
        assert_eq!(
            parse_account_data_sync_id_response(&camel).unwrap(),
            "del||user"
        );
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
            "thumbnail": {"musicThumbnailRenderer": {"thumbnail": {"thumbnails": [{"url": "https://i.ytimg.com/t.jpg"}]}}}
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
    fn parses_radio_panel_tracks_and_continuation() {
        let resp = json!({
            "contents": {
                "singleColumnMusicWatchNextResultsRenderer": {
                    "tabbedRenderer": {
                        "watchNextTabbedResultsRenderer": {
                            "tabs": [{
                                "tabRenderer": {
                                    "content": {
                                        "musicQueueRenderer": {
                                            "content": {
                                                "playlistPanelRenderer": {
                                                    "contents": [
                                                        {
                                                            "playlistPanelVideoRenderer": {
                                                                "videoId": "seed111",
                                                                "title": {"runs": [{"text": "Seed Song"}]},
                                                                "shortBylineText": {"runs": [{"text": "Seed Artist"}]},
                                                                "longBylineText": {"runs": [{"text": "Seed Artist"}, {"text": " • "}, {"text": "Seed Album"}, {"text": " • "}, {"text": "2025"}]},
                                                                "lengthText": {"runs": [{"text": "2:17"}]},
                                                                "thumbnail": {"thumbnails": [{"url": "https://i.ytimg.com/a.jpg"}]}
                                                            }
                                                        },
                                                        {
                                                            "playlistPanelVideoRenderer": {
                                                                "videoId": "next222",
                                                                "title": {"runs": [{"text": "Similar Song"}]},
                                                                "shortBylineText": {"runs": [{"text": "Other Artist"}]},
                                                                "longBylineText": {"runs": [{"text": "Other Artist"}, {"text": " • "}, {"text": "Other Album"}, {"text": " • "}, {"text": "2024"}]},
                                                                "lengthText": {"runs": [{"text": "3:05"}]},
                                                                "thumbnail": {"thumbnails": [{"url": "https://i.ytimg.com/b.jpg"}]}
                                                            }
                                                        }
                                                    ],
                                                    "continuations": [{
                                                        "nextRadioContinuationData": {"continuation": "TOKEN123"}
                                                    }]
                                                }
                                            }
                                        }
                                    }
                                }
                            }]
                        }
                    }
                }
            }
        });
        let tracks = playlist_panel_tracks(&resp, 10);
        assert_eq!(tracks.len(), 2);
        assert_eq!(tracks[0].id, "ytmusic:seed111");
        assert_eq!(tracks[0].title, "Seed Song");
        assert_eq!(tracks[0].artist, "Seed Artist");
        assert_eq!(tracks[0].album, "Seed Album");
        assert_eq!(tracks[0].duration_ms, 137_000);
        assert_eq!(tracks[1].id, "ytmusic:next222");
        assert_eq!(tracks[1].title, "Similar Song");
        assert_eq!(tracks[1].artist, "Other Artist");
        assert_eq!(tracks[1].duration_ms, 185_000);
        assert_eq!(radio_continuation_token(&resp).as_deref(), Some("TOKEN123"));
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
    #[test]
    fn build_queries_puts_full_comma_artist_first_and_keeps_title_only() {
        let queries = build_match_queries(
            "See You Again (Official Audio)",
            "Tyler, The Creator feat. Kali Uchis",
        );
        assert_eq!(queries[0], "See You Again Tyler, The Creator");
        assert!(queries.iter().any(|q| q == "See You Again"));
        assert!(queries
            .iter()
            .any(|q| q == "See You Again Tyler, The Creator feat. Kali Uchis"));
    }

    #[test]
    fn match_ranker_tolerates_featuring_noise_and_punctuation() {
        let candidates = vec![
            test_track("See You Again - Remix", "Artist", "Album", 200_000, "remix"),
            test_track(
                "See You Again (feat. Guest) [Official Audio]",
                "Artist feat. Guest",
                "Album",
                201_000,
                "right",
            ),
        ];
        let ranked = rank_match_candidates(
            "See You Again (Official Video)",
            "Artist, Guest",
            "Album",
            201_000,
            candidates,
        );
        assert_eq!(ranked[0].1.id, "ytmusic:right");
        assert!(ranked[0].0 >= MIN_MATCH_SCORE);
    }

    #[test]
    fn match_ranker_folds_diacritics_and_ampersands() {
        let candidates = vec![test_track(
            "Cafe and Bar",
            "Beyonce",
            "Album",
            180_000,
            "right",
        )];
        let ranked = rank_match_candidates(
            "Café & Bar (Official Audio)",
            "Beyoncé",
            "Album",
            180_000,
            candidates,
        );
        assert_eq!(ranked[0].1.id, "ytmusic:right");
        assert!(ranked[0].0 >= MIN_MATCH_SCORE);
    }

    #[test]
    fn match_ranker_rejects_same_title_by_different_artist() {
        let candidates = vec![
            test_track("Café & Bar", "Beyoncé", "Album", 180_000, "right"),
            test_track("Cafe and Bar", "Someone Else", "Album", 180_000, "wrong"),
        ];
        let ranked = rank_match_candidates(
            "Café & Bar",
            "Beyoncé",
            "Album",
            180_000,
            candidates,
        );
        assert_eq!(ranked.len(), 1);
        assert_eq!(ranked[0].1.id, "ytmusic:right");
    }

    #[test]
    fn match_ranker_rejects_artist_name_superset_without_collab_credit() {
        let ranked = rank_match_candidates(
            "Hotline Bling",
            "Drake",
            "Views",
            297_000,
            vec![test_track(
                "Hotline Bling",
                "Drake Bell",
                "Views",
                297_000,
                "wrong",
            )],
        );
        assert!(ranked.is_empty());
    }

    #[test]
    fn match_ranker_accepts_collaborator_credit_but_prefers_exact_artist() {
        let candidates = vec![
            test_track(
                "See You Again",
                "Tyler, The Creator, Kali Uchis",
                "Album",
                180_000,
                "collab",
            ),
            test_track("See You Again", "Tyler, The Creator", "Album", 180_000, "exact"),
        ];
        let ranked = rank_match_candidates(
            "See You Again",
            "Tyler, The Creator",
            "Album",
            180_000,
            candidates,
        );
        assert_eq!(ranked.len(), 2);
        assert_eq!(ranked[0].1.id, "ytmusic:exact");
        assert!(ranked[1].0 >= MIN_MATCH_SCORE);
    }

    #[test]
    fn title_match_requires_token_boundary_not_substring() {
        let ranked = rank_match_candidates(
            "Halo",
            "Beyoncé",
            "Album",
            240_000,
            vec![test_track("Halogen", "Beyoncé", "Album", 240_000, "wrong")],
        );
        assert!(ranked.is_empty());
    }

    #[test]
    fn match_ranker_matches_cross_script_artist_credit() {
        let candidates = vec![
            test_track(
                "עושה לי צרות",
                "עדן חסון",
                "עושה לי צרות",
                159_000,
                "solo",
            ),
            test_track(
                "עושה לי צרות (מתוך החזרות למופע פול ווליום)",
                "עדן חסון, נס & סטילה",
                "עושה לי צרות (מתוך החזרות למופע פול ווליום)",
                215_000,
                "right",
            ),
        ];
        let ranked = rank_match_candidates(
            "עושה לי צרות",
            "Eden Hason, STILLA, Ness",
            "עושה לי צרות",
            219_040,
            candidates,
        );
        assert_eq!(ranked[0].1.id, "ytmusic:right");
        assert!(ranked[0].0 >= MIN_MATCH_SCORE);
    }

    #[test]
    fn match_ranker_recovers_artist_from_video_title() {
        let candidates = vec![
            test_track(
                "Dying Wish - Symptoms of Survival (Live 2025)",
                "Chuck Dee",
                "",
                194_000,
                "live",
            ),
            test_track(
                "Dying Wish - Symptoms Of Survival",
                "SharpTone Records",
                "45K views",
                207_000,
                "video",
            ),
        ];
        let ranked = rank_match_candidates(
            "Symptoms of Survival",
            "Dying Wish",
            "Symptoms of Survival",
            211_854,
            candidates,
        );
        assert_eq!(ranked[0].1.id, "ytmusic:video");
        assert_eq!(ranked[0].1.title, "Symptoms Of Survival");
        assert_eq!(ranked[0].1.artist, "Dying Wish");
        assert!(ranked[0].0 >= MIN_MATCH_SCORE);
    }

    #[test]
    fn match_ranker_matches_spaced_artist_and_compact_video_title_separator() {
        let make_candidates = || {
            vec![
                test_track(
                    "Knuckle Sandwich -The World Is Mine",
                    "Ohrid Futnata Generacija",
                    "",
                    211_000,
                    "right",
                ),
                test_track(
                    "The World Is Mine",
                    "Shattered Realm",
                    "Broken Ties...Spoken Lies",
                    185_000,
                    "wrong",
                ),
            ]
        };
        for artist in [
            "knucklesandwich, ABOMINATE",
            "knucklesandwich & ABOMINATE",
            "Knuckle Sandwich, ABOMINATE",
            "Knuckle Sandwich",
        ] {
            let ranked = rank_match_candidates(
                "THE WORLD IS MINE",
                artist,
                "ABOMINATE",
                211_000,
                make_candidates(),
            );
            assert_eq!(ranked[0].1.id, "ytmusic:right", "artist={artist}");
            assert_eq!(ranked[0].1.title, "The World Is Mine", "artist={artist}");
            assert_eq!(ranked[0].1.artist, "Knuckle Sandwich", "artist={artist}");
            assert_eq!(ranked.len(), 1, "artist={artist}");
            assert!(ranked[0].0 >= MIN_MATCH_SCORE, "artist={artist}");
        }
    }

    #[test]
    fn match_ranker_keeps_part_numbers_distinct() {
        let ranked = rank_match_candidates(
            "Track (Part 2)",
            "Artist",
            "Album",
            180_000,
            vec![
                test_track("Track (Part 1)", "Artist", "Album", 180_000, "one"),
                test_track("Track (Part 2)", "Artist", "Album", 180_000, "two"),
            ],
        );
        assert_eq!(ranked[0].1.id, "ytmusic:two");
        assert!(ranked.iter().all(|(_, track)| track.id != "ytmusic:one"));
    }

    #[test]
    fn match_ranker_matches_bracketed_only_title() {
        let ranked = rank_match_candidates(
            "(sic)",
            "Slipknot",
            "Slipknot",
            188_000,
            vec![
                test_track("(sic)", "Slipknot", "Slipknot", 188_000, "right"),
                test_track("Sic", "Slipknot", "Slipknot", 188_000, "alt"),
            ],
        );
        assert!(ranked
            .iter()
            .any(|(score, track)| track.id == "ytmusic:right" && *score >= MIN_MATCH_SCORE));
        assert!(ranked
            .iter()
            .any(|(score, track)| track.id == "ytmusic:alt" && *score >= MIN_MATCH_SCORE));
    }

    #[test]
    fn parses_video_search_row_duration_and_channel() {
        let row = json!({
            "flexColumns": [
                {"musicResponsiveListItemFlexColumnRenderer": {"text": {"runs": [{"text": "Dying Wish - Symptoms Of Survival"}]}}},
                {"musicResponsiveListItemFlexColumnRenderer": {"text": {"runs": [{"text": "SharpTone Records • 45K views • 3:27"}]}}}
            ],
            "playlistItemData": {"videoId": "pFMmg202j54"}
        });
        let track = parse_responsive_item(&row).expect("video row");
        assert_eq!(track.title, "Dying Wish - Symptoms Of Survival");
        assert_eq!(track.artist, "SharpTone Records");
        assert_eq!(track.album, "");
        assert_eq!(track.duration_ms, 207_000);
    }

    #[test]
    fn parses_youtube_playlist_page_lockups_and_header() {
        let resp = json!({
            "header": {
                "pageHeaderRenderer": {
                    "pageTitle": "My YouTube Playlist",
                    "content": {
                        "pageHeaderViewModel": {
                            "metadata": {
                                "contentMetadataViewModel": {
                                    "metadataRows": [{
                                        "metadataParts": [
                                            {
                                                "avatarStack": {
                                                    "avatarStackViewModel": {
                                                        "text": {"content": "by Channel Owner"}
                                                    }
                                                }
                                            },
                                            {
                                                "text": {"content": "2 videos"}
                                            }
                                        ]
                                    }]
                                }
                            }
                        }
                    }
                }
            },
            "microformat": {
                "microformatDataRenderer": {
                    "title": "Microformat Title",
                    "description": "Playlist description",
                    "thumbnail": {
                        "thumbnails": [
                            {"url": "https://i.ytimg.com/small.jpg", "width": 120, "height": 90},
                            {"url": "https://i.ytimg.com/large.jpg", "width": 1280, "height": 720}
                        ]
                    }
                }
            },
            "contents": {
                "lockups": [
                    {
                        "lockupViewModel": {
                            "contentType": "LOCKUP_CONTENT_TYPE_VIDEO",
                            "contentId": "vid111",
                            "metadata": {
                                "lockupMetadataViewModel": {
                                    "title": {"content": "First Song"},
                                    "metadata": {
                                        "contentMetadataViewModel": {
                                            "metadataRows": [{
                                                "metadataParts": [{
                                                    "text": {"content": "Artist One"}
                                                }]
                                            }]
                                        }
                                    }
                                }
                            },
                            "contentImage": {
                                "thumbnailViewModel": {
                                    "image": {
                                        "sources": [
                                            {"url": "https://i.ytimg.com/thumb-small.jpg", "width": 360, "height": 202},
                                            {"url": "https://i.ytimg.com/thumb-large.jpg", "width": 1280, "height": 720}
                                        ]
                                    },
                                    "overlays": [{
                                        "thumbnailBottomOverlayViewModel": {
                                            "badges": [
                                                {"thumbnailBadgeViewModel": {"text": "HD"}},
                                                {"thumbnailBadgeViewModel": {"text": "4:13"}}
                                            ]
                                        }
                                    }]
                                }
                            }
                        }
                    },
                    {
                        "lockupViewModel": {
                            "contentType": "LOCKUP_CONTENT_TYPE_PLAYLIST",
                            "contentId": "PLsuggested",
                            "metadata": {
                                "lockupMetadataViewModel": {
                                    "title": {"content": "Suggested Playlist"}
                                }
                            }
                        }
                    },
                    {
                        "lockupViewModel": {
                            "contentType": "LOCKUP_CONTENT_TYPE_VIDEO",
                            "contentId": "vid111",
                            "metadata": {
                                "lockupMetadataViewModel": {
                                    "title": {"content": "Duplicate First Song"}
                                }
                            }
                        }
                    },
                    {
                        "lockupViewModel": {
                            "contentType": "LOCKUP_CONTENT_TYPE_VIDEO",
                            "contentId": "vid222",
                            "metadata": {
                                "lockupMetadataViewModel": {
                                    "title": {"content": "Second Song"},
                                    "metadata": {
                                        "contentMetadataViewModel": {
                                            "metadataRows": [{
                                                "metadataParts": [{
                                                    "text": {"content": "Artist Two"}
                                                }]
                                            }]
                                        }
                                    }
                                }
                            }
                        }
                    }
                ]
            },
            "onResponseReceivedEndpoints": [{
                "appendContinuationItemsAction": {
                    "continuationItems": [{
                        "continuationItemViewModel": {
                            "continuationCommand": {
                                "innertubeCommand": {
                                    "continuationCommand": {"token": "NEXT_TOKEN"}
                                }
                            }
                        }
                    }]
                }
            }]
        });
        let (playlist, tracks, continuation) = parse_youtube_playlist_page("youtube:PLtest", &resp);
        assert_eq!(playlist.id, "youtube:PLtest");
        assert_eq!(playlist.name, "My YouTube Playlist");
        assert_eq!(playlist.owner, "Channel Owner");
        assert_eq!(playlist.description.as_deref(), Some("Playlist description"));
        assert_eq!(playlist.thumbnail.as_deref(), Some("https://i.ytimg.com/large.jpg"));
        assert_eq!(playlist.track_count, 2);
        assert_eq!(playlist.source, TrackSource::YouTube);
        assert_eq!(tracks.len(), 2);
        assert_eq!(tracks[0].id, "youtube:vid111");
        assert_eq!(tracks[0].title, "First Song");
        assert_eq!(tracks[0].artist, "Artist One");
        assert_eq!(tracks[0].album, "");
        assert_eq!(tracks[0].duration_ms, 253_000);
        assert_eq!(tracks[0].thumbnail.as_deref(), Some("https://i.ytimg.com/thumb-large.jpg"));
        assert_eq!(tracks[0].color, None);
        assert_eq!(tracks[0].stream_url, None);
        assert_eq!(tracks[0].source, TrackSource::YouTube);
        assert_eq!(tracks[1].id, "youtube:vid222");
        assert_eq!(tracks[1].title, "Second Song");
        assert_eq!(tracks[1].artist, "Artist Two");
        assert_eq!(continuation.as_deref(), Some("NEXT_TOKEN"));
    }

    #[test]
    fn parses_youtube_playlist_page_microformat_fallback() {
        let resp = json!({
            "microformat": {
                "microformatDataRenderer": {
                    "title": "Fallback Title",
                    "description": "Fallback description",
                    "thumbnail": {
                        "thumbnails": [{"url": "https://i.ytimg.com/fallback.jpg", "width": 640}]
                    }
                }
            }
        });
        let (playlist, tracks, continuation) = parse_youtube_playlist_page("PLfallback", &resp);
        assert_eq!(playlist.id, "youtube:PLfallback");
        assert_eq!(playlist.name, "Fallback Title");
        assert_eq!(playlist.description.as_deref(), Some("Fallback description"));
        assert_eq!(playlist.thumbnail.as_deref(), Some("https://i.ytimg.com/fallback.jpg"));
        assert_eq!(playlist.source, TrackSource::YouTube);
        assert!(tracks.is_empty());
        assert_eq!(continuation, None);
    }

    #[test]
    fn parses_youtube_playlist_continuation_page_without_next_token() {
        let resp = json!({
            "onResponseReceivedActions": [{
                "appendContinuationItemsAction": {
                    "continuationItems": [
                        {
                            "lockupViewModel": {
                                "contentType": "LOCKUP_CONTENT_TYPE_VIDEO",
                                "contentId": "vid333",
                                "metadata": {
                                    "lockupMetadataViewModel": {
                                        "title": {"content": "Third Song"},
                                        "metadata": {
                                            "contentMetadataViewModel": {
                                                "metadataRows": [{
                                                    "metadataParts": [{
                                                        "text": {"content": "Artist Three"}
                                                    }]
                                                }]
                                            }
                                        }
                                    }
                                },
                                "contentImage": {
                                    "thumbnailViewModel": {
                                        "image": {
                                            "sources": [{"url": "//i.ytimg.com/third.jpg", "width": 720}]
                                        },
                                        "overlays": [{
                                            "thumbnailBottomOverlayViewModel": {
                                                "badges": [{"thumbnailBadgeViewModel": {"text": "3:05"}}]
                                            }
                                        }]
                                    }
                                }
                            }
                        },
                        {
                            "lockupViewModel": {
                                "contentType": "LOCKUP_CONTENT_TYPE_PLAYLIST",
                                "contentId": "PLsuggested",
                                "metadata": {
                                    "lockupMetadataViewModel": {
                                        "title": {"content": "Playlist Suggester"}
                                    }
                                }
                            }
                        }
                    ]
                }
            }]
        });
        let (tracks, continuation) = parse_youtube_more_response(&resp);
        assert_eq!(tracks.len(), 1);
        assert_eq!(tracks[0].id, "youtube:vid333");
        assert_eq!(tracks[0].title, "Third Song");
        assert_eq!(tracks[0].artist, "Artist Three");
        assert_eq!(tracks[0].duration_ms, 185_000);
        assert_eq!(tracks[0].thumbnail.as_deref(), Some("https://i.ytimg.com/third.jpg"));
        assert_eq!(continuation, None);
    }

    #[test]
    fn parses_youtube_video_playlist_metadata_fixture() {
        let resp = json!({
            "videoDetails": {
                "title": "Standalone Video",
                "author": "Video Channel",
                "lengthSeconds": "245"
            },
            "thumbnail": {
                "thumbnails": [
                    {"url": "https://i.ytimg.com/v-small.jpg", "width": 168},
                    {"url": "https://i.ytimg.com/v-large.jpg", "width": 1280}
                ]
            }
        });
        let (title, owner, duration_ms, thumbnail) = parse_youtube_video_rows(&resp).unwrap();
        assert_eq!(title, "Standalone Video");
        assert_eq!(owner, "Video Channel");
        assert_eq!(duration_ms, 245_000);
        assert_eq!(thumbnail.as_deref(), Some("https://i.ytimg.com/v-large.jpg"));
    }

    #[test]
    fn parses_youtube_oembed_fallback_metadata() {
        let resp = json!({
            "title": "OEmbed Video",
            "author_name": "OEmbed Channel",
            "thumbnail_url": "//i.ytimg.com/oembed.jpg"
        });
        let (title, owner, thumbnail) = parse_youtube_oembed(&resp).unwrap();
        assert_eq!(title, "OEmbed Video");
        assert_eq!(owner, "OEmbed Channel");
        assert_eq!(thumbnail.as_deref(), Some("https://i.ytimg.com/oembed.jpg"));
    }

    #[test]
    fn parse_duration_text_rejects_overflow_and_invalid_components() {
        assert_eq!(parse_duration_text("400000000000000000:0"), 0);
        assert_eq!(parse_duration_text("99999999999999999999999:59"), 0);
    }

    #[test]
    fn parse_duration_text_preserves_valid_durations() {
        assert_eq!(parse_duration_text("4:13"), 253_000);
        assert_eq!(parse_duration_text("1:02:03"), 3_723_000);
    }

    #[test]
    fn youtube_playlist_lockup_duration_overflow_is_zero() {
        let lockup = json!({
            "contentType": "LOCKUP_CONTENT_TYPE_VIDEO",
            "contentId": "vidoverflow",
            "metadata": {
                "lockupMetadataViewModel": {
                    "title": {"content": "Overflow Song"}
                }
            },
            "contentImage": {
                "thumbnailViewModel": {
                    "overlays": [{
                        "thumbnailBottomOverlayViewModel": {
                            "badges": [{"thumbnailBadgeViewModel": {"text": "400000000000000000:0"}}]
                        }
                    }]
                }
            }
        });
        let track = parse_youtube_lockup(&lockup).expect("lockup track");
        assert_eq!(track.duration_ms, 0);
    }

    #[test]
    fn youtube_playlist_owner_by_only_falls_back_to_youtube() {
        let resp = json!({
            "header": {
                "pageHeaderRenderer": {
                    "pageTitle": "Some Playlist",
                    "content": {
                        "pageHeaderViewModel": {
                            "metadata": {
                                "contentMetadataViewModel": {
                                    "metadataRows": [{
                                        "metadataParts": [{
                                            "avatarStack": {
                                                "avatarStackViewModel": {
                                                    "text": {"content": "by "}
                                                }
                                            }
                                        }]
                                    }]
                                }
                            }
                        }
                    }
                }
            }
        });
        let (playlist, _tracks, _continuation) = parse_youtube_playlist_page("youtube:PLowner", &resp);
        assert_eq!(playlist.owner, "YouTube");
    }

    #[test]
    fn youtube_playlist_first_page_rejects_empty_ids() {
        let client = YouTubeMusic::anonymous();
        assert!(client.youtube_playlist_first_page("youtube:VL").is_err());
        assert!(client.youtube_playlist_first_page("VL").is_err());
    }

    #[test]
    fn pick_video_format_prefers_itag_18() {
        let resp = json!({
            "streamingData": {
                "formats": [
                    {
                        "itag": 22,
                        "mimeType": "video/mp4; codecs=\"avc1.64001F, mp4a.40.2\"",
                        "qualityLabel": "720p",
                        "audioQuality": "AUDIO_QUALITY_MEDIUM",
                        "bitrate": 2000000,
                        "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/itag22",
                        "contentLength": "1234"
                    },
                    {
                        "itag": 18,
                        "mimeType": "video/mp4; codecs=\"avc1.42001E, mp4a.40.2\"",
                        "qualityLabel": "360p",
                        "audioQuality": "AUDIO_QUALITY_LOW",
                        "audioChannels": 2,
                        "audioSampleRate": "44100",
                        "bitrate": 500000,
                        "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/itag18"
                    }
                ]
            }
        });
        let picked = pick_video_format(&resp).expect("muxed format");
        assert_eq!(picked.0, "https://rr1---sn-4g5e6nsr.googlevideo.com/itag18");
        assert_eq!(picked.1, None);
        let resp = json!({
            "streamingData": {
                "formats": [
                    {
                        "itag": 18,
                        "mimeType": "video/mp4; codecs=\"avc1.42001E, mp4a.40.2\"",
                        "audioQuality": "AUDIO_QUALITY_LOW",
                        "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/itag18",
                        "contentLength": "5678"
                    }
                ]
            }
        });
        assert_eq!(
            pick_video_format(&resp),
            Some(("https://rr1---sn-4g5e6nsr.googlevideo.com/itag18".to_string(), Some(5678)))
        );
    }

    #[test]
    fn pick_video_format_ignores_adaptive_formats() {
        let resp = json!({
            "streamingData": {
                "adaptiveFormats": [
                    {
                        "itag": 137,
                        "mimeType": "video/mp4; codecs=\"avc1.640028\"",
                        "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/video-only"
                    },
                    {
                        "itag": 140,
                        "mimeType": "audio/mp4; codecs=\"mp4a.40.2\"",
                        "audioQuality": "AUDIO_QUALITY_MEDIUM",
                        "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/audio-only"
                    }
                ]
            }
        });
        assert_eq!(pick_video_format(&resp), None);
    }

    #[test]
    fn pick_adaptive_media_pair_prefers_720p_avc_and_aac() {
        let resp = json!({
            "streamingData": {
                "adaptiveFormats": [
                    {
                        "itag": 137,
                        "mimeType": "video/mp4; codecs=\"avc1.640028\"",
                        "qualityLabel": "1080p",
                        "height": 1080,
                        "bitrate": 1902276,
                        "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/video-1080",
                        "contentLength": "18423747"
                    },
                    {
                        "itag": 136,
                        "mimeType": "video/mp4; codecs=\"avc1.4D401F\"",
                        "qualityLabel": "720p",
                        "height": 720,
                        "bitrate": 748041,
                        "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/video-720",
                        "contentLength": "4660180"
                    },
                    {
                        "itag": 247,
                        "mimeType": "video/webm; codecs=\"vp9\"",
                        "qualityLabel": "720p",
                        "height": 720,
                        "bitrate": 9999999,
                        "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/video-webm"
                    },
                    {
                        "itag": 139,
                        "mimeType": "audio/mp4; codecs=\"mp4a.40.5\"",
                        "bitrate": 48000,
                        "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/audio-139",
                        "contentLength": "2000000"
                    },
                    {
                        "itag": 140,
                        "mimeType": "audio/mp4; codecs=\"mp4a.40.2\"",
                        "bitrate": 129000,
                        "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/audio-140",
                        "contentLength": "3008615"
                    },
                    {
                        "itag": 251,
                        "mimeType": "audio/webm; codecs=\"opus\"",
                        "bitrate": 160000,
                        "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/audio-opus"
                    }
                ]
            }
        });
        let pair = pick_adaptive_media_pair(&resp).expect("adaptive pair");
        assert_eq!(pair.video_url, "https://rr1---sn-4g5e6nsr.googlevideo.com/video-720");
        assert_eq!(pair.video_content_length, Some(4660180));
        assert_eq!(pair.audio_url, "https://rr1---sn-4g5e6nsr.googlevideo.com/audio-140");
        assert_eq!(pair.audio_content_length, Some(3008615));
        assert_eq!(pair.quality, "720p");
        assert_eq!(pick_video_format(&resp), None);
    }

    #[test]
    fn pick_adaptive_media_pair_requires_both_direct_mp4_tracks() {
        let video_only = json!({
            "streamingData": {
                "adaptiveFormats": [
                    {
                        "itag": 136,
                        "mimeType": "video/mp4; codecs=\"avc1.4D401F\"",
                        "qualityLabel": "720p",
                        "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/video-720"
                    }
                ]
            }
        });
        assert_eq!(pick_adaptive_media_pair(&video_only), None);
        let no_direct_urls = json!({
            "streamingData": {
                "adaptiveFormats": [
                    {
                        "itag": 136,
                        "mimeType": "video/mp4; codecs=\"avc1.4D401F\"",
                        "signatureCipher": "s=abc"
                    },
                    {
                        "itag": 140,
                        "mimeType": "audio/mp4; codecs=\"mp4a.40.2\"",
                        "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/audio-140"
                    }
                ]
            }
        });
        assert_eq!(pick_adaptive_media_pair(&no_direct_urls), None);
        for hostile in [
            json!(null),
            json!([]),
            json!({}),
            json!({"streamingData": {"adaptiveFormats": "nope"}}),
            json!({"streamingData": {"adaptiveFormats": [null, 1, "x", {}]}}),
        ] {
            assert_eq!(pick_adaptive_media_pair(&hostile), None);
        }
    }

    #[test]
    fn player_clients_include_ios_producer_context() {
        let client = PLAYER_CLIENTS
            .iter()
            .find(|client| client.key == "IOS_PRODUCER")
            .expect("IOS_PRODUCER client");
        assert_eq!(client.client_name, "IOS_PRODUCER");
        assert_eq!(client.client_id, "92");
        let context = client_context(client);
        assert_eq!(context["osName"], "iPhone");
        assert_eq!(context["osVersion"], "18.3.2.22D82");
        assert_eq!(context["deviceModel"], "iPhone16,2");
        assert_eq!(context["deviceMake"], "Apple");
    }

    #[test]
    fn pick_video_format_ignores_audio_only_and_unmuxed() {
        let resp = json!({
            "streamingData": {
                "formats": [
                    {
                        "itag": 140,
                        "mimeType": "audio/mp4; codecs=\"mp4a.40.2\"",
                        "audioQuality": "AUDIO_QUALITY_MEDIUM",
                        "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/audio-only"
                    },
                    {
                        "itag": 137,
                        "mimeType": "video/mp4; codecs=\"avc1.640028\"",
                        "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/video-only"
                    },
                    {
                        "itag": 18,
                        "mimeType": "video/mp4; codecs=\"avc1.42001E, mp4a.40.2\"",
                        "audioQuality": "AUDIO_QUALITY_LOW",
                        "signatureCipher": "s=abc"
                    }
                ]
            }
        });
        assert_eq!(pick_video_format(&resp), None);
    }

    #[test]
    fn get_video_stream_rejects_empty_id() {
        let client = YouTubeMusic::anonymous();
        let err = client.get_video_stream("youtube:").unwrap_err().to_string();
        assert_eq!(err, "missing YouTube video id");
    }

    #[test]
    fn parse_content_range_total_accepts_only_byte_totals() {
        assert_eq!(parse_content_range_total("bytes 0-1/5678"), Some(5678));
        assert_eq!(parse_content_range_total("bytes 0-0/1"), Some(1));
        assert_eq!(parse_content_range_total("bytes 0-1/0"), Some(0));
        assert_eq!(parse_content_range_total("BYTES 0-1/42"), Some(42));
        assert_eq!(parse_content_range_total("  bytes 10-11/900  "), Some(900));
        for invalid in [
            "",
            "bytes 0-1",
            "bytes 0-1/*",
            "bytes */42",
            "bytes 0-1/12abc",
            "bytes a-b/42",
            "bytes -1-1/42",
            "octets 0-1/42",
            "bytes 0-1/42 extra",
            "bytes 0-1/42/5",
            "bytes 0-1/18446744073709551616",
        ] {
            assert_eq!(parse_content_range_total(invalid), None, "{invalid:?}");
        }
    }

    #[test]
    fn locate_ytdlp_prefers_env_then_exe_dir_then_path() {
        let env_path = PathBuf::from("env-yt-dlp");
        let exe_dir = PathBuf::from("exe-dir");
        let path_var = std::env::join_paths([
            PathBuf::from("first-dir"),
            PathBuf::from("second-dir"),
        ])
        .unwrap();
        let exe_candidate = exe_dir.join("yt-dlp");
        let first_candidate = PathBuf::from("first-dir").join("yt-dlp");
        let second_candidate = PathBuf::from("second-dir").join("yt-dlp");
        let available = |path: &Path| {
            path == env_path.as_path()
                || path == exe_candidate.as_path()
                || path == first_candidate.as_path()
                || path == second_candidate.as_path()
        };
        assert_eq!(
            locate_ytdlp_in(
                Some(env_path.as_path()),
                Some(exe_dir.as_path()),
                Some(path_var.as_os_str()),
                "yt-dlp",
                &available
            ),
            Some(env_path.clone())
        );
        assert_eq!(
            locate_ytdlp_in(
                None,
                Some(exe_dir.as_path()),
                Some(path_var.as_os_str()),
                "yt-dlp",
                &available
            ),
            Some(exe_candidate.clone())
        );
        let path_only = |path: &Path| {
            path == first_candidate.as_path() || path == second_candidate.as_path()
        };
        assert_eq!(
            locate_ytdlp_in(
                None,
                Some(exe_dir.as_path()),
                Some(path_var.as_os_str()),
                "yt-dlp",
                &path_only
            ),
            Some(first_candidate.clone())
        );
        assert_eq!(
            locate_ytdlp_in(
                None,
                None,
                Some(path_var.as_os_str()),
                "yt-dlp",
                &path_only
            ),
            Some(first_candidate)
        );
        assert_eq!(
            locate_ytdlp_in(Some(Path::new("   ")), None, None, "yt-dlp", |_| true),
            None
        );
        assert_eq!(
            locate_ytdlp_in(None, None, None, "yt-dlp", |_| false),
            None
        );
    }

    #[test]
    fn ytdlp_command_builds_expected_arguments_without_shell() {
        let command = ytdlp_command(Path::new("yt-dlp"), "abc123");
        assert_eq!(command.get_program().to_string_lossy(), "yt-dlp");
        let args: Vec<String> = command
            .get_args()
            .map(|arg| arg.to_string_lossy().into_owned())
            .collect();
        assert_eq!(
            args,
            vec![
                "-J",
                "--no-playlist",
                "--no-warnings",
                "-f",
                YTDLP_FORMAT_SELECTOR,
                "https://www.youtube.com/watch?v=abc123"
            ]
        );
        let removed: Vec<String> = command
            .get_envs()
            .filter_map(|(key, value)| value.is_none().then(|| key.to_string_lossy().into_owned()))
            .collect();
        for key in ["PYTHONHOME", "PYTHONPATH", "PYTHONSTARTUP", "VIRTUAL_ENV"] {
            assert!(
                removed.iter().any(|k| k == key),
                "missing env removal for {key}"
            );
        }
    }

    #[test]
    fn parse_ytdlp_json_validates_stream_fields() {
        let valid_url = "https://rr1---sn-4g5e6nsr.googlevideo.com/videoplayback?expire=1";
        let parsed = parse_ytdlp_json(
            &json!({
                "url": valid_url,
                "http_headers": {"User-Agent": "Mozilla/5.0 Test"},
                "available_at": 1_900_000_000
            })
            .to_string(),
        )
        .unwrap();
        assert_eq!(
            parsed,
            YtdlpStreamInfo {
                url: valid_url.to_string(),
                user_agent: "Mozilla/5.0 Test".to_string(),
                available_at: 1_900_000_000,
            }
        );

        let without_available_at = parse_ytdlp_json(
            &json!({
                "url": "https://googlevideo.com/videoplayback",
                "http_headers": {"User-Agent": "Mozilla/5.0 Test"}
            })
            .to_string(),
        )
        .unwrap();
        assert_eq!(without_available_at.available_at, 0);
        let zero_available_at = parse_ytdlp_json(
            &json!({
                "url": "https://googlevideo.com/videoplayback",
                "http_headers": {"User-Agent": "Mozilla/5.0 Test"},
                "available_at": 0
            })
            .to_string(),
        )
        .unwrap();
        assert_eq!(zero_available_at.available_at, 0);

        for invalid in [
            "not json",
            "",
            "{}",
            r#"{"http_headers":{"User-Agent":"UA"}}"#,
            r#"{"url":123,"http_headers":{"User-Agent":"UA"}}"#,
            r#"{"url":"https://googlevideo.com/x","http_headers":{}}"#,
            r#"{"url":"https://googlevideo.com/x","http_headers":{"User-Agent":42}}"#,
        ] {
            assert!(parse_ytdlp_json(invalid).is_err(), "{invalid}");
        }
        for url in [
            "",
            "   ",
            "http://rr1---sn-4g5e6nsr.googlevideo.com/videoplayback",
            "ftp://googlevideo.com/videoplayback",
            "https://evilgooglevideo.com/videoplayback",
            "https://googlevideo.com.evil.com/videoplayback",
            "https://evil.googlevideo.com.evil.com/videoplayback",
            "https://googlevideo.com@evil.com/videoplayback",
            "https://user:pass@rr1.googlevideo.com/videoplayback",
            "https://.googlevideo.com/videoplayback",
            "https://a..googlevideo.com/videoplayback",
            "https://rr1.googlevideo.com:abc/videoplayback",
            "https://rr1.googlevideo.com/videoplayback path",
            "https:///videoplayback",
            "https://evil.com\\.googlevideo.com/videoplayback",
            "https://169.254.169.254\\.googlevideo.com/latest/meta-data",
        ] {
            assert!(
                validate_ytdlp_stream_url(url).is_err(),
                "url must be rejected: {url:?}"
            );
        }
        for url in [
            "https://googlevideo.com/videoplayback",
            "https://rr1---sn-4g5e6nsr.googlevideo.com/videoplayback?expire=1",
            "https://RR1.GOOGLEVIDEO.COM/videoplayback",
            "https://rr1.googlevideo.com:443/videoplayback",
        ] {
            assert_eq!(
                validate_ytdlp_stream_url(url).unwrap(),
                url,
                "url must be accepted: {url:?}"
            );
        }
        for user_agent in [
            Value::Null,
            json!(""),
            json!("   "),
            json!(42),
            json!({"nested": true}),
            json!("UA\nInjected"),
        ] {
            let payload = json!({
                "url": valid_url,
                "http_headers": {"User-Agent": user_agent}
            });
            assert!(
                parse_ytdlp_json(&payload.to_string()).is_err(),
                "user agent must be rejected: {user_agent}"
            );
        }
        for available_at in [json!(-1), json!("1700000000"), json!(true), json!(null), json!({})] {
            let payload = json!({
                "url": valid_url,
                "http_headers": {"User-Agent": "UA"},
                "available_at": available_at
            });
            assert!(
                parse_ytdlp_json(&payload.to_string()).is_err(),
                "available_at must be rejected: {available_at}"
            );
        }
    }

    #[test]
    fn wait_and_probe_ytdlp_stream_caps_sleep_and_retries_probe_once() {
        use std::cell::{Cell, RefCell};

        let info = YtdlpStreamInfo {
            url: "https://rr1.googlevideo.com/videoplayback".to_string(),
            user_agent: "Mozilla/5.0 Test".to_string(),
            available_at: 100,
        };
        let now = Cell::new(0u64);
        let sleeps = RefCell::new(Vec::new());
        let probes = Cell::new(0);
        let result = wait_and_probe_ytdlp_stream(
            &info,
            || now.get(),
            |duration| {
                sleeps.borrow_mut().push(duration);
                now.set(now.get() + duration.as_secs());
            },
            |url, user_agent| -> Result<()> {
                assert_eq!(url, info.url.as_str());
                assert_eq!(user_agent, info.user_agent.as_str());
                probes.set(probes.get() + 1);
                if probes.get() == 1 {
                    bail!("stream not ready");
                }
                Ok(())
            },
        );
        assert!(result.is_ok());
        assert_eq!(
            *sleeps.borrow(),
            vec![Duration::from_secs(15), Duration::from_secs(15)]
        );
        assert_eq!(probes.get(), 2);

        let now = Cell::new(0u64);
        let sleeps = RefCell::new(Vec::new());
        let probes = Cell::new(0);
        let result = wait_and_probe_ytdlp_stream(
            &info,
            || now.get(),
            |duration| {
                sleeps.borrow_mut().push(duration);
                now.set(now.get() + duration.as_secs());
            },
            |_, _| -> Result<()> {
                probes.set(probes.get() + 1);
                bail!("still blocked");
            },
        );
        assert!(result.is_err());
        assert_eq!(
            *sleeps.borrow(),
            vec![Duration::from_secs(15), Duration::from_secs(15)]
        );
        assert_eq!(probes.get(), 2);

        let short_info = YtdlpStreamInfo {
            available_at: 10,
            ..info.clone()
        };
        let now = Cell::new(0u64);
        let sleeps = RefCell::new(Vec::new());
        let probes = Cell::new(0);
        let result = wait_and_probe_ytdlp_stream(
            &short_info,
            || now.get(),
            |duration| {
                sleeps.borrow_mut().push(duration);
                now.set(now.get() + duration.as_secs());
            },
            |_, _| -> Result<()> {
                probes.set(probes.get() + 1);
                bail!("not ready");
            },
        );
        assert!(result.is_err());
        assert_eq!(*sleeps.borrow(), vec![Duration::from_secs(10)]);
        assert_eq!(probes.get(), 1);

        let sleeps = RefCell::new(Vec::new());
        let probes = Cell::new(0);
        let result = wait_and_probe_ytdlp_stream(
            &YtdlpStreamInfo {
                available_at: 5,
                ..info
            },
            || 10,
            |duration| sleeps.borrow_mut().push(duration),
            |_, _| -> Result<()> {
                probes.set(probes.get() + 1);
                Ok(())
            },
        );
        assert!(result.is_ok());
        assert!(sleeps.borrow().is_empty());
        assert_eq!(probes.get(), 1);
    }

    #[test]
    fn get_video_stream_falls_back_to_innertube_and_does_not_persist_failed_clients() {
        use std::cell::Cell;

        let client = YouTubeMusic::anonymous();
        let inner_called = Cell::new(false);
        let result = client.get_video_stream_with_resolvers(
            "youtube:abc123",
            |video_id| -> Result<crate::TrackStream> {
                assert_eq!(video_id, "abc123");
                Err(anyhow!("yt-dlp stream start probe returned HTTP 403"))
            },
            |video_id| -> Result<crate::TrackStream> {
                assert_eq!(video_id, "abc123");
                inner_called.set(true);
                Err(anyhow!(
                    "No YouTube playback client returned a playable video stream"
                ))
            },
        );
        let error = result.unwrap_err().to_string();
        assert!(inner_called.get());
        assert!(error.contains("install yt-dlp"), "{error}");
        assert!(error.contains(YTDLP_ENV_VAR), "{error}");
        assert!(error.contains("place yt-dlp beside the executable"), "{error}");
        assert!(
            error.contains("No YouTube playback client returned a playable video stream"),
            "{error}"
        );
        assert!(error.contains("start probe returned HTTP 403"), "{error}");
        assert_eq!(client.auth.snapshot().youtube_preferred_client, None);

        let result = client.get_video_stream_with_resolvers(
            "youtube:abc123",
            |_| -> Result<crate::TrackStream> { Err(anyhow!("yt-dlp URL probe failed")) },
            |_| -> Result<crate::TrackStream> { Err(anyhow!("InnerTube failed")) },
        );
        assert!(result.is_err());
        assert_eq!(client.auth.snapshot().youtube_preferred_client, None);

        let client = YouTubeMusic::anonymous();
        client
            .auth
            .update(|state| state.youtube_preferred_client = Some("IOS".to_string()));
        let result = client.get_video_stream_with_resolvers(
            "youtube:abc123",
            |_| -> Result<crate::TrackStream> { Err(anyhow!("yt-dlp URL probe failed")) },
            |_| -> Result<crate::TrackStream> { Err(anyhow!("InnerTube failed")) },
        );
        assert!(result.is_err());
        assert_eq!(
            client.auth.snapshot().youtube_preferred_client.as_deref(),
            Some("IOS")
        );

        let ytdlp_stream = crate::TrackStream {
            url: "https://rr1.googlevideo.com/ytdlp".to_string(),
            user_agent: Some("Mozilla/5.0 Test".to_string()),
            referer: Some(YOUTUBE_REFERER.to_string()),
        };
        let inner_called = Cell::new(false);
        let result = resolve_video_stream_with_fallback(
            "abc123",
            |_| -> Result<crate::TrackStream> { Ok(ytdlp_stream.clone()) },
            |_| -> Result<crate::TrackStream> {
                inner_called.set(true);
                Err(anyhow!("InnerTube must not be called"))
            },
        );
        assert_eq!(result.unwrap().url, ytdlp_stream.url);
        assert!(!inner_called.get());

        let inner_stream = crate::TrackStream {
            url: "https://rr1.googlevideo.com/innertube".to_string(),
            user_agent: Some("Mozilla/5.0 InnerTube".to_string()),
            referer: Some(YOUTUBE_REFERER.to_string()),
        };
        let result = resolve_video_stream_with_fallback(
            "abc123",
            |_| -> Result<crate::TrackStream> { Err(anyhow!("yt-dlp unavailable")) },
            |_| -> Result<crate::TrackStream> { Ok(inner_stream.clone()) },
        );
        assert_eq!(result.unwrap().url, inner_stream.url);
    }

    #[cfg(unix)]
    fn ytdlp_test_dir(label: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "divine-ytdlp-{label}-{}-{}",
            std::process::id(),
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0)
        ));
        std::fs::create_dir_all(&dir).expect("create yt-dlp test dir");
        dir
    }

    #[cfg(unix)]
    fn write_ytdlp_test_script(dir: &Path, body: &str) -> PathBuf {
        use std::os::unix::fs::PermissionsExt;

        let path = dir.join("fake-yt-dlp");
        std::fs::write(&path, format!("#!/bin/sh\n{body}\n")).expect("write fake yt-dlp");
        let mut permissions = std::fs::metadata(&path)
            .expect("fake yt-dlp metadata")
            .permissions();
        permissions.set_mode(0o755);
        std::fs::set_permissions(&path, permissions).expect("chmod fake yt-dlp");
        path
    }

    #[cfg(unix)]
    #[test]
    fn run_ytdlp_json_handles_script_success_malformed_output_and_nonzero_exit() {
        let dir = ytdlp_test_dir("success");
        let script = write_ytdlp_test_script(
            &dir,
            r#"printf '%s' '{"url":"https://rr1.googlevideo.com/videoplayback","http_headers":{"User-Agent":"Mozilla/5.0 Test"},"available_at":12}'"#,
        );
        let info = run_ytdlp_json_with_timeout(&script, "abc", Duration::from_secs(5)).unwrap();
        assert_eq!(info.url, "https://rr1.googlevideo.com/videoplayback");
        assert_eq!(info.available_at, 12);
        let _ = std::fs::remove_dir_all(&dir);

        let dir = ytdlp_test_dir("malformed");
        let script = write_ytdlp_test_script(&dir, "printf '%s' 'not json'");
        let error = run_ytdlp_json_with_timeout(&script, "abc", Duration::from_secs(5))
            .unwrap_err()
            .to_string();
        assert!(error.contains("not valid JSON"), "{error}");
        let _ = std::fs::remove_dir_all(&dir);

        let dir = ytdlp_test_dir("nonzero");
        let script = write_ytdlp_test_script(&dir, "echo 'yt-dlp exploded' >&2\nexit 3");
        let error = run_ytdlp_json_with_timeout(&script, "abc", Duration::from_secs(5))
            .unwrap_err()
            .to_string();
        assert!(error.contains("exited with status"), "{error}");
        assert!(error.contains("yt-dlp exploded"), "{error}");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[cfg(unix)]
    #[test]
    fn run_ytdlp_json_kills_child_on_timeout() {
        let dir = ytdlp_test_dir("timeout");
        let script = write_ytdlp_test_script(&dir, "exec sleep 5");
        let started = Instant::now();
        let error = run_ytdlp_json_with_timeout(&script, "abc", Duration::from_millis(150))
            .unwrap_err()
            .to_string();
        assert!(error.contains("timed out"), "{error}");
        assert!(
            started.elapsed() < Duration::from_secs(3),
            "timeout did not bound wait: {:?}",
            started.elapsed()
        );
        let _ = std::fs::remove_dir_all(&dir);
    }
}
