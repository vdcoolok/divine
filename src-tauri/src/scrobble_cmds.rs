//! Scrobbling clients (Last.fm, ListenBrainz, Resonance) backed by the durable outbox.

use divine_core::scrobble::{
    is_scrobble_eligible, primary_artist, resonance_threshold_met, ScrobbleEntry, ScrobbleOutbox,
    PROVIDER_LASTFM, PROVIDER_LISTENBRAINZ, PROVIDER_RESONANCE,
};
use divine_core::settings::{Settings, SettingsState};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::sync::Arc;
use std::time::Duration;
use tauri::State;

pub const USER_AGENT: &str = "Divine";

pub struct ScrobbleState {
    pub outbox: Arc<ScrobbleOutbox>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ProviderResult {
    pub provider: String,
    pub ok: bool,
    pub status: i32,
    pub detail: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct ScrobbleReport {
    pub eligible: bool,
    pub queued: bool,
    pub results: Vec<ProviderResult>,
}

#[derive(Debug, Deserialize)]
pub struct ScrobbleTrackPayload {
    pub artist: String,
    pub title: String,
    #[serde(default)]
    pub album: String,
    pub duration_sec: Option<f64>,
    pub position_sec: f64,
    #[serde(default)]
    pub played_at: Option<i64>,
}

fn client() -> reqwest::blocking::Client {
    reqwest::blocking::Client::builder()
        .timeout(Duration::from_secs(10))
        .user_agent(USER_AGENT)
        .build()
        .unwrap_or_else(|_| reqwest::blocking::Client::new())
}

fn md5_hex(input: &str) -> String {
    format!("{:x}", md5::compute(input.as_bytes()))
}

pub fn lastfm_signature(params: &BTreeMap<String, String>, secret: &str) -> String {
    let mut joined = String::new();
    for (key, value) in params {
        joined.push_str(key);
        joined.push_str(value);
    }
    joined.push_str(secret);
    md5_hex(&joined)
}

fn lastfm_call(
    endpoint: &str,
    params: &BTreeMap<String, String>,
    secret: &str,
) -> Result<i32, String> {
    let signature = lastfm_signature(params, secret);
    let mut form: Vec<(String, String)> = params
        .iter()
        .map(|(k, v)| (k.clone(), v.clone()))
        .collect();
    form.push(("api_sig".to_string(), signature));
    form.push(("format".to_string(), "json".to_string()));
    let response = client()
        .post(endpoint)
        .form(&form)
        .send()
        .map_err(|e| e.to_string())?;
    Ok(response.status().as_u16() as i32)
}

fn encode_segment(value: &str) -> String {
    let mut out = String::new();
    for byte in value.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(byte as char);
            }
            _ => out.push_str(&format!("%{byte:02X}")),
        }
    }
    out
}

pub fn normalize_resonance_server(raw: &str) -> Option<String> {
    let trimmed = raw.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        return None;
    }
    let candidate = if trimmed.contains("://") {
        trimmed.to_string()
    } else {
        format!("https://{trimmed}")
    };
    let (scheme, rest) = candidate.split_once("://")?;
    let scheme = scheme.to_lowercase();
    if scheme != "http" && scheme != "https" {
        return None;
    }
    if rest.is_empty() || rest.contains(' ') || rest.contains('/') {
        return None;
    }
    Some(format!("{scheme}://{rest}").chars().take(500).collect())
}

fn lastfm_now_playing(settings: &Settings, artist: &str, title: &str, album: &str) -> ProviderResult {
    let mut params = BTreeMap::new();
    params.insert("method".to_string(), "track.updateNowPlaying".to_string());
    params.insert("api_key".to_string(), settings.lastfm_api_key.clone());
    params.insert("sk".to_string(), settings.lastfm_session_key.clone());
    params.insert("artist".to_string(), artist.to_string());
    params.insert("track".to_string(), title.to_string());
    if !album.trim().is_empty() {
        params.insert("album".to_string(), album.to_string());
    }
    match lastfm_call(&settings.lastfm_endpoint, &params, &settings.lastfm_api_secret) {
        Ok(status) => ProviderResult {
            provider: PROVIDER_LASTFM.to_string(),
            ok: (200..300).contains(&status),
            status,
            detail: "now playing".to_string(),
        },
        Err(detail) => ProviderResult {
            provider: PROVIDER_LASTFM.to_string(),
            ok: false,
            status: -1,
            detail,
        },
    }
}

