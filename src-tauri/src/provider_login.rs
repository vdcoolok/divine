use serde::Serialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use tauri::{AppHandle, Manager, Url};
#[cfg(any(target_os = "linux", target_os = "windows"))]
use std::collections::BTreeMap;
#[cfg(any(target_os = "linux", target_os = "windows"))]
use std::sync::{Arc, Mutex, OnceLock};
#[cfg(any(target_os = "linux", target_os = "windows"))]
use std::time::{Duration, Instant};
#[cfg(any(target_os = "linux", target_os = "windows"))]
use divine_core::auth::{AuthState, AuthStore};
#[cfg(any(target_os = "linux", target_os = "windows"))]
use divine_providers::applemusic::AppleMusic;
#[cfg(any(target_os = "linux", target_os = "windows"))]
use divine_providers::spotify::Spotify;
#[cfg(any(target_os = "linux", target_os = "windows"))]
use divine_providers::youtube_music::YouTubeMusic;
#[cfg(any(target_os = "linux", target_os = "windows"))]
use sha2::{Digest, Sha256};
#[cfg(not(any(target_os = "linux", target_os = "windows")))]
use tauri::{WebviewUrl, WebviewWindow, WebviewWindowBuilder};

const AUTH_WINDOW: &str = "provider-auth";
#[cfg(not(any(target_os = "linux", target_os = "windows")))]
const AUTH_WINDOW_TITLE: &str = "Sign in to Divine";
const GOOGLE_AUTH_URL: &str =
    "https://accounts.google.com/AccountChooser?continue=https%3A%2F%2Fmusic.youtube.com";
const SPOTIFY_AUTH_URL: &str =
    "https://accounts.spotify.com/login?continue=https%3A%2F%2Fopen.spotify.com%2F";
const APPLE_MUSIC_AUTH_URL: &str = "https://music.apple.com/library/all-playlists";

#[cfg(not(any(target_os = "linux", target_os = "windows")))]
const GOOGLE_COOKIE_URLS: [&str; 3] = [
    "https://music.youtube.com",
    "https://www.youtube.com",
    "https://youtube.com",
];

#[cfg(not(any(target_os = "linux", target_os = "windows")))]
const SPOTIFY_COOKIE_URLS: [&str; 2] = [
    "https://open.spotify.com",
    "https://accounts.spotify.com",
];

#[cfg(not(any(target_os = "linux", target_os = "windows")))]
const APPLE_MUSIC_COOKIE_URLS: [&str; 3] = [
    "https://music.apple.com",
    "https://amp-api.music.apple.com",
    "https://apple.com",
];

