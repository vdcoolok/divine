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
} from "./api.ts";
import { getPlaylistTracksPage, getRadioTracks, getRadioContinuation } from "./api.ts";
import { readPlaylistTracks, writePlaylistTracks } from "./cache.ts";
import type { DivineTrack, PlaybackInfo } from "./api.ts";
import type { QueueSource, SpeedId } from "./state.ts";
import { log, logError, errorMessage, errorDetail } from "./logger.ts";
import { maybeAutoDownload } from "./downloads.svelte.ts";

export const SPEED_RATES: Record<SpeedId, number> = {
  slowed: 0.85,
  normal: 1,
  spedUp: 1.15,
  nightcore: 1.3,
};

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

function describeAudioElement(el: HTMLAudioElement | null): string {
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

let audio: HTMLAudioElement | null = null;
let audioCtx: AudioContext | null = null;
let sourceNode: MediaElementAudioSourceNode | null = null;
let filterNodes: BiquadFilterNode[] = [];
let pannerNode: StereoPannerNode | null = null;
let gainNode: GainNode | null = null;
let lfoOsc: OscillatorNode | null = null;
let lfoGain: GainNode | null = null;
let graphReady = false;
let graphFailed = false;

let eqEnabled = true;
let tonePadX = 0;
let tonePadY = 0;
let tonePadBandwidth = "broad";
let balanceValue = 0;
let bitPerfectBypass = false;

let allowCors = true;
let corsFallbackUsed = false;
let currentStreamUrl = "";
let currentStreamId = "";
let loadToken = 0;
let initialized = false;
let switchingTrack = false;
let pendingSeekMs: number | null = null;
let hasPlayed = false;

const STREAM_CACHE_TTL_MS = 8 * 60 * 1000;
const PREFETCH_DEPTH = 4;
const streamCache = new Map<string, { url: string; at: number }>();
const prefetching = new Set<string>();
const preloadAudio = new Map<string, HTMLAudioElement>();

function cachedStreamFor(trackId: string): string | null {
  const entry = streamCache.get(trackId);
  if (!entry) return null;
  if (Date.now() - entry.at > STREAM_CACHE_TTL_MS) {
    streamCache.delete(trackId);
    return null;
  }
  return entry.url;
}

function releasePreload(trackId: string): void {
  const el = preloadAudio.get(trackId);
  if (!el) return;
  try {
    el.pause();
    el.removeAttribute("src");
    el.load();
  } catch {}
  preloadAudio.delete(trackId);
}

function preloadStream(trackId: string, url: string): void {
  if (typeof Audio === "undefined" || preloadAudio.has(trackId)) return;
  if (!url.startsWith("http://") && !url.startsWith("https://")) return;
  try {
    const el = new Audio();
    el.preload = "auto";
    el.muted = true;
    el.src = url;
    el.load();
    preloadAudio.set(trackId, el);
    while (preloadAudio.size > PREFETCH_DEPTH + 2) {
      const oldest = preloadAudio.keys().next().value as string | undefined;
      if (!oldest) break;
      releasePreload(oldest);
    }
  } catch {}
}

function prefetchTrack(track: DivineTrack): void {
  if (!track?.id || prefetching.has(track.id) || cachedStreamFor(track.id)) return;
  const currentId = appState.currentTrack?.id ?? "";
  if (track.id === currentId) return;
  prefetching.add(track.id);
  prefetchTrackStream(track)
    .then((url) => {
      if (!url) return;
      streamCache.set(track.id, { url, at: Date.now() });
      preloadStream(track.id, url);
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

function nativeBridge(): DivinePlaybackBridge | null {
  if (typeof window === "undefined") return null;
  const bridge = (window as any).DivinePlayback;
  if (!bridge || typeof bridge.setPlaylist !== "function") return null;
  return bridge as DivinePlaybackBridge;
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
  const url = await prefetchTrackStream(track);
  const finalUrl = url ?? "";
  if (finalUrl) streamCache.set(track.id, { url: finalUrl, at: Date.now() });
  return finalUrl;
}

async function startNativeTrack(track: DivineTrack, positionMs = 0): Promise<void> {
  const bridge = nativeBridge();
  if (!bridge) throw new Error("native playback bridge unavailable");
  const token = ++loadToken;
  setCurrentTrack(track);
  void maybeAutoDownload(track);
  setPlaying(false);
  const cachedUrl = cachedStreamFor(track.id);
  const requestTrack = cachedUrl && !track.stream_url ? { ...track, stream_url: cachedUrl } : track;
  log("info", "Player", `native play requested · ${track.title} — ${track.artist}`, `id=${track.id} source=${track.source} cached=${!!cachedUrl}`);
  const info: PlaybackInfo = await apiPlayTrack(requestTrack);
  if (token !== loadToken) return;
  const resolved: DivineTrack = info.track ?? requestTrack;
  const url = resolved.stream_url ?? requestTrack.stream_url ?? "";
  if (!url) throw new Error("No stream URL resolved for track");
  if (token !== loadToken) return;
  const queueIndex = Math.max(0, appState.queueIndex);
  setCurrentTrack(resolved);
  nativeEpoch += 1;
  nativeAppendCursor = queueIndex;
  nativeCurrentUrl = url;
  nativeCurrentId = resolved.id;
  nativeLastPushedRepeat = appState.repeat;
  nativeErrorStreak = 0;
  streamCache.set(resolved.id, { url, at: Date.now() });
  const speed = SPEED_RATES[appState.speed] ?? 1;
  const volume = clamp01(appState.volume);
  const startPos = Math.max(0, positionMs);
  bridge.setPlaylist(JSON.stringify({
    tracks: [nativeTrackPayload(resolved, queueIndex, url)],
    startIndex: 0,
    positionMs: startPos,
    speed,
    volume,
    repeat: appState.repeat,
    autoplay: true,
  }));
  nativeSnapshot = {
    id: resolved.id,
    mediaId: resolved.id,
    currentQueueIndex: queueIndex,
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

async function fillNativeAhead(): Promise<void> {
  const bridge = nativeBridge();
  if (!nativeMode || !bridge) return;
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
  if (!nativeMode || appState.repeat === "one") return;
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
      await startNativeTrack(track);
    } catch (e) {
      setPlaying(false);
      logError("Player", "native advance after ended failed", e);
    }
    return;
  }
  setPlaying(false);
  updateProgress(0, appState.currentTrack?.duration_ms ?? 0);
  apiStopTrack().catch(() => {});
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
      await startNativeTrack(track);
    } catch (e) {
      setPlaying(false);
      logError("Player", "native advance after error failed", e);
    }
    return;
  }
  setPlaying(false);
  updateProgress(0, 0);
  apiStopTrack().catch(() => {});
}

function applyNativeSnapshot(snap: NativePlaybackSnapshot, event: string): void {
  if (!nativeMode) return;
  const id = String(snap.id || snap.mediaId || "");
  if (!id) {
    if (event === "stop") {
      nativeSnapshot = {};
      nativeCurrentId = "";
      nativeCurrentUrl = "";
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
  if (!nativeMode || !bridge) return;
  let snap: NativePlaybackSnapshot | null = null;
  try {
    snap = parseNativeState(bridge.getState());
  } catch {
    snap = null;
  }
  if (!snap) return;
  const id = String(snap.id || snap.mediaId || "");
  if (!id) return;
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
  const detail = (event as CustomEvent).detail;
  if (!detail) return;
  const eventName = typeof detail.event === "string" ? detail.event : "state";
  const snap = detail.state && typeof detail.state === "object" ? (detail.state as NativePlaybackSnapshot) : null;
  if (!snap) return;
  applyNativeSnapshot(snap, eventName);
}

function syncNativeSettings(): void {
  if (!nativeMode) return;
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
  if (!audio) return;
  const rate = SPEED_RATES[appState.speed] ?? 1;
  audio.defaultPlaybackRate = rate;
  audio.playbackRate = rate;
  const anyAudio = audio as any;
  if ("preservesPitch" in anyAudio) anyAudio.preservesPitch = true;
  if ("webkitPreservesPitch" in anyAudio) anyAudio.webkitPreservesPitch = true;
}

function applyVolume() {
  if (!audio) return;
  const volume = clamp01(appState.volume);
  if (graphReady && gainNode) {
    gainNode.gain.value = volume;
    if (audio.volume !== 1) audio.volume = 1;
    return;
  }
  audio.volume = volume;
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
    filterNodes[i].gain.value = gains[i] ?? 0;
  }
}

function applyBalanceToGraph() {
  if (!pannerNode || appState.fx8d) return;
  pannerNode.pan.value = bitPerfectBypass ? 0 : Math.max(-1, Math.min(1, balanceValue));
}

export function configureAudioDsp(options: {
  eqEnabled?: boolean;
  tonePadX?: number;
  tonePadY?: number;
  tonePadBandwidth?: string;
  balance?: number;
  bitPerfectBypass?: boolean;
}): void {
  if (typeof options.eqEnabled === "boolean") eqEnabled = options.eqEnabled;
  if (typeof options.tonePadX === "number") tonePadX = options.tonePadX;
  if (typeof options.tonePadY === "number") tonePadY = options.tonePadY;
  if (typeof options.tonePadBandwidth === "string") tonePadBandwidth = options.tonePadBandwidth;
  if (typeof options.balance === "number") balanceValue = options.balance;
  if (typeof options.bitPerfectBypass === "boolean") bitPerfectBypass = options.bitPerfectBypass;
  applyEqToGraph();
  applyBalanceToGraph();
  applyVolume();
}

function apply8DToGraph() {
  if (!audioCtx || !pannerNode) return;
  if (appState.fx8d) {
    if (!lfoOsc) {
      try {
        lfoOsc = audioCtx.createOscillator();
        lfoOsc.type = "sine";
        lfoOsc.frequency.value = 0.11;
        lfoGain = audioCtx.createGain();
        lfoGain.gain.value = 0.85;
        lfoOsc.connect(lfoGain);
        lfoGain.connect(pannerNode.pan);
        lfoOsc.start();
      } catch {
        lfoOsc = null;
        lfoGain = null;
      }
    }
  } else {
    if (lfoOsc) {
      try {
        lfoOsc.stop();
      } catch {}
      try {
        lfoOsc.disconnect();
      } catch {}
      lfoOsc = null;
    }
    if (lfoGain) {
      try {
        lfoGain.disconnect();
      } catch {}
      lfoGain = null;
    }
    pannerNode.pan.value = bitPerfectBypass ? 0 : Math.max(-1, Math.min(1, balanceValue));
  }
}

export function applyAudioSettings(settings: {
  eq_enabled?: boolean;
  tone_pad_x?: number;
  tone_pad_y?: number;
  tone_pad_bandwidth?: string;
  balance?: number;
  bit_perfect_mode?: string;
  eq_gains?: number[];
}): void {
  if (Array.isArray(settings.eq_gains)) {
    setEqGains(settings.eq_gains);
  }
  configureAudioDsp({
    eqEnabled: settings.eq_enabled ?? true,
    tonePadX: settings.tone_pad_x ?? 0,
    tonePadY: settings.tone_pad_y ?? 0,
    tonePadBandwidth: settings.tone_pad_bandwidth ?? "broad",
    balance: settings.balance ?? 0,
    bitPerfectBypass: !!settings.bit_perfect_mode && settings.bit_perfect_mode !== "off",
  });
}

export async function fadeOutAndPause(durationMs: number): Promise<void> {
  if (!audio) return;
  const ms = Math.max(0, Math.min(30_000, Number(durationMs) || 0));
  if (graphReady && gainNode && audioCtx) {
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
  const startVolume = audio.volume;
  const steps = Math.max(1, Math.round(ms / 50));
  for (let step = 1; step <= steps; step += 1) {
    await new Promise((resolve) => setTimeout(resolve, 50));
    audio.volume = Math.max(0, startVolume * (1 - step / steps));
  }
  pausePlayback();
  applyVolume();
}

function ensureGraph(): boolean {
  if (graphReady) return true;
  if (graphFailed || !allowCors || !audio) return false;
  const Ctx = (window as any).AudioContext || (window as any).webkitAudioContext;
  if (!Ctx) return false;
  try {
    if (!audioCtx) audioCtx = new Ctx() as AudioContext;
    if (audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }
    if (audioCtx.state !== "running") return false;
    if (!sourceNode) {
      sourceNode = audioCtx.createMediaElementSource(audio);
    }
    if (filterNodes.length === 0) {
      filterNodes = EQ_FREQUENCIES.map((freq, i) => {
        const filter = audioCtx!.createBiquadFilter();
        filter.type = "peaking";
        filter.frequency.value = freq;
        filter.Q.value = 1.1;
        filter.gain.value = appState.eqGains[i] ?? 0;
        return filter;
      });
      let node: AudioNode = sourceNode;
      for (const filter of filterNodes) {
        node.connect(filter);
        node = filter;
      }
      if (typeof audioCtx.createStereoPanner === "function") {
        pannerNode = audioCtx.createStereoPanner();
        node.connect(pannerNode);
        node = pannerNode;
      }
      gainNode = audioCtx.createGain();
      gainNode.gain.value = clamp01(appState.volume);
      node.connect(gainNode);
      node = gainNode;
      node.connect(audioCtx.destination);
    }
    graphReady = true;
    audio.volume = 1;
    applyEqToGraph();
    applyBalanceToGraph();
    apply8DToGraph();
    applyVolume();
    return true;
  } catch {
    graphFailed = true;
    return false;
  }
}

function audioErrorFallback(): void {
  if (!audio || !currentStreamUrl) return;
  if (!hasPlayed && allowCors && !corsFallbackUsed) {
    corsFallbackUsed = true;
    allowCors = false;
    const token = loadToken;
    log("warn", "Player", "audio load failed with CORS mode; retrying without crossorigin", describeAudioElement(audio));
    try {
      audio.removeAttribute("crossorigin");
      audio.src = currentStreamUrl;
      audio.load();
      audio.play().then(() => {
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
  log("error", "Player", "stream failed; clearing audio source", describeAudioElement(audio));
  currentStreamUrl = "";
  currentStreamId = "";
  hasPlayed = false;
  try {
    audio.removeAttribute("src");
    audio.load();
  } catch {}
  setPlaying(false);
}

function onTimeUpdate() {
  if (!audio) return;
  const duration = Number.isFinite(audio.duration) && audio.duration > 0
    ? audio.duration * 1000
    : (appState.currentTrack?.duration_ms ?? appState.durationMs);
  updateProgress(audio.currentTime * 1000, duration);
}

function onLoadedMetadata() {
  if (!audio) return;
  if (audio.duration && Number.isFinite(audio.duration)) {
    updateProgress(audio.currentTime * 1000, audio.duration * 1000);
  }
  if (pendingSeekMs !== null) {
    try {
      audio.currentTime = pendingSeekMs / 1000;
    } catch {}
    pendingSeekMs = null;
  }
  applySpeed();
  applyVolume();
}

function onPlaying() {
  if (!audio || switchingTrack || audio.paused) return;
  hasPlayed = true;
  if (allowCors) ensureGraph();
  applySpeed();
  setPlaying(true);
  updateMediaSession(appState.currentTrack);
}

async function onEnded() {
  if (!audio || switchingTrack || !audio.ended) return;
  if (appState.repeat === "one") {
    audio.currentTime = 0;
    try {
      await audio.play();
    } catch {}
    return;
  }
  let next = nextQueueIndex(1);
  if (next === null && appState.queueSource?.hasMore) {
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

function attachAudioEvents(el: HTMLAudioElement) {
  el.addEventListener("timeupdate", onTimeUpdate);
  el.addEventListener("loadedmetadata", onLoadedMetadata);
  el.addEventListener("durationchange", onLoadedMetadata);
  el.addEventListener("playing", onPlaying);
  el.addEventListener("loadstart", () => {
    log("debug", "Player", "audio loadstart", describeAudioElement(el));
  });
  el.addEventListener("loadedmetadata", () => {
    log(
      "info",
      "Player",
      `metadata loaded · ${Number.isFinite(el.duration) ? `${el.duration.toFixed(1)}s` : "unknown duration"}`,
      describeAudioElement(el),
    );
  });
  el.addEventListener("playing", () => {
    log("info", "Player", `playback started · ${appState.currentTrack?.title ?? "unknown track"}`, describeAudioElement(el));
  });
  el.addEventListener("pause", () => {
    log("debug", "Player", "audio paused", describeAudioElement(el));
    if (!audio || switchingTrack || !audio.paused || audio.ended) return;
    setPlaying(false);
  });
  el.addEventListener("ended", () => {
    log("info", "Player", `playback ended · ${appState.currentTrack?.title ?? "unknown track"}`);
    onEnded().catch((err) => logError("Player", "queue advance failed after ended", err));
  });
  el.addEventListener("waiting", () => {
    log("warn", "Player", "audio waiting / buffering", describeAudioElement(el));
  });
  el.addEventListener("stalled", () => {
    log("warn", "Player", "audio stalled", describeAudioElement(el));
  });
  el.addEventListener("error", () => {
    log("error", "Player", `audio element error · ${describeMediaError(el.error)}`, describeAudioElement(el));
  });
  el.addEventListener("error", audioErrorFallback);
}

function forgetCachedStream(trackId: string): void {
  if (!trackId) return;
  streamCache.delete(trackId);
  releasePreload(trackId);
}

if (typeof window !== "undefined") {
  window.addEventListener("divine:download-removed", (event) => {
    const trackId = (event as CustomEvent<{ track_id?: string }>).detail?.track_id ?? "";
    forgetCachedStream(trackId);
  });
  window.addEventListener("divine:downloads-cleared", () => {
    for (const id of Array.from(streamCache.keys())) forgetCachedStream(id);
  });
}

export function initPlayer(): void {
  if (initialized || typeof window === "undefined") return;
  initialized = true;
  if (nativeBridge()) {
    initNativePlayer();
    return;
  }
  audio = new Audio();
  audio.preload = "auto";
  audio.setAttribute("playsinline", "");
  attachAudioEvents(audio);
  applySpeed();
  applyVolume();
  log("info", "Player", "audio element initialized");
  getPlaybackState()
    .then((info) => {
      if (!info?.track) return;
      if (appState.currentTrack && appState.isPlaying) return;
      if (info.state === "stopped") return;
      setCurrentTrack(info.track);
      setPlaying(info.state === "playing");
    })
    .catch(() => {});
}

function teardownCurrent() {
  if (!audio) return;
  switchingTrack = true;
  try {
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
  } catch {}
  currentStreamUrl = "";
  currentStreamId = "";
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
        const incoming = page.tracks ?? [];
        loaded += incoming.length;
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
  if (!nativeMode && !audio) return;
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
    await startNativeTrack(track);
    return;
  }

  const token = ++loadToken;
  teardownCurrent();
  setCurrentTrack(track);
  void maybeAutoDownload(track);
  setPlaying(false);

  try {
    const cachedUrl = cachedStreamFor(track.id);
    const requestTrack = cachedUrl && !track.stream_url ? { ...track, stream_url: cachedUrl } : track;
    log("info", "Player", `play requested · ${track.title} — ${track.artist}`, `id=${track.id} source=${track.source} cached=${!!cachedUrl}`);
    const info: PlaybackInfo = await apiPlayTrack(requestTrack);
    if (token !== loadToken) return;
    const resolved: DivineTrack = info.track ?? requestTrack;
    const url = resolved.stream_url ?? requestTrack.stream_url ?? "";
    if (!url) throw new Error("No stream URL resolved for track");
    currentStreamUrl = url;
    currentStreamId = resolved.id;
    hasPlayed = false;
    corsFallbackUsed = false;
    setCurrentTrack(resolved);
    releasePreload(resolved.id);
    prefetchQueueTracks();

    if (allowCors) {
      audio.setAttribute("crossorigin", "anonymous");
    } else {
      audio.removeAttribute("crossorigin");
    }
    log("info", "Player", "stream resolved", `url=${safeUrl(url)} mode=${allowCors ? "cors-anonymous" : "no-cors"} id=${resolved.id}`);
    audio.src = url;
    audio.load();
    applySpeed();
    applyVolume();
    switchingTrack = false;
    if (audioCtx && audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
    await audio.play();
    if (token !== loadToken) return;
    log("debug", "Player", "audio.play() resolved", describeAudioElement(audio));
    if (!audio.paused) setPlaying(true);
    if (allowCors) ensureGraph();
    updateMediaSession(resolved);
  } catch (e) {
    if (token !== loadToken) return;
    switchingTrack = false;
    setPlaying(false);
    log(
      "error",
      "Player",
      `playback failed: ${errorMessage(e)}`,
      [errorDetail(e), describeAudioElement(audio), `stream=${safeUrl(currentStreamUrl)}`].join("\n"),
    );
    throw e;
  }
}

export async function togglePlayback(): Promise<void> {
  if (!initialized) initPlayer();
  if (nativeMode) {
    await toggleNativePlayback();
    return;
  }
  if (!audio) return;
  const track = appState.currentTrack;
  if (!track) return;
  if (currentStreamUrl && audio.src && currentStreamId === track.id) {
    if (!audio.paused) {
      audio.pause();
      setPlaying(false);
      apiPauseTrack().catch(() => {});
      return;
    }
    try {
      if (audioCtx && audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
      await audio.play();
      if (!audio.paused) setPlaying(true);
      if (allowCors) ensureGraph();
      apiResumeTrack().catch(() => {});
    } catch (e) {
      log("error", "Player", `resume failed; reloading stream: ${errorMessage(e)}`, [errorDetail(e), describeAudioElement(audio)].join("\n"));
      currentStreamUrl = "";
      currentStreamId = "";
      try {
        audio.removeAttribute("src");
        audio.load();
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
  if (nativeMode) {
    try {
      nativeBridge()?.pause();
    } catch {}
    setPlaying(false);
    nativeSnapshot.isPlaying = false;
    nativeSnapshot.playWhenReady = false;
    nativeSnapshotAt = nowMs();
    apiPauseTrack().catch(() => {});
    return;
  }
  if (!audio) return;
  audio.pause();
  setPlaying(false);
  apiPauseTrack().catch(() => {});
}

export function resumePlayback(): void {
  if (nativeMode) {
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
  if (!audio) return;
  if (!currentStreamUrl || !audio.src) {
    togglePlayback().catch(() => {});
    return;
  }
  if (audioCtx && audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
  audio.play().then(() => {
    if (!audio || audio.paused) return;
    setPlaying(true);
    if (allowCors) ensureGraph();
    apiResumeTrack().catch(() => {});
  }).catch((e) => {
    logError("Player", "resume playback failed", e);
  });
}

export function stopPlaybackNow(): void {
  if (nativeMode) {
    loadToken += 1;
    nativeEpoch += 1;
    nativeAppendCursor = -1;
    nativeSnapshot = {};
    nativeCurrentId = "";
    nativeCurrentUrl = "";
    try {
      nativeBridge()?.stop();
    } catch {}
    setPlaying(false);
    updateProgress(0, 0);
    apiStopTrack().catch(() => {});
    return;
  }
  if (!audio) return;
  loadToken += 1;
  switchingTrack = false;
  hasPlayed = false;
  pendingSeekMs = null;
  try {
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
  } catch {}
  currentStreamUrl = "";
  currentStreamId = "";
  setPlaying(false);
  updateProgress(0, 0);
  updateMediaSession(null);
  apiStopTrack().catch(() => {});
}

export function currentPlaybackMs(): number {
  if (nativeMode) {
    const id = String(nativeSnapshot.id || nativeSnapshot.mediaId || "");
    if (id) {
      let pos = Math.max(0, nativeSnapshot.positionMs ?? 0);
      if (nativeEffectivePlaying(nativeSnapshot)) {
        const elapsed = Math.max(0, nowMs() - nativeSnapshotAt);
        const rate = SPEED_RATES[appState.speed] ?? 1;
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
  if (audio && currentStreamUrl && currentStreamId === appState.currentTrack?.id && Number.isFinite(audio.currentTime)) {
    return Math.max(0, audio.currentTime * 1000);
  }
  return appState.positionMs ?? 0;
}

export function seekToMs(ms: number): void {
  if (nativeMode) {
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
  if (!audio) return;
  const duration = appState.durationMs || appState.currentTrack?.duration_ms || 0;
  const clamped = Math.max(0, Math.min(duration > 0 ? duration : ms, ms));
  if (currentStreamUrl && audio.readyState >= 1) {
    try {
      audio.currentTime = clamped / 1000;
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
  setSpeedMode(id);
  if (nativeMode) {
    try {
      nativeBridge()?.setSpeed(SPEED_RATES[id] ?? 1);
    } catch {}
    return;
  }
  applySpeed();
}

export function set8D(on: boolean): void {
  set8DMode(on);
  if (on) {
    const ready = ensureGraph();
    if (!ready) {
      const resume = audioCtx?.resume();
      resume?.then(() => {
        ensureGraph();
        apply8DToGraph();
      }).catch(() => {});
    }
  }
  apply8DToGraph();
}

export function setEqGains(gains: number[]): void {
  const next = gains.map((g) => Math.max(-12, Math.min(12, Number(g) || 0)));
  while (next.length < EQ_FREQUENCIES.length) next.push(0);
  setEqGainList(next.slice(0, EQ_FREQUENCIES.length));
  applyEqToGraph();
}

export function getAudioElement(): HTMLAudioElement | null {
  return audio;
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

