// Reactive offline-download store. Mirrors the Rust DownloadManager index,
// folds progress events into per-track state, and exposes queue/cancel/remove
// actions for the playlist download manager and context menu.

import {
  cancelDownload,
  clearDownloads,
  pauseDownload,
  resumeDownload,
  pauseAllDownloads,
  resumeAllDownloads,
  stopAllDownloads,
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
import {
  ensureMonochromeSession,
  isMonochromeSessionFresh,
  isMonochromeTrack,
  monochromeSessionState,
} from "./monochromeSession.svelte.ts";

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

// Where the download progress toast's "Open" action should land: the last download
// manager list the user visited, falling back to Library (offline songs live there).
export const downloadNav = $state({ lastPath: "/library" });

export function rememberDownloadListPath(path: string): void {
  if (path) downloadNav.lastPath = path;
}

let initPromise: Promise<void> | null = null;
const entryIndex = new Map<string, DownloadEntry>();

export function entryFor(trackId: string): DownloadEntry | undefined {
  if (!trackId) return undefined;
  void downloadState.entries;
  return entryIndex.get(trackId);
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

export function isTrackPaused(trackId: string): boolean {
  return entryFor(trackId)?.status === "paused";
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

export function pausedDownloadCount(): number {
  return downloadState.entries.filter((entry) => entry.status === "paused").length;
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
  const nextIndex = new Map<string, DownloadEntry>();
  for (const entry of next) nextIndex.set(entry.track_id, entry);
  downloadState.entries = next;
  entryIndex.clear();
  for (const entry of downloadState.entries) entryIndex.set(entry.track_id, entry);
  const pruned: Record<string, DownloadProgress> = {};
  for (const [id, progress] of Object.entries(downloadState.progress)) {
    const entry = nextIndex.get(id);
    if (!entry) continue;
    if (entry.status === "completed" && progress.status !== "completed") continue;
    if (entry.status === "failed" && progress.status !== "failed") continue;
    if (entry.status === "paused" && progress.status !== "paused") continue;
    if (entry.status === "cancelled" && progress.status !== "cancelled") continue;
    pruned[id] = progress;
  }
  downloadState.progress = pruned;
}

function applyProgress(progress: DownloadProgress): void {
  const entryStatus = entryIndex.get(progress.track_id)?.status;
  if (entryStatus === "cancelled" && progress.status !== "cancelled") return;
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
  downloadState.progress[progress.track_id] = progress;
  const entry = entryIndex.get(progress.track_id);
  if (entry) {
    entry.status = progress.status;
    entry.downloaded = progress.downloaded;
    if (progress.total > 0) entry.total = progress.total;
    entry.error = progress.error;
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

function isAndroidClient(): boolean {
  if (typeof window === "undefined") return false;
  return typeof (window as any).DivineNative === "object" || /Android/i.test(navigator.userAgent);
}

export async function queueTracks(
  tracks: (Partial<DivineTrack> & { id?: string })[],
  quality?: string | null,
  includeMusicVideos: boolean = false,
): Promise<string[]> {
  const eligible = tracks.filter(
    (track) => track && track.id && String(track.id).trim() && track.source !== "local",
  );
  if (eligible.length === 0) return [];
  const baseQuality = quality || settingsStore.value?.download_quality || "High (320kbps)";
  const groups = new Map<string, typeof eligible>();
  for (const track of eligible) {
    const effective = effectiveDownloadQuality(track, baseQuality, quality != null);
    const list = groups.get(effective);
    if (list) list.push(track);
    else groups.set(effective, [track]);
  }
  const needsMonochromeSession =
    eligible.some((track) => isMonochromeTrack(track)) ||
    [...groups.keys()].some((label) => label.startsWith("Lossless"));
  if (needsMonochromeSession && !isAndroidClient()) {
    await ensureMonochromeSession({ surface: true, reason: "download" }).catch(() => {});
  }
  let effectiveGroups = groups;
  if (needsMonochromeSession && !isMonochromeSessionFresh(monochromeSessionState.status)) {
    const downgraded = new Map<string, typeof eligible>();
    for (const [label, list] of groups) {
      const target = label.startsWith("Lossless") ? "High (320kbps)" : label;
      const existing = downgraded.get(target);
      if (existing) existing.push(...list);
      else downgraded.set(target, [...list]);
    }
    effectiveGroups = downgraded;
  }
  const queued: string[] = [];
  for (const [groupQuality, list] of effectiveGroups) {
    const ids = await queueDownloads(list, groupQuality, includeMusicVideos);
    if (ids.length > 0) queued.push(...ids);
  }
  if (queued.length > 0) {
    await refreshDownloads().catch(() => {});
  }
  return queued;
}

const LOSSLESS_QUALITY = "Lossless (FLAC)";

function effectiveDownloadQuality(
  track: Partial<DivineTrack>,
  baseQuality: string,
  explicit: boolean,
): string {
  if (isMonochromeTrack(track)) {
    // Monochrome serves FLAC lossless by default; explicit High/Low selects AAC.
    if (!explicit) return LOSSLESS_QUALITY;
    if (baseQuality.startsWith("Lossless")) return LOSSLESS_QUALITY;
    return baseQuality;
  }
  // Streaming providers keep the requested lossless label; the Rust resolver
  // matches the track on Monochrome and reports the effective quality if it
  // has to fall back to the provider's best lossy stream.
  return baseQuality;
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

export async function pauseTrackDownload(trackId: string): Promise<void> {
  await pauseDownload(trackId);
  await refreshDownloads().catch(() => {});
}

export async function resumeTrackDownload(trackId: string): Promise<void> {
  await resumeDownload(trackId);
  await refreshDownloads().catch(() => {});
}

export async function pauseAllTrackDownloads(): Promise<number> {
  const count = await pauseAllDownloads();
  await refreshDownloads().catch(() => {});
  return count;
}

export async function resumeAllTrackDownloads(): Promise<number> {
  const count = await resumeAllDownloads();
  await refreshDownloads().catch(() => {});
  return count;
}

export async function stopAllTrackDownloads(): Promise<number> {
  const count = await stopAllDownloads();
  await refreshDownloads().catch(() => {});
  return count;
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
  await queueTracks([track]).catch(() => {});
}
