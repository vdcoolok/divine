//! Tauri commands bridging Rust core/audio/providers to the Svelte frontend.

use divine_core::{
    auth::{
        has_complete_youtube_login_cookies, has_youtube_login_cookie, normalize_auth_value,
        normalize_data_sync_id, AuthState, AuthStore,
    },
    db::{fuzzy_search_score, normalize_search, search_track_identity, Database, PlaylistEdit},
    models::{Album, Artist, PlaybackState, Playlist, Track, TrackSource},
    settings::{Settings, SettingsState},
};
use divine_providers::{
    applemusic::AppleMusic,
    monochrome::{Monochrome, MonochromeCatalog, MonochromeSessionStatus, MonochromeSessionStore},
    Provider,
    spotify::Spotify,
    sync::{Sync, SyncReport},
    youtube_music::YouTubeMusic,
};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, Manager, State};

fn write_sink(tag: &str, msg: &str) {
    #[cfg(target_os = "android")]
    {
        use std::ffi::CString;
        unsafe extern "C" {
            fn __android_log_write(prio: i32, tag: *const std::ffi::c_char, text: *const std::ffi::c_char) -> i32;
        }
        if let (Ok(t), Ok(m)) = (CString::new(tag), CString::new(msg)) {
            unsafe {
                __android_log_write(4, t.as_ptr(), m.as_ptr());
            }
        }
    }
    #[cfg(not(target_os = "android"))]
    {
        eprintln!("[{tag}] {msg}");
    }
}

fn dlog(tag: &str, msg: &str) {
    crate::logging::push("info", tag, msg);
    write_sink(tag, msg);
}

fn derr(tag: &str, msg: &str) {
    crate::logging::push("error", tag, msg);
    write_sink(tag, msg);
}

macro_rules! dlog {
    ($tag:expr, $($arg:tt)*) => {
        dlog($tag, &format!($($arg)*))
    };
}

macro_rules! derr {
    ($tag:expr, $($arg:tt)*) => {
        derr($tag, &format!($($arg)*))
    };
}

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
    pub native: bool,
    pub ended: bool,
}

#[derive(Deserialize)]
pub struct SettingPayload {
    pub key: String,
    pub value: serde_json::Value,
}

#[derive(Debug, Serialize)]
pub struct PlaylistDto {
    pub id: String,
    pub name: String,
    pub description: Option<String>,
    pub thumbnail: Option<String>,
    pub track_count: u32,
    pub source: String,
    pub owner: String,
    #[serde(default)]
    pub archived: bool,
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
            archived: false,
        }
    }
}

pub(crate) fn playlist_dto(db: &Database, mut playlist: Playlist) -> Option<PlaylistDto> {
    let edit = db.get_playlist_edit(&playlist.id).ok().flatten();
    if edit.as_ref().map(|e| e.deleted).unwrap_or(false) {
        return None;
    }
    let _ = db.apply_playlist_edit(&mut playlist);
    let mut dto = PlaylistDto::from(playlist);
    dto.archived = edit.as_ref().map(|e| e.archived).unwrap_or(false);
    Some(dto)
}

#[derive(Debug, Clone, Serialize)]
pub struct AuthStatus {
    pub google_connected: bool,
    pub spotify_connected: bool,
    pub apple_music_connected: bool,
    pub youtube_account_name: Option<String>,
    pub youtube_account_email: Option<String>,
    pub youtube_account_channel_handle: Option<String>,
    pub youtube_account_thumbnail: Option<String>,
    pub spotify_account_name: Option<String>,
    pub spotify_account_thumbnail: Option<String>,
    pub apple_music_account_name: Option<String>,
}