fn lastfm_scrobble(
    settings: &Settings,
    artist: &str,
    title: &str,
    album: &str,
    timestamp: i64,
) -> ProviderResult {
    let mut params = BTreeMap::new();
    params.insert("method".to_string(), "track.scrobble".to_string());
    params.insert("api_key".to_string(), settings.lastfm_api_key.clone());
    params.insert("sk".to_string(), settings.lastfm_session_key.clone());
    params.insert("artist[0]".to_string(), artist.to_string());
    params.insert("track[0]".to_string(), title.to_string());
    params.insert("timestamp[0]".to_string(), timestamp.to_string());
    if !album.trim().is_empty() {
        params.insert("album[0]".to_string(), album.to_string());
    }
    match lastfm_call(&settings.lastfm_endpoint, &params, &settings.lastfm_api_secret) {
        Ok(status) => ProviderResult {
            provider: PROVIDER_LASTFM.to_string(),
            ok: (200..300).contains(&status),
            status,
            detail: "scrobble".to_string(),
        },
        Err(detail) => ProviderResult {
            provider: PROVIDER_LASTFM.to_string(),
            ok: false,
            status: -1,
            detail,
        },
    }
}

fn listenbrainz_now_playing(
    token: &str,
    artist: &str,
    title: &str,
    album: &str,
    duration_ms: i64,
) -> ProviderResult {
    let mut metadata = serde_json::json!({
        "artist_name": artist,
        "track_name": title,
        "additional_info": {
            "media_player": USER_AGENT,
            "submission_client": USER_AGENT,
        }
    });
    if !album.trim().is_empty() {
        metadata["release_name"] = serde_json::json!(album);
    }
    if duration_ms > 0 {
        metadata["additional_info"]["duration_ms"] = serde_json::json!(duration_ms);
    }
    let body = serde_json::json!({
        "listen_type": "playing_now",
        "payload": [{ "track_metadata": metadata }]
    });
    match client()
        .post("https://api.listenbrainz.org/1/submit-listens")
        .header("Authorization", format!("Token {token}"))
        .json(&body)
        .send()
    {
        Ok(resp) => ProviderResult {
            provider: PROVIDER_LISTENBRAINZ.to_string(),
            ok: resp.status().is_success(),
            status: resp.status().as_u16() as i32,
            detail: "now playing".to_string(),
        },
        Err(e) => ProviderResult {
            provider: PROVIDER_LISTENBRAINZ.to_string(),
            ok: false,
            status: -1,
            detail: e.to_string(),
        },
    }
}

fn listenbrainz_scrobble(
    token: &str,
    artist: &str,
    title: &str,
    album: &str,
    duration_ms: i64,
    played_at: i64,
) -> ProviderResult {
    let mut metadata = serde_json::json!({
        "artist_name": artist,
        "track_name": title,
        "additional_info": {
            "media_player": USER_AGENT,
            "submission_client": USER_AGENT,
        }
    });
    if !album.trim().is_empty() {
        metadata["release_name"] = serde_json::json!(album);
    }
    if duration_ms > 0 {
        metadata["additional_info"]["duration_ms"] = serde_json::json!(duration_ms);
    }
    let body = serde_json::json!({
        "listen_type": "single",
        "payload": [{ "listened_at": played_at, "track_metadata": metadata }]
    });
    match client()
        .post("https://api.listenbrainz.org/1/submit-listens")
        .header("Authorization", format!("Token {token}"))
        .json(&body)
        .send()
    {
        Ok(resp) => ProviderResult {
            provider: PROVIDER_LISTENBRAINZ.to_string(),
            ok: resp.status().is_success(),
            status: resp.status().as_u16() as i32,
            detail: "scrobble".to_string(),
        },
        Err(e) => ProviderResult {
            provider: PROVIDER_LISTENBRAINZ.to_string(),
            ok: false,
            status: -1,
            detail: e.to_string(),
        },
    }
}

