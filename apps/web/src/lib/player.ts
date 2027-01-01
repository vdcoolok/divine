// Single global audio element and Web Audio graph for Divine.
// The Rust player only tracks metadata; actual sound comes from this element.

import {
  appState,
  onStateChange,
  setCurrentTrack,
  setPlaying,
  setQueue,
  selectQueueIndex,
  nextQueueIndex,
  setSpeedMode,
  set8DMode,
  setEqGainList,
  updateProgress,
  appendQueueTracks,
  setQueueSource,
} from "./state.ts";
import {
  playTrack as apiPlayTrack,
  pauseTrack as apiPauseTrack,
  resumeTrack as apiResumeTrack,
  stopTrack as apiStopTrack,
  setVolume as apiSetVolume,
  seek as apiSeek,
  getPlaybackState,
  prefetchTrackStream,
  recordListen as apiRecordListen,
  updateListen as apiUpdateListen,
} from "./api.ts";
import { getPlaylistTracksPage, getRadioTracks, getRadioContinuation } from "./api.ts";
import { readPlaylistTracks, writePlaylistTracks } from "./cache.ts";
import type { DivineTrack, PlaybackInfo } from "./api.ts";
import type { QueueSource, SpeedId } from "./state.ts";
import { log, logError, errorMessage, errorDetail } from "./logger.ts";
import { entryFor, maybeAutoDownload } from "./downloads.svelte.ts";
import { withMonochromeSession } from "./monochromeSession.svelte.ts";
import { clearStreamQuality, refreshStreamQuality } from "./streamQuality.svelte.ts";

export const SPEED_RATES: Record<SpeedId, number> = {
  slowed: 0.85,
  normal: 1,
  spedUp: 1.15,
  nightcore: 1.25,
};

const MIN_PLAYBACK_RATE = 0.25;
const MAX_PLAYBACK_RATE = 4;

export const EQ_FREQUENCIES = [60, 170, 310, 600, 1000, 3000, 6000, 12000, 14000, 16000];

const READY_STATE_NAMES = [
  "HAVE_NOTHING",
  "HAVE_METADATA",
  "HAVE_CURRENT_DATA",
  "HAVE_FUTURE_DATA",
  "HAVE_ENOUGH_DATA",
];
const NETWORK_STATE_NAMES = ["NETWORK_EMPTY", "NETWORK_IDLE", "NETWORK_LOADING", "NETWORK_NO_SOURCE"];
const MEDIA_ERROR_NAMES: Record<number, string> = {
  1: "MEDIA_ERR_ABORTED",
  2: "MEDIA_ERR_NETWORK",
  3: "MEDIA_ERR_DECODE",
  4: "MEDIA_ERR_SRC_NOT_SUPPORTED",
};

function safeUrl(url: string): string {
  if (!url) return "(none)";
  try {
    const base = typeof window !== "undefined" ? window.location.href : undefined;
    const parsed = new URL(url, base);
    if (parsed.pathname.startsWith("/stream/")) {
      return `${parsed.protocol}//${parsed.host}/stream/<redacted>`;
    }
    return `${parsed.protocol}//${parsed.host}${parsed.pathname}`;
  } catch {
    return url.slice(0, 160);
  }
}

function describeMediaError(error: MediaError | null): string {
  if (!error) return "none";
  const name = MEDIA_ERROR_NAMES[error.code] ?? `UNKNOWN_${error.code}`;
  return error.message ? `${name} (${error.code}): ${error.message}` : `${name} (${error.code})`;
}

function describeAudioElement(el: HTMLMediaElement | null): string {
  if (!el) return "audio=missing";
  return [
    `src=${safeUrl(el.currentSrc || el.src)}`,
    `readyState=${READY_STATE_NAMES[el.readyState] ?? el.readyState}`,
    `networkState=${NETWORK_STATE_NAMES[el.networkState] ?? el.networkState}`,
    `paused=${el.paused}`,
    `error=${describeMediaError(el.error)}`,
    `crossorigin=${el.getAttribute("crossorigin") ?? "none"}`,
  ].join(" · ");
}

function activeMediaElement(): HTMLMediaElement | null {
  return activeMedia ?? audio;
}

function isActiveMediaEvent(event: Event): boolean {
  const active = activeMediaElement();
  if (!active) return false;
  return (event.currentTarget ?? event.target) === active;
}

function resetMediaElement(el: HTMLMediaElement | null): void {
  if (!el) return;
  try {
    el.pause();
    el.removeAttribute("src");
    el.load();
  } catch {}
}

let audio: HTMLAudioElement | null = null;
let video: HTMLVideoElement | null = null;
let videoStage: HTMLElement | null = null;
let activeMedia: HTMLMediaElement | null = null;
let audioCtx: AudioContext | null = null;
let sourceNode: MediaElementAudioSourceNode | null = null;
let filterNodes: BiquadFilterNode[] = [];
let spatialSidePos: GainNode | null = null;
let spatialSideNeg: GainNode | null = null;
let spatialPseudoPos: GainNode | null = null;
let spatialPseudoNeg: GainNode | null = null;
let spatialMid: GainNode | null = null;
let compressorNode: DynamicsCompressorNode | null = null;
let pannerNode: StereoPannerNode | null = null;
let rotaryStereoGain: GainNode | null = null;
let rotaryMonoGain: GainNode | null = null;
let rotaryLeftGain: GainNode | null = null;
let rotaryRightGain: GainNode | null = null;
let gainNode: GainNode | null = null;
let lfoOsc: OscillatorNode | null = null;
let lfoGain: GainNode | null = null;
let lfoInv: GainNode | null = null;
let graphReady = false;
let graphFailed = false;
// WebKitGTK's GStreamer backend applies HTMLMediaElement.playbackRate through
// scaletempo (tempo changes, pitch preserved) and ignores preservesPitch=false.
// Other engines honor preservesPitch=false as a native tape-style resample.
// Do not stack an AudioWorklet pitch shifter on WebKitGTK: the stream is
// already tempo-adjusted, so feeding it through SoundTouch produces artifacts.
const IS_WEBKIT_GTK =
  typeof navigator !== "undefined" &&
  /Linux/.test(navigator.userAgent) &&
  /AppleWebKit/.test(navigator.userAgent) &&
  !/Android|Chrome|Chromium|Edg\//.test(navigator.userAgent);

let eqEnabled = true;
let tonePadX = 0;
let tonePadY = 0;
let tonePadBandwidth = "broad";
let balanceValue = 0;
let bitPerfectBypass = false;
let spatialEnabled = false;
let spatialWidth = 0.35;
let normalizeEnabled = false;
let dynamicStage = false;
let karaokeEnabled = false;
let karaokeVocals = 1;
let outputDevice = "";
let autoplaySimilar = true;
let dontRepeatSuggestions = false;
const suggestedIds = new Set<string>();
let livePlaybackRate = 1;
let lastSettingsPlaybackSpeed: number | null = null;

let allowCors = true;
let corsFallbackUsed = false;
let currentStreamUrl = "";
let currentStreamId = "";
let loadToken = 0;
let initialized = false;
let switchingTrack = false;
let pendingSeekMs: number | null = null;
let hasPlayed = false;

// Listen counting. A play is only recorded once the track has actually been
// heard for 20 seconds (or run to completion when it is shorter than that).
// Further progress extends the same play row so the final duration matches
// how much was really listened to.
const LISTEN_THRESHOLD_MS = 20_000;
const LISTEN_TICK_MS = 500;
const LISTEN_FLUSH_MS = 5_000;
let listenSession = 0;
let listenTrack: DivineTrack | null = null;
let listenTrackId = "";
let listenAccumMs = 0;
let listenPlayId: number | null = null;
let listenPending: Promise<number | null> | null = null;
let listenLastPosMs = 0;
let listenLastTickWall = 0;
let listenLastFlushMs = 0;
let listenTicker: ReturnType<typeof setInterval> | undefined;

function listenDurationMs(): number {
  return appState.durationMs || listenTrack?.duration_ms || appState.currentTrack?.duration_ms || 0;
}

function resetListenState(): void {
  listenSession += 1;
  listenTrack = null;
  listenTrackId = "";
  listenAccumMs = 0;
  listenPlayId = null;
  listenPending = null;
  listenLastPosMs = 0;
  listenLastTickWall = 0;
  listenLastFlushMs = 0;
}

function ensureListenRecorded(session: number): Promise<number | null> {
  if (listenPlayId != null) return Promise.resolve(listenPlayId);
  if (listenPending) return listenPending;
  const trackId = listenTrackId;
  if (!trackId) return Promise.resolve(null);
  const initial = Math.max(0, listenAccumMs);
  listenPending = apiRecordListen(trackId, initial, false)
    .then((id) => {
      if (session === listenSession) listenPlayId = id;
      return id;
    })
    .catch(() => {
      if (session === listenSession) listenPending = null;
      return null;
    });
  return listenPending;
}

function flushListenProgress(): void {
  const id = listenPlayId;
  if (id != null) {
    const accum = Math.max(0, listenAccumMs);
    if (accum <= listenLastFlushMs) return;
    listenLastFlushMs = accum;
    void apiUpdateListen(id, accum, false).catch(() => {});
    return;
  }
  const pending = listenPending;
  if (pending) {
    const accum = Math.max(0, listenAccumMs);
    void pending
      .then((resolvedId) => {
        if (resolvedId != null && accum > 0) return apiUpdateListen(resolvedId, accum, false);
      })
      .catch(() => {});
  }
}

async function finalizeListen(
  trackId: string,
  playId: number | null,
  pending: Promise<number | null> | null,
  accumMs: number,
  completed: boolean,
): Promise<void> {
  try {
    let id = playId;
    if (id == null && pending) {
      id = await pending.catch(() => null);
    }
    if (id != null) {
      await apiUpdateListen(id, accumMs, completed);
    } else {
      await apiRecordListen(trackId, accumMs, completed);
    }
  } catch (e) {
    log("warn", "Player", "listen sync failed", errorDetail(e));
  }
}

function endListenSession(completed: boolean): void {
  const trackId = listenTrackId;
  if (!trackId) return;
  const accumMs = Math.max(0, listenAccumMs);
  const duration = listenDurationMs();
  const playId = listenPlayId;
  const pending = listenPending;
  const shouldCount =
    playId != null ||
    pending != null ||
    accumMs >= LISTEN_THRESHOLD_MS ||
    (completed && (duration <= 0 || duration < LISTEN_THRESHOLD_MS));
  resetListenState();
  if (!shouldCount) return;
  void finalizeListen(trackId, playId, pending, accumMs, completed);
}

function beginListen(track: DivineTrack | null | undefined): void {
  if (listenTrackId) endListenSession(false);
  resetListenState();
  if (!track?.id) return;
  listenTrack = track;
  listenTrackId = track.id;
  listenLastPosMs = 0;
  listenLastTickWall = nowMs();
}

function tickListen(): void {
  const track = appState.currentTrack;
  if (!track?.id) return;
  if (listenTrackId !== track.id) beginListen(track);
  if (!listenTrackId) return;
  const now = nowMs();
  const pos = Math.max(0, currentPlaybackMs());
  const prevWall = listenLastTickWall;
  listenLastTickWall = now;
  if (appState.isPlaying && prevWall > 0) {
    const wall = Math.max(0, now - prevWall);
    const delta = pos - listenLastPosMs;
    if (delta > 0 && wall > 0) {
      // Seeks jump far more than real playback could move in one tick; those
      // should not count as listening, but genuine playback does.
      const rate = Math.max(1, effectivePlaybackRate());
      const maxExpected = wall * rate * 1.75 + 350;
      if (delta <= maxExpected) listenAccumMs += delta;
    }
  }
  listenLastPosMs = pos;
  if (
    listenPlayId == null &&
    listenPending == null &&
    listenAccumMs >= LISTEN_THRESHOLD_MS
  ) {
    void ensureListenRecorded(listenSession);
  }
  if (listenPlayId != null && listenAccumMs - listenLastFlushMs >= LISTEN_FLUSH_MS) {
    flushListenProgress();
  }
}

function startListenTicker(): void {
  if (listenTicker) return;
  listenTicker = setInterval(tickListen, LISTEN_TICK_MS);
}

const STREAM_CACHE_TTL_MS = 8 * 60 * 1000;
const PREFETCH_DEPTH = 4;
const streamCache = new Map<string, { url: string; at: number }>();
const prefetching = new Set<string>();

function cachedStreamFor(trackId: string): string | null {
  const entry = streamCache.get(trackId);
  if (!entry) return null;
  if (Date.now() - entry.at > STREAM_CACHE_TTL_MS) {
    streamCache.delete(trackId);
    return null;
  }
  return entry.url;
}

function prefetchTrack(track: DivineTrack): void {
  if (!track?.id || prefetching.has(track.id) || cachedStreamFor(track.id)) return;
  const currentId = appState.currentTrack?.id ?? "";
  if (track.id === currentId) return;
  prefetching.add(track.id);
  withMonochromeSession(track, () => prefetchTrackStream(track))
    .then((url) => {
      if (!url) return;
      streamCache.set(track.id, { url, at: Date.now() });
    })
    .catch(() => {})
    .finally(() => {
      prefetching.delete(track.id);
    });
}

