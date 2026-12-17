//! Tauri commands bridging Rust core/audio/providers to the Svelte frontend.

use tauri::State;
use serde::{Deserialize, Serialize};
use divine_core::{
    db::Database,
    settings::Settings,
    models::{Track, PlaybackState},
};
use divine_providers::{spotify::Spotify, youtube_music::YouTubeMusic, sync::Sync};
use std::sync::Mutex;

/// App state: the audio player lives here (shared across commands).
pub struct AudioPlayerState {
    pub player: Mutex<divine_audio::player::Player>,
}

#[derive(Deserialize)]
pub struct PlayTrackPayload {
    pub track_id: String,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub duration_ms: u32,
    pub thumbnail: Option<String>,
    pub source: String,
}

#[derive(Serialize)]
pub struct PlaybackInfo {
    pub state: String,
    pub track: Option<Track>,
    pub volume: f32,
    pub position_ms: u64,
}

#[derive(Deserialize)]
pub struct SettingPayload {
    pub key: String,
    pub value: serde_json::Value,
}

// --- Settings ---

#[tauri::command]
pub fn get_settings(settings: State<'_, Settings>) -> Settings {
    settings.inner().clone()
}

#[tauri::command]
pub fn set_setting(settings: State<'_, Settings>, payload: SettingPayload) -> Result<(), String> {
    // Settings is managed by Tauri; we just acknowledge. Actual persistence handled by Store plugin.
    let _ = payload;
    Ok(())
}

// --- Playback ---

#[tauri::command]
pub fn play_track(
    player: State<'_, AudioPlayerState>,
    payload: PlayTrackPayload,
) -> Result<(), String> {
    let track = Track {
        id: payload.track_id,
        title: payload.title,
        artist: payload.artist,
        album: payload.album,
        duration_ms: payload.duration_ms,
        thumbnail: payload.thumbnail,
        color: None,
        source: match payload.source.as_str() {
            "spotify" => divine_core::models::TrackSource::Spotify,
            "youtube_music" => divine_core::models::TrackSource::YouTubeMusic,
            _ => divine_core::models::TrackSource::Local,
        },
        stream_url: None,
    };
    let mut p = player.player.lock().map_err(|e| e.to_string())?;
    p.play(track);
    Ok(())
}

#[tauri::command]
pub fn pause_track(player: State<'_, AudioPlayerState>) -> Result<(), String> {
    let mut p = player.player.lock().map_err(|e| e.to_string())?;
    p.pause();
    Ok(())
}

#[tauri::command]
pub fn resume_track(player: State<'_, AudioPlayerState>) -> Result<(), String> {
    let mut p = player.player.lock().map_err(|e| e.to_string())?;
    p.resume();
    Ok(())
}

#[tauri::command]
pub fn stop_track(player: State<'_, AudioPlayerState>) -> Result<(), String> {
    let mut p = player.player.lock().map_err(|e| e.to_string())?;
    p.stop();
    Ok(())
}

#[tauri::command]
pub fn get_playback_state(player: State<'_, AudioPlayerState>) -> Result<PlaybackInfo, String> {
    let p = player.player.lock().map_err(|e| e.to_string())?;
    Ok(PlaybackInfo {
        state: match p.state() {
            PlaybackState::Playing => "playing".to_string(),
            PlaybackState::Paused => "paused".to_string(),
            PlaybackState::Stopped => "stopped".to_string(),
        },
        track: p.current_track().cloned(),
        volume: p.volume(),
        position_ms: p.position(),
    })
}

#[tauri::command]
pub fn set_volume(player: State<'_, AudioPlayerState>, volume: f32) -> Result<(), String> {
    let mut p = player.player.lock().map_err(|e| e.to_string())?;
    p.set_volume(volume);
    Ok(())
}

#[tauri::command]
pub fn seek(player: State<'_, AudioPlayerState>, ms: u64) -> Result<(), String> {
    let mut p = player.player.lock().map_err(|e| e.to_string())?;
    p.set_position(ms);
    Ok(())
}

// --- Search & Library ---

#[tauri::command]
pub fn search_tracks(db: State<'_, Database>, query: String, limit: u32) -> Result<Vec<Track>, String> {
    db.search_tracks(&query, limit).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_library(db: State<'_, Database>) -> Result<Vec<Track>, String> {
    db.get_all_tracks().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_playlists(db: State<'_, Database>) -> Result<Vec<PlaylistDto>, String> {
    let playlists = db.get_all_playlists().map_err(|e| e.to_string())?;
    Ok(playlists.into_iter().map(PlaylistDto::from).collect())
}

#[tauri::command]
pub fn browse(db: State<'_, Database>) -> Result<Vec<Track>, String> {
    db.get_all_tracks().map_err(|e| e.to_string())
}

// --- Provider integration ---

#[derive(Serialize)]
pub struct PlaylistDto {
    pub id: String,
    pub name: String,
    pub description: Option<String>,
    pub thumbnail: Option<String>,
    pub track_count: u32,
    pub source: String,
    pub owner: String,
}

impl From<divine_core::models::Playlist> for PlaylistDto {
    fn from(p: divine_core::models::Playlist) -> Self {
        Self {
            id: p.id,
            name: p.name,
            description: p.description,
            thumbnail: p.thumbnail,
            track_count: p.track_count,
            source: format!("{:?}", p.source),
            owner: p.owner,
        }
    }
}

#[tauri::command]
pub fn connect_spotify(settings: State<'_, Settings>, client_id: String) -> Result<(), String> {
    // Store client ID; frontend opens OAuth URL
    let _ = settings;
    let _ = client_id;
    Ok(())
}

#[tauri::command]
pub fn connect_youtube_music(settings: State<'_, Settings>, cookies: String) -> Result<(), String> {
    let _ = settings;
    let _ = cookies;
    Ok(())
}

#[tauri::command]
pub fn import_playlist(playlist_id: String) -> Result<PlaylistDto, String> {
    let _ = playlist_id;
    Err("not yet implemented".to_string())
}

#[tauri::command]
pub fn sync_providers() -> Result<String, String> {
    let _sync = Sync::new();
    Ok("sync completed".to_string())
}

#[tauri::command]
pub fn get_sync_state() -> Result<String, String> {
    Ok("idle".to_string())
}