fn resonance_now_playing(
    server: &str,
    username: &str,
    api_key: &str,
    artist: &str,
    title: &str,
    album: &str,
    remaining_sec: i64,
) -> ProviderResult {
    let Some(base) = normalize_resonance_server(server) else {
        return ProviderResult {
            provider: PROVIDER_RESONANCE.to_string(),
            ok: false,
            status: -1,
            detail: "invalid server".to_string(),
        };
    };
    let url = format!(
        "{base}/api/v1/users/{}/nowplaying",
        encode_segment(username.trim())
    );
    let mut body = serde_json::json!({
        "artist": artist,
        "track": title,
        "expires_in": remaining_sec.clamp(1, 86_400),
    });
    if !album.trim().is_empty() {
        body["album"] = serde_json::json!(album);
    }
    match client()
        .post(url)
        .header("Authorization", format!("Bearer {api_key}"))
        .json(&body)
        .send()
    {
        Ok(resp) => ProviderResult {
            provider: PROVIDER_RESONANCE.to_string(),
            ok: resp.status().is_success(),
            status: resp.status().as_u16() as i32,
            detail: "now playing".to_string(),
        },
        Err(e) => ProviderResult {
            provider: PROVIDER_RESONANCE.to_string(),
            ok: false,
            status: -1,
            detail: e.to_string(),
        },
    }
}

fn resonance_scrobble(
    server: &str,
    username: &str,
    api_key: &str,
    artist: &str,
    title: &str,
    album: &str,
    duration_ms: i64,
    played_at: i64,
) -> ProviderResult {
    let Some(base) = normalize_resonance_server(server) else {
        return ProviderResult {
            provider: PROVIDER_RESONANCE.to_string(),
            ok: false,
            status: -1,
            detail: "invalid server".to_string(),
        };
    };
    let url = format!(
        "{base}/api/v1/users/{}/listens",
        encode_segment(username.trim())
    );
    let mut body = serde_json::json!({
        "artist": artist,
        "track": title,
        "listened_at": played_at,
    });
    if !album.trim().is_empty() {
        body["album"] = serde_json::json!(album);
    }
    if duration_ms > 0 {
        body["duration_ms"] = serde_json::json!(duration_ms);
    }
    match client()
        .post(url)
        .header("Authorization", format!("Bearer {api_key}"))
        .json(&body)
        .send()
    {
        Ok(resp) => ProviderResult {
            provider: PROVIDER_RESONANCE.to_string(),
            ok: resp.status().is_success(),
            status: resp.status().as_u16() as i32,
            detail: "scrobble".to_string(),
        },
        Err(e) => ProviderResult {
            provider: PROVIDER_RESONANCE.to_string(),
            ok: false,
            status: -1,
            detail: e.to_string(),
        },
    }
}

fn artist_for(artist: &str, primary_only: bool) -> String {
    if primary_only {
        primary_artist(artist).to_string()
    } else {
        artist.to_string()
    }
}

fn now_playing_calls(
    settings: &Settings,
    artist: &str,
    title: &str,
    album: &str,
    duration_sec: f64,
    position_sec: f64,
) -> Vec<ProviderResult> {
    let mut results = Vec::new();
    if settings.lastfm_enabled && settings.lastfm_now_playing && !settings.lastfm_session_key.is_empty() {
        let artist = artist_for(artist, settings.lastfm_primary_artist_only);
        results.push(lastfm_now_playing(settings, &artist, title, album));
    }
    if settings.listenbrainz_enabled && !settings.listenbrainz_token.is_empty() {
        let artist = artist_for(artist, settings.listenbrainz_primary_artist_only);
        let ms = (duration_sec.max(0.0) * 1000.0) as i64;
        results.push(listenbrainz_now_playing(
            &settings.listenbrainz_token,
            &artist,
            title,
            album,
            ms,
        ));
    }
    if settings.resonance_enabled
        && !settings.resonance_api_key.is_empty()
        && !settings.resonance_username.is_empty()
    {
        let artist = artist_for(artist, settings.resonance_primary_artist_only);
        let remaining = if duration_sec > 0.0 {
            (duration_sec - position_sec.max(0.0)) as i64
        } else {
            60
        };
        results.push(resonance_now_playing(
            &settings.resonance_server,
            &settings.resonance_username,
            &settings.resonance_api_key,
            &artist,
            title,
            album,
            remaining,
        ));
    }
    results
}

