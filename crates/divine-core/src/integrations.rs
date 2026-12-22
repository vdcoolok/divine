//! Source registry, stream proxy resolution and Discord activity model.

use crate::settings::{AddonSource, Settings};
use serde::Serialize;
use serde_json::{json, Value};

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct SourceEntry {
    pub id: String,
    pub label: String,
    pub kind: String,
    pub enabled: bool,
    pub base_url: String,
    pub allow_downloads: bool,
    pub quality: String,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct ProxyConfig {
    pub protocol: String,
    pub host: String,
    pub port: u16,
    pub username: String,
    pub has_password: bool,
    pub url: String,
}

pub fn validate_addon_source(addon: &AddonSource) -> Result<(), String> {
    if addon.id.trim().is_empty() {
        return Err("addon source needs an id".to_string());
    }
    let url = addon.base_url.trim();
    if url.is_empty() {
        return Err(format!("addon source {} needs a base URL", addon.id));
    }
    if !(url.starts_with("http://") || url.starts_with("https://")) {
        return Err(format!("addon source {} must use http or https", addon.id));
    }
    if url.contains(char::is_whitespace) {
        return Err(format!("addon source {} URL contains whitespace", addon.id));
    }
    if addon.proxy_mode == "custom" {
        let proxy = addon.proxy_url.trim();
        if proxy.is_empty() {
            return Err(format!(
                "addon source {} has custom proxy mode with no URL",
                addon.id
            ));
        }
    }
    Ok(())
}

pub fn source_registry(settings: &Settings) -> Vec<SourceEntry> {
    let mut entries = Vec::new();
    entries.push(SourceEntry {
        id: "spotify".to_string(),
        label: "Spotify".to_string(),
        kind: "builtin".to_string(),
        enabled: true,
        base_url: "https://open.spotify.com".to_string(),
        allow_downloads: true,
        quality: settings.stream_quality_wifi.clone(),
    });
    entries.push(SourceEntry {
        id: "youtube_music".to_string(),
        label: "YouTube Music".to_string(),
        kind: "builtin".to_string(),
        enabled: settings.youtube_music_enabled,
        base_url: "https://music.youtube.com".to_string(),
        allow_downloads: true,
        quality: if settings.youtube_premium_audio {
            "high".to_string()
        } else {
            settings.stream_quality_wifi.clone()
        },
    });
    entries.push(SourceEntry {
        id: "jiosaavn".to_string(),
        label: "JioSaavn".to_string(),
        kind: "builtin".to_string(),
        enabled: settings.jiosaavn_enabled,
        base_url: "https://www.jiosaavn.com".to_string(),
        allow_downloads: true,
        quality: settings.stream_quality_wifi.clone(),
    });
    entries.push(SourceEntry {
        id: "monochrome".to_string(),
        label: "Monochrome".to_string(),
        kind: "builtin".to_string(),
        enabled: true,
        base_url: "https://apiv2.monochrome.st".to_string(),
        allow_downloads: true,
        quality: "lossless".to_string(),
    });
    if !settings.webdav_url.trim().is_empty() {
        entries.push(SourceEntry {
            id: "webdav".to_string(),
            label: "WebDAV library".to_string(),
            kind: "remote_library".to_string(),
            enabled: true,
            base_url: settings.webdav_url.trim().to_string(),
            allow_downloads: true,
            quality: "lossless".to_string(),
        });
    }
    if !settings.smb_host.trim().is_empty() && !settings.smb_share.trim().is_empty() {
        entries.push(SourceEntry {
            id: "smb".to_string(),
            label: "SMB library".to_string(),
            kind: "remote_library".to_string(),
            enabled: true,
            base_url: format!(
                "smb://{}/{}/{}",
                settings.smb_host.trim(),
                settings.smb_share.trim(),
                settings.smb_path.trim().trim_start_matches('/')
            ),
            allow_downloads: true,
            quality: "lossless".to_string(),
        });
    }
    for addon in &settings.addon_sources {
        entries.push(SourceEntry {
            id: addon.id.clone(),
            label: if addon.label.trim().is_empty() {
                addon.id.clone()
            } else {
                addon.label.clone()
            },
            kind: "addon".to_string(),
            enabled: addon.enabled,
            base_url: addon.base_url.clone(),
            allow_downloads: addon.allow_downloads,
            quality: addon.quality.clone(),
        });
    }
    entries
}

pub fn effective_proxy(settings: &Settings) -> Result<Option<ProxyConfig>, String> {
    if !settings.proxy_enabled {
        return Ok(None);
    }
    let host = settings.proxy_host.trim();
    if host.is_empty() {
        return Err("proxy is enabled but host is empty".to_string());
    }
    if settings.proxy_port == 0 {
        return Err("proxy is enabled but port is zero".to_string());
    }
    if host.contains(char::is_whitespace) {
        return Err("proxy host contains whitespace".to_string());
    }
    let protocol = settings.proxy_protocol.to_lowercase();
    if !matches!(protocol.as_str(), "http" | "https" | "socks5") {
        return Err(format!("unsupported proxy protocol: {protocol}"));
    }
    let auth = if settings.proxy_username.is_empty() {
        String::new()
    } else if settings.proxy_password.is_empty() {
        format!("{}@", settings.proxy_username)
    } else {
        format!("{}:{}@", settings.proxy_username, settings.proxy_password)
    };
    Ok(Some(ProxyConfig {
        url: format!("{protocol}://{auth}{host}:{}", settings.proxy_port),
        protocol,
        host: host.to_string(),
        port: settings.proxy_port,
        username: settings.proxy_username.clone(),
        has_password: !settings.proxy_password.is_empty(),
    }))
}

pub fn discord_activity(
    settings: &Settings,
    artist: &str,
    title: &str,
    album: &str,
    position_ms: u64,
    duration_ms: u64,
    audio_quality: &str,
    paused: bool,
) -> Value {
    let activity_type = match settings.discord_activity_type.as_str() {
        "playing" => 0,
        "watching" => 3,
        "competing" => 5,
        _ => 2,
    };
    let details = if settings.discord_use_details {
        format!("{title} — {artist}")
    } else {
        title.to_string()
    };
    let state = if settings.discord_show_audio_quality && !audio_quality.trim().is_empty() {
        format!("{artist} · {audio_quality}")
    } else {
        artist.to_string()
    };
    let mut activity = json!({
        "type": activity_type,
        "details": details.chars().take(128).collect::<String>(),
        "state": state.chars().take(128).collect::<String>(),
        "assets": {
            "large_text": if album.trim().is_empty() { title } else { album },
        },
    });
    if duration_ms > 0 && !paused {
        let now_ms = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);
        let start = now_ms.saturating_sub(position_ms.min(duration_ms));
        let end = start.saturating_add(duration_ms);
        activity["timestamps"] = json!({ "start": start, "end": end });
    }
    if !settings.discord_activity_name.trim().is_empty() {
        activity["name"] = json!(settings.discord_activity_name.trim());
    }
    let mut buttons = Vec::new();
    if settings.discord_button1_visible && !settings.discord_button1_text.trim().is_empty() {
        buttons.push(json!({
            "label": settings.discord_button1_text.trim().chars().take(32).collect::<String>(),
            "url": "https://github.com/vdcoolok/divine"
        }));
    }
    if settings.discord_button2_visible && !settings.discord_button2_text.trim().is_empty() {
        buttons.push(json!({
            "label": settings.discord_button2_text.trim().chars().take(32).collect::<String>(),
            "url": "https://github.com/vdcoolok/divine"
        }));
    }
    if !buttons.is_empty() {
        activity["buttons"] = Value::Array(buttons);
    }
    activity
}