export function prefetchQueueTracks(): void {
  const queue = appState.queue;
  if (!queue || queue.length === 0) return;
  if (nativeMode) {
    void fillNativeAhead();
    return;
  }
  const currentId = appState.currentTrack?.id ?? "";
  const start = Math.max(0, appState.queueIndex);
  for (let offset = 1; offset <= PREFETCH_DEPTH; offset += 1) {
    const next = queue[start + offset];
    if (!next) break;
    if (next.id === currentId) continue;
    prefetchTrack(next);
  }
}

function clamp01(v: number) {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(1, v));
}

interface DivinePlaybackBridge {
  isAvailable(): boolean;
  setPlaylist(payload: string): void;
  appendTracks(payload: string): void;
  play(): void;
  pause(): void;
  toggle(): void;
  stop(): void;
  next(): void;
  previous(): void;
  seekTo(ms: number): void;
  setSpeed(rate: number): void;
  setVolume(volume: number): void;
  setRepeat(mode: string): void;
  getState(): string;
  getDspCapabilities?: () => string;
}

interface NativePlaybackSnapshot {
  currentIndex?: number;
  count?: number;
  currentQueueIndex?: number;
  lastQueueIndex?: number;
  mediaId?: string;
  id?: string;
  title?: string;
  artist?: string;
  album?: string;
  durationMs?: number;
  thumbnail?: string;
  source?: string;
  positionMs?: number;
  isPlaying?: boolean;
  playWhenReady?: boolean;
  playbackState?: number;
  speed?: number;
  volume?: number;
  repeat?: string;
  error?: string;
}

const NATIVE_AHEAD = 15;
let nativeMode = false;
let nativeVideoActive = false;
let nativeEpoch = 0;
let nativeAppendCursor = -1;
let nativeFillBusy = false;
let nativeFillAgain = false;
let nativeSnapshot: NativePlaybackSnapshot = {};
let nativeSnapshotAt = 0;
let nativeCurrentUrl = "";
let nativeCurrentId = "";
let nativeLastPushedRepeat = "";
let nativeErrorStreak = 0;
let nativeLastErrorAt = 0;
let nativePendingStart: { token: number } | null = null;
let nativeExpectingId = "";
let nativeExpectingQueueIndex = -1;
let nativeExpectingUntil = 0;
let nativeAdvanceBusy = false;
let rustNative = false;
let rustNativePoll: ReturnType<typeof setInterval> | undefined;
let rustNativeAdvanceBusy = false;
let rustNativeClockMs = 0;
let rustNativeClockAt = 0;
let rustNativeResumeEpoch = 0;
let rustNativeResumeTimer: ReturnType<typeof setTimeout> | undefined;

const RUST_NATIVE_RESUME_VERIFY_MS = 1500;

function syncRustNativeClock(positionMs: number): void {
  rustNativeClockMs = Math.max(0, positionMs);
  rustNativeClockAt = nowMs();
}

function extrapolateRustNativeClock(): number {
  if (rustNativeClockAt <= 0) return appState.positionMs ?? 0;
  if (!appState.isPlaying) return rustNativeClockMs;
  const elapsed = Math.max(0, nowMs() - rustNativeClockAt);
  return rustNativeClockMs + elapsed * effectivePlaybackRate();
}

function clearNativeStartExpectation(): void {
  nativeExpectingId = "";
  nativeExpectingQueueIndex = -1;
  nativeExpectingUntil = 0;
}

function nativeQueueIndexFor(track: DivineTrack, explicitIndex?: number): number {
  const index = typeof explicitIndex === "number" && Number.isFinite(explicitIndex)
    ? Math.trunc(explicitIndex)
    : appState.queueIndex;
  if (
    index >= 0 &&
    index < appState.queue.length &&
    appState.queue[index]?.id === track.id
  ) {
    return index;
  }
  const found = appState.queue.findIndex((item) => item?.id === track.id);
  if (found >= 0) return found;
  return Math.max(0, Math.min(index < 0 ? 0 : index, Math.max(0, appState.queue.length - 1)));
}

function nativeSnapshotIsStale(snap: NativePlaybackSnapshot, event: string): boolean {
  if (nativePendingStart) return true;
  if (!nativeExpectingId) return false;
  if (nowMs() > nativeExpectingUntil) {
    clearNativeStartExpectation();
    return false;
  }
  const id = String(snap.id || snap.mediaId || "");
  if (!id) return event === "stop";
  if (id !== nativeExpectingId) return true;
  const snapQueueIndex = typeof snap.currentQueueIndex === "number" ? snap.currentQueueIndex : -1;
  if (
    snapQueueIndex >= 0 &&
    nativeExpectingQueueIndex >= 0 &&
    snapQueueIndex !== nativeExpectingQueueIndex
  ) {
    return true;
  }
  clearNativeStartExpectation();
  return false;
}

function nativeBridge(): DivinePlaybackBridge | null {
  if (typeof window === "undefined") return null;
  const bridge = (window as any).DivinePlayback;
  if (!bridge || typeof bridge.setPlaylist !== "function") return null;
  return bridge as DivinePlaybackBridge;
}

export interface AudioDspCapabilities {
  native: boolean;
  eq: boolean;
  spatial: boolean;
  fx8d: boolean;
  karaoke: boolean;
  normalize: boolean;
  detail: string;
}

/** Runtime DSP support for the active playback backend. Native Android Media3
 * playback only exposes speed, volume, and repeat, so DSP controls must reflect
 * that instead of toggling a graph that never receives audio. */
export function audioDspCapabilities(): AudioDspCapabilities {
  const bridge = nativeBridge();
  if (!nativeMode && !bridge) {
    return { native: false, eq: true, spatial: true, fx8d: true, karaoke: true, normalize: true, detail: "" };
  }
  try {
    const raw = bridge?.getDspCapabilities?.();
    if (typeof raw === "string" && raw.trim()) {
      const parsed = JSON.parse(raw);
      return {
        native: true,
        eq: !!parsed.eq,
        spatial: !!parsed.spatial,
        fx8d: !!parsed.fx8d,
        karaoke: !!parsed.karaoke,
        normalize: !!parsed.normalize,
        detail:
          typeof parsed.detail === "string"
            ? parsed.detail
            : "Android native playback handles speed, volume, and repeat only.",
      };
    }
  } catch {}
  return {
    native: true,
    eq: false,
    spatial: false,
    fx8d: false,
    karaoke: false,
    normalize: false,
    detail: "Android native playback handles speed, volume, and repeat only.",
  };
}

function nowMs(): number {
  return typeof performance !== "undefined" && typeof performance.now === "function" ? performance.now() : Date.now();
}

function parseNativeState(raw: string | null | undefined): NativePlaybackSnapshot | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object") return parsed as NativePlaybackSnapshot;
  } catch {}
  return null;
}

function nativeEffectivePlaying(snap: NativePlaybackSnapshot): boolean {
  if (snap.isPlaying) return true;
  if (!snap.playWhenReady) return false;
  const stateVal = typeof snap.playbackState === "number" ? snap.playbackState : 0;
  return stateVal === 2 || stateVal === 3 || stateVal === 0;
}

function nativeTrackPayload(track: DivineTrack, queueIndex: number, url: string) {
  return {
    id: track.id,
    queueIndex,
    url,
    title: track.title ?? "",
    artist: track.artist ?? "",
    album: track.album ?? "",
    durationMs: track.duration_ms ?? 0,
    thumbnail: track.thumbnail ?? "",
    source: track.source ?? "youtube_music",
  };
}

async function nativeResolveUrl(track: DivineTrack): Promise<string> {
  const cached = cachedStreamFor(track.id);
  if (cached) return cached;
  const url = await withMonochromeSession(track, () => prefetchTrackStream(track));
  const finalUrl = url ?? "";
  if (finalUrl) streamCache.set(track.id, { url: finalUrl, at: Date.now() });
  return finalUrl;
}

function clampPlaybackRate(rate: number): number {
  if (!Number.isFinite(rate)) return 1;
  return Math.max(MIN_PLAYBACK_RATE, Math.min(MAX_PLAYBACK_RATE, rate));
}

function effectivePlaybackRate(): number {
  return clampPlaybackRate(bitPerfectBypass ? 1 : livePlaybackRate);
}

function presetForRate(rate: number): SpeedId | null {
  for (const id of Object.keys(SPEED_RATES) as SpeedId[]) {
    if (Math.abs(SPEED_RATES[id] - rate) < 0.0001) return id;
  }
  return null;
}

function applyNativeSpeed(): void {
  if (!nativeMode) return;
  const rate = effectivePlaybackRate();
  try {
    nativeBridge()?.setSpeed(rate);
  } catch {}
  if (nativeSnapshot.id || nativeSnapshot.mediaId) nativeSnapshot.speed = rate;
}

async function startNativeTrack(track: DivineTrack, positionMs = 0, explicitIndex?: number): Promise<void> {
  const bridge = nativeBridge();
  if (!bridge) throw new Error("native playback bridge unavailable");
  const token = ++loadToken;
  nativeEpoch += 1;
  const queueIndex = nativeQueueIndexFor(track, explicitIndex);
  nativePendingStart = { token };
  nativeExpectingId = track.id;
  nativeExpectingQueueIndex = queueIndex;
  nativeExpectingUntil = nowMs() + 15000;
  nativeAppendCursor = queueIndex;
  nativeFillAgain = false;
  setCurrentTrack(track);
  clearStreamQuality();
  void maybeAutoDownload(track);
  setPlaying(false);
  const cachedUrl = cachedStreamFor(track.id);
  const requestTrack = cachedUrl && !track.stream_url ? { ...track, stream_url: cachedUrl } : track;
  log("info", "Player", `native play requested · ${track.title} — ${track.artist}`, `id=${track.id} source=${track.source} cached=${!!cachedUrl}`);
  let info: PlaybackInfo;
  try {
    info = await withMonochromeSession(requestTrack, () => apiPlayTrack(requestTrack));
  } catch (e) {
    if (token === loadToken) {
      nativePendingStart = null;
      clearNativeStartExpectation();
    }
    throw e;
  }
  if (token !== loadToken) return;
  const resolved: DivineTrack = info.track ?? requestTrack;
  const url = resolved.stream_url ?? requestTrack.stream_url ?? "";
  if (!url) {
    nativePendingStart = null;
    clearNativeStartExpectation();
    throw new Error("No stream URL resolved for track");
  }
  const resolvedIndex = (() => {
    if (appState.queue[queueIndex]?.id === resolved.id) return queueIndex;
    const found = appState.queue.findIndex((item) => item?.id === resolved.id);
    return found >= 0 ? found : queueIndex;
  })();
  nativeAppendCursor = resolvedIndex;
  nativeExpectingQueueIndex = resolvedIndex;
  setCurrentTrack(resolved);
  nativeCurrentUrl = url;
  nativeCurrentId = resolved.id;
  refreshStreamQuality(resolved.id, url);
  nativeLastPushedRepeat = appState.repeat;
  nativeErrorStreak = 0;
  streamCache.set(resolved.id, { url, at: Date.now() });
  const speed = effectivePlaybackRate();
  const volume = clamp01(appState.volume);
  const startPos = Math.max(0, positionMs);
  nativePendingStart = null;
  bridge.setPlaylist(JSON.stringify({
    tracks: [nativeTrackPayload(resolved, resolvedIndex, url)],
    startIndex: 0,
    positionMs: startPos,
    speed,
    volume,
    repeat: appState.repeat,
    autoplay: true,
  }));
  beginListen(resolved);
  nativeSnapshot = {
    id: resolved.id,
    mediaId: resolved.id,
    currentQueueIndex: resolvedIndex,
    title: resolved.title,
    artist: resolved.artist,
    album: resolved.album,
    durationMs: resolved.duration_ms ?? 0,
    thumbnail: resolved.thumbnail ?? "",
    source: resolved.source,
    positionMs: startPos,
    isPlaying: true,
    playWhenReady: true,
    playbackState: 2,
    speed,
    volume,
    repeat: appState.repeat,
  };
  nativeSnapshotAt = nowMs();
  setPlaying(true);
  updateProgress(startPos, resolved.duration_ms ?? 0);
  void fillNativeAhead();
}