const YOUTUBE_LOGIN_COOKIE_NAMES: [&str; 3] =
    ["SAPISID", "__Secure-3PAPISID", "__Secure-1PAPISID"];

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ProviderLoginAccount {
    name: String,
    email: Option<String>,
    thumbnail: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct ProviderLoginPoll {
    payload: Option<Value>,
    done: bool,
    error: Option<String>,
    account: Option<ProviderLoginAccount>,
}

fn provider_url(provider: &str) -> Result<Url, String> {
    let raw = match provider {
        "google" => GOOGLE_AUTH_URL,
        "spotify" => SPOTIFY_AUTH_URL,
        "apple_music" | "apple" => APPLE_MUSIC_AUTH_URL,
        _ => return Err(format!("unknown sign-in provider: {provider}")),
    };
    raw.parse::<Url>().map_err(|e| e.to_string())
}

#[cfg(not(any(target_os = "linux", target_os = "windows")))]
fn collect_cookies(window: &WebviewWindow, urls: &[&str]) -> Vec<(String, String)> {
    let mut values: HashMap<String, String> = HashMap::new();
    let mut order: Vec<String> = Vec::new();
    for url in urls {
        let Ok(parsed) = Url::parse(url) else {
            continue;
        };
        let Ok(cookies) = window.cookies_for_url(parsed) else {
            continue;
        };
        for cookie in cookies {
            let name = cookie.name().to_string();
            let value = cookie.value().to_string();
            if name.is_empty() || value.is_empty() {
                continue;
            }
            if !values.contains_key(&name) {
                order.push(name.clone());
            }
            values.insert(name, value);
        }
    }
    order
        .into_iter()
        .filter_map(|name| values.remove(&name).map(|value| (name, value)))
        .collect()
}

#[cfg(not(any(target_os = "linux", target_os = "windows")))]
fn google_payload(window: &WebviewWindow) -> Option<Value> {
    let cookies = collect_cookies(window, &GOOGLE_COOKIE_URLS);
    google_payload_from_cookies(&cookies)
}

pub(crate) fn google_payload_from_cookies(cookies: &[(String, String)]) -> Option<Value> {
    let map: HashMap<&str, &str> = cookies
        .iter()
        .map(|(name, value)| (name.as_str(), value.as_str()))
        .collect();
    let has_login_info = map
        .get("LOGIN_INFO")
        .map(|value| !value.trim().is_empty())
        .unwrap_or(false);
    let has_login_cookie = YOUTUBE_LOGIN_COOKIE_NAMES
        .iter()
        .any(|name| map.get(name).map(|value| !value.trim().is_empty()).unwrap_or(false));
    if !has_login_info || !has_login_cookie {
        return None;
    }
    let cookie = cookies
        .iter()
        .map(|(name, value)| format!("{name}={value}"))
        .collect::<Vec<_>>()
        .join("; ");
    Some(json!({
        "provider": "google",
        "cookie": cookie,
        "visitorData": null,
        "dataSyncId": null,
    }))
}

#[cfg(not(any(target_os = "linux", target_os = "windows")))]
fn spotify_payload(window: &WebviewWindow) -> Option<Value> {
    let cookies = collect_cookies(window, &SPOTIFY_COOKIE_URLS);
    spotify_payload_from_cookies(&cookies)
}

pub(crate) fn spotify_payload_from_cookies(cookies: &[(String, String)]) -> Option<Value> {
    let map: HashMap<&str, &str> = cookies
        .iter()
        .map(|(name, value)| (name.as_str(), value.as_str()))
        .collect();
    let sp_dc = map
        .get("sp_dc")
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())?;
    let sp_key = map
        .get("sp_key")
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty());
    Some(json!({
        "provider": "spotify",
        "spDc": sp_dc,
        "spKey": sp_key,
    }))
}

#[cfg(not(any(target_os = "linux", target_os = "windows")))]
fn apple_music_payload(window: &WebviewWindow) -> Option<Value> {
    let cookies = collect_cookies(window, &APPLE_MUSIC_COOKIE_URLS);
    apple_music_payload_from_cookies(&cookies)
}

pub(crate) fn apple_music_payload_from_cookies(cookies: &[(String, String)]) -> Option<Value> {
    let token = cookies
        .iter()
        .find(|(name, _)| name.eq_ignore_ascii_case("media-user-token"))
        .map(|(_, value)| value.trim().to_string())
        .filter(|value| value.len() >= 20)?;
    Some(json!({
        "provider": "apple_music",
        "userToken": token,
    }))
}

