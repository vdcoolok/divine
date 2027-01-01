//! Persistent provider authentication state (cookies, tokens, profile).

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

pub const YOUTUBE_LOGIN_COOKIE_NAMES: [&str; 3] =
    ["SAPISID", "__Secure-3PAPISID", "__Secure-1PAPISID"];

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct AuthState {
    pub youtube_cookies: Option<String>,
    pub youtube_visitor_data: Option<String>,
    pub youtube_data_sync_id: Option<String>,
    pub youtube_auth_user: Option<u32>,
    pub youtube_account_name: Option<String>,
    pub youtube_account_email: Option<String>,
    pub youtube_account_channel_handle: Option<String>,
    pub youtube_account_thumbnail: Option<String>,
    pub youtube_preferred_client: Option<String>,

    pub supabase_user_id: Option<String>,
    pub supabase_email: Option<String>,
    pub supabase_username: Option<String>,
    pub supabase_account_name: Option<String>,
    pub supabase_account_thumbnail: Option<String>,
    pub supabase_access_token: Option<String>,
    pub supabase_refresh_token: Option<String>,
    pub supabase_token_expires_at: Option<i64>,

    pub spotify_sp_dc: Option<String>,
    pub spotify_sp_key: Option<String>,
    pub spotify_access_token: Option<String>,
    pub spotify_token_expires_at: Option<i64>,
    pub spotify_client_id: Option<String>,
    pub spotify_account_name: Option<String>,
    pub spotify_account_thumbnail: Option<String>,
    pub spotify_account_id: Option<String>,

    pub apple_music_user_token: Option<String>,
    pub apple_music_developer_token: Option<String>,
    pub apple_music_storefront: Option<String>,
    pub apple_music_account_name: Option<String>,
}

impl AuthState {
    /// YouTube cookie auth is active when a complete login cookie set is
    /// stored along with the resolved account data sync id.
    pub fn youtube_connected(&self) -> bool {
        let has_cookie = self
            .youtube_cookies
            .as_deref()
            .map(|v| has_complete_youtube_login_cookies(Some(v)))
            .unwrap_or(false);
        let has_sync = self
            .youtube_data_sync_id
            .as_deref()
            .map(|v| normalize_auth_value(Some(v)).is_some())
            .unwrap_or(false);
        has_cookie && has_sync
    }

    pub fn google_connected(&self) -> bool {
        self.youtube_connected()
    }

    pub fn youtube_display_name(&self) -> Option<String> {
        for candidate in [
            &self.youtube_account_name,
            &self.youtube_account_email,
        ] {
            if let Some(value) = candidate.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                return Some(value.to_string());
            }
        }
        None
    }

    pub fn supabase_display_name(&self) -> Option<String> {
        for candidate in [
            &self.supabase_username,
            &self.supabase_account_name,
            &self.supabase_email,
        ] {
            if let Some(value) = candidate.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                return Some(value.to_string());
            }
        }
        None
    }

    pub fn clear_google_legacy(&mut self) {
        self.youtube_cookies = None;
        self.youtube_visitor_data = None;
        self.youtube_data_sync_id = None;
        self.youtube_auth_user = None;
        self.youtube_account_name = None;
        self.youtube_account_email = None;
        self.youtube_account_channel_handle = None;
        self.youtube_account_thumbnail = None;
    }

    pub fn clear_supabase(&mut self) {
        self.supabase_user_id = None;
        self.supabase_email = None;
        self.supabase_username = None;
        self.supabase_account_name = None;
        self.supabase_account_thumbnail = None;
        self.supabase_access_token = None;
        self.supabase_refresh_token = None;
        self.supabase_token_expires_at = None;
    }

    pub fn spotify_connected(&self) -> bool {
        self.spotify_sp_dc.as_deref().map(|s| !s.is_empty()).unwrap_or(false)
    }

    pub fn apple_music_connected(&self) -> bool {
        self.apple_music_user_token
            .as_deref()
            .map(|s| !s.trim().is_empty())
            .unwrap_or(false)
    }

    pub fn clear_apple_music(&mut self) {
        self.apple_music_user_token = None;
        self.apple_music_developer_token = None;
        self.apple_music_storefront = None;
        self.apple_music_account_name = None;
    }

    /// Normalized view used by the YouTube client. Mirrors PlaybackAuthState.normalized().
    pub fn youtube_auth_context(&self) -> YouTubeAuthContext {
        YouTubeAuthContext {
            cookie: normalize_auth_value(self.youtube_cookies.as_deref()),
            visitor_data: normalize_auth_value(self.youtube_visitor_data.as_deref()),
            data_sync_id: normalize_data_sync_id(self.youtube_data_sync_id.as_deref()),
            auth_user: self.youtube_auth_user,
        }
    }
}