async function playNativeVideo(
  track: DivineTrack,
  positionMs = 0,
): Promise<void> {
  const bridge = nativeBridge();
  if (!bridge || !video) throw new Error("native video playback unavailable");
  const token = ++loadToken;
  nativeEpoch += 1;
  nativeVideoActive = true;
  switchingTrack = true;
  if (activeMedia === video) resetMediaElement(video);
  switchingTrack = false;
  setCurrentTrack(track);
  clearStreamQuality();
  void maybeAutoDownload(track);
  setPlaying(false);
  const cachedUrl = cachedStreamFor(track.id);
  const requestTrack = cachedUrl && !track.stream_url ? { ...track, stream_url: cachedUrl } : track;
  log("info", "Player", `native video play requested · ${track.title} — ${track.artist}`, `id=${track.id} source=${track.source} cached=${!!cachedUrl}`);
  let info: PlaybackInfo;
  try {
    info = await withMonochromeSession(requestTrack, () => apiPlayTrack(requestTrack));
  } catch (e) {
    if (token === loadToken) {
      switchingTrack = false;
      nativeVideoActive = false;
      if (activeMedia === video) activeMedia = null;
    }
    throw e;
  }
  if (token !== loadToken) return;
  const resolved: DivineTrack = info.track ?? requestTrack;
  const url = resolved.stream_url ?? requestTrack.stream_url ?? "";
  if (!url) {
    switchingTrack = false;
    nativeVideoActive = false;
    if (activeMedia === video) activeMedia = null;
    throw new Error("No stream URL resolved for track");
  }
  setCurrentTrack(resolved);
  nativeCurrentUrl = url;
  nativeCurrentId = resolved.id;
  currentStreamUrl = url;
  currentStreamId = resolved.id;
  refreshStreamQuality(resolved.id, url);
  streamCache.set(resolved.id, { url, at: Date.now() });
  const startPos = Math.max(0, positionMs);
  activeMedia = video;
  nativeSnapshot = {};
  nativeSnapshotAt = 0;
  nativePendingStart = null;
  clearNativeStartExpectation();
  try {
    bridge.stop();
  } catch {}
  hasPlayed = false;
  corsFallbackUsed = false;
  switchingTrack = true;
  beginListen(resolved);
  prefetchQueueTracks();
  video.removeAttribute("crossorigin");
  applySpeed();
  applyVolume();
  pendingSeekMs = startPos > 0 ? startPos : null;
  updateProgress(startPos, resolved.duration_ms ?? 0);
  video.src = url;
  video.load();
  switchingTrack = false;
  try {
    await video.play();
  } catch (e) {
    if (token !== loadToken) return;
    nativeVideoActive = false;
    activeMedia = null;
    nativeSnapshot = {};
    nativeSnapshotAt = 0;
    nativeCurrentUrl = "";
    nativeCurrentId = "";
    currentStreamUrl = "";
    currentStreamId = "";
    resetMediaElement(video);
    setPlaying(false);
    throw e;
  }
  if (token !== loadToken) return;
  log("debug", "Player", "native video.play() resolved", describeAudioElement(video));
  if (!video.paused) setPlaying(true);
  updateMediaSession(resolved);
}

async function fillNativeAhead(): Promise<void> {
  const bridge = nativeBridge();
  if (!nativeMode || nativeVideoActive || !bridge) return;
  if (nativeFillBusy) {
    nativeFillAgain = true;
    return;
  }
  nativeFillBusy = true;
  const epoch = nativeEpoch;
  try {
    let guard = 0;
    while (guard++ < 48) {
      if (!nativeMode || epoch !== nativeEpoch) return;
      const cur = appState.queueIndex;
      if (cur < 0) return;
      if (nativeAppendCursor < cur) nativeAppendCursor = cur;
      const wantUntil = cur + NATIVE_AHEAD;
      if (nativeAppendCursor >= wantUntil) return;
      const idx = nativeAppendCursor + 1;
      if (idx >= appState.queue.length) {
        const source = appState.queueSource;
        if (source?.hasMore && !source.loading) {
          const added = await loadMoreQueue();
          if (!nativeMode || epoch !== nativeEpoch) return;
          if (added > 0) continue;
        }
        return;
      }
      const track = appState.queue[idx];
      if (!track) return;
      let url = "";
      try {
        url = await nativeResolveUrl(track);
      } catch {
        url = "";
      }
      if (!nativeMode || epoch !== nativeEpoch) return;
      if (url) {
        try {
          bridge.appendTracks(JSON.stringify({ tracks: [nativeTrackPayload(track, idx, url)] }));
        } catch (e) {
          logError("Player", "native appendTracks failed", e);
          return;
        }
      } else {
        log("warn", "Player", `native skipped unresolved track · ${track.title}`, `id=${track.id}`);
      }
      nativeAppendCursor = idx;
    }
  } finally {
    nativeFillBusy = false;
    if (nativeFillAgain) {
      nativeFillAgain = false;
      if (nativeMode) void fillNativeAhead();
    }
  }
}

async function handleNativeEnded(): Promise<void> {
  if (!nativeMode) return;
  const endedTrack = appState.currentTrack;
  endListenSession(true);
  if (appState.repeat === "one") {
    if (endedTrack) beginListen(endedTrack);
    return;
  }
  if (nativeAdvanceBusy) return;
  nativeAdvanceBusy = true;
  try {
    const epoch = nativeEpoch;
    let next = nextQueueIndex(1);
    if (next === null && appState.queueSource?.hasMore) {
      await loadMoreQueue();
      if (epoch !== nativeEpoch) return;
      next = nextQueueIndex(1);
    }
    if (next === null && appState.repeat === "all" && appState.queue.length > 0) {
      next = 0;
    }
    if (next !== null && appState.queue[next]) {
      const track = appState.queue[next];
      selectQueueIndex(next);
      try {
        await startNativeTrack(track, 0, next);
      } catch (e) {
        setPlaying(false);
        logError("Player", "native advance after ended failed", e);
      }
      return;
    }
    setPlaying(false);
    updateProgress(0, appState.currentTrack?.duration_ms ?? 0);
    apiStopTrack().catch(() => {});
  } finally {
    nativeAdvanceBusy = false;
  }
}

async function handleNativeError(snap: NativePlaybackSnapshot): Promise<void> {
  const now = nowMs();
  if (now - nativeLastErrorAt > 30000) nativeErrorStreak = 0;
  nativeLastErrorAt = now;
  nativeErrorStreak += 1;
  log("error", "Player", `native playback error: ${snap.error ?? "unknown"}`, `track=${snap.id ?? snap.mediaId ?? ""}`);
  if (nativeErrorStreak > 4) {
    setPlaying(false);
    return;
  }
  if (nativeAdvanceBusy) return;
  nativeAdvanceBusy = true;
  try {
    const epoch = nativeEpoch;
    let next = nextQueueIndex(1);
    if (next === null && appState.queueSource?.hasMore) {
      await loadMoreQueue();
      if (epoch !== nativeEpoch) return;
      next = nextQueueIndex(1);
    }
    if (next !== null && appState.queue[next]) {
      const track = appState.queue[next];
      selectQueueIndex(next);
      try {
        await startNativeTrack(track, 0, next);
      } catch (e) {
        setPlaying(false);
        logError("Player", "native advance after error failed", e);
      }
      return;
    }
    setPlaying(false);
    updateProgress(0, 0);
    apiStopTrack().catch(() => {});
  } finally {
    nativeAdvanceBusy = false;
  }
}

function applyNativeSnapshot(snap: NativePlaybackSnapshot, event: string): void {
  if (!nativeMode || nativeVideoActive) return;
  if (nativeSnapshotIsStale(snap, event)) return;
  const id = String(snap.id || snap.mediaId || "");
  if (!id) {
    if (event === "stop") {
      nativeSnapshot = {};
      nativeCurrentId = "";
      nativeCurrentUrl = "";
      clearStreamQuality();
      setPlaying(false);
      updateProgress(0, 0);
    }
    return;
  }
  const prevId = appState.currentTrack?.id ?? "";
  const prevQueueIndex = appState.queueIndex;
  const queueIndex = typeof snap.currentQueueIndex === "number" ? snap.currentQueueIndex : -1;
  let track: DivineTrack | null = null;
  if (queueIndex >= 0 && queueIndex < appState.queue.length) {
    const candidate = appState.queue[queueIndex];
    if (candidate && candidate.id === id) track = candidate;
  }
  if (!track && appState.currentTrack?.id === id) track = appState.currentTrack;
  if (!track) {
    track = {
      id,
      title: snap.title ?? "",
      artist: snap.artist ?? "",
      album: snap.album ?? "",
      duration_ms: snap.durationMs ?? 0,
      thumbnail: snap.thumbnail ?? null,
      color: null,
      source: (snap.source as any) ?? "youtube_music",
      stream_url: null,
    };
  }
  const changed = prevId !== id || prevQueueIndex !== queueIndex;
  nativeSnapshot = snap;
  nativeSnapshotAt = nowMs();
  nativeCurrentId = id;
  const snapshotUrl = cachedStreamFor(id)?.url ?? "";
  if (changed) {
    if (snapshotUrl) refreshStreamQuality(id, snapshotUrl);
    else clearStreamQuality();
  }
  if (queueIndex >= 0 && queueIndex < appState.queue.length && appState.queueIndex !== queueIndex) {
    selectQueueIndex(queueIndex);
  }
  if (changed || !appState.currentTrack) setCurrentTrack(track);
  const playing = nativeEffectivePlaying(snap);
  if (appState.isPlaying !== playing) setPlaying(playing);
  const duration = snap.durationMs && snap.durationMs > 0 ? snap.durationMs : (track.duration_ms ?? 0);
  updateProgress(Math.max(0, snap.positionMs ?? 0), duration);
  if (playing) nativeErrorStreak = 0;
  if (event === "track" || changed) void fillNativeAhead();
  if (event === "error") void handleNativeError(snap);
  else if (event === "ended") void handleNativeEnded();
}

function syncFromNativeState(): void {
  const bridge = nativeBridge();
  if (!nativeMode || nativeVideoActive || !bridge) return;
  let snap: NativePlaybackSnapshot | null = null;
  try {
    snap = parseNativeState(bridge.getState());
  } catch {
    snap = null;
  }
  if (!snap) return;
  const id = String(snap.id || snap.mediaId || "");
  if (!id) return;
  if (nativeSnapshotIsStale(snap, "poll")) return;
  const prevId = String(nativeSnapshot.id || nativeSnapshot.mediaId || "");
  const prevQueueIndex = nativeSnapshot.currentQueueIndex ?? -1;
  const queueChanged =
    (snap.currentQueueIndex ?? -1) !== prevQueueIndex || id !== prevId || id !== nativeCurrentId;
  if (queueChanged) {
    applyNativeSnapshot(snap, "poll-track");
    return;
  }
  nativeSnapshot = snap;
  nativeSnapshotAt = nowMs();
  const playing = nativeEffectivePlaying(snap);
  if (appState.isPlaying !== playing) setPlaying(playing);
  const track = appState.currentTrack;
  const duration = snap.durationMs && snap.durationMs > 0 ? snap.durationMs : (track?.duration_ms ?? 0);
  updateProgress(Math.max(0, snap.positionMs ?? 0), duration);
}

function onNativePlayerEvent(event: Event): void {
  if (nativeVideoActive) return;
  const detail = (event as CustomEvent).detail;
  if (!detail) return;
  const eventName = typeof detail.event === "string" ? detail.event : "state";
  const snap = detail.state && typeof detail.state === "object" ? (detail.state as NativePlaybackSnapshot) : null;
  if (!snap) return;
  applyNativeSnapshot(snap, eventName);
}

function syncNativeSettings(): void {
  if (!nativeMode || nativeVideoActive) return;
  const bridge = nativeBridge();
  if (!bridge) return;
  if (!appState.currentTrack) return;
  if (!nativeSnapshot.id && !nativeSnapshot.mediaId) return;
  if (appState.repeat === nativeLastPushedRepeat) return;
  nativeLastPushedRepeat = appState.repeat;
  try {
    bridge.setRepeat(appState.repeat);
  } catch {}
}

function stopRustNativePoll(): void {
  if (rustNativePoll) {
    clearInterval(rustNativePoll);
    rustNativePoll = undefined;
  }
}

function clearRustNativeResumeWatch(): void {
  rustNativeResumeEpoch += 1;
  if (rustNativeResumeTimer) {
    clearTimeout(rustNativeResumeTimer);
    rustNativeResumeTimer = undefined;
  }
}

function stopRustNative(): void {
  clearRustNativeResumeWatch();
  stopRustNativePoll();
  rustNative = false;
  rustNativeClockAt = 0;
}

function capRustNativePosition(positionMs: number): number {
  const duration = appState.durationMs || appState.currentTrack?.duration_ms || 0;
  const clamped = Math.max(0, positionMs);
  return duration > 0 ? Math.min(clamped, duration) : clamped;
}

function rustNativeResumeStillPending(info: PlaybackInfo | null, pausedAt: number): boolean {
  if (!info || info.ended) return false;
  return info.state !== "playing" || (info.position_ms ?? 0) <= pausedAt;
}

function waitRustNativeAdvance(epoch: number, trackId: string, pausedAt: number, attempt: number): Promise<void> {
  return new Promise((resolve) => {
    rustNativeResumeTimer = setTimeout(() => {
      rustNativeResumeTimer = undefined;
      if (epoch !== rustNativeResumeEpoch || !rustNative || appState.currentTrack?.id !== trackId) {
        resolve();
        return;
      }
      getPlaybackState()
        .then((playback) => {
          if (epoch !== rustNativeResumeEpoch || !rustNative || appState.currentTrack?.id !== trackId) {
            resolve();
            return;
          }
          if (!rustNativeResumeStillPending(playback, pausedAt)) {
            resolve();
            return;
          }
          if (attempt >= 1) {
            setPlaying(false);
            apiPauseTrack().catch(() => {});
            logError(
              "Player",
              `playback stalled after resume: track=${trackId} position=${playback?.position_ms ?? 0}ms pausedAt=${Math.round(pausedAt)}ms`,
              `state=${playback?.state ?? "unknown"}`,
            );
            resolve();
            return;
          }
          resolve(verifyRustNativeResume(epoch, trackId, pausedAt, attempt + 1));
        })
        .catch((err) => {
          if (epoch !== rustNativeResumeEpoch || !rustNative || appState.currentTrack?.id !== trackId) {
            resolve();
            return;
          }
          if (attempt >= 1) {
            setPlaying(false);
            apiPauseTrack().catch(() => {});
            logError("Player", "playback resume state unavailable", err);
            resolve();
            return;
          }
          resolve(verifyRustNativeResume(epoch, trackId, pausedAt, attempt + 1));
        });
    }, RUST_NATIVE_RESUME_VERIFY_MS);
  });
}