// Window creation and `cookies_for_url` marshal onto the main thread and wait.
// A synchronous command runs inside the IPC handler itself, which on Windows is
// the WebView2 UI thread, so blocking there freezes the window (it paints white).
// Keep these commands async so Tauri runs them on its worker pool instead.
#[tauri::command]
pub async fn open_provider_login(provider: String, app: AppHandle) -> Result<(), String> {
    let url = provider_url(&provider)?;
    if let Some(existing) = app.get_webview_window(AUTH_WINDOW) {
        let _ = existing.close();
    }
    #[cfg(any(target_os = "linux", target_os = "windows"))]
    {
        let _ = &app;
        if provider == "google" {
            let baseline = google_baseline_fingerprint();
            begin_login_watch(&provider, baseline);
        } else {
            reset_login_watch(&provider);
        }
        crate::logging::push(
            "info",
            "auth",
            format!("Opening {provider} sign-in in the default browser"),
        );
        return open::that_detached(url.as_str()).map_err(|e| {
            crate::logging::push(
                "error",
                "auth",
                format!("Could not open the default browser for {provider} sign-in: {e}"),
            );
            format!("Could not open your browser: {e}")
        });
    }
    #[cfg(not(any(target_os = "linux", target_os = "windows")))]
    {
        crate::logging::push("info", "auth", format!("Opening {provider} sign-in window"));
        let builder = WebviewWindowBuilder::new(&app, AUTH_WINDOW, WebviewUrl::External(url))
            .title(AUTH_WINDOW_TITLE)
            .inner_size(520.0, 760.0);
        #[cfg(not(any(target_os = "android", target_os = "ios")))]
        let builder = builder.center();
        builder.build().map_err(|e| {
            crate::logging::push(
                "error",
                "auth",
                format!("Could not open {provider} sign-in window: {e}"),
            );
            e.to_string()
        })?;
        Ok(())
    }
}

#[tauri::command]
pub async fn poll_provider_login(provider: String, app: AppHandle) -> Result<ProviderLoginPoll, String> {
    #[cfg(any(target_os = "linux", target_os = "windows"))]
    {
        let _ = &app;
        if provider != "google"
            && provider != "spotify"
            && provider != "apple_music"
            && provider != "apple"
        {
            return Err(format!("unknown sign-in provider: {provider}"));
        }
        return tauri::async_runtime::spawn_blocking(move || poll_browser_provider(&provider))
            .await
            .map_err(|e| format!("sign-in poll failed: {e}"))?;
    }
    #[cfg(not(any(target_os = "linux", target_os = "windows")))]
    {
        let Some(window) = app.get_webview_window(AUTH_WINDOW) else {
            return Ok(ProviderLoginPoll {
                payload: None,
                done: true,
                error: None,
                account: None,
            });
        };
        let payload = match provider.as_str() {
            "google" => google_payload(&window),
            "spotify" => spotify_payload(&window),
            "apple_music" | "apple" => apple_music_payload(&window),
            _ => return Err(format!("unknown sign-in provider: {provider}")),
        };
        if let Some(payload) = payload {
            crate::logging::push("info", "auth", format!("{provider} sign-in cookies captured"));
            let _ = window.close();
            return Ok(ProviderLoginPoll {
                payload: Some(payload),
                done: true,
                error: None,
                account: None,
            });
        }
        let still_open = app.get_webview_window(AUTH_WINDOW).is_some();
        Ok(ProviderLoginPoll {
            payload: None,
            done: !still_open,
            error: None,
            account: None,
        })
    }
}

#[cfg(any(target_os = "linux", target_os = "windows"))]
const VALIDATION_RETRY: Duration = Duration::from_secs(5);
#[cfg(any(target_os = "linux", target_os = "windows"))]
const APP_BOUND_ERROR: &str = "Your browser protects its cookies with App-Bound Encryption, so Divine cannot read the sign-in session. Sign in with Firefox, then try again.";
#[cfg(any(target_os = "linux", target_os = "windows"))]
const UNREADABLE_AUTH_ERROR: &str = "Divine found browser sign-in cookies but could not decrypt them. Unlock your system keyring and try again, or sign in with Firefox.";

#[cfg(any(target_os = "linux", target_os = "windows"))]
#[derive(Default)]
struct LoginWatch {
    baseline: Option<String>,
    approved_baseline: bool,
    baseline_prompted: bool,
    fingerprint: Option<String>,
    valid: bool,
    checked_at: Option<Instant>,
    account_fingerprint: Option<String>,
    account: Option<ProviderLoginAccount>,
}

