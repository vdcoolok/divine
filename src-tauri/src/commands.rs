//! Tauri commands bridging Rust core/audio/providers to the Svelte frontend.

use divine_core::{
    auth::{AuthState, AuthStore},
    db::Database,
    models::{Album, Artist, PlaybackState, Playlist, Track, TrackSource},
    settings::{Settings, SettingsState},
};
use divine_providers::{
    Provider,
    spotify::Spotify,
    sync::{Sync, SyncReport},
    youtube_music::YouTubeMusic,
};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, State};

/// App state: the audio player lives here (shared across commands).
pub struct AudioPlayerState {
    pub player: Arc<Mutex<divine_audio::player::Player>>,
}

#[derive(Debug, Deserialize)]
pub struct PlayTrackPayload {
    pub track_id: String,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub duration_ms: u32,
    pub thumbnail: Option<String>,
    pub source: String,
    #[serde(default)]
    pub stream_url: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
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

impl From<Playlist> for PlaylistDto {
    fn from(p: Playlist) -> Self {
        Self {
            id: p.id,
            name: p.name,
            description: p.description,
            thumbnail: p.thumbnail,
            track_count: p.track_count,
            source: p.source.as_str().to_string(),
            owner: p.owner,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct AuthStatus {
    pub google_connected: bool,
    pub spotify_connected: bool,
    pub youtube_account_name: Option<String>,
    pub youtube_account_thumbnail: Option<String>,
    pub spotify_account_name: Option<String>,
    pub spotify_account_thumbnail: Option<String>,
}

fn auth_status_of(snapshot: &AuthState) -> AuthStatus {
    AuthStatus {
        google_connected: snapshot.youtube_connected(),
        spotify_connected: snapshot.spotify_connected(),
        youtube_account_name: snapshot.youtube_account_name.clone(),
        youtube_account_thumbnail: snapshot.youtube_account_thumbnail.clone(),
        spotify_account_name: snapshot.spotify_account_name.clone(),
        spotify_account_thumbnail: snapshot.spotify_account_thumbnail.clone(),
    }
}

#[derive(Debug, Serialize)]
pub struct SyncStateDto {
    pub status: String,
    pub last_sync: Option<String>,
    pub spotify_tracks: u32,
    pub spotify_playlists: u32,
    pub youtube_music_tracks: u32,
    pub youtube_music_playlists: u32,
}

#[derive(Debug, Serialize)]
pub struct StorageInfo {
    pub bytes: u64,
    pub track_count: u64,
}

fn playback_info(p: &divine_audio::player::Player) -> PlaybackInfo {
    let state = match p.state() {
        PlaybackState::Playing => "playing",
        PlaybackState::Paused => "paused",
        PlaybackState::Stopped => "stopped",
    };
    PlaybackInfo {
        state: state.to_string(),
        track: p.current_track().cloned(),
        volume: p.volume(),
        position_ms: p.position(),
    }
}

fn emit_playback(app: &AppHandle, info: &PlaybackInfo) {
    let _ = app.emit("playback-state-changed", info);
}

// --- Settings ---

#[tauri::command]
pub fn get_settings(settings: State<'_, SettingsState>) -> Settings {
    settings.get()
}

#[tauri::command]
pub fn set_setting(
    settings: State<'_, SettingsState>,
    payload: SettingPayload,
) -> Result<Settings, String> {
    settings.set(&payload.key, &payload.value)
}

#[tauri::command]
pub fn reset_settings(settings: State<'_, SettingsState>) -> Result<Settings, String> {
    settings.reset()
}

// --- Auth ---

fn cookie_has(cookies: &str, name: &str) -> bool {
    cookies.split(';').any(|part| {
        let mut kv = part.trim().splitn(2, '=');
        let k = kv.next().unwrap_or("").trim();
        let v = kv.next().unwrap_or("").trim();
        k == name && !v.is_empty()
    })
}

#[tauri::command]
pub fn get_auth_status(auth: State<'_, Arc<AuthStore>>) -> AuthStatus {
    auth_status_of(&auth.snapshot())
}

#[tauri::command]
pub async fn complete_google_login(
    auth: State<'_, Arc<AuthStore>>,
    cookies: String,
    visitor_data: Option<String>,
    data_sync_id: Option<String>,
) -> Result<AuthStatus, String> {
    let store = auth.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let cookies = cookies.trim().to_string();
        let has_login = cookie_has(&cookies, "LOGIN_INFO");
        let has_sapisid = cookie_has(&cookies, "SAPISID")
            || cookie_has(&cookies, "__Secure-3PAPISID")
            || cookie_has(&cookies, "__Secure-1PAPISID");
        if cookies.is_empty() || !has_login || !has_sapisid {
            return Err("Google login did not return YouTube Music session cookies.".to_string());
        }
        let previous = store.snapshot();
        store.update(|s| {
            s.youtube_cookies = Some(cookies.clone());
            s.youtube_visitor_data = visitor_data
                .clone()
                .map(|v| v.trim().to_string())
                .filter(|v| !v.is_empty());
            s.youtube_data_sync_id = data_sync_id
                .clone()
                .map(|v| v.trim().to_string())
                .filter(|v| !v.is_empty());
            s.youtube_account_name = None;
            s.youtube_account_thumbnail = None;
        });
        let yt = YouTubeMusic::new(store.clone());
        match yt.account_info() {
            Ok(account) => {
                let status = store.update(|s| {
                    s.youtube_account_name = Some(account.name);
                    if account.thumbnail.is_some() {
                        s.youtube_account_thumbnail = account.thumbnail;
                    }
                });
                Ok(auth_status_of(&status))
            }
            Err(e) => {
                store.update(|s| *s = previous);
                Err(format!("YouTube Music account check failed: {e}"))
            }
        }
    })
    .await
    .map_err(|e| format!("login task failed: {e}"))?
}

#[tauri::command]
pub async fn complete_spotify_login(
    auth: State<'_, Arc<AuthStore>>,
    sp_dc: String,
    sp_key: Option<String>,
) -> Result<AuthStatus, String> {
    let store = auth.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let sp_dc = sp_dc.trim().to_string();
        if sp_dc.is_empty() {
            return Err("Spotify login did not return the sp_dc cookie.".to_string());
        }
        let previous = store.snapshot();
        store.update(|s| {
            s.spotify_sp_dc = Some(sp_dc.clone());
            s.spotify_sp_key = sp_key
                .clone()
                .map(|v| v.trim().to_string())
                .filter(|v| !v.is_empty());
            s.spotify_access_token = None;
            s.spotify_token_expires_at = None;
            s.spotify_account_name = None;
            s.spotify_account_thumbnail = None;
            s.spotify_account_id = None;
        });
        let spotify = Spotify::new(store.clone());
        match spotify.me() {
            Ok(_) => Ok(auth_status_of(&store.snapshot())),
            Err(e) => {
                store.update(|s| *s = previous);
                Err(format!("Spotify login check failed: {e}"))
            }
        }
    })
    .await
    .map_err(|e| format!("login task failed: {e}"))?
}

