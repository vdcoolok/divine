//! Audio playback engine for Divine music player.

pub mod backend;
pub mod decoder;
pub mod engine;
pub mod metadata;
pub mod player;
pub mod pipeline;
pub mod dsd;
pub mod output;

use anyhow::Result;

/// Initialize the audio engine.
pub fn init() -> Result<()> {
    Ok(())
}
