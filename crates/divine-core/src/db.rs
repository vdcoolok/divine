//! SQLite database for library, playlists, and search.

use crate::models::{Playlist, Track, TrackSource};
use rusqlite::{params, Connection, OptionalExtension};
use std::collections::{HashMap, HashSet};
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

fn upsert_track_row(conn: &Connection, track: &Track, added_at: &str) -> rusqlite::Result<()> {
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
            added_at,
        ],
    )?;
    conn.execute("DELETE FROM track_search WHERE track_id = ?1", params![track.id])?;
    conn.execute(
        "INSERT INTO track_search (track_id, title, artist, album) VALUES (?1, ?2, ?3, ?4)",
        params![track.id, track.title, track.artist, track.album],
    )?;
    Ok(())
}

fn fold_char(ch: char) -> Option<&'static str> {
    Some(match ch {
        'À' | 'Á' | 'Â' | 'Ã' | 'Ä' | 'Å' | 'à' | 'á' | 'â' | 'ã' | 'ä' | 'å' | 'Ā' | 'ā' | 'Ă' | 'ă' | 'Ą' | 'ą' => "a",
        'Æ' | 'æ' => "ae",
        'Ç' | 'ç' | 'Ć' | 'ć' | 'Ĉ' | 'ĉ' | 'Ċ' | 'ċ' | 'Č' | 'č' => "c",
        'Ð' | 'ð' | 'Ď' | 'ď' | 'Đ' | 'đ' => "d",
        'È' | 'É' | 'Ê' | 'Ë' | 'è' | 'é' | 'ê' | 'ë' | 'Ē' | 'ē' | 'Ĕ' | 'ĕ' | 'Ė' | 'ė' | 'Ę' | 'ę' | 'Ě' | 'ě' => "e",
        'Ĝ' | 'ĝ' | 'Ğ' | 'ğ' | 'Ġ' | 'ġ' | 'Ģ' | 'ģ' => "g",
        'Ĥ' | 'ĥ' | 'Ħ' | 'ħ' => "h",
        'Ì' | 'Í' | 'Î' | 'Ï' | 'ì' | 'í' | 'î' | 'ï' | 'Ĩ' | 'ĩ' | 'Ī' | 'ī' | 'Ĭ' | 'ĭ' | 'Į' | 'į' | 'İ' | 'ı' => "i",
        'Ĵ' | 'ĵ' => "j",
        'Ķ' | 'ķ' => "k",
        'Ĺ' | 'ĺ' | 'Ļ' | 'ļ' | 'Ľ' | 'ľ' | 'Ł' | 'ł' => "l",
        'Ñ' | 'ñ' | 'Ń' | 'ń' | 'Ņ' | 'ņ' | 'Ň' | 'ň' => "n",
        'Ò' | 'Ó' | 'Ô' | 'Õ' | 'Ö' | 'Ø' | 'ò' | 'ó' | 'ô' | 'õ' | 'ö' | 'ø' | 'Ō' | 'ō' | 'Ŏ' | 'ŏ' | 'Ő' | 'ő' => "o",
        'Œ' | 'œ' => "oe",
        'Ŕ' | 'ŕ' | 'Ŗ' | 'ŗ' | 'Ř' | 'ř' => "r",
        'Ś' | 'ś' | 'Ŝ' | 'ŝ' | 'Ş' | 'ş' | 'Š' | 'š' => "s",
        'ß' => "ss",
        'Ţ' | 'ţ' | 'Ť' | 'ť' | 'Ŧ' | 'ŧ' => "t",
        'Ù' | 'Ú' | 'Û' | 'Ü' | 'ù' | 'ú' | 'û' | 'ü' | 'Ũ' | 'ũ' | 'Ū' | 'ū' | 'Ŭ' | 'ŭ' | 'Ů' | 'ů' | 'Ű' | 'ű' | 'Ų' | 'ų' => "u",
        'Ŵ' | 'ŵ' => "w",
        'Ý' | 'ý' | 'ÿ' | 'Ÿ' | 'Ŷ' | 'ŷ' => "y",
        'Ź' | 'ź' | 'Ż' | 'ż' | 'Ž' | 'ž' => "z",
        'Þ' | 'þ' => "th",
        _ => return None,
    })
}

