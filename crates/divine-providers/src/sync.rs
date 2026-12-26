//! Provider sync: pulls libraries and playlists from connected providers into
//! the local SQLite cache.

use crate::{applemusic::AppleMusic, spotify::Spotify, youtube_music::YouTubeMusic, Provider};
use anyhow::Result;
use divine_core::auth::AuthStore;
use divine_core::db::Database;
use divine_core::models::Playlist;
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};

/// Sync engine that mirrors tracks and playlists between providers and DB.
pub struct Sync {
    spotify: Option<Spotify>,
    youtube_music: Option<YouTubeMusic>,
    applemusic: Option<AppleMusic>,
}

#[derive(Debug, Default)]
struct ProviderSyncResult {
    tracks: usize,
    playlists: u32,
    errors: Vec<String>,
}

/// Playlists that already have cached tracks get refreshed in place. Fetch in
/// parallel (bounded) and write in one transaction per playlist.
fn refresh_spotify_playlist_tracks(sp: &Spotify, db: &Database, playlists: &[Playlist]) {
    let targets: Vec<Playlist> = playlists
        .iter()
        .filter(|p| {
            db.get_playlist_tracks(&p.id)
                .map(|tracks| !tracks.is_empty())
                .unwrap_or(false)
        })
        .cloned()
        .collect();
    if targets.is_empty() {
        return;
    }
    let next = AtomicUsize::new(0);
    let fetched = Mutex::new(Vec::<(Playlist, Vec<divine_core::models::Track>)>::new());
    let workers = 4.min(targets.len());
    std::thread::scope(|scope| {
        for _ in 0..workers {
            scope.spawn(|| loop {
                let index = next.fetch_add(1, Ordering::Relaxed);
                if index >= targets.len() {
                    break;
                }
                let playlist = &targets[index];
                if let Ok(tracks) = sp.playlist_tracks(&playlist.id) {
                    if !tracks.is_empty() {
                        if let Ok(mut guard) = fetched.lock() {
                            guard.push((playlist.clone(), tracks));
                        }
                    }
                }
            });
        }
    });
    let items = fetched.into_inner().unwrap_or_default();
    for (playlist, tracks) in items {
        let mut updated = playlist;
        updated.track_count = tracks.len() as u32;
        let _ = db.insert_playlist(&updated);
        let _ = db.replace_playlist_tracks(&updated.id, &tracks);
    }
}

fn refresh_youtube_playlist_tracks(yt: &YouTubeMusic, db: &Database, playlists: &[Playlist]) {
    let targets: Vec<Playlist> = playlists
        .iter()
        .filter(|p| {
            db.get_playlist_tracks(&p.id)
                .map(|tracks| !tracks.is_empty())
                .unwrap_or(false)
        })
        .cloned()
        .collect();
    if targets.is_empty() {
        return;
    }
    let next = AtomicUsize::new(0);
    let fetched = Mutex::new(Vec::<(Playlist, Vec<divine_core::models::Track>)>::new());
    let workers = 4.min(targets.len());
    std::thread::scope(|scope| {
        for _ in 0..workers {
            scope.spawn(|| loop {
                let index = next.fetch_add(1, Ordering::Relaxed);
                if index >= targets.len() {
                    break;
                }
                let playlist = &targets[index];
                if let Ok((mut info, tracks)) = yt.playlist_bundle(&playlist.id) {
                    if !tracks.is_empty() {
                        info.track_count = tracks.len() as u32;
                        if let Ok(mut guard) = fetched.lock() {
                            guard.push((info, tracks));
                        }
                    }
                }
            });
        }
    });
    let items = fetched.into_inner().unwrap_or_default();
    for (info, tracks) in items {
        let _ = db.insert_playlist(&info);
        let _ = db.replace_playlist_tracks(&info.id, &tracks);
    }
}

fn sync_spotify(sp: &Spotify, db: &Database, include_playlists: bool) -> ProviderSyncResult {
    let mut result = ProviderSyncResult::default();
    // Liked tracks and playlists are independent requests; fetch them together.
    let (library, playlists) = std::thread::scope(|scope| {
        let library = scope.spawn(|| sp.get_library());
        let playlists = if include_playlists {
            Some(scope.spawn(|| sp.get_playlists()))
        } else {
            None
        };
        let library = library.join();
        let playlists = playlists.map(|handle| handle.join());
        (library, playlists)
    });
    match library {
        Ok(Ok(tracks)) => {
            let _ = db.insert_tracks(&tracks);
            let liked_ids: Vec<String> = tracks
                .iter()
                .filter(|track| track.source == divine_core::models::TrackSource::Spotify)
                .map(|track| track.id.clone())
                .collect();
            let _ = db.replace_likes_with_prefix("spotify:", &liked_ids);
            result.tracks = tracks.len();
        }
        Ok(Err(e)) => result.errors.push(format!("Spotify library: {e}")),
        Err(_) => result
            .errors
            .push("Spotify library: sync task failed".to_string()),
    }
    if let Some(playlists) = playlists {
        match playlists {
            Ok(Ok(playlists)) => {
                for playlist in &playlists {
                    let mut playlist = playlist.clone();
                    if playlist.track_count == 0 {
                        if let Ok(Some(cached)) = db.get_playlist(&playlist.id) {
                            if cached.track_count > 0 {
                                playlist.track_count = cached.track_count;
                            }
                        }
                    }
                    let _ = db.insert_playlist(&playlist);
                }
                result.playlists = playlists.len() as u32;
                refresh_spotify_playlist_tracks(sp, db, &playlists);
            }
            Ok(Err(e)) => result.errors.push(format!("Spotify playlists: {e}")),
            Err(_) => result
                .errors
                .push("Spotify playlists: sync task failed".to_string()),
        }
    }
    result
}

