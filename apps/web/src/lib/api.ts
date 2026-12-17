//! Tauri API bridge for Divine.
//! Wraps `invoke` calls to Rust commands with typed payloads.

import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { Track, Playlist, PlaybackState } from "../../crates-divine-core-types";

// --- Types mirrored from Rust divine-core ---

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

export interface PlaybackInfo {
  state: "playing" | "paused" | "stopped";
  track: DivineTrack | null;
  volume: number;
  position_ms: number;
}

export interface SettingPayload {
  key: string;
  value: unknown;
}

export interface SyncReport {
  success: boolean;
  spotify_tracks: number;
  spotify_playlists: number;
  youtube_music_tracks: number;
  youtube_music_playlists: number;
}

// --- Settings ---

export async function getSettings(): Promise<any> {
  return invoke("get_settings");
}

export async function setSetting(key: string, value: unknown): Promise<void> {
  return invoke("set_setting", { payload: { key, value } as SettingPayload });
}

// --- Playback ---

export async function playTrack(track: Partial<DivineTrack>): Promise<void> {
  return invoke("play_track", {
    payload: {
      track_id: track.id ?? "",
      title: track.title ?? "",
      artist: track.artist ?? "",
      album: track.album ?? "",
      duration_ms: track.duration_ms ?? 0,
      thumbnail: track.thumbnail ?? null,
      source: track.source ?? "local",
    },
  });
}

export async function pauseTrack(): Promise<void> {
  return invoke("pause_track");
}

export async function resumeTrack(): Promise<void> {
  return invoke("resume_track");
}

export async function stopTrack(): Promise<void> {
  return invoke("stop_track");
}

export async function getPlaybackState(): Promise<PlaybackInfo> {
  return invoke("get_playback_state");
}

export async function setVolume(volume: number): Promise<void> {
  return invoke("set_volume", { volume });
}

export async function seek(ms: number): Promise<void> {
  return invoke("seek", { ms });
}

// --- Library / Search ---

export async function searchTracks(query: string, limit = 50): Promise<DivineTrack[]> {
  return invoke("search_tracks", { query, limit });
}

export async function getLibrary(): Promise<DivineTrack[]> {
  return invoke("get_library");
}

export async function getPlaylists(): Promise<DivinePlaylist[]> {
  return invoke("get_playlists");
}

export async function browse(): Promise<DivineTrack[]> {
  return invoke("browse");
}

// --- Providers ---

export async function connectSpotify(clientId: string): Promise<void> {
  return invoke("connect_spotify", { client_id: clientId });
}

export async function connectYouTubeMusic(cookies: string): Promise<void> {
  return invoke("connect_youtube_music", { cookies });
}

export async function importPlaylist(playlistId: string): Promise<DivinePlaylist> {
  return invoke("import_playlist", { playlist_id: playlistId });
}

export async function syncProviders(): Promise<string> {
  return invoke("sync_providers");
}

export async function getSyncState(): Promise<string> {
  return invoke("get_sync_state");
}

// --- Playback state listener ---

export type PlaybackStateListener = (state: PlaybackInfo) => void;

export function onPlaybackState(listener: PlaybackStateListener) {
  return listen<PlaybackInfo>("playback-state-changed", (event) => {
    listener(event.payload);
  });
}