fn auth_status_of(snapshot: &AuthState) -> AuthStatus {
    AuthStatus {
        google_connected: snapshot.google_connected(),
        spotify_connected: snapshot.spotify_connected(),
        apple_music_connected: snapshot.apple_music_connected(),
        youtube_account_name: snapshot.youtube_display_name(),
        youtube_account_email: snapshot.youtube_account_email.clone(),
        youtube_account_channel_handle: snapshot.youtube_account_channel_handle.clone(),
        youtube_account_thumbnail: snapshot.youtube_account_thumbnail.clone(),
        spotify_account_name: snapshot.spotify_account_name.clone(),
        spotify_account_thumbnail: snapshot.spotify_account_thumbnail.clone(),
        apple_music_account_name: snapshot.apple_music_account_name.clone(),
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
    pub apple_music_tracks: u32,
    pub apple_music_playlists: u32,
}

#[derive(Debug, Serialize)]
pub struct StorageInfo {
    pub bytes: u64,
    pub track_count: u64,
    pub download_bytes: u64,
    pub download_count: u64,
}

fn playback_info(p: &divine_audio::player::Player) -> PlaybackInfo {
    let ended = p.native_ended();
    let state = if ended {
        "stopped"
    } else {
        match p.state() {
            PlaybackState::Playing => "playing",
            PlaybackState::Paused => "paused",
            PlaybackState::Stopped => "stopped",
        }
    };
    PlaybackInfo {
        state: state.to_string(),
        track: p.current_track().cloned(),
        volume: p.volume(),
        position_ms: p.position(),
        native: p.has_native_engine(),
        ended,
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

#[tauri::command]
pub async fn get_auth_status(auth: State<'_, Arc<AuthStore>>) -> Result<AuthStatus, String> {
    Ok(auth_status_of(&auth.snapshot()))
}

#[tauri::command]
pub async fn complete_google_login(
    auth: State<'_, Arc<AuthStore>>,
    cookie: String,
    visitor_data: Option<String>,
    data_sync_id: Option<String>,
    auth_user: Option<u32>,
) -> Result<AuthStatus, String> {
    let store = auth.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let normalized_cookie = cookie.trim().to_string();
        if !has_youtube_login_cookie(Some(&normalized_cookie)) {
            return Err("YouTube login cookie is missing".to_string());
        }
        if !has_complete_youtube_login_cookies(Some(&normalized_cookie)) {
            return Err("YouTube login cookies are incomplete".to_string());
        }

        let normalized_visitor = normalize_auth_value(visitor_data.as_deref());
        let candidate_data_sync_id = normalize_data_sync_id(data_sync_id.as_deref());
        let initial = AuthState {
            youtube_cookies: Some(normalized_cookie.clone()),
            youtube_visitor_data: normalized_visitor.clone(),
            youtube_data_sync_id: candidate_data_sync_id.clone(),
            youtube_auth_user: auth_user,
            ..Default::default()
        };
        let verification = AuthState {
            youtube_data_sync_id: None,
            ..initial
        };

        let yt = YouTubeMusic::new(store.clone());
        let account = yt
            .account_info_for(&verification)
            .map_err(|e| e.to_string())?;
        let network_data_sync_id = yt
            .account_data_sync_id_for(&verification)
            .ok()
            .and_then(|value| normalize_data_sync_id(Some(&value)));
        let resolved_data_sync_id = network_data_sync_id
            .or(candidate_data_sync_id)
            .ok_or_else(|| "YouTube DataSyncId is missing".to_string())?;

        let status = store.update(|s| {
            s.clear_supabase();
            s.youtube_cookies = Some(normalized_cookie);
            s.youtube_visitor_data = normalized_visitor;
            s.youtube_data_sync_id = Some(resolved_data_sync_id);
            s.youtube_auth_user = auth_user;
            s.youtube_account_name = Some(account.name);
            s.youtube_account_email = account.email;
            s.youtube_account_channel_handle = account.channel_handle;
            s.youtube_account_thumbnail = account.thumbnail;
            s.youtube_preferred_client = None;
        });
        Ok(auth_status_of(&status))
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
pub async fn complete_apple_music_login(
    auth: State<'_, Arc<AuthStore>>,
    user_token: String,
    developer_token: Option<String>,
) -> Result<AuthStatus, String> {
    let store = auth.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let user_token = user_token.trim().to_string();
        if user_token.len() < 20 {
            return Err("Apple Music login did not return a valid media-user-token.".to_string());
        }
        let previous = store.snapshot();
        let provided_developer = developer_token
            .map(|v| v.trim().trim_start_matches("Bearer ").trim().to_string())
            .filter(|v| !v.is_empty());
        store.update(|s| {
            s.apple_music_user_token = Some(user_token.clone());
            if let Some(developer) = provided_developer.clone() {
                s.apple_music_developer_token = Some(developer);
            }
            s.apple_music_storefront = None;
            s.apple_music_account_name = None;
        });
        let apple = AppleMusic::new(store.clone());
        match apple.me() {
            Ok(_) => Ok(auth_status_of(&store.snapshot())),
            Err(e) => {
                store.update(|s| *s = previous);
                Err(format!("Apple Music login check failed: {e}"))
            }
        }
    })
    .await
    .map_err(|e| format!("login task failed: {e}"))?
}

#[tauri::command]
pub async fn logout(
    auth: State<'_, Arc<AuthStore>>,
    provider: Option<String>,
) -> Result<AuthStatus, String> {
    let store = auth.inner().clone();
    let status = store.update(|s| match provider.as_deref() {
        Some("google") => {
            s.clear_supabase();
            s.clear_google_legacy();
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
        Some("apple_music") | Some("apple") => {
            s.clear_apple_music();
        }
        _ => *s = AuthState::default(),
    });
    Ok(auth_status_of(&status))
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

pub(crate) fn local_path_from_track(track: &Track) -> Option<std::path::PathBuf> {
    let raw = track
        .stream_url
        .as_deref()
        .filter(|value| !value.trim().is_empty())
        .map(|value| value.to_string())
        .or_else(|| {
            track
                .id
                .strip_prefix("local:")
                .map(|value| value.to_string())
        })?;
    let trimmed = raw.trim();
    let path = trimmed.strip_prefix("file://").unwrap_or(trimmed);
    #[cfg(target_os = "windows")]
    let path = {
        let stripped = path.strip_prefix('/').unwrap_or(path);
        if stripped.as_bytes().get(1) == Some(&b':') {
            stripped.replace('/', "\\")
        } else {
            path.to_string()
        }
    };
    let path = std::path::PathBuf::from(path);
    if path.is_file() { Some(path) } else { None }
}

fn rank_tracks_for_query(query: &str, candidates: Vec<Track>, limit: usize) -> Vec<Track> {
    // Provider results already arrive in relevance/popularity order. Equal fuzzy scores keep
    // that order instead of falling back to alphabetical artist/title (which surfaced covers).
    let mut best: HashMap<String, (i64, usize, Track)> = HashMap::new();
    for (index, track) in candidates.into_iter().enumerate() {
        if track.id.is_empty() || track.title.trim().is_empty() {
            continue;
        }
        let score = fuzzy_search_score(query, &track.title, &track.artist, &track.album);
        if score <= 0 {
            continue;
        }
        let key = search_track_identity(&track);
        match best.get(&key) {
            Some((existing_score, _, _)) if *existing_score >= score => {}
            _ => {
                best.insert(key, (score, index, track));
            }
        }
    }
    let mut scored: Vec<(i64, usize, Track)> = best.into_values().collect();
    scored.sort_by(|(sa, ia, _), (sb, ib, _)| sb.cmp(sa).then_with(|| ia.cmp(ib)));
    scored
        .into_iter()
        .take(limit)
        .map(|(_, _, track)| track)
        .collect()
}

fn merge_artist_tracks(lists: Vec<Vec<Track>>, limit: usize) -> Vec<Track> {
    let mut seen_ids = HashSet::new();
    let mut seen_titles = HashSet::new();
    let mut out = Vec::new();
    for list in lists {
        for track in list {
            if track.id.is_empty() || track.title.trim().is_empty() {
                continue;
            }
            if !seen_ids.insert(track.id.clone()) {
                continue;
            }
            let title_key = norm_match_name(&track.title);
            if !seen_titles.insert(title_key) {
                continue;
            }
            out.push(track);
            if out.len() >= limit {
                return out;
            }
        }
    }
    out
}

pub(crate) const LOSSLESS_DOWNLOAD_QUALITY: &str = "Lossless (FLAC)";
pub(crate) const HIGH_DOWNLOAD_QUALITY: &str = "High (320kbps)";

pub(crate) fn requested_quality_is_lossless(quality: Option<&str>) -> bool {
    let Some(label) = quality else {
        return false;
    };
    let lower = label.to_ascii_lowercase();
    lower.contains("lossless") || lower.contains("flac")
}

fn monochrome_session_error(message: &str) -> bool {
    message.contains("MONOCHROME_SESSION_REQUIRED") || message.contains("MONOCHROME_SESSION_REJECTED")
}

fn monochrome_quality_label(quality: Option<&str>) -> String {
    match quality {
        Some(label) if !label.trim().is_empty() && !requested_quality_is_lossless(quality) => {
            label.to_string()
        }
        _ => LOSSLESS_DOWNLOAD_QUALITY.to_string(),
    }
}

#[derive(Debug, Clone)]
pub(crate) struct ResolvedTrackStream {
    pub url: String,
    pub user_agent: Option<String>,
    pub referer: Option<String>,
    /// Effective quality of the resolved stream after any provider fallback.
    pub quality: String,
    pub via_monochrome: bool,
}

fn monochrome_cache_key(track_id: &str) -> String {
    format!("mono:{track_id}")
}

/// Resolve a non-Monochrome track to a Monochrome lossless stream when the
/// catalog has a confident metadata match. Returns `Ok(None)` when there is no
/// match, the matched entry is unplayable, or no Monochrome session is
/// available so the caller can fall back to the original provider.
fn resolve_via_monochrome_match(
    track: &Track,
    db: &Database,
    monochrome: &Arc<MonochromeSessionStore>,
    quality: Option<&str>,
) -> Result<Option<ResolvedTrackStream>, String> {
    let mono = Monochrome::new(monochrome.clone());
    let cache_key = monochrome_cache_key(&track.id);
    let cached = db
        .get_stream_match(&cache_key)
        .ok()
        .flatten()
        .filter(|id| !id.trim().is_empty());
    if let Some(target) = cached.as_deref() {
        match mono.get_track_stream_with_quality(target, quality) {
            Ok(stream) => {
                dlog!("DivineRust", "monochrome cached match {} -> {}", track.id, target);
                return Ok(Some(ResolvedTrackStream {
                    url: stream.url,
                    user_agent: stream.user_agent,
                    referer: stream.referer,
                    quality: monochrome_quality_label(quality),
                    via_monochrome: true,
                }));
            }
            Err(err) if monochrome_session_error(&err.to_string()) => {
                dlog!(
                    "DivineRust",
                    "monochrome cached match {} -> {} skipped without session: {}",
                    track.id,
                    target,
                    err
                );
                return Ok(None);
            }
            Err(err) => {
                derr!(
                    "DivineRust",
                    "monochrome cached match {} -> {} failed: {}",
                    track.id,
                    target,
                    err
                );
            }
        }
    }
    let matched = match mono.find_best_match(
        &track.title,
        &track.artist,
        &track.album,
        track.duration_ms,
    ) {
        Ok(Some(matched)) => matched,
        Ok(None) => return Ok(None),
        Err(err) => {
            derr!("DivineRust", "monochrome match search failed for {}: {}", track.id, err);
            return Ok(None);
        }
    };
    if cached.as_deref() == Some(matched.id.as_str()) {
        return Ok(None);
    }
    match mono.get_track_stream_with_quality(&matched.id, quality) {
        Ok(stream) => {
            if let Err(save_err) = db.set_stream_match(&cache_key, &matched.id) {
                derr!(
                    "DivineRust",
                    "failed to persist monochrome match {} -> {}: {}",
                    track.id,
                    matched.id,
                    save_err
                );
            }
            dlog!(
                "DivineRust",
                "monochrome match {} -> {} ({} - {})",
                track.id,
                matched.id,
                matched.title,
                matched.artist
            );
            Ok(Some(ResolvedTrackStream {
                url: stream.url,
                user_agent: stream.user_agent,
                referer: stream.referer,
                quality: monochrome_quality_label(quality),
                via_monochrome: true,
            }))
        }
        Err(err) if monochrome_session_error(&err.to_string()) => {
            let _ = db.set_stream_match(&cache_key, &matched.id);
            dlog!(
                "DivineRust",
                "monochrome matched stream {} -> {} skipped without session: {}",
                track.id,
                matched.id,
                err
            );
            Ok(None)
        }
        Err(err) => {
            derr!(
                "DivineRust",
                "monochrome matched stream {} -> {} failed: {}",
                track.id,
                matched.id,
                err
            );
            Ok(None)
        }
    }
}

fn resolve_monochrome_fallback(
    track: &Track,
    db: &Database,
    auth: &Arc<AuthStore>,
    quality: Option<&str>,
) -> Result<ResolvedTrackStream, String> {
    let wants_lossless = quality.map_or(true, |label| requested_quality_is_lossless(Some(label)));
    let provider_quality = if wants_lossless {
        Some(HIGH_DOWNLOAD_QUALITY)
    } else {
        quality
    };
    let fallback_quality = if wants_lossless {
        HIGH_DOWNLOAD_QUALITY.to_string()
    } else {
        quality.unwrap_or(HIGH_DOWNLOAD_QUALITY).to_string()
    };
    let yt = YouTubeMusic::new(auth.clone());
    let stream = 'resolve: {
        if let Ok(Some(target)) = db.get_stream_match(&track.id) {
            match yt.get_track_stream_with_quality(&target, provider_quality) {
                Ok(stream) => {
                    dlog!(
                        "DivineRust",
                        "monochrome fallback cached match {} -> {}",
                        track.id,
                        target
                    );
                    break 'resolve stream;
                }
                Err(err) => {
                    derr!(
                        "DivineRust",
                        "monochrome fallback cached match {} -> {} failed: {}",
                        track.id,
                        target,
                        err
                    );
                }
            }
        }
        let (stream, matched) = yt
            .resolve_best_match_stream_with_quality(
                &track.title,
                &track.artist,
                &track.album,
                track.duration_ms,
                provider_quality,
            )
            .map_err(|e| format!("YouTube Music fallback failed: {e}"))?;
        if let Err(save_err) = db.set_stream_match(&track.id, &matched.id) {
            derr!(
                "DivineRust",
                "failed to persist monochrome fallback match {} -> {}: {}",
                track.id,
                matched.id,
                save_err
            );
        }
        dlog!(
            "DivineRust",
            "monochrome fallback match {} -> {} ({} - {})",
            track.id,
            matched.id,
            matched.title,
            matched.artist
        );
        stream
    };
    Ok(ResolvedTrackStream {
        url: stream.url,
        user_agent: stream.user_agent,
        referer: stream.referer,
        quality: fallback_quality,
        via_monochrome: false,
    })
}

pub(crate) fn resolve_youtube_audio_track_stream(
    track: &Track,
    auth: &Arc<AuthStore>,
    quality: Option<&str>,
) -> Result<ResolvedTrackStream, String> {
    let yt = YouTubeMusic::new(auth.clone());
    yt.get_youtube_audio_stream_with_quality(&track.id, quality)
        .map(|stream| ResolvedTrackStream {
            url: stream.url,
            user_agent: stream.user_agent,
            referer: stream.referer,
            quality: quality.unwrap_or(HIGH_DOWNLOAD_QUALITY).to_string(),
            via_monochrome: false,
        })
        .map_err(|e| {
            derr!("DivineRust", "youtube audio stream failed {}: {}", track.id, e);
            format!("YouTube audio stream failed: {e}")
        })
}

pub(crate) struct ResolvedVideoDownloadStream {
    pub video: ResolvedTrackStream,
    pub audio: Option<ResolvedTrackStream>,
}

pub(crate) fn resolve_youtube_video_track_stream(
    track: &Track,
    auth: &Arc<AuthStore>,
) -> Result<ResolvedVideoDownloadStream, String> {
    let yt = YouTubeMusic::new(auth.clone());
    match yt.get_adaptive_video_stream(&track.id) {
        Ok(pair) => Ok(ResolvedVideoDownloadStream {
            video: ResolvedTrackStream {
                url: pair.video.url,
                user_agent: pair.video.user_agent,
                referer: pair.video.referer,
                quality: pair.quality.clone(),
                via_monochrome: false,
            },
            audio: Some(ResolvedTrackStream {
                url: pair.audio.url,
                user_agent: pair.audio.user_agent,
                referer: pair.audio.referer,
                quality: pair.quality,
                via_monochrome: false,
            }),
        }),
        Err(adaptive_err) => {
            derr!(
                "DivineRust",
                "youtube adaptive video stream failed {}: {}; trying muxed fallback",
                track.id,
                adaptive_err
            );
            yt.get_video_stream(&track.id)
                .map(|stream| ResolvedVideoDownloadStream {
                    video: ResolvedTrackStream {
                        url: stream.url,
                        user_agent: stream.user_agent,
                        referer: stream.referer,
                        quality: "360p".to_string(),
                        via_monochrome: false,
                    },
                    audio: None,
                })
                .map_err(|fallback_err| {
                    derr!(
                        "DivineRust",
                        "youtube video stream failed {}: {}; fallback: {}",
                        track.id,
                        adaptive_err,
                        fallback_err
                    );
                    format!("YouTube video stream failed: {adaptive_err}; fallback: {fallback_err}")
                })
        }
    }
}

pub(crate) fn resolve_track_stream_with_options(
    source: &TrackSource,
    track: &Track,
    db: &Database,
    auth: &Arc<AuthStore>,
    monochrome: &Arc<MonochromeSessionStore>,
    quality: Option<&str>,
    prefer_monochrome: bool,
) -> Result<ResolvedTrackStream, String> {
    match source {
        TrackSource::Monochrome => {
            match Monochrome::new(monochrome.clone())
                .get_track_stream_with_quality(&track.id, quality)
            {
                Ok(stream) => Ok(ResolvedTrackStream {
                    url: stream.url,
                    user_agent: stream.user_agent,
                    referer: stream.referer,
                    quality: monochrome_quality_label(quality),
                    via_monochrome: true,
                }),
                Err(err) => {
                    derr!(
                        "DivineRust",
                        "monochrome stream failed {}: {}; falling back to YouTube Music",
                        track.id,
                        err
                    );
                    resolve_monochrome_fallback(track, db, auth, quality).map_err(|fallback_err| {
                        format!("Monochrome stream failed: {err}; {fallback_err}")
                    })
                }
            }
        }
        TrackSource::Local => {
            let local = if let Some(url) = track.stream_url.clone().filter(|u| !u.is_empty()) {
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
            };
            Ok(ResolvedTrackStream {
                url: local,
                user_agent: None,
                referer: None,
                quality: "Local".to_string(),
                via_monochrome: false,
            })
        }
        TrackSource::YouTube => {
            let yt = YouTubeMusic::new(auth.clone());
            let audio_stream = || {
                yt.get_youtube_audio_stream_with_quality(&track.id, quality)
                    .map(|stream| ResolvedTrackStream {
                        url: stream.url,
                        user_agent: stream.user_agent,
                        referer: stream.referer,
                        quality: quality.unwrap_or(HIGH_DOWNLOAD_QUALITY).to_string(),
                        via_monochrome: false,
                    })
                    .map_err(|e| {
                        derr!("DivineRust", "youtube audio stream failed {}: {}", track.id, e);
                        format!("YouTube audio stream failed: {e}")
                    })
            };
            if cfg!(target_os = "android") {
                return audio_stream();
            }
            match yt.get_video_stream(&track.id) {
                Ok(stream) => Ok(ResolvedTrackStream {
                    url: stream.url,
                    user_agent: stream.user_agent,
                    referer: stream.referer,
                    quality: "360p".to_string(),
                    via_monochrome: false,
                }),
                Err(video_err) => {
                    derr!(
                        "DivineRust",
                        "youtube video stream failed {}: {}; falling back to audio",
                        track.id,
                        video_err
                    );
                    audio_stream().map_err(|audio_err| {
                        format!("{audio_err}; YouTube video stream failed: {video_err}")
                    })
                }
            }
        }
        TrackSource::YouTubeMusic | TrackSource::Spotify | TrackSource::AppleMusic => {
            let wants_lossless = requested_quality_is_lossless(quality);
            if prefer_monochrome || wants_lossless {
                match resolve_via_monochrome_match(track, db, monochrome, quality) {
                    Ok(Some(stream)) => return Ok(stream),
                    Ok(None) => {}
                    Err(session_error) => {
                        dlog!(
                            "DivineRust",
                            "monochrome match skipped for {}: {}",
                            track.id,
                            session_error
                        );
                    }
                }
            }
            let provider_quality = if wants_lossless {
                Some(HIGH_DOWNLOAD_QUALITY)
            } else {
                quality
            };
            let fallback_quality = if wants_lossless {
                HIGH_DOWNLOAD_QUALITY.to_string()
            } else {
                quality.unwrap_or(HIGH_DOWNLOAD_QUALITY).to_string()
            };
            if *source == TrackSource::YouTubeMusic {
                let stream = YouTubeMusic::new(auth.clone())
                    .get_track_stream_with_quality(&track.id, provider_quality)
                    .map_err(|e| {
                        derr!("DivineRust", "yt stream failed {}: {}", track.id, e);
                        format!("YouTube Music stream failed: {e}")
                    })?;
                return Ok(ResolvedTrackStream {
                    url: stream.url,
                    user_agent: stream.user_agent,
                    referer: stream.referer,
                    quality: fallback_quality,
                    via_monochrome: false,
                });
            }
            let yt = YouTubeMusic::new(auth.clone());
            let is_apple = *source == TrackSource::AppleMusic;
            let provider_label = if is_apple { "Apple Music" } else { "Spotify" };
            // Spotify/Apple previews are rate-limited or DRM-only; match the track
            // metadata straight to YouTube Music for full playback and reuse the
            // persisted match until YouTube stops serving it.
            let matched_stream: Result<divine_providers::TrackStream, String> = (|| {
                if let Ok(Some(target)) = db.get_stream_match(&track.id) {
                    match yt.get_track_stream_with_quality(&target, provider_quality) {
                        Ok(stream) => {
                            dlog!("DivineRust", "{} cached match {} -> {}", provider_label, track.id, target);
                            return Ok(stream);
                        }
                        Err(err) => {
                            derr!(
                                "DivineRust",
                                "{} cached match {} -> {} failed: {}",
                                provider_label,
                                track.id,
                                target,
                                err
                            );
                        }
                    }
                }
                let (stream, matched) = yt
                    .resolve_best_match_stream_with_quality(
                        &track.title,
                        &track.artist,
                        &track.album,
                        track.duration_ms,
                        provider_quality,
                    )
                    .map_err(|e| format!("{provider_label} stream failed: {e}"))?;
                if let Err(save_err) = db.set_stream_match(&track.id, &matched.id) {
                    derr!(
                        "DivineRust",
                        "failed to persist stream match {} -> {}: {}",
                        track.id,
                        matched.id,
                        save_err
                    );
                }
                dlog!(
                    "DivineRust",
                    "{} match {} -> {} ({} - {})",
                    provider_label,
                    track.id,
                    matched.id,
                    matched.title,
                    matched.artist
                );
                Ok(stream)
            })();
            let stream = match matched_stream {
                Ok(stream) => stream,
                Err(err) => {
                    // Apple Music has no DRM-free full streams; fall back to the
                    // catalog preview clip before giving up.
                    if is_apple {
                        let preview = AppleMusic::new(auth.clone())
                            .preview_url(&track.id)
                            .ok()
                            .flatten()
                            .or_else(|| track.stream_url.clone());
                        if let Some(url) = preview {
                            dlog!("DivineRust", "apple preview fallback for {}", track.id);
                            return Ok(ResolvedTrackStream {
                                url,
                                user_agent: None,
                                referer: None,
                                quality: "Preview".to_string(),
                                via_monochrome: false,
                            });
                        }
                    }
                    return Err(err);
                }
            };
            Ok(ResolvedTrackStream {
                url: stream.url,
                user_agent: stream.user_agent,
                referer: stream.referer,
                quality: fallback_quality,
                via_monochrome: false,
            })
        }
    }
}

#[tauri::command]
pub async fn play_track(
    app: AppHandle,
    player: State<'_, AudioPlayerState>,
    settings: State<'_, SettingsState>,
    db: State<'_, Database>,
    auth: State<'_, Arc<AuthStore>>,
    stream_proxy: State<'_, crate::stream_proxy::StreamProxy>,
    downloads: State<'_, crate::downloads::DownloadManager>,
    monochrome: State<'_, Arc<MonochromeSessionStore>>,
    payload: PlayTrackPayload,
) -> Result<PlaybackInfo, String> {
    let player_arc = player.player.clone();
    let settings_snapshot = settings.get();
    let db = db.inner().clone();
    let auth = auth.inner().clone();
    let proxy = stream_proxy.inner().clone();
    let download_manager = downloads.inner().clone();
    let monochrome_store = monochrome.inner().clone();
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
        if track.thumbnail.is_none() {
            if let Ok(Some(existing)) = db.get_track(&track.id) {
                track.thumbnail = existing.thumbnail;
            }
        }
        let cached_proxy = payload
            .stream_url
            .clone()
            .filter(|u| proxy.owns_url(u));
        let local_download = if source != TrackSource::Local {
            download_manager.local_file(&track.id)
        } else {
            None
        };
        let local_source_path = if source == TrackSource::Local {
            local_path_from_track(&track)
        } else {
            None
        };
        let native_path = if source == TrackSource::YouTube {
            None
        } else {
            local_source_path.clone().or_else(|| local_download.clone())
        };
        let playable_url = if let Some(path) = local_source_path {
            let proxied = proxy.register_file(&path);
            dlog!("DivineRust", "play_track {} local file={}", track.id, proxied);
            track.stream_url = Some(format!("file://{}", path.to_string_lossy()));
            proxied
        } else if let Some(path) = local_download {
            let proxied = proxy.register_file(&path);
            dlog!("DivineRust", "play_track {} offline local={}", track.id, proxied);
            track.stream_url = None;
            proxied
        } else if let Some(proxied) = cached_proxy.clone() {
            track.stream_url = None;
            proxied
        } else {
            let stream = resolve_track_stream_with_options(
                &source,
                &track,
                &db,
                &auth,
                &monochrome_store,
                None,
                settings_snapshot.monochrome_streaming,
            )?;
            let via_monochrome = stream.via_monochrome;
            let (url, user_agent, referer) = (stream.url, stream.user_agent, stream.referer);
            dlog!("DivineRust", "play_track {} src={} via_monochrome={} url={}", track.id, track.source.as_str(), via_monochrome, &url.chars().take(90).collect::<String>());
            if url.starts_with("http://") || url.starts_with("https://") {
                let proxied = proxy.register(&url, user_agent.as_deref(), referer.as_deref());
                dlog!("DivineRust", "play_track {} proxy={}", track.id, proxied);
                track.stream_url = Some(url);
                proxied
            } else {
                track.stream_url = Some(url.clone());
                url
            }
        };
        let _ = db.insert_track(&track);
        let mut playable = track;
        playable.stream_url = Some(playable_url);
        let info = {
            let mut p = player_arc.lock().map_err(|e| e.to_string())?;
            let mut native_started = false;
            #[cfg(not(target_os = "android"))]
            if let Some(path) = native_path {
                let request = divine_audio::player::NativePlayRequest {
                    path: &path,
                    pcm_mode: &settings_snapshot.output_pcm_mode,
                    sample_rate_policy: &settings_snapshot.sample_rate_policy,
                    bit_perfect_mode: &settings_snapshot.bit_perfect_mode,
                    convert_for_limited_dac: settings_snapshot.convert_for_limited_dac,
                    output_device: &settings_snapshot.output_device,
                    prefer_usb_dac: settings_snapshot.prefer_usb_dac,
                    volume: p.volume(),
                    start_ms: 0,
                };
                match p.play_file(playable.clone(), request) {
                    Ok(()) => {
                        dlog!("DivineRust", "play_track {} native local={}", playable.id, path.display());
                        native_started = true;
                    }
                    Err(e) => {
                        derr!("DivineRust", "native playback failed for {}: {e}", playable.id);
                    }
                }
            }
            #[cfg(target_os = "android")]
            let _ = &native_path;
            if !native_started {
                p.play(playable);
            }
            playback_info(&p)
        };
        emit_playback(&app, &info);
        Ok(info)
    })
    .await
    .map_err(|e| format!("playback task failed: {e}"))?
}

#[tauri::command]
pub async fn prefetch_track_stream(
    settings: State<'_, SettingsState>,
    db: State<'_, Database>,
    auth: State<'_, Arc<AuthStore>>,
    stream_proxy: State<'_, crate::stream_proxy::StreamProxy>,
    downloads: State<'_, crate::downloads::DownloadManager>,
    monochrome: State<'_, Arc<MonochromeSessionStore>>,
    payload: PlayTrackPayload,
) -> Result<Option<String>, String> {
    let settings_snapshot = settings.get();
    let db = db.inner().clone();
    let auth = auth.inner().clone();
    let proxy = stream_proxy.inner().clone();
    let download_manager = downloads.inner().clone();
    let monochrome_store = monochrome.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let source = TrackSource::from_str_loose(&payload.source);
        let track = Track {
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
            return Ok(None);
        }
        if source == TrackSource::Local {
            return Ok(payload
                .stream_url
                .filter(|u| !u.is_empty() && !u.starts_with("http://127.0.0.1:")));
        }
        if let Some(path) = download_manager.local_file(&track.id) {
            dlog!("DivineRust", "prefetch_track {} offline local", track.id);
            return Ok(Some(proxy.register_file(&path)));
        }
        let stream = resolve_track_stream_with_options(
            &source,
            &track,
            &db,
            &auth,
            &monochrome_store,
            None,
            settings_snapshot.monochrome_streaming,
        )?;
        let (url, user_agent, referer) = (stream.url, stream.user_agent, stream.referer);
        let playable = if url.starts_with("http://") || url.starts_with("https://") {
            proxy.register(&url, user_agent.as_deref(), referer.as_deref())
        } else {
            url
        };
        dlog!("DivineRust", "prefetch_track {} ready", track.id);
        Ok(Some(playable))
    })
    .await
    .map_err(|e| format!("prefetch task failed: {e}"))?
}