#[cfg(any(target_os = "linux", target_os = "windows"))]
#[derive(Debug, PartialEq, Eq)]
enum WatchStep {
    Validate,
    Cached(bool),
}

#[cfg(any(target_os = "linux", target_os = "windows"))]
impl LoginWatch {
    fn new(baseline: Option<String>) -> Self {
        Self {
            baseline,
            ..Default::default()
        }
    }

    fn step(&self, fingerprint: &str, now: Instant, retry_after: Duration) -> WatchStep {
        if self.fingerprint.as_deref() == Some(fingerprint) {
            if self.valid {
                return WatchStep::Cached(true);
            }
            if let Some(checked) = self.checked_at {
                if now.saturating_duration_since(checked) < retry_after {
                    return WatchStep::Cached(false);
                }
            }
        }
        WatchStep::Validate
    }

    fn record(
        &mut self,
        fingerprint: String,
        valid: bool,
        now: Instant,
        account: Option<ProviderLoginAccount>,
    ) -> bool {
        let changed =
            self.fingerprint.as_deref() != Some(fingerprint.as_str()) || self.valid != valid;
        self.fingerprint = Some(fingerprint.clone());
        self.valid = valid;
        self.checked_at = Some(now);
        self.account_fingerprint = if valid { Some(fingerprint) } else { None };
        self.account = if valid { account } else { None };
        changed
    }

    fn baseline_matches(&self, fingerprint: &str) -> bool {
        self.baseline.as_deref() == Some(fingerprint) && !self.approved_baseline
    }

    fn confirm(&mut self) -> Result<(), String> {
        if self.account.is_none() {
            return Err("The signed-in account is not ready yet.".to_string());
        }
        self.approved_baseline = true;
        Ok(())
    }
}

#[cfg(any(target_os = "linux", target_os = "windows"))]
fn login_watches() -> &'static Mutex<HashMap<String, LoginWatch>> {
    static WATCHES: OnceLock<Mutex<HashMap<String, LoginWatch>>> = OnceLock::new();
    WATCHES.get_or_init(|| Mutex::new(HashMap::new()))
}

#[cfg(any(target_os = "linux", target_os = "windows"))]
fn reset_login_watch(provider: &str) {
    let mut watches = login_watches().lock().unwrap_or_else(|e| e.into_inner());
    watches.remove(provider);
}

#[cfg(any(target_os = "linux", target_os = "windows"))]
fn begin_login_watch(provider: &str, baseline: Option<String>) {
    let mut watches = login_watches().lock().unwrap_or_else(|e| e.into_inner());
    watches.insert(provider.to_string(), LoginWatch::new(baseline));
}

#[cfg(any(target_os = "linux", target_os = "windows"))]
fn google_baseline_fingerprint() -> Option<String> {
    let status = crate::browser_cookies::provider_payload_status("google");
    status
        .payload
        .as_ref()
        .map(|payload| auth_fingerprint("google", payload))
}

#[cfg(any(target_os = "linux", target_os = "windows"))]
fn login_watch_account(provider: &str, fingerprint: &str) -> Option<ProviderLoginAccount> {
    let watches = login_watches().lock().unwrap_or_else(|e| e.into_inner());
    let watch = watches.get(provider)?;
    if watch.account_fingerprint.as_deref() == Some(fingerprint) {
        watch.account.clone()
    } else {
        None
    }
}

#[cfg(any(target_os = "linux", target_os = "windows"))]
fn mark_baseline_prompted(provider: &str) -> bool {
    let mut watches = login_watches().lock().unwrap_or_else(|e| e.into_inner());
    let Some(watch) = watches.get_mut(provider) else {
        return false;
    };
    if watch.baseline_prompted {
        false
    } else {
        watch.baseline_prompted = true;
        true
    }
}

