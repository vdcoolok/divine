// Lyrics lookup with timed-line support across multiple providers. The actual
// network fetch runs in Rust (no WebView CORS limit); this module caches
// results per track/provider in memory and localStorage and persists the
// per-track source + timing choice.

import {
  fetchLyricsConfigured,
  fetchLyricsProviderRust,
  fetchLyricsOptionsRust,
  listenLyricsOption,
  type RustLyrics,
} from "./api.ts";

export interface LyricWord {
  t: number;
  end: number;
  text: string;
}

export interface LyricBackground {
  t: number;
  end?: number | null;
  text: string;
  words?: LyricWord[];
}

export interface LyricLine {
  t: number | null;
  end?: number | null;
  text: string;
  words?: LyricWord[];
  background?: LyricBackground[];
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

export const DEFAULT_LYRIC_OFFSET_MS = 0;
const PREFS_KEY = "divine:lyrics-prefs:v1";
const CACHE_PREFIX = "divine:lyrics-cache:v4:";
const PROVIDER_IDS = [
  "youtube_music",
  "betterlyrics",
  "youlyplus",
  "simpmusic",
  "lrclib",
  "lrc_red",
  "bini_lyrics",
  "unison",
  "zing",
  "netease",
  "qqmusic",
  "kugou",
  "megalobiz",
  "lyricsovh",
] as const;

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
    offsetMs: Number.isFinite(offset)
      ? Math.max(-10000, Math.min(10000, offset))
      : DEFAULT_LYRIC_OFFSET_MS,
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
  const customOffset = next.offsetMs !== DEFAULT_LYRIC_OFFSET_MS;
  if (!next.provider && !customOffset) {
    delete prefs[trackId];
  } else {
    prefs[trackId] = {
      ...(next.provider ? { provider: next.provider } : {}),
      ...(customOffset ? { offsetMs: next.offsetMs } : {}),
    };
  }
  savePrefs();
}

