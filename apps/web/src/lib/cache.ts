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

function clearTransientCaches() {
  try {
    const stale: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (!key) continue;
      if (
        key.startsWith("divine.playlist.tracks.v1.") ||
        key.startsWith("divine.artist.detail.v1.")
      ) {
        stale.push(key);
      }
    }
    for (const key of stale) window.localStorage.removeItem(key);
  } catch {}
}

function writeJson(key: string, value: unknown): boolean {
  const serialized = JSON.stringify(value);
  try {
    window.localStorage.setItem(key, serialized);
    return true;
  } catch {}
  clearTransientCaches();
  try {
    window.localStorage.setItem(key, serialized);
    return true;
  } catch {
    return false;
  }
}

// Local file covers are base64 JPEG data URLs; keeping them on every track in
// the snapshot cache can exhaust the localStorage quota and silently drop
// library writes. Playlist cover thumbnails stay on the playlist objects.
function compactTrack(track: DivineTrack): DivineTrack {
  const thumb = track.thumbnail;
  if (typeof thumb === "string" && thumb.startsWith("data:") && thumb.length > 16384) {
    return { ...track, thumbnail: null };
  }
  return track;
}

function compactTracks(tracks: DivineTrack[]): DivineTrack[] {
  return tracks.map(compactTrack);
}

export function readLibraryCache(): LibraryCache | null {
  const data = readJson<LibraryCache>(LIBRARY_KEY);
  if (!data || !Array.isArray(data.tracks) || !Array.isArray(data.playlists)) return null;
  return data;
}

function buildLibraryCachePayload(data: Omit<LibraryCache, "savedAt">): LibraryCache {
  return {
    ...data,
    tracks: compactTracks(data.tracks),
    artists: data.artists.map((artist) =>
      typeof artist.thumbnail === "string" &&
      artist.thumbnail.startsWith("data:") &&
      artist.thumbnail.length > 16384
        ? { ...artist, thumbnail: null }
        : artist,
    ),
    albums: data.albums.map((album) =>
      typeof album.thumbnail === "string" &&
      album.thumbnail.startsWith("data:") &&
      album.thumbnail.length > 16384
        ? { ...album, thumbnail: null }
        : album,
    ),
    savedAt: Date.now(),
  };
}

// A full library snapshot can exceed WebKitGTK's localStorage quota. Hashing
// counts and boundary ids is cheap and lets us skip serializing/catching the
// same oversized payload again on every route remount.
function librarySignature(data: Omit<LibraryCache, "savedAt">): string {
  const tracks = data.tracks;
  const playlists = data.playlists;
  const artists = data.artists;
  const albums = data.albums;
  return [
    tracks.length,
    playlists.length,
    artists.length,
    albums.length,
    data.likedIds.length,
    tracks[0]?.id ?? "",
    tracks[tracks.length - 1]?.id ?? "",
    playlists[0]?.id ?? "",
    albums[albums.length - 1]?.id ?? "",
  ].join(":");
}

let failedLibraryCacheSig = "";

export function writeLibraryCache(data: Omit<LibraryCache, "savedAt">): boolean {
  const sig = librarySignature(data);
  if (sig === failedLibraryCacheSig) return false;
  const ok = writeJson(LIBRARY_KEY, buildLibraryCachePayload(data));
  failedLibraryCacheSig = ok ? "" : sig;
  return ok;
}

let pendingLibraryCache: Omit<LibraryCache, "savedAt"> | null = null;
let pendingLibraryCacheTimer: number | null = null;

function flushLibraryCache() {
  pendingLibraryCacheTimer = null;
  const data = pendingLibraryCache;
  pendingLibraryCache = null;
  if (data) writeLibraryCache(data);
}

// Route switches reload the library; serialize and persist the snapshot after the
// frame has settled so the first paint of the new view is not blocked by JSON work.
export function scheduleLibraryCacheWrite(data: Omit<LibraryCache, "savedAt">) {
  if (librarySignature(data) === failedLibraryCacheSig) return;
  pendingLibraryCache = data;
  if (pendingLibraryCacheTimer !== null) window.clearTimeout(pendingLibraryCacheTimer);
  const idle = (window as Window & {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
  }).requestIdleCallback;
  if (typeof idle === "function") {
    pendingLibraryCacheTimer = idle(() => {
      pendingLibraryCacheTimer = null;
      flushLibraryCache();
    }, { timeout: 2000 }) as unknown as number;
  } else {
    pendingLibraryCacheTimer = window.setTimeout(flushLibraryCache, 1200);
  }
}