async function verifyRustNativeResume(epoch: number, trackId: string, pausedAt: number, attempt: number): Promise<void> {
  if (epoch !== rustNativeResumeEpoch || !rustNative || appState.currentTrack?.id !== trackId) return;
  if (attempt > 0) {
    try {
      await apiSeek(Math.round(capRustNativePosition(pausedAt)));
    } catch {}
    if (epoch !== rustNativeResumeEpoch || !rustNative || appState.currentTrack?.id !== trackId) return;
  }
  try {
    await apiResumeTrack();
  } catch (err) {
    if (epoch !== rustNativeResumeEpoch || !rustNative || appState.currentTrack?.id !== trackId) return;
    if (attempt >= 1) {
      setPlaying(false);
      apiPauseTrack().catch(() => {});
      logError("Player", "playback resume failed", err);
      return;
    }
    await verifyRustNativeResume(epoch, trackId, pausedAt, attempt + 1);
    return;
  }
  if (epoch !== rustNativeResumeEpoch || !rustNative || appState.currentTrack?.id !== trackId) return;
  syncRustNativeClock(pausedAt);
  setPlaying(true);
  await waitRustNativeAdvance(epoch, trackId, pausedAt, attempt);
}

function startRustNativeResume(): void {
  const track = appState.currentTrack;
  if (!track || !rustNative) return;
  clearRustNativeResumeWatch();
  const epoch = rustNativeResumeEpoch;
  const pausedAt = capRustNativePosition(appState.positionMs);
  syncRustNativeClock(pausedAt);
  setPlaying(true);
  void verifyRustNativeResume(epoch, track.id, pausedAt, 0);
}

function startRustNativePoll(): void {
  stopRustNativePoll();
  rustNativePoll = setInterval(() => {
    if (!rustNative) {
      stopRustNativePoll();
      return;
    }
    getPlaybackState()
      .then((info) => {
        if (!rustNative || !info) return;
        const track = appState.currentTrack;
        const duration = info.track?.duration_ms ?? track?.duration_ms ?? appState.durationMs ?? 0;
        if (info.ended) {
          void handleRustNativeEnded();
          return;
        }
        const playing = info.state === "playing";
        const position = Math.max(0, info.position_ms ?? 0);
        if (appState.isPlaying !== playing) setPlaying(playing);
        syncRustNativeClock(position);
        updateProgress(position, duration);
      })
      .catch(() => {});
  }, 200);
}

async function handleRustNativeEnded(): Promise<void> {
  if (!rustNative || rustNativeAdvanceBusy) return;
  clearRustNativeResumeWatch();
  rustNativeAdvanceBusy = true;
  const token = loadToken;
  endListenSession(true);
  try {
    const track = appState.currentTrack;
    if (!track) {
      stopRustNative();
      return;
    }
    if (appState.repeat === "one") {
      apiSeek(0).catch(() => {});
      apiResumeTrack().catch(() => {});
      setPlaying(true);
      updateProgress(0, track.duration_ms ?? 0);
      beginListen(track);
      return;
    }
    let next = nextQueueIndex(1);
    if (next === null && appState.queueSource?.hasMore) {
      await loadMoreQueue();
      if (token !== loadToken || !rustNative) return;
      next = nextQueueIndex(1);
    }
    if (next === null && appState.repeat === "all" && appState.queue.length > 0) next = 0;
    if (next !== null && appState.queue[next]) {
      const nextTrack = appState.queue[next];
      selectQueueIndex(next);
      await playNow(nextTrack, undefined, next, appState.queueSource ?? null);
      return;
    }
    stopRustNative();
    setPlaying(false);
    updateProgress(0, track.duration_ms ?? 0);
    apiStopTrack().catch(() => {});
  } finally {
    rustNativeAdvanceBusy = false;
  }
}

function initNativePlayer(): void {
  nativeMode = true;
  window.addEventListener("divine-native-player", onNativePlayerEvent as EventListener);
  onStateChange(() => syncNativeSettings());
  syncFromNativeState();
  setInterval(() => {
    if (!nativeMode) return;
    syncFromNativeState();
  }, 500);
  log("info", "Player", "Android native Media3 playback bridge active");
}

async function toggleNativePlayback(): Promise<void> {
  const bridge = nativeBridge();
  const track = appState.currentTrack;
  if (!bridge || !track) return;
  if (appState.isPlaying) {
    bridge.pause();
    setPlaying(false);
    flushListenProgress();
    nativeSnapshot.isPlaying = false;
    nativeSnapshot.playWhenReady = false;
    nativeSnapshotAt = nowMs();
    apiPauseTrack().catch(() => {});
    return;
  }
  if (nativeCurrentId && nativeCurrentId === track.id) {
    bridge.play();
    setPlaying(true);
    nativeSnapshot.isPlaying = true;
    nativeSnapshot.playWhenReady = true;
    nativeSnapshotAt = nowMs();
    apiResumeTrack().catch(() => {});
    return;
  }
  await startNativeTrack(track);
}

function updateMediaSession(track: DivineTrack | null) {
  try {
    const ms = (navigator as any).mediaSession;
    if (!ms || typeof MediaMetadata === "undefined") return;
    if (!track) {
      ms.metadata = null;
      return;
    }
    ms.metadata = new MediaMetadata({
      title: track.title,
      artist: track.artist,
      album: track.album,
      artwork: track.thumbnail ? [{ src: track.thumbnail, sizes: "512x512", type: "image/jpeg" }] : [],
    });
  } catch {}
}

function applySpeed() {
  const el = activeMediaElement();
  if (!el) return;
  const rate = effectivePlaybackRate();
  const anyEl = el as any;
  // WebKitGTK keeps preservesPitch=true so GStreamer uses scaletempo for
  // smooth tempo changes; other engines use preservesPitch=false so their
  // native resampler changes pitch with speed like a tape player.
  anyEl.preservesPitch = IS_WEBKIT_GTK;
  anyEl.webkitPreservesPitch = IS_WEBKIT_GTK;
  anyEl.mozPreservesPitch = IS_WEBKIT_GTK;
  el.defaultPlaybackRate = rate;
  el.playbackRate = rate;
}

function applyVolume() {
  const el = activeMediaElement();
  if (!el) return;
  const volume = clamp01(appState.volume);
  if (el === audio && graphReady && gainNode) {
    gainNode.gain.value = volume;
    if (audio && audio.volume !== 1) audio.volume = 1;
    return;
  }
  el.volume = volume;
}

function tonePadGains(): number[] {
  if (tonePadX === 0 && tonePadY === 0) return EQ_FREQUENCIES.map(() => 0);
  const tiltWeight = (freq: number) =>
    Math.max(-1, Math.min(1, Math.log2(freq / 1000) / Math.log2(16000 / 1000)));
  const peakWeight = (freq: number) => {
    if (freq <= 250) return 0;
    if (freq <= 1000) return Math.log2(freq / 250) / Math.log2(1000 / 250);
    if (freq >= 8000) return 0;
    return 1 - Math.log2(freq / 1000) / Math.log2(8000 / 1000);
  };
  return EQ_FREQUENCIES.map((freq) => {
    const tilt = tonePadX * 1.2 * tiltWeight(freq);
    let peak = peakWeight(freq);
    if (tonePadBandwidth === "focused") peak = Math.max(0, peak);
    if (tonePadBandwidth === "focused" && peak > 0) peak *= peak;
    const mid = tonePadY * 1.2 * peak;
    return Math.max(-12, Math.min(12, tilt + mid));
  });
}

export function effectiveEqGains(): number[] {
  if (bitPerfectBypass || !eqEnabled) return EQ_FREQUENCIES.map(() => 0);
  const pad = tonePadGains();
  return EQ_FREQUENCIES.map((_, i) => {
    const base = appState.eqGains[i] ?? 0;
    return Math.max(-12, Math.min(12, base + (pad[i] ?? 0)));
  });
}

function applyEqToGraph() {
  if (!graphReady) return;
  const gains = effectiveEqGains();
  for (let i = 0; i < filterNodes.length; i += 1) {
    setAudioParam(filterNodes[i].gain, gains[i] ?? 0);
  }
}

function setAudioParam(param: AudioParam, value: number, smooth = true): void {
  try {
    if (smooth && audioCtx && audioCtx.state === "running" && typeof param.setTargetAtTime === "function") {
      const now = audioCtx.currentTime;
      if (typeof param.cancelScheduledValues === "function") param.cancelScheduledValues(now);
      param.setTargetAtTime(value, now, 0.015);
      return;
    }
  } catch {}
  try {
    param.value = value;
  } catch {}
}

function normalizeEqGains(gains: number[]): number[] {
  const next = gains.map((g) => Math.max(-12, Math.min(12, Number(g) || 0)));
  while (next.length < EQ_FREQUENCIES.length) next.push(0);
  return next.slice(0, EQ_FREQUENCIES.length);
}

function storeEqGains(gains: number[]): void {
  setEqGainList(normalizeEqGains(gains));
}

function spatialSideScale(): number {
  if (bitPerfectBypass || !spatialEnabled) return 1;
  return 1 + clamp01(spatialWidth) * 0.9;
}

function spatialPseudoScale(): number {
  if (bitPerfectBypass || !spatialEnabled) return 0;
  return clamp01(spatialWidth) * 0.55;
}

function applySpatialToGraph(smooth = true): void {
  const k = spatialSideScale();
  if (spatialSidePos) setAudioParam(spatialSidePos.gain, k, smooth);
  if (spatialSideNeg) setAudioParam(spatialSideNeg.gain, -k, smooth);
  const pseudo = spatialPseudoScale();
  if (spatialPseudoPos) setAudioParam(spatialPseudoPos.gain, pseudo, smooth);
  if (spatialPseudoNeg) setAudioParam(spatialPseudoNeg.gain, -pseudo, smooth);
}

function applyBalanceToGraph() {
  if (!pannerNode) return;
  const pan = bitPerfectBypass ? 0 : Math.max(-1, Math.min(1, balanceValue));
  setAudioParam(pannerNode.pan, pan);
}

function applyKaraokeToGraph() {
  if (!spatialMid) return;
  const level = bitPerfectBypass ? 1 : karaokeEnabled ? Math.max(0, Math.min(1, karaokeVocals)) : 1;
  setAudioParam(spatialMid.gain, level);
}

function applyNormalizationToGraph(smooth = true) {
  if (!compressorNode) return;
  const active = !bitPerfectBypass;
  if (active && normalizeEnabled) {
    setAudioParam(compressorNode.threshold, -24, smooth);
    setAudioParam(compressorNode.knee, 30, smooth);
    setAudioParam(compressorNode.ratio, 12, smooth);
    setAudioParam(compressorNode.attack, 0.003, smooth);
    setAudioParam(compressorNode.release, 0.25, smooth);
  } else if (active && dynamicStage) {
    setAudioParam(compressorNode.threshold, -20, smooth);
    setAudioParam(compressorNode.knee, 20, smooth);
    setAudioParam(compressorNode.ratio, 4, smooth);
    setAudioParam(compressorNode.attack, 0.01, smooth);
    setAudioParam(compressorNode.release, 0.3, smooth);
  } else {
    setAudioParam(compressorNode.threshold, 0, smooth);
    setAudioParam(compressorNode.knee, 0, smooth);
    setAudioParam(compressorNode.ratio, 1, smooth);
  }
}

export function configureAudioDsp(options: {
  eqEnabled?: boolean;
  tonePadX?: number;
  tonePadY?: number;
  tonePadBandwidth?: string;
  balance?: number;
  bitPerfectBypass?: boolean;
  spatialAudio?: boolean;
  spatialWidth?: number;
  normalizeVolume?: boolean;
  eqMode?: string;
  karaokeEnabled?: boolean;
  karaokeVocals?: number;
}): void {
  const previousBitPerfect = bitPerfectBypass;
  if (typeof options.eqEnabled === "boolean") eqEnabled = options.eqEnabled;
  if (typeof options.tonePadX === "number" && Number.isFinite(options.tonePadX)) tonePadX = options.tonePadX;
  if (typeof options.tonePadY === "number" && Number.isFinite(options.tonePadY)) tonePadY = options.tonePadY;
  if (typeof options.tonePadBandwidth === "string") tonePadBandwidth = options.tonePadBandwidth;
  if (typeof options.balance === "number" && Number.isFinite(options.balance)) balanceValue = options.balance;
  if (typeof options.bitPerfectBypass === "boolean") bitPerfectBypass = options.bitPerfectBypass;
  if (typeof options.spatialAudio === "boolean") spatialEnabled = options.spatialAudio;
  if (typeof options.spatialWidth === "number" && Number.isFinite(options.spatialWidth)) {
    spatialWidth = clamp01(options.spatialWidth);
  }
  if (typeof options.normalizeVolume === "boolean") normalizeEnabled = options.normalizeVolume;
  if (typeof options.eqMode === "string") dynamicStage = options.eqMode === "dynamic";
  if (typeof options.karaokeEnabled === "boolean") karaokeEnabled = options.karaokeEnabled;
  if (typeof options.karaokeVocals === "number" && Number.isFinite(options.karaokeVocals)) {
    karaokeVocals = clamp01(options.karaokeVocals);
  }
  if (audio && allowCors && dspGraphRequired() && !graphReady) ensureGraph();
  if (graphReady && dspGraphRequired()) resumeAudioContext();
  applySpeed();
  if (nativeMode && previousBitPerfect !== bitPerfectBypass) applyNativeSpeed();
  applyEqToGraph();
  applySpatialToGraph();
  applyKaraokeToGraph();
  applyNormalizationToGraph();
  apply8DToGraph();
  applyBalanceToGraph();
  applyVolume();
}

