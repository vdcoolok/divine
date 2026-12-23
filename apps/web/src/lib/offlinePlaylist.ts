// Synthetic "Offline songs" playlist shared by Library, Home and PlaylistView.
import type {
  DivinePlaylist,
  DivineTrack,
  DownloadEntry,
  PlaylistOrderMode,
} from "./api.ts";

export const OFFLINE_PLAYLIST_ID = "__offline__";
export const OFFLINE_PLAYLIST_NAME = "Offline songs";

export const OFFLINE_QUALITY_OPTIONS = [
  { value: "all", label: "All", short: "All" },
  { value: "Lossless (FLAC)", label: "Lossless", short: "FLAC" },
  { value: "High (320kbps)", label: "High", short: "320k" },
  { value: "Medium (160kbps)", label: "Medium", short: "160k" },
  { value: "Low (96kbps)", label: "Low", short: "96k" },
] as const;

export const OFFLINE_SORT_OPTIONS = [
  { value: "recent", label: "Recently downloaded" },
  { value: "title", label: "Title A-Z" },
  { value: "artist", label: "Artist A-Z" },
  { value: "album", label: "Album A-Z" },
  { value: "duration", label: "Duration" },
] as const;

export type OfflineSortId = (typeof OFFLINE_SORT_OPTIONS)[number]["value"];

export const OFFLINE_ORDER_OPTIONS: { value: PlaylistOrderMode; label: string }[] = [
  { value: "keep", label: "Keep order" },
  { value: "shuffle", label: "Shuffle" },
  { value: "smart", label: "Smart shuffle" },
  { value: "artist", label: "Artist" },
  { value: "title", label: "Title" },
  { value: "album", label: "Album" },
  { value: "duration", label: "Duration" },
];

export interface OfflineRow {
  entry: DownloadEntry;
  track: DivineTrack;
  index: number;
}

export function isOfflinePlaylistId(id: string | null | undefined): boolean {
  return id === OFFLINE_PLAYLIST_ID;
}

export function offlinePlaylistMeta(trackCount: number): DivinePlaylist {
  return {
    id: OFFLINE_PLAYLIST_ID,
    name: OFFLINE_PLAYLIST_NAME,
    description: null,
    thumbnail: null,
    track_count: trackCount,
    source: "local",
    owner: "You",
    archived: false,
  };
}

export function downloadEntryToTrack(entry: DownloadEntry): DivineTrack {
  return {
    id: entry.track_id,
    title: entry.title,
    artist: entry.artist,
    album: entry.album,
    duration_ms: entry.duration_ms,
    thumbnail: entry.thumbnail,
    color: null,
    source: entry.source,
    stream_url: null,
  };
}

export function offlineQualityLabel(value: string | null | undefined): string {
  if (!value) return "Audio";
  if (value.startsWith("Lossless")) return "FLAC";
  if (value.startsWith("High")) return "High";
  if (value.startsWith("Medium")) return "Medium";
  if (value.startsWith("Low")) return "Low";
  return value.replace(/\s*\(.*\)/, "");
}

export function formatOfflineBytes(bytes: number): string {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = n;
  let i = -1;
  do {
    value /= 1024;
    i += 1;
  } while (value >= 1024 && i < units.length - 1);
  return `${value >= 10 ? value.toFixed(0) : value.toFixed(1)} ${units[i]}`;
}
