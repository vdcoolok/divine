// Auto-update state and native bridge orchestration for Linux AppImage and Android APK.
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

export interface UpdateInfo {
  available: boolean;
  platform: string;
  current_version: string;
  current_digest: string | null;
  latest_version: string;
  tag: string;
  title: string;
  notes: string;
  published_at: string;
  html_url: string;
  asset_name: string | null;
  asset_url: string | null;
  asset_size: number;
  asset_digest: string | null;
}

export interface UpdateProgress {
  downloaded: number;
  total: number;
  percent: number;
}

export type UpdatePhase = "idle" | "permission" | "downloading" | "installing" | "restarting";

export const updateState = $state<{
  info: UpdateInfo | null;
  visible: boolean;
  sessionDismissed: boolean;
  phase: UpdatePhase;
  progress: number;
  downloaded: number;
  total: number;
  error: string;
}>({
  info: null,
  visible: false,
  sessionDismissed: false,
  phase: "idle",
  progress: 0,
  downloaded: 0,
  total: 0,
  error: "",
});

const IGNORE_KEY = "divine.update.ignoreToday";
const CHECK_INTERVAL_MS = 30 * 60 * 1000;
let started = false;
let lastCheckedAt = 0;
let installStartedAt = 0;
let installDismissTimer: ReturnType<typeof setTimeout> | undefined;

function todayKey() {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

export function isIgnoredToday(): boolean {
  try {
    return typeof window !== "undefined" && window.localStorage.getItem(IGNORE_KEY) === todayKey();
  } catch {
    return false;
  }
}

function clearIgnoreToday() {
  try {
    window.localStorage.removeItem(IGNORE_KEY);
  } catch {}
}

function tauriAvailable(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof (window as any).__TAURI_INTERNALS__ === "object"
  );
}

function nativeBridge(): any {
  return typeof window !== "undefined" ? (window as any).DivineNative : null;
}

function currentPlatformDigest(): string | null {
  try {
    const native = nativeBridge();
    if (native && typeof native.getApkSha256 === "function") {
      const value = native.getApkSha256();
      if (typeof value === "string" && value.trim()) return value.trim();
    }
  } catch (error) {
    console.warn("Divine update: APK digest unavailable", error);
  }
  return null;
}

export async function refreshUpdate(): Promise<void> {
  if (!tauriAvailable()) return;
  if (
    updateState.phase === "downloading" ||
    updateState.phase === "installing" ||
    updateState.phase === "restarting"
  ) {
    return;
  }
  lastCheckedAt = Date.now();
  const digest = currentPlatformDigest();
  try {
    const info = await invoke<UpdateInfo>("check_for_update", { currentDigest: digest });
    if (!info || !info.available || !info.asset_url) {
      updateState.info = info?.available ? info : null;
      updateState.visible = false;
      return;
    }
    updateState.info = info;
    if (!updateState.sessionDismissed && !isIgnoredToday()) {
      updateState.visible = true;
    }
  } catch (error) {
    console.warn("Divine update check failed", error);
  }
}

async function beginDownload(): Promise<void> {
  const info = updateState.info;
  if (!info?.asset_url) return;
  updateState.phase = "downloading";
  updateState.progress = 0;
  updateState.downloaded = 0;
  updateState.total = info.asset_size || 0;
  updateState.error = "";
  try {
    const path = await invoke<string>("download_update", {
      url: info.asset_url,
      digest: info.asset_digest ?? null,
    });
    if (info.platform === "android") {
      updateState.phase = "installing";
      installStartedAt = Date.now();
      const native = nativeBridge();
      if (typeof native?.installApk !== "function") {
        throw new Error("Android installer bridge is unavailable.");
      }
      const launched = native.installApk(path);
      if (!launched) {
        updateState.phase = "idle";
        throw new Error("Allow installs from Divine in Settings, then update again.");
      }
      return;
    }
    updateState.phase = "restarting";
    await invoke("apply_update", { path });
  } catch (error: any) {
    updateState.phase = "idle";
    updateState.error =
      typeof error === "string"
        ? error
        : error?.message ?? "The update could not be installed.";
  }
}

export async function acceptUpdate(): Promise<void> {
  const info = updateState.info;
  if (!info?.available || !info.asset_url) return;
  if (
    updateState.phase === "downloading" ||
    updateState.phase === "installing" ||
    updateState.phase === "restarting" ||
    updateState.phase === "permission"
  ) {
    return;
  }
  updateState.error = "";
  clearIgnoreToday();

  if (info.platform === "android") {
    const native = nativeBridge();
    let allowed = true;
    try {
      if (typeof native?.canInstallUnknownApps === "function") {
        allowed = !!native.canInstallUnknownApps();
      }
    } catch {
      allowed = true;
    }
    if (!allowed) {
      updateState.phase = "permission";
      try {
        if (typeof native?.openInstallPermissionSettings !== "function") {
          throw new Error("Install permission settings are unavailable.");
        }
        native.openInstallPermissionSettings();
      } catch (error: any) {
        updateState.phase = "idle";
        updateState.error =
          typeof error === "string"
            ? error
            : error?.message ?? "Could not open install permission settings.";
      }
      return;
    }
  }
  await beginDownload();
}