function stop8DLfo(): void {
  const osc = lfoOsc;
  const gain = lfoGain;
  const inv = lfoInv;
  lfoOsc = null;
  lfoGain = null;
  lfoInv = null;
  if (osc) {
    try {
      osc.stop();
    } catch {}
    try {
      osc.disconnect();
    } catch {}
  }
  if (gain) {
    try {
      gain.disconnect();
    } catch {}
  }
  if (inv) {
    try {
      inv.disconnect();
    } catch {}
  }
}

function start8DLfo(): void {
  if (!audioCtx || !rotaryLeftGain || !rotaryRightGain || lfoOsc) return;
  let osc: OscillatorNode | null = null;
  let gain: GainNode | null = null;
  let inv: GainNode | null = null;
  try {
    rotaryLeftGain.gain.value = 0.5;
    rotaryRightGain.gain.value = 0.5;
    osc = audioCtx.createOscillator();
    osc.type = "sine";
    osc.frequency.value = 0.14;
    gain = audioCtx.createGain();
    gain.gain.value = 0.5;
    inv = audioCtx.createGain();
    inv.gain.value = -1;
    osc.connect(gain);
    gain.connect(rotaryLeftGain.gain);
    gain.connect(inv);
    inv.connect(rotaryRightGain.gain);
    osc.start();
    lfoOsc = osc;
    lfoGain = gain;
    lfoInv = inv;
  } catch {
    try {
      osc?.disconnect();
    } catch {}
    try {
      gain?.disconnect();
    } catch {}
    try {
      inv?.disconnect();
    } catch {}
    lfoOsc = null;
    lfoGain = null;
    lfoInv = null;
  }
}

function apply8DToGraph() {
  const active = appState.fx8d && !bitPerfectBypass;
  if (rotaryStereoGain) setAudioParam(rotaryStereoGain.gain, active ? 0 : 1);
  if (rotaryMonoGain) setAudioParam(rotaryMonoGain.gain, active ? 1 : 0);
  if (active && audioCtx && rotaryLeftGain && rotaryRightGain) {
    start8DLfo();
  } else {
    stop8DLfo();
    if (!active && rotaryLeftGain && rotaryRightGain) {
      setAudioParam(rotaryLeftGain.gain, 1);
      setAudioParam(rotaryRightGain.gain, 1);
    }
  }
  applyBalanceToGraph();
}

export function applyAudioSettings(settings: {
  eq_enabled?: boolean;
  eq_mode?: string;
  tone_pad_x?: number;
  tone_pad_y?: number;
  tone_pad_bandwidth?: string;
  balance?: number;
  bit_perfect_mode?: string | boolean;
  eq_gains?: number[];
  spatial_audio?: boolean;
  spatial_width?: number;
  fx8d?: boolean;
  playback_speed?: number;
  normalize_volume?: boolean;
  karaoke_enabled?: boolean;
  karaoke_vocals?: number;
  output_device?: string;
  autoplay_similar?: boolean;
  dont_repeat_suggestions?: boolean;
  dolby_atmos?: boolean;
  loudness_off_on_speaker?: boolean;
}): void {
  if (typeof settings.autoplay_similar === "boolean") autoplaySimilar = settings.autoplay_similar;
  if (typeof settings.dont_repeat_suggestions === "boolean") {
    dontRepeatSuggestions = settings.dont_repeat_suggestions;
  }
  // dolby_atmos and loudness_off_on_speaker are schema-compatible no-ops on
  // the browser output path; neither forces a Web Audio graph.
  if (typeof settings.output_device === "string" && settings.output_device !== outputDevice) {
    void setOutputDevice(settings.output_device);
  }
  if (Array.isArray(settings.eq_gains)) {
    storeEqGains(settings.eq_gains);
  }
  let playbackSpeedChanged = false;
  if (typeof settings.playback_speed === "number" && Number.isFinite(settings.playback_speed)) {
    const nextRate = clampPlaybackRate(settings.playback_speed);
    if (lastSettingsPlaybackSpeed === null || Math.abs(nextRate - lastSettingsPlaybackSpeed) > 0.0001) {
      lastSettingsPlaybackSpeed = nextRate;
      livePlaybackRate = nextRate;
      const preset = presetForRate(nextRate);
      if (preset) setSpeedMode(preset);
      playbackSpeedChanged = true;
    } else {
      lastSettingsPlaybackSpeed = nextRate;
    }
  }
  const dspOptions: Parameters<typeof configureAudioDsp>[0] = {};
  if (typeof settings.eq_enabled === "boolean") dspOptions.eqEnabled = settings.eq_enabled;
  if (typeof settings.tone_pad_x === "number" && Number.isFinite(settings.tone_pad_x)) dspOptions.tonePadX = settings.tone_pad_x;
  if (typeof settings.tone_pad_y === "number" && Number.isFinite(settings.tone_pad_y)) dspOptions.tonePadY = settings.tone_pad_y;
  if (typeof settings.tone_pad_bandwidth === "string") dspOptions.tonePadBandwidth = settings.tone_pad_bandwidth;
  if (typeof settings.balance === "number" && Number.isFinite(settings.balance)) dspOptions.balance = settings.balance;
  if (typeof settings.bit_perfect_mode === "string") {
    dspOptions.bitPerfectBypass = !!settings.bit_perfect_mode && settings.bit_perfect_mode !== "off";
  } else if (typeof settings.bit_perfect_mode === "boolean") {
    dspOptions.bitPerfectBypass = settings.bit_perfect_mode;
  }
  if (typeof settings.spatial_audio === "boolean") dspOptions.spatialAudio = settings.spatial_audio;
  if (typeof settings.spatial_width === "number" && Number.isFinite(settings.spatial_width)) {
    dspOptions.spatialWidth = settings.spatial_width;
  }
  if (typeof settings.normalize_volume === "boolean") dspOptions.normalizeVolume = settings.normalize_volume;
  if (typeof settings.eq_mode === "string") dspOptions.eqMode = settings.eq_mode;
  if (typeof settings.karaoke_enabled === "boolean") dspOptions.karaokeEnabled = settings.karaoke_enabled;
  if (typeof settings.karaoke_vocals === "number" && Number.isFinite(settings.karaoke_vocals)) {
    dspOptions.karaokeVocals = settings.karaoke_vocals;
  }
  if (typeof settings.fx8d === "boolean") {
    set8DMode(settings.fx8d);
  }
  configureAudioDsp(dspOptions);
  if (nativeMode && playbackSpeedChanged) applyNativeSpeed();
}

export async function setOutputDevice(deviceId: string): Promise<boolean> {
  outputDevice = typeof deviceId === "string" ? deviceId : "";
  if (!audio) return false;
  const el = audio as any;
  const ctx = graphReady ? (audioCtx as any) : null;
  const target = ctx && typeof ctx.setSinkId === "function" ? ctx : el;
  if (typeof target.setSinkId !== "function") return false;
  try {
    await target.setSinkId(outputDevice);
    if (target !== el && typeof el.setSinkId === "function") {
      try { await el.setSinkId(outputDevice); } catch {}
    }
    log("info", "Player", "output device set", outputDevice || "default");
    return true;
  } catch (err) {
    log("warn", "Player", "output device selection failed", outputDevice || "default", errorDetail(err));
    return false;
  }
}

export async function fadeOutAndPause(durationMs: number): Promise<void> {
  const el = activeMediaElement();
  if (!el) return;
  const ms = Math.max(0, Math.min(30_000, Number(durationMs) || 0));
  if (el === audio && graphReady && gainNode && audioCtx) {
    const now = audioCtx.currentTime;
    try {
      gainNode.gain.cancelScheduledValues(now);
      gainNode.gain.setValueAtTime(gainNode.gain.value, now);
      gainNode.gain.linearRampToValueAtTime(0, now + ms / 1000);
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, ms));
    pausePlayback();
    try {
      gainNode.gain.cancelScheduledValues(audioCtx.currentTime);
      gainNode.gain.setValueAtTime(gainNode.gain.value, audioCtx.currentTime);
    } catch {}
    applyVolume();
    return;
  }
  const startVolume = el.volume;
  const steps = Math.max(1, Math.round(ms / 50));
  for (let step = 1; step <= steps; step += 1) {
    await new Promise((resolve) => setTimeout(resolve, 50));
    el.volume = Math.max(0, startVolume * (1 - step / steps));
  }
  pausePlayback();
  applyVolume();
}

function resumeAudioContext(): void {
  if (!audioCtx) return;
  const state = audioCtx.state as string;
  if (state === "suspended" || state === "interrupted") {
    try {
      const pending = audioCtx.resume();
      if (pending && typeof pending.catch === "function") pending.catch(() => {});
    } catch {}
  }
}

function configureMonoNode(node: GainNode): void {
  node.channelCount = 1;
  node.channelCountMode = "explicit";
  node.channelInterpretation = "discrete";
}

function buildSpatialStage(ctx: AudioContext, input: AudioNode): AudioNode {
  if (typeof ctx.createChannelSplitter !== "function" || typeof ctx.createChannelMerger !== "function") {
    return input;
  }
  const pre = ctx.createGain();
  pre.channelCount = 2;
  pre.channelCountMode = "explicit";
  pre.channelInterpretation = "speakers";
  input.connect(pre);

  const splitter = ctx.createChannelSplitter(2);
  pre.connect(splitter);

  const toMidL = ctx.createGain();
  toMidL.gain.value = 0.5;
  configureMonoNode(toMidL);
  const toMidR = ctx.createGain();
  toMidR.gain.value = 0.5;
  configureMonoNode(toMidR);
  splitter.connect(toMidL, 0);
  splitter.connect(toMidR, 1);
  const mid = ctx.createGain();
  mid.gain.value = 1;
  configureMonoNode(mid);
  toMidL.connect(mid);
  toMidR.connect(mid);

  const toSideL = ctx.createGain();
  toSideL.gain.value = 0.5;
  configureMonoNode(toSideL);
  const toSideR = ctx.createGain();
  toSideR.gain.value = -0.5;
  configureMonoNode(toSideR);
  splitter.connect(toSideL, 0);
  splitter.connect(toSideR, 1);
  const side = ctx.createGain();
  side.gain.value = 1;
  configureMonoNode(side);
  toSideL.connect(side);
  toSideR.connect(side);

  const sidePos = ctx.createGain();
  sidePos.gain.value = 1;
  configureMonoNode(sidePos);
  const sideNeg = ctx.createGain();
  sideNeg.gain.value = -1;
  configureMonoNode(sideNeg);
  side.connect(sidePos);
  side.connect(sideNeg);

  const outL = ctx.createGain();
  outL.gain.value = 1;
  configureMonoNode(outL);
  const outR = ctx.createGain();
  outR.gain.value = 1;
  configureMonoNode(outR);
  mid.connect(outL);
  sidePos.connect(outL);
  mid.connect(outR);
  sideNeg.connect(outR);

  const pseudoFilter = ctx.createBiquadFilter();
  pseudoFilter.type = "allpass";
  pseudoFilter.frequency.value = 650;
  pseudoFilter.Q.value = 0.7;
  pseudoFilter.channelCount = 1;
  pseudoFilter.channelCountMode = "explicit";
  pseudoFilter.channelInterpretation = "discrete";
  mid.connect(pseudoFilter);
  const pseudoPos = ctx.createGain();
  pseudoPos.gain.value = 0;
  configureMonoNode(pseudoPos);
  const pseudoNeg = ctx.createGain();
  pseudoNeg.gain.value = 0;
  configureMonoNode(pseudoNeg);
  pseudoFilter.connect(pseudoPos);
  pseudoFilter.connect(pseudoNeg);
  pseudoPos.connect(outL);
  pseudoNeg.connect(outR);

  const merger = ctx.createChannelMerger(2);
  outL.connect(merger, 0, 0);
  outR.connect(merger, 0, 1);
  spatialSidePos = sidePos;
  spatialSideNeg = sideNeg;
  spatialPseudoPos = pseudoPos;
  spatialPseudoNeg = pseudoNeg;
  spatialMid = mid;
  return merger;
}

