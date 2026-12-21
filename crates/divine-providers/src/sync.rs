//! Provider sync: pulls libraries and playlists from connected providers into
//! the local SQLite cache.

use crate::{Provider, spotify::Spotify, youtube_music::YouTubeMusic};
use anyhow::Result;
use divine_core::auth::AuthStore;
use divine_core::db::Database;
use serde::{Deserialize, Serialize};
use std::sync::Arc;

/// Sync engine that mirrors tracks and playlists between providers and DB.
pub struct Sync {
    spotify: Option<Spotify>,
    youtube_music: Option<YouTubeMusic>,
}

impl Sync {
    pub fn new() -> Self {
        Self {
            spotify: None,
            youtube_music: None,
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
            engine.youtube_music = Some(YouTubeMusic::new(auth));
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

    /// Fetch from both providers and write tracks and playlists into the cache.
    pub fn sync_into(&self, db: &Database) -> Result<SyncReport> {
        self.sync_into_with_playlists(db, true)
    }

    /// Fetch from both providers and write tracks into the cache, optionally importing playlists.
    pub fn sync_into_with_playlists(&self, db: &Database, include_playlists: bool) -> Result<SyncReport> {
        let mut report = SyncReport::default();
        let mut errors: Vec<String> = Vec::new();

        if let Some(sp) = &self.spotify {
            match sp.get_library() {
                Ok(tracks) => {
                    for track in &tracks {
                        let _ = db.insert_track(track);
                    }
                    report.spotify_tracks = tracks.len();
                }
                Err(e) => errors.push(format!("Spotify library: {e}")),
            }
            if include_playlists {
            match sp.get_playlists() {
                Ok(playlists) => {
                    for playlist in &playlists {
                        let _ = db.insert_playlist(playlist);
                    }
                    report.spotify_playlists = playlists.len() as u32;
                    for playlist in &playlists {
                        let cached = db.get_playlist_tracks(&playlist.id).unwrap_or_default();
                        if cached.is_empty() {
                            continue;
                        }
                        match sp.playlist_tracks(&playlist.id) {
                            Ok(tracks) if !tracks.is_empty() => {
                                let mut updated = playlist.clone();
                                updated.track_count = tracks.len() as u32;
                                let _ = db.insert_playlist(&updated);
                                let _ = db.clear_playlist_tracks(&playlist.id);
                                for (index, track) in tracks.iter().enumerate() {
                                    let _ = db.insert_track(track);
                                    let _ = db.insert_playlist_track(
                                        &playlist.id,
                                        &track.id,
                                        index as u32,
                                    );
                                }
                            }
                            Ok(_) => {}
                            Err(_) => {}
                        }
                    }
                }
                Err(e) => errors.push(format!("Spotify playlists: {e}")),
            }
            }
        }

        if let Some(yt) = &self.youtube_music {
            match yt.get_library() {
                Ok(tracks) => {
                    for track in &tracks {
                        let _ = db.insert_track(track);
                    }
                    report.youtube_music_tracks = tracks.len();
                }
                Err(e) => errors.push(format!("YouTube Music library: {e}")),
            }
            if include_playlists {
            match yt.get_playlists() {
                Ok(playlists) => {
                    for playlist in &playlists {
                        let _ = db.insert_playlist(playlist);
                    }
                    report.youtube_music_playlists = playlists.len() as u32;
                    for playlist in &playlists {
                        let cached = db.get_playlist_tracks(&playlist.id).unwrap_or_default();
                        if cached.is_empty() {
                            continue;
                        }
                        match yt.playlist_bundle(&playlist.id) {
                            Ok((mut info, tracks)) if !tracks.is_empty() => {
                                info.track_count = tracks.len() as u32;
                                let _ = db.insert_playlist(&info);
                                let _ = db.clear_playlist_tracks(&playlist.id);
                                for (index, track) in tracks.iter().enumerate() {
                                    let _ = db.insert_track(track);
                                    let _ = db.insert_playlist_track(
                                        &playlist.id,
                                        &track.id,
                                        index as u32,
                                    );
                                }
                            }
                            _ => {}
                        }
                    }
                }
                Err(e) => errors.push(format!("YouTube Music playlists: {e}")),
            }
            }
        }

        if !errors.is_empty() {
            report.error = Some(errors.join("; "));
        }
        report.success = report.error.is_none();
        Ok(report)
    }

    pub fn is_configured(&self) -> bool {
        self.spotify.is_some() || self.youtube_music.is_some()
    }
}

#[derive(Debug, Default, Clone, Serialize, Deserialize)]
pub struct SyncReport {
    pub success: bool,
    pub spotify_tracks: usize,
    pub spotify_playlists: u32,
    pub youtube_music_tracks: usize,
    pub youtube_music_playlists: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}
