use divine_core::{
    auth::AuthStore,
    db::{Database, DayDetail, ListeningStats},
    models::{Playlist, Track},
};
use divine_providers::{
    metadata, spotify::Spotify, youtube_music::YouTubeMusic, Provider,
};
use serde::Serialize;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use tauri::{AppHandle, Emitter, State};

static HYDRATING: AtomicBool = AtomicBool::new(false);

/// Fill in missing title/artist/album/duration/artwork from public provider
/// metadata without blocking the command that asked for stats. When anything
/// was resolved the stats view is told to refresh.
pub fn kick_hydration(db: Database, app: AppHandle) {
    if HYDRATING.swap(true, Ordering::SeqCst) {
        return;
    }
    std::thread::spawn(move || {
        let resolved = metadata::hydrate_database(&db);
        HYDRATING.store(false, Ordering::SeqCst);
        if resolved > 0 {
            let _ = app.emit("metadata-hydrated", resolved);
        }
    });
}

#[tauri::command]
pub fn get_listening_stats(
    db: State<'_, Database>,
    app: AppHandle,
) -> Result<ListeningStats, String> {
    kick_hydration(db.inner().clone(), app);
    db.listening_stats().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_day_plays(
    db: State<'_, Database>,
    app: AppHandle,
    date: String,
) -> Result<DayDetail, String> {
    kick_hydration(db.inner().clone(), app);
    let trimmed = date.trim();
    if trimmed.len() != 10 || !trimmed.chars().all(|c| c.is_ascii_digit() || c == '-') {
        return Err("invalid date".to_string());
    }
    db.day_detail(trimmed).map_err(|e| e.to_string())
}

/// Record a play once the 20-second threshold (or completion of a shorter
/// track) has been crossed. Returns the row id so later progress can extend it.
#[tauri::command]
pub fn record_listen(
    db: State<'_, Database>,
    track_id: String,
    listened_ms: i64,
    #[allow(non_snake_case)] completed: Option<bool>,
) -> Result<i64, String> {
    let id = track_id.trim();
    if id.is_empty() {
        return Err("missing track id".to_string());
    }
    let listened = listened_ms.clamp(0, 7 * 24 * 60 * 60 * 1000);
    db.record_listen(id, listened, completed.unwrap_or(false))
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn update_listen(
    db: State<'_, Database>,
    play_id: i64,
    listened_ms: i64,
    #[allow(non_snake_case)] completed: Option<bool>,
) -> Result<(), String> {
    let listened = listened_ms.clamp(0, 7 * 24 * 60 * 60 * 1000);
    db.update_listen(play_id, listened, completed.unwrap_or(false))
        .map_err(|e| e.to_string())
}

#[derive(Debug, Clone, Serialize)]
pub struct PlaylistPage {
    pub playlist: Option<Playlist>,
    pub tracks: Vec<Track>,
    pub has_more: bool,
    pub loaded: u32,
    pub total: Option<u32>,
}

fn cont_key(playlist_id: &str) -> String {
    format!("yt_cont:{playlist_id}")
}

fn store_token(db: &Database, playlist_id: &str, token: Option<&str>) {
    let key = cont_key(playlist_id);
    match token {
        Some(t) if !t.trim().is_empty() => {
            let _ = db.set_sync_state(&key, t.trim());
        }
        _ => {
            let _ = db.set_sync_state(&key, "");
        }
    }
}

fn load_token(db: &Database, playlist_id: &str) -> Option<String> {
    db.get_sync_state(&cont_key(playlist_id))
        .ok()
        .flatten()
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty())
}

#[derive(Debug, Clone, Serialize)]
pub struct RadioPage {
    pub tracks: Vec<Track>,
    pub continuation: Option<String>,
}

#[tauri::command]
pub async fn get_radio_tracks(
    auth: State<'_, Arc<AuthStore>>,
    video_id: String,
    query: Option<String>,
    limit: Option<u32>,
) -> Result<RadioPage, String> {
    let auth = auth.inner().clone();
    let lim = limit.unwrap_or(50).clamp(1, 100);
    tauri::async_runtime::spawn_blocking(move || {
        let yt = YouTubeMusic::new(auth);
        let raw = video_id.trim();
        if raw.is_empty() {
            return Err("missing radio seed track".to_string());
        }
        let seed = if raw.starts_with("ytmusic:") {
            raw.to_string()
        } else if let Some(q) = query
            .as_deref()
            .map(str::trim)
            .filter(|q| !q.is_empty())
        {
            match yt.search(q, 8) {
                Ok(results) => match results.into_iter().find(|t| t.id.starts_with("ytmusic:")) {
                    Some(track) => track.id,
                    None => {
                        return Ok(RadioPage {
                            tracks: Vec::new(),
                            continuation: None,
                        })
                    }
                },
                Err(_) => {
                    return Ok(RadioPage {
                        tracks: Vec::new(),
                        continuation: None,
                    })
                }
            }
        } else {
            return Ok(RadioPage {
                tracks: Vec::new(),
                continuation: None,
            });
        };
        let (tracks, continuation) = yt
            .radio_tracks(&seed, lim)
            .map_err(|e| format!("YouTube Music radio failed: {e:#}"))?;
        Ok(RadioPage {
            tracks,
            continuation,
        })
    })
    .await
    .map_err(|e| format!("radio task failed: {e}"))?
}

#[tauri::command]
pub async fn get_radio_continuation(
    auth: State<'_, Arc<AuthStore>>,
    continuation: String,
    limit: Option<u32>,
) -> Result<RadioPage, String> {
    let auth = auth.inner().clone();
    let lim = limit.unwrap_or(50).clamp(1, 100);
    tauri::async_runtime::spawn_blocking(move || {
        let yt = YouTubeMusic::new(auth);
        let (tracks, next) = yt
            .radio_continuation(&continuation, lim)
            .map_err(|e| format!("YouTube Music radio continuation failed: {e:#}"))?;
        Ok(RadioPage {
            tracks,
            continuation: next,
        })
    })
    .await
    .map_err(|e| format!("radio task failed: {e}"))?
}

#[tauri::command]
pub async fn get_playlist_tracks_page(
    db: State<'_, Database>,
    auth: State<'_, Arc<AuthStore>>,
    playlist_id: String,
    offset: u32,
    limit: u32,
    refresh: Option<bool>,
) -> Result<PlaylistPage, String> {
    let db = db.inner().clone();
    let auth = auth.inner().clone();
    let limit = limit.clamp(1, 300);
    let refresh = refresh.unwrap_or(false);
    tauri::async_runtime::spawn_blocking(move || {
        let id = playlist_id.trim().to_string();
        if id.is_empty() {
            return Err("missing playlist id".to_string());
        }
        let id = if id.starts_with("youtube:") {
            crate::commands::normalize_youtube_import_id(&id)
                .ok_or_else(|| format!("invalid YouTube playlist id: {id}"))?
        } else {
            id
        };
        if id.starts_with("ytmusic:") {
            ytmusic_page(&db, &auth, &id, offset, limit, refresh)
        } else if id.starts_with("spotify:") {
            spotify_page(&db, &auth, &id, offset, limit, refresh)
        } else if id.starts_with("youtube:") {
            youtube_page(&db, &auth, &id, offset, limit, refresh)
        } else {
            let mut tracks = db
                .get_playlist_tracks_range(&id, offset, limit)
                .map_err(|e| e.to_string())?;
            crate::playlist_tools::ensure_local_thumbnails(&db, &mut tracks);
            let loaded = db.playlist_track_count(&id).unwrap_or(0);
            let has_more = (offset + tracks.len() as u32) < loaded;
            let mut playlist = db.get_playlist(&id).ok().flatten();
            if let Some(p) = playlist.as_mut() {
                let before_thumb = p.thumbnail.clone();
                let before_count = p.track_count;
                p.track_count = loaded;
                crate::playlist_tools::apply_local_playlist_cover(p, &tracks);
                if p.track_count != before_count || p.thumbnail != before_thumb {
                    let _ = db.insert_playlist(p);
                }
                let _ = db.apply_playlist_edit(p);
            }
            if db.is_playlist_deleted(&id) {
                playlist = None;
            }
            Ok(PlaylistPage {
                playlist,
                tracks,
                has_more,
                loaded,
                total: None,
            })
        }
    })
    .await
    .map_err(|e| format!("playlist page task failed: {e}"))?
}

fn ytmusic_page(
    db: &Database,
    auth: &Arc<AuthStore>,
    id: &str,
    offset: u32,
    limit: u32,
    refresh: bool,
) -> Result<PlaylistPage, String> {
    if refresh {
        let _ = db.clear_playlist_provider_tracks(id);
        store_token(db, id, None);
    }
    let yt = YouTubeMusic::new(auth.clone());
    let mut provider_cached = db.playlist_provider_track_count(id).unwrap_or(0);

    if offset == 0 && provider_cached == 0 {
        let (playlist, tracks, next) = yt
            .playlist_first_page(id)
            .map_err(|e| format!("YouTube Music playlist failed: {e}"))?;
        persist_playlist(db, &playlist);
        if refresh {
            let _ = db.clear_playlist_provider_tracks(id);
        }
        let _ = db.append_playlist_tracks(id, &tracks);
        let _ = db.sort_playlist_provider_before_local(id);
        store_token(db, id, next.as_deref());
    } else if provider_cached < offset + limit {
        let mut guard = 0;
        while provider_cached < offset + limit && guard < 6 {
            guard += 1;
            let Some(token) = load_token(db, id) else {
                break;
            };
            match yt.playlist_more(&token) {
                Ok((tracks, next)) => {
                    if tracks.is_empty() && next.is_none() {
                        store_token(db, id, None);
                        break;
                    }
                    let _ = db.append_playlist_tracks(id, &tracks);
                    let _ = db.sort_playlist_provider_before_local(id);
                    store_token(db, id, next.as_deref());
                    let new_provider = db.playlist_provider_track_count(id).unwrap_or(0);
                    if new_provider == provider_cached && next.is_none() {
                        break;
                    }
                    provider_cached = new_provider;
                }
                Err(_) => break,
            }
        }
    }
    let _ = db.sort_playlist_provider_before_local(id);

    let tracks = db
        .get_playlist_tracks_range(id, offset, limit)
        .map_err(|e| e.to_string())?;
    let cached_after = db.playlist_track_count(id).unwrap_or(0);
    let has_more = (offset + tracks.len() as u32) < cached_after || load_token(db, id).is_some();
    let mut playlist = db.get_playlist(id).ok().flatten();
    if let Some(p) = playlist.as_mut() {
        if cached_after > p.track_count {
            p.track_count = cached_after;
            let _ = db.insert_playlist(p);
        }
        let _ = db.apply_playlist_edit(p);
    }
    if db.is_playlist_deleted(id) {
        playlist = None;
    }
    Ok(PlaylistPage {
        playlist,
        tracks,
        has_more,
        loaded: cached_after,
        total: None,
    })
}

fn youtube_page(
    db: &Database,
    auth: &Arc<AuthStore>,
    id: &str,
    offset: u32,
    limit: u32,
    refresh: bool,
) -> Result<PlaylistPage, String> {
    let yt = YouTubeMusic::new(auth.clone());
    let mut provider_cached = db.playlist_provider_track_count(id).unwrap_or(0);
    let mut fetch_error: Option<String> = None;

    if refresh || provider_cached == 0 {
        let first = if id.starts_with("youtube:video:") {
            yt.youtube_video_playlist(id)
                .map(|(playlist, tracks)| (playlist, tracks, None::<String>))
        } else {
            yt.youtube_playlist_first_page(id)
        };
        match first {
            Ok((playlist, tracks, next)) => {
                persist_playlist(db, &playlist);
                if refresh {
                    let _ = db.clear_playlist_provider_tracks(id);
                }
                let _ = db.append_playlist_tracks(id, &tracks);
                let _ = db.sort_playlist_provider_before_local(id);
                store_token(db, id, next.as_deref());
                provider_cached = db.playlist_provider_track_count(id).unwrap_or(0);
            }
            Err(e) => {
                fetch_error = Some(format!("YouTube playlist failed: {e}"));
            }
        }
    }
    let target = offset.saturating_add(limit);
    if fetch_error.is_none() && provider_cached < target {
        let mut guard = 0;
        while provider_cached < target && guard < 6 {
            guard += 1;
            let Some(token) = load_token(db, id) else {
                break;
            };
            match yt.youtube_playlist_more(&token) {
                Ok((tracks, next)) => {
                    if tracks.is_empty() && next.is_none() {
                        store_token(db, id, None);
                        break;
                    }
                    let _ = db.append_playlist_tracks(id, &tracks);
                    let _ = db.sort_playlist_provider_before_local(id);
                    store_token(db, id, next.as_deref());
                    let new_provider = db.playlist_provider_track_count(id).unwrap_or(0);
                    if new_provider == provider_cached && next.is_none() {
                        break;
                    }
                    provider_cached = new_provider;
                }
                Err(_) => break,
            }
        }
    }
    let _ = db.sort_playlist_provider_before_local(id);

    let tracks = db
        .get_playlist_tracks_range(id, offset, limit)
        .map_err(|e| e.to_string())?;
    let cached_after = db.playlist_track_count(id).unwrap_or(0);
    if let Some(e) = fetch_error {
        if cached_after == 0 {
            return Err(e);
        }
    }
    let has_more = offset.saturating_add(tracks.len() as u32) < cached_after
        || load_token(db, id).is_some();
    let mut playlist = db.get_playlist(id).ok().flatten();
    if let Some(p) = playlist.as_mut() {
        if cached_after > p.track_count {
            p.track_count = cached_after;
            let _ = db.insert_playlist(p);
        }
        let _ = db.apply_playlist_edit(p);
    }
    if db.is_playlist_deleted(id) {
        playlist = None;
    }
    Ok(PlaylistPage {
        playlist,
        tracks,
        has_more,
        loaded: cached_after,
        total: None,
    })
}

fn spotify_page(
    db: &Database,
    auth: &Arc<AuthStore>,
    id: &str,
    offset: u32,
    limit: u32,
    refresh: bool,
) -> Result<PlaylistPage, String> {
    let key = format!("sp_cont:{id}");
    let stored = db.get_sync_state(&key).ok().flatten();
    let mut raw_offset = stored
        .as_deref()
        .and_then(|v| v.trim().parse::<u32>().ok())
        .unwrap_or(0);
    let mut done = stored
        .as_deref()
        .map(|v| v.trim() == "done")
        .unwrap_or(false);

    if refresh {
        let _ = db.clear_playlist_provider_tracks(id);
        raw_offset = 0;
        done = false;
        let _ = db.set_sync_state(&key, "0");
    }

    if done && db.playlist_provider_zero_duration_count(id).unwrap_or(0) > 0 {
        let _ = db.clear_playlist_provider_tracks(id);
        raw_offset = 0;
        done = false;
        let _ = db.set_sync_state(&key, "0");
    }

    let sp = Spotify::new(auth.clone());
    let mut provider_cached = db.playlist_provider_track_count(id).unwrap_or(0);
    if provider_cached == 0 && (done || raw_offset > 0) {
        raw_offset = 0;
        done = false;
        let _ = db.set_sync_state(&key, "0");
    }
    let mut meta = db.get_playlist(id).ok().flatten();
    let mut total: Option<u32> = meta
        .as_ref()
        .map(|p| p.track_count)
        .filter(|n| *n > 0);
    if refresh || meta.is_none() {
        match sp.playlist_info(id) {
            Ok(playlist) => {
                meta = Some(playlist.clone());
                persist_playlist(db, &playlist);
                if playlist.track_count > 0 {
                    total = Some(playlist.track_count);
                }
            }
            Err(e) => {
                if provider_cached == 0 && meta.is_none() {
                    return Err(e.to_string());
                }
            }
        }
    }

    let want_end = offset.saturating_add(limit);
    let mut guard = 0u32;
    let mut fetch_error: Option<String> = None;
    while (provider_cached == 0 || provider_cached < want_end) && !done && guard < 8 {
        if let Some(t) = total {
            if raw_offset >= t {
                done = true;
                break;
            }
        }
        guard += 1;
        match sp.playlist_tracks_page(id, raw_offset, 50) {
            Ok((tracks, raw_count, page_total)) => {
                if page_total > 0 {
                    total = Some(page_total);
                    if let Some(m) = meta.as_mut() {
                        if m.track_count != page_total {
                            m.track_count = page_total;
                            persist_playlist(db, m);
                        }
                    } else {
                        let p = Playlist {
                            id: id.to_string(),
                            name: "Spotify Playlist".to_string(),
                            description: None,
                            thumbnail: None,
                            track_count: page_total,
                            source: divine_core::models::TrackSource::Spotify,
                            owner: String::new(),
                        };
                        persist_playlist(db, &p);
                        meta = Some(p);
                    }
                }
                if raw_count == 0 {
                    done = true;
                    break;
                }
                if !tracks.is_empty() {
                    let _ = db.append_playlist_tracks(id, &tracks);
                    let _ = db.sort_playlist_provider_before_local(id);
                }
                raw_offset = raw_offset.saturating_add(raw_count);
                provider_cached = db.playlist_provider_track_count(id).unwrap_or(0);
                if let Some(t) = total {
                    if raw_offset >= t {
                        done = true;
                    }
                }
            }
            Err(e) => {
                fetch_error = Some(e.to_string());
                break;
            }
        }
    }

    if !done {
        let _ = db.set_sync_state(&key, &raw_offset.to_string());
    } else {
        let _ = db.set_sync_state(&key, "done");
    }

    let _ = db.sort_playlist_provider_before_local(id);
    let tracks = db
        .get_playlist_tracks_range(id, offset, limit)
        .map_err(|e| e.to_string())?;
    if tracks.is_empty() && provider_cached == 0 {
        if let Some(e) = fetch_error {
            return Err(e);
        }
    }
    let cached_after = db.playlist_track_count(id).unwrap_or(0);
    let has_more = !done || (offset + tracks.len() as u32) < cached_after;
    if let Some(p) = meta.as_mut() {
        if cached_after > p.track_count {
            p.track_count = cached_after;
            let _ = db.insert_playlist(p);
        }
        let _ = db.apply_playlist_edit(p);
    }
    if db.is_playlist_deleted(id) {
        meta = None;
    }
    Ok(PlaylistPage {
        playlist: meta,
        tracks,
        has_more,
        loaded: cached_after,
        total,
    })
}

fn persist_playlist(db: &Database, playlist: &Playlist) {
    let _ = db.insert_playlist(playlist);
}
