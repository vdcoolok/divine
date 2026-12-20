//! SQLite database for library, playlists, and search.

use crate::models::{Playlist, Track, TrackSource};
use rusqlite::{params, Connection, OptionalExtension};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};


#[derive(Debug, Clone, serde::Serialize)]
pub struct TrackPlayStat {
    pub id: String,
    pub title: String,
    pub artist: String,
    pub thumbnail: Option<String>,
    pub duration_ms: i64,
    pub plays: u64,
    pub listened_ms: i64,
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct ArtistPlayStat {
    pub name: String,
    pub plays: u64,
    pub listened_ms: i64,
    pub thumbnail: Option<String>,
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct DailyPlayStat {
    pub date: String,
    pub plays: u64,
    pub listened_ms: i64,
    pub top_track_id: Option<String>,
    pub top_title: Option<String>,
    pub top_artist: Option<String>,
    pub top_thumbnail: Option<String>,
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct RecentPlay {
    pub track_id: String,
    pub title: String,
    pub artist: String,
    pub thumbnail: Option<String>,
    pub played_at: String,
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct LibraryTotals {
    pub tracks: u64,
    pub playlists: u64,
    pub albums: u64,
    pub artists: u64,
    pub liked: u64,
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct ListeningStats {
    pub total_plays: u64,
    pub unique_tracks: u64,
    pub listened_ms: i64,
    pub first_played_at: Option<String>,
    pub last_played_at: Option<String>,
    pub library: LibraryTotals,
    pub top_tracks: Vec<TrackPlayStat>,
    pub top_artists: Vec<ArtistPlayStat>,
    pub daily: Vec<DailyPlayStat>,
    pub hourly: Vec<u64>,
    pub weekday: Vec<u64>,
    pub recent: Vec<RecentPlay>,
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct DayEvent {
    pub track_id: String,
    pub title: String,
    pub artist: String,
    pub played_at: String,
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct DayDetail {
    pub date: String,
    pub plays: u64,
    pub listened_ms: i64,
    pub tracks: Vec<TrackPlayStat>,
    pub events: Vec<DayEvent>,
}

#[derive(Debug, Clone, Default, serde::Serialize, serde::Deserialize)]
pub struct PlaylistEdit {
    pub name: Option<String>,
    pub description: Option<String>,
    pub thumbnail: Option<String>,
    pub archived: bool,
    pub deleted: bool,
}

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
            CREATE TABLE IF NOT EXISTS playlist_edits (
                playlist_id TEXT PRIMARY KEY,
                name TEXT,
                description TEXT,
                thumbnail TEXT,
                archived INTEGER NOT NULL DEFAULT 0,
                deleted INTEGER NOT NULL DEFAULT 0,
                updated_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS stream_matches (
                source_id TEXT PRIMARY KEY,
                target_id TEXT NOT NULL,
                updated_at TEXT NOT NULL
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

    pub fn get_stream_match(&self, source_id: &str) -> rusqlite::Result<Option<String>> {
        let conn = self.conn.lock().unwrap();
        conn.query_row(
            "SELECT target_id FROM stream_matches WHERE source_id = ?1",
            params![source_id],
            |row| row.get(0),
        )
        .optional()
    }

    pub fn set_stream_match(&self, source_id: &str, target_id: &str) -> rusqlite::Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "INSERT INTO stream_matches (source_id, target_id, updated_at) VALUES (?1, ?2, ?3)
             ON CONFLICT(source_id) DO UPDATE SET target_id = excluded.target_id, updated_at = excluded.updated_at",
            params![source_id, target_id, crate::models::now().to_rfc3339()],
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

    pub fn get_playlist_edit(&self, id: &str) -> rusqlite::Result<Option<PlaylistEdit>> {
        let conn = self.conn.lock().unwrap();
        conn.query_row(
            "SELECT name, description, thumbnail, archived, deleted FROM playlist_edits WHERE playlist_id = ?1",
            params![id],
            |row| {
                Ok(PlaylistEdit {
                    name: row.get(0)?,
                    description: row.get(1)?,
                    thumbnail: row.get(2)?,
                    archived: row.get::<_, i64>(3)? != 0,
                    deleted: row.get::<_, i64>(4)? != 0,
                })
            },
        )
        .optional()
    }

    pub fn upsert_playlist_edit(&self, id: &str, edit: &PlaylistEdit) -> rusqlite::Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "INSERT INTO playlist_edits (playlist_id, name, description, thumbnail, archived, deleted, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, datetime('now'))
             ON CONFLICT(playlist_id) DO UPDATE SET
                name = excluded.name,
                description = excluded.description,
                thumbnail = excluded.thumbnail,
                archived = excluded.archived,
                deleted = excluded.deleted,
                updated_at = excluded.updated_at",
            params![
                id,
                edit.name,
                edit.description,
                edit.thumbnail,
                if edit.archived { 1 } else { 0 },
                if edit.deleted { 1 } else { 0 },
            ],
        )?;
        Ok(())
    }

    pub fn apply_playlist_edit(&self, playlist: &mut Playlist) -> rusqlite::Result<()> {
        if let Some(edit) = self.get_playlist_edit(&playlist.id)? {
            if let Some(name) = edit.name {
                if !name.trim().is_empty() {
                    playlist.name = name;
                }
            }
            if let Some(description) = edit.description {
                playlist.description = if description.is_empty() { None } else { Some(description) };
            }
            if let Some(thumbnail) = edit.thumbnail {
                playlist.thumbnail = if thumbnail.is_empty() { None } else { Some(thumbnail) };
            }
        }
        Ok(())
    }

    pub fn is_playlist_deleted(&self, id: &str) -> bool {
        self.get_playlist_edit(id)
            .ok()
            .flatten()
            .map(|e| e.deleted)
            .unwrap_or(false)
    }

    pub fn delete_playlist_local(&self, id: &str) -> rusqlite::Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute("DELETE FROM playlist_tracks WHERE playlist_id = ?1", params![id])?;
        conn.execute("DELETE FROM playlists WHERE id = ?1", params![id])?;
        Ok(())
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

    pub fn remove_playlist_track(
        &self,
        playlist_id: &str,
        track_id: &str,
    ) -> rusqlite::Result<bool> {
        let conn = self.conn.lock().unwrap();
        let changed = conn.execute(
            "DELETE FROM playlist_tracks WHERE playlist_id = ?1 AND track_id = ?2",
            params![playlist_id, track_id],
        )?;
        Ok(changed > 0)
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


    pub fn listening_stats(&self) -> rusqlite::Result<ListeningStats> {
        let conn = self.conn.lock().unwrap();
        let total_plays: u64 = conn.query_row("SELECT COUNT(*) FROM play_history", [], |r| r.get(0))?;
        let unique_tracks: u64 = conn.query_row(
            "SELECT COUNT(DISTINCT track_id) FROM play_history",
            [],
            |r| r.get(0),
        )?;
        let listened_ms: i64 = conn.query_row(
            "SELECT COALESCE(SUM(COALESCE(t.duration_ms, 0)), 0)
             FROM play_history h LEFT JOIN tracks t ON t.id = h.track_id",
            [],
            |r| r.get(0),
        )?;
        let first_played_at: Option<String> = conn.query_row(
            "SELECT MIN(played_at) FROM play_history",
            [],
            |r| r.get(0),
        )?;
        let last_played_at: Option<String> = conn.query_row(
            "SELECT MAX(played_at) FROM play_history",
            [],
            |r| r.get(0),
        )?;

        let library = LibraryTotals {
            tracks: conn.query_row("SELECT COUNT(*) FROM tracks", [], |r| r.get(0))?,
            playlists: conn.query_row("SELECT COUNT(*) FROM playlists", [], |r| r.get(0))?,
            albums: conn.query_row("SELECT COUNT(*) FROM albums", [], |r| r.get(0))?,
            artists: conn.query_row("SELECT COUNT(*) FROM artists", [], |r| r.get(0))?,
            liked: conn.query_row("SELECT COUNT(*) FROM liked_tracks", [], |r| r.get(0))?,
        };

        let mut top_tracks = Vec::new();
        {
            let mut stmt = conn.prepare(
                "SELECT h.track_id,
                        MAX(COALESCE(t.title, 'Unknown')),
                        MAX(COALESCE(t.artist, 'Unknown')),
                        MAX(t.thumbnail),
                        COALESCE(MAX(t.duration_ms), 0),
                        COUNT(*) AS plays,
                        COALESCE(MAX(t.duration_ms), 0) * COUNT(*)
                 FROM play_history h
                 LEFT JOIN tracks t ON t.id = h.track_id
                 GROUP BY h.track_id
                 ORDER BY plays DESC, MAX(h.played_at) DESC
                 LIMIT 20",
            )?;
            let rows = stmt.query_map([], |r| {
                Ok(TrackPlayStat {
                    id: r.get(0)?,
                    title: r.get(1)?,
                    artist: r.get(2)?,
                    thumbnail: r.get(3)?,
                    duration_ms: r.get(4)?,
                    plays: r.get(5)?,
                    listened_ms: r.get(6)?,
                })
            })?;
            for row in rows {
                top_tracks.push(row?);
            }
        }

        let mut top_artists = Vec::new();
        {
            let mut stmt = conn.prepare(
                "SELECT MAX(COALESCE(t.artist, 'Unknown')) AS artist,
                        COUNT(*) AS plays,
                        COALESCE(SUM(COALESCE(t.duration_ms, 0)), 0) AS listened
                 FROM play_history h
                 LEFT JOIN tracks t ON t.id = h.track_id
                 GROUP BY COALESCE(t.artist, 'Unknown')
                 ORDER BY plays DESC
                 LIMIT 15",
            )?;
            let base_artists = stmt
                .query_map([], |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, u64>(1)?,
                        r.get::<_, i64>(2)?,
                    ))
                })?
                .collect::<rusqlite::Result<Vec<_>>>()?;
            drop(stmt);

            let mut thumb_stmt = conn.prepare(
                "SELECT COALESCE(
                            (SELECT thumbnail FROM artists
                             WHERE name = ?1 COLLATE NOCASE
                               AND thumbnail IS NOT NULL AND thumbnail != ''
                             LIMIT 1),
                            (SELECT thumbnail FROM tracks
                             WHERE artist = ?1 COLLATE NOCASE
                               AND thumbnail IS NOT NULL AND thumbnail != ''
                             LIMIT 1)
                        )",
            )?;
            for (name, plays, listened_ms) in base_artists {
                let thumbnail: Option<String> = thumb_stmt
                    .query_row(params![&name], |r| r.get(0))
                    .optional()?
                    .flatten();
                top_artists.push(ArtistPlayStat {
                    name,
                    plays,
                    listened_ms,
                    thumbnail,
                });
            }
        }

        let mut top_by_day: std::collections::HashMap<String, TrackPlayStat> =
            std::collections::HashMap::new();
        {
            let mut stmt = conn.prepare(
                "SELECT substr(h.played_at, 1, 10) AS day,
                        h.track_id,
                        MAX(COALESCE(t.title, 'Unknown')),
                        MAX(COALESCE(t.artist, 'Unknown')),
                        MAX(t.thumbnail),
                        COALESCE(MAX(t.duration_ms), 0),
                        COUNT(*) AS plays
                 FROM play_history h
                 LEFT JOIN tracks t ON t.id = h.track_id
                 GROUP BY day, h.track_id
                 ORDER BY day DESC, plays DESC, MAX(h.id) DESC",
            )?;
            let rows = stmt.query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    TrackPlayStat {
                        id: r.get(1)?,
                        title: r.get(2)?,
                        artist: r.get(3)?,
                        thumbnail: r.get(4)?,
                        duration_ms: r.get(5)?,
                        plays: r.get(6)?,
                        listened_ms: 0,
                    },
                ))
            })?;
            for row in rows {
                let (day, stat) = row?;
                top_by_day.entry(day).or_insert(stat);
            }
        }