/// Normalized cookie/context values used for authenticated InnerTube calls.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct YouTubeAuthContext {
    pub cookie: Option<String>,
    pub visitor_data: Option<String>,
    pub data_sync_id: Option<String>,
    pub auth_user: Option<u32>,
}

impl YouTubeAuthContext {
    pub fn has_login_cookie(&self) -> bool {
        self.cookie
            .as_deref()
            .map(|v| has_youtube_login_cookie(Some(v)))
            .unwrap_or(false)
    }

    pub fn has_playback_login_context(&self) -> bool {
        self.has_login_cookie() && normalize_auth_value(self.data_sync_id.as_deref()).is_some()
    }

    pub fn delegated_session_id(&self) -> Option<String> {
        delegated_session_id_or_none(self.data_sync_id.as_deref())
    }
}

pub fn normalize_auth_value(value: Option<&str>) -> Option<String> {
    let trimmed = value?.trim();
    if trimmed.is_empty() || trimmed.eq_ignore_ascii_case("null") {
        None
    } else {
        Some(trimmed.to_string())
    }
}

pub fn decode_percent_escapes(input: &str) -> String {
    if !input.contains('%') {
        return input.to_string();
    }
    let bytes = input.as_bytes();
    let mut out = String::with_capacity(input.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(high), Some(low)) = (hex_digit(bytes[i + 1]), hex_digit(bytes[i + 2])) {
                out.push((((high << 4) | low) as u8) as char);
                i += 3;
                continue;
            }
        }
        // Copy a full UTF-8 char so multibyte input stays intact.
        let ch = input[i..].chars().next().unwrap_or('\u{FFFD}');
        out.push(ch);
        i += ch.len_utf8();
    }
    out
}

fn hex_digit(byte: u8) -> Option<u8> {
    match byte {
        b'0'..=b'9' => Some(byte - b'0'),
        b'a'..=b'f' => Some(byte - b'a' + 10),
        b'A'..=b'F' => Some(byte - b'A' + 10),
        _ => None,
    }
}

pub fn normalize_data_sync_id(value: Option<&str>) -> Option<String> {
    let normalized = decode_percent_escapes(normalize_auth_value(value)?.as_str());
    let Some(sep) = normalized.find("||") else {
        return Some(normalized);
    };
    let delegated = normalized[..sep].trim();
    let user = normalized[sep + 2..].trim();
    if delegated.is_empty() {
        if user.is_empty() { None } else { Some(user.to_string()) }
    } else if user.is_empty() {
        Some(delegated.to_string())
    } else {
        Some(format!("{delegated}||{user}"))
    }
}

pub fn delegated_session_id_or_none(value: Option<&str>) -> Option<String> {
    let value = normalize_auth_value(value)?;
    let sep = value.find("||")?;
    if sep == 0 || sep + 2 >= value.len() {
        return None;
    }
    let delegated = value[..sep].trim();
    if delegated.is_empty() { None } else { Some(delegated.to_string()) }
}

pub fn parse_cookie_string(cookie: Option<&str>) -> HashMap<String, String> {
    let mut out = HashMap::new();
    let Some(cookie) = cookie else {
        return out;
    };
    for part in cookie.split(';') {
        let part = part.trim();
        if part.is_empty() {
            continue;
        }
        let Some(idx) = part.find('=') else {
            continue;
        };
        let key = part[..idx].trim();
        if key.is_empty() {
            continue;
        }
        out.insert(key.to_string(), part[idx + 1..].trim().to_string());
    }
    out
}

pub fn youtube_login_cookie_value(cookie: Option<&str>) -> Option<String> {
    let map = parse_cookie_string(cookie);
    YOUTUBE_LOGIN_COOKIE_NAMES.iter().find_map(|name| {
        map.get(*name)
            .filter(|v| !v.trim().is_empty())
            .map(|v| v.clone())
    })
}

pub fn has_youtube_login_cookie(cookie: Option<&str>) -> bool {
    youtube_login_cookie_value(cookie).is_some()
}

