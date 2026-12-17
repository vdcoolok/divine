//! Spotify provider using Web API + librespot for playback.

use crate::Provider;
use divine_core::models::{Track, Playlist, TrackSource};
use anyhow::Result;
use reqwest::blocking::Client;
use serde::Deserialize;
use urlencoding;

#[derive(Debug, Clone)]
pub struct Spotify {
    client_id: Option<String>,
    access_token: Option<String>,
    http: Client,
}

#[derive(Deserialize)]
struct SpotifyTrack {
    id: String,
    name: String,
    artists: Vec<SpotifyArtist>,
    album: SpotifyAlbum,
    duration_ms: u32,
}

#[derive(Deserialize)]
struct SpotifyArtist {
    id: String,
    name: String,
}

#[derive(Deserialize)]
struct SpotifyAlbum {
    id: String,
    name: String,
    images: Vec<SpotifyImage>,
}

#[derive(Deserialize)]
struct SpotifyImage {
    url: Option<String>,
}

#[derive(Deserialize)]
struct SpotifyPlaylist {
    id: String,
    name: String,
    description: Option<String>,
    images: Vec<SpotifyImage>,
    tracks: SpotifyPlaylistTracks,
    owner: SpotifyOwner,
}

#[derive(Deserialize)]
struct SpotifyPlaylistTracks {
    total: u32,
}

#[derive(Deserialize)]
struct SpotifyOwner {
    id: String,
    display_name: Option<String>,
}

impl Spotify {
    pub fn new(client_id: Option<String>, access_token: Option<String>) -> Self {
        Self {
            client_id,
            access_token,
            http: Client::new(),
        }
    }

    fn auth_headers(&self) -> Option<reqwest::header::HeaderMap> {
        let token = self.access_token.as_ref()?;
        let mut headers = reqwest::header::HeaderMap::new();
        headers.insert(
            reqwest::header::AUTHORIZATION,
            reqwest::header::HeaderValue::from_str(&format!("Bearer {}", token)).ok()?,
        );
        Some(headers)
    }

    fn map_track(&self, st: &SpotifyTrack) -> Track {
        Track {
            id: format!("spotify:{}", st.id),
            title: st.name.clone(),
            artist: st.artists.first().map(|a| a.name.clone()).unwrap_or_default(),
            album: st.album.name.clone(),
            duration_ms: st.duration_ms,
            thumbnail: st.album.images.first().and_then(|i| i.url.clone()),
            color: None,
            source: TrackSource::Spotify,
            stream_url: None,
        }
    }
}

impl Provider for Spotify {
    fn name(&self) -> &str {
        "Spotify"
    }

    fn source(&self) -> TrackSource {
        TrackSource::Spotify
    }

    fn browse(&self) -> Result<Vec<Track>> {
        // Browse featured playlists/tracks
        let headers = self.auth_headers().ok_or_else(|| anyhow::anyhow!("not authenticated"))?;
        let url = "https://api.spotify.com/v1/browse/featured-playlists?limit=10";
        let resp: serde_json::Value = self.http.get(url).headers(headers).send()?.error_for_status()?.json()?;
        let mut tracks = Vec::new();
        if let Some(playlists) = resp.get("playlists").and_then(|p| p.get("items")) {
            for item in playlists.as_array().unwrap_or(&Vec::new()) {
                let name = item.get("name").and_then(|n| n.as_str()).unwrap_or("").to_string();
                tracks.push(Track {
                    id: format!("spotify:playlist:{}", item.get("id").and_then(|i| i.as_str()).unwrap_or("")),
                    title: name,
                    artist: "Spotify".to_string(),
                    album: "Featured".to_string(),
                    duration_ms: 0,
                    thumbnail: item.get("images").and_then(|imgs| imgs.as_array().and_then(|arr| arr.first().and_then(|i| i.get("url").and_then(|u| u.as_str()).map(|s| s.to_string())))),
                    color: None,
                    source: TrackSource::Spotify,
                    stream_url: None,
                });
            }
        }
        Ok(tracks)
    }

    fn search(&self, query: &str, limit: u32) -> Result<Vec<Track>> {
        let headers = self.auth_headers().ok_or_else(|| anyhow::anyhow!("not authenticated"))?;
        let url = format!(
            "https://api.spotify.com/v1/search?q={}&type=track&limit={}",
            urlencoding::encode(query),
            limit
        );
        let resp: serde_json::Value = self.http.get(&url).headers(headers).send()?.error_for_status()?.json()?;
        let mut tracks = Vec::new();
        if let Some(items) = resp.get("tracks").and_then(|t| t.get("items")) {
            for item in items.as_array().unwrap_or(&Vec::new()) {
                let id = item.get("id").and_then(|i| i.as_str()).unwrap_or("").to_string();
                let name = item.get("name").and_then(|n| n.as_str()).unwrap_or("").to_string();
                let artist = item.get("artists").and_then(|a| a.as_array().and_then(|arr| arr.first().and_then(|a| a.get("name").and_then(|n| n.as_str())))).unwrap_or("").to_string();
                let album = item.get("album").and_then(|a| a.get("name").and_then(|n| n.as_str())).unwrap_or("").to_string();
                let duration_ms = item.get("duration_ms").and_then(|d| d.as_u64()).unwrap_or(0) as u32;
                let thumbnail = item.get("album").and_then(|a| a.get("images")).and_then(|imgs| imgs.as_array().and_then(|arr| arr.first().and_then(|i| i.get("url").and_then(|u| u.as_str()).map(|s| s.to_string()))));
                tracks.push(Track {
                    id: format!("spotify:{}", id),
                    title: name,
                    artist,
                    album,
                    duration_ms,
                    thumbnail,
                    color: None,
                    source: TrackSource::Spotify,
                    stream_url: None,
                });
            }
        }
        Ok(tracks)
    }

