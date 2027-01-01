use std::collections::{BTreeMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde_json::Value;

use crate::provider_login::{
    apple_music_payload_from_cookies, google_payload_from_cookies_with_auth_user,
    spotify_payload_from_cookies,
};

static COOKIE_COPY: AtomicU64 = AtomicU64::new(0);

struct Profile {
    path: PathBuf,
    history: PathBuf,
    modified: SystemTime,
    kind: StoreKind,
}

enum StoreKind {
    Firefox,
    Chromium {
        root: PathBuf,
        keyring: Vec<&'static str>,
    },
}

struct CookieRecord {
    host: String,
    name: String,
    value: String,
    path: String,
    expires: i64,
    last_access: i64,
    last_update: i64,
    creation: i64,
    cross_site: bool,
}

struct RawCookie {
    host: String,
    name: String,
    value: String,
    encrypted: Vec<u8>,
    path: String,
    expires: i64,
    last_access: i64,
    last_update: i64,
    creation: i64,
    top_frame: String,
    cross_site: bool,
}

#[derive(Default)]
struct ReadCookies {
    cookies: Vec<CookieRecord>,
    app_bound_encrypted: bool,
    unreadable_auth: bool,
}

pub struct BrowserProviderPayload {
    pub payload: Option<Value>,
    pub auth_user: Option<u32>,
    pub app_bound_encrypted: bool,
    pub unreadable_auth: bool,
}

pub fn provider_payload_status(provider: &str) -> BrowserProviderPayload {
    provider_payload_status_since(provider, None)
}

pub fn provider_payload_status_since(
    provider: &str,
    since: Option<SystemTime>,
) -> BrowserProviderPayload {
    let mut status = BrowserProviderPayload {
        payload: None,
        auth_user: None,
        app_bound_encrypted: false,
        unreadable_auth: false,
    };
    let mut fallback: Option<Value> = None;
    let mut profiles = profiles();
    profiles.sort_by(|a, b| b.modified.cmp(&a.modified));
    for profile in profiles {
        let read = match &profile.kind {
            StoreKind::Firefox => read_firefox(&profile.path, provider),
            StoreKind::Chromium { root, keyring } => {
                read_chromium(&profile.path, root, keyring, provider)
            }
        };
        status.app_bound_encrypted |= read.app_bound_encrypted;
        status.unreadable_auth |= read.unreadable_auth;
        let cookies = select_cookies(&read.cookies, provider);
        if cookies.is_empty() {
            continue;
        }
        let auth_user = if provider == "google" {
            since.and_then(|opened| selected_auth_user(&profile, opened))
        } else {
            None
        };
        let payload = match provider {
            "google" => google_payload_from_cookies_with_auth_user(&cookies, auth_user),
            "spotify" => spotify_payload_from_cookies(&cookies),
            "apple_music" | "apple" => apple_music_payload_from_cookies(&cookies),
            _ => None,
        };
        let Some(payload) = payload else {
            continue;
        };
        if provider == "google" && auth_user.is_none() && since.is_some() {
            if fallback.is_none() {
                fallback = Some(payload);
            }
            continue;
        }
        status.payload = Some(payload);
        status.auth_user = auth_user;
        return status;
    }
    if let Some(payload) = fallback {
        status.payload = Some(payload);
        status.auth_user = None;
    }
    status
}

fn profiles() -> Vec<Profile> {
    let mut out = Vec::new();
    #[cfg(target_os = "linux")]
    {
        if let Some(home) = dirs::home_dir() {
            for root in [
                home.join(".mozilla/firefox"),
                home.join(".librewolf"),
                home.join(".waterfox"),
                home.join(".zen"),
                home.join(".floorp"),
                home.join("snap/firefox/common/.mozilla/firefox"),
                home.join(".var/app/org.mozilla.firefox/.mozilla/firefox"),
            ] {
                add_firefox_profiles(&root, &mut out);
            }
        }
        if let Some(config) = dirs::config_dir() {
            for root in [
                config.join("mozilla/firefox"),
                config.join("librewolf"),
                config.join("waterfox"),
                config.join("zen"),
                config.join("floorp"),
                config.join("net.mullvad.MullvadBrowser"),
            ] {
                add_firefox_profiles(&root, &mut out);
            }
            let roots: [(&str, &[&'static str]); 7] = [
                ("BraveSoftware/Brave-Browser", &["brave"]),
                ("google-chrome", &["chrome"]),
                ("chromium", &["chromium"]),
                ("microsoft-edge", &["microsoft-edge", "chromium"]),
                ("vivaldi", &["vivaldi", "chrome"]),
                ("opera", &["opera", "chromium"]),
                ("BraveSoftware/Brave-Browser-Beta", &["brave"]),
            ];
            for (dir, keyring) in roots {
                add_chromium_profiles(&config.join(dir), keyring, &mut out);
            }
        }
    }
    #[cfg(target_os = "windows")]
    {
        if let Some(config) = dirs::config_dir() {
            for root in [
                config.join("Mozilla/Firefox/Profiles"),
                config.join("LibreWolf/Profiles"),
                config.join("Waterfox/Profiles"),
                config.join("zen/Profiles"),
                config.join("Zen Browser/Profiles"),
                config.join("Floorp/Profiles"),
                config.join("Mullvad/Mullvad Browser/Profiles"),
            ] {
                add_firefox_profiles(&root, &mut out);
            }
            add_chromium_profiles(
                &config.join("Opera Software/Opera Stable"),
                &[],
                &mut out,
            );
        }
        if let Some(local) = dirs::data_local_dir() {
            let roots: [&str; 6] = [
                "BraveSoftware/Brave-Browser/User Data",
                "Google/Chrome/User Data",
                "Chromium/User Data",
                "Microsoft/Edge/User Data",
                "Vivaldi/User Data",
                "Microsoft/Edge Beta/User Data",
            ];
            for dir in roots {
                add_chromium_profiles(&local.join(dir), &[], &mut out);
            }
        }
    }
    out
}

fn add_firefox_profiles(root: &Path, out: &mut Vec<Profile>) {
    let Ok(entries) = fs::read_dir(root) else {
        return;
    };
    for entry in entries.flatten() {
        let dir = entry.path();
        let db = dir.join("cookies.sqlite");
        if let Some(modified) = modified(&db) {
            out.push(Profile {
                path: db,
                history: dir.join("places.sqlite"),
                modified,
                kind: StoreKind::Firefox,
            });
        }
    }
}

fn add_chromium_profiles(root: &Path, keyring: &[&'static str], out: &mut Vec<Profile>) {
    let mut dirs = vec![root.to_path_buf()];
    if let Ok(entries) = fs::read_dir(root) {
        for entry in entries.flatten() {
            let name = entry.file_name();
            let name = name.to_string_lossy();
            if (name == "Default" || name.starts_with("Profile ")) && entry.path().is_dir() {
                dirs.push(entry.path());
            }
        }
    }
    for dir in dirs {
        for candidate in [dir.join("Network").join("Cookies"), dir.join("Cookies")] {
            if let Some(modified) = modified(&candidate) {
                out.push(Profile {
                    path: candidate,
                    history: dir.join("History"),
                    modified,
                    kind: StoreKind::Chromium {
                        root: root.to_path_buf(),
                        keyring: keyring.to_vec(),
                    },
                });
                break;
            }
        }
    }
}

fn modified(path: &Path) -> Option<SystemTime> {
    fs::metadata(path).ok()?.modified().ok()
}

fn provider_target(provider: &str) -> Option<(&'static str, &'static str)> {
    match provider {
        "google" => Some(("music.youtube.com", "youtube.com")),
        "spotify" => Some(("open.spotify.com", "spotify.com")),
        "apple_music" | "apple" => Some(("music.apple.com", "apple.com")),
        _ => None,
    }
}

fn cookie_host_applies(host: &str, provider: &str) -> bool {
    let Some((target, domain)) = provider_target(provider) else {
        return false;
    };
    let host = host.trim_start_matches('.').to_ascii_lowercase();
    host == target || host == domain
}

pub(crate) fn is_primary_auth_cookie(name: &str, provider: &str) -> bool {
    match provider {
        "google" => matches!(
            name,
            "LOGIN_INFO"
                | "SAPISID"
                | "__Secure-3PAPISID"
                | "__Secure-1PAPISID"
                | "HSID"
                | "SSID"
                | "SID"
                | "APISID"
                | "__Secure-1PSID"
                | "__Secure-3PSID"
        ),
        "spotify" => matches!(name, "sp_dc" | "sp_key"),
        "apple_music" | "apple" => name.eq_ignore_ascii_case("media-user-token"),
        _ => false,
    }
}

fn is_extension_context(top_frame: &str) -> bool {
    let top_frame = top_frame.trim().to_ascii_lowercase();
    top_frame.starts_with("chrome-extension://")
        || top_frame.starts_with("moz-extension://")
        || top_frame.starts_with("safari-web-extension://")
        || top_frame.starts_with("chrome://")
        || top_frame.starts_with("edge://")
}

fn cookie_source_applies(host: &str, top_frame: &str, provider: &str) -> bool {
    cookie_host_applies(host, provider) && !is_extension_context(top_frame)
}

fn select_cookies(cookies: &[CookieRecord], provider: &str) -> Vec<(String, String)> {
    let Some((target, _)) = provider_target(provider) else {
        return Vec::new();
    };
    let mut selected: BTreeMap<String, &CookieRecord> = BTreeMap::new();
    for cookie in cookies {
        if cookie.name.is_empty()
            || cookie.value.is_empty()
            || !cookie_host_applies(&cookie.host, provider)
        {
            continue;
        }
        match selected.get(&cookie.name) {
            Some(existing) if !prefer_cookie(cookie, existing, target) => {}
            _ => {
                selected.insert(cookie.name.clone(), cookie);
            }
        }
    }
    selected
        .into_iter()
        .map(|(name, cookie)| (name, cookie.value.clone()))
        .collect()
}

fn prefer_cookie(candidate: &CookieRecord, existing: &CookieRecord, target: &str) -> bool {
    let candidate_exact = candidate.host.trim_start_matches('.').eq_ignore_ascii_case(target);
    let existing_exact = existing.host.trim_start_matches('.').eq_ignore_ascii_case(target);
    if candidate_exact != existing_exact {
        return candidate_exact;
    }
    if candidate.path.len() != existing.path.len() {
        return candidate.path.len() > existing.path.len();
    }
    if candidate.cross_site != existing.cross_site {
        return !candidate.cross_site;
    }
    if candidate.last_update != existing.last_update {
        return candidate.last_update > existing.last_update;
    }
    if candidate.last_access != existing.last_access {
        return candidate.last_access > existing.last_access;
    }
    if candidate.expires != existing.expires {
        return candidate.expires > existing.expires;
    }
    if candidate.creation != existing.creation {
        return candidate.creation > existing.creation;
    }
    candidate.value > existing.value
}

fn read_firefox(path: &Path, provider: &str) -> ReadCookies {
    let Some(rows) = with_sqlite_copy(path, read_firefox_rows) else {
        return ReadCookies::default();
    };
    let cookies = rows
        .into_iter()
        .filter(|row| cookie_source_applies(&row.host, &row.top_frame, provider))
        .filter(|row| !row.name.is_empty() && !row.value.is_empty())
        .map(|row| CookieRecord {
            host: row.host,
            name: row.name,
            value: row.value,
            path: row.path,
            expires: row.expires,
            last_access: row.last_access,
            last_update: row.last_update,
            creation: row.creation,
            cross_site: false,
        })
        .collect();
    ReadCookies {
        cookies,
        app_bound_encrypted: false,
        unreadable_auth: false,
    }
}

fn read_firefox_rows(conn: &rusqlite::Connection) -> rusqlite::Result<Vec<RawCookie>> {
    let columns = table_columns(conn, "moz_cookies")?;
    let col = |name: &str, fallback: &str| {
        if columns.contains(name) {
            name.to_string()
        } else {
            fallback.to_string()
        }
    };
    let sql = format!(
        "SELECT host, name, value, {}, {}, {}, {} FROM moz_cookies",
        col("path", "'/'"),
        col("expiry", "0"),
        col("lastAccessed", "0"),
        col("creationTime", "0"),
    );
    let mut stmt = conn.prepare(&sql)?;
    let mapped = stmt.query_map([], |row| {
        let last_access = row.get::<_, Option<i64>>(5)?.unwrap_or(0);
        Ok(RawCookie {
            host: row.get::<_, String>(0)?,
            name: row.get::<_, String>(1)?,
            value: row.get::<_, Option<String>>(2)?.unwrap_or_default(),
            encrypted: Vec::new(),
            path: row.get::<_, Option<String>>(3)?.unwrap_or_else(|| "/".to_string()),
            expires: row.get::<_, Option<i64>>(4)?.unwrap_or(0),
            last_access,
            last_update: last_access,
            creation: row.get::<_, Option<i64>>(6)?.unwrap_or(0),
            top_frame: String::new(),
            cross_site: false,
        })
    })?;
    let mut out = Vec::new();
    for row in mapped {
        out.push(row?);
    }
    Ok(out)
}

fn read_chromium(
    path: &Path,
    root: &Path,
    keyring: &[&'static str],
    provider: &str,
) -> ReadCookies {
    let decryptor = Decryptor::new(root, keyring);
    let Some((meta_version, rows)) = with_sqlite_copy(path, |conn| {
        let meta_version = conn
            .query_row("SELECT value FROM meta WHERE key = 'version'", [], |row| {
                row.get::<_, String>(0)
            })
            .ok()
            .and_then(|value| value.parse::<i64>().ok())
            .unwrap_or(0);
        let rows = read_chromium_rows(conn)?;
        Ok((meta_version, rows))
    }) else {
        return ReadCookies::default();
    };
    let mut read = ReadCookies::default();
    for row in rows {
        if row.name.is_empty()
            || !cookie_source_applies(&row.host, &row.top_frame, provider)
        {
            continue;
        }
        let value = if !row.value.is_empty() {
            row.value
        } else if row.encrypted.is_empty() {
            continue;
        } else {
            let app_bound = row.encrypted.starts_with(b"v20");
            match decryptor.decrypt(&row.host, &row.encrypted, meta_version) {
                Some(value) => value,
                None => {
                    if is_primary_auth_cookie(&row.name, provider) {
                        if app_bound {
                            read.app_bound_encrypted = true;
                        } else {
                            read.unreadable_auth = true;
                        }
                    }
                    continue;
                }
            }
        };
        if value.is_empty() {
            continue;
        }
        read.cookies.push(CookieRecord {
            host: row.host,
            name: row.name,
            value,
            path: row.path,
            expires: row.expires,
            last_access: row.last_access,
            last_update: row.last_update,
            creation: row.creation,
            cross_site: row.cross_site,
        });
    }
    read
}

fn table_columns(
    conn: &rusqlite::Connection,
    table: &str,
) -> rusqlite::Result<HashSet<String>> {
    let mut stmt = conn.prepare(&format!("PRAGMA table_info({table})"))?;
    let rows = stmt.query_map([], |row| row.get::<_, String>(1))?;
    let mut columns = HashSet::new();
    for row in rows {
        columns.insert(row?);
    }
    Ok(columns)
}

fn read_chromium_rows(conn: &rusqlite::Connection) -> rusqlite::Result<Vec<RawCookie>> {
    let columns = table_columns(conn, "cookies")?;
    let col = |name: &str, fallback: &str| {
        if columns.contains(name) {
            name.to_string()
        } else {
            fallback.to_string()
        }
    };
    let last_access = col("last_access_utc", "0");
    let last_update = if columns.contains("last_update_utc") {
        "last_update_utc".to_string()
    } else {
        last_access.clone()
    };
    let sql = format!(
        "SELECT host_key, name, {}, {}, {}, {}, {}, {}, {}, {}, {} FROM cookies",
        col("value", "''"),
        col("encrypted_value", "NULL"),
        col("path", "'/'"),
        col("expires_utc", "0"),
        last_access,
        last_update,
        col("creation_utc", "0"),
        col("top_frame_site_key", "''"),
        col("has_cross_site_ancestor", "0"),
    );
    let mut stmt = conn.prepare(&sql)?;
    let mapped = stmt.query_map([], |row| {
        Ok(RawCookie {
            host: row.get::<_, String>(0)?,
            name: row.get::<_, String>(1)?,
            value: row.get::<_, Option<String>>(2)?.unwrap_or_default(),
            encrypted: row.get::<_, Option<Vec<u8>>>(3)?.unwrap_or_default(),
            path: row.get::<_, Option<String>>(4)?.unwrap_or_else(|| "/".to_string()),
            expires: row.get::<_, Option<i64>>(5)?.unwrap_or(0),
            last_access: row.get::<_, Option<i64>>(6)?.unwrap_or(0),
            last_update: row.get::<_, Option<i64>>(7)?.unwrap_or(0),
            creation: row.get::<_, Option<i64>>(8)?.unwrap_or(0),
            top_frame: row.get::<_, Option<String>>(9)?.unwrap_or_default(),
            cross_site: row.get::<_, Option<i64>>(10)?.unwrap_or(0) != 0,
        })
    })?;
    let mut out = Vec::new();
    for row in mapped {
        out.push(row?);
    }
    Ok(out)
}

fn with_sqlite_copy<T>(
    path: &Path,
    read: impl FnOnce(&rusqlite::Connection) -> rusqlite::Result<T>,
) -> Option<T> {
    let id = COOKIE_COPY.fetch_add(1, Ordering::Relaxed);
    let tmp = std::env::temp_dir().join(format!(
        "divine-cookies-{}-{id}.sqlite",
        std::process::id()
    ));
    fs::copy(path, &tmp).ok()?;
    for suffix in ["-wal", "-shm", "-journal"] {
        let src = suffixed(path, suffix);
        if src.is_file() {
            let _ = fs::copy(&src, suffixed(&tmp, suffix));
        }
    }
    let result = rusqlite::Connection::open(&tmp)
        .ok()
        .and_then(|conn| read(&conn).ok());
    let _ = fs::remove_file(&tmp);
    for suffix in ["-wal", "-shm", "-journal"] {
        let _ = fs::remove_file(suffixed(&tmp, suffix));
    }
    result
}

fn suffixed(path: &Path, suffix: &str) -> PathBuf {
    let mut value = path.as_os_str().to_os_string();
    value.push(suffix);
    PathBuf::from(value)
}

struct CachedHistory {
    path: PathBuf,
    opened: SystemTime,
    stamp: Vec<(u64, SystemTime)>,
    value: Option<u32>,
}

fn history_stamp(path: &Path) -> Option<Vec<(u64, SystemTime)>> {
    let mut stamp = Vec::new();
    for candidate in [path.to_path_buf(), suffixed(path, "-wal"), suffixed(path, "-journal")] {
        if let Ok(meta) = fs::metadata(&candidate) {
            if let Ok(modified) = meta.modified() {
                stamp.push((meta.len(), modified));
            }
        }
    }
    if stamp.is_empty() {
        None
    } else {
        Some(stamp)
    }
}

struct CachedSession {
    path: PathBuf,
    stamp: (u64, SystemTime),
    events: Vec<(i64, u32)>,
}

fn session_selection_events(path: &Path, stamp: (u64, SystemTime)) -> Vec<(i64, u32)> {
    {
        let cache = SESSION_SCAN.get_or_init(|| std::sync::Mutex::new(Vec::new()));
        let cache = cache.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(entry) = cache
            .iter()
            .find(|entry| entry.path == path && entry.stamp == stamp)
        {
            return entry.events.clone();
        }
    }
    let events = fs::read(path)
        .map(|data| parse_session_selection_events(&data))
        .unwrap_or_default();
    {
        let cache = SESSION_SCAN.get_or_init(|| std::sync::Mutex::new(Vec::new()));
        let mut cache = cache.lock().unwrap_or_else(|e| e.into_inner());
        cache.retain(|entry| entry.path != path);
        cache.push(CachedSession {
            path: path.to_path_buf(),
            stamp,
            events: events.clone(),
        });
    }
    events
}

static SESSION_SCAN: std::sync::OnceLock<std::sync::Mutex<Vec<CachedSession>>> =
    std::sync::OnceLock::new();

fn parse_session_selection_events(data: &[u8]) -> Vec<(i64, u32)> {
    let mut events = Vec::new();
    if data.len() < 8 || &data[..4] != b"SNSS" {
        return events;
    }
    let mut pos = 8;
    while pos + 2 <= data.len() {
        let size = u16::from_le_bytes([data[pos], data[pos + 1]]) as usize;
        if size == 0 || pos + 2 + size > data.len() {
            break;
        }
        let id = data[pos + 2];
        if id == 6 {
            let payload = &data[pos + 3..pos + 2 + size];
            if payload.len() >= 52 {
                let offset = payload.len() - 52;
                let ts = i64::from_le_bytes(
                    payload[offset..offset + 8]
                        .try_into()
                        .unwrap_or([0; 8]),
                );
                let mut index = 0;
                while index + 8 <= payload.len() {
                    let tail = &payload[index..];
                    let prefix_len = if tail.starts_with(b"https://") {
                        Some(8)
                    } else if tail.starts_with(b"http://") {
                        Some(7)
                    } else {
                        None
                    };
                    let Some(prefix_len) = prefix_len else {
                        index += 1;
                        continue;
                    };
                    let mut end = index + prefix_len;
                    while end < payload.len() {
                        let byte = payload[end];
                        if byte <= 0x20
                            || byte >= 0x7f
                            || matches!(byte, b'"' | b'<' | b'>' | b'\\')
                        {
                            break;
                        }
                        end += 1;
                    }
                    if let Ok(url) = std::str::from_utf8(&payload[index..end]) {
                        if let Some(auth_user) = auth_user_from_selection_url(url) {
                            events.push((ts, auth_user));
                        }
                    }
                    index = end.max(index + 1);
                }
            }
        }
        pos += 2 + size;
    }
    events
}

fn session_auth_user(profile: &Profile, opened: SystemTime) -> Option<u32> {
    if !matches!(profile.kind, StoreKind::Chromium { .. }) {
        return None;
    }
    let sessions = profile.history.parent()?.join("Sessions");
    let threshold = chromium_micros(opened);
    let mut best: Option<(i64, u32)> = None;
    for entry in fs::read_dir(sessions).ok()?.flatten() {
        let name = entry.file_name();
        if !name.to_string_lossy().starts_with("Session_") {
            continue;
        }
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        if !meta.is_file() {
            continue;
        }
        let Ok(modified) = meta.modified() else {
            continue;
        };
        if opened
            .duration_since(modified)
            .map(|age| age > Duration::from_secs(2))
            .unwrap_or(false)
        {
            continue;
        }
        let stamp = (meta.len(), modified);
        for (ts, auth_user) in session_selection_events(&entry.path(), stamp) {
            if ts >= threshold && best.map(|(latest, _)| ts >= latest).unwrap_or(true) {
                best = Some((ts, auth_user));
            }
        }
    }
    best.map(|(_, auth_user)| auth_user)
}

fn selected_auth_user(profile: &Profile, opened: SystemTime) -> Option<u32> {
    if let Some(auth_user) = session_auth_user(profile, opened) {
        return Some(auth_user);
    }
    if !profile.history.is_file() {
        return None;
    }
    let stamp = history_stamp(&profile.history)?;
    {
        let cache = HISTORY_SCAN.get_or_init(|| std::sync::Mutex::new(Vec::new()));
        let cache = cache.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(entry) = cache.iter().find(|entry| {
            entry.path == profile.history && entry.opened == opened && entry.stamp == stamp
        }) {
            return entry.value;
        }
    }
    let urls = match &profile.kind {
        StoreKind::Firefox => with_sqlite_copy(&profile.history, |conn| {
            let threshold = unix_micros(opened);
            history_urls(
                conn,
                "SELECT p.url FROM moz_historyvisits v JOIN moz_places p ON p.id = v.place_id WHERE v.visit_date >= ?1 ORDER BY v.visit_date DESC LIMIT 128",
                threshold,
            )
        }),
        StoreKind::Chromium { .. } => with_sqlite_copy(&profile.history, |conn| {
            let threshold = chromium_micros(opened);
            history_urls(
                conn,
                "SELECT u.url FROM visits v JOIN urls u ON u.id = v.url WHERE v.visit_time >= ?1 ORDER BY v.visit_time DESC LIMIT 128",
                threshold,
            )
        }),
    };
    let Some(urls) = urls else {
        return None;
    };
    let value = urls
        .into_iter()
        .find_map(|url| auth_user_from_selection_url(&url));
    {
        let cache = HISTORY_SCAN.get_or_init(|| std::sync::Mutex::new(Vec::new()));
        let mut cache = cache.lock().unwrap_or_else(|e| e.into_inner());
        cache.retain(|entry| entry.path != profile.history);
        cache.push(CachedHistory {
            path: profile.history.clone(),
            opened,
            stamp,
            value,
        });
    }
    value
}

static HISTORY_SCAN: std::sync::OnceLock<std::sync::Mutex<Vec<CachedHistory>>> =
    std::sync::OnceLock::new();

fn history_urls(
    conn: &rusqlite::Connection,
    sql: &str,
    threshold: i64,
) -> rusqlite::Result<Vec<String>> {
    let mut stmt = conn.prepare(sql)?;
    let rows = stmt.query_map([threshold], |row| row.get::<_, String>(0))?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row?);
    }
    Ok(out)
}

fn unix_micros(time: SystemTime) -> i64 {
    time.duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_micros().min(i64::MAX as u128) as i64)
        .unwrap_or(0)
}

fn chromium_micros(time: SystemTime) -> i64 {
    unix_micros(time).saturating_add(11_644_473_600_000_000)
}

fn auth_user_from_selection_url(url: &str) -> Option<u32> {
    let url = url.trim();
    let (scheme, rest) = url.split_once("://")?;
    if !scheme.eq_ignore_ascii_case("https") && !scheme.eq_ignore_ascii_case("http") {
        return None;
    }
    let authority_end = rest.find(['/', '?', '#']).unwrap_or(rest.len());
    let authority = &rest[..authority_end];
    let host = authority
        .rsplit('@')
        .next()?
        .split(':')
        .next()?
        .to_ascii_lowercase();
    let after_authority = &rest[authority_end..];
    let (path, query_and_fragment) = match after_authority.split_once('?') {
        Some((path, query)) => (path, query),
        None => (after_authority, ""),
    };
    let query = query_and_fragment.split('#').next().unwrap_or("");
    match host.as_str() {
        "accounts.google.com" => {
            let path = path.to_ascii_lowercase();
            if path.contains("accountchooser") || path.contains("restart") {
                return None;
            }
            let continues_to_music = query.split('&').any(|pair| {
                let Some((key, value)) = pair.split_once('=') else {
                    return false;
                };
                key.eq_ignore_ascii_case("continue")
                    && value
                        .to_ascii_lowercase()
                        .replace("%2e", ".")
                        .contains("music.youtube.com")
            });
            if !continues_to_music {
                return None;
            }
        }
        "music.youtube.com" => {}
        _ => return None,
    }
    for pair in query.split('&') {
        let Some((key, value)) = pair.split_once('=') else {
            continue;
        };
        if key.eq_ignore_ascii_case("authuser") {
            return value.parse::<u32>().ok();
        }
    }
    None
}

#[cfg(target_os = "linux")]
use aes::cipher::{generic_array::GenericArray, BlockDecrypt, KeyInit};
#[cfg(target_os = "linux")]
use hmac::{Hmac, Mac};
#[cfg(target_os = "linux")]
use sha1::Sha1;
#[cfg(target_os = "linux")]
use std::collections::HashMap;
#[cfg(target_os = "linux")]
use std::sync::{Mutex, OnceLock};

#[cfg(target_os = "linux")]
struct Decryptor {
    keys: Vec<[u8; 16]>,
}

#[cfg(target_os = "linux")]
impl Decryptor {
    fn new(_root: &Path, keyring: &[&'static str]) -> Self {
        let mut keys = Vec::new();
        if let Some(secret) = keyring_secret(keyring) {
            keys.push(derive_linux_key(&secret));
        }
        keys.push(derive_linux_key(b"peanuts"));
        keys.push(derive_linux_key(b""));
        Self { keys }
    }

    fn decrypt(&self, _host: &str, encrypted: &[u8], meta_version: i64) -> Option<String> {
        if encrypted.len() < 3 {
            return None;
        }
        let version = &encrypted[..3];
        if version != b"v10" && version != b"v11" {
            return None;
        }
        let ciphertext = &encrypted[3..];
        for key in &self.keys {
            let Some(mut plain) = aes_cbc_decrypt(key, ciphertext) else {
                continue;
            };
            if meta_version >= 24 {
                if plain.len() < 32 {
                    continue;
                }
                plain.drain(..32);
            }
            if let Ok(text) = String::from_utf8(plain) {
                return Some(text);
            }
        }
        None
    }
}

#[cfg(target_os = "linux")]
fn derive_linux_key(password: &[u8]) -> [u8; 16] {
    let Ok(mut mac) = <Hmac<Sha1> as Mac>::new_from_slice(password) else {
        return [0; 16];
    };
    mac.update(b"saltysalt");
    mac.update(&[0, 0, 0, 1]);
    let result = mac.finalize().into_bytes();
    let mut key = [0u8; 16];
    key.copy_from_slice(&result[..16]);
    key
}

#[cfg(target_os = "linux")]
fn keyring_secret(attrs: &[&'static str]) -> Option<Vec<u8>> {
    static CACHE: OnceLock<Mutex<HashMap<String, Option<Vec<u8>>>>> = OnceLock::new();
    let key = attrs.join(",");
    let cache = CACHE.get_or_init(|| Mutex::new(HashMap::new()));
    if let Ok(guard) = cache.lock() {
        if let Some(found) = guard.get(&key) {
            return found.clone();
        }
    }
    let mut found = None;
    for attr in attrs {
        let Ok(output) = std::process::Command::new("secret-tool")
            .args(["search", "--all", "application", attr])
            .output()
        else {
            continue;
        };
        if !output.status.success() {
            continue;
        }
        let text = String::from_utf8_lossy(&output.stdout);
        for line in text.lines() {
            if let Some(secret) = line.trim().strip_prefix("secret = ") {
                let value = secret.trim();
                if !value.is_empty() {
                    found = Some(value.as_bytes().to_vec());
                    break;
                }
            }
        }
        if found.is_some() {
            break;
        }
    }
    if let Ok(mut guard) = cache.lock() {
        guard.insert(key, found.clone());
    }
    found
}

#[cfg(target_os = "linux")]
fn aes_cbc_decrypt(key: &[u8; 16], ciphertext: &[u8]) -> Option<Vec<u8>> {
    if ciphertext.is_empty() || ciphertext.len() % 16 != 0 {
        return None;
    }
    let cipher = aes::Aes128::new(GenericArray::from_slice(key));
    let mut previous = [b' '; 16];
    let mut out = Vec::with_capacity(ciphertext.len());
    for chunk in ciphertext.chunks_exact(16) {
        let mut block = GenericArray::clone_from_slice(chunk);
        cipher.decrypt_block(&mut block);
        for i in 0..16 {
            out.push(block[i] ^ previous[i]);
        }
        previous.copy_from_slice(chunk);
    }
    let pad = *out.last()? as usize;
    if pad == 0 || pad > 16 || pad > out.len() {
        return None;
    }
    if !out[out.len() - pad..].iter().all(|&b| b == pad as u8) {
        return None;
    }
    out.truncate(out.len() - pad);
    Some(out)
}

#[cfg(target_os = "windows")]
struct Decryptor {
    key: Option<[u8; 32]>,
}

#[cfg(target_os = "windows")]
impl Decryptor {
    fn new(root: &Path, _keyring: &[&'static str]) -> Self {
        Self {
            key: windows_v10_key(root),
        }
    }

    fn decrypt(&self, _host: &str, encrypted: &[u8], meta_version: i64) -> Option<String> {
        let mut plain = if let Some(payload) = encrypted.strip_prefix(b"v10") {
            let key = self.key.as_ref()?;
            if payload.len() < 28 {
                return None;
            }
            let (nonce, rest) = payload.split_at(12);
            use aes_gcm::aead::Aead;
            use aes_gcm::{Aes256Gcm, KeyInit, Nonce};
            let cipher = Aes256Gcm::new_from_slice(key).ok()?;
            cipher.decrypt(Nonce::from_slice(nonce), rest).ok()?
        } else if encrypted.starts_with(b"v20") {
            return None;
        } else {
            dpapi_unprotect(encrypted)?
        };
        if meta_version >= 24 {
            if plain.len() < 32 {
                return None;
            }
            plain.drain(..32);
        }
        String::from_utf8(plain).ok()
    }
}

#[cfg(target_os = "windows")]
fn windows_v10_key(root: &Path) -> Option<[u8; 32]> {
    let raw = fs::read(root.join("Local State")).ok()?;
    let state: Value = serde_json::from_slice(&raw).ok()?;
    let encoded = state.get("os_crypt")?.get("encrypted_key")?.as_str()?;
    use base64::Engine as _;
    let decoded = base64::engine::general_purpose::STANDARD
        .decode(encoded)
        .ok()?;
    let blob = decoded.strip_prefix(b"DPAPI")?;
    let key = dpapi_unprotect(blob)?;
    key.try_into().ok()
}

#[cfg(target_os = "windows")]
fn dpapi_unprotect(data: &[u8]) -> Option<Vec<u8>> {
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Cryptography::{CryptUnprotectData, CRYPT_INTEGER_BLOB};
    if data.is_empty() {
        return None;
    }
    let mut input = CRYPT_INTEGER_BLOB {
        cbData: data.len() as u32,
        pbData: data.as_ptr() as *mut u8,
    };
    let mut output = CRYPT_INTEGER_BLOB {
        cbData: 0,
        pbData: std::ptr::null_mut(),
    };
    unsafe {
        let ok = CryptUnprotectData(
            &input,
            std::ptr::null_mut(),
            std::ptr::null(),
            std::ptr::null(),
            std::ptr::null(),
            0,
            &mut output,
        );
        if ok == 0 {
            return None;
        }
        let out = std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec();
        LocalFree(output.pbData as _);
        Some(out)
    }
}


#[cfg(test)]
mod tests {
    use super::*;

    fn cookie(host: &str, name: &str, value: &str) -> CookieRecord {
        CookieRecord {
            host: host.to_string(),
            name: name.to_string(),
            value: value.to_string(),
            path: "/".to_string(),
            expires: 0,
            last_access: 0,
            last_update: 0,
            creation: 0,
            cross_site: false,
        }
    }

    #[test]
    fn provider_host_scoping_and_extension_filtering() {
        assert!(cookie_source_applies(".youtube.com", "", "google"));
        assert!(cookie_source_applies("music.youtube.com", "https://music.youtube.com", "google"));
        assert!(cookie_source_applies("youtube.com", "", "google"));
        assert!(!cookie_source_applies(".google.com", "", "google"));
        assert!(!cookie_source_applies("accounts.google.com", "", "google"));
        assert!(!cookie_source_applies("www.youtube.com", "", "google"));
        assert!(!cookie_source_applies(".youtube.com", "chrome-extension://abc", "google"));
        assert!(!cookie_source_applies(".youtube.com", "moz-extension://abc", "google"));
        assert!(!cookie_source_applies(".youtube.com", "edge://extensions", "google"));
        assert!(cookie_source_applies(".spotify.com", "", "spotify"));
        assert!(!cookie_source_applies("accounts.spotify.com", "", "spotify"));
        assert!(cookie_source_applies(".apple.com", "", "apple_music"));
        assert!(cookie_source_applies("music.apple.com", "", "apple_music"));
        assert!(!cookie_source_applies("accounts.apple.com", "", "apple_music"));
    }

    #[test]
    fn select_cookies_ignores_unrelated_hosts_and_keeps_unique_names() {
        let cookies = vec![
            cookie(".youtube.com", "LOGIN_INFO", "yt-login"),
            cookie(".google.com", "LOGIN_INFO", "google-login"),
            cookie(".youtube.com", "SAPISID", "yt-sapi"),
            cookie(".google.com", "SAPISID", "google-sapi"),
            cookie(".youtube.com", "HSID", "yt-hsid"),
            cookie(".youtube.com", "HSID", "yt-hsid-newer"),
            cookie(".youtube.com", "EMPTY", ""),
        ];
        let selected = select_cookies(&cookies, "google");
        assert_eq!(
            selected,
            vec![
                ("HSID".to_string(), "yt-hsid-newer".to_string()),
                ("LOGIN_INFO".to_string(), "yt-login".to_string()),
                ("SAPISID".to_string(), "yt-sapi".to_string()),
            ]
        );
        let payload = google_payload_from_cookies_with_auth_user(&selected, None).expect("google payload");
        assert_eq!(
            payload["cookie"],
            "HSID=yt-hsid-newer; LOGIN_INFO=yt-login; SAPISID=yt-sapi"
        );
    }

    #[test]
    fn select_cookies_prefers_exact_host_longer_path_and_fresh_rows() {
        let mut exact = cookie("music.youtube.com", "SAPISID", "exact");
        exact.last_update = 1;
        let mut domain = cookie(".youtube.com", "SAPISID", "domain");
        domain.last_update = 99;
        assert_eq!(select_cookies(&[domain, exact], "google")[0].1, "exact");

        let mut deep = cookie(".youtube.com", "SAPISID", "deep");
        deep.path = "/music".to_string();
        deep.last_update = 1;
        let mut root = cookie(".youtube.com", "SAPISID", "root");
        root.path = "/".to_string();
        root.last_update = 99;
        assert_eq!(select_cookies(&[root, deep], "google")[0].1, "deep");

        let mut regular = cookie(".youtube.com", "SAPISID", "regular");
        regular.cross_site = false;
        regular.last_update = 1;
        let mut cross = cookie(".youtube.com", "SAPISID", "cross");
        cross.cross_site = true;
        cross.last_update = 99;
        assert_eq!(select_cookies(&[cross, regular], "google")[0].1, "regular");

        let mut newer = cookie(".youtube.com", "SAPISID", "newer");
        newer.last_update = 20;
        newer.last_access = 1;
        let mut older = cookie(".youtube.com", "SAPISID", "older");
        older.last_update = 10;
        older.last_access = 99;
        assert_eq!(select_cookies(&[older, newer], "google")[0].1, "newer");

        let mut fresh_access = cookie(".youtube.com", "SAPISID", "fresh-access");
        fresh_access.last_update = 20;
        fresh_access.last_access = 50;
        let mut stale_access = cookie(".youtube.com", "SAPISID", "stale-access");
        stale_access.last_update = 20;
        stale_access.last_access = 40;
        assert_eq!(
            select_cookies(&[stale_access, fresh_access], "google")[0].1,
            "fresh-access"
        );

        let mut longer_expiry = cookie(".youtube.com", "SAPISID", "longer-expiry");
        longer_expiry.last_update = 20;
        longer_expiry.last_access = 50;
        longer_expiry.expires = 200;
        let mut shorter_expiry = cookie(".youtube.com", "SAPISID", "shorter-expiry");
        shorter_expiry.last_update = 20;
        shorter_expiry.last_access = 50;
        shorter_expiry.expires = 100;
        assert_eq!(
            select_cookies(&[shorter_expiry, longer_expiry], "google")[0].1,
            "longer-expiry"
        );

        let mut created_later = cookie(".youtube.com", "SAPISID", "created-later");
        created_later.last_update = 20;
        created_later.last_access = 50;
        created_later.expires = 200;
        created_later.creation = 5;
        let mut created_earlier = cookie(".youtube.com", "SAPISID", "created-earlier");
        created_earlier.last_update = 20;
        created_earlier.last_access = 50;
        created_earlier.expires = 200;
        created_earlier.creation = 4;
        assert_eq!(
            select_cookies(&[created_earlier, created_later], "google")[0].1,
            "created-later"
        );

        let mut value_z = cookie(".youtube.com", "SAPISID", "z");
        value_z.last_update = 20;
        value_z.last_access = 50;
        value_z.expires = 200;
        value_z.creation = 5;
        let mut value_a = cookie(".youtube.com", "SAPISID", "a");
        value_a.last_update = 20;
        value_a.last_access = 50;
        value_a.expires = 200;
        value_a.creation = 5;
        assert_eq!(
            select_cookies(&[value_a, value_z], "google")[0].1,
            "z"
        );
    }

    #[test]
    fn auth_user_comes_only_from_explicit_account_selection_urls() {
        assert_eq!(
            auth_user_from_selection_url("https://accounts.google.com/ServiceLogin?authuser=1&continue=https%3A%2F%2Fmusic.youtube.com"),
            Some(1)
        );
        assert_eq!(
            auth_user_from_selection_url("https://accounts.google.com/ServiceLogin?authuser=1&continue=https%3A%2F%2Fexample.com"),
            None
        );
        assert_eq!(
            auth_user_from_selection_url("https://music.youtube.com/?pli=1&authuser=0"),
            Some(0)
        );
        assert_eq!(
            auth_user_from_selection_url("https://accounts.youtube.com/accounts/SetSID?authuser=1"),
            None
        );
        assert_eq!(
            auth_user_from_selection_url("https://accounts.google.com/AccountChooser?authuser=1"),
            None
        );
        assert_eq!(
            auth_user_from_selection_url("https://accounts.google.com/v3/signin/accountchooser?continue=x"),
            None
        );
        assert_eq!(
            auth_user_from_selection_url("https://music.youtube.com/watch?v=abc"),
            None
        );
        assert_eq!(
            auth_user_from_selection_url("https://evil.example/ServiceLogin?authuser=1"),
            None
        );
    }

    #[test]
    fn selected_auth_user_reads_history_after_open_time() {
        let base = std::env::temp_dir().join(format!(
            "divine-history-test-{}-{}",
            std::process::id(),
            COOKIE_COPY.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir_all(&base).unwrap();
        let history = base.join("History");
        let conn = rusqlite::Connection::open(&history).unwrap();
        conn.execute_batch(
            "CREATE TABLE urls (id INTEGER PRIMARY KEY, url TEXT); CREATE TABLE visits (id INTEGER PRIMARY KEY, url INTEGER, visit_time INTEGER);",
        )
        .unwrap();
        let opened = SystemTime::now();
        let old = chromium_micros(opened - std::time::Duration::from_secs(60));
        let new = chromium_micros(opened + std::time::Duration::from_secs(1));
        let newer = chromium_micros(opened + std::time::Duration::from_secs(2));
        conn.execute(
            "INSERT INTO urls (id, url) VALUES (1, ?1), (2, ?2), (3, ?3), (4, ?4)",
            rusqlite::params![
                "https://music.youtube.com/?authuser=2",
                "https://accounts.google.com/AccountChooser?authuser=3",
                "https://accounts.google.com/ServiceLogin?authuser=1&continue=https%3A%2F%2Fmusic.youtube.com",
                "https://accounts.google.com/AccountChooser?continue=x",
            ],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO visits (id, url, visit_time) VALUES (1, 1, ?1), (2, 2, ?2), (3, 3, ?3), (4, 4, ?4)",
            rusqlite::params![old, new, new + 1, newer],
        )
        .unwrap();
        drop(conn);
        let profile = Profile {
            path: base.join("Cookies"),
            history: history.clone(),
            modified: opened,
            kind: StoreKind::Chromium {
                root: base.clone(),
                keyring: Vec::new(),
            },
        };
        assert_eq!(selected_auth_user(&profile, opened), Some(1));
        let firefox_profile = Profile {
            path: base.join("cookies.sqlite"),
            history: base.join("places.sqlite"),
            modified: opened,
            kind: StoreKind::Firefox,
        };
        let firefox_conn = rusqlite::Connection::open(&firefox_profile.history).unwrap();
        firefox_conn
            .execute_batch(
                "CREATE TABLE moz_places (id INTEGER PRIMARY KEY, url TEXT); CREATE TABLE moz_historyvisits (id INTEGER PRIMARY KEY, place_id INTEGER, visit_date INTEGER);",
            )
            .unwrap();
        firefox_conn
            .execute(
                "INSERT INTO moz_places (id, url) VALUES (1, ?1)",
                ["https://music.youtube.com/?authuser=4"],
            )
            .unwrap();
        firefox_conn
            .execute(
                "INSERT INTO moz_historyvisits (id, place_id, visit_date) VALUES (1, 1, ?1)",
                [unix_micros(opened + std::time::Duration::from_secs(1))],
            )
            .unwrap();
        drop(firefox_conn);
        assert_eq!(selected_auth_user(&firefox_profile, opened), Some(4));
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn selected_auth_user_reads_chromium_session_before_history_commit() {
        let base = std::env::temp_dir().join(format!(
            "divine-session-test-{}-{}",
            std::process::id(),
            COOKIE_COPY.fetch_add(1, Ordering::Relaxed)
        ));
        let sessions = base.join("Sessions");
        fs::create_dir_all(&sessions).unwrap();
        let opened = SystemTime::now();
        let build = |entries: &[(i64, u32)]| {
            let mut out = b"SNSS".to_vec();
            out.extend_from_slice(&3u32.to_le_bytes());
            for &(ts, auth_user) in entries {
                let mut payload = vec![0u8; 200];
                let url = format!(
                    "https://accounts.google.com/ServiceLogin?authuser={auth_user}&continue=https%3A%2F%2Fmusic.youtube.com"
                );
                payload[12..12 + url.len()].copy_from_slice(url.as_bytes());
                let offset = payload.len() - 52;
                payload[offset..offset + 8].copy_from_slice(&ts.to_le_bytes());
                let size = (1 + payload.len()) as u16;
                out.extend_from_slice(&size.to_le_bytes());
                out.push(6);
                out.extend_from_slice(&payload);
            }
            out
        };
        let old = chromium_micros(opened - Duration::from_secs(60));
        let fresh = chromium_micros(opened + Duration::from_secs(1));
        let session = sessions.join("Session_1");
        fs::write(&session, build(&[(old, 2), (fresh, 1)])).unwrap();
        let profile = Profile {
            path: base.join("Cookies"),
            history: base.join("History"),
            modified: opened,
            kind: StoreKind::Chromium {
                root: base.clone(),
                keyring: Vec::new(),
            },
        };
        assert_eq!(selected_auth_user(&profile, opened), Some(1));
        fs::write(&session, build(&[(old, 2)])).unwrap();
        assert_eq!(selected_auth_user(&profile, opened), None);
        let _ = fs::remove_dir_all(&base);
    }
}
