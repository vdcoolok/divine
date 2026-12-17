//! Audio playback engine for Divine music player.

pub mod backend;
pub mod decoder;
pub mod player;

use anyhow::Result;

/// Initialize the audio engine.
pub fn init() -> Result<()> {
    Ok(())
}