pub fn has_complete_youtube_login_cookies(cookie: Option<&str>) -> bool {
    let map = parse_cookie_string(cookie);
    let login_info = map
        .get("LOGIN_INFO")
        .map(|v| !v.trim().is_empty())
        .unwrap_or(false);
    if !login_info {
        return false;
    }
    YOUTUBE_LOGIN_COOKIE_NAMES.iter().any(|name| {
        map.get(*name)
            .map(|v| !v.trim().is_empty())
            .unwrap_or(false)
    })
}

/// Thread-safe auth store persisted as JSON next to the database.
#[derive(Debug)]
pub struct AuthStore {
    path: PathBuf,
    state: Mutex<AuthState>,
}

impl AuthStore {
    pub fn open(path: PathBuf) -> Self {
        let state = fs::read_to_string(&path)
            .ok()
            .and_then(|raw| serde_json::from_str::<AuthState>(&raw).ok())
            .unwrap_or_default();
        Self {
            path,
            state: Mutex::new(state),
        }
    }

    /// In-memory auth store that never persists to disk.
    pub fn memory() -> Self {
        Self {
            path: PathBuf::new(),
            state: Mutex::new(AuthState::default()),
        }
    }

    pub fn snapshot(&self) -> AuthState {
        self.state.lock().map(|g| g.clone()).unwrap_or_default()
    }

    pub fn update<F: FnOnce(&mut AuthState)>(&self, f: F) -> AuthState {
        let next = {
            let mut guard = self.state.lock().unwrap_or_else(|e| e.into_inner());
            f(&mut guard);
            guard.clone()
        };
        if !self.path.as_os_str().is_empty() {
            let _ = save_json(&self.path, &next);
        }
        next
    }

    pub fn clear(&self) -> AuthState {
        self.update(|s| *s = AuthState::default())
    }

    pub fn path(&self) -> &Path {
        &self.path
    }
}

pub fn save_json<T: Serialize>(path: &Path, value: &T) -> std::io::Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let tmp = path.with_extension("json.tmp");
    let data = serde_json::to_vec_pretty(value)
        .map_err(|e| std::io::Error::new(std::io::ErrorKind::InvalidData, e))?;
    fs::write(&tmp, data)?;
    fs::rename(&tmp, path)?;
    Ok(())
}

pub fn load_json<T: for<'de> Deserialize<'de> + Default>(path: &Path) -> T {
    fs::read_to_string(path)
        .ok()
        .and_then(|raw| serde_json::from_str::<T>(&raw).ok())
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_auth_values() {
        assert_eq!(normalize_auth_value(Some("  abc  ")).as_deref(), Some("abc"));
        assert_eq!(normalize_auth_value(Some("NULL")), None);
        assert_eq!(normalize_auth_value(Some("   ")), None);
    }

    #[test]
    fn normalizes_data_sync_id_variants() {
        assert_eq!(
            normalize_data_sync_id(Some("del%7C%7Cuser")).as_deref(),
            Some("del||user")
        );
        assert_eq!(
            normalize_data_sync_id(Some("del||user")).as_deref(),
            Some("del||user")
        );
        assert_eq!(normalize_data_sync_id(Some("||user")).as_deref(), Some("user"));
        assert_eq!(normalize_data_sync_id(Some("del||")).as_deref(), Some("del"));
        assert_eq!(normalize_data_sync_id(Some("solo")).as_deref(), Some("solo"));
        assert_eq!(delegated_session_id_or_none(Some("del||user")).as_deref(), Some("del"));
        assert_eq!(delegated_session_id_or_none(Some("||user")), None);
        assert_eq!(delegated_session_id_or_none(Some("solo")), None);
    }

    #[test]
    fn validates_cookie_sets() {
        assert!(has_youtube_login_cookie(Some("SAPISID=abc")));
        assert!(!has_youtube_login_cookie(Some("LOGIN_INFO=x")));
        assert!(has_complete_youtube_login_cookies(Some(
            "LOGIN_INFO=x; SAPISID=abc"
        )));
        assert!(!has_complete_youtube_login_cookies(Some("SAPISID=abc")));
        assert!(!has_complete_youtube_login_cookies(Some("LOGIN_INFO=x")));
        assert!(!has_complete_youtube_login_cookies(Some("LOGIN_INFO=; SAPISID=abc")));
    }
}