function buildRotaryStage(ctx: AudioContext, input: AudioNode): AudioNode {
  if (typeof ctx.createChannelSplitter !== "function" || typeof ctx.createChannelMerger !== "function") {
    return input;
  }
  const pre = ctx.createGain();
  pre.channelCount = 2;
  pre.channelCountMode = "explicit";
  pre.channelInterpretation = "speakers";
  input.connect(pre);

  const splitter = ctx.createChannelSplitter(2);
  pre.connect(splitter);

  const stereoL = ctx.createGain();
  stereoL.channelCount = 1;
  stereoL.channelCountMode = "explicit";
  stereoL.channelInterpretation = "discrete";
  stereoL.gain.value = 1;
  const stereoR = ctx.createGain();
  stereoR.channelCount = 1;
  stereoR.channelCountMode = "explicit";
  stereoR.channelInterpretation = "discrete";
  stereoR.gain.value = 1;
  splitter.connect(stereoL, 0);
  splitter.connect(stereoR, 1);
  const stereoMerger = ctx.createChannelMerger(2);
  stereoL.connect(stereoMerger, 0, 0);
  stereoR.connect(stereoMerger, 0, 1);
  const stereoMode = ctx.createGain();
  stereoMode.gain.value = 1;
  stereoMerger.connect(stereoMode);

  const sumL = ctx.createGain();
  sumL.gain.value = 0.5;
  configureMonoNode(sumL);
  const sumR = ctx.createGain();
  sumR.gain.value = 0.5;
  configureMonoNode(sumR);
  splitter.connect(sumL, 0);
  splitter.connect(sumR, 1);
  const mono = ctx.createGain();
  mono.gain.value = 1;
  configureMonoNode(mono);
  sumL.connect(mono);
  sumR.connect(mono);

  const left = ctx.createGain();
  left.gain.value = 0.5;
  configureMonoNode(left);
  const right = ctx.createGain();
  right.gain.value = 0.5;
  configureMonoNode(right);
  mono.connect(left);
  mono.connect(right);
  const rotaryMerger = ctx.createChannelMerger(2);
  left.connect(rotaryMerger, 0, 0);
  right.connect(rotaryMerger, 0, 1);
  const monoMode = ctx.createGain();
  monoMode.gain.value = 0;
  rotaryMerger.connect(monoMode);

  const out = ctx.createGain();
  out.gain.value = 1;
  stereoMode.connect(out);
  monoMode.connect(out);
  rotaryStereoGain = stereoMode;
  rotaryMonoGain = monoMode;
  rotaryLeftGain = left;
  rotaryRightGain = right;
  return out;
}

function dspGraphRequired(): boolean {
  if (bitPerfectBypass) return false;
  if (appState.fx8d) return true;
  if (spatialEnabled && spatialWidth > 0.0001) return true;
  if (Math.abs(balanceValue) > 0.0001) return true;
  if (normalizeEnabled) return true;
  if (dynamicStage) return true;
  if (karaokeEnabled && karaokeVocals < 0.999) return true;
  return effectiveEqGains().some((g) => Math.abs(g) > 0.0001);
}

function ensureGraph(): boolean {
  if (activeMediaElement() !== audio) return false;
  resumeAudioContext();
  if (graphReady) return true;
  if (!dspGraphRequired()) return false;
  if (graphFailed || !allowCors || !audio) return false;
  const Ctx = (window as any).AudioContext || (window as any).webkitAudioContext;
  if (!Ctx) return false;
  try {
    if (!audioCtx) audioCtx = new Ctx() as AudioContext;
    if (!sourceNode) sourceNode = audioCtx.createMediaElementSource(audio);
    const src = sourceNode;
    if (!src) return false;
    if (filterNodes.length === 0) {
      filterNodes = EQ_FREQUENCIES.map((freq, i) => {
        const filter = audioCtx!.createBiquadFilter();
        filter.type = "peaking";
        filter.frequency.value = freq;
        filter.Q.value = 1.1;
        filter.gain.value = appState.eqGains[i] ?? 0;
        return filter;
      });
      let node: AudioNode = src;
      for (const filter of filterNodes) {
        node.connect(filter);
        node = filter;
      }
      node = buildSpatialStage(audioCtx, node);
      node = buildRotaryStage(audioCtx, node);
      if (typeof audioCtx.createStereoPanner === "function") {
        pannerNode = audioCtx.createStereoPanner();
        node.connect(pannerNode);
        node = pannerNode;
      }
      if (typeof audioCtx.createDynamicsCompressor === "function") {
        compressorNode = audioCtx.createDynamicsCompressor();
        node.connect(compressorNode);
        node = compressorNode;
      }
      gainNode = audioCtx.createGain();
      gainNode.gain.value = clamp01(appState.volume);
      node.connect(gainNode);
      gainNode.connect(audioCtx.destination);
    }
    graphReady = true;
    audio.volume = 1;
    if (outputDevice && audioCtx && typeof (audioCtx as any).setSinkId === "function") {
      void (audioCtx as any).setSinkId(outputDevice).catch((err: unknown) => {
        log("warn", "Player", "output device selection failed on graph init", outputDevice || "default", errorDetail(err));
      });
    }
    applyEqToGraph();
    applySpatialToGraph(false);
    applyKaraokeToGraph();
    applyNormalizationToGraph(false);
    apply8DToGraph();
    applyBalanceToGraph();
    applyVolume();
    resumeAudioContext();
    return true;
  } catch {
    graphFailed = true;
    return false;
  }
}

function audioErrorFallback(event: Event): void {
  if (!isActiveMediaEvent(event)) return;
  const el = activeMediaElement();
  if (!el || !currentStreamUrl) return;
  if (!hasPlayed && el === audio && allowCors && !corsFallbackUsed) {
    corsFallbackUsed = true;
    allowCors = false;
    const token = loadToken;
    log("warn", "Player", "audio load failed with CORS mode; retrying without crossorigin", describeAudioElement(el));
    try {
      el.removeAttribute("crossorigin");
      el.src = currentStreamUrl;
      el.load();
      el.play().then(() => {
        if (token !== loadToken) return;
        log("info", "Player", "retry without crossorigin succeeded");
        setPlaying(true);
      }).catch((err) => {
        log("error", "Player", "retry without crossorigin failed", errorDetail(err));
      });
    } catch (err) {
      logError("Player", "retry without crossorigin threw", err);
    }
    return;
  }
  // Fatal stream error: drop the broken source so pressing play resolves a
  // fresh URL instead of replaying the same failed buffer from zero.
  log("error", "Player", "stream failed; clearing audio source", describeAudioElement(el));
  currentStreamUrl = "";
  currentStreamId = "";
  clearStreamQuality();
  hasPlayed = false;
  try {
    el.removeAttribute("src");
    el.load();
  } catch {}
  setPlaying(false);
}

function onTimeUpdate(event: Event) {
  if (!isActiveMediaEvent(event)) return;
  if (switchingTrack) return;
  const el = activeMediaElement();
  if (!el) return;
  const duration = Number.isFinite(el.duration) && el.duration > 0
    ? el.duration * 1000
    : (appState.currentTrack?.duration_ms ?? appState.durationMs);
  updateProgress(el.currentTime * 1000, duration);
}

function onLoadedMetadata(event: Event) {
  if (!isActiveMediaEvent(event)) return;
  if (switchingTrack) return;
  const el = activeMediaElement();
  if (!el) return;
  if (el.duration && Number.isFinite(el.duration)) {
    updateProgress(el.currentTime * 1000, el.duration * 1000);
  }
  if (pendingSeekMs !== null) {
    try {
      el.currentTime = pendingSeekMs / 1000;
    } catch {}
    pendingSeekMs = null;
  }
  applySpeed();
  applyVolume();
}

function onPlaying(event: Event) {
  if (!isActiveMediaEvent(event)) return;
  const el = activeMediaElement();
  if (!el || switchingTrack || el.paused) return;
  hasPlayed = true;
  if (el === audio && allowCors) ensureGraph();
  resumeAudioContext();
  applySpeed();
  setPlaying(true);
  updateMediaSession(appState.currentTrack);
}

async function onEnded(event: Event) {
  if (!isActiveMediaEvent(event)) return;
  const el = activeMediaElement();
  if (!el || switchingTrack || !el.ended) return;
  const endedTrack = appState.currentTrack;
  endListenSession(true);
  if (appState.repeat === "one") {
    el.currentTime = 0;
    if (endedTrack) beginListen(endedTrack);
    try {
      await el.play();
    } catch {}
    return;
  }
  let next = nextQueueIndex(1);
  if (next === null && appState.queueSource?.hasMore) {
    await loadMoreQueue();
    next = nextQueueIndex(1);
  }
  if (next === null && autoplaySimilar && appState.currentTrack) {
    const seed = appState.currentTrack;
    setQueueSource(createRadioSource(seed));
    await loadMoreQueue();
    next = nextQueueIndex(1);
  }
  if (next !== null && appState.queue[next]) {
    const queue = appState.queue.slice();
    const source = appState.queueSource ?? null;
    selectQueueIndex(next);
    playNow(queue[next], queue, next, source).catch((e) => console.error("Divine: playback failed", e));
    return;
  }
  switchingTrack = false;
  setPlaying(false);
  updateProgress(0, appState.currentTrack?.duration_ms ?? 0);
  apiStopTrack().catch(() => {});
}

function attachAudioEvents(el: HTMLMediaElement) {
  el.addEventListener("timeupdate", onTimeUpdate);
  el.addEventListener("loadedmetadata", onLoadedMetadata);
  el.addEventListener("durationchange", onLoadedMetadata);
  el.addEventListener("playing", onPlaying);
  el.addEventListener("loadstart", (event) => {
    if (!isActiveMediaEvent(event)) return;
    log("debug", "Player", "audio loadstart", describeAudioElement(el));
  });
  el.addEventListener("loadedmetadata", (event) => {
    if (!isActiveMediaEvent(event)) return;
    log(
      "info",
      "Player",
      `metadata loaded · ${Number.isFinite(el.duration) ? `${el.duration.toFixed(1)}s` : "unknown duration"}`,
      describeAudioElement(el),
    );
  });
  el.addEventListener("playing", (event) => {
    if (!isActiveMediaEvent(event)) return;
    log("info", "Player", `playback started · ${appState.currentTrack?.title ?? "unknown track"}`, describeAudioElement(el));
  });
  el.addEventListener("pause", (event) => {
    if (!isActiveMediaEvent(event)) return;
    const active = activeMediaElement();
    log("debug", "Player", "audio paused", describeAudioElement(el));
    if (!active || switchingTrack || !active.paused || active.ended) return;
    flushListenProgress();
    setPlaying(false);
  });
  el.addEventListener("ended", (event) => {
    if (!isActiveMediaEvent(event)) return;
    log("info", "Player", `playback ended · ${appState.currentTrack?.title ?? "unknown track"}`);
    onEnded(event).catch((err) => logError("Player", "queue advance failed after ended", err));
  });
  el.addEventListener("waiting", (event) => {
    if (!isActiveMediaEvent(event)) return;
    log("warn", "Player", "audio waiting / buffering", describeAudioElement(el));
  });
  el.addEventListener("stalled", (event) => {
    if (!isActiveMediaEvent(event)) return;
    log("warn", "Player", "audio stalled", describeAudioElement(el));
  });
  el.addEventListener("error", (event) => {
    if (!isActiveMediaEvent(event)) return;
    log("error", "Player", `audio element error · ${describeMediaError(el.error)}`, describeAudioElement(el));
  });
  el.addEventListener("error", audioErrorFallback);
}

function forgetCachedStream(trackId: string): void {
  if (!trackId) return;
  streamCache.delete(trackId);
}

if (typeof window !== "undefined") {
  window.addEventListener("divine:download-removed", (event) => {
    const trackId = (event as CustomEvent<{ track_id?: string }>).detail?.track_id ?? "";
    forgetCachedStream(trackId);
  });
  window.addEventListener("divine:downloads-cleared", () => {
    for (const id of Array.from(streamCache.keys())) forgetCachedStream(id);
  });
  window.addEventListener("pagehide", () => {
    endListenSession(false);
  });
  window.addEventListener("beforeunload", () => {
    endListenSession(false);
  });
}

export function initPlayer(): void {
  if (initialized || typeof window === "undefined") return;
  initialized = true;
  startListenTicker();
  if (nativeBridge()) {
    video = document.createElement("video");
    video.preload = "auto";
    video.setAttribute("playsinline", "");
    if (videoStage) videoStage.appendChild(video);
    attachAudioEvents(video);
    initNativePlayer();
    return;
  }
  audio = new Audio();
  audio.preload = "auto";
  audio.setAttribute("playsinline", "");
  video = document.createElement("video");
  video.preload = "auto";
  video.setAttribute("playsinline", "");
  if (videoStage) videoStage.appendChild(video);
  activeMedia = audio;
  attachAudioEvents(audio);
  attachAudioEvents(video);
  if (outputDevice) void setOutputDevice(outputDevice);
  applySpeed();
  applyVolume();
  if (allowCors && dspGraphRequired()) ensureGraph();
  log("info", "Player", "audio element initialized");
  getPlaybackState()
    .then((info) => {
      if (!info?.track) return;
      if (appState.currentTrack && appState.isPlaying) return;
      if (info.state === "stopped") return;
      setCurrentTrack(info.track);
      setPlaying(info.state === "playing");
      if (info.state === "playing") beginListen(info.track);
      if (info.native) {
        rustNative = true;
        syncRustNativeClock(info.position_ms ?? 0);
        updateProgress(info.position_ms ?? 0, info.track.duration_ms ?? 0);
        startRustNativePoll();
      }
    })
    .catch(() => {});
}

function teardownCurrent() {
  endListenSession(false);
  if (!audio && !video) return;
  switchingTrack = true;
  resetMediaElement(audio);
  resetMediaElement(video);
  currentStreamUrl = "";
  currentStreamId = "";
  clearStreamQuality();
  hasPlayed = false;
  pendingSeekMs = null;
}

