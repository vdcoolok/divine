//! Scrobbling timing rules and a persistent offline outbox.

use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::Mutex;

pub const PROVIDER_LASTFM: &str = "lastfm";
pub const PROVIDER_LISTENBRAINZ: &str = "listenbrainz";
pub const PROVIDER_RESONANCE: &str = "resonance";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct ScrobbleEntry {
    pub id: String,
    pub provider: String,
    pub artist: String,
    pub title: String,
    pub album: String,
    pub duration_sec: f64,
    pub played_at: i64,
    pub attempts: u32,
    pub last_error: String,
}

impl ScrobbleEntry {
    pub fn new(provider: &str, artist: &str, title: &str, album: &str, duration_sec: f64, played_at: i64) -> Self {
        Self {
            id: uuid::Uuid::new_v4().to_string(),
            provider: provider.to_string(),
            artist: artist.to_string(),
            title: title.to_string(),
            album: album.to_string(),
            duration_sec: duration_sec.max(0.0),
            played_at,
            attempts: 0,
            last_error: String::new(),
        }
    }
}

pub struct ScrobbleOutbox {
    entries: Mutex<Vec<ScrobbleEntry>>,
    path: PathBuf,
}

impl ScrobbleOutbox {
    pub fn open(path: PathBuf) -> Self {
        let entries = crate::auth::load_json::<Vec<ScrobbleEntry>>(&path);
        Self {
            entries: Mutex::new(entries),
            path,
        }
    }

    fn persist(&self, entries: &[ScrobbleEntry]) -> Result<(), String> {
        crate::auth::save_json(&self.path, &entries.to_vec()).map_err(|e| e.to_string())
    }

    pub fn len(&self) -> usize {
        self.entries.lock().map(|e| e.len()).unwrap_or(0)
    }

    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }

    pub fn entries(&self) -> Vec<ScrobbleEntry> {
        self.entries.lock().map(|e| e.clone()).unwrap_or_default()
    }

    pub fn pending(&self, limit: usize) -> Vec<ScrobbleEntry> {
        self.entries
            .lock()
            .map(|e| e.iter().take(limit).cloned().collect())
            .unwrap_or_default()
    }

    pub fn enqueue(&self, entry: ScrobbleEntry) -> Result<usize, String> {
        let mut guard = self.entries.lock().map_err(|e| e.to_string())?;
        let duplicate = guard.iter().any(|e| {
            e.provider == entry.provider
                && e.artist == entry.artist
                && e.title == entry.title
                && e.played_at == entry.played_at
        });
        if !duplicate {
            guard.push(entry);
        }
        let count = guard.len();
        self.persist(&guard)?;
        Ok(count)
    }

    pub fn remove(&self, id: &str) -> Result<(), String> {
        let mut guard = self.entries.lock().map_err(|e| e.to_string())?;
        guard.retain(|e| e.id != id);
        self.persist(&guard)
    }

    pub fn mark_failed(&self, id: &str, error: &str) -> Result<(), String> {
        let mut guard = self.entries.lock().map_err(|e| e.to_string())?;
        if let Some(entry) = guard.iter_mut().find(|e| e.id == id) {
            entry.attempts = entry.attempts.saturating_add(1);
            entry.last_error = error.chars().take(300).collect();
        }
        self.persist(&guard)
    }

    pub fn clear_provider(&self, provider: &str) -> Result<(), String> {
        let mut guard = self.entries.lock().map_err(|e| e.to_string())?;
        guard.retain(|e| e.provider != provider);
        self.persist(&guard)
    }

    pub fn clear(&self) -> Result<(), String> {
        let mut guard = self.entries.lock().map_err(|e| e.to_string())?;
        guard.clear();
        self.persist(&guard)
    }
}

pub fn scrobble_due_after(track_secs: f64, percent: f64, max_secs: f64) -> f64 {
    if track_secs <= 0.0 || !track_secs.is_finite() {
        return 0.0;
    }
    let share = track_secs * percent.clamp(0.0, 1.0);
    if max_secs > 0.0 {
        share.min(max_secs)
    } else {
        share
    }
}

pub fn is_scrobble_eligible(duration_secs: f64, min_duration_secs: f64) -> bool {
    duration_secs.is_finite()
        && duration_secs > 0.0
        && duration_secs >= min_duration_secs.max(0.0)
}

pub fn should_scrobble(
    position_secs: f64,
    duration_secs: f64,
    min_duration_secs: f64,
    delay_percent: f64,
    delay_max_secs: f64,
) -> bool {
    if !is_scrobble_eligible(duration_secs, min_duration_secs) {
        return false;
    }
    position_secs >= scrobble_due_after(duration_secs, delay_percent, delay_max_secs)
}