#[tauri::command]
pub fn pause_track(app: AppHandle, player: State<'_, AudioPlayerState>) -> Result<PlaybackInfo, String> {
    let info = {
        let mut p = player.player.lock().map_err(|e| e.to_string())?;
        p.pause()?;
        playback_info(&p)
    };
    emit_playback(&app, &info);
    Ok(info)
}

#[tauri::command]
pub fn resume_track(app: AppHandle, player: State<'_, AudioPlayerState>) -> Result<PlaybackInfo, String> {
    let info = {
        let mut p = player.player.lock().map_err(|e| e.to_string())?;
        p.resume()?;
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
pub fn proxy_image_url(
    stream_proxy: State<'_, crate::stream_proxy::StreamProxy>,
    url: String,
) -> Result<String, String> {
    let trimmed = url.trim();
    if trimmed.is_empty() {
        return Err("missing image url".to_string());
    }
    if !(trimmed.starts_with("http://") || trimmed.starts_with("https://")) {
        return Err("unsupported image url".to_string());
    }
    Ok(stream_proxy.register(trimmed, None, None))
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

// --- Lyrics ---

#[tauri::command]
pub async fn fetch_lyrics(
    track_id: String,
    title: String,
    artist: String,
    duration_seconds: f64,
) -> Result<Option<divine_providers::lyrics::LyricsResult>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        divine_providers::lyrics::fetch_lyrics(&track_id, &title, &artist, duration_seconds)
    })
    .await
    .map_err(|e| format!("lyrics task failed: {e}"))
}

#[tauri::command]
pub async fn fetch_lyrics_provider(
    track_id: String,
    title: String,
    artist: String,
    duration_seconds: f64,
    provider: String,
) -> Result<Option<divine_providers::lyrics::LyricsResult>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        divine_providers::lyrics::fetch_lyrics_with_provider(
            &track_id,
            &title,
            &artist,
            duration_seconds,
            Some(&provider),
        )
    })
    .await
    .map_err(|e| format!("lyrics task failed: {e}"))
}

#[derive(Clone, Serialize)]
struct LyricsOptionEvent {
    request_id: String,
    result: divine_providers::lyrics::LyricsResult,
}

#[tauri::command]
pub async fn fetch_lyrics_options(
    app: AppHandle,
    track_id: String,
    title: String,
    artist: String,
    duration_seconds: f64,
    request_id: Option<String>,
) -> Result<Vec<divine_providers::lyrics::LyricsResult>, String> {
    let request_id = request_id.unwrap_or_default();
    tauri::async_runtime::spawn_blocking(move || {
        divine_providers::lyrics::fetch_lyrics_options_stream(
            &track_id,
            &title,
            &artist,
            duration_seconds,
            |result| {
                let _ = app.emit(
                    "lyrics-option",
                    LyricsOptionEvent {
                        request_id: request_id.clone(),
                        result: result.clone(),
                    },
                );
            },
        )
    })
    .await
    .map_err(|e| format!("lyrics task failed: {e}"))
}

// --- Monochrome playback session ---

#[tauri::command]
pub fn get_monochrome_session_status(
    monochrome: State<'_, Arc<MonochromeSessionStore>>,
) -> MonochromeSessionStatus {
    monochrome.snapshot()
}

#[tauri::command]
pub async fn exchange_monochrome_token(
    monochrome: State<'_, Arc<MonochromeSessionStore>>,
    token: String,
) -> Result<MonochromeSessionStatus, String> {
    let store = monochrome.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let result = store.exchange_token(&token);
        match &result {
            Ok(status) => dlog!(
                "DivineRust",
                "monochrome session updated expires={} valid={}",
                status.expires,
                status.valid
            ),
            Err(err) => derr!("DivineRust", "monochrome session exchange failed: {}", err),
        }
        result
    })
    .await
    .map_err(|e| format!("monochrome session task failed: {e}"))?
}

#[tauri::command]
pub fn clear_monochrome_session(
    monochrome: State<'_, Arc<MonochromeSessionStore>>,
) -> MonochromeSessionStatus {
    let status = monochrome.clear();
    dlog!("DivineRust", "monochrome session cleared");
    status
}

// --- Search & Library ---

