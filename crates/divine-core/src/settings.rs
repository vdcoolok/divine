//! Settings management using Tauri Store.

use serde::{Deserialize, Serialize};
use std::collections::HashMap;

/// Application settings.
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct Settings {
    pub theme: String,
    pub bg_blur: String,
    pub reduced_motion: bool,
    pub spotify_client_id: Option<String>,
    pub spotify_access_token: Option<String>,
    pub spotify_refresh_token: Option<String>,
    pub youtube_music_cookies: Option<String>,
    pub last_sync: Option<String>,
}

impl Settings {
    pub fn new() -> Self {
        Self {
            theme: "dot".to_string(),
            bg_blur: "medium".to_string(),
            reduced_motion: false,
            ..Default::default()
        }
    }

    pub fn is_spotify_authenticated(&self) -> bool {
        self.spotify_access_token.is_some()
    }

    pub fn is_youtube_music_authenticated(&self) -> bool {
        self.youtube_music_cookies.is_some()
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
    Settings {
        theme: map.get("theme").and_then(|v| v.as_str()).unwrap_or("dot").to_string(),
        bg_blur: map.get("bg_blur").and_then(|v| v.as_str()).unwrap_or("medium").to_string(),
        reduced_motion: map.get("reduced_motion").and_then(|v| v.as_bool()).unwrap_or(false),
        spotify_client_id: map.get("spotify_client_id").and_then(|v| v.as_str()).map(|s| s.to_string()),
        spotify_access_token: map.get("spotify_access_token").and_then(|v| v.as_str()).map(|s| s.to_string()),
        spotify_refresh_token: map.get("spotify_refresh_token").and_then(|v| v.as_str()).map(|s| s.to_string()),
        youtube_music_cookies: map.get("youtube_music_cookies").and_then(|v| v.as_str()).map(|s| s.to_string()),
        last_sync: map.get("last_sync").and_then(|v| v.as_str()).map(|s| s.to_string()),
    }
}
