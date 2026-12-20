//! Lyrics commands that honor the configured provider order and offsets.

use divine_core::settings::SettingsState;
use divine_providers::lyrics::{
    fetch_lyrics_with_options, fetch_lyrics_with_provider, offset_lyrics, provider_catalog,
    LyricsProviderInfo, LyricsResult,
};
use tauri::State;

#[tauri::command]
pub fn get_lyrics_providers() -> Vec<LyricsProviderInfo> {
    provider_catalog()
}

#[tauri::command]
pub async fn fetch_lyrics_configured(
    settings: State<'_, SettingsState>,
    track_id: String,
    title: String,
    artist: String,
    duration_seconds: f64,
    provider: Option<String>,
    offset_ms: Option<i64>,
    apply_offset: Option<bool>,
) -> Result<Option<LyricsResult>, String> {
    let snapshot = settings.get();
    tauri::async_runtime::spawn_blocking(move || {
        let mut result = match provider.filter(|p| !p.trim().is_empty()) {
            Some(provider) => fetch_lyrics_with_provider(
                &track_id,
                &title,
                &artist,
                duration_seconds,
                Some(&provider),
            ),
            None => fetch_lyrics_with_options(
                &track_id,
                &title,
                &artist,
                duration_seconds,
                &snapshot.lyrics_sources,
                &snapshot.lyrics_source_order,
                snapshot.prioritize_syllable_sync,
            ),
        };
        if apply_offset.unwrap_or(true) {
            if let Some(result) = result.as_mut() {
                let offset = offset_ms
                    .or_else(|| snapshot.lyrics_offsets.get(&track_id).copied())
                    .unwrap_or(snapshot.lyrics_offset_ms)
                    .clamp(-30_000, 30_000);
                offset_lyrics(result, offset);
            }
        }
        result
    })
    .await
    .map_err(|e| format!("lyrics task failed: {e}"))
}
