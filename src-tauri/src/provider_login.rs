use serde::Serialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use tauri::{AppHandle, Manager, Url};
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

#[derive(Debug, Serialize)]
pub struct ProviderLoginPoll {
    payload: Option<Value>,
    done: bool,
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
        if let Some(payload) = crate::browser_cookies::provider_payload(&provider) {
            crate::logging::push(
                "info",
                "auth",
                format!("{provider} sign-in cookies captured from the browser"),
            );
            return Ok(ProviderLoginPoll {
                payload: Some(payload),
                done: true,
            });
        }
        return Ok(ProviderLoginPoll {
            payload: None,
            done: false,
        });
    }
    #[cfg(not(any(target_os = "linux", target_os = "windows")))]
    {
        let Some(window) = app.get_webview_window(AUTH_WINDOW) else {
            return Ok(ProviderLoginPoll {
                payload: None,
                done: true,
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
            });
        }
        let still_open = app.get_webview_window(AUTH_WINDOW).is_some();
        Ok(ProviderLoginPoll {
            payload: None,
            done: !still_open,
        })
    }
}
