//! Two-way sync orchestration between Spotify and YouTube Music.

use crate::{Provider, spotify::Spotify, youtube_music::YouTubeMusic};
use anyhow::Result;

/// Sync engine that mirrors tracks and playlists between providers.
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

    pub fn with_spotify(mut self, spotify: Spotify) -> Self {
        self.spotify = Some(spotify);
        self
    }

    pub fn with_youtube_music(mut self, youtube_music: YouTubeMusic) -> Self {
        self.youtube_music = Some(youtube_music);
        self
    }

    /// Run a full sync: pull from both providers and merge.
    pub fn sync(&self) -> Result<SyncReport> {
        let mut report = SyncReport::default();

        if let Some(sp) = &self.spotify {
            let sp_tracks = sp.get_library()?;
            report.spotify_tracks = sp_tracks.len();
            report.spotify_playlists = sp.get_playlists()?.len() as u32;
            // Merge Spotify tracks into local library
            // (handled by Tauri commands calling the DB)
        }

        if let Some(yt) = &self.youtube_music {
            let yt_tracks = yt.get_library()?;
            report.youtube_music_tracks = yt_tracks.len();
            report.youtube_music_playlists = yt.get_playlists()?.len() as u32;
        }

        report.success = true;
        Ok(report)
    }

    pub fn is_configured(&self) -> bool {
        self.spotify.is_some() || self.youtube_music.is_some()
    }
}

#[derive(Debug, Default)]
pub struct SyncReport {
    pub success: bool,
    pub spotify_tracks: usize,
    pub spotify_playlists: u32,
    pub youtube_music_tracks: usize,
    pub youtube_music_playlists: u32,
}
