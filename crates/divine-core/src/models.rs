//! Core data models for Divine music player.

use serde::{Deserialize, Serialize};
use uuid::Uuid;
use chrono::{DateTime, Utc};

/// A music track.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Track {
    pub id: String,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub duration_ms: u32,
    pub thumbnail: Option<String>,
    pub color: Option<String>,
    pub source: TrackSource,
    pub stream_url: Option<String>,
}

/// Where a track comes from.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum TrackSource {
    Spotify,
    #[serde(rename = "youtube_music", alias = "you_tube_music")]
    YouTubeMusic,
    #[serde(rename = "youtube")]
    YouTube,
    Monochrome,
    #[serde(rename = "apple_music", alias = "apple", alias = "applemusic")]
    AppleMusic,
    Local,
}

impl TrackSource {
    pub fn as_str(&self) -> &'static str {
        match self {
            TrackSource::Spotify => "spotify",
            TrackSource::YouTubeMusic => "youtube_music",
            TrackSource::YouTube => "youtube",
            TrackSource::Monochrome => "monochrome",
            TrackSource::AppleMusic => "apple_music",
            TrackSource::Local => "local",
        }
    }

    pub fn from_str_loose(value: &str) -> Self {
        match value.trim().to_ascii_lowercase().as_str() {
            "spotify" => TrackSource::Spotify,
            "youtube_music" | "youtubemusic" => TrackSource::YouTubeMusic,
            "youtube" => TrackSource::YouTube,
            "monochrome" | "mono" => TrackSource::Monochrome,
            "apple_music" | "apple" | "applemusic" => TrackSource::AppleMusic,
            _ => TrackSource::Local,
        }
    }
}

/// A playlist.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Playlist {
    pub id: String,
    pub name: String,
    pub description: Option<String>,
    pub thumbnail: Option<String>,
    pub track_count: u32,
    pub source: TrackSource,
    pub owner: String,
}

/// An artist.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Artist {
    pub id: String,
    pub name: String,
    pub thumbnail: Option<String>,
    pub source: TrackSource,
}

/// An album.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Album {
    pub id: String,
    pub title: String,
    pub artist: String,
    pub year: Option<u32>,
    pub thumbnail: Option<String>,
    pub source: TrackSource,
}

/// Playback state.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum PlaybackState {
    Stopped,
    Playing,
    Paused,
}

/// A queue item.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct QueueItem {
    pub track: Track,
    pub position: u32,
}

impl Default for PlaybackState {
    fn default() -> Self {
        PlaybackState::Stopped
    }
}

/// Generate a new UUID string.
pub fn new_id() -> String {
    Uuid::new_v4().to_string()
}

/// Current timestamp.
pub fn now() -> DateTime<Utc> {
    Utc::now()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn youtube_source_serde_round_trip() {
        let encoded = serde_json::to_string(&TrackSource::YouTube).expect("serialize");
        assert_eq!(encoded, "\"youtube\"");
        let decoded: TrackSource = serde_json::from_str(&encoded).expect("deserialize");
        assert_eq!(decoded, TrackSource::YouTube);
    }

    #[test]
    fn youtube_source_string_mappings() {
        assert_eq!(TrackSource::YouTube.as_str(), "youtube");
        assert_eq!(TrackSource::from_str_loose("youtube"), TrackSource::YouTube);
        assert_eq!(TrackSource::from_str_loose("YouTube"), TrackSource::YouTube);
        assert_eq!(
            TrackSource::from_str_loose("youtube_music"),
            TrackSource::YouTubeMusic
        );
        assert_eq!(
            TrackSource::from_str_loose("youtubemusic"),
            TrackSource::YouTubeMusic
        );
    }
}