#[cfg(any(target_os = "linux", target_os = "windows"))]
fn auth_fingerprint(provider: &str, payload: &Value) -> String {
    let mut parts: BTreeMap<&str, &str> = BTreeMap::new();
    match provider {
        "google" => {
            if let Some(cookie) = payload.get("cookie").and_then(Value::as_str) {
                for part in cookie.split(';') {
                    if let Some((name, value)) = part.trim().split_once('=') {
                        let name = name.trim();
                        if crate::browser_cookies::is_primary_auth_cookie(name, provider) {
                            let value = value.trim();
                            if !value.is_empty() {
                                parts.insert(name, value);
                            }
                        }
                    }
                }
            }
        }
        "spotify" => {
            if let Some(value) = payload.get("spDc").and_then(Value::as_str) {
                parts.insert("sp_dc", value);
            }
            if let Some(value) = payload.get("spKey").and_then(Value::as_str) {
                parts.insert("sp_key", value);
            }
        }
        "apple_music" | "apple" => {
            if let Some(value) = payload.get("userToken").and_then(Value::as_str) {
                parts.insert("media-user-token", value);
            }
        }
        _ => {}
    }
    let mut hasher = Sha256::new();
    hasher.update(provider.as_bytes());
    if parts.is_empty() {
        hasher.update(serde_json::to_vec(payload).unwrap_or_default());
    } else {
        for (name, value) in parts {
            hasher.update(name.as_bytes());
            hasher.update(b"=");
            hasher.update(value.as_bytes());
            hasher.update(b";");
        }
    }
    hasher
        .finalize()
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

#[cfg(any(target_os = "linux", target_os = "windows"))]
fn validate_payload(
    provider: &str,
    payload: &Value,
) -> Result<Option<ProviderLoginAccount>, String> {
    match provider {
        "google" => {
            let cookie = payload
                .get("cookie")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|value| !value.is_empty())
                .ok_or_else(|| "missing Google cookie".to_string())?;
            let state = AuthState {
                youtube_cookies: Some(cookie.to_string()),
                ..Default::default()
            };
            let yt = YouTubeMusic::new(Arc::new(AuthStore::memory()));
            let account = yt.account_info_for(&state).map_err(|e| e.to_string())?;
            yt.account_data_sync_id_for(&state)
                .map_err(|e| e.to_string())?;
            Ok(Some(ProviderLoginAccount {
                name: account.name,
                email: account.email,
                thumbnail: account.thumbnail,
            }))
        }
        "spotify" => {
            let sp_dc = payload
                .get("spDc")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|value| !value.is_empty())
                .ok_or_else(|| "missing Spotify sp_dc".to_string())?;
            let state = AuthState {
                spotify_sp_dc: Some(sp_dc.to_string()),
                spotify_sp_key: payload
                    .get("spKey")
                    .and_then(Value::as_str)
                    .map(str::trim)
                    .filter(|value| !value.is_empty())
                    .map(str::to_string),
                ..Default::default()
            };
            let store = Arc::new(AuthStore::memory());
            store.update(|s| *s = state);
            Spotify::new(store)
                .me()
                .map(|_| None)
                .map_err(|e| e.to_string())
        }
        "apple_music" | "apple" => {
            let token = payload
                .get("userToken")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|value| !value.is_empty())
                .ok_or_else(|| "missing Apple Music token".to_string())?;
            let state = AuthState {
                apple_music_user_token: Some(token.to_string()),
                ..Default::default()
            };
            let store = Arc::new(AuthStore::memory());
            store.update(|s| *s = state);
            AppleMusic::new(store)
                .me()
                .map(|_| None)
                .map_err(|e| e.to_string())
        }
        _ => Err(format!("unknown sign-in provider: {provider}")),
    }
}

