//! Local music file provider using walkdir + symphonia metadata.

use crate::Provider;
use divine_core::models::{Track, Playlist, TrackSource};
use anyhow::Result;
use std::path::PathBuf;

#[derive(Debug, Clone)]
pub struct Local {
    music_dirs: Vec<PathBuf>,
}

impl Local {
    pub fn new(music_dirs: Vec<PathBuf>) -> Self {
        Self { music_dirs }
    }
}

impl Provider for Local {
    fn name(&self) -> &str {
        "Local"
    }

    fn source(&self) -> TrackSource {
        TrackSource::Local
    }

    fn browse(&self) -> Result<Vec<Track>> {
        // Return recently added local tracks
        self.scan()
    }

    fn search(&self, query: &str, limit: u32) -> Result<Vec<Track>> {
        // Search local tracks by title/artist
        let tracks = self.scan()?;
        let q = query.to_lowercase();
        let results: Vec<Track> = tracks.into_iter()
            .filter(|t| t.title.to_lowercase().contains(&q) || t.artist.to_lowercase().contains(&q))
            .take(limit as usize)
            .collect();
        Ok(results)
    }

    fn get_track_url(&self, track_id: &str) -> Result<String> {
        let path = track_id.strip_prefix("local:").unwrap_or(track_id).trim();
        if path.is_empty() {
            anyhow::bail!("missing local track path");
        }
        Ok(format!("file://{path}"))
    }

    fn get_library(&self) -> Result<Vec<Track>> {
        self.scan()
    }

    fn get_playlists(&self) -> Result<Vec<Playlist>> {
        Ok(Vec::new())
    }

    fn import_playlist(&self, _playlist_id: &str) -> Result<Playlist> {
        anyhow::bail!("local playlists not supported yet")
    }
}

impl Local {
    fn scan(&self) -> Result<Vec<Track>> {
        let mut tracks = Vec::new();
        for dir in &self.music_dirs {
            for entry in walkdir::WalkDir::new(dir).into_iter().filter_map(|e| e.ok()) {
                let path = entry.path();
                if path.is_file() {
                    if let Some(ext) = path.extension() {
                        let ext = ext.to_string_lossy().to_lowercase();
                        if matches!(ext.as_str(), "mp3" | "flac" | "ogg" | "wav" | "m4a" | "aac") {
                            if let Ok(track) = self.metadata_from_path(path) {
                                tracks.push(track);
                            }
                        }
                    }
                }
            }
        }
        Ok(tracks)
    }

    fn metadata_from_path(&self, path: &std::path::Path) -> Result<Track> {
        let stem = path
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("Untitled")
            .trim();
        let (artist, title) = match stem.split_once(" - ") {
            Some((a, t)) if !a.trim().is_empty() && !t.trim().is_empty() => {
                (a.trim().to_string(), t.trim().to_string())
            }
            _ => (String::new(), stem.to_string()),
        };
        Ok(Track {
            id: format!("local:{}", path.display()),
            title,
            artist,
            album: String::new(),
            duration_ms: 0,
            thumbnail: None,
            color: None,
            source: TrackSource::Local,
            stream_url: Some(format!("file://{}", path.to_string_lossy())),
        })
    }
}