pub fn normalize_search(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut pending_space = false;
    for ch in input.chars() {
        let mapped: String = match fold_char(ch) {
            Some(value) => value.to_string(),
            None => ch.to_lowercase().collect(),
        };
        for c in mapped.chars() {
            if c == '\'' || c == '’' || c == '`' {
                continue;
            }
            if c.is_alphanumeric() {
                if pending_space && !out.is_empty() {
                    out.push(' ');
                }
                pending_space = false;
                out.push(c);
            } else {
                pending_space = true;
            }
        }
    }
    out
}

pub fn search_track_identity(track: &Track) -> String {
    let id = track.id.trim();
    if !id.is_empty() {
        id.to_string()
    } else {
        format!(
            "{}|{}|{}",
            normalize_search(&track.title),
            normalize_search(&track.artist),
            normalize_search(&track.album)
        )
    }
}

fn levenshtein(a: &str, b: &str) -> usize {
    let a: Vec<char> = a.chars().collect();
    let b: Vec<char> = b.chars().collect();
    if a.is_empty() {
        return b.len();
    }
    if b.is_empty() {
        return a.len();
    }
    let mut prev: Vec<usize> = (0..=b.len()).collect();
    let mut curr = vec![0usize; b.len() + 1];
    for (i, ca) in a.iter().enumerate() {
        curr[0] = i + 1;
        for (j, cb) in b.iter().enumerate() {
            let cost = if ca == cb { 0 } else { 1 };
            curr[j + 1] = (prev[j + 1] + 1).min(curr[j] + 1).min(prev[j] + cost);
        }
        std::mem::swap(&mut prev, &mut curr);
    }
    prev[b.len()]
}

fn trigram_similarity(a: &str, b: &str) -> f32 {
    let a_chars: Vec<char> = a.chars().collect();
    let b_chars: Vec<char> = b.chars().collect();
    if a_chars.len() < 3 || b_chars.len() < 3 {
        return 0.0;
    }
    let a_set: HashSet<(char, char, char)> = a_chars
        .windows(3)
        .map(|w| (w[0], w[1], w[2]))
        .collect();
    let b_set: HashSet<(char, char, char)> = b_chars
        .windows(3)
        .map(|w| (w[0], w[1], w[2]))
        .collect();
    let inter = a_set.intersection(&b_set).count();
    if inter == 0 {
        return 0.0;
    }
    let dice = (2 * inter) as f32 / (a_set.len() + b_set.len()) as f32;
    dice
}

fn token_match_quality(query_token: &str, field_tokens: &[&str]) -> Option<u8> {
    let mut best: Option<u8> = None;
    for field in field_tokens {
        if *field == query_token {
            return Some(2);
        }
        if field.starts_with(query_token) || query_token.starts_with(*field) {
            best = Some(best.unwrap_or(1).max(1));
        }
    }
    best
}

fn allowed_typo_distance(query_token: &str) -> usize {
    let len = query_token.chars().count();
    if len < 3 {
        0
    } else {
        (len / 3).clamp(1, 3)
    }
}

