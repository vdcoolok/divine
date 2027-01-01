// Tauri API bridge for Divine. Every wrapper maps to a real command in
// src-tauri/src/commands.rs and mirrors the serialized Rust DTOs.

import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  beginBrowserSignIn,
  finishBrowserSignIn,
  hideBrowserSignIn,
  prepareBrowserSelection,
  setBrowserSignInCancel,
  setBrowserSignInError,
  usesBrowserSignIn,
} from "./providerSignIn.svelte.ts";

export type TrackSource = "local" | "spotify" | "youtube_music" | "monochrome" | "apple_music" | "youtube";

export interface MonochromeSessionStatus {
  has_session: boolean;
  expires: number;
  valid: boolean;
  needs_refresh: boolean;
}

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
  native?: boolean;
  ended?: boolean;
}

export interface AuthStatus {
  google_connected: boolean;
  spotify_connected: boolean;
  apple_music_connected: boolean;
  youtube_account_name: string | null;
  youtube_account_email: string | null;
  youtube_account_channel_handle: string | null;
  youtube_account_thumbnail: string | null;
  spotify_account_name: string | null;
  spotify_account_thumbnail: string | null;
  apple_music_account_name: string | null;
}

export interface SyncReport {
  success: boolean;
  spotify_tracks: number;
  spotify_playlists: number;
  youtube_music_tracks: number;
  youtube_music_playlists: number;
  apple_music_tracks: number;
  apple_music_playlists: number;
  error?: string | null;
}

export interface SyncState {
  status: string;
  last_sync: string | null;
  spotify_tracks: number;
  spotify_playlists: number;
  youtube_music_tracks: number;
  youtube_music_playlists: number;
  apple_music_tracks: number;
  apple_music_playlists: number;
}

export interface StorageInfo {
  bytes: number;
  track_count: number;
  download_bytes: number;
  download_count: number;
}

export interface AddonSource {
  id: string;
  label: string;
  base_url: string;
  enabled: boolean;
  allow_downloads: boolean;
  check_valid_lossless: boolean;
  quality: string;
  proxy_mode: string;
  proxy_url: string;
  auth_token: string;
}