pub fn resonance_threshold_met(position_secs: f64, duration_secs: f64, threshold_percent: f64) -> bool {
    if duration_secs <= 0.0 || !duration_secs.is_finite() {
        return false;
    }
    let share = position_secs / duration_secs * 100.0;
    share >= threshold_percent.clamp(0.0, 100.0)
}

pub fn primary_artist(artist: &str) -> &str {
    let trimmed = artist.trim();
    let mut cut = trimmed.len();
    for separator in [",", " feat.", " feat ", " featuring ", " ft.", " ft ", " & ", " x "] {
        if let Some(index) = trimmed.find(separator) {
            if index < cut {
                cut = index;
            }
        }
    }
    trimmed[..cut].trim()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_outbox(name: &str) -> ScrobbleOutbox {
        let path = std::env::temp_dir().join(format!(
            "divine-scrobble-{name}-{}-{}.json",
            std::process::id(),
            uuid::Uuid::new_v4()
        ));
        let _ = std::fs::remove_file(&path);
        ScrobbleOutbox::open(path)
    }

    #[test]
    fn due_time_caps_at_maximum() {
        assert_eq!(scrobble_due_after(200.0, 0.5, 180.0), 100.0);
        assert_eq!(scrobble_due_after(600.0, 0.5, 180.0), 180.0);
        assert_eq!(scrobble_due_after(0.0, 0.5, 180.0), 0.0);
        assert_eq!(scrobble_due_after(60.0, 0.5, 0.0), 30.0);
    }

    #[test]
    fn short_tracks_are_not_scrobbled() {
        assert!(!is_scrobble_eligible(29.0, 30.0));
        assert!(is_scrobble_eligible(31.0, 30.0));
        assert!(!should_scrobble(25.0, 25.0, 30.0, 0.5, 180.0));
        assert!(should_scrobble(30.0, 60.0, 30.0, 0.5, 180.0));
        assert!(!should_scrobble(29.0, 60.0, 30.0, 0.5, 180.0));
        assert!(should_scrobble(180.0, 600.0, 30.0, 0.5, 180.0));
        assert!(!should_scrobble(179.0, 600.0, 30.0, 0.5, 180.0));
    }

    #[test]
    fn resonance_threshold_uses_share() {
        assert!(resonance_threshold_met(45.0, 100.0, 45.0));
        assert!(!resonance_threshold_met(44.9, 100.0, 45.0));
        assert!(!resonance_threshold_met(10.0, 0.0, 45.0));
    }

    #[test]
    fn primary_artist_splits_common_separators() {
        assert_eq!(primary_artist("A, B"), "A");
        assert_eq!(primary_artist("A feat. B"), "A");
        assert_eq!(primary_artist("A featuring B"), "A");
        assert_eq!(primary_artist("A & B"), "A");
        assert_eq!(primary_artist("A ft B"), "A");
        assert_eq!(primary_artist("Simon"), "Simon");
    }

    #[test]
    fn outbox_persists_and_deduplicates() {
        let outbox = temp_outbox("persist");
        let entry = ScrobbleEntry::new(PROVIDER_LASTFM, "Artist", "Song", "Album", 200.0, 1000);
        assert_eq!(outbox.enqueue(entry.clone()).unwrap(), 1);
        assert_eq!(outbox.enqueue(entry.clone()).unwrap(), 1);
        assert_eq!(outbox.len(), 1);

        let id = outbox.entries()[0].id.clone();
        outbox.mark_failed(&id, "offline").unwrap();
        let reopened = ScrobbleOutbox::open(outbox.path.clone());
        let entries = reopened.entries();
        assert_eq!(entries.len(), 1);
        assert_eq!(entries[0].attempts, 1);
        assert_eq!(entries[0].last_error, "offline");

        reopened.remove(&id).unwrap();
        assert!(reopened.is_empty());
        let _ = std::fs::remove_file(&outbox.path);
    }

    #[test]
    fn outbox_filters_by_provider() {
        let outbox = temp_outbox("provider");
        outbox
            .enqueue(ScrobbleEntry::new(PROVIDER_LASTFM, "A", "One", "", 120.0, 10))
            .unwrap();
        outbox
            .enqueue(ScrobbleEntry::new(PROVIDER_LISTENBRAINZ, "B", "Two", "", 120.0, 11))
            .unwrap();
        outbox.clear_provider(PROVIDER_LASTFM).unwrap();
        assert_eq!(outbox.entries().len(), 1);
        assert_eq!(outbox.entries()[0].provider, PROVIDER_LISTENBRAINZ);
        let _ = std::fs::remove_file(&outbox.path);
    }
}
