//! App state for Divine. Plain object mutated in place; views subscribe to
//! `onStateChange` for the fields they care about.

import type { AuthStatus, DivineTrack, DivinePlaylist, PlaybackInfo } from "./api.ts";

export type RepeatMode = "off" | "all" | "one";
export type SpeedId = "slowed" | "normal" | "spedUp" | "nightcore";

export interface QueueSource {
  kind: "playlist" | "radio";
  playlistId?: string;
  seedId?: string;
  seedQuery?: string | null;
  continuation?: string | null;
  total: number;
  loaded: number;
  hasMore: boolean;
  loading: boolean;
}

export interface AppState {
  isAuthenticated: boolean;
  loginError: string;
  googleConnected: boolean;
  spotifyConnected: boolean;
  appleMusicConnected: boolean;
  youtubeMusicConnected: boolean;
  youtubeAccountName: string;
  youtubeAccountEmail: string;
  youtubeAccountChannelHandle: string;
  youtubeAccountThumbnail: string;
  spotifyAccountName: string;
  spotifyAccountThumbnail: string;
  appleMusicAccountName: string;
  spotifyClientId: string;
  youtubeMusicCookies: string;
  likedTrackIds: string[];

  route: string;
  reducedMotion: boolean;
  isLandscape: boolean;

  isPlaying: boolean;
  currentTrack: DivineTrack | null;
  playbackState: "playing" | "paused" | "stopped";
  volume: number;
  positionMs: number;
  durationMs: number;

  libraryTracks: DivineTrack[];
  playlists: DivinePlaylist[];
  searchQuery: string;
  searchResults: DivineTrack[];
  loading: boolean;

  queue: DivineTrack[];
  queueIndex: number;
  queueSource: QueueSource | null;
  shuffle: boolean;
  repeat: RepeatMode;
  recentTracks: DivineTrack[];

  showMiniPlayer: boolean;
  speed: SpeedId;
  fx8d: boolean;
  eqGains: number[];
  previousRoute: string;
  openPlaylistId: string | null;
}

function normalizePath(value: string): string {
  const trimmed = (value || "").replace(/\/+$/, "");
  return trimmed === "" || trimmed === "/index.html" ? "/login" : trimmed;
}

const GUEST_KEY = "divine.guest";
const LAST_PLAYBACK_KEY = "divine.playback.last.v1";

interface LastPlaybackSnapshot {
  track: DivineTrack;
  queue: DivineTrack[];
  queueIndex: number;
  queueSource: QueueSource | null;
}

function isDivineTrack(value: unknown): value is DivineTrack {
  if (!value || typeof value !== "object") return false;
  const track = value as Record<string, unknown>;
  return (
    typeof track.id === "string" &&
    track.id.length > 0 &&
    typeof track.title === "string" &&
    typeof track.artist === "string"
  );
}

// Loopback stream-proxy URLs are bound to the current app process (ephemeral
// port + token). Persisting them across restarts leaves playback pointed at a
// dead token until another track forces a fresh resolve.
function stripLoopbackStreamUrl(track: DivineTrack): DivineTrack {
  const url = track.stream_url;
  if (typeof url === "string" && /^http:\/\/(?:127\.0\.0\.1|localhost):\d+\/stream\//.test(url)) {
    return { ...track, stream_url: null };
  }
  return track;
}

function sanitizePersistedTrack(track: DivineTrack): DivineTrack {
  return stripLoopbackStreamUrl(track);
}

function readLastPlayback(): LastPlaybackSnapshot | null {
  try {
    if (typeof window === "undefined") return null;
    const raw = window.localStorage.getItem(LAST_PLAYBACK_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || !isDivineTrack(parsed.track)) return null;
    const queue = Array.isArray(parsed.queue)
      ? parsed.queue.filter(isDivineTrack).map(sanitizePersistedTrack)
      : [];
    const track = sanitizePersistedTrack(parsed.track);
    let queueIndex =
      typeof parsed.queueIndex === "number" && Number.isFinite(parsed.queueIndex)
        ? Math.trunc(parsed.queueIndex)
        : -1;
    if (queue.length === 0) {
      queue.push(track);
      queueIndex = 0;
    } else if (queue[queueIndex]?.id !== track.id) {
      const match = queue.findIndex((item) => item.id === track.id);
      if (match >= 0) queueIndex = match;
      else {
        queue.push(track);
        queueIndex = queue.length - 1;
      }
    }
    const source = parsed.queueSource;
    const queueSource =
      source && typeof source === "object" && (source as any).kind === "playlist"
        ? (source as QueueSource)
        : null;
    return { track, queue, queueIndex, queueSource };
  } catch {
    return null;
  }
}

