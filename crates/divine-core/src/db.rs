//! SQLite database for library, playlists, and search.

use crate::models::{Track, Playlist, TrackSource};
use rusqlite::{Connection, OptionalExtension, params};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use once_cell::sync::Lazy;

static DB: Lazy<Arc<Mutex<Option<Connection>>>> = Lazy::new(|| Arc::new(Mutex::new(None)));

pub struct Database {
    conn: Arc<Mutex<Connection>>,
}

impl Database {
    pub fn open() -> rusqlite::Result<Self> {
        let path = dirs::data_dir()
            .unwrap_or_else(|| PathBuf::from("."))
            .join("divine")
            .join("library.db");
        let _ = std::fs::create_dir_all(path.parent().unwrap());

        let conn = Connection::open(&path)?;
        Self::migrate(&conn)?;
        Ok(Database {
            conn: Arc::new(Mutex::new(conn)),
        })
    }

    fn migrate(conn: &Connection) -> rusqlite::Result<()> {
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS tracks (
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
            CREATE VIRTUAL TABLE IF NOT EXISTS track_search USING fts5(
                title, artist, album, content=tracks, content_rowid=rowid
            );
            CREATE TABLE IF NOT EXISTS sync_state (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );
        ")?;
        Ok(())
    }

    pub fn insert_track(&self, track: &Track) -> rusqlite::Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "INSERT OR REPLACE INTO tracks (id, title, artist, album, duration_ms, thumbnail, color, source, stream_url, added_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
            params![
                track.id,
                track.title,
                track.artist,
                track.album,
                track.duration_ms,
                track.thumbnail,
                track.color,
                serde_json::to_string(&track.source).unwrap(),
                track.stream_url,
                crate::models::now().to_rfc3339(),
            ],
        )?;
        conn.execute(
            "INSERT OR REPLACE INTO track_search (rowid, title, artist, album) VALUES (?1, ?2, ?3, ?4)",
            params![track.id, track.title, track.artist, track.album],
        )?;
        Ok(())
    }

    pub fn search_tracks(&self, query: &str, limit: u32) -> rusqlite::Result<Vec<Track>> {
        let conn = self.conn.lock().unwrap();
        let mut stmt = conn.prepare(
            "SELECT t.id, t.title, t.artist, t.album, t.duration_ms, t.thumbnail, t.color, t.source, t.stream_url
             FROM track_search ts
             JOIN tracks t ON t.id = ts.rowid
             WHERE track_search MATCH ?1
             LIMIT ?2",
        )?;
        let rows = stmt.query_map(params![query, limit], |row| {
            Ok(Track {
                id: row.get(0)?,
                title: row.get(1)?,
                artist: row.get(2)?,
                album: row.get(3)?,
                duration_ms: row.get(4)?,
                thumbnail: row.get(5)?,
                color: row.get(6)?,
                source: serde_json::from_str(&row.get::<_, String>(7)?).unwrap_or(TrackSource::Local),
                stream_url: row.get(8)?,
            })
        })?;
        let mut results = Vec::new();
        for row in rows {
            results.push(row?);
        }
        Ok(results)
    }

    pub fn get_all_tracks(&self) -> rusqlite::Result<Vec<Track>> {
        let conn = self.conn.lock().unwrap();
        let mut stmt = conn.prepare(
            "SELECT id, title, artist, album, duration_ms, thumbnail, color, source, stream_url FROM tracks",
        )?;
        let rows = stmt.query_map([], |row| {
            Ok(Track {
                id: row.get(0)?,
                title: row.get(1)?,
                artist: row.get(2)?,
                album: row.get(3)?,
                duration_ms: row.get(4)?,
                thumbnail: row.get(5)?,
                color: row.get(6)?,
                source: serde_json::from_str(&row.get::<_, String>(7)?).unwrap_or(TrackSource::Local),
                stream_url: row.get(8)?,
            })
        })?;
        let mut results = Vec::new();
        for row in rows {
            results.push(row?);
        }
        Ok(results)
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
                serde_json::to_string(&playlist.source).unwrap(),
                playlist.owner,
            ],
        )?;
        Ok(())
    }

    pub fn get_all_playlists(&self) -> rusqlite::Result<Vec<Playlist>> {
        let conn = self.conn.lock().unwrap();
        let mut stmt = conn.prepare(
            "SELECT id, name, description, thumbnail, track_count, source, owner FROM playlists",
        )?;
        let rows = stmt.query_map([], |row| {
            Ok(Playlist {
                id: row.get(0)?,
                name: row.get(1)?,
                description: row.get(2)?,
                thumbnail: row.get(3)?,
                track_count: row.get(4)?,
                source: serde_json::from_str(&row.get::<_, String>(5)?).unwrap_or(TrackSource::Local),
                owner: row.get(6)?,
            })
        })?;
        let mut results = Vec::new();
        for row in rows {
            results.push(row?);
        }
        Ok(results)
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