#[cfg(any(target_os = "linux", target_os = "windows"))]
fn check_payload(provider: &str, payload: &Value) -> bool {
    let fingerprint = auth_fingerprint(provider, payload);
    let now = Instant::now();
    let step = {
        let watches = login_watches().lock().unwrap_or_else(|e| e.into_inner());
        watches
            .get(provider)
            .map(|watch| watch.step(&fingerprint, now, VALIDATION_RETRY))
            .unwrap_or(WatchStep::Validate)
    };
    match step {
        WatchStep::Cached(valid) => valid,
        WatchStep::Validate => {
            let (valid, account) = match validate_payload(provider, payload) {
                Ok(account) => (true, account),
                Err(_) => (false, None),
            };
            let changed = {
                let mut watches = login_watches().lock().unwrap_or_else(|e| e.into_inner());
                watches
                    .entry(provider.to_string())
                    .or_default()
                    .record(fingerprint, valid, Instant::now(), account)
            };
            if changed {
                if valid {
                    crate::logging::push(
                        "info",
                        "auth",
                        format!("{provider} browser sign-in cookies verified"),
                    );
                } else {
                    crate::logging::push(
                        "info",
                        "auth",
                        format!("{provider} browser sign-in cookies not accepted yet; waiting"),
                    );
                }
            }
            valid
        }
    }
}

#[cfg(any(target_os = "linux", target_os = "windows"))]
fn poll_browser_provider(provider: &str) -> Result<ProviderLoginPoll, String> {
    let status = crate::browser_cookies::provider_payload_status(provider);
    if let Some(payload) = status.payload.as_ref() {
        let fingerprint = auth_fingerprint(provider, payload);
        let baseline_blocked = provider == "google" && {
            let watches = login_watches().lock().unwrap_or_else(|e| e.into_inner());
            watches
                .get(provider)
                .map(|watch| watch.baseline_matches(&fingerprint))
                .unwrap_or(false)
        };
        if baseline_blocked {
            if check_payload(provider, payload) {
                if let Some(account) = login_watch_account(provider, &fingerprint) {
                    if mark_baseline_prompted(provider) {
                        crate::logging::push(
                            "info",
                            "auth",
                            "google browser sign-in has an existing session; waiting for account confirmation",
                        );
                    }
                    return Ok(ProviderLoginPoll {
                        payload: None,
                        done: false,
                        error: None,
                        account: Some(account),
                    });
                }
                return Ok(ProviderLoginPoll {
                    payload: None,
                    done: false,
                    error: None,
                    account: None,
                });
            }
        } else if check_payload(provider, payload) {
            crate::logging::push(
                "info",
                "auth",
                format!("{provider} sign-in cookies captured from the browser"),
            );
            reset_login_watch(provider);
            return Ok(ProviderLoginPoll {
                payload: Some(payload.clone()),
                done: true,
                error: None,
                account: None,
            });
        }
    }
    if status.app_bound_encrypted {
        return Ok(ProviderLoginPoll {
            payload: None,
            done: false,
            error: Some(APP_BOUND_ERROR.to_string()),
            account: None,
        });
    }
    if status.unreadable_auth {
        return Ok(ProviderLoginPoll {
            payload: None,
            done: false,
            error: Some(UNREADABLE_AUTH_ERROR.to_string()),
            account: None,
        });
    }
    Ok(ProviderLoginPoll {
        payload: None,
        done: false,
        error: None,
        account: None,
    })
}

#[cfg(any(target_os = "linux", target_os = "windows"))]
fn confirm_browser_login(provider: &str) -> Result<(), String> {
    let mut watches = login_watches().lock().unwrap_or_else(|e| e.into_inner());
    let Some(watch) = watches.get_mut(provider) else {
        return Err("No sign-in is in progress.".to_string());
    };
    watch.confirm()
}

