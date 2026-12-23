// Small localStorage snapshot cache so views render instantly and refresh in
// the background instead of blocking on provider network calls.

import type {
  DivineTrack,
  DivinePlaylist,
  DivineArtist,
  DivineAlbum,
  ArtistDetail,
} from "./api.ts";

export interface LibraryCache {
  tracks: DivineTrack[];
  playlists: DivinePlaylist[];
  artists: DivineArtist[];
  albums: DivineAlbum[];
  likedIds: string[];
  savedAt: number;
}

export interface HomeCache {
  featured: DivineTrack[];
  recent: DivineTrack[];
  savedAt: number;
}

const LIBRARY_KEY = "divine.library.cache.v1";
const HOME_KEY = "divine.home.cache.v1";
const PLAYLIST_TRACKS_PREFIX = "divine.playlist.tracks.v1.";
const PLAYLIST_META_PREFIX = "divine.playlist.meta.v1.";

function readJson<T>(key: string): T | null {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

export function readLibraryCache(): LibraryCache | null {
  const data = readJson<LibraryCache>(LIBRARY_KEY);
  if (!data || !Array.isArray(data.tracks) || !Array.isArray(data.playlists)) return null;
  return data;
}

export function writeLibraryCache(data: Omit<LibraryCache, "savedAt">) {
  writeJson(LIBRARY_KEY, { ...data, savedAt: Date.now() });
}

export function readHomeCache(): HomeCache | null {
  const data = readJson<HomeCache>(HOME_KEY);
  if (!data || !Array.isArray(data.featured) || !Array.isArray(data.recent)) return null;
  return data;
}

export function writeHomeCache(featured: DivineTrack[], recent: DivineTrack[]) {
  writeJson(HOME_KEY, { featured, recent, savedAt: Date.now() });
}

export function readPlaylistTracks(playlistId: string): DivineTrack[] | null {
  const data = readJson<DivineTrack[]>(PLAYLIST_TRACKS_PREFIX + playlistId);
  return Array.isArray(data) ? data : null;
}

export function writePlaylistTracks(playlistId: string, tracks: DivineTrack[]) {
  writeJson(PLAYLIST_TRACKS_PREFIX + playlistId, tracks);
}

export function clearPlaylistTracks(playlistId: string) {
  try {
    window.localStorage.removeItem(PLAYLIST_TRACKS_PREFIX + playlistId);
  } catch {}
}

export function readPlaylistMeta(playlistId: string): DivinePlaylist | null {
  const fromMeta = readJson<DivinePlaylist>(PLAYLIST_META_PREFIX + playlistId);
  if (fromMeta) return fromMeta;
  const library = readLibraryCache();
  return library?.playlists.find((p) => p.id === playlistId) ?? null;
}

export function writePlaylistMeta(playlist: DivinePlaylist) {
  writeJson(PLAYLIST_META_PREFIX + playlist.id, playlist);
  const library = readLibraryCache();
  if (!library) return;
  const index = library.playlists.findIndex((p) => p.id === playlist.id);
  if (index < 0) return;
  const playlists = library.playlists.map((p) => (p.id === playlist.id ? playlist : p));
  writeLibraryCache({ ...library, playlists });
}

// Persist playlist metadata and keep the LibraryCache copy aligned in the same
// write. Newly created playlists are prepended without disturbing existing
// entries; existing entries keep their current library order.
export function rememberPlaylist(playlist: DivinePlaylist) {
  writeJson(PLAYLIST_META_PREFIX + playlist.id, playlist);
  const library = readLibraryCache();
  if (!library) return;
  const index = library.playlists.findIndex((p) => p.id === playlist.id);
  const playlists = index >= 0
    ? library.playlists.map((p) => (p.id === playlist.id ? playlist : p))
    : [playlist, ...library.playlists];
  writeLibraryCache({ ...library, playlists });
}

export function forgetPlaylist(playlistId: string) {
  try {
    window.localStorage.removeItem(PLAYLIST_META_PREFIX + playlistId);
    window.localStorage.removeItem(PLAYLIST_TRACKS_PREFIX + playlistId);
  } catch {}
  const library = readLibraryCache();
  if (!library) return;
  writeLibraryCache({
    ...library,
    playlists: library.playlists.filter((p) => p.id !== playlistId),
  });
}

export function readArtistDetail(name: string): ArtistDetail | null {
  const detail = readJson<ArtistDetail>(artistDetailKey(name));
  if (!detail || typeof detail !== "object" || !detail.artist) return null;
  if (typeof detail.artist.name !== "string" || !detail.artist.name.trim()) return null;
  if (!Array.isArray(detail.tracks) || !Array.isArray(detail.albums)) return null;
  if (typeof detail.is_band !== "boolean" || !Array.isArray(detail.members)) return null;
  return detail;
}

export function writeArtistDetail(name: string, detail: ArtistDetail) {
  const key = artistDetailKey(name);
  writeJson(key, detail);
  pruneArtistCache(key, Date.now());
}

const ARTIST_DETAIL_PREFIX = "divine.artist.detail.v1.";
const ARTIST_INDEX_KEY = "divine.artist.cache.index.v1";
const ARTIST_CACHE_LIMIT = 24;

function artistDetailKey(name: string): string {
  const normalized = name
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .join(" ");
  return ARTIST_DETAIL_PREFIX + encodeURIComponent(normalized || "unknown");
}

function pruneArtistCache(key: string, savedAt: number) {
  const index = readJson<Record<string, number>>(ARTIST_INDEX_KEY);
  const entries: Record<string, number> = index && typeof index === "object" ? { ...index } : {};
  for (const [existing, ts] of Object.entries(entries)) {
    if (!existing.startsWith(ARTIST_DETAIL_PREFIX)) delete entries[existing];
    else if (typeof ts !== "number" || !Number.isFinite(ts)) entries[existing] = 0;
  }
  entries[key] = savedAt;
  const ordered = Object.entries(entries).sort((a, b) => b[1] - a[1]);
  for (const [stale] of ordered.slice(ARTIST_CACHE_LIMIT)) {
    try {
      window.localStorage.removeItem(stale);
    } catch {}
    delete entries[stale];
  }
  writeJson(ARTIST_INDEX_KEY, entries);
}

const LAST_PLAYED_KEY = "divine.playlist.lastPlayed.v1";

export function readLastPlayedPlaylists(): Record<string, number> {
  const data = readJson<Record<string, number>>(LAST_PLAYED_KEY);
  if (!data || typeof data !== "object") return {};
  const out: Record<string, number> = {};
  for (const [id, ts] of Object.entries(data)) {
    if (typeof ts === "number" && Number.isFinite(ts)) out[id] = ts;
  }
  return out;
}

export function recordPlaylistPlayed(playlistId: string) {
  if (!playlistId) return;
  const data = readLastPlayedPlaylists();
  data[playlistId] = Date.now();
  writeJson(LAST_PLAYED_KEY, data);
}

export function lastPlayedAt(playlistId: string): number {
  return readLastPlayedPlaylists()[playlistId] ?? 0;
}

export function sortPlaylistsForHome<T extends { id: string; track_count?: number; name?: string }>(
  playlists: T[],
): T[] {
  const played = readLastPlayedPlaylists();
  return playlists.slice().sort((a, b) => {
    const ta = played[a.id] ?? 0;
    const tb = played[b.id] ?? 0;
    if (ta && tb && ta !== tb) return tb - ta;
    if (ta && !tb) return -1;
    if (!ta && tb) return 1;
    const ca = a.track_count ?? 0;
    const cb = b.track_count ?? 0;
    if (ca !== cb) return cb - ca;
    return (a.name ?? "").localeCompare(b.name ?? "");
  });
}