#[tauri::command]
pub async fn search_tracks(
    db: State<'_, Database>,
    auth: State<'_, Arc<AuthStore>>,
    monochrome: State<'_, Arc<MonochromeSessionStore>>,
    query: String,
    limit: u32,
) -> Result<Vec<Track>, String> {
    let db = db.inner().clone();
    let auth = auth.inner().clone();
    let monochrome_store = monochrome.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let lim = limit.clamp(1, 200) as usize;
        if query.trim().is_empty() {
            let mut all = db.get_all_tracks().map_err(|e| e.to_string())?;
            all.truncate(lim);
            return Ok(all);
        }
        let snapshot = auth.snapshot();
        let mut candidates: Vec<Track> = Vec::new();

        match YouTubeMusic::new(auth.clone()).search(&query, lim as u32) {
            Ok(tracks) => {
                cache_tracks(&db, &tracks);
                candidates.extend(tracks);
            }
            Err(_) => {}
        }
        if snapshot.spotify_connected() {
            if let Ok(tracks) = Spotify::new(auth.clone()).search(&query, lim as u32) {
                cache_tracks(&db, &tracks);
                candidates.extend(tracks);
            }
        }
        if snapshot.apple_music_connected() {
            if let Ok(tracks) = AppleMusic::new(auth.clone()).search(&query, lim as u32) {
                cache_tracks(&db, &tracks);
                candidates.extend(tracks);
            }
        }
        match Monochrome::new(monochrome_store).search(&query, lim as u32) {
            Ok(tracks) => {
                cache_tracks(&db, &tracks);
                candidates.extend(tracks);
            }
            Err(err) => {
                derr!("DivineRust", "monochrome search failed: {}", err);
            }
        }
        let local_limit = (lim.saturating_mul(8)).clamp(200, 1000) as u32;
        if let Ok(cached) = db.search_tracks(&query, local_limit) {
            candidates.extend(cached);
        }
        let results = rank_tracks_for_query(&query, candidates, lim);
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
        let mut fetched = false;

        if snapshot.youtube_connected() {
            match YouTubeMusic::new(auth.clone()).get_library() {
                Ok(tracks) => {
                    cache_tracks(&db, &tracks);
                    lists.push(tracks);
                    fetched = true;
                }
                Err(e) => errors.push(format!("YouTube Music: {e}")),
            }
        }
        if snapshot.spotify_connected() {
            match Spotify::new(auth.clone()).get_library() {
                Ok(tracks) => {
                    cache_tracks(&db, &tracks);
                    let liked_ids: Vec<String> = tracks
                        .iter()
                        .filter(|track| track.source == TrackSource::Spotify)
                        .map(|track| track.id.clone())
                        .collect();
                    let _ = db.replace_likes_with_prefix("spotify:", &liked_ids);
                    lists.push(tracks);
                    fetched = true;
                }
                Err(e) => errors.push(format!("Spotify: {e}")),
            }
        }
        if snapshot.apple_music_connected() {
            match AppleMusic::new(auth.clone()).get_library() {
                Ok(tracks) => {
                    cache_tracks(&db, &tracks);
                    let liked_ids: Vec<String> = tracks
                        .iter()
                        .filter(|track| track.source == TrackSource::AppleMusic)
                        .map(|track| track.id.clone())
                        .collect();
                    let _ = db.replace_likes_with_prefix("apple:", &liked_ids);
                    lists.push(tracks);
                    fetched = true;
                }
                Err(e) => errors.push(format!("Apple Music: {e}")),
            }
        }
        let cached = db.get_all_tracks().unwrap_or_default();
        if !fetched {
            if cached.is_empty() && !errors.is_empty() {
                return Err(errors.join("; "));
            }
            lists.push(cached);
        } else {
            let local: Vec<Track> = cached
                .into_iter()
                .filter(|t| t.source == TrackSource::Local)
                .collect();
            if !local.is_empty() {
                lists.push(local);
            }
        }
        Ok(merge_tracks(lists, 1000))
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
        let mut errors: Vec<String> = Vec::new();
        let mut youtube_failed = false;
        let mut spotify_failed = false;
        let mut apple_failed = false;
        let youtube_connected = snapshot.youtube_connected();
        let spotify_connected = snapshot.spotify_connected();
        let apple_connected = snapshot.apple_music_connected();

        let (yt_tx, yt_rx) = std::sync::mpsc::channel::<Result<Vec<Playlist>, String>>();
        if youtube_connected {
            let yt_auth = auth.clone();
            std::thread::spawn(move || {
                let result = YouTubeMusic::new(yt_auth)
                    .get_playlists()
                    .map_err(|e| e.to_string());
                let _ = yt_tx.send(result);
            });
        }

        let (sp_tx, sp_rx) = std::sync::mpsc::channel::<Result<Vec<Playlist>, String>>();
        if spotify_connected {
            let sp_auth = auth.clone();
            std::thread::spawn(move || {
                let result = Spotify::new(sp_auth)
                    .playlists_fast()
                    .map_err(|e| e.to_string());
                let _ = sp_tx.send(result);
            });
        }

        let (ap_tx, ap_rx) = std::sync::mpsc::channel::<Result<Vec<Playlist>, String>>();
        if apple_connected {
            let ap_auth = auth.clone();
            std::thread::spawn(move || {
                let result = AppleMusic::new(ap_auth)
                    .get_playlists()
                    .map_err(|e| e.to_string());
                let _ = ap_tx.send(result);
            });
        }

        // Provider calls run concurrently within one shared deadline. Poll both
        // channels together so a slow YouTube response cannot consume the whole
        // budget and starve Spotify with an instant timeout.
        let deadline = std::time::Instant::now() + std::time::Duration::from_millis(1500);
        let mut yt_pending = youtube_connected;
        let mut sp_pending = spotify_connected;
        let mut yt_result: Option<Result<Vec<Playlist>, String>> = None;
        let mut sp_result: Option<Result<Vec<Playlist>, String>> = None;
        while yt_pending || sp_pending {
            if yt_pending {
                match yt_rx.try_recv() {
                    Ok(result) => {
                        yt_result = Some(result);
                        yt_pending = false;
                    }
                    Err(std::sync::mpsc::TryRecvError::Disconnected) => {
                        yt_result = Some(Err("provider task stopped".to_string()));
                        yt_pending = false;
                    }
                    Err(std::sync::mpsc::TryRecvError::Empty) => {}
                }
            }
            if sp_pending {
                match sp_rx.try_recv() {
                    Ok(result) => {
                        sp_result = Some(result);
                        sp_pending = false;
                    }
                    Err(std::sync::mpsc::TryRecvError::Disconnected) => {
                        sp_result = Some(Err("provider task stopped".to_string()));
                        sp_pending = false;
                    }
                    Err(std::sync::mpsc::TryRecvError::Empty) => {}
                }
            }
            if !yt_pending && !sp_pending {
                break;
            }
            let remaining = deadline.saturating_duration_since(std::time::Instant::now());
            if remaining.is_zero() {
                break;
            }
            std::thread::sleep(remaining.min(std::time::Duration::from_millis(10)));
        }

        if youtube_connected {
            match yt_result.unwrap_or_else(|| Err("timed out".to_string())) {
                Ok(pls) => fetched.extend(pls),
                Err(e) => {
                    youtube_failed = true;
                    errors.push(format!("YouTube Music playlists: {e}"));
                }
            }
        }

        if spotify_connected {
            match sp_result.unwrap_or_else(|| Err("timed out".to_string())) {
                Ok(mut pls) => {
                    for playlist in &mut pls {
                        if playlist.track_count == 0 {
                            if let Ok(Some(cached)) = db.get_playlist(&playlist.id) {
                                if cached.track_count > 0 {
                                    playlist.track_count = cached.track_count;
                                }
                            }
                        }
                    }
                    if pls.iter().any(|p| p.track_count == 0) {
                        Spotify::new(auth.clone()).fill_missing_counts(&mut pls);
                    }
                    dlog!("DivineRust", "get_playlists spotify ok: {}", pls.iter().map(|p| format!("{}[{}]", p.name, p.track_count)).collect::<Vec<_>>().join(", "));
                    fetched.extend(pls);
                }
                Err(e) => {
                    derr!("DivineRust", "get_playlists spotify err: {}", e);
                    spotify_failed = true;
                    errors.push(format!("Spotify playlists: {e}"));
                }
            }
        }

        if apple_connected {
            // Apple's first call may scrape the web player for a developer token,
            // so it gets its own slightly longer budget instead of starving the
            // shared 1.5s window used by the other providers.
            let apple_deadline = std::time::Instant::now() + std::time::Duration::from_millis(8000);
            let mut apple_result: Option<Result<Vec<Playlist>, String>> = None;
            loop {
                match ap_rx.try_recv() {
                    Ok(result) => {
                        apple_result = Some(result);
                        break;
                    }
                    Err(std::sync::mpsc::TryRecvError::Disconnected) => {
                        apple_result = Some(Err("provider task stopped".to_string()));
                        break;
                    }
                    Err(std::sync::mpsc::TryRecvError::Empty) => {}
                }
                let remaining = apple_deadline.saturating_duration_since(std::time::Instant::now());
                if remaining.is_zero() {
                    break;
                }
                std::thread::sleep(remaining.min(std::time::Duration::from_millis(10)));
            }
            match apple_result.unwrap_or_else(|| Err("timed out".to_string())) {
                Ok(mut pls) => {
                    for playlist in &mut pls {
                        if playlist.track_count == 0 {
                            if let Ok(Some(cached)) = db.get_playlist(&playlist.id) {
                                if cached.track_count > 0 {
                                    playlist.track_count = cached.track_count;
                                }
                            }
                        }
                    }
                    fetched.extend(pls);
                }
                Err(e) => {
                    derr!("DivineRust", "get_playlists apple err: {}", e);
                    apple_failed = true;
                    errors.push(format!("Apple Music playlists: {e}"));
                }
            }
        }

        for playlist in &fetched {
            let _ = db.insert_playlist(playlist);
        }

        let mut playlists = fetched;
        let cached = db.get_all_playlists().unwrap_or_default();
        for playlist in cached {
            let matches_failed = (youtube_failed
                && playlist.source == TrackSource::YouTubeMusic)
                || (spotify_failed && playlist.source == TrackSource::Spotify)
                || (apple_failed && playlist.source == TrackSource::AppleMusic);
            if matches_failed
                || playlist.source == TrackSource::Local
                || playlist.source == TrackSource::YouTube
            {
                playlists.push(playlist);
            }
        }
        if playlists.is_empty() && !errors.is_empty() {
            return Err(errors.join("; "));
        }

        let mut seen = HashSet::new();
        let mut out: Vec<PlaylistDto> = Vec::new();
        for playlist in playlists {
            if seen.insert(playlist.id.clone()) {
                if let Some(dto) = playlist_dto(&db, playlist) {
                    out.push(dto);
                }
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
    app: AppHandle,
) -> Result<Vec<Track>, String> {
    let db = db.inner().clone();
    let auth = auth.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let snapshot = auth.snapshot();
        let mut lists: Vec<Vec<Track>> = Vec::new();
        let mut error: Option<String> = None;
        if snapshot.youtube_connected() {
            let cached = db.get_all_tracks().unwrap_or_default();
            if cached.is_empty() {
                // Fresh install: give the home feed a brief window. If it is
                // still running, let it finish in the background, cache its
                // tracks and ask Home to refresh.
                let (tx, rx) = std::sync::mpsc::channel();
                let yt_db = db.clone();
                let yt_auth = auth.clone();
                let yt_app = app.clone();
                std::thread::spawn(move || {
                    let result = YouTubeMusic::new(yt_auth).home_page();
                    if let Ok(tracks) = &result {
                        let known: HashSet<String> = yt_db
                            .get_all_tracks()
                            .unwrap_or_default()
                            .into_iter()
                            .map(|track| track.id)
                            .collect();
                        let fresh = tracks.iter().any(|track| !known.contains(&track.id));
                        cache_tracks(&yt_db, tracks);
                        if fresh {
                            let _ = yt_app.emit("library-updated", ());
                        }
                    }
                    let _ = tx.send(result);
                });
                match rx.recv_timeout(std::time::Duration::from_millis(3500)) {
                    Ok(Ok(tracks)) => lists.push(tracks),
                    Ok(Err(e)) => error = Some(e.to_string()),
                    Err(_) => {}
                }
            } else {
                // Cache-first: Home renders from cache immediately while the
                // feed refreshes in the background for the next visit.
                let yt_db = db.clone();
                let yt_auth = auth.clone();
                let yt_app = app.clone();
                std::thread::spawn(move || {
                    if let Ok(tracks) = YouTubeMusic::new(yt_auth).home_page() {
                        let known: HashSet<String> = yt_db
                            .get_all_tracks()
                            .unwrap_or_default()
                            .into_iter()
                            .map(|track| track.id)
                            .collect();
                        let fresh = tracks.iter().any(|track| !known.contains(&track.id));
                        cache_tracks(&yt_db, &tracks);
                        if fresh {
                            let _ = yt_app.emit("library-updated", ());
                        }
                    }
                });
            }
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
        let raw = playlist_id.trim().to_string();
        if raw.is_empty() {
            return Err("missing playlist id".to_string());
        }
        let id = if raw.starts_with("youtube:") {
            normalize_youtube_import_id(&raw)
                .ok_or_else(|| format!("invalid YouTube playlist id: {raw}"))?
        } else {
            raw
        };
        if id.starts_with("ytmusic:") {
            match YouTubeMusic::new(auth.clone()).playlist_bundle(&id) {
                Ok((mut playlist, tracks)) => {
                    let tracks = merge_local_additions(&db, &id, tracks);
                    if !tracks.is_empty() {
                        playlist.track_count = tracks.len() as u32;
                    }
                    let _ = db.insert_playlist(&playlist);
                    persist_playlist_tracks(&db, &id, &tracks);
                    Ok(tracks)
                }
                Err(e) => {
                    derr!("DivineRust", "get_playlist_tracks yt {} err: {}", id, e);
                    let cached = db.get_playlist_tracks(&id).unwrap_or_default();
                    if !cached.is_empty() {
                        Ok(cached)
                    } else {
                        Err(format!("YouTube Music playlist failed: {e}"))
                    }
                }
            }
        } else if id.starts_with("youtube:video:") {
            match YouTubeMusic::new(auth.clone()).youtube_video_playlist(&id) {
                Ok((mut playlist, tracks)) => {
                    let key = playlist.id.clone();
                    let tracks = merge_local_additions(&db, &key, tracks);
                    if !tracks.is_empty() {
                        playlist.track_count = tracks.len() as u32;
                    }
                    let _ = db.insert_playlist(&playlist);
                    persist_playlist_tracks(&db, &key, &tracks);
                    Ok(tracks)
                }
                Err(e) => {
                    derr!("DivineRust", "get_playlist_tracks youtube {} err: {}", id, e);
                    let cached = db.get_playlist_tracks(&id).unwrap_or_default();
                    if !cached.is_empty() {
                        Ok(cached)
                    } else {
                        Err(format!("YouTube playlist failed: {e}"))
                    }
                }
            }
        } else if id.starts_with("youtube:") {
            match YouTubeMusic::new(auth.clone()).youtube_playlist_bundle(&id) {
                Ok((mut playlist, tracks)) => {
                    let key = playlist.id.clone();
                    let tracks = merge_local_additions(&db, &key, tracks);
                    if !tracks.is_empty() {
                        playlist.track_count = tracks.len() as u32;
                    }
                    let _ = db.insert_playlist(&playlist);
                    persist_playlist_tracks(&db, &key, &tracks);
                    Ok(tracks)
                }
                Err(e) => {
                    derr!("DivineRust", "get_playlist_tracks youtube {} err: {}", id, e);
                    let cached = db.get_playlist_tracks(&id).unwrap_or_default();
                    if !cached.is_empty() {
                        Ok(cached)
                    } else {
                        Err(format!("YouTube playlist failed: {e}"))
                    }
                }
            }
        } else if id.starts_with("spotify:") {
            let sp = Spotify::new(auth.clone());
            match (|| -> Result<Vec<Track>, String> {
                let mut playlist = sp.playlist_info(&id).map_err(|e| e.to_string())?;
                let tracks = sp.playlist_tracks(&id).map_err(|e| e.to_string())?;
                let tracks = merge_local_additions(&db, &id, tracks);
                if !tracks.is_empty() {
                    playlist.track_count = tracks.len() as u32;
                }
                let _ = db.insert_playlist(&playlist);
                persist_playlist_tracks(&db, &id, &tracks);
                Ok(tracks)
            })() {
                Ok(tracks) => {
                    dlog!("DivineRust", "get_playlist_tracks spotify {} got {}", id, tracks.len());
                    Ok(tracks)
                }
                Err(e) => {
                    derr!("DivineRust", "get_playlist_tracks spotify {} err: {}", id, e);
                    let cached = db.get_playlist_tracks(&id).unwrap_or_default();
                    if !cached.is_empty() {
                        Ok(cached)
                    } else {
                        Err(format!("Spotify playlist failed: {e}"))
                    }
                }
            }
        } else if id.starts_with("apple:") {
            let apple = AppleMusic::new(auth.clone());
            match (|| -> Result<Vec<Track>, String> {
                let mut playlist = apple.playlist_info(&id).map_err(|e| e.to_string())?;
                let tracks = apple.playlist_tracks(&id).map_err(|e| e.to_string())?;
                let tracks = merge_local_additions(&db, &id, tracks);
                if !tracks.is_empty() {
                    playlist.track_count = tracks.len() as u32;
                }
                let _ = db.insert_playlist(&playlist);
                persist_playlist_tracks(&db, &id, &tracks);
                Ok(tracks)
            })() {
                Ok(tracks) => {
                    dlog!("DivineRust", "get_playlist_tracks apple {} got {}", id, tracks.len());
                    Ok(tracks)
                }
                Err(e) => {
                    derr!("DivineRust", "get_playlist_tracks apple {} err: {}", id, e);
                    let cached = db.get_playlist_tracks(&id).unwrap_or_default();
                    if !cached.is_empty() {
                        Ok(cached)
                    } else {
                        Err(format!("Apple Music playlist failed: {e}"))
                    }
                }
            }
        } else {
            let mut cached = db.get_playlist_tracks(&id).unwrap_or_default();
            if cached.is_empty() {
                Err(format!("unknown playlist source for {id}"))
            } else {
                crate::playlist_tools::ensure_local_thumbnails(&db, &mut cached);
                Ok(cached)
            }
        }
    })
    .await
    .map_err(|e| format!("playlist tracks task failed: {e}"))?
}

fn merge_local_additions(db: &Database, playlist_id: &str, mut tracks: Vec<Track>) -> Vec<Track> {
    let mut local: Vec<Track> = db
        .get_playlist_tracks(playlist_id)
        .unwrap_or_default()
        .into_iter()
        .filter(|track| track.source == TrackSource::Local || track.id.starts_with("local:"))
        .collect();
    crate::playlist_tools::ensure_local_thumbnails(db, &mut local);
    for track in local {
        if !tracks.iter().any(|existing| existing.id == track.id) {
            tracks.push(track);
        }
    }
    tracks
}

fn persist_playlist_tracks(db: &Database, playlist_id: &str, tracks: &[Track]) {
    let _ = db.clear_playlist_tracks(playlist_id);
    for (index, track) in tracks.iter().enumerate() {
        let _ = db.insert_track(track);
        let _ = db.insert_playlist_track(playlist_id, &track.id, index as u32);
    }
}

fn is_youtube_id_char(c: char) -> bool {
    c.is_ascii_alphanumeric() || c == '_' || c == '-'
}

fn valid_youtube_list_id(raw: &str) -> Option<String> {
    let list = raw.trim();
    if list.is_empty() || list.len() > 128 || !list.chars().all(is_youtube_id_char) {
        return None;
    }
    Some(list.to_string())
}

fn valid_youtube_video_id(raw: &str) -> Option<String> {
    let video = raw.trim();
    if video.len() == 11 && video.chars().all(is_youtube_id_char) {
        Some(video.to_string())
    } else {
        None
    }
}

fn strip_youtube_scheme(raw: &str) -> &str {
    if matches!(raw.get(..8), Some(prefix) if prefix.eq_ignore_ascii_case("https://")) {
        &raw[8..]
    } else if matches!(raw.get(..7), Some(prefix) if prefix.eq_ignore_ascii_case("http://")) {
        &raw[7..]
    } else {
        raw
    }
}

fn youtube_query_param(query: &str, key: &str) -> Option<String> {
    for pair in query.split('&') {
        let (name, value) = pair.split_once('=').unwrap_or((pair, ""));
        if name.eq_ignore_ascii_case(key) {
            return Some(value.to_string());
        }
    }
    None
}

fn strip_youtube_vl(raw: &str) -> &str {
    let mut value = raw.trim();
    while let Some(rest) = value.strip_prefix("VL") {
        value = rest.trim();
    }
    value.trim()
}

pub(crate) fn normalize_youtube_import_id(raw: &str) -> Option<String> {
    let input = raw.trim();
    if input.is_empty() {
        return None;
    }
    if input.starts_with("ytmusic:")
        || input.starts_with("spotify:")
        || input.starts_with("apple:")
    {
        return None;
    }
    if let Some(rest) = input.strip_prefix("youtube:video:") {
        let video = valid_youtube_video_id(rest)?;
        return Some(format!("youtube:video:{video}"));
    }
    if let Some(rest) = input.strip_prefix("youtube:") {
        let list = valid_youtube_list_id(strip_youtube_vl(rest))?;
        return Some(format!("youtube:{list}"));
    }
    let stripped = strip_youtube_scheme(input);
    let Some((authority, tail)) = stripped.split_once('/') else {
        if let Some(video) = valid_youtube_video_id(stripped) {
            return Some(format!("youtube:video:{video}"));
        }
        if stripped.starts_with("VL") {
            if let Some(list) = valid_youtube_list_id(strip_youtube_vl(stripped)) {
                return Some(format!("youtube:{list}"));
            }
        }
        if stripped.len() > 2 && stripped.starts_with("PL") {
            if let Some(list) = valid_youtube_list_id(stripped) {
                return Some(format!("youtube:{list}"));
            }
        }
        return None;
    };
    let authority = authority.rsplit('@').next().unwrap_or(authority);
    let host = authority
        .split(':')
        .next()
        .unwrap_or(authority)
        .to_ascii_lowercase();
    let tail = tail.split('#').next().unwrap_or(tail);
    let (path, query) = match tail.split_once('?') {
        Some((path, query)) => (path, query),
        None => (tail, ""),
    };
    match host.as_str() {
        "youtu.be" | "www.youtu.be" => {
            let video = path.split('/').find(|segment| !segment.is_empty())?;
            let video = valid_youtube_video_id(video)?;
            Some(format!("youtube:video:{video}"))
        }
        "youtube.com" | "www.youtube.com" | "m.youtube.com" => {
            let mut segments = path.split('/').filter(|segment| !segment.is_empty());
            let first = segments.next().unwrap_or("").to_ascii_lowercase();
            match first.as_str() {
                "playlist" => {
                    let raw_list = match youtube_query_param(query, "list") {
                        Some(value) => value,
                        None => segments.next().unwrap_or("").to_string(),
                    };
                    let list = valid_youtube_list_id(strip_youtube_vl(&raw_list))?;
                    Some(format!("youtube:{list}"))
                }
                "watch" => {
                    let video = youtube_query_param(query, "v")?;
                    let video = valid_youtube_video_id(&video)?;
                    Some(format!("youtube:video:{video}"))
                }
                "shorts" => {
                    let video = segments.next()?;
                    let video = valid_youtube_video_id(video)?;
                    Some(format!("youtube:video:{video}"))
                }
                _ => None,
            }
        }
        _ => None,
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
        let id = {
            let raw = playlist_id.trim();
            if raw.starts_with("ytmusic:")
                || raw.starts_with("spotify:")
                || raw.starts_with("apple:")
            {
                raw.to_string()
            } else if raw.starts_with("youtube:") {
                normalize_youtube_import_id(raw)
                    .ok_or_else(|| format!("invalid YouTube playlist id: {raw}"))?
            } else {
                normalize_youtube_import_id(raw).unwrap_or_else(|| raw.to_string())
            }
        };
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
            crate::playlist_tools::apply_local_playlist_cover(&mut playlist, &tracks);
            let _ = db.insert_playlist(&playlist);
            if let Some(edit) = db.get_playlist_edit(&id).ok().flatten() {
                if edit.deleted {
                    return Err("playlist was deleted".to_string());
                }
            }
            let _ = db.apply_playlist_edit(&mut playlist);
            Ok(PlaylistDto::from(playlist))
        } else if id.starts_with("youtube:video:") {
            let (mut playlist, tracks) = YouTubeMusic::new(auth.clone())
                .youtube_video_playlist(&id)
                .map_err(|e| format!("YouTube playlist failed: {e}"))?;
            if !tracks.is_empty() {
                playlist.track_count = tracks.len() as u32;
            }
            let _ = db.insert_playlist(&playlist);
            persist_playlist_tracks(&db, &playlist.id, &tracks);
            crate::playlist_tools::apply_local_playlist_cover(&mut playlist, &tracks);
            let _ = db.insert_playlist(&playlist);
            if let Some(edit) = db.get_playlist_edit(&playlist.id).ok().flatten() {
                if edit.deleted {
                    return Err("playlist was deleted".to_string());
                }
            }
            let _ = db.apply_playlist_edit(&mut playlist);
            Ok(PlaylistDto::from(playlist))
        } else if id.starts_with("youtube:") {
            let (mut playlist, tracks) = YouTubeMusic::new(auth.clone())
                .youtube_playlist_bundle(&id)
                .map_err(|e| format!("YouTube playlist failed: {e}"))?;
            if !tracks.is_empty() {
                playlist.track_count = tracks.len() as u32;
            }
            let _ = db.insert_playlist(&playlist);
            persist_playlist_tracks(&db, &playlist.id, &tracks);
            crate::playlist_tools::apply_local_playlist_cover(&mut playlist, &tracks);
            let _ = db.insert_playlist(&playlist);
            if let Some(edit) = db.get_playlist_edit(&playlist.id).ok().flatten() {
                if edit.deleted {
                    return Err("playlist was deleted".to_string());
                }
            }
            let _ = db.apply_playlist_edit(&mut playlist);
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
            crate::playlist_tools::apply_local_playlist_cover(&mut playlist, &tracks);
            let _ = db.insert_playlist(&playlist);
            if let Some(edit) = db.get_playlist_edit(&id).ok().flatten() {
                if edit.deleted {
                    return Err("playlist was deleted".to_string());
                }
            }
            let _ = db.apply_playlist_edit(&mut playlist);
            Ok(PlaylistDto::from(playlist))
        } else if id.starts_with("apple:") {
            let apple = AppleMusic::new(auth.clone());
            let mut playlist = apple
                .playlist_info(&id)
                .map_err(|e| format!("Apple Music playlist failed: {e}"))?;
            let tracks = apple.playlist_tracks(&id).unwrap_or_default();
            if !tracks.is_empty() {
                playlist.track_count = tracks.len() as u32;
            }
            let _ = db.insert_playlist(&playlist);
            persist_playlist_tracks(&db, &id, &tracks);
            crate::playlist_tools::apply_local_playlist_cover(&mut playlist, &tracks);
            let _ = db.insert_playlist(&playlist);
            if let Some(edit) = db.get_playlist_edit(&id).ok().flatten() {
                if edit.deleted {
                    return Err("playlist was deleted".to_string());
                }
            }
            let _ = db.apply_playlist_edit(&mut playlist);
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
pub async fn update_playlist_details(
    db: State<'_, Database>,
    playlist_id: String,
    name: Option<String>,
    description: Option<String>,
    thumbnail: Option<String>,
    archived: Option<bool>,
) -> Result<PlaylistDto, String> {
    let id = playlist_id.trim().to_string();
    if id.is_empty() {
        return Err("missing playlist id".to_string());
    }
    let mut edit = db.get_playlist_edit(&id).map_err(|e| e.to_string())?.unwrap_or_default();
    if edit.deleted {
        return Err("playlist was deleted".to_string());
    }
    if let Some(name) = name {
        let trimmed = name.trim().to_string();
        if trimmed.is_empty() {
            return Err("Playlist name cannot be empty".to_string());
        }
        edit.name = Some(trimmed);
    }
    if let Some(description) = description {
        edit.description = Some(description.trim().to_string());
    }
    if let Some(thumbnail) = thumbnail {
        edit.thumbnail = Some(thumbnail.trim().to_string());
    }
    if let Some(archived) = archived {
        edit.archived = archived;
    }
    db.upsert_playlist_edit(&id, &edit).map_err(|e| e.to_string())?;
    let mut playlist = db
        .get_playlist(&id)
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "playlist not found".to_string())?;
    // Local playlists are ordered by the base row's name, so keep that row in
    // sync with the edit overlay; otherwise a rename would reorder itself back
    // to the old name after the next reload.
    if playlist.source == TrackSource::Local {
        let _ = db.apply_playlist_edit(&mut playlist);
        let _ = db.insert_playlist(&playlist);
    }
    let mut dto = PlaylistDto::from(playlist);
    dto.archived = edit.archived;
    dto.name = edit.name.unwrap_or(dto.name);
    if let Some(description) = edit.description {
        dto.description = if description.is_empty() { None } else { Some(description) };
    }
    if let Some(thumbnail) = edit.thumbnail {
        dto.thumbnail = if thumbnail.is_empty() { None } else { Some(thumbnail) };
    }
    Ok(dto)
}

#[tauri::command]
pub async fn delete_playlist(
    db: State<'_, Database>,
    playlist_id: String,
) -> Result<(), String> {
    let id = playlist_id.trim().to_string();
    if id.is_empty() {
        return Err("missing playlist id".to_string());
    }
    let edit = PlaylistEdit {
        deleted: true,
        ..db.get_playlist_edit(&id).map_err(|e| e.to_string())?.unwrap_or_default()
    };
    db.upsert_playlist_edit(&id, &edit).map_err(|e| e.to_string())?;
    db.delete_playlist_local(&id).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub async fn get_artists(
    db: State<'_, Database>,
    auth: State<'_, Arc<AuthStore>>,
) -> Result<Vec<Artist>, String> {
    let db = db.inner().clone();
    let auth = auth.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let snapshot = auth.snapshot();
        if snapshot.youtube_connected() {
            if let Ok(artists) = YouTubeMusic::new(auth.clone()).library_artists() {
                return Ok(artists);
            }
        }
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
    })
    .await
    .map_err(|e| format!("artists task failed: {e}"))?
}

#[tauri::command]
pub async fn get_albums(
    db: State<'_, Database>,
    auth: State<'_, Arc<AuthStore>>,
) -> Result<Vec<Album>, String> {
    let db = db.inner().clone();
    let auth = auth.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let snapshot = auth.snapshot();
        if snapshot.youtube_connected() {
            if let Ok(albums) = YouTubeMusic::new(auth.clone()).library_albums() {
                return Ok(albums);
            }
        }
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
    })
    .await
    .map_err(|e| format!("albums task failed: {e}"))?
}