#[tauri::command]
pub async fn confirm_provider_login(provider: String) -> Result<(), String> {
    #[cfg(any(target_os = "linux", target_os = "windows"))]
    {
        confirm_browser_login(&provider)
    }
    #[cfg(not(any(target_os = "linux", target_os = "windows")))]
    {
        let _ = provider;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn google_payload_requires_login_info_and_primary_cookie() {
        let valid = vec![
            ("LOGIN_INFO".to_string(), "login".to_string()),
            ("SAPISID".to_string(), "sapi".to_string()),
        ];
        let payload = google_payload_from_cookies(&valid).expect("google payload");
        assert_eq!(payload["provider"], "google");
        assert_eq!(payload["cookie"], "LOGIN_INFO=login; SAPISID=sapi");
        assert!(google_payload_from_cookies(&[
            ("LOGIN_INFO".to_string(), "login".to_string()),
            ("PREF".to_string(), "x".to_string()),
        ])
        .is_none());
        assert!(google_payload_from_cookies(&[
            ("LOGIN_INFO".to_string(), String::new()),
            ("SAPISID".to_string(), "sapi".to_string()),
        ])
        .is_none());
    }

    #[test]
    fn spotify_and_apple_payloads_extract_tokens() {
        let spotify = spotify_payload_from_cookies(&[
            ("sp_dc".to_string(), "dc".to_string()),
            ("sp_key".to_string(), "key".to_string()),
        ])
        .expect("spotify payload");
        assert_eq!(spotify["spDc"], "dc");
        assert_eq!(spotify["spKey"], "key");
        assert!(spotify_payload_from_cookies(&[("sp_dc".to_string(), "  ".to_string())]).is_none());
        let apple = apple_music_payload_from_cookies(&[(
            "media-user-token".to_string(),
            "0123456789abcdef012345".to_string(),
        )])
        .expect("apple payload");
        assert_eq!(apple["userToken"], "0123456789abcdef012345");
        assert!(apple_music_payload_from_cookies(&[(
            "media-user-token".to_string(),
            "short".to_string(),
        )])
        .is_none());
    }

    #[cfg(any(target_os = "linux", target_os = "windows"))]
    #[test]
    fn login_watch_caches_until_fingerprint_or_retry() {
        let mut watch = LoginWatch::default();
        let t0 = Instant::now();
        let retry = Duration::from_secs(5);
        assert_eq!(watch.step("fp-a", t0, retry), WatchStep::Validate);
        assert!(watch.record("fp-a".to_string(), false, t0, None));
        assert_eq!(
            watch.step("fp-a", t0 + Duration::from_secs(1), retry),
            WatchStep::Cached(false)
        );
        assert_eq!(
            watch.step("fp-a", t0 + Duration::from_secs(5), retry),
            WatchStep::Validate
        );
        assert!(!watch.record("fp-a".to_string(), false, t0 + Duration::from_secs(5), None));
        assert_eq!(
            watch.step("fp-b", t0 + Duration::from_secs(6), retry),
            WatchStep::Validate
        );
        assert!(watch.record("fp-b".to_string(), true, t0 + Duration::from_secs(6), None));
        assert_eq!(
            watch.step("fp-b", t0 + Duration::from_secs(7), retry),
            WatchStep::Cached(true)
        );
    }

    #[cfg(any(target_os = "linux", target_os = "windows"))]
    #[test]
    fn auth_fingerprint_tracks_only_login_cookies() {
        let base = json!({
            "provider": "google",
            "cookie": "LOGIN_INFO=login; SAPISID=sapi; YSC=one; VISITOR_INFO1_LIVE=a",
        });
        let volatile = json!({
            "provider": "google",
            "cookie": "LOGIN_INFO=login; SAPISID=sapi; YSC=two; VISITOR_INFO1_LIVE=b",
        });
        let changed = json!({
            "provider": "google",
            "cookie": "LOGIN_INFO=login; SAPISID=other; YSC=one; VISITOR_INFO1_LIVE=a",
        });
        assert_eq!(auth_fingerprint("google", &base), auth_fingerprint("google", &volatile));
        assert_ne!(auth_fingerprint("google", &base), auth_fingerprint("google", &changed));
        let apple_a = json!({"provider": "apple_music", "userToken": "token-a"});
        let apple_b = json!({"provider": "apple_music", "userToken": "token-b"});
        assert_ne!(
            auth_fingerprint("apple_music", &apple_a),
            auth_fingerprint("apple_music", &apple_b)
        );
    }

    #[cfg(any(target_os = "linux", target_os = "windows"))]
    #[test]
    fn login_watch_blocks_baseline_until_approved_or_changed() {
        let mut watch = LoginWatch::new(Some("existing-session".to_string()));
        assert!(watch.baseline_matches("existing-session"));
        assert!(!watch.baseline_matches("selected-session"));
        watch.approved_baseline = true;
        assert!(!watch.baseline_matches("existing-session"));
    }

    #[cfg(any(target_os = "linux", target_os = "windows"))]
    #[test]
    fn login_watch_requires_account_before_approval_and_resets_on_new_attempt() {
        let account = ProviderLoginAccount {
            name: "Test Account".to_string(),
            email: Some("test@example.com".to_string()),
            thumbnail: None,
        };
        let mut watch = LoginWatch::new(Some("existing-session".to_string()));
        assert!(watch.confirm().is_err());
        assert!(watch.record(
            "existing-session".to_string(),
            true,
            Instant::now(),
            Some(account)
        ));
        watch.confirm().expect("account can be confirmed");
        assert!(!watch.baseline_matches("existing-session"));

        let mut fresh = LoginWatch::new(Some("existing-session".to_string()));
        assert!(fresh.baseline_matches("existing-session"));
        assert!(fresh.account.is_none());
        assert!(fresh.confirm().is_err());

        let fresh_signed_out = LoginWatch::new(None);
        assert!(!fresh_signed_out.baseline_matches("new-session"));
    }

    #[cfg(any(target_os = "linux", target_os = "windows"))]
    #[test]
    fn begin_login_watch_replaces_previous_attempt() {
        let provider = "google-test-refresh";
        let account = ProviderLoginAccount {
            name: "Old Account".to_string(),
            email: None,
            thumbnail: None,
        };
        begin_login_watch(provider, Some("old-session".to_string()));
        {
            let mut watches = login_watches().lock().unwrap_or_else(|e| e.into_inner());
            let watch = watches.get_mut(provider).expect("watch exists");
            watch.record(
                "old-session".to_string(),
                true,
                Instant::now(),
                Some(account),
            );
            watch.confirm().expect("old account confirmed");
        }
        begin_login_watch(provider, Some("new-session".to_string()));
        {
            let watches = login_watches().lock().unwrap_or_else(|e| e.into_inner());
            let watch = watches.get(provider).expect("fresh watch exists");
            assert!(watch.baseline_matches("new-session"));
            assert!(!watch.baseline_matches("old-session"));
            assert!(watch.account.is_none());
        }
        reset_login_watch(provider);
    }

    #[cfg(any(target_os = "linux", target_os = "windows"))]
    #[test]
    fn login_watch_caches_account_for_confirmation() {
        let account = ProviderLoginAccount {
            name: "Test Account".to_string(),
            email: Some("test@example.com".to_string()),
            thumbnail: None,
        };
        let mut watch = LoginWatch::default();
        let t0 = Instant::now();
        assert!(watch.record(
            "fp-a".to_string(),
            true,
            t0,
            Some(account.clone())
        ));
        assert_eq!(watch.account_fingerprint.as_deref(), Some("fp-a"));
        assert_eq!(watch.account.as_ref(), Some(&account));
        assert!(!watch.record(
            "fp-a".to_string(),
            true,
            t0,
            Some(account.clone())
        ));
        assert!(watch.record("fp-b".to_string(), false, t0, None));
        assert!(watch.account.is_none());
        assert!(watch.account_fingerprint.is_none());
    }

}