#[tauri::command]
pub fn logout(auth: State<'_, Arc<AuthStore>>, provider: Option<String>) -> AuthStatus {
    let status = auth.update(|s| match provider.as_deref() {
        Some("google") => {
            s.youtube_cookies = None;
            s.youtube_visitor_data = None;
            s.youtube_data_sync_id = None;
            s.youtube_account_name = None;
            s.youtube_account_thumbnail = None;
        }
        Some("spotify") => {
            s.spotify_sp_dc = None;
            s.spotify_sp_key = None;
            s.spotify_access_token = None;
            s.spotify_token_expires_at = None;
            s.spotify_account_name = None;
            s.spotify_account_thumbnail = None;
            s.spotify_account_id = None;
        }
        _ => *s = AuthState::default(),
    });
    auth_status_of(&status)
}

// --- Playback ---

fn cache_tracks(db: &Database, tracks: &[Track]) {
    for track in tracks {
        let _ = db.insert_track(track);
    }
}

fn merge_tracks(lists: Vec<Vec<Track>>, limit: usize) -> Vec<Track> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for list in lists {
        for track in list {
            if track.id.is_empty() || track.title.trim().is_empty() {
                continue;
            }
            if seen.insert(track.id.clone()) {
                out.push(track);
                if out.len() >= limit {
                    return out;
                }
            }
        }
    }
    out
}

