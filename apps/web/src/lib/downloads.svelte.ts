// Reactive offline-download store. Mirrors the Rust DownloadManager index,
// folds progress events into per-track state, and exposes queue/cancel/remove
// actions for the playlist download manager and context menu.

import {
  cancelDownload,
  clearDownloads,
  getDownloads,
  onDownloadProgress,
  onDownloadsChanged,
  queueDownloads,
  removeDownload,
  type DownloadEntry,
  type DownloadProgress,
  type DivineTrack,
  type StorageInfo,
} from "./api.ts";
import { loadSettings, settingsStore } from "./settings.svelte.ts";

export const downloadState = $state<{
  entries: DownloadEntry[];
  progress: Record<string, DownloadProgress>;
  initialized: boolean;
  loading: boolean;
  error: string;
  lastStorage: StorageInfo | null;
}>({
  entries: [],
  progress: {},
  initialized: false,
  loading: false,
  error: "",
  lastStorage: null,
});

let initPromise: Promise<void> | null = null;

export function entryFor(trackId: string): DownloadEntry | undefined {
  if (!trackId) return undefined;
  return downloadState.entries.find((entry) => entry.track_id === trackId);
}

export function progressFor(trackId: string): DownloadProgress | undefined {
  return trackId ? downloadState.progress[trackId] : undefined;
}

export function isTrackOffline(track: Pick<DivineTrack, "id" | "source"> | null | undefined): boolean {
  if (!track) return false;
  if (track.source === "local") return true;
  return entryFor(track.id)?.status === "completed";
}

export function isTrackDownloading(trackId: string): boolean {
  const status = entryFor(trackId)?.status;
  return status === "queued" || status === "downloading";
}

export function downloadedIds(): string[] {
  return downloadState.entries
    .filter((entry) => entry.status === "completed")
    .map((entry) => entry.track_id);
}

export function activeDownloadCount(): number {
  return downloadState.entries.filter(
    (entry) => entry.status === "queued" || entry.status === "downloading",
  ).length;
}

export function offlineBytes(): number {
  return downloadState.entries.reduce(
    (total, entry) => (entry.status === "completed" ? total + (entry.downloaded || 0) : total),
    0,
  );
}

export function displayProgress(entry: DownloadEntry | undefined, progress: DownloadProgress | undefined) {
  const downloaded = progress?.downloaded ?? entry?.downloaded ?? 0;
  const total = progress?.total ?? entry?.total ?? 0;
  const status = progress?.status ?? entry?.status ?? "idle";
  const percent = total > 0 ? Math.max(0, Math.min(100, (downloaded / total) * 100)) : status === "completed" ? 100 : 0;
  return { downloaded, total, status, percent };
}

function mergeEntries(entries: DownloadEntry[]): void {
  const next = Array.isArray(entries) ? entries : [];
  const known = new Set(next.map((entry) => entry.track_id));
  downloadState.entries = next;
  const pruned: Record<string, DownloadProgress> = {};
  for (const [id, progress] of Object.entries(downloadState.progress)) {
    if (!known.has(id)) continue;
    const entry = next.find((item) => item.track_id === id);
    if (entry && entry.status === "completed" && progress.status !== "completed") continue;
    if (entry && entry.status === "failed" && progress.status !== "failed") continue;
    pruned[id] = progress;
  }
  downloadState.progress = pruned;
}

function applyProgress(progress: DownloadProgress): void {
  const current = downloadState.progress[progress.track_id];
  if (
    current &&
    current.status === progress.status &&
    current.downloaded === progress.downloaded &&
    current.total === progress.total &&
    current.error === progress.error
  ) {
    return;
  }
  downloadState.progress = {
    ...downloadState.progress,
    [progress.track_id]: progress,
  };
  const idx = downloadState.entries.findIndex((entry) => entry.track_id === progress.track_id);
  if (idx >= 0) {
    const entry = downloadState.entries[idx];
    const nextEntry: DownloadEntry = {
      ...entry,
      status: progress.status,
      downloaded: progress.downloaded,
      total: progress.total || entry.total,
      error: progress.error,
    };
    const copy = downloadState.entries.slice();
    copy[idx] = nextEntry;
    downloadState.entries = copy;
  }
}

export async function refreshDownloads(): Promise<void> {
  downloadState.loading = downloadState.entries.length === 0;
  try {
    const entries = await getDownloads();
    mergeEntries(entries);
    downloadState.error = "";
  } catch (error) {
    downloadState.error = typeof error === "string" ? error : "Could not load downloads.";
  } finally {
    downloadState.loading = false;
  }
}

export function initDownloads(): Promise<void> {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    try {
      await Promise.all([
        onDownloadsChanged((entries) => mergeEntries(entries)),
        onDownloadProgress((progress) => applyProgress(progress)),
      ]);
    } catch {
      // Event bridge unavailable (web preview); polling below still works.
    }
    await refreshDownloads();
    downloadState.initialized = true;
  })();
  return initPromise;
}

export async function queueTracks(tracks: (Partial<DivineTrack> & { id?: string })[], quality?: string | null): Promise<string[]> {
  const eligible = tracks.filter(
    (track) => track && track.id && String(track.id).trim() && track.source !== "local",
  );
  if (eligible.length === 0) return [];
  const useQuality = quality || settingsStore.value?.download_quality || "High (320kbps)";
  const queued = await queueDownloads(eligible, useQuality);
  // Optimistic queued entries keep the manager responsive before the
  // downloads-changed event arrives.
  const now = Date.now();
  for (const track of eligible) {
    const id = String(track.id);
    if (!queued.includes(id)) continue;
    const existing = entryFor(id);
    if (existing && existing.status !== "cancelled" && existing.status !== "failed") continue;
    applyProgress({
      track_id: id,
      status: "queued",
      downloaded: 0,
      total: existing?.total ?? 0,
      error: null,
    });
  }
  if (queued.length > 0) {
    await refreshDownloads().catch(() => {});
  }
  return queued;
}

export async function cancelTrackDownload(trackId: string): Promise<void> {
  await cancelDownload(trackId);
  applyProgress({
    track_id: trackId,
    status: "cancelled",
    downloaded: 0,
    total: progressFor(trackId)?.total ?? 0,
    error: null,
  });
  await refreshDownloads().catch(() => {});
}

export async function removeTrackDownload(trackId: string): Promise<void> {
  await removeDownload(trackId);
  mergeEntries(downloadState.entries.filter((entry) => entry.track_id !== trackId));
  const { [trackId]: _removed, ...rest } = downloadState.progress;
  downloadState.progress = rest;
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("divine:download-removed", { detail: { track_id: trackId } }));
  }
  await refreshDownloads().catch(() => {});
}

export async function clearAllDownloads(): Promise<StorageInfo> {
  const info = await clearDownloads();
  downloadState.lastStorage = info;
  downloadState.progress = {};
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("divine:downloads-cleared"));
  }
  await refreshDownloads().catch(() => {});
  return info;
}

export async function maybeAutoDownload(track: DivineTrack | null | undefined): Promise<void> {
  if (!track || !track.id || track.source === "local") return;
  const settings = settingsStore.value ?? (await loadSettings().catch(() => null));
  if (!settings?.auto_download) return;
  const existing = entryFor(track.id);
  if (existing && existing.status !== "cancelled" && existing.status !== "failed") return;
  const quality = settings.download_quality || "High (320kbps)";
  await queueTracks([track], quality).catch(() => {});
}
