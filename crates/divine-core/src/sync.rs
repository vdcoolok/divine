//! Sync state management for two-way Spotify/YouTube Music sync.

use chrono::{DateTime, Utc, Duration};
use serde::{Deserialize, Serialize};

/// State of a sync operation.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SyncState {
    pub last_sync: Option<DateTime<Utc>>,
    pub spotify_synced: bool,
    pub youtube_music_synced: bool,
    pub sync_interval_minutes: u64,
}

impl Default for SyncState {
    fn default() -> Self {
        Self {
            last_sync: None,
            spotify_synced: false,
            youtube_music_synced: false,
            sync_interval_minutes: 30,
        }
    }
}

impl SyncState {
    pub fn new() -> Self {
        Self::default()
    }

    /// Returns true if it's time to sync based on the interval.
    pub fn is_due(&self) -> bool {
        match self.last_sync {
            None => true,
            Some(last) => Utc::now() - last > Duration::minutes(self.sync_interval_minutes as i64),
        }
    }

    pub fn mark_synced(&mut self) {
        self.last_sync = Some(Utc::now());
        self.spotify_synced = true;
        self.youtube_music_synced = true;
    }
}
