// Lyrics lookup with timed-line support across multiple providers. The actual
// network fetch runs in Rust (no WebView CORS limit); this module caches
// results per track/provider and persists the per-track source + timing choice.

import {
  fetchLyricsRust,
  fetchLyricsProviderRust,
  fetchLyricsOptionsRust,
  type RustLyrics,
} from "./api.ts";

export interface LyricLine {
  t: number | null;
  text: string;
}

export interface Lyrics {
  synced: boolean;
  lines: LyricLine[];
  source?: string;
  provider?: string;
  label?: string;
}

export interface LyricsPref {
  provider?: string;
  offsetMs: number;
}

export interface LyricsPrefPatch {
  provider?: string | null;
  offsetMs?: number;
}

const PREFS_KEY = "divine:lyrics-prefs:v1";
const cache = new Map<string, Lyrics | null>();
const inflight = new Map<string, Promise<Lyrics | null>>();
let prefsLoaded = false;
let prefs: Record<string, Partial<LyricsPref>> = {};

function loadPrefs() {
  if (prefsLoaded) return;
  prefsLoaded = true;
  try {
    if (typeof localStorage === "undefined") return;
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object") prefs = parsed;
  } catch {
    prefs = {};
  }
}

function savePrefs() {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    }
  } catch {
    /* storage full or unavailable: keep in-memory prefs */
  }
}

export function getLyricsPref(trackId: string): LyricsPref {
  loadPrefs();
  const entry = prefs[trackId];
  const offset = Number(entry?.offsetMs);
  return {
    provider: typeof entry?.provider === "string" && entry.provider ? entry.provider : undefined,
    offsetMs: Number.isFinite(offset) ? Math.max(-10000, Math.min(10000, offset)) : 0,
  };
}

export function setLyricsPref(trackId: string, patch: LyricsPrefPatch) {
  if (!trackId) return;
  loadPrefs();
  const current = getLyricsPref(trackId);
  const next: LyricsPref = {
    provider:
      patch.provider !== undefined
        ? (patch.provider ?? undefined)
        : current.provider,
    offsetMs: patch.offsetMs !== undefined ? patch.offsetMs : current.offsetMs,
  };
  if (!next.provider && !next.offsetMs) {
    delete prefs[trackId];
  } else {
    prefs[trackId] = {
      ...(next.provider ? { provider: next.provider } : {}),
      ...(next.offsetMs ? { offsetMs: next.offsetMs } : {}),
    };
  }
  savePrefs();
}

export function setLyricsOffset(trackId: string, offsetMs: number) {
  if (!trackId) return;
  loadPrefs();
  const current = getLyricsPref(trackId);
  const next = Math.max(-10000, Math.min(10000, Math.round(offsetMs / 50) * 50));
  if (current.provider) {
    prefs[trackId] = { provider: current.provider, offsetMs: next };
  } else if (next) {
    prefs[trackId] = { offsetMs: next };
  } else {
    delete prefs[trackId];
  }
  savePrefs();
}

export function clearLyricsPref(trackId: string) {
  loadPrefs();
  delete prefs[trackId];
  savePrefs();
}

export function resetLyricsPrefs() {
  prefs = {};
  savePrefs();
}

function toLyrics(res: RustLyrics | null | undefined): Lyrics | null {
  if (!res || !Array.isArray(res.lines) || !res.lines.length) return null;
  const lines = res.lines.map((line) => ({ t: line.t ?? null, text: line.text ?? "" }));
  return {
    synced: !!res.synced && lines.some((line) => line.t !== null),
    lines,
    source: res.source ?? undefined,
    provider: res.provider ?? undefined,
    label: res.label ?? undefined,
  };
}

function cacheKey(trackId: string, provider?: string) {
  return `${trackId}::${provider || "best"}`;
}

export function cachedLyrics(trackId: string, provider?: string): Lyrics | null | undefined {
  if (!provider) {
    if (cache.has(cacheKey(trackId))) return cache.get(cacheKey(trackId));
    return cache.get(cacheKey(trackId, "best"));
  }
  return cache.get(cacheKey(trackId, provider));
}

export function storeLyrics(trackId: string, lyrics: Lyrics | null, provider?: string) {
  const keyProvider = provider ?? lyrics?.provider;
  if (keyProvider) cache.set(cacheKey(trackId, keyProvider), lyrics);
  if (!provider) cache.set(cacheKey(trackId), lyrics);
}

function lyricDuration(
  track: { id: string; title: string; artist: string; duration_ms?: number },
  durationSeconds: number,
) {
  return durationSeconds > 0 ? durationSeconds : (track.duration_ms ?? 0) / 1000;
}

export async function fetchLyrics(
  track: { id: string; title: string; artist: string; duration_ms?: number },
  durationSeconds: number,
  provider?: string,
): Promise<Lyrics | null> {
  const key = cacheKey(track.id, provider);
  const cachedKey = provider ? key : cacheKey(track.id);
  if (cache.has(cachedKey)) return cache.get(cachedKey) ?? null;
  let job = inflight.get(key);
  if (!job) {
    const seconds = lyricDuration(track, durationSeconds);
    job = (provider
      ? fetchLyricsProviderRust(track.id, track.title || "", track.artist || "", seconds, provider)
      : fetchLyricsRust(track.id, track.title || "", track.artist || "", seconds)
    )
      .then((res): Lyrics | null => toLyrics(res))
      .catch(() => null)
      .finally(() => inflight.delete(key));
    inflight.set(key, job);
  }
  const result = await job;
  cache.set(key, result);
  if (!provider && result) cache.set(cacheKey(track.id), result);
  return result;
}

export async function fetchLyricsOptions(
  track: { id: string; title: string; artist: string; duration_ms?: number },
  durationSeconds: number,
): Promise<Lyrics[]> {
  try {
    const seconds = lyricDuration(track, durationSeconds);
    const res = await fetchLyricsOptionsRust(
      track.id,
      track.title || "",
      track.artist || "",
      seconds,
    );
    const out: Lyrics[] = [];
    for (const item of res ?? []) {
      const mapped = toLyrics(item);
      if (!mapped) continue;
      if (mapped.provider) cache.set(cacheKey(track.id, mapped.provider), mapped);
      out.push(mapped);
    }
    return out;
  } catch {
    return [];
  }
}