export function readHomeCache(): HomeCache | null {
  const data = readJson<HomeCache>(HOME_KEY);
  if (!data || !Array.isArray(data.featured) || !Array.isArray(data.recent)) return null;
  return data;
}

export function writeHomeCache(featured: DivineTrack[], recent: DivineTrack[]) {
  writeJson(HOME_KEY, {
    featured: compactTracks(featured),
    recent: compactTracks(recent),
    savedAt: Date.now(),
  });
}

export function readPlaylistTracks(playlistId: string): DivineTrack[] | null {
  const data = readJson<DivineTrack[]>(PLAYLIST_TRACKS_PREFIX + playlistId);
  return Array.isArray(data) ? data : null;
}

export function writePlaylistTracks(playlistId: string, tracks: DivineTrack[]) {
  writeJson(PLAYLIST_TRACKS_PREFIX + playlistId, compactTracks(tracks));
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

function comparePlaylistNames(a: DivinePlaylist, b: DivinePlaylist): number {
  const an = (a.name ?? "").toLowerCase();
  const bn = (b.name ?? "").toLowerCase();
  if (an < bn) return -1;
  if (an > bn) return 1;
  return 0;
}

// Mirror get_playlists(): provider playlists keep their provider order and
// local playlists follow in SQLite's name COLLATE NOCASE order. Local entries
// are re-sorted on rename so cached state matches the persisted reload order.
export function upsertLibraryPlaylist(
  list: DivinePlaylist[],
  playlist: DivinePlaylist,
): DivinePlaylist[] {
  if (playlist.source !== "local") {
    const existing = list.findIndex((p) => p.id === playlist.id);
    if (existing >= 0) {
      const next = list.slice();
      next[existing] = playlist;
      return next;
    }
    const firstLocal = list.findIndex((p) => p.source === "local");
    const next = list.slice();
    next.splice(firstLocal < 0 ? next.length : firstLocal, 0, playlist);
    return next;
  }
  const without = list.filter((p) => p.id !== playlist.id);
  let insertAt = without.length;
  for (let i = 0; i < without.length; i += 1) {
    const current = without[i];
    if (current.source !== "local") continue;
    if (comparePlaylistNames(playlist, current) < 0) {
      insertAt = i;
      break;
    }
  }
  without.splice(insertAt, 0, playlist);
  return without;
}

function hasPlaylistCover(playlist: DivinePlaylist): boolean {
  return typeof playlist.thumbnail === "string" && playlist.thumbnail.trim().length > 0;
}

// GET responses can resolve after a local mutation has already written newer
// metadata for the same playlist. Refuse a response that would drop a cover or
// roll the track count backwards.
export function isStalePlaylistMeta(
  candidate: DivinePlaylist,
  current: DivinePlaylist | null | undefined,
): boolean {
  if (!current) return false;
  const currentCount = current.track_count ?? 0;
  const candidateCount = candidate.track_count ?? 0;
  if (candidateCount < currentCount) return true;
  if (hasPlaylistCover(current) && !hasPlaylistCover(candidate) && candidateCount <= currentCount) {
    return true;
  }
  return false;
}

export function writePlaylistMeta(playlist: DivinePlaylist) {
  writeJson(PLAYLIST_META_PREFIX + playlist.id, playlist);
  const library = readLibraryCache();
  if (!library) return;
  if (!library.playlists.some((p) => p.id === playlist.id)) return;
  const playlists = upsertLibraryPlaylist(library.playlists, playlist);
  writeLibraryCache({ ...library, playlists });
}

// Persist playlist metadata and keep the LibraryCache copy aligned in the same
// write. New entries land in their persisted position instead of jumping to
// the front of the library ahead of a reload.
export function rememberPlaylist(playlist: DivinePlaylist) {
  writeJson(PLAYLIST_META_PREFIX + playlist.id, playlist);
  const library = readLibraryCache();
  if (!library) return;
  const playlists = upsertLibraryPlaylist(library.playlists, playlist);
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