#[tauri::command]
pub async fn play_track(
    app: AppHandle,
    player: State<'_, AudioPlayerState>,
    db: State<'_, Database>,
    auth: State<'_, Arc<AuthStore>>,
    payload: PlayTrackPayload,
) -> Result<PlaybackInfo, String> {
    let player_arc = player.player.clone();
    let db = db.inner().clone();
    let auth = auth.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let source = TrackSource::from_str_loose(&payload.source);
        let mut track = Track {
            id: payload.track_id,
            title: payload.title,
            artist: payload.artist,
            album: payload.album,
            duration_ms: payload.duration_ms,
            thumbnail: payload.thumbnail,
            color: None,
            source: source.clone(),
            stream_url: payload.stream_url.clone(),
        };
        if track.id.trim().is_empty() {
            return Err("cannot play a track without an id".to_string());
        }
        let url = match source {
            TrackSource::Local => {
                if let Some(url) = payload.stream_url.clone().filter(|u| !u.is_empty()) {
                    url
                } else if let Some(existing) = db
                    .get_track(&track.id)
                    .ok()
                    .flatten()
                    .and_then(|t| t.stream_url)
                {
                    existing
                } else {
                    let path = track.id.strip_prefix("local:").unwrap_or(&track.id);
                    format!("file://{path}")
                }
            }
            TrackSource::YouTubeMusic => YouTubeMusic::new(auth.clone())
                .get_track_url(&track.id)
                .map_err(|e| format!("YouTube Music stream failed: {e}"))?,
            TrackSource::Spotify => Spotify::new(auth.clone())
                .get_track_url(&track.id)
                .map_err(|e| format!("Spotify stream failed: {e}"))?,
        };
        track.stream_url = Some(url);
        let _ = db.insert_track(&track);
        let _ = db.record_play(&track.id);
        let info = {
            let mut p = player_arc.lock().map_err(|e| e.to_string())?;
            p.play(track);
            playback_info(&p)
        };
        emit_playback(&app, &info);
        Ok(info)
    })
    .await
    .map_err(|e| format!("playback task failed: {e}"))?
}

#[tauri::command]
pub fn pause_track(app: AppHandle, player: State<'_, AudioPlayerState>) -> Result<PlaybackInfo, String> {
    let info = {
        let mut p = player.player.lock().map_err(|e| e.to_string())?;
        p.pause();
        playback_info(&p)
    };
    emit_playback(&app, &info);
    Ok(info)
}

#[tauri::command]
pub fn resume_track(app: AppHandle, player: State<'_, AudioPlayerState>) -> Result<PlaybackInfo, String> {
    let info = {
        let mut p = player.player.lock().map_err(|e| e.to_string())?;
        p.resume();
        playback_info(&p)
    };
    emit_playback(&app, &info);
    Ok(info)
}

#[tauri::command]
pub fn stop_track(app: AppHandle, player: State<'_, AudioPlayerState>) -> Result<PlaybackInfo, String> {
    let info = {
        let mut p = player.player.lock().map_err(|e| e.to_string())?;
        p.stop();
        playback_info(&p)
    };
    emit_playback(&app, &info);
    Ok(info)
}