fn norm_match_name(value: &str) -> String {
    value
        .trim()
        .to_lowercase()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn name_slug(value: &str) -> String {
    norm_match_name(value).replace([' ', '/', '\\'], "-")
}

fn artist_name_relevance(name: &str, query: &str) -> Option<i64> {
    let score = fuzzy_search_score(query, name, "", "");
    if score > 0 {
        Some(score)
    } else {
        None
    }
}

fn credit_matches_artist(credit: &str, name: &str) -> bool {
    let credit_n = norm_match_name(credit);
    let target = norm_match_name(name);
    if credit_n.is_empty() || target.is_empty() {
        return false;
    }
    if credit_n == target {
        return true;
    }
    let is_boundary = |c: Option<char>| match c {
        Some(ch) => !ch.is_alphanumeric(),
        None => true,
    };
    let mut offset = 0usize;
    while let Some(found) = credit_n[offset..].find(&target) {
        let start = offset + found;
        let end = start + target.len();
        let before = credit_n[..start].chars().last();
        let after = credit_n[end..].chars().next();
        if is_boundary(before) && is_boundary(after) {
            return true;
        }
        offset = end;
        if offset >= credit_n.len() {
            break;
        }
    }
    false
}

fn album_title_key(value: &str) -> String {
    norm_match_name(value)
}

fn album_id_for(title: &str) -> String {
    format!("album:{}", name_slug(title))
}

fn fill_album_thumbs(album: &mut Album, tracks: &mut [Track]) {
    let cover = album
        .thumbnail
        .clone()
        .or_else(|| tracks.iter().find_map(|t| t.thumbnail.clone()));
    album.thumbnail = cover.clone();
    if let Some(cover) = cover {
        for track in tracks.iter_mut() {
            if track.thumbnail.is_none() {
                track.thumbnail = Some(cover.clone());
            }
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct BandMember {
    pub name: String,
    pub roles: Vec<String>,
    pub years: String,
    pub current: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct ArtistDetail {
    pub artist: Artist,
    pub tracks: Vec<Track>,
    pub albums: Vec<Album>,
    pub is_band: bool,
    pub members: Vec<BandMember>,
    #[serde(default)]
    pub bio: Option<String>,
    #[serde(default)]
    pub genres: Vec<String>,
}

fn fetch_band_info(name: &str) -> (bool, Vec<BandMember>) {
    let Ok(client) = reqwest::blocking::Client::builder()
        .timeout(std::time::Duration::from_secs(4))
        .build()
    else {
        return (false, Vec::new());
    };
    let ua = "Divine/1.0 (https://github.com/vdcoolok/divine)";
    let query = format!("artist:\"{}\"", name.replace('"', " "));
    let Some(search) = client
        .get("https://musicbrainz.org/ws/2/artist/")
        .header(reqwest::header::USER_AGENT, ua)
        .query(&[("query", query.as_str()), ("fmt", "json"), ("limit", "5")])
        .send()
        .ok()
        .and_then(|res| res.json::<serde_json::Value>().ok())
    else {
        return (false, Vec::new());
    };
    let target = norm_match_name(name);
    let Some(artist) = search["artists"].as_array().and_then(|items| {
        items.iter().find(|item| {
            norm_match_name(item["name"].as_str().unwrap_or("")) == target
                && item["type"].as_str().is_some()
        })
    }) else {
        return (false, Vec::new());
    };
    let artist_type = artist["type"].as_str().unwrap_or("");
    let is_band = matches!(artist_type, "Group" | "Orchestra" | "Choir");
    if !is_band {
        return (false, Vec::new());
    }
    let Some(mbid) = artist["id"].as_str().filter(|id| !id.is_empty()) else {
        return (true, Vec::new());
    };
    let Some(detail) = client
        .get(format!("https://musicbrainz.org/ws/2/artist/{mbid}"))
        .header(reqwest::header::USER_AGENT, ua)
        .query(&[("inc", "artist-rels"), ("fmt", "json")])
        .send()
        .ok()
        .and_then(|res| res.json::<serde_json::Value>().ok())
    else {
        return (true, Vec::new());
    };
    let mut members: Vec<BandMember> = Vec::new();
    if let Some(relations) = detail["relations"].as_array() {
        for rel in relations {
            if rel["type"].as_str() != Some("member of band") {
                continue;
            }
            let member_name = rel["artist"]["name"].as_str().unwrap_or("").trim().to_string();
            if member_name.is_empty() {
                continue;
            }
            let mut roles: Vec<String> = rel["attributes"]
                .as_array()
                .map(|attrs| {
                    attrs
                        .iter()
                        .filter_map(|a| a.as_str().map(|s| s.trim().to_string()))
                        .filter(|s| !s.is_empty())
                        .collect()
                })
                .unwrap_or_default();
            if roles.is_empty() {
                roles.push("Member".to_string());
            }
            let begin = rel["begin"].as_str().map(|s| s.chars().take(4).collect::<String>());
            let end = rel["end"].as_str().map(|s| s.chars().take(4).collect::<String>());
            let ended = rel["ended"].as_bool().unwrap_or(false);
            let current = !ended && end.is_none();
            let years = match (&begin, &end, current) {
                (Some(b), Some(e), _) => format!("{b}–{e}"),
                (None, Some(e), _) => format!("–{e}"),
                (Some(b), None, true) => format!("{b}–present"),
                (Some(b), None, false) => b.clone(),
                (None, None, true) => "Current".to_string(),
                (None, None, false) => String::new(),
            };
            if let Some(existing) = members.iter_mut().find(|m| m.name == member_name) {
                for role in roles {
                    if !existing.roles.contains(&role) {
                        existing.roles.push(role);
                    }
                }
                existing.current = existing.current || current;
                if existing.years.is_empty() {
                    existing.years = years;
                }
            } else {
                members.push(BandMember {
                    name: member_name,
                    roles,
                    years,
                    current,
                });
            }
        }
    }
    members.sort_by(|a, b| {
        b.current
            .cmp(&a.current)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    (true, members)
}

#[derive(Debug, Clone, Serialize)]
pub struct AlbumDetail {
    pub album: Album,
    pub tracks: Vec<Track>,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub label: Option<String>,
    #[serde(default)]
    pub release_type: Option<String>,
}

#[tauri::command]
pub async fn search_monochrome_catalog(
    monochrome: State<'_, Arc<MonochromeSessionStore>>,
    query: String,
    limit: u32,
) -> Result<MonochromeCatalog, String> {
    let store = monochrome.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        local_fallback_catalog(&query, limit, |q, lim| Monochrome::new(store).search_catalog(q, lim))
    })
    .await
    .map_err(|e| format!("monochrome catalog task failed: {e}"))?
}

fn local_fallback_catalog<T, F>(query: &str, limit: u32, fetch: F) -> Result<T, String>
where
    T: Default,
    F: FnOnce(&str, u32) -> anyhow::Result<T>,
{
    match fetch(query, limit) {
        Ok(catalog) => Ok(catalog),
        Err(err) => {
            derr!("DivineRust", "monochrome catalog failed: {}", err);
            Ok(T::default())
        }
    }
}

#[tauri::command]
pub async fn search_artists(
    db: State<'_, Database>,
    auth: State<'_, Arc<AuthStore>>,
    monochrome: State<'_, Arc<MonochromeSessionStore>>,
    query: String,
    limit: u32,
) -> Result<Vec<Artist>, String> {
    let db = db.inner().clone();
    let auth = auth.inner().clone();
    let monochrome_store = monochrome.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let q = query.trim().to_string();
        if q.is_empty() {
            return Ok(Vec::new());
        }
        let lim = limit.clamp(1, 50) as usize;
        let snapshot = auth.snapshot();
        let mut candidates: HashMap<String, (i64, Artist)> = HashMap::new();

        let mut consider = |artist: Artist, relevance: Option<i64>| {
            let Some(rank) = relevance else { return };
            let key = normalize_search(&artist.name);
            if key.is_empty() {
                return;
            }
            match candidates.entry(key) {
                std::collections::hash_map::Entry::Occupied(mut slot) => {
                    let (existing_rank, existing) = slot.get_mut();
                    let existing_fallback = existing.id.starts_with("artist:");
                    let incoming_fallback = artist.id.starts_with("artist:");
                    let better_rank = rank > *existing_rank;
                    let better_source = rank == *existing_rank && existing_fallback && !incoming_fallback;
                    if better_rank || better_source {
                        *existing_rank = rank;
                        *existing = artist;
                    } else if existing.thumbnail.is_none() && artist.thumbnail.is_some() {
                        existing.thumbnail = artist.thumbnail;
                    }
                }
                std::collections::hash_map::Entry::Vacant(slot) => {
                    slot.insert((rank, artist));
                }
            }
        };

        if snapshot.youtube_connected() {
            if let Ok(artists) = YouTubeMusic::new(auth.clone()).library_artists() {
                for artist in artists {
                    let rank = artist_name_relevance(&artist.name, &q);
                    consider(artist, rank);
                }
            }
        }
        if let Ok(catalog) = Monochrome::new(monochrome_store.clone()).search_catalog(&q, lim as u32) {
            for artist in catalog.artists {
                let rank = artist_name_relevance(&artist.name, &q).map(|r| r + 1);
                consider(artist, rank);
            }
        }
        let mut provider_tracks: Vec<Track> = Vec::new();
        if let Ok(tracks) = YouTubeMusic::new(auth.clone()).search(&q, 40) {
            cache_tracks(&db, &tracks);
            provider_tracks.extend(tracks);
        }
        if snapshot.spotify_connected() {
            if let Ok(tracks) = Spotify::new(auth.clone()).search(&q, 30) {
                cache_tracks(&db, &tracks);
                provider_tracks.extend(tracks);
            }
        }
        for track in provider_tracks {
            let name = track.artist.trim().to_string();
            if name.is_empty() {
                continue;
            }
            if name.contains(',') || name.contains('&') {
                for part in name.split([',', '&']) {
                    let part = part.trim();
                    if part.is_empty() {
                        continue;
                    }
                    let rank = artist_name_relevance(part, &q);
                    consider(
                        Artist {
                            id: format!("artist:{}", name_slug(part)),
                            name: part.to_string(),
                            thumbnail: track.thumbnail.clone(),
                            source: track.source.clone(),
                        },
                        rank,
                    );
                }
            }
            let rank = artist_name_relevance(&name, &q);
            consider(
                Artist {
                    id: format!("artist:{}", name_slug(&name)),
                    name,
                    thumbnail: track.thumbnail.clone(),
                    source: track.source.clone(),
                },
                rank,
            );
        }
        let cached = db.get_all_tracks().unwrap_or_default();
        for track in cached {
            let name = track.artist.trim().to_string();
            if name.is_empty() {
                continue;
            }
            let rank = artist_name_relevance(&name, &q);
            consider(
                Artist {
                    id: format!("artist:{}", name_slug(&name)),
                    name,
                    thumbnail: track.thumbnail.clone(),
                    source: track.source.clone(),
                },
                rank,
            );
        }
        let mut out: Vec<(i64, Artist)> = candidates.into_values().collect();
        out.sort_by(|(ra, a), (rb, b)| {
            rb.cmp(ra)
                .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
        });
        Ok(out.into_iter().take(lim).map(|(_, artist)| artist).collect())
    })
    .await
    .map_err(|e| format!("artist search task failed: {e}"))?
}

#[tauri::command]
pub async fn get_artist_details(
    db: State<'_, Database>,
    auth: State<'_, Arc<AuthStore>>,
    monochrome: State<'_, Arc<MonochromeSessionStore>>,
    name: String,
    artist_id: Option<String>,
) -> Result<ArtistDetail, String> {
    let db = db.inner().clone();
    let auth = auth.inner().clone();
    let monochrome_store = monochrome.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let display_name = name.trim().to_string();
        if display_name.is_empty() {
            return Err("missing artist name".to_string());
        }
        let artist_ref = artist_id.clone().unwrap_or_default().trim().to_string();
        if artist_ref.starts_with("monochrome:") {
            match Monochrome::new(monochrome_store.clone()).artist_detail(&artist_ref) {
                Ok(detail) => {
                    let mut artist = detail.artist;
                    let albums = detail.albums;
                    let tracks = detail.tracks;
                    cache_tracks(&db, &tracks);
                    if artist.name.trim().is_empty() {
                        artist.name = display_name.clone();
                    }
                    if artist.thumbnail.is_none() {
                        artist.thumbnail = tracks
                            .iter()
                            .find_map(|t| t.thumbnail.clone())
                            .or_else(|| albums.iter().find_map(|a| a.thumbnail.clone()));
                    }
                    return Ok(ArtistDetail {
                        artist,
                        tracks,
                        albums,
                        is_band: false,
                        members: Vec::new(),
                        bio: detail.bio,
                        genres: detail.genres,
                    });
                }
                Err(err) => {
                    derr!("DivineRust", "monochrome artist failed {}: {}", artist_ref, err);
                }
            }
        }
        let snapshot = auth.snapshot();
        let mut library_artist: Option<Artist> = None;
        if snapshot.youtube_connected() {
            if let Ok(artists) = YouTubeMusic::new(auth.clone()).library_artists() {
                library_artist = artists
                    .into_iter()
                    .find(|a| norm_match_name(&a.name) == norm_match_name(&display_name));
            }
        }

        let mut resolved_artist: Option<Artist> = None;
        let mut provider_albums: Vec<Album> = Vec::new();
        let mut provider_tracks: Vec<Track> = Vec::new();
        let mut catalog_resolved = false;
        let mut youtube_catalog = false;

        if let Ok((artist, albums, tracks)) =
            YouTubeMusic::new(auth.clone()).artist_catalog(&display_name)
        {
            catalog_resolved = true;
            youtube_catalog = true;
            cache_tracks(&db, &tracks);
            resolved_artist = Some(artist);
            provider_albums.extend(albums);
            provider_tracks.extend(tracks);
        }
        if snapshot.spotify_connected() {
            if let Ok((artist, albums, tracks)) =
                Spotify::new(auth.clone()).artist_catalog(&display_name)
            {
                catalog_resolved = true;
                cache_tracks(&db, &tracks);
                if resolved_artist.is_none() {
                    resolved_artist = Some(artist);
                }
                if !youtube_catalog {
                    provider_albums.extend(albums);
                }
                provider_tracks.extend(tracks);
            }
        }
        if !catalog_resolved {
            if let Ok(tracks) = YouTubeMusic::new(auth.clone()).search(&display_name, 50) {
                let matching: Vec<Track> = tracks
                    .into_iter()
                    .filter(|t| credit_matches_artist(&t.artist, &display_name))
                    .collect();
                cache_tracks(&db, &matching);
                provider_tracks.extend(matching);
            }
            if snapshot.spotify_connected() {
                if let Ok(tracks) = Spotify::new(auth.clone()).search(&display_name, 30) {
                    let matching: Vec<Track> = tracks
                        .into_iter()
                        .filter(|t| credit_matches_artist(&t.artist, &display_name))
                        .collect();
                    cache_tracks(&db, &matching);
                    provider_tracks.extend(matching);
                }
            }
        }
        let cached_matching: Vec<Track> = db
            .get_all_tracks()
            .unwrap_or_default()
            .into_iter()
            .filter(|t| credit_matches_artist(&t.artist, &display_name))
            .collect();
        let tracks = merge_artist_tracks(vec![provider_tracks, cached_matching], 400);

        let mut album_map: HashMap<String, Album> = HashMap::new();
        for album in provider_albums {
            album_map
                .entry(album_title_key(&album.title))
                .or_insert(album);
        }
        if snapshot.youtube_connected() {
            if let Ok(albums) = YouTubeMusic::new(auth.clone()).library_albums() {
                for album in albums
                    .into_iter()
                    .filter(|a| credit_matches_artist(&a.artist, &display_name))
                {
                    let key = album_title_key(&album.title);
                    album_map.entry(key).or_insert(album);
                }
            }
        }
        for track in &tracks {
            let title = track.album.trim().to_string();
            if title.is_empty() {
                continue;
            }
            let key = album_title_key(&title);
            match album_map.get_mut(&key) {
                Some(existing) => {
                    if existing.thumbnail.is_none() && track.thumbnail.is_some() {
                        existing.thumbnail = track.thumbnail.clone();
                    }
                }
                None => {
                    album_map.insert(
                        key,
                        Album {
                            id: album_id_for(&title),
                            title,
                            artist: display_name.clone(),
                            year: None,
                            thumbnail: track.thumbnail.clone(),
                            source: track.source.clone(),
                        },
                    );
                }
            }
        }
        let mut albums: Vec<Album> = album_map.into_values().collect();
        albums.sort_by(|a, b| {
            b.year
                .unwrap_or(0)
                .cmp(&a.year.unwrap_or(0))
                .then_with(|| a.title.to_lowercase().cmp(&b.title.to_lowercase()))
        });

        let mut artist = resolved_artist.or(library_artist).unwrap_or_else(|| Artist {
            id: artist_id
                .map(|id| id.trim().to_string())
                .filter(|id| !id.is_empty())
                .unwrap_or_else(|| format!("artist:{}", name_slug(&display_name))),
            name: display_name.clone(),
            thumbnail: None,
            source: tracks
                .first()
                .map(|t| t.source.clone())
                .unwrap_or(TrackSource::YouTubeMusic),
        });
        if artist.thumbnail.is_none() {
            artist.thumbnail = albums
                .iter()
                .find_map(|a| a.thumbnail.clone())
                .or_else(|| tracks.iter().find_map(|t| t.thumbnail.clone()));
        }
        let (is_band, members) = fetch_band_info(&display_name);
        Ok(ArtistDetail {
            artist,
            tracks,
            albums,
            is_band,
            members,
            bio: None,
            genres: Vec::new(),
        })
    })
    .await
    .map_err(|e| format!("artist details task failed: {e}"))?
}

#[tauri::command]
pub async fn get_album_details(
    db: State<'_, Database>,
    auth: State<'_, Arc<AuthStore>>,
    monochrome: State<'_, Arc<MonochromeSessionStore>>,
    title: String,
    artist: Option<String>,
    album_id: Option<String>,
) -> Result<AlbumDetail, String> {
    let db = db.inner().clone();
    let auth = auth.inner().clone();
    let monochrome_store = monochrome.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let album_title = title.trim().to_string();
        if album_title.is_empty() {
            return Err("missing album title".to_string());
        }
        let artist_name = artist.unwrap_or_default().trim().to_string();
        let title_key = album_title_key(&album_title);
        let snapshot = auth.snapshot();
        let album_ref = album_id.unwrap_or_default().trim().to_string();
        if album_ref.starts_with("monochrome:") {
            match Monochrome::new(monochrome_store.clone()).release_detail(&album_ref) {
                Ok(detail) => {
                    let mut album = detail.album;
                    let mut tracks = detail.tracks;
                    fill_album_thumbs(&mut album, &mut tracks);
                    cache_tracks(&db, &tracks);
                    return Ok(AlbumDetail {
                        album,
                        tracks,
                        description: detail.description,
                        label: detail.label,
                        release_type: detail.release_type,
                    });
                }
                Err(err) => {
                    derr!("DivineRust", "monochrome release failed {}: {}", album_ref, err);
                }
            }
        }
        if !album_ref.is_empty() {
            if album_ref.starts_with("MPREb_") || album_ref.starts_with("OLAK5uy_") {
                if let Ok((mut album, mut tracks)) = YouTubeMusic::new(auth.clone()).album_detail(
                    &album_ref,
                    &album_title,
                    &artist_name,
                ) {
                    fill_album_thumbs(&mut album, &mut tracks);
                    cache_tracks(&db, &tracks);
                    return Ok(AlbumDetail { album, tracks, description: None, label: None, release_type: None });
                }
            }
            if album_ref.starts_with("spotify:") && snapshot.spotify_connected() {
                if let Ok((mut album, mut tracks)) =
                    Spotify::new(auth.clone()).album_detail(&album_title, &artist_name)
                {
                    fill_album_thumbs(&mut album, &mut tracks);
                    cache_tracks(&db, &tracks);
                    return Ok(AlbumDetail { album, tracks, description: None, label: None, release_type: None });
                }
            }
        }

        let query = if artist_name.is_empty() {
            album_title.clone()
        } else {
            format!("{album_title} {artist_name}")
        };
        let matches_track = |track: &Track| {
            album_title_key(&track.album) == title_key
                && (artist_name.is_empty() || credit_matches_artist(&track.artist, &artist_name))
        };
        let mut provider_tracks: Vec<Track> = Vec::new();
        if let Ok(tracks) = YouTubeMusic::new(auth.clone()).search(&query, 40) {
            let matching: Vec<Track> = tracks.into_iter().filter(|t| matches_track(t)).collect();
            cache_tracks(&db, &matching);
            provider_tracks.extend(matching);
        }
        if snapshot.spotify_connected() {
            if let Ok(tracks) = Spotify::new(auth.clone()).search(&query, 30) {
                let matching: Vec<Track> = tracks.into_iter().filter(|t| matches_track(t)).collect();
                cache_tracks(&db, &matching);
                provider_tracks.extend(matching);
            }
        }
        let cached_matching: Vec<Track> = db
            .get_all_tracks()
            .unwrap_or_default()
            .into_iter()
            .filter(|t| matches_track(t))
            .collect();
        let mut tracks = merge_tracks(vec![provider_tracks, cached_matching], 200);

        let mut library_album: Option<Album> = None;
        if snapshot.youtube_connected() {
            if let Ok(albums) = YouTubeMusic::new(auth.clone()).library_albums() {
                library_album = albums.into_iter().find(|a| {
                    album_title_key(&a.title) == title_key
                        && (artist_name.is_empty() || credit_matches_artist(&a.artist, &artist_name))
                });
            }
        }
        let mut album = library_album.unwrap_or_else(|| Album {
            id: album_id_for(&album_title),
            title: album_title.clone(),
            artist: artist_name.clone(),
            year: None,
            thumbnail: tracks.first().and_then(|t| t.thumbnail.clone()),
            source: tracks
                .first()
                .map(|t| t.source.clone())
                .unwrap_or(TrackSource::YouTubeMusic),
        });
        fill_album_thumbs(&mut album, &mut tracks);
        Ok(AlbumDetail { album, tracks, description: None, label: None, release_type: None })
    })
    .await
    .map_err(|e| format!("album details task failed: {e}"))?
}

