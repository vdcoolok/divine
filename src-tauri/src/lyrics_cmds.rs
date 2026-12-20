//! Lyrics commands that honor the configured provider order and offsets.

use divine_core::settings::{Settings, SettingsState};
use divine_providers::lyrics::{
    fetch_lyrics_with_options, fetch_lyrics_with_provider, offset_lyrics, provider_catalog,
    read_embedded_lyrics, translate_lyrics_result, LyricsProviderInfo, LyricsResult,
};
use tauri::State;

fn effective_offset_ms(offset_ms: Option<i64>, track_offset_ms: Option<i64>, global_offset_ms: i64) -> i64 {
    let local = offset_ms.or(track_offset_ms).unwrap_or(0);
    local
        .saturating_add(global_offset_ms)
        .clamp(-30_000, 30_000)
}

fn fetch_lyrics_for_track(
    snapshot: &Settings,
    track_id: &str,
    title: &str,
    artist: &str,
    duration_seconds: f64,
    provider: Option<String>,
) -> Option<LyricsResult> {
    if snapshot.embedded_lyrics {
        if let Some(path) = track_id.strip_prefix("local:") {
            if let Some(result) = read_embedded_lyrics(path) {
                return Some(result);
            }
        }
    }
    match provider.filter(|p| !p.trim().is_empty()) {
        Some(provider) => fetch_lyrics_with_provider(
            track_id,
            title,
            artist,
            duration_seconds,
            Some(&provider),
        ),
        None => fetch_lyrics_with_options(
            track_id,
            title,
            artist,
            duration_seconds,
            &snapshot.lyrics_sources,
            &snapshot.lyrics_source_order,
            snapshot.prioritize_syllable_sync,
        ),
    }
}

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
        let mut result = fetch_lyrics_for_track(
            &snapshot,
            &track_id,
            &title,
            &artist,
            duration_seconds,
            provider,
        );
        if let Some(result) = result.as_mut() {
            let language = snapshot.lyrics_translation_language.trim();
            if !language.is_empty() {
                translate_lyrics_result(result, language);
            }
            if apply_offset.unwrap_or(true) {
                let offset = effective_offset_ms(
                    offset_ms,
                    snapshot.lyrics_offsets.get(&track_id).copied(),
                    snapshot.lyrics_offset_ms,
                );
                offset_lyrics(result, offset);
            }
        }
        result
    })
    .await
    .map_err(|e| format!("lyrics task failed: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU64, Ordering};

    static TEMP_COUNTER: AtomicU64 = AtomicU64::new(0);

    fn temp_file() -> std::path::PathBuf {
        let unique = TEMP_COUNTER.fetch_add(1, Ordering::Relaxed);
        std::env::temp_dir().join(format!(
            "divine-lyrics-cmds-{}-{}.mp3",
            std::process::id(),
            unique
        ))
    }

    fn id3v23_uslt_tag(text: &str) -> Vec<u8> {
        let mut payload = Vec::new();
        payload.push(3u8);
        payload.extend_from_slice(b"eng");
        payload.push(0u8);
        payload.extend_from_slice(text.as_bytes());
        let mut frame = Vec::new();
        frame.extend_from_slice(b"USLT");
        frame.extend_from_slice(&(payload.len() as u32).to_be_bytes());
        frame.extend_from_slice(&[0, 0]);
        frame.extend_from_slice(&payload);
        let size = frame.len();
        let mut tag = Vec::new();
        tag.extend_from_slice(b"ID3");
        tag.extend_from_slice(&[3, 0, 0]);
        tag.extend_from_slice(&[
            ((size >> 21) & 0x7f) as u8,
            ((size >> 14) & 0x7f) as u8,
            ((size >> 7) & 0x7f) as u8,
            (size & 0x7f) as u8,
        ]);
        tag.extend_from_slice(&frame);
        tag
    }

    #[test]
    fn effective_offset_sums_track_and_global_offsets() {
        assert_eq!(effective_offset_ms(None, Some(750), 250), 1000);
        assert_eq!(effective_offset_ms(Some(500), Some(750), -250), 250);
        assert_eq!(effective_offset_ms(None, None, 300), 300);
        assert_eq!(effective_offset_ms(None, None, 0), 0);
    }

    #[test]
    fn effective_offset_clamps_to_range() {
        assert_eq!(effective_offset_ms(Some(30_000), Some(0), 30_000), 30_000);
        assert_eq!(effective_offset_ms(Some(-30_000), Some(0), -30_000), -30_000);
    }

    #[test]
    fn embedded_local_track_uses_file_and_skips_network_provider() {
        let path = temp_file();
        let tag = id3v23_uslt_tag("[00:01.00]Hello\n[00:02.00]World");
        std::fs::write(&path, &tag).expect("write temp file");
        let mut settings = Settings::new();
        settings.embedded_lyrics = true;
        let track_id = format!("local:{}", path.display());
        let result = fetch_lyrics_for_track(
            &settings,
            &track_id,
            "Title",
            "Artist",
            120.0,
            Some("lrclib".to_string()),
        )
        .expect("embedded result");
        let _ = std::fs::remove_file(&path);
        assert_eq!(result.provider, "embedded");
        assert_eq!(result.label, "Embedded lyrics");
        assert_eq!(result.source.as_deref(), Some("local file"));
        assert!(result.synced);
        assert_eq!(result.lines.len(), 2);
        assert_eq!(result.lines[0].t, Some(1.0));
        assert_eq!(result.lines[0].text, "Hello");
        assert_eq!(result.lines[1].t, Some(2.0));
        assert_eq!(result.lines[1].text, "World");
    }
}