export function setLyricsOffset(trackId: string, offsetMs: number) {
  if (!trackId) return;
  loadPrefs();
  const current = getLyricsPref(trackId);
  const next = Math.max(-10000, Math.min(10000, Math.round(offsetMs / 50) * 50));
  const customOffset = next !== DEFAULT_LYRIC_OFFSET_MS;
  if (current.provider || customOffset) {
    prefs[trackId] = {
      ...(current.provider ? { provider: current.provider } : {}),
      ...(customOffset ? { offsetMs: next } : {}),
    };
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

function normalizeWords(raw: unknown): LyricWord[] | undefined {
  if (!Array.isArray(raw) || !raw.length) return undefined;
  const words: LyricWord[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const entry = item as Record<string, unknown>;
    const t = Number(entry.t);
    const end = Number(entry.end);
    const text = entry.text;
    if (!Number.isFinite(t) || typeof text !== "string" || !text.length) continue;
    words.push({
      t: Math.max(0, t),
      end: Number.isFinite(end) ? Math.max(t, end) : Math.max(0, t),
      text,
    });
  }
  return words.length ? words : undefined;
}

function normalizeBackgrounds(raw: unknown): LyricBackground[] | undefined {
  if (!Array.isArray(raw) || !raw.length) return undefined;
  const groups: LyricBackground[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const entry = item as Record<string, unknown>;
    const t = Number(entry.t);
    const text = entry.text;
    if (!Number.isFinite(t) || typeof text !== "string" || !text.trim()) continue;
    const end = typeof entry.end === "number" && Number.isFinite(entry.end) ? entry.end : undefined;
    const words = normalizeWords(entry.words);
    groups.push({
      t: Math.max(0, t),
      ...(end !== undefined ? { end: Math.max(t, end) } : {}),
      text,
      ...(words ? { words } : {}),
    });
  }
  return groups.length ? groups : undefined;
}

function toLyrics(res: RustLyrics | null | undefined): Lyrics | null {
  if (!res || !Array.isArray(res.lines) || !res.lines.length) return null;
  const lines: LyricLine[] = res.lines.map((line) => {
    const words = normalizeWords(line.words);
    const background = normalizeBackgrounds(line.background);
    const end = typeof line.end === "number" && Number.isFinite(line.end) ? line.end : undefined;
    return {
      t: line.t ?? null,
      ...(end !== undefined ? { end } : {}),
      text: line.text ?? "",
      ...(words ? { words } : {}),
      ...(background ? { background } : {}),
    };
  });
  return {
    synced: !!res.synced && lines.some((line) => line.t !== null),
    lines,
    source: res.source ?? undefined,
    provider: res.provider ?? undefined,
    label: res.label ?? undefined,
  };
}

function normalizeStored(value: unknown): Lyrics | null | undefined {
  if (value === null) return null;
  if (!value || typeof value !== "object") return undefined;
  const raw = value as Record<string, unknown>;
  if (!Array.isArray(raw.lines)) return undefined;
  const lines: LyricLine[] = [];
  for (const item of raw.lines) {
    if (!item || typeof item !== "object") continue;
    const entry = item as Record<string, unknown>;
    const t = entry.t;
    const text = entry.text;
    if (typeof text !== "string") continue;
    if (t !== null && typeof t !== "number") continue;
    const words = normalizeWords(entry.words);
    const background = normalizeBackgrounds(entry.background);
    const end = typeof entry.end === "number" && Number.isFinite(entry.end) ? entry.end : undefined;
    lines.push({
      t: t === null ? null : Number(t),
      ...(end !== undefined ? { end } : {}),
      text,
      ...(words ? { words } : {}),
      ...(background ? { background } : {}),
    });
  }
  if (!lines.length) return null;
  const synced = !!raw.synced && lines.some((line) => line.t !== null);
  return {
    synced,
    lines,
    source: typeof raw.source === "string" ? raw.source : undefined,
    provider: typeof raw.provider === "string" ? raw.provider : undefined,
    label: typeof raw.label === "string" ? raw.label : undefined,
  };
}

function cacheKey(trackId: string, provider?: string) {
  return `${trackId}::${provider || "best"}`;
}

function storageKey(trackId: string, provider?: string) {
  return `${CACHE_PREFIX}${trackId}::${provider || "best"}`;
}

function readStored(trackId: string, provider?: string): Lyrics | null | undefined {
  try {
    if (typeof localStorage === "undefined") return undefined;
    const raw = localStorage.getItem(storageKey(trackId, provider));
    if (raw == null) return undefined;
    return normalizeStored(JSON.parse(raw));
  } catch {
    return undefined;
  }
}

function writeStored(trackId: string, lyrics: Lyrics | null, provider?: string) {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(storageKey(trackId, provider), JSON.stringify(lyrics));
  } catch {
    /* storage unavailable or full: memory cache still serves this session */
  }
}

function cachedFor(trackId: string, provider?: string): Lyrics | null | undefined {
  const key = cacheKey(trackId, provider);
  if (cache.has(key)) return cache.get(key);
  const stored = readStored(trackId, provider);
  if (stored !== undefined) {
    cache.set(key, stored);
    return stored;
  }
  return undefined;
}

export function cachedLyrics(trackId: string, provider?: string): Lyrics | null | undefined {
  if (!trackId) return undefined;
  if (provider) return cachedFor(trackId, provider);
  const best = cachedFor(trackId);
  if (best?.synced) return best;
  for (const altProvider of PROVIDER_IDS) {
    if (altProvider === best?.provider) continue;
    const alt = cachedFor(trackId, altProvider);
    if (alt?.synced) {
      cache.set(cacheKey(trackId), alt);
      writeStored(trackId, alt);
      return alt;
    }
  }
  return best;
}

export function storeLyrics(trackId: string, lyrics: Lyrics | null, provider?: string) {
  if (!trackId) return;
  const next = lyrics
    ? {
        ...lyrics,
        lines: lyrics.lines.map((line) => ({
          ...line,
          ...(line.words ? { words: line.words.map((word) => ({ ...word })) } : {}),
          ...(line.background
            ? {
                background: line.background.map((group) => ({
                  ...group,
                  ...(group.words ? { words: group.words.map((word) => ({ ...word })) } : {}),
                })),
              }
            : {}),
        })),
      }
    : null;
  const keyProvider = provider ?? next?.provider;
  if (keyProvider) {
    cache.set(cacheKey(trackId, keyProvider), next);
    writeStored(trackId, next, keyProvider);
  }
  if (!provider) {
    cache.set(cacheKey(trackId), next);
    writeStored(trackId, next);
  }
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
  force = false,
): Promise<Lyrics | null> {
  const key = cacheKey(track.id, provider);
  if (!force) {
    const existing = cachedFor(track.id, provider);
    if (existing !== undefined) return existing;
  }
  const activeKey = force ? `${key}::refresh` : key;
  let job = force ? undefined : inflight.get(activeKey);
  if (!job) {
    const seconds = lyricDuration(track, durationSeconds);
    job = (provider
      ? fetchLyricsProviderRust(track.id, track.title || "", track.artist || "", seconds, provider)
      : fetchLyricsConfigured(track.id, track.title || "", track.artist || "", seconds, {
          applyOffset: false,
        })
    )
      .then((res): Lyrics | null => toLyrics(res))
      .catch(() => null)
      .finally(() => {
        if (inflight.get(activeKey) === job) inflight.delete(activeKey);
      });
    inflight.set(activeKey, job);
  }
  const result = await job;
  if (provider) {
    storeLyrics(track.id, result, provider);
  } else {
    storeLyrics(track.id, result);
  }
  return result;
}

export function prefetchLyrics(
  track: { id: string; title: string; artist: string; duration_ms?: number } | null | undefined,
  durationSeconds = 0,
): void {
  if (!track?.id) return;
  const pref = getLyricsPref(track.id);
  const seconds = lyricDuration(track, durationSeconds);
  const load = pref.provider
    ? fetchLyrics(track, seconds, pref.provider).then((res) => res ?? fetchLyrics(track, seconds))
    : fetchLyrics(track, seconds);
  load.catch(() => {});
}

let optionsRequestSeq = 0;

function providerRank(provider?: string): number {
  if (!provider) return Number.MAX_SAFE_INTEGER;
  const index = (PROVIDER_IDS as readonly string[]).indexOf(provider);
  return index < 0 ? Number.MAX_SAFE_INTEGER : index;
}

function sortLyricsOptions(items: Lyrics[]): Lyrics[] {
  return items
    .slice()
    .sort((a, b) => providerRank(a.provider) - providerRank(b.provider));
}

export async function fetchLyricsOptions(
  track: { id: string; title: string; artist: string; duration_ms?: number },
  durationSeconds: number,
  onUpdate?: (options: Lyrics[]) => void,
): Promise<Lyrics[]> {
  const requestId = `lyrics-options-${++optionsRequestSeq}`;
  const out: Lyrics[] = [];
  const seen = new Set<string>();
  let unlisten: (() => void) | undefined;
  let disposed = false;
  const ingest = (mapped: Lyrics | null) => {
    if (!mapped) return;
    const key = mapped.provider ?? mapped.label ?? mapped.source ?? `unknown-${out.length}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push(mapped);
    if (mapped.provider) storeLyrics(track.id, mapped, mapped.provider);
    onUpdate?.(sortLyricsOptions(out));
  };
  try {
    const seconds = lyricDuration(track, durationSeconds);
    if (onUpdate) {
      try {
        const stop = await listenLyricsOption((event) => {
          if (disposed || event.request_id !== requestId) return;
          ingest(toLyrics(event.result));
        });
        if (typeof stop === "function") unlisten = stop;
      } catch {
        /* event channel unavailable: fall back to the final command result */
      }
    }
    const res = await fetchLyricsOptionsRust(
      track.id,
      track.title || "",
      track.artist || "",
      seconds,
      requestId,
    );
    for (const item of res ?? []) ingest(toLyrics(item));
    const sorted = sortLyricsOptions(out);
    const best = sorted.find((item) => item.synced) ?? sorted[0];
    if (best) storeLyrics(track.id, best);
    return sorted;
  } catch {
    return sortLyricsOptions(out);
  } finally {
    disposed = true;
    try {
      unlisten?.();
    } catch {
      /* listener already gone */
    }
  }
}
