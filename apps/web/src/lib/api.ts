// Tauri API bridge for Divine. Every wrapper maps to a real command in
// src-tauri/src/commands.rs and mirrors the serialized Rust DTOs.

import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

export type TrackSource = "local" | "spotify" | "youtube_music";

export interface DivineTrack {
  id: string;
  title: string;
  artist: string;
  album: string;
  duration_ms: number;
  thumbnail: string | null;
  color: string | null;
  source: TrackSource;
  stream_url: string | null;
}

export interface DivinePlaylist {
  id: string;
  name: string;
  description: string | null;
  thumbnail: string | null;
  track_count: number;
  source: TrackSource;
  owner: string;
}

export interface DivineArtist {
  id: string;
  name: string;
  thumbnail: string | null;
  source: TrackSource;
}

export interface DivineAlbum {
  id: string;
  title: string;
  artist: string;
  year: number | null;
  thumbnail: string | null;
  source: TrackSource;
}

export interface PlaybackInfo {
  state: "playing" | "paused" | "stopped";
  track: DivineTrack | null;
  volume: number;
  position_ms: number;
}

export interface AuthStatus {
  google_connected: boolean;
  spotify_connected: boolean;
  youtube_account_name: string | null;
  youtube_account_thumbnail: string | null;
  spotify_account_name: string | null;
  spotify_account_thumbnail: string | null;
}

export interface SyncReport {
  success: boolean;
  spotify_tracks: number;
  spotify_playlists: number;
  youtube_music_tracks: number;
  youtube_music_playlists: number;
  error?: string | null;
}

export interface SyncState {
  status: string;
  last_sync: string | null;
  spotify_tracks: number;
  spotify_playlists: number;
  youtube_music_tracks: number;
  youtube_music_playlists: number;
}

export interface StorageInfo {
  bytes: number;
  track_count: number;
}

export interface DivineSettings {
  theme: string;
  bg_blur: string;
  reduced_motion: boolean;
  show_lyrics: boolean;
  show_mini_player: boolean;
  compact_mode: boolean;
  crossfade: number;
  gapless: boolean;
  normalize_volume: boolean;
  default_volume: number;
  auto_sync: boolean;
  import_playlists: boolean;
  download_quality: string;
  auto_download: boolean;
  last_sync: string | null;
}

// --- Settings ---

export function getSettings(): Promise<DivineSettings> {
  return invoke("get_settings");
}

export function setSetting(key: string, value: unknown): Promise<DivineSettings> {
  return invoke("set_setting", { payload: { key, value } });
}

export function resetSettings(): Promise<DivineSettings> {
  return invoke("reset_settings");
}

// --- Auth ---

export function getAuthStatus(): Promise<AuthStatus> {
  return invoke("get_auth_status");
}

export function completeGoogleLogin(
  cookies: string,
  visitorData?: string | null,
  dataSyncId?: string | null,
): Promise<AuthStatus> {
  return invoke("complete_google_login", {
    cookies,
    visitorData: visitorData ?? null,
    dataSyncId: dataSyncId ?? null,
  });
}

export function completeSpotifyLogin(spDc: string, spKey?: string | null): Promise<AuthStatus> {
  return invoke("complete_spotify_login", {
    spDc,
    spKey: spKey ?? null,
  });
}

export function logout(provider?: "google" | "spotify"): Promise<AuthStatus> {
  return invoke("logout", { provider: provider ?? null });
}

// --- Playback ---

export interface PlayTrackPayload {
  track_id: string;
  title: string;
  artist: string;
  album: string;
  duration_ms: number;
  thumbnail: string | null;
  source: TrackSource;
  stream_url?: string | null;
}

export function playTrack(track: Partial<DivineTrack>): Promise<PlaybackInfo> {
  const payload: PlayTrackPayload = {
    track_id: track.id ?? "",
    title: track.title ?? "",
    artist: track.artist ?? "",
    album: track.album ?? "",
    duration_ms: track.duration_ms ?? 0,
    thumbnail: track.thumbnail ?? null,
    source: track.source ?? "youtube_music",
    stream_url: track.stream_url ?? null,
  };
  return invoke("play_track", { payload });
}

export function pauseTrack(): Promise<PlaybackInfo> {
  return invoke("pause_track");
}

export function resumeTrack(): Promise<PlaybackInfo> {
  return invoke("resume_track");
}

export function stopTrack(): Promise<PlaybackInfo> {
  return invoke("stop_track");
}

export function getPlaybackState(): Promise<PlaybackInfo> {
  return invoke("get_playback_state");
}

export function setVolume(volume: number): Promise<void> {
  return invoke("set_volume", { volume });
}

export function seek(ms: number): Promise<void> {
  return invoke("seek", { ms });
}

// --- Library / Search ---

export function searchTracks(query: string, limit = 50): Promise<DivineTrack[]> {
  return invoke("search_tracks", { query, limit });
}

export function getLibrary(): Promise<DivineTrack[]> {
  return invoke("get_library");
}

export function getPlaylists(): Promise<DivinePlaylist[]> {
  return invoke("get_playlists");
}

export function browse(): Promise<DivineTrack[]> {
  return invoke("browse");
}

export function getPlaylistTracks(playlistId: string): Promise<DivineTrack[]> {
  return invoke("get_playlist_tracks", { playlistId });
}

export function importPlaylist(playlistId: string): Promise<DivinePlaylist> {
  return invoke("import_playlist", { playlistId });
}

export function getArtists(): Promise<DivineArtist[]> {
  return invoke("get_artists");
}

export function getAlbums(): Promise<DivineAlbum[]> {
  return invoke("get_albums");
}

export function getRecentTracks(): Promise<DivineTrack[]> {
  return invoke("get_recent_tracks");
}

export function getLikedTracks(): Promise<string[]> {
  return invoke("get_liked_tracks");
}

export function setLiked(trackId: string, liked: boolean): Promise<void> {
  return invoke("set_liked", { trackId, liked });
}

// --- Sync & storage ---

export function syncProviders(): Promise<SyncReport> {
  return invoke("sync_providers");
}

export function getSyncState(): Promise<SyncState> {
  return invoke("get_sync_state");
}

export function getStorageInfo(): Promise<StorageInfo> {
  return invoke("get_storage_info");
}

export function clearCache(): Promise<StorageInfo> {
  return invoke("clear_cache");
}

// --- Playback state listener ---

export type PlaybackStateListener = (state: PlaybackInfo) => void;

export function onPlaybackState(listener: PlaybackStateListener) {
  return listen<PlaybackInfo>("playback-state-changed", (event) => {
    listener(event.payload);
  });
}