#[tauri::command]
pub fn get_playback_state(player: State<'_, AudioPlayerState>) -> Result<PlaybackInfo, String> {
    let p = player.player.lock().map_err(|e| e.to_string())?;
    Ok(playback_info(&p))
}

#[tauri::command]
pub fn set_volume(player: State<'_, AudioPlayerState>, volume: f32) -> Result<(), String> {
    let mut p = player.player.lock().map_err(|e| e.to_string())?;
    p.set_volume(volume.clamp(0.0, 1.0));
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
pub async fn search_tracks(
    db: State<'_, Database>,
    auth: State<'_, Arc<AuthStore>>,
    query: String,
    limit: u32,
) -> Result<Vec<Track>, String> {
    let db = db.inner().clone();
    let auth = auth.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let lim = limit.clamp(1, 200) as usize;
        if query.trim().is_empty() {
            let mut all = db.get_all_tracks().map_err(|e| e.to_string())?;
            all.truncate(lim);
            return Ok(all);
        }
        let snapshot = auth.snapshot();
        let mut provider_lists: Vec<Vec<Track>> = Vec::new();
        let mut provider_ok = false;

        match YouTubeMusic::new(auth.clone()).search(&query, lim as u32) {
            Ok(tracks) => {
                cache_tracks(&db, &tracks);
                provider_ok = true;
                provider_lists.push(tracks);
            }
            Err(_) => {}
        }
        if snapshot.spotify_connected() {
            if let Ok(tracks) = Spotify::new(auth.clone()).search(&query, lim as u32) {
                cache_tracks(&db, &tracks);
                provider_ok = true;
                provider_lists.push(tracks);
            }
        }
        let cached = db.search_tracks(&query, lim as u32).unwrap_or_default();
        let merged = merge_tracks(provider_lists, lim);
        let results = if provider_ok {
            let mut seen: HashSet<String> = merged.iter().map(|t| t.id.clone()).collect();
            let mut out = merged;
            for track in cached {
                if out.len() >= lim {
                    break;
                }
                if seen.insert(track.id.clone()) {
                    out.push(track);
                }
            }
            out
        } else {
            cached
        };
        Ok(results)
    })
    .await
    .map_err(|e| format!("search task failed: {e}"))?
}

#[tauri::command]
pub async fn get_library(
    db: State<'_, Database>,
    auth: State<'_, Arc<AuthStore>>,
) -> Result<Vec<Track>, String> {
    let db = db.inner().clone();
    let auth = auth.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let snapshot = auth.snapshot();
        let mut lists: Vec<Vec<Track>> = Vec::new();
        let mut errors: Vec<String> = Vec::new();

        if snapshot.youtube_connected() {
            match YouTubeMusic::new(auth.clone()).get_library() {
                Ok(tracks) => {
                    cache_tracks(&db, &tracks);
                    lists.push(tracks);
                }
                Err(e) => errors.push(format!("YouTube Music: {e}")),
            }
        }
        if snapshot.spotify_connected() {
            match Spotify::new(auth.clone()).get_library() {
                Ok(tracks) => {
                    cache_tracks(&db, &tracks);
                    lists.push(tracks);
                }
                Err(e) => errors.push(format!("Spotify: {e}")),
            }
        }
        let cached = db.get_all_tracks().unwrap_or_default();
        if lists.is_empty() && cached.is_empty() && !errors.is_empty() {
            return Err(errors.join("; "));
        }
        lists.push(cached);
        Ok(merge_tracks(lists, 500))
    })
    .await
    .map_err(|e| format!("library task failed: {e}"))?
}

