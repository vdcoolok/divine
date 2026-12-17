//! Audio player state machine and queue management.

use divine_core::models::{Track, PlaybackState};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

/// Playback state machine.
pub struct Player {
    state: Arc<AtomicBool>, // true = playing, false = paused/stopped
    current_track: Option<Track>,
    volume: f32,
    position_ms: u64,
}

impl Player {
    pub fn new() -> Self {
        Self {
            state: Arc::new(AtomicBool::new(false)),
            current_track: None,
            volume: 1.0,
            position_ms: 0,
        }
    }

    pub fn state(&self) -> PlaybackState {
        if self.state.load(Ordering::SeqCst) {
            PlaybackState::Playing
        } else {
            PlaybackState::Paused
        }
    }

    pub fn play(&mut self, track: Track) {
        self.current_track = Some(track);
        self.state.store(true, Ordering::SeqCst);
    }

    pub fn pause(&mut self) {
        self.state.store(false, Ordering::SeqCst);
    }

    pub fn resume(&mut self) {
        self.state.store(true, Ordering::SeqCst);
    }

    pub fn stop(&mut self) {
        self.state.store(false, Ordering::SeqCst);
        self.current_track = None;
        self.position_ms = 0;
    }

    pub fn current_track(&self) -> Option<&Track> {
        self.current_track.as_ref()
    }

    pub fn set_volume(&mut self, volume: f32) {
        self.volume = volume.clamp(0.0, 1.0);
    }

    pub fn volume(&self) -> f32 {
        self.volume
    }

    pub fn set_position(&mut self, ms: u64) {
        self.position_ms = ms;
    }

    pub fn position(&self) -> u64 {
        self.position_ms
    }
}

impl Default for Player {
    fn default() -> Self {
        Self::new()
    }
}
