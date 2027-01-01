//! Music providers for Divine: Spotify, YouTube Music, Local, and sync.

pub mod spotify;
pub mod applemusic;
pub mod youtube_music;
pub mod monochrome;
pub mod lyrics;
pub mod metadata;
mod lyrics_ttml;
pub mod local;
pub mod sync;

use divine_core::models::{Track, Playlist, TrackSource};

/// A resolved playable stream together with the request headers the origin expects.
#[derive(Debug, Clone)]
pub struct TrackStream {
    pub url: String,
    pub user_agent: Option<String>,
    pub referer: Option<String>,
}

#[derive(Debug, Clone)]
pub struct PairedTrackStream {
    pub video: TrackStream,
    pub audio: TrackStream,
    pub quality: String,
}

/// Trait that all music providers implement.
pub trait Provider: Send + Sync {
    fn name(&self) -> &str;
    fn source(&self) -> TrackSource;

    /// Browse featured/content for the home screen.
    fn browse(&self) -> anyhow::Result<Vec<Track>>;

    /// Search for tracks matching the query.
    fn search(&self, query: &str, limit: u32) -> anyhow::Result<Vec<Track>>;

    /// Get a playable stream URL for a track.
    fn get_track_url(&self, track_id: &str) -> anyhow::Result<String>;

    /// Get the user's library tracks.
    fn get_library(&self) -> anyhow::Result<Vec<Track>>;

    /// Get the user's playlists.
    fn get_playlists(&self) -> anyhow::Result<Vec<Playlist>>;

    /// Import a playlist from this provider into the local library.
    fn import_playlist(&self, playlist_id: &str) -> anyhow::Result<Playlist>;
}
