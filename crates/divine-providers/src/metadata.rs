//! Resolve missing provider metadata for play-history orphans and tracks that
//! were cached with a zero duration. Public provider pages are enough to fill
//! title, artist, album, artwork and duration, and the result is written back
//! to SQLite so later stats reads never hit the network again.

use divine_core::db::Database;
use divine_core::models::{Track, TrackSource};
use reqwest::blocking::Client;
use serde_json::Value;
use std::collections::HashSet;
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

static RESET_EPOCH: AtomicU64 = AtomicU64::new(0);
static WRITE_LOCK: Mutex<()> = Mutex::new(());

/// Serialize a full app-data reset against hydration writes. Bumping the
/// epoch makes an in-flight background hydration stop before it can insert
/// stale tracks after the database has been wiped.
pub struct ResetGuard {
    _guard: std::sync::MutexGuard<'static, ()>,
}

pub fn begin_reset() -> ResetGuard {
    RESET_EPOCH.fetch_add(1, Ordering::SeqCst);
    let guard = WRITE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    ResetGuard { _guard: guard }
}

const FAILURE_TTL_SECS: i64 = 6 * 60 * 60;
const MAX_JOBS: usize = 600;
const UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";

fn now_secs() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

fn trimmed(value: Option<&Value>) -> Option<String> {
    value
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

fn html_decode(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut rest = input;
    while let Some(pos) = rest.find('&') {
        out.push_str(&rest[..pos]);
        let tail = &rest[pos..];
        let Some(semi) = tail.find(';') else {
            out.push_str(tail);
            return out;
        };
        let entity = &tail[1..semi];
        let decoded = match entity {
            "amp" => Some("&".to_string()),
            "quot" => Some("\"".to_string()),
            "apos" | "#39" | "#x27" | "#X27" => Some("'".to_string()),
            "lt" => Some("<".to_string()),
            "gt" => Some(">".to_string()),
            "nbsp" => Some(" ".to_string()),
            other if other.starts_with("#x") || other.starts_with("#X") => {
                u32::from_str_radix(&other[2..], 16)
                    .ok()
                    .and_then(char::from_u32)
                    .map(|c| c.to_string())
            }
            other if other.starts_with('#') => other[1..]
                .parse::<u32>()
                .ok()
                .and_then(char::from_u32)
                .map(|c| c.to_string()),
            _ => None,
        };
        if let Some(text) = decoded {
            out.push_str(&text);
            rest = &tail[semi + 1..];
        } else {
            out.push('&');
            rest = &tail[1..];
        }
    }
    out.push_str(rest);
    out
}

fn json_string_after(source: &str, needle: &str) -> Option<String> {
    let start = source.find(needle)? + needle.len();
    let end = source[start..].find('"')?;
    let raw = &source[start..start + end];
    serde_json::from_str::<String>(&format!("\"{raw}\"")).ok()
}

fn parse_spotify_embed(html: &str) -> Option<Track> {
    let marker = html.find("id=\"__NEXT_DATA__\"")?;
    let after = &html[marker..];
    let open = after.find('>')?;
    let body = &after[open + 1..];
    let close = body.find("</script>")?;
    let data: Value = serde_json::from_str(body[..close].trim()).ok()?;
    let entity = data.pointer("/props/pageProps/state/data/entity")?;
    let title = trimmed(entity.get("name"))
        .or_else(|| trimmed(entity.get("title")))
        .or_else(|| trimmed(entity.get("subtitle")))?;
    let artists: Vec<String> = entity
        .get("artists")
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .filter_map(|artist| trimmed(artist.get("name")))
                .collect()
        })
        .unwrap_or_default();
    let artist = if artists.is_empty() {
        "Unknown Artist".to_string()
    } else {
        artists.join(", ")
    };
    let album = trimmed(entity.get("albumName"))
        .or_else(|| entity.pointer("/album/name").and_then(|v| trimmed(Some(v))))
        .unwrap_or_default();
    let duration_ms = entity
        .get("duration")
        .and_then(Value::as_u64)
        .or_else(|| entity.get("durationMs").and_then(Value::as_u64))
        .unwrap_or(0) as u32;
    let thumbnail = entity
        .pointer("/visualIdentity/image")
        .and_then(Value::as_array)
        .and_then(|images| {
            images
                .iter()
                .filter_map(|image| {
                    let url = trimmed(image.get("url"))?;
                    let width = image
                        .get("maxWidth")
                        .and_then(Value::as_u64)
                        .unwrap_or(0);
                    Some((width, url))
                })
                .max_by_key(|(width, _)| *width)
                .map(|(_, url)| url)
        });
    Some(Track {
        id: String::new(),
        title,
        artist,
        album,
        duration_ms,
        thumbnail,
        color: None,
        source: TrackSource::Spotify,
        stream_url: None,
    })
}