export function dismissForSession(): void {
  updateState.sessionDismissed = true;
  updateState.visible = false;
}

export function ignoreToday(): void {
  try {
    window.localStorage.setItem(IGNORE_KEY, todayKey());
  } catch {}
  updateState.visible = false;
}

function onInstallPermissionResult(event: Event) {
  if (updateState.phase !== "permission") return;
  const granted = !!(event as CustomEvent).detail?.granted;
  updateState.phase = "idle";
  if (granted) {
    void beginDownload();
  } else {
    updateState.error = "Allow installs from Divine in Settings to update the app.";
  }
}

function resetStalledInstaller() {
  if (updateState.phase !== "installing" || !installStartedAt) return;
  if (installDismissTimer !== undefined) clearTimeout(installDismissTimer);
  installDismissTimer = setTimeout(() => {
    if (updateState.phase === "installing" && Date.now() - installStartedAt > 2500) {
      updateState.phase = "idle";
      updateState.error = "Installation was not completed. Tap Update now to try again.";
    }
  }, 1400);
}

function onVisibilityChange() {
  if (document.hidden) return;
  if (updateState.phase === "installing") {
    resetStalledInstaller();
    return;
  }
  if (!updateState.visible && updateState.info?.available && !updateState.sessionDismissed) {
    if (!isIgnoredToday()) updateState.visible = true;
  }
  if (Date.now() - lastCheckedAt > CHECK_INTERVAL_MS && updateState.phase === "idle") {
    void refreshUpdate();
  }
}

export function initUpdater(): () => void {
  if (!tauriAvailable() || started) return () => {};
  started = true;

  void listen<UpdateProgress>("update-progress", (event) => {
    const payload = event.payload;
    if (!payload) return;
    updateState.downloaded = payload.downloaded;
    updateState.total = payload.total || updateState.info?.asset_size || 0;
    updateState.progress =
      payload.total > 0
        ? payload.percent
        : updateState.total > 0
          ? (payload.downloaded / updateState.total) * 100
          : 0;
  });

  window.addEventListener("divine-install-permission-result", onInstallPermissionResult);
  document.addEventListener("visibilitychange", onVisibilityChange);

  const timer = setTimeout(() => {
    void refreshUpdate();
  }, 900);

  return () => {
    started = false;
    clearTimeout(timer);
    if (installDismissTimer !== undefined) clearTimeout(installDismissTimer);
    window.removeEventListener("divine-install-permission-result", onInstallPermissionResult);
    document.removeEventListener("visibilitychange", onVisibilityChange);
  };
}

export function formatUpdateSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

export function formatUpdateDate(value: string): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderInline(raw: string): string {
  let value = escapeHtml(raw);
  value = value.replace(/`([^`]+)`/g, "<code>$1</code>");
  value = value.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  value = value.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noreferrer">$1</a>');
  return value;
}

export function formatReleaseNotes(markdown: string): string {
  if (!markdown) return "";
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const out: string[] = [];
  let inList = false;
  let tableRows: string[][] = [];

  const closeList = () => {
    if (inList) {
      out.push("</ul>");
      inList = false;
    }
  };
  const flushTable = () => {
    if (!tableRows.length) return;
    const rows = tableRows;
    tableRows = [];
    out.push('<div class="un-table-wrap"><table class="un-table">');
    rows.forEach((cells, rowIndex) => {
      const tag = rowIndex === 0 ? "th" : "td";
      out.push(
        "<tr>" +
          cells.map((cell) => `<${tag}>${renderInline(cell)}</${tag}>`).join("") +
          "</tr>",
      );
    });
    out.push("</table></div>");
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      closeList();
      flushTable();
      continue;
    }
    if (/^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?$/.test(trimmed)) {
      continue;
    }
    if (trimmed.startsWith("|") && trimmed.endsWith("|")) {
      closeList();
      const cells = trimmed.slice(1, -1).split("|").map((cell) => cell.trim());
      tableRows.push(cells);
      continue;
    }
    flushTable();
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      closeList();
      out.push('<hr class="un-rule" />');
      continue;
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(trimmed);
    if (heading) {
      closeList();
      out.push(
        `<div class="un-h un-h${Math.min(heading[1].length, 3)}">${renderInline(heading[2])}</div>`,
      );
      continue;
    }
    if (trimmed.startsWith(">")) {
      closeList();
      out.push(`<blockquote>${renderInline(trimmed.replace(/^>\s?/, ""))}</blockquote>`);
      continue;
    }
    const bullet = /^[-*+]\s+(.*)$/.exec(trimmed);
    if (bullet) {
      if (!inList) {
        out.push("<ul>");
        inList = true;
      }
      out.push(`<li>${renderInline(bullet[1])}</li>`);
      continue;
    }
    closeList();
    out.push(`<p>${renderInline(trimmed)}</p>`);
  }
  closeList();
  flushTable();
  return out.join("");
}
