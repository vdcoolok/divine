//! Source registry, proxy, and Discord presence commands.

use divine_core::integrations::{
    discord_activity, discord_ipc_payload, effective_proxy, source_registry, validate_addon_source,
    ProxyConfig, SourceEntry,
};
use divine_core::settings::{AddonSource, SettingsState};
use serde_json::Value;
use tauri::State;

#[tauri::command]
pub fn get_source_registry(settings: State<'_, SettingsState>) -> Vec<SourceEntry> {
    let snapshot = settings.get();
    source_registry(&snapshot)
}

#[tauri::command]
pub fn get_effective_proxy(settings: State<'_, SettingsState>) -> Result<Option<ProxyConfig>, String> {
    let snapshot = settings.get();
    effective_proxy(&snapshot)
}

#[tauri::command]
pub fn validate_addon(addon: AddonSource) -> Result<(), String> {
    validate_addon_source(&addon)
}

#[derive(serde::Deserialize)]
pub struct DiscordActivityInput {
    pub artist: String,
    pub title: String,
    #[serde(default)]
    pub album: String,
    #[serde(default)]
    pub position_ms: u64,
    #[serde(default)]
    pub duration_ms: u64,
    #[serde(default)]
    pub audio_quality: String,
    #[serde(default)]
    pub paused: bool,
    pub pid: Option<u32>,
}

#[tauri::command]
pub fn build_discord_presence(
    settings: State<'_, SettingsState>,
    input: DiscordActivityInput,
) -> Value {
    let snapshot = settings.get();
    let activity = discord_activity(
        &snapshot,
        &input.artist,
        &input.title,
        &input.album,
        input.position_ms,
        input.duration_ms,
        &input.audio_quality,
        input.paused,
    );
    discord_ipc_payload(input.pid.unwrap_or(std::process::id()), &activity)
}
