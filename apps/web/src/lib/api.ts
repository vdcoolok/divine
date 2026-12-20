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
  archived?: boolean;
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
  youtube_account_email: string | null;
  youtube_account_channel_handle: string | null;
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
  download_bytes: number;
  download_count: number;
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
  offline_display: string;
  last_sync: string | null;
}

export type DownloadStatus = "queued" | "downloading" | "paused" | "completed" | "failed" | "cancelled";
export type OfflineDisplayMode = "badges" | "subtle" | "hidden";

export interface DownloadEntry {
  track_id: string;
  title: string;
  artist: string;
  album: string;
  duration_ms: number;
  thumbnail: string | null;
  source: TrackSource;
  quality: string;
  file_name: string;
  downloaded: number;
  total: number;
  status: DownloadStatus;
  error: string | null;
  created_at: number;
}

export interface DownloadProgress {
  track_id: string;
  status: DownloadStatus;
  downloaded: number;
  total: number;
  error: string | null;
}

// --- Settings ---

function announceSettingsChanged(settings: DivineSettings | null | undefined): void {
  if (typeof window !== "undefined" && settings) {
    window.dispatchEvent(new CustomEvent("divine:settings-changed", { detail: settings }));
  }
}

export async function getSettings(): Promise<DivineSettings> {
  const settings = await invoke<DivineSettings>("get_settings");
  announceSettingsChanged(settings);
  return settings;
}

export async function setSetting(key: string, value: unknown): Promise<DivineSettings> {
  const next = await invoke<DivineSettings>("set_setting", { payload: { key, value } });
  announceSettingsChanged(next);
  return next;
}

export async function resetSettings(): Promise<DivineSettings> {
  const next = await invoke<DivineSettings>("reset_settings");
  announceSettingsChanged(next);
  return next;
}

// --- Auth ---

export function getAuthStatus(): Promise<AuthStatus> {
  return invoke("get_auth_status");
}

export interface GoogleLoginPayload {
  cookie: string;
  visitorData?: string | null;
  dataSyncId?: string | null;
}

export function completeGoogleLogin(payload: GoogleLoginPayload): Promise<AuthStatus> {
  return invoke("complete_google_login", {
    cookie: payload.cookie,
    visitorData: payload.visitorData ?? null,
    dataSyncId: payload.dataSyncId ?? null,
  });
}

export function completeSpotifyLogin(spDc: string, spKey?: string | null): Promise<AuthStatus> {
  return invoke("complete_spotify_login", {
    spDc,
    spKey: spKey ?? null,
  });
}

export type ProviderAuthPayload =
  | { provider: "google"; cookie: string; visitorData?: string | null; dataSyncId?: string | null }
  | { provider: "spotify"; spDc: string; spKey?: string | null };

interface ProviderLoginPoll {
  payload: ProviderAuthPayload | null;
  done: boolean;
}

