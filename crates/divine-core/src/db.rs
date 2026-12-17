//! SQLite database for library, playlists, and search.

use crate::models::{Playlist, Track, TrackSource};
use rusqlite::{params, Connection, OptionalExtension};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

#[derive(Clone)]
pub struct Database {
    conn: Arc<Mutex<Connection>>,
}

fn source_str(source: &TrackSource) -> &'static str {
    source.as_str()
}

impl Database {
    pub fn open() -> rusqlite::Result<Self> {
        let path = dirs::data_dir()
            .unwrap_or_else(|| PathBuf::from("."))
            .join("divine")
            .join("library.db");
        Self::open_at(path)
    }

    pub fn open_at(path: PathBuf) -> rusqlite::Result<Self> {
        if let Some(parent) = path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        let conn = Connection::open(&path)?;
        Self::migrate(&conn)?;
        Ok(Database {
            conn: Arc::new(Mutex::new(conn)),
        })
    }

    fn migrate(conn: &Connection) -> rusqlite::Result<()> {
        conn.execute_batch(
            "PRAGMA journal_mode = WAL;
            CREATE TABLE IF NOT EXISTS tracks (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                artist TEXT NOT NULL,
                album TEXT NOT NULL,
                duration_ms INTEGER NOT NULL,
                thumbnail TEXT,
                color TEXT,
                source TEXT NOT NULL,
                stream_url TEXT,
                added_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS playlists (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                description TEXT,
                thumbnail TEXT,
                track_count INTEGER NOT NULL DEFAULT 0,
                source TEXT NOT NULL,
                owner TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS playlist_tracks (
                playlist_id TEXT NOT NULL,
                track_id TEXT NOT NULL,
                position INTEGER NOT NULL,
                PRIMARY KEY (playlist_id, track_id)
            );
            CREATE TABLE IF NOT EXISTS artists (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                thumbnail TEXT,
                source TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS albums (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                artist TEXT NOT NULL,
                year INTEGER,
                thumbnail TEXT,
                source TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS play_history (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                track_id TEXT NOT NULL,
                played_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS sync_state (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS liked_tracks (
                track_id TEXT PRIMARY KEY,
                liked_at TEXT NOT NULL
            );
            DROP TABLE IF EXISTS track_search;
            CREATE VIRTUAL TABLE track_search USING fts5(
                track_id UNINDEXED, title, artist, album
            );
            INSERT INTO track_search (track_id, title, artist, album)
                SELECT id, title, artist, album FROM tracks;
            ",
        )?;
        Ok(())
    }

    pub fn insert_track(&self, track: &Track) -> rusqlite::Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "INSERT INTO tracks (id, title, artist, album, duration_ms, thumbnail, color, source, stream_url, added_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
             ON CONFLICT(id) DO UPDATE SET
                title = excluded.title,
                artist = excluded.artist,
                album = excluded.album,
                duration_ms = excluded.duration_ms,
                thumbnail = COALESCE(excluded.thumbnail, tracks.thumbnail),
                color = COALESCE(excluded.color, tracks.color),
                source = excluded.source,
                stream_url = COALESCE(excluded.stream_url, tracks.stream_url)",
            params![
                track.id,
                track.title,
                track.artist,
                track.album,
                track.duration_ms,
                track.thumbnail,
                track.color,
                source_str(&track.source),
                track.stream_url,
                crate::models::now().to_rfc3339(),
            ],
        )?;
        conn.execute("DELETE FROM track_search WHERE track_id = ?1", params![track.id])?;
        conn.execute(
            "INSERT INTO track_search (track_id, title, artist, album) VALUES (?1, ?2, ?3, ?4)",
            params![track.id, track.title, track.artist, track.album],
        )?;
        Ok(())
    }

    pub fn set_stream_url(&self, track_id: &str, url: &str) -> rusqlite::Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "UPDATE tracks SET stream_url = ?2 WHERE id = ?1",
            params![track_id, url],
        )?;
        Ok(())
    }

    fn row_to_track(row: &rusqlite::Row<'_>) -> rusqlite::Result<Track> {
        let source_raw: String = row.get(7)?;
        let source = match source_raw.as_str() {
            "spotify" => TrackSource::Spotify,
            "youtube_music" => TrackSource::YouTubeMusic,
            _ => serde_json::from_str::<TrackSource>(&source_raw).unwrap_or(TrackSource::Local),
        };
        Ok(Track {
            id: row.get(0)?,
            title: row.get(1)?,
            artist: row.get(2)?,
            album: row.get(3)?,
            duration_ms: row.get(4)?,
            thumbnail: row.get(5)?,
            color: row.get(6)?,
            source,
            stream_url: row.get(8)?,
        })
    }

    fn fts_query(query: &str) -> String {
        query
            .split_whitespace()
            .filter(|t| !t.is_empty())
            .map(|t| format!("\"{}\"*", t.replace('"', "\"\"")))
            .collect::<Vec<_>>()
            .join(" ")
    }

    pub fn search_tracks(&self, query: &str, limit: u32) -> rusqlite::Result<Vec<Track>> {
        let trimmed = query.trim();
        if trimmed.is_empty() {
            let conn = self.conn.lock().unwrap();
            let mut stmt = conn.prepare(
                "SELECT id, title, artist, album, duration_ms, thumbnail, color, source, stream_url
                 FROM tracks ORDER BY added_at DESC LIMIT ?1",
            )?;
            let rows = stmt.query_map(params![limit], Self::row_to_track)?;
            return rows.collect();
        }
        let conn = self.conn.lock().unwrap();
        let fts = Self::fts_query(trimmed);
        let mut stmt = conn.prepare(
            "SELECT t.id, t.title, t.artist, t.album, t.duration_ms, t.thumbnail, t.color, t.source, t.stream_url
             FROM track_search ts
             JOIN tracks t ON t.id = ts.track_id
             WHERE track_search MATCH ?1
             LIMIT ?2",
        )?;
        let rows = stmt.query_map(params![fts, limit], Self::row_to_track)?;
        rows.collect()
    }

    pub fn get_all_tracks(&self) -> rusqlite::Result<Vec<Track>> {
        let conn = self.conn.lock().unwrap();
        let mut stmt = conn.prepare(
            "SELECT id, title, artist, album, duration_ms, thumbnail, color, source, stream_url
             FROM tracks ORDER BY added_at DESC",
        )?;
        let rows = stmt.query_map([], Self::row_to_track)?;
        rows.collect()
    }

    pub fn get_track(&self, id: &str) -> rusqlite::Result<Option<Track>> {
        let conn = self.conn.lock().unwrap();
        conn.query_row(
            "SELECT id, title, artist, album, duration_ms, thumbnail, color, source, stream_url
             FROM tracks WHERE id = ?1",
            params![id],
            Self::row_to_track,
        )
        .optional()
    }

    /// Remove cached provider tracks for a source before a fresh sync.
    pub fn clear_tracks_by_source(&self, source: TrackSource) -> rusqlite::Result<()> {
        let s = source_str(&source);
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "DELETE FROM track_search WHERE track_id IN (SELECT id FROM tracks WHERE source = ?1)",
            params![s],
        )?;
        conn.execute("DELETE FROM tracks WHERE source = ?1", params![s])?;
        Ok(())
    }

    pub fn insert_playlist(&self, playlist: &Playlist) -> rusqlite::Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "INSERT OR REPLACE INTO playlists (id, name, description, thumbnail, track_count, source, owner)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![
                playlist.id,
                playlist.name,
                playlist.description,
                playlist.thumbnail,
                playlist.track_count,
                source_str(&playlist.source),
                playlist.owner,
            ],
        )?;
        Ok(())
    }

    pub fn get_all_playlists(&self) -> rusqlite::Result<Vec<Playlist>> {
        let conn = self.conn.lock().unwrap();
        let mut stmt = conn.prepare(
            "SELECT id, name, description, thumbnail, track_count, source, owner FROM playlists ORDER BY name COLLATE NOCASE",
        )?;
        let rows = stmt.query_map([], |row| {
            let source_raw: String = row.get(5)?;
            let source = match source_raw.as_str() {
                "spotify" => TrackSource::Spotify,
                "youtube_music" => TrackSource::YouTubeMusic,
                _ => serde_json::from_str::<TrackSource>(&source_raw).unwrap_or(TrackSource::Local),
            };
            Ok(Playlist {
                id: row.get(0)?,
                name: row.get(1)?,
                description: row.get(2)?,
                thumbnail: row.get(3)?,
                track_count: row.get(4)?,
                source,
                owner: row.get(6)?,
            })
        })?;
        rows.collect()
    }

    pub fn get_playlist(&self, id: &str) -> rusqlite::Result<Option<Playlist>> {
        let conn = self.conn.lock().unwrap();
        conn.query_row(
            "SELECT id, name, description, thumbnail, track_count, source, owner FROM playlists WHERE id = ?1",
            params![id],
            |row| {
                let source_raw: String = row.get(5)?;
                let source = match source_raw.as_str() {
                    "spotify" => TrackSource::Spotify,
                    "youtube_music" => TrackSource::YouTubeMusic,
                    _ => serde_json::from_str::<TrackSource>(&source_raw).unwrap_or(TrackSource::Local),
                };
                Ok(Playlist {
                    id: row.get(0)?,
                    name: row.get(1)?,
                    description: row.get(2)?,
                    thumbnail: row.get(3)?,
                    track_count: row.get(4)?,
                    source,
                    owner: row.get(6)?,
                })
            },
        )
        .optional()
    }

    pub fn clear_playlists_by_source(&self, source: TrackSource) -> rusqlite::Result<()> {
        let s = source_str(&source);
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "DELETE FROM playlist_tracks WHERE playlist_id IN (SELECT id FROM playlists WHERE source = ?1)",
            params![s],
        )?;
        conn.execute("DELETE FROM playlists WHERE source = ?1", params![s])?;
        Ok(())
    }

    pub fn clear_playlist_tracks(&self, playlist_id: &str) -> rusqlite::Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "DELETE FROM playlist_tracks WHERE playlist_id = ?1",
            params![playlist_id],
        )?;
        Ok(())
    }

    pub fn insert_playlist_track(
        &self,
        playlist_id: &str,
        track_id: &str,
        position: u32,
    ) -> rusqlite::Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "INSERT OR REPLACE INTO playlist_tracks (playlist_id, track_id, position) VALUES (?1, ?2, ?3)",
            params![playlist_id, track_id, position],
        )?;
        Ok(())
    }

    pub fn get_playlist_tracks(&self, playlist_id: &str) -> rusqlite::Result<Vec<Track>> {
        let conn = self.conn.lock().unwrap();
        let mut stmt = conn.prepare(
            "SELECT t.id, t.title, t.artist, t.album, t.duration_ms, t.thumbnail, t.color, t.source, t.stream_url
             FROM playlist_tracks pt
             JOIN tracks t ON t.id = pt.track_id
             WHERE pt.playlist_id = ?1
             ORDER BY pt.position ASC",
        )?;
        let rows = stmt.query_map(params![playlist_id], Self::row_to_track)?;
        rows.collect()
    }

    pub fn set_liked(&self, track_id: &str, liked: bool) -> rusqlite::Result<()> {
        let conn = self.conn.lock().unwrap();
        if liked {
            conn.execute(
                "INSERT OR REPLACE INTO liked_tracks (track_id, liked_at) VALUES (?1, ?2)",
                params![track_id, crate::models::now().to_rfc3339()],
            )?;
        } else {
            conn.execute(
                "DELETE FROM liked_tracks WHERE track_id = ?1",
                params![track_id],
            )?;
        }
        Ok(())
    }

    pub fn get_liked_tracks(&self) -> rusqlite::Result<Vec<String>> {
        let conn = self.conn.lock().unwrap();
        let mut stmt = conn.prepare("SELECT track_id FROM liked_tracks ORDER BY liked_at DESC")?;
        let rows = stmt.query_map([], |row| row.get(0))?;
        rows.collect()
    }

    pub fn get_sync_state(&self, key: &str) -> rusqlite::Result<Option<String>> {
        let conn = self.conn.lock().unwrap();
        conn.query_row(
            "SELECT value FROM sync_state WHERE key = ?1",
            params![key],
            |row| row.get(0),
        )
        .optional()
    }

    pub fn set_sync_state(&self, key: &str, value: &str) -> rusqlite::Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "INSERT OR REPLACE INTO sync_state (key, value) VALUES (?1, ?2)",
            params![key, value],
        )?;
        Ok(())
    }

    pub fn record_play(&self, track_id: &str) -> rusqlite::Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "INSERT INTO play_history (track_id, played_at) VALUES (?1, ?2)",
            params![track_id, crate::models::now().to_rfc3339()],
        )?;
        Ok(())
    }

    pub fn get_recent_tracks(&self, limit: u32) -> rusqlite::Result<Vec<Track>> {
        let conn = self.conn.lock().unwrap();
        let mut stmt = conn.prepare(
            "SELECT t.id, t.title, t.artist, t.album, t.duration_ms, t.thumbnail, t.color, t.source, t.stream_url
             FROM tracks t
             JOIN (
                SELECT track_id, MAX(played_at) AS last_played
                FROM play_history GROUP BY track_id
             ) h ON h.track_id = t.id
             ORDER BY h.last_played DESC
             LIMIT ?1",
        )?;
        let rows = stmt.query_map(params![limit], Self::row_to_track)?;
        rows.collect()
    }

    pub fn storage_stats(&self) -> rusqlite::Result<(u64, u64)> {
        let conn = self.conn.lock().unwrap();
        let track_count: u64 = conn.query_row("SELECT COUNT(*) FROM tracks", [], |r| r.get(0))?;
        let page_count: u64 = conn.query_row("PRAGMA page_count", [], |r| r.get(0))?;
        let page_size: u64 = conn.query_row("PRAGMA page_size", [], |r| r.get(0))?;
        Ok((track_count, page_count * page_size))
    }

    /// Delete all cached provider tracks/playlists. Keeps local tracks and liked markers.
    pub fn clear_provider_cache(&self) -> rusqlite::Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "DELETE FROM playlist_tracks WHERE playlist_id IN (SELECT id FROM playlists WHERE source != 'local')",
            [],
        )?;
        conn.execute("DELETE FROM playlists WHERE source != 'local'", [])?;
        conn.execute(
            "DELETE FROM track_search WHERE track_id IN (SELECT id FROM tracks WHERE source != 'local')",
            [],
        )?;
        conn.execute("DELETE FROM tracks WHERE source != 'local'", [])?;
        Ok(())
    }

    pub fn get_track_count_by_source(&self, source: &TrackSource) -> rusqlite::Result<u64> {
        let conn = self.conn.lock().unwrap();
        conn.query_row(
            "SELECT COUNT(*) FROM tracks WHERE source = ?1",
            params![source.as_str()],
            |r| r.get(0),
        )
    }

    pub fn conn(&self) -> std::sync::MutexGuard<'_, Connection> {
        self.conn.lock().unwrap()
    }
}

impl Default for Database {
    fn default() -> Self {
        Self::open().expect("failed to open database")
    }
}

pub fn get_db() -> Database {
    Database::open().expect("failed to open database")
}