export function createRadioSource(track: DivineTrack): QueueSource {
  const isYtMusic = track.source === "youtube_music" || track.id.startsWith("ytmusic:");
  return {
    kind: "radio",
    seedId: track.id,
    seedQuery: isYtMusic ? null : `${track.title} ${track.artist}`.trim(),
    continuation: null,
    total: 0,
    loaded: 0,
    hasMore: true,
    loading: false,
  };
}

export async function loadMoreQueue(): Promise<number> {
  const src = appState.queueSource;
  if (!src || !src.hasMore || src.loading) return 0;
  const loadingSrc: QueueSource = { ...src, loading: true };
  setQueueSource(loadingSrc);
  try {
    if (src.kind === "radio") {
      const seedId = (src.seedId ?? "").trim();
      if (!seedId) {
        setQueueSource({ ...src, hasMore: false, loading: false });
        return 0;
      }
      let continuation: string | null = src.continuation ?? null;
      let loaded = src.loaded;
      let firstPage = loaded === 0 && !continuation;
      let totalAdded = 0;
      let attempts = 0;
      while (attempts < 4) {
        attempts += 1;
        const page = firstPage
          ? await getRadioTracks(seedId, src.seedQuery ?? null, 50)
          : continuation
            ? await getRadioContinuation(continuation, 50)
            : null;
        if (appState.queueSource !== loadingSrc) return 0;
        if (!page) {
          continuation = null;
          break;
        }
        const incomingAll = page.tracks ?? [];
        const incoming = dontRepeatSuggestions
          ? incomingAll.filter((t) => !suggestedIds.has(t.id))
          : incomingAll;
        for (const t of incomingAll) suggestedIds.add(t.id);
        loaded += incomingAll.length;
        const queueIds = new Set(appState.queue.map((t) => t.id));
        const additions = incoming.filter((t) => !queueIds.has(t.id));
        if (additions.length > 0) {
          appendQueueTracks(additions);
          totalAdded += additions.length;
        }
        continuation = page.continuation ?? null;
        firstPage = false;
        if (totalAdded > 0 || !continuation) break;
      }
      setQueueSource({
        ...src,
        continuation,
        loaded,
        hasMore: !!continuation,
        loading: false,
      });
      prefetchQueueTracks();
      return totalAdded;
    }

    const playlistId = src.playlistId ?? "";
    if (!playlistId) {
      setQueueSource({ ...src, hasMore: false, loading: false });
      return 0;
    }
    const page = await getPlaylistTracksPage(playlistId, src.loaded, 100, false);
    if (appState.queueSource !== loadingSrc) return 0;
    const incoming = page.tracks ?? [];
    const queueIds = new Set(appState.queue.map((t) => t.id));
    appendQueueTracks(incoming.filter((t) => !queueIds.has(t.id)));
    if (incoming.length > 0) {
      const cached = readPlaylistTracks(playlistId) ?? [];
      const cachedIds = new Set(cached.map((t) => t.id));
      const additions = incoming.filter((t) => !cachedIds.has(t.id));
      if (additions.length > 0) writePlaylistTracks(playlistId, [...cached, ...additions]);
    }
    const loaded = src.loaded + incoming.length;
    const hasMore = !!page.has_more && incoming.length > 0;
    setQueueSource({ ...src, loaded, hasMore, loading: false });
    prefetchQueueTracks();
    return incoming.length;
  } catch {
    if (appState.queueSource === loadingSrc) {
      setQueueSource({ ...src, loading: false });
    }
    return 0;
  }
}

export function playNextInQueue(track: DivineTrack): void {
  const idx = appState.queueIndex;
  if (appState.queue.length === 0 || idx < 0) {
    if (appState.currentTrack) {
      setQueue([appState.currentTrack, track], 0, appState.queueSource ?? null);
    } else {
      setQueue([track], 0);
    }
    return;
  }
  const next = appState.queue.slice();
  next.splice(Math.min(next.length, idx + 1), 0, track);
  setQueue(next, idx, appState.queueSource ?? null);
}

export function addTrackToQueue(track: DivineTrack): void {
  appendQueueTracks([track]);
}

export async function playNow(
  track: DivineTrack | null | undefined,
  queue?: DivineTrack[],
  index?: number,
  source?: QueueSource | null,
): Promise<void> {
  if (!initialized) initPlayer();
  if (!track) return;
  const useVideo = videoModeOn && isVideoTrack(track) && hasDownloadedVideo(track);
  if (!nativeMode && (useVideo ? !video : !audio)) return;
  if (queue && queue.length > 0) {
    const start = typeof index === "number" && index >= 0
      ? Math.min(index, queue.length - 1)
      : Math.max(0, queue.findIndex((t) => t.id === track.id));
    setQueue(queue, start, source ?? null);
    if (
      source?.kind === "radio" &&
      source.hasMore &&
      !source.loading &&
      !source.continuation &&
      source.loaded === 0
    ) {
      void loadMoreQueue();
    }
  } else if (appState.queue.length > 0) {
    const cur = appState.queueIndex;
    if (cur >= 0 && cur < appState.queue.length && appState.queue[cur]?.id === track.id) {
      // Already selected by index (duplicate ids may exist in the queue).
    } else {
      const idx = appState.queue.findIndex((t) => t.id === track.id);
      if (idx >= 0) selectQueueIndex(idx);
      else {
        const nextQueue = [...appState.queue, track];
        setQueue(nextQueue, nextQueue.length - 1, appState.queueSource ?? null);
      }
    }
  } else {
    setQueue([track], 0);
  }

  if (nativeMode) {
    const nativeIndex = appState.queueIndex >= 0 ? appState.queueIndex : undefined;
    if (useVideo && video) {
      await playNativeVideo(track, 0);
      return;
    }
    if (nativeVideoActive) {
      loadToken += 1;
      nativeVideoActive = false;
      if (video) resetMediaElement(video);
      if (activeMedia === video) activeMedia = null;
      currentStreamUrl = "";
      currentStreamId = "";
      pendingSeekMs = null;
    }
    await startNativeTrack(track, 0, nativeIndex);
    return;
  }

  clearRustNativeResumeWatch();
  stopRustNativePoll();
  rustNative = false;
  const el: HTMLMediaElement | null = useVideo ? video : audio;
  if (!el) return;
  const token = ++loadToken;
  teardownCurrent();
  setCurrentTrack(track);
  void maybeAutoDownload(track);
  setPlaying(false);

  try {
    const cachedUrl = cachedStreamFor(track.id);
    const requestTrack = cachedUrl && !track.stream_url ? { ...track, stream_url: cachedUrl } : track;
    log("info", "Player", `play requested · ${track.title} — ${track.artist}`, `id=${track.id} source=${track.source} cached=${!!cachedUrl}`);
    const info: PlaybackInfo = await withMonochromeSession(requestTrack, () =>
      apiPlayTrack(requestTrack),
    );
    if (token !== loadToken) return;
    const resolved: DivineTrack = info.track ?? requestTrack;
    if (info.native) {
      rustNative = true;
      switchingTrack = false;
      hasPlayed = false;
      setCurrentTrack(resolved);
      beginListen(resolved);
      const duration = resolved.duration_ms ?? 0;
      setPlaying(true);
      syncRustNativeClock(info.position_ms ?? 0);
      updateProgress(info.position_ms ?? 0, duration);
      updateMediaSession(resolved);
      refreshStreamQuality(resolved.id, resolved.stream_url ?? "");
      startRustNativePoll();
      prefetchQueueTracks();
      return;
    }
    const url = resolved.stream_url ?? requestTrack.stream_url ?? "";
    if (!url) throw new Error("No stream URL resolved for track");
    currentStreamUrl = url;
    currentStreamId = resolved.id;
    refreshStreamQuality(resolved.id, url);
    hasPlayed = false;
    corsFallbackUsed = false;
    setCurrentTrack(resolved);
    beginListen(resolved);
    prefetchQueueTracks();

    if (el === video) {
      activeMedia = el;
      resetMediaElement(audio);
      el.removeAttribute("crossorigin");
      log("info", "Player", "stream resolved", `url=${safeUrl(url)} mode=video id=${resolved.id}`);
      applySpeed();
      applyVolume();
      el.src = url;
      el.load();
      switchingTrack = false;
      await el.play();
      if (token !== loadToken) return;
      log("debug", "Player", "video.play() resolved", describeAudioElement(el));
      if (!el.paused) setPlaying(true);
      updateMediaSession(resolved);
      return;
    }
    activeMedia = audio;
    resetMediaElement(video);
    if (allowCors) {
      el.setAttribute("crossorigin", "anonymous");
    } else {
      el.removeAttribute("crossorigin");
    }
    log("info", "Player", "stream resolved", `url=${safeUrl(url)} mode=${allowCors ? "cors-anonymous" : "no-cors"} id=${resolved.id}`);
    applySpeed();
    applyVolume();
    el.src = url;
    el.load();
    switchingTrack = false;
    if (allowCors) ensureGraph();
    resumeAudioContext();
    await el.play();
    if (token !== loadToken) return;
    log("debug", "Player", "audio.play() resolved", describeAudioElement(el));
    if (!el.paused) setPlaying(true);
    if (allowCors) ensureGraph();
    resumeAudioContext();
    updateMediaSession(resolved);
  } catch (e) {
    if (token !== loadToken) return;
    switchingTrack = false;
    endListenSession(false);
    clearStreamQuality();
    setPlaying(false);
    log(
      "error",
      "Player",
      `playback failed: ${errorMessage(e)}`,
      [errorDetail(e), describeAudioElement(activeMediaElement()), `stream=${safeUrl(currentStreamUrl)}`].join("\n"),
    );
    throw e;
  }
}

export async function togglePlayback(): Promise<void> {
  if (!initialized) initPlayer();
  if (nativeMode && !nativeVideoActive) {
    await toggleNativePlayback();
    return;
  }
  if (rustNative) {
    if (appState.isPlaying) {
      const position = capRustNativePosition(extrapolateRustNativeClock());
      clearRustNativeResumeWatch();
      syncRustNativeClock(position);
      updateProgress(position, appState.durationMs);
      setPlaying(false);
      flushListenProgress();
      apiPauseTrack().catch(() => {});
    } else {
      startRustNativeResume();
    }
    return;
  }
  const el = activeMediaElement();
  if (!el) return;
  const track = appState.currentTrack;
  if (!track) return;
  if (currentStreamUrl && el.src && currentStreamId === track.id) {
    if (!el.paused) {
      el.pause();
      setPlaying(false);
      flushListenProgress();
      apiPauseTrack().catch(() => {});
      return;
    }
    try {
      if (el === audio && allowCors) ensureGraph();
      resumeAudioContext();
      await el.play();
      if (!el.paused) setPlaying(true);
      if (el === audio && allowCors) ensureGraph();
      resumeAudioContext();
      apiResumeTrack().catch(() => {});
    } catch (e) {
      log("error", "Player", `resume failed; reloading stream: ${errorMessage(e)}`, [errorDetail(e), describeAudioElement(el)].join("\n"));
      currentStreamUrl = "";
      currentStreamId = "";
      try {
        el.removeAttribute("src");
        el.load();
      } catch {}
      setPlaying(false);
      await playNow(
        track,
        appState.queue.length ? appState.queue.slice() : undefined,
        appState.queueIndex >= 0 ? appState.queueIndex : 0,
        appState.queueSource ?? undefined,
      );
    }
    return;
  }
  await playNow(
    track,
    appState.queue.length ? appState.queue.slice() : undefined,
    appState.queueIndex >= 0 ? appState.queueIndex : 0,
    appState.queueSource ?? undefined,
  );
}

export function pausePlayback(): void {
  if (rustNative) {
    const position = capRustNativePosition(extrapolateRustNativeClock());
    clearRustNativeResumeWatch();
    syncRustNativeClock(position);
    updateProgress(position, appState.durationMs);
    setPlaying(false);
    flushListenProgress();
    apiPauseTrack().catch(() => {});
    return;
  }
  if (nativeMode && !nativeVideoActive) {
    try {
      nativeBridge()?.pause();
    } catch {}
    setPlaying(false);
    flushListenProgress();
    nativeSnapshot.isPlaying = false;
    nativeSnapshot.playWhenReady = false;
    nativeSnapshotAt = nowMs();
    apiPauseTrack().catch(() => {});
    return;
  }
  const el = activeMediaElement();
  if (!el) return;
  el.pause();
  setPlaying(false);
  flushListenProgress();
  apiPauseTrack().catch(() => {});
}

export function resumePlayback(): void {
  if (rustNative) {
    startRustNativeResume();
    return;
  }
  if (nativeMode && !nativeVideoActive) {
    const bridge = nativeBridge();
    const track = appState.currentTrack;
    if (!bridge || !track) return;
    if (nativeCurrentId && nativeCurrentId === track.id) {
      bridge.play();
      setPlaying(true);
      nativeSnapshot.isPlaying = true;
      nativeSnapshot.playWhenReady = true;
      nativeSnapshotAt = nowMs();
      apiResumeTrack().catch(() => {});
      return;
    }
    startNativeTrack(track).catch((e) => logError("Player", "native resume failed", e));
    return;
  }
  const el = activeMediaElement();
  if (!el) return;
  if (!currentStreamUrl || !el.src) {
    togglePlayback().catch(() => {});
    return;
  }
  if (el === audio && allowCors) ensureGraph();
  resumeAudioContext();
  el.play().then(() => {
    if (el.paused) return;
    setPlaying(true);
    if (el === audio && allowCors) ensureGraph();
    resumeAudioContext();
    apiResumeTrack().catch(() => {});
  }).catch((e) => {
    logError("Player", "resume playback failed", e);
  });
}

