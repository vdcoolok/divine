import { getArtistDetails } from "./api.ts";
import type { ArtistDetail } from "./api.ts";
import { readArtistDetail, writeArtistDetail } from "./cache.ts";

export interface ArtistDetailEntry {
  detail: ArtistDetail | null;
  loading: boolean;
  refreshing: boolean;
  error: string;
  fetchedAt: number;
}

export const artistDetails = $state<{ entries: Record<string, ArtistDetailEntry> }>({ entries: {} });

const inFlight = new Map<string, Promise<void>>();
const FRESH_MS = 30_000;

export function artistDetailKey(name: string): string {
  const normalized = name
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .join(" ");
  return normalized || "unknown";
}

export function ensureArtistDetail(name: string): ArtistDetailEntry {
  const key = artistDetailKey(name);
  const existing = artistDetails.entries[key];
  if (existing) return existing;
  const cached = readArtistDetail(name);
  const entry: ArtistDetailEntry = {
    detail: cached,
    loading: !cached,
    refreshing: false,
    error: "",
    fetchedAt: 0,
  };
  artistDetails.entries[key] = entry;
  return entry;
}

function detailSignature(d: ArtistDetail): string {
  return JSON.stringify({
    artist: [d.artist.id, d.artist.name, d.artist.thumbnail ?? "", d.artist.source],
    is_band: d.is_band,
    members: d.members.map((m) => [m.name, m.roles, m.years, m.current]),
    tracks: d.tracks.map((t) => [t.id, t.title, t.artist, t.album, t.duration_ms, t.thumbnail ?? "", t.source]),
    albums: d.albums.map((a) => [a.id, a.title, a.artist, a.year ?? 0, a.thumbnail ?? "", a.source]),
    bio: d.bio ?? "",
    genres: d.genres ?? [],
  });
}

export function refreshArtistDetail(
  name: string,
  artistId: string | null,
  opts: { force?: boolean } = {},
): Promise<void> {
  const entry = ensureArtistDetail(name);
  const key = artistDetailKey(name);
  const pending = inFlight.get(key);
  if (pending) return pending;
  if (!opts.force && entry.detail && entry.fetchedAt > 0 && Date.now() - entry.fetchedAt < FRESH_MS) {
    return Promise.resolve();
  }
  const task = (async () => {
    entry.loading = !entry.detail;
    entry.refreshing = !!entry.detail;
    entry.error = "";
    try {
      const res = await getArtistDetails(name, artistId);
      if (!entry.detail || detailSignature(entry.detail) !== detailSignature(res)) {
        entry.detail = res;
        writeArtistDetail(name, res);
      }
      entry.fetchedAt = Date.now();
    } catch (e) {
      if (!entry.detail) {
        entry.error =
          typeof e === "string" && e.trim()
            ? e
            : e && typeof e === "object" && "message" in e && typeof (e as { message?: unknown }).message === "string"
              ? ((e as { message: string }).message || "Could not load this artist.")
              : "Could not load this artist.";
      }
    } finally {
      entry.loading = false;
      entry.refreshing = false;
      inFlight.delete(key);
    }
  })();
  inFlight.set(key, task);
  return task;
}
