//! Settings management with JSON persistence.

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;

/// Application settings.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct Settings {
    pub theme: String,
    pub bg_blur: String,
    pub reduced_motion: bool,
    pub spotify_client_id: Option<String>,
    pub spotify_access_token: Option<String>,
    pub spotify_refresh_token: Option<String>,
    pub youtube_music_cookies: Option<String>,
    pub last_sync: Option<String>,

    pub show_lyrics: bool,
    pub show_mini_player: bool,
    pub compact_mode: bool,
    pub crossfade: f64,
    pub gapless: bool,
    pub normalize_volume: bool,
    pub default_volume: f64,
    pub auto_sync: bool,
    pub import_playlists: bool,
    pub download_quality: String,
    pub auto_download: bool,
    pub offline_display: String,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            theme: "dot".to_string(),
            bg_blur: "medium".to_string(),
            reduced_motion: false,
            spotify_client_id: None,
            spotify_access_token: None,
            spotify_refresh_token: None,
            youtube_music_cookies: None,
            last_sync: None,
            show_lyrics: true,
            show_mini_player: true,
            compact_mode: false,
            crossfade: 0.0,
            gapless: true,
            normalize_volume: true,
            default_volume: 80.0,
            auto_sync: true,
            import_playlists: true,
            download_quality: "High (320kbps)".to_string(),
            auto_download: false,
            offline_display: "badges".to_string(),
        }
    }
}

impl Settings {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn is_spotify_authenticated(&self) -> bool {
        self.spotify_access_token.is_some()
    }

    pub fn is_youtube_music_authenticated(&self) -> bool {
        self.youtube_music_cookies.is_some()
    }

    pub fn load(path: &std::path::Path) -> Self {
        crate::auth::load_json::<Settings>(path)
    }

    pub fn save(&self, path: &std::path::Path) -> std::io::Result<()> {
        crate::auth::save_json(path, self)
    }

    /// Apply a key/value pair. Accepts both camelCase (frontend) and snake_case.
    pub fn set(&mut self, key: &str, value: &serde_json::Value) -> bool {
        let key_norm = key
            .chars()
            .filter(|c| *c != '_' && *c != '-')
            .flat_map(|c| c.to_lowercase())
            .collect::<String>();
        match key_norm.as_str() {
            "theme" => {
                if let Some(v) = value.as_str() {
                    self.theme = v.to_string();
                    return true;
                }
            }
            "bgblur" => {
                if let Some(v) = value.as_str() {
                    self.bg_blur = v.to_string();
                    return true;
                }
            }
            "reducedmotion" => {
                if let Some(v) = value.as_bool() {
                    self.reduced_motion = v;
                    return true;
                }
            }
            "showlyrics" => {
                if let Some(v) = value.as_bool() {
                    self.show_lyrics = v;
                    return true;
                }
            }
            "showminiplayer" => {
                if let Some(v) = value.as_bool() {
                    self.show_mini_player = v;
                    return true;
                }
            }
            "compactmode" => {
                if let Some(v) = value.as_bool() {
                    self.compact_mode = v;
                    return true;
                }
            }
            "crossfade" => {
                if let Some(v) = value.as_f64() {
                    self.crossfade = v.clamp(0.0, 12.0);
                    return true;
                }
            }
            "gapless" => {
                if let Some(v) = value.as_bool() {
                    self.gapless = v;
                    return true;
                }
            }
            "normalizevolume" => {
                if let Some(v) = value.as_bool() {
                    self.normalize_volume = v;
                    return true;
                }
            }
            "defaultvolume" => {
                if let Some(v) = value.as_f64() {
                    self.default_volume = v.clamp(0.0, 100.0);
                    return true;
                }
            }
            "autosync" => {
                if let Some(v) = value.as_bool() {
                    self.auto_sync = v;
                    return true;
                }
            }
            "importplaylists" => {
                if let Some(v) = value.as_bool() {
                    self.import_playlists = v;
                    return true;
                }
            }
            "downloadquality" => {
                if let Some(v) = value.as_str() {
                    self.download_quality = v.to_string();
                    return true;
                }
            }
            "autodownload" => {
                if let Some(v) = value.as_bool() {
                    self.auto_download = v;
                    return true;
                }
            }
            "offlinedisplay" => {
                if let Some(v) = value.as_str() {
                    self.offline_display = match v {
                        "badges" | "subtle" | "hidden" => v.to_string(),
                        _ => "badges".to_string(),
                    };
                    return true;
                }
            }
            "spotifyclientid" => {
                self.spotify_client_id = value.as_str().map(|s| s.to_string());
                return true;
            }
            _ => {}
        }
        false
    }
}

pub struct SettingsState {
    inner: Mutex<Settings>,
    path: PathBuf,
}

impl SettingsState {
    pub fn open(path: PathBuf) -> Self {
        let settings = Settings::load(&path);
        Self {
            inner: Mutex::new(settings),
            path,
        }
    }