        let mut daily = Vec::new();
        {
            let mut stmt = conn.prepare(
                "SELECT substr(h.played_at, 1, 10) AS day,
                        COUNT(*) AS plays,
                        COALESCE(SUM(COALESCE(t.duration_ms, 0)), 0) AS listened
                 FROM play_history h
                 LEFT JOIN tracks t ON t.id = h.track_id
                 GROUP BY day
                 ORDER BY day DESC
                 LIMIT 400",
            )?;
            let rows = stmt.query_map([], |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, u64>(1)?, r.get::<_, i64>(2)?))
            })?;
            for row in rows {
                let (date, plays, listened_ms) = row?;
                let top = top_by_day.get(&date);
                daily.push(DailyPlayStat {
                    date,
                    plays,
                    listened_ms,
                    top_track_id: top.map(|t| t.id.clone()),
                    top_title: top.map(|t| t.title.clone()),
                    top_artist: top.map(|t| t.artist.clone()),
                    top_thumbnail: top.and_then(|t| t.thumbnail.clone()),
                });
            }
            daily.reverse();
        }

        let mut hourly = vec![0u64; 24];
        {
            let mut stmt = conn.prepare(
                "SELECT CAST(substr(played_at, 12, 2) AS INTEGER) AS hr, COUNT(*)
                 FROM play_history
                 WHERE length(played_at) >= 13
                 GROUP BY hr",
            )?;
            let rows = stmt.query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, u64>(1)?)))?;
            for row in rows {
                let (hr, count) = row?;
                if (0..24).contains(&hr) {
                    hourly[hr as usize] = count;
                }
            }
        }

        let mut weekday = vec![0u64; 7];
        for day in &daily {
            if let Ok(date) = chrono::NaiveDate::parse_from_str(&day.date, "%Y-%m-%d") {
                use chrono::Datelike;
                let idx = date.weekday().num_days_from_monday() as usize;
                weekday[idx] += day.plays;
            }
        }

        let mut recent = Vec::new();
        {
            let mut stmt = conn.prepare(
                "SELECT h.track_id,
                        COALESCE(t.title, 'Unknown'),
                        COALESCE(t.artist, 'Unknown'),
                        t.thumbnail,
                        h.played_at
                 FROM play_history h
                 LEFT JOIN tracks t ON t.id = h.track_id
                 ORDER BY h.id DESC
                 LIMIT 40",
            )?;
            let rows = stmt.query_map([], |r| {
                Ok(RecentPlay {
                    track_id: r.get(0)?,
                    title: r.get(1)?,
                    artist: r.get(2)?,
                    thumbnail: r.get(3)?,
                    played_at: r.get(4)?,
                })
            })?;
            for row in rows {
                recent.push(row?);
            }
        }

        Ok(ListeningStats {
            total_plays,
            unique_tracks,
            listened_ms,
            first_played_at,
            last_played_at,
            library,
            top_tracks,
            top_artists,
            daily,
            hourly,
            weekday,
            recent,
        })
    }

    pub fn day_detail(&self, date: &str) -> rusqlite::Result<DayDetail> {
        let conn = self.conn.lock().unwrap();
        let plays: u64 = conn.query_row(
            "SELECT COUNT(*) FROM play_history WHERE substr(played_at, 1, 10) = ?1",
            params![date],
            |r| r.get(0),
        )?;
        let listened_ms: i64 = conn.query_row(
            "SELECT COALESCE(SUM(COALESCE(t.duration_ms, 0)), 0)
             FROM play_history h LEFT JOIN tracks t ON t.id = h.track_id
             WHERE substr(h.played_at, 1, 10) = ?1",
            params![date],
            |r| r.get(0),
        )?;
        let mut tracks = Vec::new();
        {
            let mut stmt = conn.prepare(
                "SELECT h.track_id,
                        MAX(COALESCE(t.title, 'Unknown')),
                        MAX(COALESCE(t.artist, 'Unknown')),
                        MAX(t.thumbnail),
                        COALESCE(MAX(t.duration_ms), 0),
                        COUNT(*) AS plays,
                        COALESCE(MAX(t.duration_ms), 0) * COUNT(*)
                 FROM play_history h
                 LEFT JOIN tracks t ON t.id = h.track_id
                 WHERE substr(h.played_at, 1, 10) = ?1
                 GROUP BY h.track_id
                 ORDER BY plays DESC, MAX(h.id) DESC",
            )?;
            let rows = stmt.query_map(params![date], |r| {
                Ok(TrackPlayStat {
                    id: r.get(0)?,
                    title: r.get(1)?,
                    artist: r.get(2)?,
                    thumbnail: r.get(3)?,
                    duration_ms: r.get(4)?,
                    plays: r.get(5)?,
                    listened_ms: r.get(6)?,
                })
            })?;
            for row in rows {
                tracks.push(row?);
            }
        }
        let mut events = Vec::new();
        {
            let mut stmt = conn.prepare(
                "SELECT h.track_id,
                        COALESCE(t.title, 'Unknown'),
                        COALESCE(t.artist, 'Unknown'),
                        h.played_at
                 FROM play_history h
                 LEFT JOIN tracks t ON t.id = h.track_id
                 WHERE substr(h.played_at, 1, 10) = ?1
                 ORDER BY h.id DESC
                 LIMIT 300",
            )?;
            let rows = stmt.query_map(params![date], |r| {
                Ok(DayEvent {
                    track_id: r.get(0)?,
                    title: r.get(1)?,
                    artist: r.get(2)?,
                    played_at: r.get(3)?,
                })
            })?;
            for row in rows {
                events.push(row?);
            }
        }
        Ok(DayDetail {
            date: date.to_string(),
            plays,
            listened_ms,
            tracks,
            events,
        })
    }

    pub fn playlist_track_count(&self, playlist_id: &str) -> rusqlite::Result<u32> {
        let conn = self.conn.lock().unwrap();
        conn.query_row(
            "SELECT COUNT(*) FROM playlist_tracks WHERE playlist_id = ?1",
            params![playlist_id],
            |r| r.get(0),
        )
    }

    pub fn get_playlist_tracks_range(
        &self,
        playlist_id: &str,
        offset: u32,
        limit: u32,
    ) -> rusqlite::Result<Vec<Track>> {
        let conn = self.conn.lock().unwrap();
        let mut stmt = conn.prepare(
            "SELECT t.id, t.title, t.artist, t.album, t.duration_ms, t.thumbnail, t.color, t.source, t.stream_url
             FROM playlist_tracks pt
             JOIN tracks t ON t.id = pt.track_id
             WHERE pt.playlist_id = ?1
             ORDER BY pt.position ASC
             LIMIT ?2 OFFSET ?3",
        )?;
        let rows = stmt.query_map(params![playlist_id, limit, offset], Self::row_to_track)?;
        rows.collect()
    }

    pub fn append_playlist_tracks(
        &self,
        playlist_id: &str,
        tracks: &[Track],
    ) -> rusqlite::Result<u32> {
        let mut conn = self.conn.lock().unwrap();
        let existing: Vec<String> = {
            let mut stmt = conn.prepare(
                "SELECT track_id FROM playlist_tracks WHERE playlist_id = ?1",
            )?;
            let rows = stmt.query_map(params![playlist_id], |r| r.get(0))?;
            rows.collect::<rusqlite::Result<Vec<String>>>()?
        };
        let mut known: std::collections::HashSet<String> = existing.into_iter().collect();
        let mut next_pos: u32 = conn.query_row(
            "SELECT COALESCE(MAX(position) + 1, 0) FROM playlist_tracks WHERE playlist_id = ?1",
            params![playlist_id],
            |r| r.get(0),
        )?;
        let tx = conn.transaction()?;
        let mut added = 0u32;
        for track in tracks {
            if track.duration_ms > 0 {
                tx.execute(
                    "UPDATE tracks SET duration_ms = ?1 WHERE id = ?2 AND (duration_ms IS NULL OR duration_ms = 0)",
                    params![track.duration_ms, track.id],
                )?;
            }
            if !known.insert(track.id.clone()) {
                continue;
            }
            tx.execute(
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
                    source_str(&track.source),
                    track.stream_url,
                    crate::models::now().to_rfc3339(),
                ],
            )?;
            tx.execute(
                "INSERT OR REPLACE INTO playlist_tracks (playlist_id, track_id, position) VALUES (?1, ?2, ?3)",
                params![playlist_id, track.id, next_pos],
            )?;
            next_pos += 1;
            added += 1;
        }
        tx.commit()?;
        Ok(added)
    }

    pub fn playlist_zero_duration_count(&self, playlist_id: &str) -> rusqlite::Result<u32> {
        let conn = self.conn.lock().unwrap();
        conn.query_row(
            "SELECT COUNT(*) FROM playlist_tracks pt JOIN tracks t ON t.id = pt.track_id WHERE pt.playlist_id = ?1 AND (t.duration_ms IS NULL OR t.duration_ms = 0)",
            params![playlist_id],
            |r| r.get(0),
        )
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