fn parse_youtube_watch(html: &str, id: &str) -> Option<Track> {
    let length_secs = html
        .split("\"lengthSeconds\":\"")
        .nth(1)
        .and_then(|rest| rest.split('"').next())
        .and_then(|s| s.parse::<u64>().ok())
        .unwrap_or(0);
    let title = html
        .split("<title>")
        .nth(1)
        .and_then(|rest| rest.split("</title>").next())
        .map(html_decode)
        .map(|t| t.trim_end_matches(" - YouTube").trim().to_string())
        .filter(|t| !t.is_empty())
        .or_else(|| json_string_after(html, "\"title\":\""));
    let title = title?;
    let raw_author = json_string_after(html, "\"author\":\"")
        .or_else(|| json_string_after(html, "\"ownerChannelName\":\""))
        .map(|a| html_decode(&a))
        .unwrap_or_default();
    let artist = raw_author
        .strip_suffix(" - Topic")
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(raw_author.as_str());
    let artist = if artist.is_empty() {
        "YouTube Music".to_string()
    } else {
        artist.to_string()
    };
    let thumbnail = Some(format!("https://i.ytimg.com/vi/{id}/hqdefault.jpg"));
    Some(Track {
        id: format!("ytmusic:{id}"),
        title,
        artist,
        album: String::new(),
        duration_ms: (length_secs * 1000).min(u32::MAX as u64) as u32,
        thumbnail,
        color: None,
        source: TrackSource::YouTubeMusic,
        stream_url: None,
    })
}

fn parse_monochrome_track(data: &Value, id: &str) -> Option<Track> {
    let title = trimmed(data.get("title")).or_else(|| trimmed(data.get("name")))?;
    let artists: Vec<String> = data
        .get("artistNames")
        .and_then(Value::as_array)
        .map(|names| {
            names
                .iter()
                .filter_map(|n| trimmed(Some(n)))
                .collect::<Vec<_>>()
        })
        .filter(|names| !names.is_empty())
        .unwrap_or_else(|| {
            data.get("artists")
                .and_then(Value::as_array)
                .map(|items| {
                    items
                        .iter()
                        .filter_map(|a| {
                            trimmed(a.get("name")).or_else(|| trimmed(a.get("displayName")))
                        })
                        .collect()
                })
                .unwrap_or_default()
        });
    let artist = if artists.is_empty() {
        trimmed(data.get("artist")).unwrap_or_else(|| "Unknown Artist".to_string())
    } else {
        artists.join(", ")
    };
    let album = trimmed(data.get("albumTitle"))
        .or_else(|| data.pointer("/album/title").and_then(|v| trimmed(Some(v))))
        .or_else(|| trimmed(data.get("releaseTitle")))
        .unwrap_or_default();
    let duration_ms = data
        .get("duration")
        .or_else(|| data.get("durationMs"))
        .and_then(|v| v.as_u64().or_else(|| v.as_str().and_then(|s| s.parse().ok())))
        .unwrap_or(0)
        .min(u32::MAX as u64) as u32;
    let thumbnail = trimmed(data.get("artwork"))
        .or_else(|| trimmed(data.get("image")))
        .or_else(|| trimmed(data.get("cover")));
    Some(Track {
        id: format!("monochrome:{id}"),
        title,
        artist,
        album,
        duration_ms,
        thumbnail,
        color: None,
        source: TrackSource::Monochrome,
        stream_url: None,
    })
}

/// Fetch metadata for one track id. Returns `None` for local ids, empty ids,
/// unsupported providers, or when the public page has no usable data.
pub fn resolve_metadata(client: &Client, track_id: &str) -> Option<Track> {
    if track_id.starts_with("spotify:") {
        let raw = track_id.strip_prefix("spotify:")?.trim();
        if raw.is_empty() {
            return None;
        }
        let html = client
            .get(format!("https://open.spotify.com/embed/track/{raw}"))
            .header("User-Agent", UA)
            .header("Accept-Language", "en-US,en;q=0.9")
            .send()
            .ok()?
            .error_for_status()
            .ok()?
            .text()
            .ok()?;
        let mut track = parse_spotify_embed(&html)?;
        track.id = format!("spotify:{raw}");
        Some(track)
    } else if track_id.starts_with("ytmusic:") || track_id.starts_with("youtube_music:") {
        let raw = track_id
            .strip_prefix("ytmusic:")
            .or_else(|| track_id.strip_prefix("youtube_music:"))?
            .trim();
        if raw.is_empty() {
            return None;
        }
        let html = client
            .get(format!("https://www.youtube.com/watch?v={raw}"))
            .header("User-Agent", UA)
            .header("Accept-Language", "en-US,en;q=0.9")
            .send()
            .ok()?
            .error_for_status()
            .ok()?
            .text()
            .ok()?;
        parse_youtube_watch(&html, raw).map(|mut track| {
            track.id = track_id.to_string();
            track
        })
    } else if track_id.starts_with("monochrome:") {
        let raw = track_id.strip_prefix("monochrome:")?.trim();
        if raw.is_empty() {
            return None;
        }
        let data: Value = client
            .get(format!("https://apiv2.monochrome.st/catalog/tracks/{raw}"))
            .header("User-Agent", UA)
            .send()
            .ok()?
            .error_for_status()
            .ok()?
            .json()
            .ok()?;
        parse_monochrome_track(&data, raw).map(|mut track| {
            track.id = track_id.to_string();
            track
        })
    } else {
        None
    }
}