export interface DivineSettings {
  theme: string;
  bg_blur: string;
  reduced_motion: boolean;
  show_lyrics: boolean;
  show_mini_player: boolean;
  compact_mode: boolean;
  onboarding_done: boolean;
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
  bit_perfect_mode: string;
  prefer_usb_dac: boolean;
  output_pcm_mode: string;
  dac_volume: number;
  usb_allow_fixed_volume: boolean;
  convert_for_limited_dac: boolean;
  sample_rate_policy: string;
  dsd_enabled: boolean;
  output_device: string;
  loudness_off_on_speaker: boolean;
  automix_enabled: boolean;
  automix_art_transition: boolean;
  automix_mini_art_transition: boolean;
  automix_performance: string;
  loop_mix_transitions: boolean;
  mix_popup: boolean;
  karaoke_feature: boolean;
  karaoke_enabled: boolean;
  karaoke_vocals: number;
  karaoke_drums: number;
  karaoke_bass: number;
  karaoke_other: number;
  spatial_audio: boolean;
  spatial_width: number;
  fx8d: boolean;
  skip_silence: boolean;
  playback_speed: number;
  sleep_timer_fade: boolean;
  sleep_timer_fade_seconds: number;
  best_part_button: boolean;
  version_alignment: boolean;
  autoplay_similar: boolean;
  dont_repeat_suggestions: boolean;
  auto_play_on_bluetooth: boolean;
  queue_history: boolean;
  swipe_to_play_next: boolean;
  haptic_feedback: boolean;
  stats_for_nerds: boolean;
  show_total_duration: boolean;
  eq_enabled: boolean;
  eq_mode: string;
  eq_gains: number[];
  eq_preset: string;
  tone_pad_x: number;
  tone_pad_y: number;
  tone_pad_bandwidth: string;
  balance: number;
  synced_lyrics: boolean;
  lyrics_sources: string[];
  lyrics_source_order: string[];
  prioritize_syllable_sync: boolean;
  lyrics_offset_ms: number;
  lyrics_offsets: Record<string, number>;
  lyrics_translation_language: string;
  lyrics_blur: boolean;
  hide_lyrics_preview: boolean;
  lyrics_share_logo: boolean;
  background_vocals: boolean;
  embedded_lyrics: boolean;
  lyrics_word_by_word: boolean;
  stream_quality_wifi: string;
  stream_quality_cellular: string;
  monochrome_streaming: boolean;
  youtube_premium_audio: boolean;
  dolby_atmos: boolean;
  direct_source_stream: boolean;
  prefer_music_only: boolean;
  addon_sources: AddonSource[];
  jiosaavn_enabled: boolean;
  youtube_music_enabled: boolean;
  custom_module_url: string;
  proxy_enabled: boolean;
  proxy_protocol: string;
  proxy_host: string;
  proxy_port: number;
  proxy_username: string;
  proxy_password: string;
  webdav_url: string;
  webdav_username: string;
  webdav_password: string;
  smb_host: string;
  smb_share: string;
  smb_path: string;
  smb_username: string;
  smb_password: string;
  stream_upgrade_length_slack_sec: number;
  download_wifi_only: boolean;
  export_downloads: boolean;
  sync_downloaded_playlists: boolean;
  download_liked_songs: boolean;
  tag_downloads: boolean;
  download_sort: string;
  download_view: string;
  theme_mode: string;
  color_palette: string;
  app_font: string;
  player_theme: string;
  material_dark: boolean;
  material_accent: string;
  pop_theme: string;
  pop_follow_system: boolean;
  pop_line: string;
  pop_shadow: string;
  pop_shadow_color: string;
  pop_pattern: string;
  dock_mode: string;
  dock_merged: boolean;
  restore_last_player_screen: boolean;
  last_player_screen: string;
  reduce_dynamic_blur: boolean;
  disable_blend_effects: boolean;
  liquid_glass: boolean;
  glass_performance: boolean;
  glass_low_quality: boolean;
  glass_quick: boolean;
  progressive_blur: boolean;
  full_bleed_artwork: boolean;
  portrait_cover_art: boolean;
  full_bleed_detail_artwork: boolean;
  animated_canvas: boolean;
  disable_artist_video: boolean;
  canvas_over_cellular: boolean;
  disable_spotify_canvas: boolean;
  spotify_canvas_auto_hide: boolean;
  prioritize_spotify_canvas: boolean;
  artist_signature_enabled: boolean;
  artist_signature_url: string;
  app_icon: string;
  app_language: string;
  hide_volume_bar: boolean;
  hide_player_handle: boolean;
  hide_status_bar_in_player: boolean;
  hide_song_status: boolean;
  keep_screen_on: boolean;
  show_listen_together_button: boolean;
  home_show_recents: boolean;
  home_hide_videos: boolean;
  home_hide_top_picks: boolean;
  home_speed_dial: boolean;
  home_hide_chips: boolean;
  home_hide_moods: boolean;
  home_square_video_thumbnails: boolean;
  local_music_folder: string;
  local_use_all_folders: boolean;
  local_filter_non_music: boolean;
  local_sort: string;
  local_view: string;
  library_sort: string;
  page_sorts: Record<string, string>;
  show_cache_folder: boolean;
  search_history: string[];
  lastfm_enabled: boolean;
  lastfm_username: string;
  lastfm_session_key: string;
  lastfm_api_key: string;
  lastfm_api_secret: string;
  lastfm_endpoint: string;
  lastfm_scrobble_enabled: boolean;
  lastfm_now_playing: boolean;
  lastfm_primary_artist_only: boolean;
  scrobble_min_duration_sec: number;
  scrobble_delay_percent: number;
  scrobble_delay_seconds: number;
  listenbrainz_enabled: boolean;
  listenbrainz_token: string;
  listenbrainz_primary_artist_only: boolean;
  resonance_enabled: boolean;
  resonance_server: string;
  resonance_username: string;
  resonance_api_key: string;
  resonance_primary_artist_only: boolean;
  resonance_threshold_percent: number;
  discord_rpc_enabled: boolean;
  discord_token: string;
  discord_username: string;
  discord_use_details: boolean;
  discord_show_audio_quality: boolean;
  discord_advanced: boolean;
  discord_status: string;
  discord_activity_type: string;
  discord_activity_name: string;
  discord_button1_text: string;
  discord_button1_visible: boolean;
  discord_button2_text: string;
  discord_button2_visible: boolean;
  discord_info_dismissed: boolean;
  listen_together_custom_server: string;
  listen_together_use_custom: boolean;
  replay_genres: boolean;
  backup_frequency: string;
  backup_over_cellular: boolean;
  drive_account: string;
  drive_device_id: string;
  drive_last_sync: string;
  drive_last_error: string;
  audio_cache_limit_bytes: number;
  cache_unlimited: boolean;
  high_performance_mode: boolean;
  performance_refresh_rate: number;
  stop_on_close: boolean;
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
  has_video: boolean;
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

export interface ExportDownloadsResult {
  destination: string;
  exported: number;
  failed: string[];
}

export interface ExportFileSource {
  path: string;
  name: string;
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
  authUser?: number | null;
}

export function completeGoogleLogin(payload: GoogleLoginPayload): Promise<AuthStatus> {
  return invoke("complete_google_login", {
    cookie: payload.cookie,
    visitorData: payload.visitorData ?? null,
    dataSyncId: payload.dataSyncId ?? null,
    authUser: payload.authUser ?? null,
  });
}

export function completeSpotifyLogin(spDc: string, spKey?: string | null): Promise<AuthStatus> {
  return invoke("complete_spotify_login", {
    spDc,
    spKey: spKey ?? null,
  });
}

export function completeAppleMusicLogin(
  userToken: string,
  developerToken?: string | null,
): Promise<AuthStatus> {
  return invoke("complete_apple_music_login", {
    userToken,
    developerToken: developerToken ?? null,
  });
}

export type ProviderAuthPayload =
  | {
      provider: "google";
      cookie: string;
      visitorData?: string | null;
      dataSyncId?: string | null;
      authUser?: number | null;
    }
  | { provider: "spotify"; spDc: string; spKey?: string | null }
  | { provider: "apple_music"; userToken: string; developerToken?: string | null };

interface ProviderLoginPoll {
  payload: ProviderAuthPayload | null;
  done: boolean;
  error?: string | null;
}

export async function startProviderSignIn(provider: "google" | "spotify" | "apple_music"): Promise<void> {
  const browserFlow = usesBrowserSignIn();
  const run = browserFlow ? beginBrowserSignIn(provider) : 0;
  let cancelled = false;
  if (browserFlow) {
    setBrowserSignInCancel(run, () => {
      cancelled = true;
    });
  }
  let overlayHidden = false;
  try {
    const browser = browserFlow ? await prepareBrowserSelection(run) : null;
    if (cancelled || browser === undefined) return;
    await invoke("open_provider_login", { provider, browser });
    for (;;) {
      if (cancelled) return;
      await new Promise((resolve) => setTimeout(resolve, 300));
      if (cancelled) return;
      const result = await invoke<ProviderLoginPoll>("poll_provider_login", { provider });
      if (cancelled) return;
      if (result.error) {
        if (browserFlow) setBrowserSignInError(result.error);
        continue;
      }
      if (browserFlow) setBrowserSignInError("");
      if (result.payload) {
        const handler = (window as any).__divineAuth;
        if (browserFlow) {
          overlayHidden = true;
          hideBrowserSignIn(run);
        }
        if (typeof handler === "function") await handler(result.payload);
        return;
      }
      if (result.done) {
        throw new Error("Sign-in window closed before completing. Please try again.");
      }
    }
  } finally {
    if (browserFlow && !overlayHidden) finishBrowserSignIn(run);
  }
}

export function logout(provider?: "google" | "spotify" | "apple_music"): Promise<AuthStatus> {
  return invoke("logout", { provider: provider ?? null });
}

// --- Monochrome playback session ---

export function getMonochromeSessionStatus(): Promise<MonochromeSessionStatus> {
  return invoke("get_monochrome_session_status");
}

export function exchangeMonochromeToken(token: string): Promise<MonochromeSessionStatus> {
  return invoke("exchange_monochrome_token", { token });
}

export function clearMonochromeSession(): Promise<MonochromeSessionStatus> {
  return invoke("clear_monochrome_session");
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
  includeMusicVideos: boolean = false,
): Promise<string[]> {
  return invoke("queue_downloads", {
    payload: {
      tracks: tracks.map(trackPlayPayload),
      quality: quality ?? null,
      include_music_videos: includeMusicVideos,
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

export function exportDownloads(
  trackIds?: string[] | null,
  destination?: string | null,
): Promise<ExportDownloadsResult | null> {
  return invoke("export_downloads", {
    trackIds: trackIds && trackIds.length > 0 ? trackIds : null,
    destination: destination ?? null,
  });
}

export function listExportFiles(trackIds?: string[] | null): Promise<ExportFileSource[]> {
  return invoke("list_export_files", {
    trackIds: trackIds && trackIds.length > 0 ? trackIds : null,
  });
}

export function openFolderNative(path: string): Promise<void> {
  return invoke("open_folder", { path });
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
  requestId?: string,
): Promise<RustLyrics[]> {
  return invoke("fetch_lyrics_options", {
    trackId,
    title,
    artist,
    durationSeconds,
    requestId: requestId ?? null,
  });
}

export interface RustLyricsOptionEvent {
  request_id: string;
  result: RustLyrics;
}

export function listenLyricsOption(
  handler: (event: RustLyricsOptionEvent) => void,
): Promise<() => void> {
  return listen<RustLyricsOptionEvent>("lyrics-option", (event) => handler(event.payload));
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
  bio?: string | null;
  genres?: string[];
}

export interface AlbumDetail {
  album: DivineAlbum;
  tracks: DivineTrack[];
  description?: string | null;
  label?: string | null;
  release_type?: string | null;
}

export interface MonochromeCatalog {
  tracks: DivineTrack[];
  artists: DivineArtist[];
  releases: DivineAlbum[];
}

export function searchMonochromeCatalog(query: string, limit = 24): Promise<MonochromeCatalog> {
  return invoke("search_monochrome_catalog", { query, limit });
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

export function removeTrackFromPlaylist(playlistId: string, trackId: string): Promise<DivinePlaylist> {
  return invoke("remove_track_from_playlist", { playlistId, trackId });
}

export interface AddTracksToPlaylistResult {
  playlist: DivinePlaylist;
  added_track_ids: string[];
}

export function addTracksToPlaylist(playlistId: string, tracks: DivineTrack[]): Promise<AddTracksToPlaylistResult> {
  return invoke("add_tracks_to_playlist", { playlistId, tracks });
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

interface StatsPreload {
  promise: Promise<ListeningStats>;
  value: ListeningStats | null;
}

let statsPreload: StatsPreload | null = null;

export function preloadListeningStats(): Promise<ListeningStats> {
  if (!statsPreload) {
    const slot: StatsPreload = { promise: Promise.resolve() as unknown as Promise<ListeningStats>, value: null };
    slot.promise = invoke<ListeningStats>("get_listening_stats").then(
      (value) => {
        slot.value = value;
        return value;
      },
      (err) => {
        if (statsPreload === slot) statsPreload = null;
        throw err;
      },
    );
    statsPreload = slot;
  }
  return statsPreload.promise;
}

export function peekPreloadedListeningStats(): ListeningStats | null {
  return statsPreload?.value ?? null;
}

export function getListeningStats(): Promise<ListeningStats> {
  const slot = statsPreload;
  if (slot) {
    statsPreload = null;
    return slot.value != null ? Promise.resolve(slot.value) : slot.promise;
  }
  return invoke("get_listening_stats");
}

export function getDayPlays(date: string): Promise<DayDetail> {
  return invoke("get_day_plays", { date });
}

export function recordListen(
  trackId: string,
  listenedMs: number,
  completed = false,
): Promise<number> {
  return invoke("record_listen", {
    trackId,
    listenedMs: Math.round(listenedMs),
    completed,
  });
}

export function updateListen(
  playId: number,
  listenedMs: number,
  completed = false,
): Promise<void> {
  return invoke("update_listen", {
    playId,
    listenedMs: Math.round(listenedMs),
    completed,
  });
}

export function onMetadataHydrated(handler: (resolved: number) => void) {
  return listen<number>("metadata-hydrated", (event) => handler(event.payload));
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

export interface M3uImportResult {
  playlist: DivinePlaylist;
  imported: number;
  missing: string[];
}

export interface LocalFileImportResult {
  playlist: DivinePlaylist;
  added_track_ids: string[];
  skipped: string[];
}

export type PlaylistOrderMode =
  | "keep"
  | "shuffle"
  | "smart"
  | "artist"
  | "title"
  | "album"
  | "duration";

export function createPlaylist(name: string): Promise<DivinePlaylist> {
  return invoke("create_playlist", { name });
}

export function pickLocalAudioFiles(): Promise<string[]> {
  return invoke("pick_local_audio_files");
}

export function pickAudioFolder(): Promise<string[]> {
  return invoke("pick_audio_folder");
}

export function pickPlaylistFile(): Promise<string | null> {
  return invoke("pick_playlist_file");
}

export function importM3uPlaylist(path: string, name?: string | null): Promise<M3uImportResult> {
  return invoke("import_m3u_playlist", { path, name: name ?? null });
}

export function addLocalFiles(playlistId: string, paths: string[]): Promise<LocalFileImportResult> {
  return invoke("add_local_files", { playlistId, paths });
}

export function importM3uIntoPlaylist(playlistId: string, path: string): Promise<LocalFileImportResult> {
  return invoke("import_m3u_into_playlist", { playlistId, path });
}

export function clonePlaylist(
  sourceId: string,
  name: string,
  trackIds?: string[] | null,
  order: PlaylistOrderMode = "keep",
): Promise<DivinePlaylist> {
  return invoke("clone_playlist", { sourceId, name, trackIds: trackIds ?? null, order });
}

export function mergePlaylists(
  playlistIds: string[],
  name: string,
  order: PlaylistOrderMode = "keep",
  limit?: number | null,
): Promise<DivinePlaylist> {
  return invoke("merge_playlists", { playlistIds, name, order, limit: limit ?? null });
}

export function setPlaylistTrackOrder(playlistId: string, orderedIds: string[]): Promise<DivinePlaylist> {
  return invoke("set_playlist_track_order", { playlistId, orderedIds });
}

export function shufflePlaylist(playlistId: string, mode: PlaylistOrderMode = "shuffle"): Promise<string[]> {
  return invoke("shuffle_playlist", { playlistId, mode });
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

/** Wipes every piece of stored app data back to a fresh install. Callers
 * should clear webview storage and reload the page after this resolves. */
export function resetAppData(): Promise<void> {
  return invoke("reset_app_data");
}

// --- Playback state listener ---

export type PlaybackStateListener = (state: PlaybackInfo) => void;

export function onPlaybackState(listener: PlaybackStateListener) {
  return listen<PlaybackInfo>("playback-state-changed", (event) => {
    listener(event.payload);
  });
}

// --- Audio output, pipeline, DSD ---

export interface OutputDeviceInfo {
  id: string;
  name: string;
  is_default: boolean;
  is_usb: boolean;
  channels: number;
  min_sample_rate: number;
  max_sample_rate: number;
  sample_rates: number[];
  max_bit_depth: number;
  sample_formats: string[];
  default_sample_rate: number;
  default_bit_depth: number;
}

export interface NegotiatedOutput {
  device_id: string;
  device_name: string;
  sample_rate: number;
  bit_depth: number;
  channels: number;
  sample_format: string;
  pcm_mode: string;
  bit_exact: boolean;
  fallback_reason: string | null;
}

export interface PipelineStage {
  id: string;
  label: string;
  status: string;
  detail: string;
}

export interface PipelineSnapshot {
  source: PipelineStage;
  decoder: PipelineStage;
  dsp: PipelineStage[];
  route: PipelineStage;
  output: PipelineStage;
  system: PipelineStage;
  bit_exact: boolean;
  direct_transport: boolean;
  altering_stage: string | null;
  fallback_reason: string | null;
  source_sample_rate: number;
  source_bit_depth: number;
  negotiated_sample_rate: number;
  negotiated_bit_depth: number;
  pcm_mode: string;
  bit_perfect_mode: string;
  dsd: boolean;
  status_line: string;
}

export interface DsdInfo {
  container: string;
  format: string;
  sample_rate: number;
  channels: number;
  bits_per_sample: number;
  sample_count: number;
  pcm_rate: number;
  decimation_ratio: number;
  compressed: boolean;
}

export function getOutputDevices(): Promise<OutputDeviceInfo[]> {
  return invoke("get_output_devices");
}

export function getAudioPipeline(source?: Record<string, unknown>): Promise<PipelineSnapshot> {
  return invoke("get_audio_pipeline", { source: source ?? null });
}

export function negotiateAudioOutput(
  sourceSampleRate?: number,
  sourceBitDepth?: number,
  deviceId?: string,
): Promise<NegotiatedOutput> {
  return invoke("negotiate_audio_output", {
    sourceSampleRate: sourceSampleRate ?? null,
    sourceBitDepth: sourceBitDepth ?? null,
    deviceId: deviceId ?? null,
  });
}

export function probeDsdFile(path: string): Promise<DsdInfo> {
  return invoke("probe_dsd_file", { path });
}

// --- Lyrics providers ---

export interface LyricsProviderInfo {
  id: string;
  label: string;
  word_sync: boolean;
}

export function getLyricsProviders(): Promise<LyricsProviderInfo[]> {
  return invoke("get_lyrics_providers");
}

export function fetchLyricsConfigured(
  trackId: string,
  title: string,
  artist: string,
  durationSeconds: number,
  options: {
    provider?: string | null;
    offsetMs?: number | null;
    applyOffset?: boolean;
  } = {},
): Promise<RustLyrics | null> {
  return invoke("fetch_lyrics_configured", {
    trackId,
    title,
    artist,
    durationSeconds,
    provider: options.provider ?? null,
    offsetMs: options.offsetMs ?? null,
    applyOffset: options.applyOffset ?? true,
  });
}

// --- Backup ---

export function exportBackup(): Promise<Record<string, unknown>> {
  return invoke("export_backup");
}

export function importBackup(payload: Record<string, unknown>): Promise<DivineSettings> {
  return invoke("import_backup", { payload });
}

export function exportSettingsOnly(): Promise<Record<string, unknown>> {
  return invoke("export_settings_only");
}

export function importSettingsOnly(payload: Record<string, unknown>): Promise<DivineSettings> {
  return invoke("import_settings_only", { payload });
}

// --- Scrobbling ---

export interface ScrobbleEntry {
  id: string;
  provider: string;
  artist: string;
  title: string;
  album: string;
  duration_sec: number;
  played_at: number;
  attempts: number;
  last_error: string;
}

export interface ProviderResult {
  provider: string;
  ok: boolean;
  status: number;
  detail: string;
}

export interface ScrobbleReport {
  eligible: boolean;
  queued: boolean;
  results: ProviderResult[];
}

export interface ScrobbleTrackPayload {
  artist: string;
  title: string;
  album?: string;
  duration_sec?: number | null;
  position_sec: number;
  played_at?: number | null;
}

export function getScrobbleOutbox(): Promise<ScrobbleEntry[]> {
  return invoke("get_scrobble_outbox");
}

export function clearScrobbleOutbox(provider?: string | null): Promise<number> {
  return invoke("clear_scrobble_outbox", { provider: provider ?? null });
}

export function scrobbleNowPlaying(payload: ScrobbleTrackPayload): Promise<ProviderResult[]> {
  return invoke("scrobble_now_playing", { payload });
}

export function scrobbleTrack(payload: ScrobbleTrackPayload): Promise<ScrobbleReport> {
  return invoke("scrobble_track", { payload });
}

export function flushScrobbleOutbox(): Promise<ScrobbleReport> {
  return invoke("flush_scrobble_outbox");
}

// --- Sources, proxy, Discord ---

export interface SourceEntry {
  id: string;
  label: string;
  kind: string;
  enabled: boolean;
  base_url: string;
  allow_downloads: boolean;
  quality: string;
}

export interface ProxyConfig {
  protocol: string;
  host: string;
  port: number;
  username: string;
  has_password: boolean;
  url: string;
}

export interface DiscordPresenceInput {
  artist: string;
  title: string;
  album?: string;
  position_ms?: number;
  duration_ms?: number;
  audio_quality?: string;
  paused?: boolean;
  pid?: number;
}

export function getSourceRegistry(): Promise<SourceEntry[]> {
  return invoke("get_source_registry");
}

export function getEffectiveProxy(): Promise<ProxyConfig | null> {
  return invoke("get_effective_proxy");
}

export function validateAddon(addon: AddonSource): Promise<void> {
  return invoke("validate_addon", { addon });
}

export function buildDiscordPresence(input: DiscordPresenceInput): Promise<Record<string, unknown>> {
  return invoke("build_discord_presence", { input });
}