export function stopPlaybackNow(): void {
  endListenSession(false);
  if (rustNative) {
    loadToken += 1;
    rustNativeAdvanceBusy = false;
    stopRustNative();
    apiStopTrack().catch(() => {});
    setPlaying(false);
    updateProgress(0, 0);
    updateMediaSession(null);
    return;
  }
  if (nativeMode) {
    loadToken += 1;
    nativeEpoch += 1;
    nativeAppendCursor = -1;
    nativePendingStart = null;
    nativeAdvanceBusy = false;
    nativeVideoActive = false;
    clearNativeStartExpectation();
    nativeSnapshot = {};
    nativeCurrentId = "";
    nativeCurrentUrl = "";
    clearStreamQuality();
    if (video) resetMediaElement(video);
    if (activeMedia === video) activeMedia = null;
    currentStreamUrl = "";
    currentStreamId = "";
    pendingSeekMs = null;
    try {
      nativeBridge()?.stop();
    } catch {}
    setPlaying(false);
    updateProgress(0, 0);
    apiStopTrack().catch(() => {});
    return;
  }
  const el = activeMediaElement();
  if (!el) return;
  loadToken += 1;
  switchingTrack = false;
  hasPlayed = false;
  pendingSeekMs = null;
  resetMediaElement(el);
  currentStreamUrl = "";
  currentStreamId = "";
  clearStreamQuality();
  setPlaying(false);
  updateProgress(0, 0);
  updateMediaSession(null);
  apiStopTrack().catch(() => {});
}

export function currentPlaybackMs(): number {
  if (rustNative) {
    let pos = extrapolateRustNativeClock();
    const dur = appState.durationMs || appState.currentTrack?.duration_ms || 0;
    if (dur > 0) pos = Math.min(pos, dur);
    return Math.max(0, pos);
  }
  if (nativeMode && !nativeVideoActive) {
    const id = String(nativeSnapshot.id || nativeSnapshot.mediaId || "");
    if (id) {
      let pos = Math.max(0, nativeSnapshot.positionMs ?? 0);
      if (nativeEffectivePlaying(nativeSnapshot)) {
        const elapsed = Math.max(0, nowMs() - nativeSnapshotAt);
        const rate = effectivePlaybackRate();
        pos += elapsed * rate;
      }
      const dur = (nativeSnapshot.durationMs ?? 0) > 0
        ? (nativeSnapshot.durationMs as number)
        : (appState.currentTrack?.duration_ms ?? 0);
      if (dur > 0) pos = Math.min(pos, dur);
      return Math.max(0, pos);
    }
    return appState.positionMs ?? 0;
  }
  const el = activeMediaElement();
  if (el && currentStreamUrl && currentStreamId === appState.currentTrack?.id && Number.isFinite(el.currentTime)) {
    return Math.max(0, el.currentTime * 1000);
  }
  return appState.positionMs ?? 0;
}

export function seekToMs(ms: number): void {
  if (typeof ms !== "number" || !Number.isFinite(ms)) return;
  if (rustNative) {
    const duration = appState.durationMs || appState.currentTrack?.duration_ms || 0;
    const clamped = Math.max(0, Math.min(duration > 0 ? duration : ms, ms));
    clearRustNativeResumeWatch();
    syncRustNativeClock(clamped);
    apiSeek(Math.round(clamped)).catch(() => {});
    updateProgress(clamped, duration);
    return;
  }
  if (nativeMode && !nativeVideoActive) {
    const duration = appState.durationMs || appState.currentTrack?.duration_ms || 0;
    const clamped = Math.max(0, Math.min(duration > 0 ? duration : ms, ms));
    try {
      nativeBridge()?.seekTo(clamped);
    } catch {}
    if (nativeSnapshot.id || nativeSnapshot.mediaId) {
      nativeSnapshot.positionMs = clamped;
      nativeSnapshotAt = nowMs();
    }
    updateProgress(clamped, duration);
    apiSeek(Math.round(clamped)).catch(() => {});
    return;
  }
  const el = activeMediaElement();
  if (!el) return;
  const duration = appState.durationMs || appState.currentTrack?.duration_ms || 0;
  const clamped = Math.max(0, Math.min(duration > 0 ? duration : ms, ms));
  if (currentStreamUrl && el.readyState >= 1) {
    try {
      el.currentTime = clamped / 1000;
    } catch {
      pendingSeekMs = clamped;
    }
  } else {
    pendingSeekMs = clamped;
  }
  updateProgress(clamped, duration);
  apiSeek(Math.round(clamped)).catch(() => {});
}

export function setVolumeLevel(v: number): void {
  const clamped = clamp01(v);
  appState.volume = clamped;
  if (nativeMode) {
    try {
      nativeBridge()?.setVolume(clamped);
    } catch {}
    if (nativeVideoActive) applyVolume();
    if (nativeSnapshot.id || nativeSnapshot.mediaId) {
      nativeSnapshot.volume = clamped;
    }
  } else {
    applyVolume();
  }
  updateProgress(appState.positionMs, appState.durationMs);
  apiSetVolume(clamped).catch(() => {});
}

export function setSpeed(id: SpeedId): void {
  const normalized = Object.prototype.hasOwnProperty.call(SPEED_RATES, id) ? id : "normal";
  setSpeedMode(normalized);
  livePlaybackRate = clampPlaybackRate(SPEED_RATES[normalized]);
  if (nativeMode) {
    applyNativeSpeed();
    if (nativeVideoActive) applySpeed();
    return;
  }
  applySpeed();
  if (activeMediaElement() === audio && allowCors && dspGraphRequired()) ensureGraph();
}

export function set8D(on: boolean): void {
  set8DMode(on);
  if (nativeMode) return;
  if (on) {
    ensureGraph();
    resumeAudioContext();
  }
  apply8DToGraph();
  applyBalanceToGraph();
}

export function setSpatialAudio(enabled: boolean, width?: number): void {
  spatialEnabled = !!enabled;
  if (typeof width === "number" && Number.isFinite(width)) spatialWidth = clamp01(width);
  if (spatialEnabled) {
    ensureGraph();
    resumeAudioContext();
  }
  applySpatialToGraph();
}

export function setEqGains(gains: number[]): void {
  storeEqGains(gains);
  if (audio && allowCors && dspGraphRequired()) ensureGraph();
  resumeAudioContext();
  applyEqToGraph();
}

export function getAudioElement(): HTMLAudioElement | null {
  return audio;
}

export function getVideoElement(): HTMLVideoElement | null {
  return video;
}

export function setVideoStage(stage: HTMLElement | null): void {
  if (video && video.parentElement && video.parentElement !== stage) {
    video.remove();
  }
  videoStage = stage;
  if (video && stage && video.parentElement !== stage) {
    stage.appendChild(video);
    if (video === activeMedia && video.paused && appState.isPlaying) {
      void video.play().catch(() => {});
    }
  }
}

export function isWebVideoPlaybackActive(): boolean {
  if (rustNative) return false;
  if (nativeMode) return !!video;
  return !audioDspCapabilities().native;
}

export function isVideoTrack(track: DivineTrack | null | undefined): boolean {
  if (!track || typeof track !== "object") return false;
  const candidate = track as { source?: unknown; id?: unknown };
  if (candidate.source === "youtube") return true;
  return typeof candidate.id === "string" && candidate.id.startsWith("youtube:");
}

let videoModeOn = false;

export function setVideoPlaybackMode(on: boolean): void {
  videoModeOn = on;
}

export async function switchVideoPlaybackMode(on: boolean): Promise<void> {
  videoModeOn = on;
  const track = appState.currentTrack;
  if (!track) return;
  if (nativeMode) {
    if (on) {
      if (!isVideoTrack(track) || !hasDownloadedVideo(track)) return;
      const position = currentPlaybackMs();
      await playNativeVideo(track, position);
      return;
    }
    if (!nativeVideoActive) return;
    const position = Math.max(0, video && Number.isFinite(video.currentTime) ? video.currentTime * 1000 : currentPlaybackMs());
    loadToken += 1;
    switchingTrack = true;
    if (video) resetMediaElement(video);
    if (activeMedia === video) activeMedia = null;
    switchingTrack = false;
    nativeVideoActive = false;
    currentStreamUrl = "";
    currentStreamId = "";
    pendingSeekMs = null;
    await startNativeTrack(track, position);
    return;
  }
  const target = on ? video : audio;
  if (!target) return;
  if (!currentStreamUrl) {
    if (on && isVideoTrack(track) && hasDownloadedVideo(track)) {
      await playNow(track, undefined, undefined, appState.queueSource ?? null);
    }
    return;
  }
  const current = activeMediaElement();
  if (current === target) return;
  const position = current?.currentTime ?? (appState.positionMs ?? 0) / 1000;
  const shouldPlay = current ? !current.paused : appState.isPlaying;
  const token = ++loadToken;
  switchingTrack = true;
  resetMediaElement(current);
  activeMedia = target;
  if (target === video) {
    target.removeAttribute("crossorigin");
  } else if (allowCors) {
    target.setAttribute("crossorigin", "anonymous");
  } else {
    target.removeAttribute("crossorigin");
  }
  applySpeed();
  applyVolume();
  if (position > 0) pendingSeekMs = position * 1000;
  target.src = currentStreamUrl;
  target.load();
  switchingTrack = false;
  if (target === audio) {
    if (allowCors) ensureGraph();
    resumeAudioContext();
  }
  if (shouldPlay) {
    await target.play();
    if (token !== loadToken) return;
    if (!target.paused) setPlaying(true);
  } else {
    setPlaying(false);
  }
}

export function hasDownloadedVideo(track: DivineTrack | null | undefined): boolean {
  if (!track || !track.id) return false;
  const entry = entryFor(track.id);
  return entry?.status === "completed" && entry.has_video === true;
}

export function getStreamUrl(): string {
  return nativeMode ? nativeCurrentUrl : currentStreamUrl;
}

export interface PlaybackDiagnostics {
  track: string;
  stream: string;
  audio: string;
  playback: string;
  graph: string;
  volume: string;
  codecs: string[];
  environment: string;
}

function canPlayAudioTypes(): string[] {
  try {
    const probe = document.createElement("audio");
    return [
      'audio/mp4; codecs="mp4a.40.2"',
      'audio/webm; codecs="opus"',
      "audio/mpeg",
      "audio/aac",
    ].map((type) => `${type} = ${probe.canPlayType(type) || "no"}`);
  } catch {
    return [];
  }
}

export function getPlaybackDiagnostics(): PlaybackDiagnostics {
  const track = appState.currentTrack;
  if (nativeMode) {
    const snapId = String(nativeSnapshot.id || nativeSnapshot.mediaId || "");
    const nativeAudio = snapId
      ? `bridge=Media3/ExoPlayer · id=${snapId} · state=${nativeSnapshot.playbackState ?? "?"} · isPlaying=${nativeSnapshot.isPlaying ?? false} · pos=${Math.round(nativeSnapshot.positionMs ?? 0)}ms · count=${nativeSnapshot.count ?? "?"} · queueIndex=${nativeSnapshot.currentQueueIndex ?? -1} · error=${nativeSnapshot.error ?? "none"}`
      : "bridge=Media3/ExoPlayer · idle";
    return {
      track: track ? `${track.title} — ${track.artist} (${track.id}, ${track.source})` : "none",
      stream: safeUrl(nativeCurrentUrl),
      audio: nativeAudio,
      playback: `state=${appState.playbackState} isPlaying=${appState.isPlaying} position=${Math.round(appState.positionMs)}ms duration=${Math.round(appState.durationMs)}ms switching=false`,
      graph: "native ExoPlayer (Web Audio bypassed)",
      volume: `${Math.round(appState.volume * 100)}%`,
      codecs: canPlayAudioTypes(),
      environment: typeof navigator !== "undefined"
        ? `${navigator.platform || "unknown"} · ${window.screen.width}x${window.screen.height}@${window.devicePixelRatio}x · ${navigator.userAgent}`
        : "unknown",
    };
  }
  const graph = graphReady
    ? "connected"
    : graphFailed
      ? "failed"
      : corsFallbackUsed || !allowCors
        ? "bypassed (no-cors fallback)"
        : !dspGraphRequired()
          ? "bypassed (direct output)"
          : "idle";
  return {
    track: track ? `${track.title} — ${track.artist} (${track.id}, ${track.source})` : "none",
    stream: safeUrl(currentStreamUrl || audio?.currentSrc || ""),
    audio: describeAudioElement(audio),
    playback: `state=${appState.playbackState} isPlaying=${appState.isPlaying} position=${Math.round(appState.positionMs)}ms duration=${Math.round(appState.durationMs)}ms switching=${switchingTrack}`,
    graph,
    volume: `${Math.round(appState.volume * 100)}%`,
    codecs: canPlayAudioTypes(),
    environment: typeof navigator !== "undefined"
      ? `${navigator.platform || "unknown"} · ${window.screen.width}x${window.screen.height}@${window.devicePixelRatio}x · ${navigator.userAgent}`
      : "unknown",
  };
}