    pub fn get(&self) -> Settings {
        self.inner.lock().map(|g| g.clone()).unwrap_or_default()
    }

    pub fn set(&self, key: &str, value: &serde_json::Value) -> Result<Settings, String> {
        let next = {
            let mut guard = self.inner.lock().map_err(|e| e.to_string())?;
            if !guard.set(key, value) {
                return Err(format!("unknown setting: {key}"));
            }
            guard.clone()
        };
        next.save(&self.path).map_err(|e| e.to_string())?;
        Ok(next)
    }

    pub fn reset(&self) -> Result<Settings, String> {
        let next = Settings::new();
        next.save(&self.path).map_err(|e| e.to_string())?;
        let mut guard = self.inner.lock().map_err(|e| e.to_string())?;
        *guard = next.clone();
        Ok(next)
    }
}

/// Serialized settings as key-value map for Tauri Store.
pub fn settings_to_map(settings: &Settings) -> HashMap<String, serde_json::Value> {
    let mut map = HashMap::new();
    map.insert("theme".to_string(), serde_json::to_value(&settings.theme).unwrap());
    map.insert("bg_blur".to_string(), serde_json::to_value(&settings.bg_blur).unwrap());
    map.insert(
        "reduced_motion".to_string(),
        serde_json::to_value(&settings.reduced_motion).unwrap(),
    );
    map.insert(
        "offline_display".to_string(),
        serde_json::to_value(&settings.offline_display).unwrap(),
    );
    if let Some(v) = &settings.spotify_client_id {
        map.insert("spotify_client_id".to_string(), serde_json::to_value(v).unwrap());
    }
    if let Some(v) = &settings.spotify_access_token {
        map.insert(
            "spotify_access_token".to_string(),
            serde_json::to_value(v).unwrap(),
        );
    }
    if let Some(v) = &settings.spotify_refresh_token {
        map.insert(
            "spotify_refresh_token".to_string(),
            serde_json::to_value(v).unwrap(),
        );
    }
    if let Some(v) = &settings.youtube_music_cookies {
        map.insert(
            "youtube_music_cookies".to_string(),
            serde_json::to_value(v).unwrap(),
        );
    }
    if let Some(v) = &settings.last_sync {
        map.insert("last_sync".to_string(), serde_json::to_value(v).unwrap());
    }
    map
}

pub fn settings_from_map(map: &HashMap<String, serde_json::Value>) -> Settings {
    let mut s = Settings::new();
    if let Some(v) = map.get("theme").and_then(|v| v.as_str()) {
        s.theme = v.to_string();
    }
    if let Some(v) = map.get("bg_blur").and_then(|v| v.as_str()) {
        s.bg_blur = v.to_string();
    }
    if let Some(v) = map.get("reduced_motion").and_then(|v| v.as_bool()) {
        s.reduced_motion = v;
    }
    if let Some(v) = map.get("offline_display") {
        s.set("offline_display", v);
    }
    s.spotify_client_id = map.get("spotify_client_id").and_then(|v| v.as_str()).map(|v| v.to_string());
    s.spotify_access_token = map.get("spotify_access_token").and_then(|v| v.as_str()).map(|v| v.to_string());
    s.spotify_refresh_token = map.get("spotify_refresh_token").and_then(|v| v.as_str()).map(|v| v.to_string());
    s.youtube_music_cookies = map.get("youtube_music_cookies").and_then(|v| v.as_str()).map(|v| v.to_string());
    s.last_sync = map.get("last_sync").and_then(|v| v.as_str()).map(|v| v.to_string());
    for (k, v) in map {
        s.set(k, v);
    }
    s
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn offline_display_accepts_only_known_modes() {
        let mut settings = Settings::new();
        assert_eq!(settings.offline_display, "badges");

        assert!(settings.set("offlineDisplay", &serde_json::json!("subtle")));
        assert_eq!(settings.offline_display, "subtle");

        assert!(settings.set("offline_display", &serde_json::json!("hidden")));
        assert_eq!(settings.offline_display, "hidden");

        assert!(settings.set("offline_display", &serde_json::json!("nonsense")));
        assert_eq!(settings.offline_display, "badges");

        assert!(!settings.set("offline_display", &serde_json::json!(42)));
        assert_eq!(settings.offline_display, "badges");
    }

    #[test]
    fn offline_display_round_trips_through_settings_map() {
        let mut settings = Settings::new();
        settings.set("offline_display", &serde_json::json!("subtle"));
        let mut map = settings_to_map(&settings);
        assert_eq!(map.get("offline_display"), Some(&serde_json::json!("subtle")));

        map.insert("offline_display".to_string(), serde_json::json!("hidden"));
        let restored = settings_from_map(&map);
        assert_eq!(restored.offline_display, "hidden");
    }
}