#[tauri::command]
pub fn remove_track_from_playlist(
    db: State<'_, Database>,
    playlist_id: String,
    track_id: String,
) -> Result<PlaylistDto, String> {
    let id = playlist_id.trim().to_string();
    let tid = track_id.trim().to_string();
    if id.is_empty() {
        return Err("missing playlist id".to_string());
    }
    if tid.is_empty() {
        return Err("missing track id".to_string());
    }
    let was_first = db
        .get_playlist_tracks_range(&id, 0, 1)
        .ok()
        .and_then(|tracks| tracks.first().map(|track| track.id.clone()))
        .as_deref()
        == Some(tid.as_str());
    let removed = db.remove_playlist_track(&id, &tid).map_err(|e| e.to_string())?;
    if !removed {
        return Err("Track is not in this playlist".to_string());
    }
    let count = db.playlist_track_count(&id).map_err(|e| e.to_string())?;
    let mut updated = db
        .get_playlist(&id)
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "playlist not found".to_string())?;
    if was_first {
        updated.thumbnail = None;
    }
    let remaining = db.get_playlist_tracks_range(&id, 0, 50).unwrap_or_default();
    crate::playlist_tools::apply_local_playlist_cover(&mut updated, &remaining);
    updated.track_count = count;
    let _ = db.insert_playlist(&updated);
    let stored = db
        .get_playlist(&id)
        .map_err(|e| e.to_string())?
        .unwrap_or(updated);
    playlist_dto(&db, stored).ok_or_else(|| "playlist was deleted".to_string())
}