#[tauri::command]
pub async fn get_playlists(
    db: State<'_, Database>,
    auth: State<'_, Arc<AuthStore>>,
) -> Result<Vec<PlaylistDto>, String> {
    let db = db.inner().clone();
    let auth = auth.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let snapshot = auth.snapshot();
        let mut fetched: Vec<Playlist> = Vec::new();

        let yt = YouTubeMusic::new(auth.clone());
        if snapshot.youtube_connected() {
            match yt.get_playlists() {
                Ok(pls) if !pls.is_empty() => fetched.extend(pls),
                _ => {
                    if let Ok(pls) = yt.home_playlists() {
                        fetched.extend(pls);
                    }
                }
            }
        } else if let Ok(pls) = yt.home_playlists() {
            fetched.extend(pls);
        }

        if snapshot.spotify_connected() {
            if let Ok(pls) = Spotify::new(auth.clone()).get_playlists() {
                fetched.extend(pls);
            }
        }

        for playlist in &fetched {
            let _ = db.insert_playlist(playlist);
        }

        let cached = db.get_all_playlists().unwrap_or_default();
        let mut seen = HashSet::new();
        let mut out: Vec<PlaylistDto> = Vec::new();
        for playlist in fetched.into_iter().chain(cached.into_iter()) {
            if seen.insert(playlist.id.clone()) {
                out.push(PlaylistDto::from(playlist));
            }
        }
        Ok(out)
    })
    .await
    .map_err(|e| format!("playlists task failed: {e}"))?
}

#[tauri::command]
pub async fn browse(
    db: State<'_, Database>,
    auth: State<'_, Arc<AuthStore>>,
) -> Result<Vec<Track>, String> {
    let db = db.inner().clone();
    let auth = auth.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let yt = YouTubeMusic::new(auth);
        let mut lists: Vec<Vec<Track>> = Vec::new();
        let mut error: Option<String> = None;
        match yt.home_page() {
            Ok(tracks) => {
                cache_tracks(&db, &tracks);
                lists.push(tracks);
            }
            Err(e) => error = Some(e.to_string()),
        }
        let cached = db.get_all_tracks().unwrap_or_default();
        if lists.is_empty() && cached.is_empty() {
            if let Some(err) = error {
                return Err(err);
            }
        }
        lists.push(cached);
        Ok(merge_tracks(lists, 24))
    })
    .await
    .map_err(|e| format!("browse task failed: {e}"))?
}

#[tauri::command]
pub async fn get_playlist_tracks(
    db: State<'_, Database>,
    auth: State<'_, Arc<AuthStore>>,
    playlist_id: String,
) -> Result<Vec<Track>, String> {
    let db = db.inner().clone();
    let auth = auth.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let id = playlist_id.trim().to_string();
        if id.is_empty() {
            return Err("missing playlist id".to_string());
        }
        let cached = db.get_playlist_tracks(&id).unwrap_or_default();
        if !cached.is_empty() {
            return Ok(cached);
        }
        if id.starts_with("ytmusic:") {
            let (playlist, tracks) = YouTubeMusic::new(auth.clone())
                .playlist_bundle(&id)
                .map_err(|e| format!("YouTube Music playlist failed: {e}"))?;
            let mut playlist = playlist;
            if !tracks.is_empty() {
                playlist.track_count = tracks.len() as u32;
            }
            let _ = db.insert_playlist(&playlist);
            persist_playlist_tracks(&db, &id, &tracks);
            Ok(tracks)
        } else if id.starts_with("spotify:") {
            let sp = Spotify::new(auth.clone());
            let mut playlist = sp
                .playlist_info(&id)
                .map_err(|e| format!("Spotify playlist failed: {e}"))?;
            let tracks = sp.playlist_tracks(&id).unwrap_or_default();
            if !tracks.is_empty() {
                playlist.track_count = tracks.len() as u32;
            }
            let _ = db.insert_playlist(&playlist);
            persist_playlist_tracks(&db, &id, &tracks);
            Ok(tracks)
        } else {
            Err(format!("unknown playlist source for {id}"))
        }
    })
    .await
    .map_err(|e| format!("playlist tracks task failed: {e}"))?
}