function persistPlayback() {
  try {
    if (typeof window === "undefined") return;
    const track = appState.currentTrack;
    if (!track) return;
    const snapshot: LastPlaybackSnapshot = {
      track: sanitizePersistedTrack(track),
      queue: appState.queue.map(sanitizePersistedTrack),
      queueIndex: appState.queueIndex,
      queueSource: appState.queueSource,
    };
    window.localStorage.setItem(LAST_PLAYBACK_KEY, JSON.stringify(snapshot));
  } catch {}
}

export function hasRememberedGuest(): boolean {
  try {
    return typeof window !== "undefined" && window.localStorage.getItem(GUEST_KEY) === "1";
  } catch {
    return false;
  }
}

export function rememberGuest(on: boolean) {
  try {
    if (typeof window === "undefined") return;
    if (on) window.localStorage.setItem(GUEST_KEY, "1");
    else window.localStorage.removeItem(GUEST_KEY);
  } catch {}
}

/** True for the app's launch URL (`/` or `/index.html`), not an explicit route such as `/login`. */
export function isStartupRoot(): boolean {
  if (typeof window === "undefined") return false;
  const raw = (window.location.pathname || "").replace(/\/+$/, "");
  return raw === "" || raw === "/index.html";
}

function initialRoute(): string {
  if (typeof window === "undefined") return "/login";
  const path = normalizePath(window.location.pathname);
  if (path !== "/login") return path;
  return hasRememberedGuest() ? "/home" : "/login";
}

export const LANDSCAPE_MIN_WIDTH = 1000;