#[derive(Serialize)]
pub struct AddTracksToPlaylistResult {
    pub playlist: PlaylistDto,
    pub added_track_ids: Vec<String>,
}

#[tauri::command]
pub fn add_tracks_to_playlist(
    db: State<'_, Database>,
    playlist_id: String,
    mut tracks: Vec<Track>,
) -> Result<AddTracksToPlaylistResult, String> {
    let id = playlist_id.trim().to_string();
    if id.is_empty() {
        return Err("missing playlist id".to_string());
    }
    let playlist = db
        .get_playlist(&id)
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "playlist not found".to_string())?;
    if db.is_playlist_deleted(&id) {
        return Err("playlist was deleted".to_string());
    }
    if tracks.is_empty() {
        let playlist =
            playlist_dto(&db, playlist).ok_or_else(|| "playlist was deleted".to_string())?;
        return Ok(AddTracksToPlaylistResult {
            playlist,
            added_track_ids: Vec::new(),
        });
    }
    crate::playlist_tools::ensure_local_thumbnails(&db, &mut tracks);
    let added_track_ids = db
        .append_playlist_tracks(&id, &tracks)
        .map_err(|e| e.to_string())?;
    let count = db.playlist_track_count(&id).map_err(|e| e.to_string())?;
    let mut updated = playlist;
    updated.track_count = count;
    let mut cover_candidates = db.get_playlist_tracks_range(&id, 0, 50).unwrap_or_default();
    cover_candidates.extend(tracks.iter().cloned());
    crate::playlist_tools::apply_local_playlist_cover(&mut updated, &cover_candidates);
    let _ = db.insert_playlist(&updated);
    let stored = db
        .get_playlist(&id)
        .map_err(|e| e.to_string())?
        .unwrap_or(updated);
    let playlist =
        playlist_dto(&db, stored).ok_or_else(|| "playlist was deleted".to_string())?;
    Ok(AddTracksToPlaylistResult {
        playlist,
        added_track_ids,
    })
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
    } else if track_id.starts_with("apple:") {
        let store = auth.inner().clone();
        if store.snapshot().apple_music_connected() {
            let _ = AppleMusic::new(store).set_liked(&track_id, liked);
        }
    }
    Ok(())
}

