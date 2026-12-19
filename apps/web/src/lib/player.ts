// Single global audio element and Web Audio graph for Divine.
// The Rust player only tracks metadata; actual sound comes from this element.

import {
  appState,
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
let lfoOsc: OscillatorNode | null = null;
let lfoGain: GainNode | null = null;
let graphReady = false;
let graphFailed = false;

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
  audio.volume = clamp01(appState.volume);
}

function applyEqToGraph() {
  if (!graphReady) return;
  for (let i = 0; i < filterNodes.length; i += 1) {
    filterNodes[i].gain.value = Math.max(-12, Math.min(12, appState.eqGains[i] ?? 0));
  }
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
    pannerNode.pan.value = 0;
  }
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
      node.connect(audioCtx.destination);
    }
    graphReady = true;
    applyEqToGraph();
    apply8DToGraph();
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

export function initPlayer(): void {
  if (initialized || typeof window === "undefined") return;
  initialized = true;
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
  if (!audio || !track) return;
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

  const token = ++loadToken;
  teardownCurrent();
  setCurrentTrack(track);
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
  if (!audio) return;
  audio.pause();
  setPlaying(false);
  apiPauseTrack().catch(() => {});
}

export function resumePlayback(): void {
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
  if (audio && currentStreamUrl && currentStreamId === appState.currentTrack?.id && Number.isFinite(audio.currentTime)) {
    return Math.max(0, audio.currentTime * 1000);
  }
  return appState.positionMs ?? 0;
}

export function seekToMs(ms: number): void {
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
  applyVolume();
  updateProgress(appState.positionMs, appState.durationMs);
  apiSetVolume(clamped).catch(() => {});
}

export function setSpeed(id: SpeedId): void {
  setSpeedMode(id);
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
  return currentStreamUrl;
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