export function isTouchMobileViewport(): boolean {
  if (typeof window === "undefined" || typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  return (
    /Android|iPhone|iPad|iPod|Mobile/i.test(ua) ||
    (typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches)
  );
}

export function isLandscapeViewport(width: number, height: number): boolean {
  return width > height && (width >= LANDSCAPE_MIN_WIDTH || isTouchMobileViewport());
}

export const appState: AppState = {
  isAuthenticated: false,
  loginError: "",
  googleConnected: false,
  spotifyConnected: false,
  appleMusicConnected: false,
  youtubeMusicConnected: false,
  youtubeAccountName: "",
  youtubeAccountEmail: "",
  youtubeAccountChannelHandle: "",
  youtubeAccountThumbnail: "",
  spotifyAccountName: "",
  spotifyAccountThumbnail: "",
  appleMusicAccountName: "",
  spotifyClientId: "",
  youtubeMusicCookies: "",
  likedTrackIds: [],

  route: initialRoute(),
  reducedMotion: false,
  isLandscape:
    typeof window !== "undefined" && isLandscapeViewport(window.innerWidth, window.innerHeight),

  isPlaying: false,
  currentTrack: null,
  playbackState: "stopped",
  volume: 1.0,
  positionMs: 0,
  durationMs: 0,

  libraryTracks: [],
  playlists: [],
  searchQuery: "",
  searchResults: [],
  loading: false,

  queue: [],
  queueIndex: -1,
  queueSource: null,
  shuffle: false,
  repeat: "off",
  recentTracks: [],

  showMiniPlayer: true,
  speed: "normal",
  fx8d: false,
  eqGains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  previousRoute: "/home",
  openPlaylistId: null,
};

const restoredPlayback = readLastPlayback();
if (restoredPlayback) {
  appState.currentTrack = restoredPlayback.track;
  appState.durationMs = restoredPlayback.track.duration_ms ?? 0;
  appState.queue = restoredPlayback.queue;
  appState.queueIndex = restoredPlayback.queueIndex;
  appState.queueSource = restoredPlayback.queueSource;
  appState.recentTracks = [restoredPlayback.track];
}

type Listener = () => void;
const listeners = new Set<Listener>();
type RouteChangeHook = (from: string, to: string) => void;
let routeChangeHook: RouteChangeHook | null = null;

export function setRouteChangeHook(hook: RouteChangeHook | null): void {
  routeChangeHook = hook;
}

function notifyRouteChange(from: string, to: string): void {
  if (!from || from === to) return;
  try {
    routeChangeHook?.(from, to);
  } catch {}
}

export function onStateChange(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function emit() {
  for (const fn of listeners) fn();
}

function rememberRecent(track: DivineTrack) {
  const rest = appState.recentTracks.filter((t) => t.id !== track.id);
  appState.recentTracks = [track, ...rest].slice(0, 12);
}

function syncQueueForTrack(track: DivineTrack) {
  const cur = appState.queueIndex;
  if (cur >= 0 && cur < appState.queue.length && appState.queue[cur]?.id === track.id) {
    return;
  }
  const idx = appState.queue.findIndex((t) => t.id === track.id);
  if (idx >= 0) {
    appState.queueIndex = idx;
  } else {
    appState.queue = [...appState.queue, track];
    appState.queueIndex = appState.queue.length - 1;
  }
}

export function setRoute(path: string, options?: { replace?: boolean }) {
  if (appState.route === path) return;
  const fromRoute = appState.route;
  notifyRouteChange(fromRoute, path);
  const replace = options?.replace === true || fromRoute === "/login";
  if (typeof window !== "undefined") {
    const existing = window.history.state as
      | { divineRoute?: unknown; from?: unknown }
      | null;
    const priorFrom =
      existing && existing.divineRoute === true && typeof existing.from === "string"
        ? existing.from
        : "";
    let from = replace ? priorFrom : fromRoute;
    if (from === "/login" || from === path) from = "";
    window.history[replace ? "replaceState" : "pushState"](
      { divineRoute: true, from, path },
      "",
      path,
    );
  }
  appState.route = path;
  emit();
}

export function routeOrigin(): string | null {
  if (typeof window === "undefined") return null;
  const state = window.history.state as { divineRoute?: unknown; from?: unknown } | null;
  if (!state || state.divineRoute !== true || typeof state.from !== "string") return null;
  const from = state.from.trim();
  if (!from || from === "/login" || from === appState.route) return null;
  return from;
}

export function goBack(fallback: string) {
  const origin = routeOrigin();
  if (typeof window !== "undefined" && origin) {
    window.history.back();
    return;
  }
  setRoute(fallback, { replace: true });
}

export function openArtist(name: string, artistId?: string | null) {
  const clean = name.trim();
  if (!clean) return;
  const query = artistId ? `?id=${encodeURIComponent(artistId)}` : "";
  setRoute(`/artist/${encodeURIComponent(clean)}${query}`);
}

export function openAlbum(title: string, artist?: string | null, albumId?: string | null) {
  const clean = title.trim();
  if (!clean) return;
  const params = new URLSearchParams();
  if (artist && artist.trim()) params.set("artist", artist.trim());
  if (albumId && albumId.trim()) params.set("id", albumId.trim());
  const query = params.toString();
  setRoute(`/album/${encodeURIComponent(clean)}${query ? `?${query}` : ""}`);
}

export function syncRouteFromHistory(path: string) {
  if (appState.route === path) return;
  notifyRouteChange(appState.route, path);
  appState.route = path;
  emit();
}

export function updateProgress(positionMs: number, durationMs: number) {
  appState.positionMs = positionMs;
  appState.durationMs = durationMs;
  emit();
}

export function setSpeedMode(speed: SpeedId) {
  appState.speed = speed;
  emit();
}

export function set8DMode(on: boolean) {
  appState.fx8d = on;
  emit();
}

export function setEqGainList(gains: number[]) {
  appState.eqGains = gains.slice();
  emit();
}

export function setLandscape(isLandscape: boolean) {
  if (appState.isLandscape === isLandscape) return;
  appState.isLandscape = isLandscape;
  emit();
}

export function setPlaying(playing: boolean) {
  appState.isPlaying = playing;
  emit();
}

export function setCurrentTrack(track: DivineTrack | null) {
  appState.currentTrack = track;
  if (track) {
    rememberRecent(track);
    syncQueueForTrack(track);
    persistPlayback();
  }
  emit();
}

export function setPlaybackState(state: PlaybackInfo) {
  const sameTrack = appState.currentTrack?.id === (state.track?.id ?? "");
  appState.playbackState = state.state;
  appState.currentTrack = state.track ?? null;
  appState.isPlaying = state.state === "playing";
  appState.volume = state.volume;
  if (!sameTrack || state.state === "stopped") {
    appState.positionMs = state.position_ms;
    appState.durationMs = state.track?.duration_ms ?? 0;
  }
  if (state.track) {
    rememberRecent(state.track);
    syncQueueForTrack(state.track);
    persistPlayback();
  }
  emit();
}

export function setAuthenticated(value: boolean) {
  appState.isAuthenticated = value;
  emit();
}

export function setAuthStatus(status: AuthStatus) {
  appState.googleConnected = status.google_connected;
  appState.youtubeMusicConnected = status.google_connected;
  appState.spotifyConnected = status.spotify_connected;
  appState.appleMusicConnected = status.apple_music_connected === true;
  appState.appleMusicAccountName = status.apple_music_account_name ?? "";
  appState.youtubeAccountName = status.youtube_account_name ?? "";
  appState.youtubeAccountEmail = status.youtube_account_email ?? "";
  appState.youtubeAccountChannelHandle = status.youtube_account_channel_handle ?? "";
  appState.youtubeAccountThumbnail = status.youtube_account_thumbnail ?? "";
  appState.spotifyAccountName = status.spotify_account_name ?? "";
  appState.spotifyAccountThumbnail = status.spotify_account_thumbnail ?? "";
  appState.isAuthenticated =
    status.google_connected || status.spotify_connected || status.apple_music_connected === true;
  if (appState.isAuthenticated) {
    appState.loginError = "";
    rememberGuest(false);
  }
  emit();
}

export function setLoginError(message: string) {
  if (appState.loginError === message) return;
  appState.loginError = message;
  emit();
}

export function setReducedMotion(value: boolean) {
  if (appState.reducedMotion === value) return;
  appState.reducedMotion = value;
  emit();
}

export function setShowMiniPlayer(value: boolean) {
  appState.showMiniPlayer = value;
  emit();
}

export function setLikedTrackIds(ids: string[]) {
  appState.likedTrackIds = ids.slice();
  emit();
}

export function toggleLikedTrackId(trackId: string, liked: boolean) {
  const set = new Set(appState.likedTrackIds);
  if (liked) set.add(trackId);
  else set.delete(trackId);
  appState.likedTrackIds = Array.from(set);
  emit();
}

// --- Queue ---

export function setQueue(tracks: DivineTrack[], startIndex = 0, source: QueueSource | null = null) {
  appState.queue = tracks.slice();
  appState.queueSource = source;
  appState.queueIndex = appState.queue.length
    ? Math.max(0, Math.min(startIndex, appState.queue.length - 1))
    : -1;
  persistPlayback();
  emit();
}

export function selectQueueIndex(index: number) {
  if (index < 0 || index >= appState.queue.length) return;
  appState.queueIndex = index;
  persistPlayback();
  emit();
}

export function setShuffle(on: boolean) {
  appState.shuffle = on;
  emit();
}

export function cycleRepeat() {
  appState.repeat = appState.repeat === "off" ? "all" : appState.repeat === "all" ? "one" : "off";
  emit();
}

export function nextQueueIndex(dir: 1 | -1): number | null {
  const n = appState.queue.length;
  if (n === 0) return null;
  const cur = appState.queueIndex;
  if (dir === 1 && appState.shuffle) {
    if (n === 1) return 0;
    let next = Math.floor(Math.random() * n);
    if (next === cur) next = (next + 1) % n;
    return next;
  }
  if (dir === 1) {
    if (cur < 0) return 0;
    if (cur < n - 1) return cur + 1;
    return appState.repeat === "all" ? 0 : null;
  }
  if (cur <= 0) return appState.repeat === "all" ? n - 1 : null;
  return cur - 1;
}

export function removeQueueIndex(index: number) {
  if (index < 0 || index >= appState.queue.length) return;
  appState.queue = appState.queue.filter((_, i) => i !== index);
  if (index < appState.queueIndex) appState.queueIndex -= 1;
  else if (index === appState.queueIndex) {
    appState.queueIndex = Math.min(appState.queueIndex, appState.queue.length - 1);
  }
  if (appState.queue.length === 0) appState.queueIndex = -1;
  persistPlayback();
  emit();
}

export function restoreQueueSnapshot(tracks: DivineTrack[], index: number) {
  appState.queue = tracks.slice();
  appState.queueIndex = appState.queue.length
    ? Math.max(0, Math.min(index, appState.queue.length - 1))
    : -1;
  persistPlayback();
  emit();
}

export function moveQueueIndex(from: number, to: number) {
  const n = appState.queue.length;
  if (from < 0 || from >= n || to < 0 || to >= n || from === to) return;
  const next = appState.queue.slice();
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  appState.queue = next;
  if (appState.queueIndex === from) appState.queueIndex = to;
  else if (from < appState.queueIndex && to >= appState.queueIndex) appState.queueIndex -= 1;
  else if (from > appState.queueIndex && to <= appState.queueIndex) appState.queueIndex += 1;
  persistPlayback();
  emit();
}

export function appendQueueTracks(tracks: DivineTrack[]) {
  if (!tracks.length) return;
  const existing = new Set(appState.queue.map((t) => t.id));
  const additions = tracks.filter((t) => !existing.has(t.id));
  if (!additions.length) return;
  appState.queue = [...appState.queue, ...additions];
  persistPlayback();
  emit();
}

export function setQueueSource(source: QueueSource | null) {
  appState.queueSource = source;
  persistPlayback();
  emit();
}

export function clearUpNext() {
  const cur = appState.queueIndex;
  if (cur < 0) {
    appState.queue = [];
    appState.queueIndex = -1;
  } else {
    appState.queue = [appState.queue[cur]];
    appState.queueIndex = 0;
  }
  persistPlayback();
  emit();
}