pub fn discord_ipc_payload(pid: u32, activity: &Value) -> Value {
    json!({
        "cmd": "SET_ACTIVITY",
        "args": {
            "pid": pid,
            "activity": activity
        },
        "nonce": format!("{}", crate::models::now().timestamp_millis())
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn addon_validation_rejects_bad_urls() {
        let mut addon = AddonSource {
            id: "home".to_string(),
            label: "Home".to_string(),
            base_url: "https://music.example.test".to_string(),
            ..Default::default()
        };
        assert!(validate_addon_source(&addon).is_ok());
        addon.base_url = "ftp://music.example.test".to_string();
        assert!(validate_addon_source(&addon).is_err());
        addon.base_url = "https://music.example.test".to_string();
        addon.id = String::new();
        assert!(validate_addon_source(&addon).is_err());
    }

    #[test]
    fn source_registry_includes_builtins_remote_and_addons() {
        let mut settings = Settings::new();
        settings.jiosaavn_enabled = true;
        settings.webdav_url = "https://dav.example.test/music".to_string();
        settings.addon_sources.push(AddonSource {
            id: "home".to_string(),
            label: "Home".to_string(),
            base_url: "https://music.example.test".to_string(),
            ..Default::default()
        });
        let entries = source_registry(&settings);
        assert!(entries.iter().any(|s| s.id == "spotify"));
        assert!(entries.iter().any(|s| s.id == "jiosaavn" && s.enabled));
        assert!(entries.iter().any(|s| s.id == "webdav" && s.kind == "remote_library"));
        assert!(entries.iter().any(|s| s.id == "home"));
    }

    #[test]
    fn proxy_requires_host_and_port_when_enabled() {
        let mut settings = Settings::new();
        assert_eq!(effective_proxy(&settings).unwrap(), None);
        settings.proxy_enabled = true;
        assert!(effective_proxy(&settings).is_err());
        settings.proxy_host = "127.0.0.1".to_string();
        settings.proxy_port = 8080;
        settings.proxy_username = "user".to_string();
        settings.proxy_password = "secret".to_string();
        settings.proxy_protocol = "socks5".to_string();
        let proxy = effective_proxy(&settings).unwrap().unwrap();
        assert_eq!(proxy.url, "socks5://user:secret@127.0.0.1:8080");
        assert!(proxy.has_password);
        settings.proxy_protocol = "ftp".to_string();
        assert!(effective_proxy(&settings).is_err());
    }

    #[test]
    fn discord_activity_truncates_and_adds_timestamps_and_buttons() {
        let mut settings = Settings::new();
        settings.discord_button1_visible = true;
        settings.discord_button1_text = "Listen".to_string();
        settings.discord_show_audio_quality = true;
        let activity = discord_activity(
            &settings,
            "Artist",
            "Track",
            "Album",
            10_000,
            200_000,
            "FLAC 24/96",
            false,
        );
        assert_eq!(activity["type"], json!(2));
        assert_eq!(activity["details"], json!("Track"));
        assert_eq!(activity["state"], json!("Artist · FLAC 24/96"));
        assert!(activity["timestamps"]["end"].as_u64().unwrap() > activity["timestamps"]["start"].as_u64().unwrap());
        assert_eq!(activity["buttons"][0]["label"], json!("Listen"));

        let paused = discord_activity(&settings, "A", "T", "", 10_000, 200_000, "", true);
        assert!(paused.get("timestamps").is_none());

        let payload = discord_ipc_payload(42, &activity);
        assert_eq!(payload["cmd"], json!("SET_ACTIVITY"));
        assert_eq!(payload["args"]["pid"], json!(42));
    }
}