#[tauri::command]
pub fn get_scrobble_outbox(state: State<'_, ScrobbleState>) -> Vec<ScrobbleEntry> {
    state.outbox.entries()
}

#[tauri::command]
pub fn clear_scrobble_outbox(
    state: State<'_, ScrobbleState>,
    provider: Option<String>,
) -> Result<usize, String> {
    if let Some(provider) = provider {
        state.outbox.clear_provider(&provider)?;
    } else {
        for entry in state.outbox.entries() {
            state.outbox.remove(&entry.id)?;
        }
    }
    Ok(state.outbox.len())
}

#[tauri::command]
pub async fn scrobble_now_playing(
    settings: State<'_, SettingsState>,
    payload: ScrobbleTrackPayload,
) -> Result<Vec<ProviderResult>, String> {
    let snapshot = settings.get();
    let payload = OwnedTrackPayload::from(payload);
    tauri::async_runtime::spawn_blocking(move || {
        now_playing_calls(
            &snapshot,
            payload.artist.trim(),
            payload.title.trim(),
            payload.album.trim(),
            payload.duration_sec.unwrap_or(0.0),
            payload.position_sec,
        )
    })
    .await
    .map_err(|e| format!("scrobble task failed: {e}"))
}

struct OwnedTrackPayload {
    artist: String,
    title: String,
    album: String,
    duration_sec: Option<f64>,
    position_sec: f64,
    played_at: Option<i64>,
}

impl From<ScrobbleTrackPayload> for OwnedTrackPayload {
    fn from(p: ScrobbleTrackPayload) -> Self {
        Self {
            artist: p.artist,
            title: p.title,
            album: p.album,
            duration_sec: p.duration_sec,
            position_sec: p.position_sec,
            played_at: p.played_at,
        }
    }
}

#[tauri::command]
pub async fn scrobble_track(
    settings: State<'_, SettingsState>,
    scrobble: State<'_, ScrobbleState>,
    payload: ScrobbleTrackPayload,
) -> Result<ScrobbleReport, String> {
    let snapshot = settings.get();
    let outbox = scrobble.outbox.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let payload = OwnedTrackPayload::from(payload);
        let duration = payload.duration_sec.unwrap_or(0.0);
        let played_at = payload.played_at.unwrap_or_else(|| {
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_secs() as i64)
                .unwrap_or(0)
        });
        let eligible = is_scrobble_eligible(duration, snapshot.scrobble_min_duration_sec);
        if !eligible {
            return Ok(ScrobbleReport {
                eligible: false,
                queued: false,
                results: Vec::new(),
            });
        }
        let artist = payload.artist.trim();
        let title = payload.title.trim();
        let album = payload.album.trim();
        if artist.is_empty() || title.is_empty() {
            return Err("missing artist or title".to_string());
        }
        let mut results = Vec::new();
        let mut queued = false;
        let duration_ms = (duration.max(0.0) * 1000.0) as i64;

        if snapshot.lastfm_enabled && snapshot.lastfm_scrobble_enabled {
            let send_artist = artist_for(artist, snapshot.lastfm_primary_artist_only);
            let result = lastfm_scrobble(&snapshot, &send_artist, title, album, played_at);
            if !result.ok {
                outbox.enqueue(ScrobbleEntry::new(
                    PROVIDER_LASTFM,
                    &send_artist,
                    title,
                    album,
                    duration,
                    played_at,
                ))?;
                queued = true;
            }
            results.push(result);
        }
        if snapshot.listenbrainz_enabled && !snapshot.listenbrainz_token.is_empty() {
            let send_artist = artist_for(artist, snapshot.listenbrainz_primary_artist_only);
            let result = listenbrainz_scrobble(
                &snapshot.listenbrainz_token,
                &send_artist,
                title,
                album,
                duration_ms,
                played_at,
            );
            if !result.ok {
                outbox.enqueue(ScrobbleEntry::new(
                    PROVIDER_LISTENBRAINZ,
                    &send_artist,
                    title,
                    album,
                    duration,
                    played_at,
                ))?;
                queued = true;
            }
            results.push(result);
        }
        if snapshot.resonance_enabled
            && !snapshot.resonance_api_key.is_empty()
            && resonance_threshold_met(
                payload.position_sec,
                duration,
                snapshot.resonance_threshold_percent,
            )
        {
            let send_artist = artist_for(artist, snapshot.resonance_primary_artist_only);
            let result = resonance_scrobble(
                &snapshot.resonance_server,
                &snapshot.resonance_username,
                &snapshot.resonance_api_key,
                &send_artist,
                title,
                album,
                duration_ms,
                played_at,
            );
            if !result.ok {
                outbox.enqueue(ScrobbleEntry::new(
                    PROVIDER_RESONANCE,
                    &send_artist,
                    title,
                    album,
                    duration,
                    played_at,
                ))?;
                queued = true;
            }
            results.push(result);
        }
        Ok(ScrobbleReport {
            eligible: true,
            queued,
            results,
        })
    })
    .await
    .map_err(|e| format!("scrobble task failed: {e}"))?
}