fn sync_youtube(yt: &YouTubeMusic, db: &Database, include_playlists: bool) -> ProviderSyncResult {
    let mut result = ProviderSyncResult::default();
    let (library, playlists) = std::thread::scope(|scope| {
        let library = scope.spawn(|| yt.get_library());
        let playlists = if include_playlists {
            Some(scope.spawn(|| yt.get_playlists()))
        } else {
            None
        };
        let library = library.join();
        let playlists = playlists.map(|handle| handle.join());
        (library, playlists)
    });
    match library {
        Ok(Ok(tracks)) => {
            let _ = db.insert_tracks(&tracks);
            result.tracks = tracks.len();
        }
        Ok(Err(e)) => result.errors.push(format!("YouTube Music library: {e}")),
        Err(_) => result
            .errors
            .push("YouTube Music library: sync task failed".to_string()),
    }
    if let Some(playlists) = playlists {
        match playlists {
            Ok(Ok(playlists)) => {
                for playlist in &playlists {
                    let _ = db.insert_playlist(playlist);
                }
                result.playlists = playlists.len() as u32;
                refresh_youtube_playlist_tracks(yt, db, &playlists);
            }
            Ok(Err(e)) => result
                .errors
                .push(format!("YouTube Music playlists: {e}")),
            Err(_) => result
                .errors
                .push("YouTube Music playlists: sync task failed".to_string()),
        }
    }
    result
}

fn refresh_apple_playlist_tracks(apple: &AppleMusic, db: &Database, playlists: &[Playlist]) {
    let targets: Vec<Playlist> = playlists
        .iter()
        .filter(|p| {
            db.get_playlist_tracks(&p.id)
                .map(|tracks| !tracks.is_empty())
                .unwrap_or(false)
        })
        .cloned()
        .collect();
    if targets.is_empty() {
        return;
    }
    let next = AtomicUsize::new(0);
    let fetched = Mutex::new(Vec::<(Playlist, Vec<divine_core::models::Track>)>::new());
    let workers = 4.min(targets.len());
    std::thread::scope(|scope| {
        for _ in 0..workers {
            scope.spawn(|| loop {
                let index = next.fetch_add(1, Ordering::Relaxed);
                if index >= targets.len() {
                    break;
                }
                let playlist = &targets[index];
                if let Ok(tracks) = apple.playlist_tracks(&playlist.id) {
                    if !tracks.is_empty() {
                        if let Ok(mut guard) = fetched.lock() {
                            guard.push((playlist.clone(), tracks));
                        }
                    }
                }
            });
        }
    });
    let items = fetched.into_inner().unwrap_or_default();
    for (playlist, tracks) in items {
        let mut updated = playlist;
        updated.track_count = tracks.len() as u32;
        let _ = db.insert_playlist(&updated);
        let _ = db.replace_playlist_tracks(&updated.id, &tracks);
    }
}

fn sync_apple(apple: &AppleMusic, db: &Database, include_playlists: bool) -> ProviderSyncResult {
    let mut result = ProviderSyncResult::default();
    let (library, playlists) = std::thread::scope(|scope| {
        let library = scope.spawn(|| apple.get_library());
        let playlists = if include_playlists {
            Some(scope.spawn(|| apple.get_playlists()))
        } else {
            None
        };
        let library = library.join();
        let playlists = playlists.map(|handle| handle.join());
        (library, playlists)
    });
    match library {
        Ok(Ok(tracks)) => {
            let _ = db.insert_tracks(&tracks);
            let liked_ids: Vec<String> = tracks
                .iter()
                .filter(|track| track.source == divine_core::models::TrackSource::AppleMusic)
                .map(|track| track.id.clone())
                .collect();
            let _ = db.replace_likes_with_prefix("apple:", &liked_ids);
            result.tracks = tracks.len();
        }
        Ok(Err(e)) => result.errors.push(format!("Apple Music library: {e}")),
        Err(_) => result
            .errors
            .push("Apple Music library: sync task failed".to_string()),
    }
    if let Some(playlists) = playlists {
        match playlists {
            Ok(Ok(playlists)) => {
                for playlist in &playlists {
                    let mut playlist = playlist.clone();
                    if playlist.track_count == 0 {
                        if let Ok(Some(cached)) = db.get_playlist(&playlist.id) {
                            if cached.track_count > 0 {
                                playlist.track_count = cached.track_count;
                            }
                        }
                    }
                    let _ = db.insert_playlist(&playlist);
                }
                result.playlists = playlists.len() as u32;
                refresh_apple_playlist_tracks(apple, db, &playlists);
            }
            Ok(Err(e)) => result.errors.push(format!("Apple Music playlists: {e}")),
            Err(_) => result
                .errors
                .push("Apple Music playlists: sync task failed".to_string()),
        }
    }
    result
}

