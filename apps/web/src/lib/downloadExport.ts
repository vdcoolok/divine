// Shared export flow for the playlist and artist download managers. Desktop
// and iOS use the Rust export command (folder picker on desktop); Android
// routes through the DivineNative SAF bridge so files land in a user-chosen
// public folder instead of app-private storage.

import {
  exportDownloads,
  listExportFiles,
  openFolderNative,
  type ExportDownloadsResult,
} from "./api.ts";

// Android bridge returns picker/copy results asynchronously over the
// `divine-export-result` window event; desktop returns synchronously via IPC.

export interface ExportOutcome extends ExportDownloadsResult {
  cancelled?: boolean;
}

interface AndroidExportDetail {
  cancelled?: boolean;
  destination?: string;
  exported?: number;
  failed?: string[];
}

function androidBridge(): any {
  if (typeof window === "undefined") return null;
  const bridge = (window as any).DivineNative;
  return bridge && typeof bridge === "object" ? bridge : null;
}

export function hasAndroidExportBridge(): boolean {
  return typeof androidBridge()?.pickExportFolder === "function";
}

export async function exportTrackFiles(trackIds: string[]): Promise<ExportOutcome | null> {
  const ids = trackIds.filter((id) => id.trim().length > 0);
  if (ids.length === 0) throw new Error("No completed downloads to export.");
  if (hasAndroidExportBridge()) {
    const sources = await listExportFiles(ids);
    if (!sources || sources.length === 0) throw new Error("No completed downloads to export.");
    const launched = androidBridge().pickExportFolder(JSON.stringify(sources));
    if (!launched) throw new Error("Could not open the folder picker.");
    return null;
  }
  const result = await exportDownloads(ids, null);
  if (!result) return null;
  return result;
}

export function listenAndroidExport(handler: (outcome: ExportOutcome | null) => void): () => void {
  if (typeof window === "undefined") return () => {};
  const listener = (event: Event) => {
    const detail = (event as CustomEvent<AndroidExportDetail | string>).detail;
    let parsed: AndroidExportDetail | null = null;
    if (typeof detail === "string") {
      try {
        parsed = JSON.parse(detail) as AndroidExportDetail;
      } catch {
        parsed = null;
      }
    } else if (detail && typeof detail === "object") {
      parsed = detail;
    }
    if (!parsed || parsed.cancelled) {
      handler(null);
      return;
    }
    handler({
      destination: String(parsed.destination ?? ""),
      exported: Number(parsed.exported ?? 0) || 0,
      failed: Array.isArray(parsed.failed) ? parsed.failed.map(String) : [],
    });
  };
  window.addEventListener("divine-export-result", listener);
  return () => window.removeEventListener("divine-export-result", listener);
}

export function exportDestinationLabel(destination: string): string {
  if (destination.startsWith("content://")) return "The folder you selected";
  if (destination.startsWith("file://")) {
    try {
      return decodeURIComponent(destination.replace(/^file:\/\//, ""));
    } catch {
      return destination;
    }
  }
  return destination;
}

export async function openExportedFolder(destination: string): Promise<void> {
  if (!destination) throw new Error("No folder to open.");
  const bridge = androidBridge();
  if (typeof bridge?.openFolder === "function") {
    const opened = bridge.openFolder(destination);
    if (!opened) throw new Error("No file manager could open this folder on this device.");
    return;
  }
  await openFolderNative(destination);
}