#[tauri::command]
pub async fn flush_scrobble_outbox(
    settings: State<'_, SettingsState>,
    scrobble: State<'_, ScrobbleState>,
) -> Result<ScrobbleReport, String> {
    let snapshot = settings.get();
    let outbox = scrobble.outbox.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let mut results = Vec::new();
        let mut queued = false;
        for entry in outbox.entries() {
            let album = entry.album.as_str();
            let duration_ms = (entry.duration_sec.max(0.0) * 1000.0) as i64;
            let result = match entry.provider.as_str() {
                PROVIDER_LASTFM => {
                    if !snapshot.lastfm_enabled || !snapshot.lastfm_scrobble_enabled {
                        continue;
                    }
                    lastfm_scrobble(
                        &snapshot,
                        &entry.artist,
                        &entry.title,
                        album,
                        entry.played_at,
                    )
                }
                PROVIDER_LISTENBRAINZ => {
                    if !snapshot.listenbrainz_enabled || snapshot.listenbrainz_token.is_empty() {
                        continue;
                    }
                    listenbrainz_scrobble(
                        &snapshot.listenbrainz_token,
                        &entry.artist,
                        &entry.title,
                        album,
                        duration_ms,
                        entry.played_at,
                    )
                }
                PROVIDER_RESONANCE => {
                    if !snapshot.resonance_enabled || snapshot.resonance_api_key.is_empty() {
                        continue;
                    }
                    resonance_scrobble(
                        &snapshot.resonance_server,
                        &snapshot.resonance_username,
                        &snapshot.resonance_api_key,
                        &entry.artist,
                        &entry.title,
                        album,
                        duration_ms,
                        entry.played_at,
                    )
                }
                _ => continue,
            };
            if result.ok {
                outbox.remove(&entry.id)?;
            } else {
                outbox.mark_failed(&entry.id, &result.detail)?;
                queued = true;
            }
            results.push(result);
        }
        Ok(ScrobbleReport {
            eligible: true,
            queued,
            results,
        })
    })
    .await
    .map_err(|e| format!("scrobble task failed: {e}"))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lastfm_signature_is_sorted_and_lowercase_md5() {
        let mut params = BTreeMap::new();
        params.insert("method".to_string(), "track.scrobble".to_string());
        params.insert("api_key".to_string(), "abc".to_string());
        let sig = lastfm_signature(&params, "secret");
        let expected = md5_hex("api_keyabcmethodtrack.scrobblesecret");
        assert_eq!(sig, expected);
        assert_eq!(sig.len(), 32);
        assert_eq!(sig, sig.to_lowercase());
    }

    #[test]
    fn resonance_server_is_normalized_and_restricted_to_http() {
        assert_eq!(
            normalize_resonance_server("music.example.test/").as_deref(),
            Some("https://music.example.test")
        );
        assert_eq!(
            normalize_resonance_server("http://music.example.test:8080/").as_deref(),
            Some("http://music.example.test:8080")
        );
        assert_eq!(normalize_resonance_server(""), None);
        assert_eq!(normalize_resonance_server("ftp://example.test"), None);
        assert_eq!(normalize_resonance_server("http://example.test/path"), None);
    }

    #[test]
    fn encode_segment_escapes_reserved_characters() {
        assert_eq!(encode_segment("a b/c"), "a%20b%2Fc");
        assert_eq!(encode_segment("dada_1.0~"), "dada_1.0~");
    }
}