    fn get_track_url(&self, track_id: &str) -> Result<String> {
        // librespot handles playback; Web API doesn't return stream URLs
        Ok(format!("spotify:track:{}", track_id))
    }

    fn get_library(&self) -> Result<Vec<Track>> {
        let headers = self.auth_headers().ok_or_else(|| anyhow::anyhow!("not authenticated"))?;
        let url = "https://api.spotify.com/v1/me/tracks?limit=50";
        let resp: serde_json::Value = self.http.get(url).headers(headers).send()?.error_for_status()?.json()?;
        let mut tracks = Vec::new();
        if let Some(items) = resp.get("items") {
            for item in items.as_array().unwrap_or(&Vec::new()) {
                if let Some(track) = item.get("track") {
                    let id = track.get("id").and_then(|i| i.as_str()).unwrap_or("").to_string();
                    let name = track.get("name").and_then(|n| n.as_str()).unwrap_or("").to_string();
                    let artist = track.get("artists").and_then(|a| a.as_array().and_then(|arr| arr.first().and_then(|a| a.get("name").and_then(|n| n.as_str())))).unwrap_or("").to_string();
                    let album = track.get("album").and_then(|a| a.get("name").and_then(|n| n.as_str())).unwrap_or("").to_string();
                    let duration_ms = track.get("duration_ms").and_then(|d| d.as_u64()).unwrap_or(0) as u32;
                    let thumbnail = track.get("album").and_then(|a| a.get("images")).and_then(|imgs| imgs.as_array().and_then(|arr| arr.first().and_then(|i| i.get("url").and_then(|u| u.as_str()).map(|s| s.to_string()))));
                    tracks.push(Track {
                        id: format!("spotify:{}", id),
                        title: name,
                        artist,
                        album,
                        duration_ms,
                        thumbnail,
                        color: None,
                        source: TrackSource::Spotify,
                        stream_url: None,
                    });
                }
            }
        }
        Ok(tracks)
    }

    fn get_playlists(&self) -> Result<Vec<Playlist>> {
        let headers = self.auth_headers().ok_or_else(|| anyhow::anyhow!("not authenticated"))?;
        let url = "https://api.spotify.com/v1/me/playlists?limit=50";
        let resp: serde_json::Value = self.http.get(url).headers(headers).send()?.error_for_status()?.json()?;
        let mut playlists = Vec::new();
        if let Some(items) = resp.get("items") {
            for item in items.as_array().unwrap_or(&Vec::new()) {
                let id = item.get("id").and_then(|i| i.as_str()).unwrap_or("").to_string();
                let name = item.get("name").and_then(|n| n.as_str()).unwrap_or("").to_string();
                let description = item.get("description").and_then(|d| d.as_str()).map(|s| s.to_string());
                let thumbnail = item.get("images").and_then(|imgs| imgs.as_array().and_then(|arr| arr.first().and_then(|i| i.get("url").and_then(|u| u.as_str()).map(|s| s.to_string()))));
                let track_count = item.get("tracks").and_then(|t| t.get("total").and_then(|t| t.as_u64())).unwrap_or(0) as u32;
                let owner = item.get("owner").and_then(|o| o.get("id").and_then(|i| i.as_str())).unwrap_or("").to_string();
                playlists.push(Playlist {
                    id,
                    name,
                    description,
                    thumbnail,
                    track_count,
                    source: TrackSource::Spotify,
                    owner,
                });
            }
        }
        Ok(playlists)
    }

    fn import_playlist(&self, playlist_id: &str) -> Result<Playlist> {
        // Fetch playlist details and import into local library
        let headers = self.auth_headers().ok_or_else(|| anyhow::anyhow!("not authenticated"))?;
        let url = format!("https://api.spotify.com/v1/playlists/{}", playlist_id);
        let resp: SpotifyPlaylist = self.http.get(&url).headers(headers).send()?.error_for_status()?.json()?;
        let playlist = Playlist {
            id: format!("spotify:{}", resp.id),
            name: resp.name,
            description: resp.description,
            thumbnail: resp.images.first().and_then(|i| i.url.clone()),
            track_count: resp.tracks.total,
            source: TrackSource::Spotify,
            owner: resp.owner.id,
        };
        Ok(playlist)
    }
}