// --- Sync & storage ---

#[tauri::command]
pub async fn sync_providers(
    db: State<'_, Database>,
    auth: State<'_, Arc<AuthStore>>,
    settings: State<'_, SettingsState>,
    app: AppHandle,
) -> Result<SyncReport, String> {
    let db = db.inner().clone();
    let auth = auth.inner().clone();
    let include_playlists = settings.get().import_playlists;
    tauri::async_runtime::spawn_blocking(move || {
        let engine = Sync::from_auth(auth.clone());
        if !engine.is_configured() {
            return Err("Connect Spotify, YouTube Music, or Apple Music to sync.".to_string());
        }
        let report = engine
            .sync_into_with_playlists(&db, include_playlists)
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
        let _ = db.set_sync_state(
            "apple_music_tracks",
            &report.apple_music_tracks.to_string(),
        );
        let _ = db.set_sync_state(
            "apple_music_playlists",
            &report.apple_music_playlists.to_string(),
        );
        let _ = app.emit("library-updated", ());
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
        apple_music_tracks: parse_u32("apple_music_tracks"),
        apple_music_playlists: parse_u32("apple_music_playlists"),
    })
}

fn storage_snapshot(db: &Database, downloads: &crate::downloads::DownloadManager) -> Result<StorageInfo, String> {
    let (track_count, bytes) = db.storage_stats().map_err(|e| e.to_string())?;
    let (download_count, download_bytes) = downloads.storage_stats();
    Ok(StorageInfo {
        bytes,
        track_count,
        download_bytes,
        download_count,
    })
}

#[tauri::command]
pub fn get_storage_info(
    db: State<'_, Database>,
    downloads: State<'_, crate::downloads::DownloadManager>,
) -> Result<StorageInfo, String> {
    storage_snapshot(&db, &downloads)
}

#[tauri::command]
pub fn clear_cache(
    db: State<'_, Database>,
    downloads: State<'_, crate::downloads::DownloadManager>,
) -> Result<StorageInfo, String> {
    db.clear_provider_cache().map_err(|e| e.to_string())?;
    storage_snapshot(&db, &downloads)
}

#[tauri::command]
pub fn clear_downloads(
    app: AppHandle,
    db: State<'_, Database>,
    downloads: State<'_, crate::downloads::DownloadManager>,
) -> Result<StorageInfo, String> {
    downloads.remove_all(&app);
    storage_snapshot(&db, &downloads)
}

/// Wipe everything that belongs to this app's data: library database, settings,
/// logins, sessions, scrobble queue, downloads, cached metadata and the webview
/// storage folders. The frontend clears its own localStorage and reloads after
/// this succeeds, so the next launch is a fresh install.
#[tauri::command]
pub fn reset_app_data(
    app: AppHandle,
    db: State<'_, Database>,
    settings: State<'_, SettingsState>,
    auth: State<'_, Arc<AuthStore>>,
    monochrome: State<'_, Arc<MonochromeSessionStore>>,
    player: State<'_, AudioPlayerState>,
    downloads: State<'_, crate::downloads::DownloadManager>,
    scrobble: State<'_, crate::scrobble_cmds::ScrobbleState>,
) -> Result<(), String> {
    if let Ok(mut guard) = player.player.lock() {
        guard.stop();
    }
    let _reset_guard = divine_providers::metadata::begin_reset();
    downloads.remove_all(&app);
    scrobble.outbox.clear()?;
    monochrome.clear();
    auth.clear();
    settings.reset()?;
    db.reset_all()
        .map_err(|e| format!("reset database failed: {e}"))?;
    crate::logging::clear();

    if let Ok(data_dir) = app.path().app_data_dir() {
        for dir in [
            "localstorage",
            "storage",
            "CacheStorage",
            "WebKitCache",
            "mediakeys",
            "logs",
        ] {
            let _ = std::fs::remove_dir_all(data_dir.join(dir));
        }
        for file in [
            "cookies",
            "cookies-journal",
            "hsts-storage.sqlite",
            "hsts-storage.sqlite-shm",
            "hsts-storage.sqlite-wal",
            "auth.json",
            "settings.json",
            "monochrome-session.json",
            "scrobble-outbox.json",
        ] {
            let _ = std::fs::remove_file(data_dir.join(file));
        }
        for dir in ["localstorage", "storage", "logs"] {
            let _ = std::fs::create_dir_all(data_dir.join(dir));
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn track(id: &str, title: &str, artist: &str, album: &str) -> Track {
        Track {
            id: id.to_string(),
            title: title.to_string(),
            artist: artist.to_string(),
            album: album.to_string(),
            duration_ms: 180_000,
            thumbnail: None,
            color: None,
            source: TrackSource::Local,
            stream_url: None,
        }
    }

    #[test]
    fn rank_tracks_orders_and_dedupes_with_typos() {
        let candidates = vec![
            track("sub", "MyBohemianDream", "Other", "Album"),
            track("token", "The Bohemian Song", "Other", "Album"),
            track("prefix", "Bohemian Rhapsody", "Queen", "A Night at the Opera"),
            track("exact", "Bohemian", "Queen", "Single"),
            track("exact", "Bohemian", "Queen", "Single"),
            track("typo", "Bohemain Rhapsody", "Queen", "A Night at the Opera"),
        ];
        let ranked = rank_tracks_for_query("bohemian", candidates.clone(), 10);
        let ids: Vec<&str> = ranked.iter().map(|t| t.id.as_str()).collect();
        assert_eq!(ids, vec!["exact", "prefix", "token", "sub", "typo"], "{ids:?}");

        let typo_ranked = rank_tracks_for_query("bohemain rhapsody", candidates, 10);
        assert_eq!(typo_ranked.first().map(|t| t.id.as_str()), Some("typo"));
    }

    #[test]
    fn artist_scoring_handles_prefix_and_typo() {
        let exact = artist_name_relevance("Queen", "queen").unwrap();
        let prefix = artist_name_relevance("Queens of the Stone Age", "queen").unwrap();
        let typo = artist_name_relevance("Quean", "queen");
        assert!(exact > prefix, "{exact} vs {prefix}");
        assert!(typo.is_some());
    }

    #[test]
    fn normalize_youtube_import_id_extracts_playlist_and_video_ids() {
        const VIDEO: &str = "dQw4w9WgXcQ";
        const LIST: &str = "PLDIoUOhQQPlWm_njQtKkNIk5RYSGgzomm";

        assert_eq!(
            normalize_youtube_import_id(&format!(
                "https://www.youtube.com/playlist?list={LIST}&si=abc"
            )),
            Some(format!("youtube:{LIST}"))
        );
        assert_eq!(
            normalize_youtube_import_id(&format!("https://www.youtube.com/watch?v={VIDEO}")),
            Some(format!("youtube:video:{VIDEO}"))
        );
        assert_eq!(
            normalize_youtube_import_id(&format!(
                "https://www.youtube.com/watch?v={VIDEO}&list={LIST}"
            )),
            Some(format!("youtube:video:{VIDEO}"))
        );
        assert_eq!(
            normalize_youtube_import_id(&format!("https://youtu.be/{VIDEO}?t=42")),
            Some(format!("youtube:video:{VIDEO}"))
        );
        assert_eq!(
            normalize_youtube_import_id(&format!("https://www.youtube.com/shorts/{VIDEO}")),
            Some(format!("youtube:video:{VIDEO}"))
        );
        assert_eq!(
            normalize_youtube_import_id(&format!("youtube.com/playlist?list={LIST}")),
            Some(format!("youtube:{LIST}"))
        );
        assert_eq!(
            normalize_youtube_import_id(&format!("m.youtube.com/watch?v={VIDEO}")),
            Some(format!("youtube:video:{VIDEO}"))
        );
        assert_eq!(
            normalize_youtube_import_id(&format!("music.youtube.com/watch?v={VIDEO}")),
            None
        );
    }

    #[test]
    fn normalize_youtube_import_id_handles_bare_and_rejects_foreign_inputs() {
        const VIDEO: &str = "dQw4w9WgXcQ";
        const LIST: &str = "PLDIoUOhQQPlWm_njQtKkNIk5RYSGgzomm";

        assert_eq!(
            normalize_youtube_import_id(LIST),
            Some(format!("youtube:{LIST}"))
        );
        assert_eq!(
            normalize_youtube_import_id(VIDEO),
            Some(format!("youtube:video:{VIDEO}"))
        );
        assert_eq!(
            normalize_youtube_import_id("PLabcdefghi"),
            Some("youtube:video:PLabcdefghi".to_string())
        );
        assert_eq!(
            normalize_youtube_import_id("VLabcdefghi"),
            Some("youtube:video:VLabcdefghi".to_string())
        );
        assert_eq!(
            normalize_youtube_import_id(&format!("youtube:VL{LIST}")),
            Some(format!("youtube:{LIST}"))
        );
        assert_eq!(
            normalize_youtube_import_id(&format!("youtube:video:{VIDEO}")),
            Some(format!("youtube:video:{VIDEO}"))
        );
        assert_eq!(
            normalize_youtube_import_id("https://open.spotify.com/playlist/x"),
            None
        );
        assert_eq!(
            normalize_youtube_import_id(&format!("ytmusic:VL{LIST}")),
            None
        );
        assert_eq!(normalize_youtube_import_id(""), None);
        assert_eq!(
            normalize_youtube_import_id(&format!("youtube:VLVL{LIST}")),
            Some(format!("youtube:{LIST}"))
        );
        assert_eq!(
            normalize_youtube_import_id(&format!("VLVL{LIST}")),
            Some(format!("youtube:{LIST}"))
        );
        assert_eq!(
            normalize_youtube_import_id(&format!(
                "https://www.youtube.com/playlist?list=VLVL{LIST}"
            )),
            Some(format!("youtube:{LIST}"))
        );
        assert_eq!(normalize_youtube_import_id("youtube:video:abc"), None);
        assert_eq!(
            normalize_youtube_import_id(&format!("youtube:{}", "a".repeat(129))),
            None
        );
        assert_eq!(
            normalize_youtube_import_id("youtube:VL VLPL123"),
            Some("youtube:PL123".to_string())
        );
        assert_eq!(normalize_youtube_import_id("youtube:VL VL"), None);
        assert_eq!(
            normalize_youtube_import_id("VL VLPL123"),
            Some("youtube:PL123".to_string())
        );
        assert_eq!(
            normalize_youtube_import_id("VL VL"),
            None
        );
        assert_eq!(
            normalize_youtube_import_id(
                "https://www.youtube.com/playlist?list=VL VLPL123"
            ),
            Some("youtube:PL123".to_string())
        );
        assert_eq!(
            normalize_youtube_import_id("youtube:VL\tVLPL123"),
            Some("youtube:PL123".to_string())
        );
    }
}