fn persist_playlist_tracks(db: &Database, playlist_id: &str, tracks: &[Track]) {
    let _ = db.clear_playlist_tracks(playlist_id);
    for (index, track) in tracks.iter().enumerate() {
        let _ = db.insert_track(track);
        let _ = db.insert_playlist_track(playlist_id, &track.id, index as u32);
    }
}

#[tauri::command]
pub async fn import_playlist(
    db: State<'_, Database>,
    auth: State<'_, Arc<AuthStore>>,
    playlist_id: String,
) -> Result<PlaylistDto, String> {
    let db = db.inner().clone();
    let auth = auth.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let id = playlist_id.trim().to_string();
        if id.is_empty() {
            return Err("missing playlist id".to_string());
        }
        if id.starts_with("ytmusic:") {
            let (mut playlist, tracks) = YouTubeMusic::new(auth.clone())
                .playlist_bundle(&id)
                .map_err(|e| format!("YouTube Music playlist failed: {e}"))?;
            if !tracks.is_empty() {
                playlist.track_count = tracks.len() as u32;
            }
            let _ = db.insert_playlist(&playlist);
            persist_playlist_tracks(&db, &id, &tracks);
            Ok(PlaylistDto::from(playlist))
        } else if id.starts_with("spotify:") {
            let sp = Spotify::new(auth.clone());
            let mut playlist = sp
                .playlist_info(&id)
                .map_err(|e| format!("Spotify playlist failed: {e}"))?;
            let tracks = sp.playlist_tracks(&id).unwrap_or_default();
            if !tracks.is_empty() {
                playlist.track_count = tracks.len() as u32;
            }
            let _ = db.insert_playlist(&playlist);
            persist_playlist_tracks(&db, &id, &tracks);
            Ok(PlaylistDto::from(playlist))
        } else {
            let cached = db
                .get_playlist(&id)
                .ok()
                .flatten()
                .ok_or_else(|| format!("playlist {id} not found"))?;
            Ok(PlaylistDto::from(cached))
        }
    })
    .await
    .map_err(|e| format!("import task failed: {e}"))?
}

#[tauri::command]
pub fn get_artists(db: State<'_, Database>) -> Result<Vec<Artist>, String> {
    let tracks = db.get_all_tracks().map_err(|e| e.to_string())?;
    let mut map: HashMap<String, Artist> = HashMap::new();
    for track in tracks {
        let name = track.artist.trim().to_string();
        if name.is_empty() {
            continue;
        }
        let key = name.to_lowercase();
        match map.get_mut(&key) {
            Some(artist) => {
                if artist.thumbnail.is_none() && track.thumbnail.is_some() {
                    artist.thumbnail = track.thumbnail;
                }
            }
            None => {
                map.insert(
                    key,
                    Artist {
                        id: format!("artist:{}", name.to_lowercase().replace(' ', "-")),
                        name,
                        thumbnail: track.thumbnail,
                        source: track.source,
                    },
                );
            }
        }
    }
    let mut out: Vec<Artist> = map.into_values().collect();
    out.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    Ok(out)
}

#[tauri::command]
pub fn get_albums(db: State<'_, Database>) -> Result<Vec<Album>, String> {
    let tracks = db.get_all_tracks().map_err(|e| e.to_string())?;
    let mut map: HashMap<String, Album> = HashMap::new();
    for track in tracks {
        let title = track.album.trim().to_string();
        if title.is_empty() {
            continue;
        }
        let artist = track.artist.trim().to_string();
        let key = format!("{}::{}", title.to_lowercase(), artist.to_lowercase());
        match map.get_mut(&key) {
            Some(album) => {
                if album.thumbnail.is_none() && track.thumbnail.is_some() {
                    album.thumbnail = track.thumbnail;
                }
            }
            None => {
                map.insert(
                    key,
                    Album {
                        id: format!("album:{}", title.to_lowercase().replace(' ', "-")),
                        title,
                        artist,
                        year: None,
                        thumbnail: track.thumbnail,
                        source: track.source,
                    },
                );
            }
        }
    }
    let mut out: Vec<Album> = map.into_values().collect();
    out.sort_by(|a, b| {
        a.title
            .to_lowercase()
            .cmp(&b.title.to_lowercase())
            .then_with(|| a.artist.to_lowercase().cmp(&b.artist.to_lowercase()))
    });
    Ok(out)
}