export async function startProviderSignIn(provider: "google" | "spotify"): Promise<void> {
  await invoke("open_provider_login", { provider });
  for (;;) {
    await new Promise((resolve) => setTimeout(resolve, 700));
    const result = await invoke<ProviderLoginPoll>("poll_provider_login", { provider });
    if (result.payload) {
      const handler = (window as any).__divineAuth;
      if (typeof handler === "function") await handler(result.payload);
      return;
    }
    if (result.done) return;
  }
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

function trackPlayPayload(track: Partial<DivineTrack>): PlayTrackPayload {
  return {
    track_id: track.id ?? "",
    title: track.title ?? "",
    artist: track.artist ?? "",
    album: track.album ?? "",
    duration_ms: track.duration_ms ?? 0,
    thumbnail: track.thumbnail ?? null,
    source: track.source ?? "youtube_music",
    stream_url: track.stream_url ?? null,
  };
}

export function playTrack(track: Partial<DivineTrack>): Promise<PlaybackInfo> {
  return invoke("play_track", { payload: trackPlayPayload(track) });
}

export function prefetchTrackStream(track: Partial<DivineTrack>): Promise<string | null> {
  return invoke("prefetch_track_stream", { payload: trackPlayPayload(track) });
}

// --- Offline downloads ---

export function getDownloads(): Promise<DownloadEntry[]> {
  return invoke("get_downloads");
}

export function queueDownloads(
  tracks: Partial<DivineTrack>[],
  quality?: string | null,
): Promise<string[]> {
  return invoke("queue_downloads", {
    payload: {
      tracks: tracks.map(trackPlayPayload),
      quality: quality ?? null,
    },
  });
}

export function pauseDownload(trackId: string): Promise<boolean> {
  return invoke("pause_download", { trackId });
}

export function resumeDownload(trackId: string): Promise<boolean> {
  return invoke("resume_download", { trackId });
}

export function pauseAllDownloads(): Promise<number> {
  return invoke("pause_all_downloads");
}

export function resumeAllDownloads(): Promise<number> {
  return invoke("resume_all_downloads");
}

export function stopAllDownloads(): Promise<number> {
  return invoke("stop_all_downloads");
}

export function cancelDownload(trackId: string): Promise<boolean> {
  return invoke("cancel_download", { trackId });
}

export function removeDownload(trackId: string): Promise<boolean> {
  return invoke("remove_download", { trackId });
}

export function clearDownloads(): Promise<StorageInfo> {
  return invoke("clear_downloads");
}

export function onDownloadsChanged(handler: (entries: DownloadEntry[]) => void): Promise<() => void> {
  return listen<DownloadEntry[]>("downloads-changed", (event) => handler(event.payload));
}

export function onDownloadProgress(handler: (progress: DownloadProgress) => void): Promise<() => void> {
  return listen<DownloadProgress>("download-progress", (event) => handler(event.payload));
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

// --- Lyrics ---

export interface RustLyricWord {
  t: number;
  end: number;
  text: string;
}

export interface RustLyricBackground {
  t: number;
  end?: number | null;
  text: string;
  words?: RustLyricWord[];
}

export interface RustLyricLine {
  t: number | null;
  end?: number | null;
  text: string;
  words?: RustLyricWord[];
  background?: RustLyricBackground[];
}

export interface RustLyrics {
  provider?: string;
  label?: string;
  synced: boolean;
  lines: RustLyricLine[];
  source?: string | null;
}

export function fetchLyricsRust(
  trackId: string,
  title: string,
  artist: string,
  durationSeconds: number,
): Promise<RustLyrics | null> {
  return invoke("fetch_lyrics", { trackId, title, artist, durationSeconds });
}

export function fetchLyricsProviderRust(
  trackId: string,
  title: string,
  artist: string,
  durationSeconds: number,
  provider: string,
): Promise<RustLyrics | null> {
  return invoke("fetch_lyrics_provider", { trackId, title, artist, durationSeconds, provider });
}

export function fetchLyricsOptionsRust(
  trackId: string,
  title: string,
  artist: string,
  durationSeconds: number,
): Promise<RustLyrics[]> {
  return invoke("fetch_lyrics_options", { trackId, title, artist, durationSeconds });
}

export function proxyImageUrl(url: string): Promise<string> {
  return invoke("proxy_image_url", { url });
}

// --- Library / Search ---

export function searchTracks(query: string, limit = 50): Promise<DivineTrack[]> {
  return invoke("search_tracks", { query, limit });
}

export interface BandMember {
  name: string;
  roles: string[];
  years: string;
  current: boolean;
}

export interface ArtistDetail {
  artist: DivineArtist;
  tracks: DivineTrack[];
  albums: DivineAlbum[];
  is_band: boolean;
  members: BandMember[];
}

export interface AlbumDetail {
  album: DivineAlbum;
  tracks: DivineTrack[];
}

export function searchArtists(query: string, limit = 8): Promise<DivineArtist[]> {
  return invoke("search_artists", { query, limit });
}

export function getArtistDetails(name: string, artistId?: string | null): Promise<ArtistDetail> {
  return invoke("get_artist_details", { name, artistId: artistId || null });
}

export function getAlbumDetails(title: string, artist?: string | null, albumId?: string | null): Promise<AlbumDetail> {
  return invoke("get_album_details", { title, artist: artist || null, albumId: albumId || null });
}

export function removeTrackFromPlaylist(playlistId: string, trackId: string): Promise<void> {
  return invoke("remove_track_from_playlist", { playlistId, trackId });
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

export interface PlaylistPage {
  playlist: DivinePlaylist | null;
  tracks: DivineTrack[];
  has_more: boolean;
  loaded: number;
  total: number | null;
}

export function getPlaylistTracksPage(
  playlistId: string,
  offset = 0,
  limit = 100,
  refresh = false,
): Promise<PlaylistPage> {
  return invoke("get_playlist_tracks_page", { playlistId, offset, limit, refresh });
}

export interface RadioPage {
  tracks: DivineTrack[];
  continuation: string | null;
}

export function getRadioTracks(
  videoId: string,
  query?: string | null,
  limit = 50,
): Promise<RadioPage> {
  return invoke("get_radio_tracks", { videoId, query: query ?? null, limit });
}

export function getRadioContinuation(continuation: string, limit = 50): Promise<RadioPage> {
  return invoke("get_radio_continuation", { continuation, limit });
}

export interface TrackPlayStat {
  id: string;
  title: string;
  artist: string;
  thumbnail: string | null;
  duration_ms: number;
  plays: number;
  listened_ms: number;
}

export interface ArtistPlayStat {
  name: string;
  plays: number;
  listened_ms: number;
  thumbnail: string | null;
}

export interface DailyPlayStat {
  date: string;
  plays: number;
  listened_ms: number;
  top_track_id: string | null;
  top_title: string | null;
  top_artist: string | null;
  top_thumbnail: string | null;
}

export interface RecentPlay {
  track_id: string;
  title: string;
  artist: string;
  thumbnail: string | null;
  played_at: string;
}

export interface LibraryTotals {
  tracks: number;
  playlists: number;
  albums: number;
  artists: number;
  liked: number;
}

export interface ListeningStats {
  total_plays: number;
  unique_tracks: number;
  listened_ms: number;
  first_played_at: string | null;
  last_played_at: string | null;
  library: LibraryTotals;
  top_tracks: TrackPlayStat[];
  top_artists: ArtistPlayStat[];
  daily: DailyPlayStat[];
  hourly: number[];
  weekday: number[];
  recent: RecentPlay[];
}

export interface DayEvent {
  track_id: string;
  title: string;
  artist: string;
  played_at: string;
}

export interface DayDetail {
  date: string;
  plays: number;
  listened_ms: number;
  tracks: TrackPlayStat[];
  events: DayEvent[];
}

export function getListeningStats(): Promise<ListeningStats> {
  return invoke("get_listening_stats");
}

export function getDayPlays(date: string): Promise<DayDetail> {
  return invoke("get_day_plays", { date });
}

export function importPlaylist(playlistId: string): Promise<DivinePlaylist> {
  return invoke("import_playlist", { playlistId });
}

export function updatePlaylistDetails(
  playlistId: string,
  changes: { name?: string; description?: string; thumbnail?: string; archived?: boolean },
): Promise<DivinePlaylist> {
  return invoke("update_playlist_details", {
    playlistId,
    name: changes.name ?? null,
    description: changes.description ?? null,
    thumbnail: changes.thumbnail ?? null,
    archived: changes.archived ?? null,
  });
}

export function deletePlaylist(playlistId: string): Promise<void> {
  return invoke("delete_playlist", { playlistId });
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