/// Backfill orphan play-history tracks and cached tracks missing metadata. The
/// work is guarded so a startup warm-up and a stats request never duplicate
/// network calls; failures are remembered for a few hours.
pub fn hydrate_database(db: &Database) -> usize {
    static HYDRATE_LOCK: Mutex<()> = Mutex::new(());
    let _guard = HYDRATE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let now = now_secs();
    let epoch = RESET_EPOCH.load(Ordering::SeqCst);
    let mut jobs: Vec<String> = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();

    if let Ok(orphans) = db.missing_history_track_ids() {
        for (id, _) in orphans {
            if seen.insert(id.clone()) {
                jobs.push(id);
            }
        }
    }
    if let Ok(tracks) = db.tracks_needing_metadata(MAX_JOBS as u32) {
        for track in tracks {
            if seen.insert(track.id.clone()) {
                jobs.push(track.id);
            }
        }
    }

    let jobs: Vec<String> = jobs
        .into_iter()
        .filter(|id| {
            if id.starts_with("local:") {
                return false;
            }
            let key = format!("meta_fail:{id}");
            match db
                .get_sync_state(&key)
                .ok()
                .flatten()
                .and_then(|v| v.parse::<i64>().ok())
            {
                Some(at) => now - at >= FAILURE_TTL_SECS,
                None => true,
            }
        })
        .take(MAX_JOBS)
        .collect();
    if jobs.is_empty() {
        return 0;
    }

    let client = match Client::builder()
        .connect_timeout(Duration::from_secs(4))
        .timeout(Duration::from_secs(7))
        .build()
    {
        Ok(c) => c,
        Err(_) => return 0,
    };
    let workers = 12.min(jobs.len()).max(1);
    let next = AtomicUsize::new(0);
    let results: Mutex<Vec<(String, Option<Track>)>> = Mutex::new(Vec::new());
    std::thread::scope(|scope| {
        let client = &client;
        for _ in 0..workers {
            scope.spawn(|| loop {
                let index = next.fetch_add(1, Ordering::Relaxed);
                let Some(id) = jobs.get(index) else {
                    break;
                };
                let track = resolve_metadata(client, id);
                if let Ok(mut guard) = results.lock() {
                    guard.push((id.clone(), track));
                }
            });
        }
    });

    let mut resolved = 0usize;
    let items = results.into_inner().unwrap_or_default();
    for (id, track) in items {
        let _guard = WRITE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        if RESET_EPOCH.load(Ordering::SeqCst) != epoch {
            break;
        }
        if let Some(track) = track {
            if db.insert_track(&track).is_ok() {
                resolved += 1;
                let _ = db.set_sync_state(&format!("meta_fail:{id}"), "");
            }
        } else if db.get_sync_state(&format!("meta_fail:{id}")).is_ok() {
            let _ = db.set_sync_state(&format!("meta_fail:{id}"), &now.to_string());
        }
    }
    resolved
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn spotify_embed_parses_title_artist_duration_and_art() {
        let html = r#"<html><script id="__NEXT_DATA__" type="application/json">{"props":{"pageProps":{"state":{"data":{"entity":{"name":"Track Name","duration":200040,"artists":[{"name":"Artist One"},{"name":"Artist Two"}],"visualIdentity":{"image":[{"url":"https://img/small","maxWidth":64},{"url":"https://img/big","maxWidth":640}]}}}}}}}</script></html>"#;
        let track = parse_spotify_embed(html).expect("parsed");
        assert_eq!(track.title, "Track Name");
        assert_eq!(track.artist, "Artist One, Artist Two");
        assert_eq!(track.duration_ms, 200040);
        assert_eq!(track.thumbnail.as_deref(), Some("https://img/big"));
    }

    #[test]
    fn youtube_watch_parses_title_channel_and_length() {
        let html = r#"<html><title>Song Name &amp; More - YouTube</title>"lengthSeconds":"213","author":"Artist - Topic"</html>"#;
        let track = parse_youtube_watch(html, "abc123").expect("parsed");
        assert_eq!(track.id, "ytmusic:abc123");
        assert_eq!(track.title, "Song Name & More");
        assert_eq!(track.artist, "Artist");
        assert_eq!(track.duration_ms, 213000);
    }

    #[test]
    fn monochrome_catalog_parses_track_metadata() {
        let data: Value = serde_json::from_str(
            r#"{"title":"embers","artistNames":["Dead Butterflies"],"albumTitle":"that feeling","duration":430099,"artwork":"https://art/cover.jpg"}"#,
        )
        .unwrap();
        let track = parse_monochrome_track(&data, "x:abc").expect("parsed");
        assert_eq!(track.id, "monochrome:x:abc");
        assert_eq!(track.artist, "Dead Butterflies");
        assert_eq!(track.duration_ms, 430099);
        assert_eq!(track.thumbnail.as_deref(), Some("https://art/cover.jpg"));
    }
}
