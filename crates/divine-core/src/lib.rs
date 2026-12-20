//! Core types, database, settings, and sync for Divine music player.

pub mod models;
pub mod db;
pub mod auth;
pub mod settings;
pub mod sync;
pub mod scrobble;
pub mod integrations;

use anyhow::Result;

/// Initialize the core crate: open database, load settings, prepare sync.
pub fn init() -> Result<()> {
    let _db = db::Database::open()?;
    Ok(())
}
