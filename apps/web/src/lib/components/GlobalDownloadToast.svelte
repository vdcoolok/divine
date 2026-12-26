<script lang="ts">
  import ReactIsland from "../../components/ReactIsland.svelte";
  import FluidDownloadToastBridge from "../../components/FluidDownloadToastBridge.tsx";
  import { downloadState, downloadNav } from "../downloads.svelte.ts";
  import { setRoute } from "../state.ts";

  function formatBytes(bytes: number): string {
    if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB";
    const mb = bytes / (1024 * 1024);
    if (mb >= 1000) return `${(mb / 1024).toFixed(1)} GB`;
    if (mb >= 100) return `${Math.round(mb)} MB`;
    return `${mb.toFixed(1)} MB`;
  }

  const summary = $derived.by(() => {
    const entries = downloadState.entries;
    let downloading = 0;
    let queued = 0;
    let paused = 0;
    let downloaded = 0;
    let total = 0;
    for (const entry of entries) {
      const progress = downloadState.progress[entry.track_id];
      const status = progress?.status ?? entry.status;
      if (status === "paused") {
        paused += 1;
        continue;
      }
      if (status !== "downloading" && status !== "queued") continue;
      if (status === "downloading") downloading += 1;
      else queued += 1;
      downloaded += progress?.downloaded ?? entry.downloaded ?? 0;
      total += progress?.total ?? entry.total ?? 0;
    }
    const active = downloading + queued;
    const percent = total > 0 ? Math.max(0, Math.min(99, Math.floor((downloaded / total) * 100))) : 0;
    const title =
      active === 1
        ? "Downloading 1 track"
        : active > 1
          ? `Downloading ${active} tracks`
          : "";
    const bits: string[] = [];
    if (active > 0) {
      if (total > 0) bits.push(`${percent}%`);
      if (total > 0) bits.push(`${formatBytes(downloaded)} of ${formatBytes(total)}`);
      if (queued > 0) bits.push(`${queued} queued`);
      if (total <= 0 && queued > 0) bits.push("Waiting to start");
    }
    const description = bits.join(" · ");

    const notificationShowing = active > 0 || paused > 0;
    const pausedOnly = active === 0 && paused > 0;
    const notificationTitle = pausedOnly
      ? "Downloads paused"
      : active === 1
        ? "Downloading 1 track"
        : `Downloading ${active} tracks`;
    const notificationText = pausedOnly
      ? `${paused} paused`
      : total > 0
        ? `${percent}%${paused > 0 ? ` · ${paused} paused` : queued > 0 ? ` · ${queued} queued` : ""}`
        : queued > 0
          ? `${queued} queued`
          : "Starting...";
    return {
      active,
      downloading,
      queued,
      paused,
      percent,
      activeTotal: total,
      title,
      description,
      notificationShowing,
      notificationTitle,
      notificationText,
      notificationPercent: pausedOnly ? percent : percent,
      notificationIndeterminate: !pausedOnly && total <= 0,
    };
  });

  let lastNotificationSignature = "";

  $effect(() => {
    if (typeof window === "undefined") return;
    const native = (window as any).DivineNative;
    if (!native || typeof native.updateDownloadNotification !== "function") return;
    const s = summary;
    const signature = `${s.notificationShowing}|${s.notificationPercent}|${s.notificationIndeterminate}|${s.notificationTitle}|${s.notificationText}`;
    if (signature === lastNotificationSignature) return;
    lastNotificationSignature = signature;
    try {
      native.updateDownloadNotification(
        s.notificationShowing,
        s.notificationPercent,
        s.notificationIndeterminate,
        s.notificationTitle,
        s.notificationText,
      );
    } catch {
      // Bridge unavailable (web preview or non-Android host).
    }
  });

  function openDownloads() {
    setRoute(downloadNav.lastPath || "/library");
  }
</script>

<ReactIsland
  component={FluidDownloadToastBridge}
  props={{
    active: summary.active > 0,
    title: summary.title,
    description: summary.description,
    percent: summary.percent,
    mode: summary.active > 0 ? "downloading" : "idle",
    onOpen: openDownloads,
  }}
/>

<style>
  :global(.dl-toast-icon) {
    display: inline-flex;
    width: 34px;
    height: 34px;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    border-radius: 999px;
    background: color-mix(in srgb, currentColor 12%, transparent);
    color: currentColor;
    opacity: 0.9;
  }

  :global(.dl-toast-copy) {
    display: flex;
    min-width: 0;
    flex: 1 1 auto;
    flex-direction: column;
    gap: 6px;
    padding: 1px 0;
  }

  :global(.dl-toast-top) {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 10px;
  }

  :global(.dl-toast-title) {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 13px;
    font-weight: 700;
    letter-spacing: -0.01em;
    line-height: 1.2;
  }

  :global(.dl-toast-percent) {
    flex-shrink: 0;
    font-size: 12px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    opacity: 0.9;
  }

  :global(.dl-toast-track) {
    position: relative;
    width: 100%;
    height: 5px;
    overflow: hidden;
    border-radius: 999px;
    background: color-mix(in srgb, currentColor 16%, transparent);
  }

  :global(.dl-toast-fill) {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: currentColor;
    transition: width 260ms ease;
  }

  :global(.dl-toast-fill.is-indeterminate) {
    animation: dl-toast-indeterminate 1.1s ease-in-out infinite alternate;
  }

  :global(.dl-toast-desc) {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 11px;
    line-height: 1.25;
    opacity: 0.68;
  }

  :global(.dl-toast-open) {
    flex-shrink: 0;
    height: 32px;
    padding: 0 13px;
    border: none;
    border-radius: 999px;
    background: color-mix(in srgb, currentColor 10%, transparent);
    color: inherit;
    font: inherit;
    font-size: 12px;
    font-weight: 650;
    line-height: 1;
    cursor: pointer;
    transition: background-color 140ms ease, transform 140ms ease;
  }

  :global(.dl-toast-open:hover) {
    background: color-mix(in srgb, currentColor 16%, transparent);
  }

  :global(.dl-toast-open:active) {
    transform: scale(0.96);
  }

  /* The progress toast is not dismissible, so hide the kit's corner close button. */
  :global(.dl-download-toast > button) {
    display: none !important;
  }

  /* On phones the dock sits along the bottom edge; keep the toast clear above it. */
  @media (max-width: 760px) {
    :global(.divine-dl-toaster) {
      bottom: calc(var(--keyboard-inset, 0px) + env(safe-area-inset-bottom, 0px) + 104px) !important;
    }
  }

  @keyframes dl-toast-indeterminate {
    from {
      transform: translateX(-60%);
    }
    to {
      transform: translateX(180%);
    }
  }
</style>
