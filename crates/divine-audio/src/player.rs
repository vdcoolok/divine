//! Audio player state machine and native playback ownership.

use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use divine_core::models::{PlaybackState, Track};

use crate::engine::NativeEngine;

/// Core playback parameters used when starting a local file natively.
pub struct NativePlayRequest<'a> {
    pub path: &'a Path,
    pub pcm_mode: &'a str,
    pub sample_rate_policy: &'a str,
    pub bit_perfect_mode: &'a str,
    pub convert_for_limited_dac: bool,
    pub output_device: &'a str,
    pub prefer_usb_dac: bool,
    pub volume: f32,
    pub start_ms: u64,
}

pub struct Player {
    state: Arc<AtomicBool>,
    current_track: Option<Track>,
    volume: f32,
    position_ms: u64,
    engine: Option<NativeEngine>,
}

impl Player {
    pub fn new() -> Self {
        Self {
            state: Arc::new(AtomicBool::new(false)),
            current_track: None,
            volume: 1.0,
            position_ms: 0,
            engine: None,
        }
    }

    pub fn state(&self) -> PlaybackState {
        if self.state.load(Ordering::SeqCst) {
            PlaybackState::Playing
        } else {
            PlaybackState::Paused
        }
    }

    /// Start remote playback state. Any native engine is stopped.
    pub fn play(&mut self, track: Track) {
        if let Some(engine) = self.engine.take() {
            engine.set_volume(0.0);
        }
        self.current_track = Some(track);
        self.state.store(true, Ordering::SeqCst);
        self.position_ms = 0;
    }

    /// Start local native playback. The engine takes ownership of the audio stream.
    pub fn play_file(&mut self, track: Track, request: NativePlayRequest<'_>) -> anyhow::Result<()> {
        if let Some(engine) = self.engine.take() {
            engine.set_volume(0.0);
        }
        let engine = NativeEngine::play(
            request.path,
            request.pcm_mode,
            request.sample_rate_policy,
            request.bit_perfect_mode,
            request.convert_for_limited_dac,
            request.output_device,
            request.prefer_usb_dac,
            request.volume,
            request.start_ms,
        )?;
        self.volume = request.volume.clamp(0.0, 1.0);
        self.position_ms = request.start_ms;
        self.current_track = Some(track);
        self.state.store(true, Ordering::SeqCst);
        self.engine = Some(engine);
        Ok(())
    }

    pub fn has_native_engine(&self) -> bool {
        self.engine.is_some()
    }

    pub fn native_ended(&self) -> bool {
        self.engine
            .as_ref()
            .map(|e| e.is_finished())
            .unwrap_or(false)
    }

    pub fn native_error(&self) -> Option<String> {
        self.engine.as_ref().and_then(|e| e.take_error())
    }

    pub fn pause(&mut self) -> Result<(), String> {
        if let Some(engine) = &self.engine {
            engine.pause();
        }
        self.state.store(false, Ordering::SeqCst);
        Ok(())
    }

    pub fn resume(&mut self) -> Result<(), String> {
        if let Some(engine) = &self.engine {
            if engine.is_finished() {
                engine.seek(0);
            }
            engine.resume().map_err(|e| e.to_string())?;
        }
        self.state.store(true, Ordering::SeqCst);
        Ok(())
    }

    pub fn stop(&mut self) {
        if let Some(engine) = self.engine.take() {
            engine.set_volume(0.0);
        }
        self.state.store(false, Ordering::SeqCst);
        self.current_track = None;
        self.position_ms = 0;
    }

    pub fn current_track(&self) -> Option<&Track> {
        self.current_track.as_ref()
    }

    pub fn set_volume(&mut self, volume: f32) {
        self.volume = volume.clamp(0.0, 1.0);
        if let Some(engine) = &self.engine {
            engine.set_volume(self.volume);
        }
    }

    pub fn volume(&self) -> f32 {
        self.volume
    }

    pub fn set_position(&mut self, ms: u64) {
        self.position_ms = ms;
        if let Some(engine) = &self.engine {
            engine.seek(ms);
        }
    }

    pub fn position(&self) -> u64 {
        if let Some(engine) = &self.engine {
            return engine.position_ms();
        }
        self.position_ms
    }
}

impl Default for Player {
    fn default() -> Self {
        Self::new()
    }
}