#[tauri::command]
pub fn get_recent_tracks(db: State<'_, Database>) -> Result<Vec<Track>, String> {
    db.get_recent_tracks(12).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_liked_tracks(db: State<'_, Database>) -> Result<Vec<String>, String> {
    db.get_liked_tracks().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn set_liked(
    db: State<'_, Database>,
    auth: State<'_, Arc<AuthStore>>,
    track_id: String,
    liked: bool,
) -> Result<(), String> {
    db.set_liked(&track_id, liked).map_err(|e| e.to_string())?;
    if track_id.starts_with("spotify:") {
        let store = auth.inner().clone();
        if store.snapshot().spotify_connected() {
            let _ = Spotify::new(store).set_liked(&track_id, liked);
        }
    }
    Ok(())
}

// --- Sync & storage ---

#[tauri::command]
pub async fn sync_providers(
    db: State<'_, Database>,
    auth: State<'_, Arc<AuthStore>>,
) -> Result<SyncReport, String> {
    let db = db.inner().clone();
    let auth = auth.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let engine = Sync::from_auth(auth.clone());
        if !engine.is_configured() {
            return Err("Connect Spotify or YouTube Music to sync.".to_string());
        }
        let report = engine
            .sync_into(&db)
            .map_err(|e| format!("sync failed: {e}"))?;
        let now = divine_core::models::now().to_rfc3339();
        let _ = db.set_sync_state("last_sync", &now);
        let status = if report.success {
            "ok".to_string()
        } else {
            report
                .error
                .clone()
                .unwrap_or_else(|| "partial".to_string())
        };
        let _ = db.set_sync_state("sync_status", &status);
        let _ = db.set_sync_state("spotify_tracks", &report.spotify_tracks.to_string());
        let _ = db.set_sync_state("spotify_playlists", &report.spotify_playlists.to_string());
        let _ = db.set_sync_state(
            "youtube_music_tracks",
            &report.youtube_music_tracks.to_string(),
        );
        let _ = db.set_sync_state(
            "youtube_music_playlists",
            &report.youtube_music_playlists.to_string(),
        );
        Ok(report)
    })
    .await
    .map_err(|e| format!("sync task failed: {e}"))?
}

#[tauri::command]
pub fn get_sync_state(db: State<'_, Database>) -> Result<SyncStateDto, String> {
    let get = |key: &str| db.get_sync_state(key).ok().flatten();
    let parse_u32 = |key: &str| {
        get(key)
            .and_then(|v| v.parse::<u32>().ok())
            .unwrap_or(0)
    };
    Ok(SyncStateDto {
        status: get("sync_status").unwrap_or_else(|| "idle".to_string()),
        last_sync: get("last_sync"),
        spotify_tracks: parse_u32("spotify_tracks"),
        spotify_playlists: parse_u32("spotify_playlists"),
        youtube_music_tracks: parse_u32("youtube_music_tracks"),
        youtube_music_playlists: parse_u32("youtube_music_playlists"),
    })
}

#[tauri::command]
pub fn get_storage_info(db: State<'_, Database>) -> Result<StorageInfo, String> {
    let (track_count, bytes) = db.storage_stats().map_err(|e| e.to_string())?;
    Ok(StorageInfo { bytes, track_count })
}

#[tauri::command]
pub fn clear_cache(db: State<'_, Database>) -> Result<StorageInfo, String> {
    db.clear_provider_cache().map_err(|e| e.to_string())?;
    let (track_count, bytes) = db.storage_stats().map_err(|e| e.to_string())?;
    Ok(StorageInfo { bytes, track_count })
}