impl Sync {
    pub fn new() -> Self {
        Self {
            spotify: None,
            youtube_music: None,
            applemusic: None,
        }
    }

    /// Build a sync engine for whichever providers are currently authenticated.
    pub fn from_auth(auth: Arc<AuthStore>) -> Self {
        let snapshot = auth.snapshot();
        let mut engine = Self::new();
        if snapshot.spotify_connected() {
            engine.spotify = Some(Spotify::new(auth.clone()));
        }
        if snapshot.google_connected() {
            engine.youtube_music = Some(YouTubeMusic::new(auth.clone()));
        }
        if snapshot.apple_music_connected() {
            engine.applemusic = Some(AppleMusic::new(auth));
        }
        engine
    }

    pub fn with_spotify(mut self, spotify: Spotify) -> Self {
        self.spotify = Some(spotify);
        self
    }

    pub fn with_youtube_music(mut self, youtube_music: YouTubeMusic) -> Self {
        self.youtube_music = Some(youtube_music);
        self
    }

    pub fn with_apple_music(mut self, applemusic: AppleMusic) -> Self {
        self.applemusic = Some(applemusic);
        self
    }

    /// Fetch from both providers and write tracks and playlists into the cache.
    pub fn sync_into(&self, db: &Database) -> Result<SyncReport> {
        self.sync_into_with_playlists(db, true)
    }

    /// Fetch from both providers and write tracks into the cache, optionally importing playlists.
    pub fn sync_into_with_playlists(
        &self,
        db: &Database,
        include_playlists: bool,
    ) -> Result<SyncReport> {
        let mut report = SyncReport::default();
        let mut errors: Vec<String> = Vec::new();

        // Providers are independent: sync them side by side so a slow Spotify
        // library does not hold YouTube Music (or the whole sync) behind it.
        let (spotify_result, youtube_result, apple_result) = std::thread::scope(|scope| {
            let spotify = self
                .spotify
                .as_ref()
                .map(|sp| scope.spawn(move || sync_spotify(sp, db, include_playlists)));
            let youtube = self
                .youtube_music
                .as_ref()
                .map(|yt| scope.spawn(move || sync_youtube(yt, db, include_playlists)));
            let apple = self
                .applemusic
                .as_ref()
                .map(|ap| scope.spawn(move || sync_apple(ap, db, include_playlists)));
            let spotify_result = spotify.map(|handle| handle.join());
            let youtube_result = youtube.map(|handle| handle.join());
            let apple_result = apple.map(|handle| handle.join());
            (spotify_result, youtube_result, apple_result)
        });

        match spotify_result {
            Some(Ok(result)) => {
                report.spotify_tracks = result.tracks;
                report.spotify_playlists = result.playlists;
                errors.extend(result.errors);
            }
            Some(Err(_)) => errors.push("Spotify sync task failed".to_string()),
            None => {}
        }
        match youtube_result {
            Some(Ok(result)) => {
                report.youtube_music_tracks = result.tracks;
                report.youtube_music_playlists = result.playlists;
                errors.extend(result.errors);
            }
            Some(Err(_)) => errors.push("YouTube Music sync task failed".to_string()),
            None => {}
        }

        match apple_result {
            Some(Ok(result)) => {
                report.apple_music_tracks = result.tracks;
                report.apple_music_playlists = result.playlists;
                errors.extend(result.errors);
            }
            Some(Err(_)) => errors.push("Apple Music sync task failed".to_string()),
            None => {}
        }

        if !errors.is_empty() {
            report.error = Some(errors.join("; "));
        }
        report.success = report.error.is_none();
        Ok(report)
    }

    pub fn is_configured(&self) -> bool {
        self.spotify.is_some() || self.youtube_music.is_some() || self.applemusic.is_some()
    }
}

#[derive(Debug, Default, Clone, Serialize, Deserialize)]
pub struct SyncReport {
    pub success: bool,
    pub spotify_tracks: usize,
    pub spotify_playlists: u32,
    pub youtube_music_tracks: usize,
    pub youtube_music_playlists: u32,
    pub apple_music_tracks: usize,
    pub apple_music_playlists: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}