pub fn fuzzy_search_score(query: &str, title: &str, artist: &str, album: &str) -> i64 {
    let q = normalize_search(query);
    if q.is_empty() {
        return 0;
    }
    let t = normalize_search(title);
    let a = normalize_search(artist);
    let al = normalize_search(album);
    if t.is_empty() && a.is_empty() && al.is_empty() {
        return 0;
    }

    if !t.is_empty() && t == q {
        return 1000;
    }
    if !t.is_empty() && t.starts_with(&q) {
        return 920;
    }
    if !a.is_empty() && a == q {
        return 880;
    }
    if !a.is_empty() && a.starts_with(&q) {
        return 860;
    }

    let q_tokens: Vec<&str> = q.split(' ').filter(|t| !t.is_empty()).collect();
    let t_tokens: Vec<&str> = t.split(' ').filter(|t| !t.is_empty()).collect();
    let a_tokens: Vec<&str> = a.split(' ').filter(|t| !t.is_empty()).collect();
    let al_tokens: Vec<&str> = al.split(' ').filter(|t| !t.is_empty()).collect();
    let mut combined_tokens: Vec<&str> = Vec::with_capacity(t_tokens.len() + a_tokens.len());
    combined_tokens.extend(t_tokens.iter().copied());
    combined_tokens.extend(a_tokens.iter().copied());

    let mut exact_tokens = 0usize;
    let mut all_matched = !q_tokens.is_empty();
    for qt in &q_tokens {
        match token_match_quality(qt, &combined_tokens) {
            Some(2) => exact_tokens += 1,
            Some(_) => {}
            None => {
                all_matched = false;
                break;
            }
        }
    }
    if all_matched {
        let bonus = (exact_tokens as i64 * 10).min(40);
        return 760 + bonus;
    }

    let mut score = 0i64;

    if !t.is_empty() && t.contains(&q) {
        score = score.max(650);
    }
    if !a.is_empty() && a.contains(&q) {
        score = score.max(620);
    }
    if !combined_tokens.is_empty() && format!("{t} {a}").trim().contains(&q) {
        score = score.max(600);
    }
    if !al.is_empty() && al.contains(&q) {
        score = score.max(540);
    }

    let q_len = q.chars().count();
    let full_title_distance = levenshtein(&q, &t);
    let full_artist_distance = levenshtein(&q, &a);
    let full_allowed = if q_len < 4 { 0 } else { (q_len / 3).clamp(1, 3) };
    if full_allowed > 0 {
        let dist = full_title_distance.min(full_artist_distance);
        if dist <= full_allowed {
            score = score.max(520 - dist as i64 * 40);
        }
    }

    let mut fuzzy_total_dist = 0usize;
    let mut fuzzy_tokens_matched = !q_tokens.is_empty();
    for qt in &q_tokens {
        let allowed = allowed_typo_distance(qt);
        if allowed == 0 {
            fuzzy_tokens_matched = false;
            break;
        }
        let mut best_dist: Option<usize> = None;
        for ft in t_tokens.iter().chain(a_tokens.iter()).chain(al_tokens.iter()) {
            let dist = levenshtein(qt, ft);
            if dist <= allowed && best_dist.map_or(true, |best| dist < best) {
                best_dist = Some(dist);
            }
        }
        match best_dist {
            Some(dist) => fuzzy_total_dist += dist,
            None => {
                fuzzy_tokens_matched = false;
                break;
            }
        }
    }
    if fuzzy_tokens_matched {
        let base = 500 - fuzzy_total_dist as i64 * 35;
        score = score.max(base.max(300));
    }

    let mut best_trigram = trigram_similarity(&q, &t).max(trigram_similarity(&q, &a));
    for qt in &q_tokens {
        for ft in combined_tokens.iter().chain(al_tokens.iter()) {
            best_trigram = best_trigram.max(trigram_similarity(qt, ft));
        }
    }
    if q_len >= 3 && best_trigram >= 0.34 {
        let trigram_score = (280.0 + best_trigram * 190.0) as i64;
        score = score.max(trigram_score.min(440));
    }

    score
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
            PRAGMA synchronous = NORMAL;
            PRAGMA busy_timeout = 5000;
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
        // Older databases predate listened-time tracking. SQLite has no
        // ADD COLUMN IF NOT EXISTS, so apply each migration once and ignore the
        // duplicate-column error on later launches.
        let _ = conn.execute(
            "ALTER TABLE play_history ADD COLUMN listened_ms INTEGER NOT NULL DEFAULT 0",
            [],
        );
        let _ = conn.execute(
            "ALTER TABLE play_history ADD COLUMN completed INTEGER NOT NULL DEFAULT 0",
            [],
        );
        Ok(())
    }

    pub fn insert_track(&self, track: &Track) -> rusqlite::Result<()> {
        let conn = self.conn.lock().unwrap();
        upsert_track_row(&conn, track, &crate::models::now().to_rfc3339())
    }

    /// Insert or update many tracks in a single transaction. A sync pulls
    /// hundreds of tracks at once; committing each one separately forces an
    /// fsync per row and stalls startup behind the write queue.
    pub fn insert_tracks(&self, tracks: &[Track]) -> rusqlite::Result<()> {
        if tracks.is_empty() {
            return Ok(());
        }
        let mut conn = self.conn.lock().unwrap();
        let tx = conn.transaction()?;
        let added_at = crate::models::now().to_rfc3339();
        for track in tracks {
            upsert_track_row(&tx, track, &added_at)?;
        }
        tx.commit()
    }

    /// Replace a playlist's ordered tracks atomically.
    pub fn replace_playlist_tracks(
        &self,
        playlist_id: &str,
        tracks: &[Track],
    ) -> rusqlite::Result<()> {
        let mut conn = self.conn.lock().unwrap();
        let tx = conn.transaction()?;
        tx.execute(
            "DELETE FROM playlist_tracks WHERE playlist_id = ?1",
            params![playlist_id],
        )?;
        let added_at = crate::models::now().to_rfc3339();
        for (index, track) in tracks.iter().enumerate() {
            upsert_track_row(&tx, track, &added_at)?;
            tx.execute(
                "INSERT OR REPLACE INTO playlist_tracks (playlist_id, track_id, position) VALUES (?1, ?2, ?3)",
                params![playlist_id, track.id, index as u32],
            )?;
        }
        tx.commit()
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
            "youtube" => TrackSource::YouTube,
            "monochrome" => TrackSource::Monochrome,
            "apple_music" | "apple" | "applemusic" => TrackSource::AppleMusic,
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
        let mut candidates: Vec<Track> = Vec::new();
        let fts = Self::fts_query(trimmed);
        if !fts.is_empty() {
            if let Ok(mut stmt) = conn.prepare(
                "SELECT t.id, t.title, t.artist, t.album, t.duration_ms, t.thumbnail, t.color, t.source, t.stream_url
                 FROM track_search ts
                 JOIN tracks t ON t.id = ts.track_id
                 WHERE track_search MATCH ?1",
            ) {
                if let Ok(rows) = stmt.query_map(params![fts], Self::row_to_track) {
                    for track in rows.flatten() {
                        candidates.push(track);
                    }
                }
            }
        }
        let mut stmt = conn.prepare(
            "SELECT id, title, artist, album, duration_ms, thumbnail, color, source, stream_url
             FROM tracks",
        )?;
        let rows = stmt.query_map([], Self::row_to_track)?;
        for track in rows {
            candidates.push(track?);
        }

        let mut best: HashMap<String, (i64, Track)> = HashMap::new();
        for track in candidates {
            let score = fuzzy_search_score(trimmed, &track.title, &track.artist, &track.album);
            if score <= 0 {
                continue;
            }
            let key = search_track_identity(&track);
            match best.get(&key) {
                Some((existing_score, _)) if *existing_score >= score => {}
                _ => {
                    best.insert(key, (score, track));
                }
            }
        }
        let mut scored: Vec<(i64, Track)> = best.into_values().collect();
        scored.sort_by(|(sa, a), (sb, b)| {
            sb.cmp(sa)
                .then_with(|| a.title.to_lowercase().cmp(&b.title.to_lowercase()))
                .then_with(|| a.artist.to_lowercase().cmp(&b.artist.to_lowercase()))
                .then_with(|| a.id.cmp(&b.id))
        });
        Ok(scored
            .into_iter()
            .take(limit as usize)
            .map(|(_, track)| track)
            .collect())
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
                "youtube" => TrackSource::YouTube,
                "monochrome" => TrackSource::Monochrome,
                "apple_music" | "apple" | "applemusic" => TrackSource::AppleMusic,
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
                    "youtube" => TrackSource::YouTube,
                    "monochrome" => TrackSource::Monochrome,
                    "apple_music" | "apple" | "applemusic" => TrackSource::AppleMusic,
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

    pub fn clear_playlist_provider_tracks(&self, playlist_id: &str) -> rusqlite::Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "DELETE FROM playlist_tracks WHERE playlist_id = ?1 AND track_id NOT LIKE 'local:%'",
            params![playlist_id],
        )?;
        Ok(())
    }

    pub fn playlist_provider_track_count(&self, playlist_id: &str) -> rusqlite::Result<u32> {
        let conn = self.conn.lock().unwrap();
        conn.query_row(
            "SELECT COUNT(*) FROM playlist_tracks WHERE playlist_id = ?1 AND track_id NOT LIKE 'local:%'",
            params![playlist_id],
            |r| r.get(0),
        )
    }

    pub fn playlist_provider_zero_duration_count(&self, playlist_id: &str) -> rusqlite::Result<u32> {
        let conn = self.conn.lock().unwrap();
        conn.query_row(
            "SELECT COUNT(*) FROM playlist_tracks pt JOIN tracks t ON t.id = pt.track_id
             WHERE pt.playlist_id = ?1 AND pt.track_id NOT LIKE 'local:%'
               AND (t.duration_ms IS NULL OR t.duration_ms = 0)",
            params![playlist_id],
            |r| r.get(0),
        )
    }

    /// Keep provider tracks in fetch order ahead of any locally added tracks.
    pub fn sort_playlist_provider_before_local(&self, playlist_id: &str) -> rusqlite::Result<()> {
        let mut conn = self.conn.lock().unwrap();
        let rows: Vec<String> = {
            let mut stmt = conn.prepare(
                "SELECT track_id FROM playlist_tracks WHERE playlist_id = ?1 ORDER BY position ASC",
            )?;
            let mapped = stmt.query_map(params![playlist_id], |r| r.get(0))?;
            mapped.collect::<rusqlite::Result<Vec<String>>>()?
        };
        let (providers, locals): (Vec<String>, Vec<String>) = rows
            .into_iter()
            .partition(|track_id| !track_id.starts_with("local:"));
        let tx = conn.transaction()?;
        for (position, track_id) in providers.into_iter().chain(locals.into_iter()).enumerate() {
            tx.execute(
                "UPDATE playlist_tracks SET position = ?1 WHERE playlist_id = ?2 AND track_id = ?3",
                params![position as u32, playlist_id, track_id],
            )?;
        }
        tx.commit()?;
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
            "SELECT COALESCE(SUM(CASE WHEN COALESCE(h.listened_ms, 0) > 0 THEN h.listened_ms ELSE COALESCE(t.duration_ms, 0) END), 0)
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
                        MAX(COALESCE(NULLIF(trim(t.title), ''), 'Unknown')),
                        MAX(COALESCE(NULLIF(trim(t.artist), ''), 'Unknown')),
                        MAX(t.thumbnail),
                        COALESCE(MAX(t.duration_ms), 0),
                        COUNT(*) AS plays,
                        COALESCE(SUM(CASE WHEN COALESCE(h.listened_ms, 0) > 0 THEN h.listened_ms ELSE COALESCE(t.duration_ms, 0) END), 0)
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
                "SELECT MAX(COALESCE(NULLIF(trim(t.artist), ''), 'Unknown')) AS artist,
                        COUNT(*) AS plays,
                        COALESCE(SUM(CASE WHEN COALESCE(h.listened_ms, 0) > 0 THEN h.listened_ms ELSE COALESCE(t.duration_ms, 0) END), 0) AS listened
                 FROM play_history h
                 LEFT JOIN tracks t ON t.id = h.track_id
                 GROUP BY COALESCE(NULLIF(trim(t.artist), ''), 'Unknown')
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
                        MAX(COALESCE(NULLIF(trim(t.title), ''), 'Unknown')),
                        MAX(COALESCE(NULLIF(trim(t.artist), ''), 'Unknown')),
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
                        COALESCE(SUM(CASE WHEN COALESCE(h.listened_ms, 0) > 0 THEN h.listened_ms ELSE COALESCE(t.duration_ms, 0) END), 0) AS listened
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
                        COALESCE(NULLIF(trim(t.title), ''), 'Unknown'),
                        COALESCE(NULLIF(trim(t.artist), ''), 'Unknown'),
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
            "SELECT COALESCE(SUM(CASE WHEN COALESCE(h.listened_ms, 0) > 0 THEN h.listened_ms ELSE COALESCE(t.duration_ms, 0) END), 0)
             FROM play_history h LEFT JOIN tracks t ON t.id = h.track_id
             WHERE substr(h.played_at, 1, 10) = ?1",
            params![date],
            |r| r.get(0),
        )?;
        let mut tracks = Vec::new();
        {
            let mut stmt = conn.prepare(
                "SELECT h.track_id,
                        MAX(COALESCE(NULLIF(trim(t.title), ''), 'Unknown')),
                        MAX(COALESCE(NULLIF(trim(t.artist), ''), 'Unknown')),
                        MAX(t.thumbnail),
                        COALESCE(MAX(t.duration_ms), 0),
                        COUNT(*) AS plays,
                        COALESCE(SUM(CASE WHEN COALESCE(h.listened_ms, 0) > 0 THEN h.listened_ms ELSE COALESCE(t.duration_ms, 0) END), 0)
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
                        COALESCE(NULLIF(trim(t.title), ''), 'Unknown'),
                        COALESCE(NULLIF(trim(t.artist), ''), 'Unknown'),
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
    ) -> rusqlite::Result<Vec<String>> {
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
        let mut added = Vec::new();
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
            added.push(track.id.clone());
        }
        tx.commit()?;
        Ok(added)
    }

    pub fn set_playlist_track_order(
        &self,
        playlist_id: &str,
        ordered_ids: &[String],
    ) -> rusqlite::Result<()> {
        let mut conn = self.conn.lock().unwrap();
        let tx = conn.transaction()?;
        for (position, track_id) in ordered_ids.iter().enumerate() {
            tx.execute(
                "UPDATE playlist_tracks SET position = ?1 WHERE playlist_id = ?2 AND track_id = ?3",
                params![position as u32, playlist_id, track_id],
            )?;
        }
        tx.commit()?;
        Ok(())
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

    /// Record a listen once it has crossed the threshold. Returns the play row
    /// id so later progress updates can extend its listened duration.
    pub fn record_listen(
        &self,
        track_id: &str,
        listened_ms: i64,
        completed: bool,
    ) -> rusqlite::Result<i64> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "INSERT INTO play_history (track_id, played_at, listened_ms, completed)
             VALUES (?1, ?2, ?3, ?4)",
            params![
                track_id,
                crate::models::now().to_rfc3339(),
                listened_ms.max(0),
                if completed { 1 } else { 0 }
            ],
        )?;
        Ok(conn.last_insert_rowid())
    }

    pub fn update_listen(
        &self,
        play_id: i64,
        listened_ms: i64,
        completed: bool,
    ) -> rusqlite::Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "UPDATE play_history
             SET listened_ms = MAX(listened_ms, ?2),
                 completed = MAX(completed, ?3)
             WHERE id = ?1",
            params![play_id, listened_ms.max(0), if completed { 1 } else { 0 }],
        )?;
        Ok(())
    }

    /// Replace the set of liked songs belonging to one provider while preserving
    /// likes from local files and other providers.
    pub fn replace_likes_with_prefix(
        &self,
        prefix: &str,
        ids: &[String],
    ) -> rusqlite::Result<()> {
        let mut conn = self.conn.lock().unwrap();
        let tx = conn.transaction()?;
        tx.execute(
            "DELETE FROM liked_tracks WHERE substr(track_id, 1, length(?1)) = ?1",
            params![prefix],
        )?;
        let now = crate::models::now().to_rfc3339();
        for id in ids {
            let trimmed = id.trim();
            if trimmed.is_empty() {
                continue;
            }
            tx.execute(
                "INSERT OR REPLACE INTO liked_tracks (track_id, liked_at) VALUES (?1, ?2)",
                params![trimmed, now],
            )?;
        }
        tx.commit()
    }

    pub fn missing_history_track_ids(&self) -> rusqlite::Result<Vec<(String, u64)>> {
        let conn = self.conn.lock().unwrap();
        let mut stmt = conn.prepare(
            "SELECT h.track_id, COUNT(*) AS plays
             FROM play_history h
             LEFT JOIN tracks t ON t.id = h.track_id
             WHERE t.id IS NULL
             GROUP BY h.track_id
             ORDER BY plays DESC",
        )?;
        let rows = stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?;
        rows.collect()
    }

    pub fn tracks_needing_metadata(&self, limit: u32) -> rusqlite::Result<Vec<Track>> {
        let conn = self.conn.lock().unwrap();
        let mut stmt = conn.prepare(
            "SELECT id, title, artist, album, duration_ms, thumbnail, color, source, stream_url
             FROM tracks
             WHERE source != 'local'
               AND (duration_ms IS NULL OR duration_ms = 0
                    OR trim(coalesce(title, '')) = '' OR lower(trim(title)) = 'unknown'
                    OR trim(coalesce(artist, '')) = '' OR lower(trim(artist)) = 'unknown')
             ORDER BY added_at DESC
             LIMIT ?1",
        )?;
        let rows = stmt.query_map(params![limit], Self::row_to_track)?;
        rows.collect()
    }

    /// Wipe every table so the next launch behaves like a fresh install.
    pub fn reset_all(&self) -> rusqlite::Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute_batch(
            "DELETE FROM playlist_tracks;
             DELETE FROM playlists;
             DELETE FROM tracks;
             DELETE FROM artists;
             DELETE FROM albums;
             DELETE FROM play_history;
             DELETE FROM sync_state;
             DELETE FROM liked_tracks;
             DELETE FROM playlist_edits;
             DELETE FROM stream_matches;
             DELETE FROM track_search;
             DELETE FROM sqlite_sequence WHERE name = 'play_history';",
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

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn track(id: &str, title: &str, artist: &str, album: &str) -> Track {
        Track {
            id: id.to_string(),
            title: title.to_string(),
            artist: artist.to_string(),
            album: album.to_string(),
            duration_ms: 180_000,
            thumbnail: None,
            color: None,
            source: TrackSource::Local,
            stream_url: None,
        }
    }

    fn temp_db(name: &str) -> (Database, PathBuf) {
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let path = std::env::temp_dir().join(format!(
            "divine-db-{name}-{}-{stamp}.sqlite",
            std::process::id()
        ));
        (Database::open_at(path.clone()).expect("open db"), path)
    }

    #[test]
    fn normalize_strips_case_diacritics_and_punctuation() {
        assert_eq!(normalize_search("  Beyoncé — Déjà Vu!  "), "beyonce deja vu");
        assert_eq!(normalize_search("Don't Stop"), "dont stop");
        assert_eq!(normalize_search("AC/DC"), "ac dc");
    }

    #[test]
    fn score_orders_exact_prefix_token_substring_typo() {
        let query = "bohemian";
        let exact = fuzzy_search_score(query, "Bohemian", "Queen", "Opera");
        let prefix = fuzzy_search_score(query, "Bohemian Rhapsody", "Queen", "Opera");
        let token = fuzzy_search_score(query, "The Bohemian Song", "Other", "Album");
        let substring = fuzzy_search_score(query, "MyBohemianDream", "Other", "Album");
        let typo = fuzzy_search_score("bohemain", "Bohemian Rhapsody", "Queen", "Opera");
        assert!(exact > prefix, "{exact} vs {prefix}");
        assert!(prefix > token, "{prefix} vs {token}");
        assert!(token > substring, "{token} vs {substring}");
        assert!(substring > 0);
        assert!(typo > 0, "typo should match, got {typo}");
        assert!(substring > typo, "{substring} vs {typo}");
    }

    #[test]
    fn database_search_ranks_and_handles_typos() {
        let (db, path) = temp_db("search");
        for item in [
            track("t1", "Bohemian Rhapsody", "Queen", "A Night at the Opera"),
            track("t2", "Bohemian", "Queen", "Single"),
            track("t3", "The Bohemian Song", "Other", "Album"),
            track("t4", "MyBohemianDream", "Other", "Album"),
            track("t5", "Unrelated", "Nobody", "Nothing"),
        ] {
            db.insert_track(&item).expect("insert");
        }
        let results = db.search_tracks("bohemian", 10).expect("search");
        let ids: Vec<&str> = results.iter().map(|t| t.id.as_str()).collect();
        assert_eq!(ids, vec!["t2", "t1", "t3", "t4"], "{ids:?}");

        let typo = db.search_tracks("bohemain rhapsody", 10).expect("typo search");
        assert_eq!(typo.first().map(|t| t.id.as_str()), Some("t1"));

        let limited = db.search_tracks("bohemian", 2).expect("limited");
        assert_eq!(limited.len(), 2);
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn listen_rows_accumulate_and_stats_use_listened_duration() {
        let (db, path) = temp_db("listens");
        db.insert_track(&track("long", "Long Song", "Artist A", "Album")).expect("insert");
        let mut short = track("short", "Short Song", "Artist B", "Album");
        short.duration_ms = 12_000;
        db.insert_track(&short).expect("insert short");

        let id = db.record_listen("long", 20_500, false).expect("record");
        db.update_listen(id, 65_000, true).expect("update");
        // Older short track counts on completion with its real listened time.
        db.record_listen("short", 7_400, true).expect("record short");
        // Legacy history row without listened_ms falls back to track duration.
        db.record_play("long").expect("legacy play");

        let stats = db.listening_stats().expect("stats");
        assert_eq!(stats.total_plays, 3);
        assert_eq!(stats.unique_tracks, 2);
        // 65s + 7.4s + legacy 180s
        assert_eq!(stats.listened_ms, 65_000 + 7_400 + 180_000);
        let top = stats.top_tracks.iter().find(|t| t.id == "long").expect("top track");
        assert_eq!(top.plays, 2);
        assert_eq!(top.listened_ms, 65_000 + 180_000);
        let short_stat = stats.top_tracks.iter().find(|t| t.id == "short").expect("short track");
        assert_eq!(short_stat.listened_ms, 7_400);
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn replace_likes_with_prefix_replaces_only_that_provider() {
        let (db, path) = temp_db("likes");
        for id in ["local:1", "spotify:old", "spotify:keep", "youtube_music:1", "apple:old"] {
            db.set_liked(id, true).expect("like");
        }
        db.replace_likes_with_prefix(
            "spotify:",
            &["spotify:keep".to_string(), "spotify:new".to_string()],
        )
        .expect("replace");
        let likes: std::collections::HashSet<String> =
            db.get_liked_tracks().expect("likes").into_iter().collect();
        assert!(likes.contains("local:1"));
        assert!(likes.contains("youtube_music:1"));
        assert!(likes.contains("apple:old"));
        assert!(likes.contains("spotify:keep"));
        assert!(likes.contains("spotify:new"));
        assert!(!likes.contains("spotify:old"));

        db.replace_likes_with_prefix("apple:", &[]).expect("clear apple");
        let likes: std::collections::HashSet<String> =
            db.get_liked_tracks().expect("likes").into_iter().collect();
        assert!(!likes.contains("apple:old"));
        assert!(likes.contains("local:1"));
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn reset_all_wipes_library_history_likes_and_playlists() {
        let (db, path) = temp_db("reset");
        db.insert_track(&track("one", "One", "Artist", "Album")).expect("insert");
        db.set_liked("local:one", true).expect("like");
        db.insert_playlist(&Playlist {
            id: "pl".to_string(),
            name: "Playlist".to_string(),
            description: None,
            thumbnail: None,
            track_count: 0,
            source: TrackSource::Local,
            owner: "local".to_string(),
        })
        .expect("playlist");
        db.record_listen("one", 21_000, false).expect("listen");

        db.reset_all().expect("reset");
        let stats = db.listening_stats().expect("stats");
        assert_eq!(stats.total_plays, 0);
        assert_eq!(stats.listened_ms, 0);
        assert_eq!(stats.library.tracks, 0);
        assert_eq!(stats.library.playlists, 0);
        assert_eq!(stats.library.liked, 0);
        assert!(db.get_all_tracks().expect("tracks").is_empty());
        assert!(db.get_liked_tracks().expect("likes").is_empty());
        assert!(db.get_all_playlists().expect("playlists").is_empty());
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn youtube_source_round_trips_through_db() {
        let (db, path) = temp_db("youtube-source");
        let mut item = track("youtube:video:abc", "Video", "Channel", "YouTube");
        item.source = TrackSource::YouTube;
        db.insert_track(&item).expect("insert track");
        let stored = db
            .get_track("youtube:video:abc")
            .expect("get track")
            .expect("track exists");
        assert_eq!(stored.source, TrackSource::YouTube);
        let source_raw: String = db
            .conn()
            .query_row(
                "SELECT source FROM tracks WHERE id = ?1",
                params!["youtube:video:abc"],
                |row| row.get(0),
            )
            .expect("stored track source");
        assert_eq!(source_raw, "youtube");

        let playlist = Playlist {
            id: "youtube:list:pl1".to_string(),
            name: "YouTube Playlist".to_string(),
            description: None,
            thumbnail: None,
            track_count: 1,
            source: TrackSource::YouTube,
            owner: "YouTube".to_string(),
        };
        db.insert_playlist(&playlist).expect("insert playlist");
        let playlist_raw: String = db
            .conn()
            .query_row(
                "SELECT source FROM playlists WHERE id = ?1",
                params!["youtube:list:pl1"],
                |row| row.get(0),
            )
            .expect("stored playlist source");
        assert_eq!(playlist_raw, "youtube");
        let by_id = db
            .get_playlist("youtube:list:pl1")
            .expect("get playlist")
            .expect("playlist exists");
        assert_eq!(by_id.source, TrackSource::YouTube);
        let all = db.get_all_playlists().expect("all playlists");
        assert_eq!(all.len(), 1);
        assert_eq!(all[0].source, TrackSource::YouTube);
        let _ = std::fs::remove_file(&path);
    }
}
