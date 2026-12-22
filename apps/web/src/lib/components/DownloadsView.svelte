<script lang="ts">
  import { onMount } from "svelte";
  import Icon from "./Icon.svelte";
  import {
    getPlaylistTracksPage,
    type DivinePlaylist,
    type DivineTrack,
    type DownloadEntry,
    type DownloadStatus,
  } from "../api.ts";
  import {
    downloadState,
    refreshDownloads,
    queueTracks,
    cancelTrackDownload,
    pauseTrackDownload,
    resumeTrackDownload,
    removeTrackDownload,
    pauseAllTrackDownloads,
    resumeAllTrackDownloads,
    stopAllTrackDownloads,
  } from "../downloads.svelte.ts";
  import { goBack } from "../state.ts";
  import { settingsStore, loadSettings, saveSetting } from "../settings.svelte.ts";

  let { playlistId = "" } = $props();

  type FilterId = "all" | "missing" | "active" | "paused" | "offline" | "failed";

  const LOSSLESS_QUALITY = "Lossless (FLAC)";
  const HIGH_QUALITY = "High (320kbps)";
  const QUALITY_OPTIONS = [
    { value: "Lossless (FLAC)", short: "Lossless", detail: "FLAC" },
    { value: "High (320kbps)", short: "High", detail: "320 kbps" },
    { value: "Medium (160kbps)", short: "Medium", detail: "160 kbps" },
    { value: "Low (96kbps)", short: "Low", detail: "96 kbps" },
  ] as const;

  function normalizeQuality(value: string | null | undefined, fallback = HIGH_QUALITY): string {
    return QUALITY_OPTIONS.some((option) => option.value === value) ? (value as string) : fallback;
  }

  let meta = $state<DivinePlaylist | null>(null);
  let tracks = $state<DivineTrack[]>([]);
  let loading = $state(true);
  let error = $state("");
  let filter = $state<FilterId>("all");
  let filterChosen = $state(false);
  let quality = $state(normalizeQuality(settingsStore.value?.download_quality));
  let qualityTouched = $state(false);
  const hasMonochrome = $derived(tracks.some((track) => track.source === "monochrome"));
  let busy = $state("");
  let notice = $state("");
  let noticeTimer: ReturnType<typeof setTimeout> | undefined;

  const entriesById = $derived.by(() => {
    const map = new Map<string, DownloadEntry>();
    for (const entry of downloadState.entries) map.set(entry.track_id, entry);
    return map;
  });

  const rows = $derived.by(() =>
    tracks.map((track) => {
      const entry = entriesById.get(track.id);
      const progress = downloadState.progress[track.id];
      const status = (entry?.status ?? progress?.status ?? "none") as DownloadStatus | "none";
      const isLocal = track.source === "local";
      const offline = isLocal || status === "completed";
      const downloading = status === "downloading";
      const queued = status === "queued";
      const active = queued || downloading;
      const paused = status === "paused";
      const failed = status === "failed" || status === "cancelled";
      const downloaded = progress?.downloaded ?? entry?.downloaded ?? 0;
      const total = progress?.total ?? entry?.total ?? 0;
      const percent =
        status === "completed" ? 100 : total > 0 ? Math.max(0, Math.min(100, (downloaded / total) * 100)) : 0;
      const missing = !isLocal && !offline && !active && !paused;
      return {
        track,
        entry,
        status,
        isLocal,
        offline,
        active,
        downloading,
        queued,
        paused,
        failed,
        missing,
        downloaded,
        total,
        percent,
      };
    }),
  );

  const counts = $derived({
    all: rows.length,
    offline: rows.filter((row) => row.offline).length,
    active: rows.filter((row) => row.active).length,
    paused: rows.filter((row) => row.paused).length,
    failed: rows.filter((row) => row.failed).length,
    missing: rows.filter((row) => row.missing).length,
  });

  const filteredRows = $derived.by(() => {
    if (filter === "missing") return rows.filter((row) => row.missing);
    if (filter === "active") return rows.filter((row) => row.active);
    if (filter === "paused") return rows.filter((row) => row.paused);
    if (filter === "offline") return rows.filter((row) => row.offline);
    if (filter === "failed") return rows.filter((row) => row.failed);
    return rows;
  });

  const missingTracks = $derived(rows.filter((row) => row.missing).map((row) => row.track));
  const failedTracks = $derived(rows.filter((row) => row.failed).map((row) => row.track));
  const pausedCount = $derived(rows.filter((row) => row.paused).length);
  const activeCount = $derived(rows.filter((row) => row.active).length);
  const stoppedCount = $derived(rows.filter((row) => row.active || row.paused).length);
  const overallPercent = $derived(counts.all > 0 ? Math.round((counts.offline / counts.all) * 100) : 0);
  const offlineBytes = $derived(
    rows.reduce((sum, row) => sum + (row.entry?.status === "completed" ? row.entry.downloaded || 0 : 0), 0),
  );

  const filterOptions = $derived<{ id: FilterId; label: string; count: number }[]>([
    { id: "all", label: "All", count: counts.all },
    { id: "missing", label: "Missing", count: counts.missing },
    { id: "active", label: "Active", count: counts.active },
    { id: "paused", label: "Paused", count: counts.paused },
    { id: "offline", label: "Offline", count: counts.offline },
    { id: "failed", label: "Failed", count: counts.failed },
  ]);

  function formatBytes(bytes: number): string {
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

  function formatTime(ms: number): string {
    const secs = Math.floor((ms || 0) / 1000);
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    const s = secs % 60;
    if (h > 0) return `${h}:${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
    return `${m}:${s.toString().padStart(2, "0")}`;
  }

  function errorMessage(e: unknown, fallback: string): string {
    if (typeof e === "string" && e.trim()) return e;
    if (e && typeof e === "object" && "message" in e) {
      const msg = (e as { message?: unknown }).message;
      if (typeof msg === "string" && msg.trim()) return msg;
    }
    return fallback;
  }

  function flash(message: string) {
    notice = message;
    if (noticeTimer) clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => { notice = ""; }, 3200);
  }

  async function loadAll() {
    loading = true;
    error = "";
    try {
      const all: DivineTrack[] = [];
      let offset = 0;
      let pageMeta: DivinePlaylist | null = null;
      for (let guard = 0; guard < 60; guard += 1) {
        const page = await getPlaylistTracksPage(playlistId, offset, 200, false);
        if (page.playlist) pageMeta = page.playlist;
        if (page.tracks.length > 0) {
          all.push(...page.tracks);
          tracks = all.slice();
        }
        offset += page.tracks.length;
        if (!page.has_more || page.tracks.length === 0) break;
      }
      meta = pageMeta;
      if (!filterChosen && downloadState.entries.some((entry) => entry.status === "queued" || entry.status === "downloading" || entry.status === "paused")) {
        filter = "active";
      }
    } catch (e) {
      error = errorMessage(e, "Could not load this playlist.");
    } finally {
      loading = false;
    }
  }

  onMount(() => {
    void (async () => {
      await refreshDownloads().catch(() => {});
      void loadSettings().catch(() => {});
      await loadAll();
    })();
    return () => { if (noticeTimer) clearTimeout(noticeTimer); };
  });

  $effect(() => {
    if (qualityTouched) return;
    if (hasMonochrome) {
      if (quality !== LOSSLESS_QUALITY) quality = LOSSLESS_QUALITY;
      return;
    }
    const current = settingsStore.value?.download_quality;
    if (current) {
      const normalized = normalizeQuality(current);
      if (normalized !== quality) quality = normalized;
    }
  });

  async function pickQuality(value: string) {
    quality = normalizeQuality(value);
    qualityTouched = true;
    try { await saveSetting("download_quality", quality); } catch {}
  }

  async function queueList(list: DivineTrack[]) {
    if (list.length === 0 || busy) return;
    busy = "queue";
    error = "";
    try {
      const queued = await queueTracks(list, quality);
      if (queued.length > 0) {
        filter = "active";
        filterChosen = true;
        flash(`Queued ${queued.length} ${queued.length === 1 ? "track" : "tracks"}`);
      } else error = "Nothing new to queue.";
    } catch (e) {
      error = errorMessage(e, "Could not queue downloads.");
    } finally {
      busy = "";
    }
  }

  async function pauseAll() {
    if (busy) return;
    busy = "pause";
    try {
      const n = await pauseAllTrackDownloads();
      flash(n > 0 ? `Paused ${n} ${n === 1 ? "download" : "downloads"}` : "Nothing to pause");
    } catch (e) { error = errorMessage(e, "Could not pause downloads."); }
    finally { busy = ""; }
  }

  async function resumeAll() {
    if (busy) return;
    busy = "resume";
    try {
      const n = await resumeAllTrackDownloads();
      flash(n > 0 ? `Resumed ${n} ${n === 1 ? "download" : "downloads"}` : "Nothing to resume");
    } catch (e) { error = errorMessage(e, "Could not resume downloads."); }
    finally { busy = ""; }
  }

  async function stopAll() {
    if (busy) return;
    busy = "stop";
    try {
      const n = await stopAllTrackDownloads();
      flash(n > 0 ? `Stopped ${n} ${n === 1 ? "download" : "downloads"}` : "Nothing to stop");
    } catch (e) { error = errorMessage(e, "Could not stop downloads."); }
    finally { busy = ""; }
  }

  async function rowAction(kind: string, track: DivineTrack) {
    if (busy) return;
    busy = `${kind}:${track.id}`;
    try {
      if (kind === "pause") await pauseTrackDownload(track.id);
      else if (kind === "resume") await resumeTrackDownload(track.id);
      else if (kind === "cancel") { await cancelTrackDownload(track.id); flash("Download stopped"); }
      else if (kind === "remove") { await removeTrackDownload(track.id); flash("Removed download"); }
      else if (kind === "retry") { const q = await queueTracks([track], quality); if (q.length === 0) error = "Track is already queued or offline."; }
    } catch (e) {
      error = errorMessage(e, "Download action failed.");
    } finally {
      busy = "";
    }
  }

  function statusText(row: (typeof rows)[number]): string {
    if (row.isLocal) return "On device";
    if (row.status === "completed") return "Offline";
    if (row.status === "downloading") return "Downloading";
    if (row.status === "queued") return "Queued";
    if (row.status === "paused") return "Paused";
    if (row.status === "failed") return "Failed";
    if (row.status === "cancelled") return "Stopped";
    return "Online";
  }
</script>

<div class="downloads-page">
  <header class="dl-head">
    <button type="button" class="back-btn" onclick={() => goBack()} aria-label="Back to playlist">
      <Icon name="back" size={18} />
      <span>Back</span>
    </button>
    <div class="dl-head-copy">
      <span class="dl-eyebrow">Download manager</span>
      <h1 class="dl-title">{meta?.name ?? "Playlist"}</h1>
      <p class="dl-subtitle">
        {counts.offline} of {counts.all} offline
        {#if offlineBytes > 0} · {formatBytes(offlineBytes)} stored{/if}
      </p>
    </div>
    <div class="dl-ring" style="--p:{overallPercent}%" aria-label={`${overallPercent}% offline`}>
      <span>{overallPercent}%</span>
    </div>
  </header>

  <section class="dl-overview" aria-label="Download summary">
    <div class="dl-overview-bar"><span style="width:{overallPercent}%"></span></div>
    <div class="dl-overview-stats">
      <div class="dl-metric active"><strong>{counts.active}</strong><span>Active</span></div>
      <div class="dl-metric paused"><strong>{counts.paused}</strong><span>Paused</span></div>
      <div class="dl-metric done"><strong>{counts.offline}</strong><span>Offline</span></div>
      <div class="dl-metric missing"><strong>{counts.missing}</strong><span>Missing</span></div>
      <div class="dl-metric failed"><strong>{counts.failed}</strong><span>Failed</span></div>
    </div>
  </section>

  <section class="dl-toolbar">
    <div class="dl-toolbar-row">
      <div class="dl-control-group">
        <span class="dl-label">Quality</span>
        <div class="dl-segmented" role="group" aria-label="Download quality">
          {#each QUALITY_OPTIONS as option (option.value)}
            <button
              type="button"
              class="dl-segment"
              class:active={quality === option.value}
              aria-pressed={quality === option.value}
              onclick={() => void pickQuality(option.value)}
            >
              {option.short}
            </button>
          {/each}
        </div>
      </div>
      <div class="dl-bulk-actions">
        <button type="button" class="dl-btn primary" disabled={busy !== "" || missingTracks.length === 0} onclick={() => void queueList(missingTracks)}>
          <Icon name="download" size={16} />
          Download missing{missingTracks.length ? ` (${missingTracks.length})` : ""}
        </button>
        {#if failedTracks.length > 0}
          <button type="button" class="dl-btn" disabled={busy !== ""} onclick={() => void queueList(failedTracks)}>
            Retry failed ({failedTracks.length})
          </button>
        {/if}
      </div>
    </div>
    <div class="dl-toolbar-row second">
      <div class="dl-filters" role="tablist" aria-label="Filter tracks">
        {#each filterOptions as option (option.id)}
          <button
            type="button"
            role="tab"
            class="dl-filter"
            class:active={filter === option.id}
            aria-selected={filter === option.id}
            onclick={() => { filter = option.id; filterChosen = true; }}
          >
            {option.label}<span>{option.count}</span>
          </button>
        {/each}
      </div>
      <div class="dl-transport">
        <button type="button" class="dl-btn compact" disabled={busy !== "" || activeCount === 0} onclick={() => void pauseAll()}>
          <Icon name="pause" size={14} /> Pause all
        </button>
        <button type="button" class="dl-btn compact" disabled={busy !== "" || pausedCount === 0} onclick={() => void resumeAll()}>
          <Icon name="play" size={14} /> Resume all
        </button>
        <button type="button" class="dl-btn compact danger" disabled={busy !== "" || stoppedCount === 0} onclick={() => void stopAll()}>
          <Icon name="stop" size={14} /> Stop all
        </button>
      </div>
    </div>
  </section>

  {#if error}
    <div class="dl-error" role="alert"><Icon name="info" size={16} /><span>{error}</span></div>
  {/if}

  <section class="dl-list" aria-label="Playlist download list">
    {#if loading && rows.length === 0}
      <div class="dl-empty"><span class="dl-spinner"></span><p>Loading playlist tracks…</p></div>
    {:else if rows.length === 0}
      <div class="dl-empty"><p>This playlist has no tracks yet.</p></div>
    {:else if filteredRows.length === 0}
      <div class="dl-empty"><p>No tracks in this view.</p></div>
    {:else}
      {#each filteredRows as row (row.track.id)}
        <article class="dl-row" class:offline={row.offline} class:active={row.active} class:paused={row.paused} class:failed={row.failed}>
          <div class="dl-art">
            {#if row.track.thumbnail}<img src={row.track.thumbnail} alt="" loading="lazy" draggable="false" />{:else}<Icon name="music" size={20} />{/if}
          </div>
          <div class="dl-main">
            <div class="dl-title-line">
              <span class="dl-track-title">{row.track.title}</span>
              <span class="dl-chip {row.offline ? "done" : row.status}">{statusText(row)}</span>
            </div>
            <div class="dl-meta-line">
              <span>{row.track.artist || "Unknown artist"}</span>
              <span class="dl-dot">·</span>
              <span>{formatTime(row.track.duration_ms)}</span>
              {#if row.entry?.quality && (row.offline || row.active || row.paused)}
                <span class="dl-dot">·</span>
                <span>{row.entry.quality.replace(/\s*\(.*\)/, "")}</span>
              {/if}
            </div>
            {#if row.active || row.paused}
              <div class="dl-progress-wrap">
                <div class="dl-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.round(row.percent)}>
                  <span style="width:{Math.max(row.percent, row.total > 0 ? 2 : 0)}%"></span>
                </div>
                <span class="dl-progress-text">
                  {row.status === "queued" ? "Waiting…" : row.total > 0 ? `${formatBytes(row.downloaded)} / ${formatBytes(row.total)}` : row.paused ? "Paused" : "Starting…"}
                </span>
              </div>
            {:else if row.entry?.error && row.failed}
              <p class="dl-row-error" title={row.entry.error}>{row.entry.error}</p>
            {/if}
          </div>
          <div class="dl-actions">
            {#if row.missing}
              <button type="button" class="dl-icon-btn" title="Download" aria-label={`Download ${row.track.title}`} disabled={busy !== ""} onclick={() => void rowAction("retry", row.track)}>
                <Icon name="download" size={17} />
              </button>
            {/if}
            {#if row.active}
              <button type="button" class="dl-icon-btn" title="Pause" aria-label={`Pause ${row.track.title}`} disabled={busy !== ""} onclick={() => void rowAction("pause", row.track)}>
                <Icon name="pause" size={16} />
              </button>
              <button type="button" class="dl-icon-btn danger" title="Stop" aria-label={`Stop ${row.track.title}`} disabled={busy !== ""} onclick={() => void rowAction("cancel", row.track)}>
                <Icon name="close" size={17} />
              </button>
            {:else if row.paused}
              <button type="button" class="dl-icon-btn" title="Resume" aria-label={`Resume ${row.track.title}`} disabled={busy !== ""} onclick={() => void rowAction("resume", row.track)}>
                <Icon name="play" size={16} />
              </button>
              <button type="button" class="dl-icon-btn danger" title="Stop" aria-label={`Stop ${row.track.title}`} disabled={busy !== ""} onclick={() => void rowAction("cancel", row.track)}>
                <Icon name="close" size={17} />
              </button>
            {:else if row.failed}
              <button type="button" class="dl-icon-btn" title="Retry" aria-label={`Retry ${row.track.title}`} disabled={busy !== ""} onclick={() => void rowAction("retry", row.track)}>
                <Icon name="download" size={17} />
              </button>
              <button type="button" class="dl-icon-btn danger" title="Remove" aria-label={`Remove ${row.track.title}`} disabled={busy !== ""} onclick={() => void rowAction("remove", row.track)}>
                <Icon name="trash" size={16} />
              </button>
            {:else if row.status === "completed"}
              <button type="button" class="dl-icon-btn danger" title="Remove download" aria-label={`Remove ${row.track.title}`} disabled={busy !== ""} onclick={() => void rowAction("remove", row.track)}>
                <Icon name="trash" size={16} />
              </button>
            {:else if row.isLocal}
              <span class="dl-local-mark"><Icon name="check" size={14} /></span>
            {/if}
          </div>
        </article>
      {/each}
    {/if}
  </section>

  {#if notice}
    <div class="dl-toast" role="status">{notice}</div>
  {/if}
</div>

<style>
  .downloads-page {
    --dl-surface: var(--chrome-fill-soft);
    --dl-border: var(--chrome-fill-strong);
    width: 100%;
    max-width: 1180px;
    margin: 0 auto;
    padding: calc(14px + env(safe-area-inset-top, 0px)) clamp(12px, 2.4vw, 28px) 200px;
    color: var(--text, #f2f2ee);
    box-sizing: border-box;
  }

  .dl-head {
    display: flex;
    align-items: center;
    gap: 16px;
    padding: 10px 0 16px;
  }

  .back-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 38px;
    padding: 0 12px;
    border-radius: 12px;
    border: 1px solid var(--dl-border);
    background: var(--dl-surface);
    color: inherit;
    font: inherit;
    font-size: 12px;
    font-weight: 700;
    cursor: pointer;
    flex-shrink: 0;
  }

  .back-btn:hover { background: var(--chrome-fill-strong); }

  .dl-head-copy { flex: 1; min-width: 0; }

  .dl-eyebrow {
    display: block;
    font-size: 10px;
    font-weight: 800;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    color: var(--ink-muted);
  }

  .dl-title {
    margin: 2px 0 0;
    font-size: clamp(22px, 3.4vw, 36px);
    line-height: 1.08;
    letter-spacing: -0.03em;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .dl-subtitle {
    margin: 5px 0 0;
    font-size: 12px;
    color: var(--ink-soft);
    font-variant-numeric: tabular-nums;
  }

  .dl-ring {
    --p: 0%;
    width: 64px;
    height: 64px;
    flex-shrink: 0;
    display: grid;
    place-items: center;
    border-radius: 50%;
    background: conic-gradient(var(--accent, #f2f2ee) var(--p), rgba(255, 255, 255, 0.09) 0);
    position: relative;
  }

  .dl-ring::before {
    content: "";
    position: absolute;
    inset: 5px;
    border-radius: 50%;
    background: var(--bg);
  }

  .dl-ring span {
    position: relative;
    font-size: 13px;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }

  .dl-overview {
    padding: 14px 16px;
    border-radius: 18px;
    border: 1px solid var(--dl-border);
    background: linear-gradient(180deg, var(--chrome-fill), var(--chrome-fill-soft));
  }

  .dl-overview-bar {
    height: 7px;
    border-radius: 999px;
    background: var(--chrome-fill-strong);
    overflow: hidden;
  }

  .dl-overview-bar span {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: linear-gradient(90deg, var(--accent, #f2f2ee), rgba(255, 255, 255, 0.72));
    transition: width 240ms ease;
  }

  .dl-overview-stats {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 8px;
    margin-top: 13px;
  }

  .dl-metric {
    display: flex;
    flex-direction: column;
    gap: 1px;
    padding: 8px 10px;
    border-radius: 12px;
    background: var(--chrome-fill-soft);
  }

  .dl-metric strong { font-size: 18px; line-height: 1.1; font-variant-numeric: tabular-nums; }
  .dl-metric span { font-size: 10px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: var(--ink-muted); }
  .dl-metric.active strong { color: var(--info-text); }
  .dl-metric.paused strong { color: var(--warn-text); }
  .dl-metric.done strong { color: var(--ok-text); }
  .dl-metric.failed strong { color: var(--danger-text); }

  .dl-toolbar {
    display: flex;
    flex-direction: column;
    gap: 10px;
    margin: 14px 0;
  }

  .dl-toolbar-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
  }

  .dl-toolbar-row.second { align-items: flex-start; }

  .dl-control-group { display: flex; align-items: center; gap: 10px; }

  .dl-label {
    font-size: 10px;
    font-weight: 800;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--ink-muted);
  }

  .dl-segmented {
    display: inline-flex;
    padding: 3px;
    gap: 2px;
    border-radius: 12px;
    background: var(--chrome-fill);
    border: 1px solid var(--dl-border);
  }

  .dl-segment {
    height: 28px;
    padding: 0 11px;
    border: none;
    border-radius: 9px;
    background: transparent;
    color: var(--ink-soft);
    font: inherit;
    font-size: 11px;
    font-weight: 700;
    cursor: pointer;
  }

  .dl-segment.active { background: var(--accent, #f2f2ee); color: var(--on-accent, #0a0a0a); }

  .dl-bulk-actions, .dl-transport { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }

  .dl-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 7px;
    height: 38px;
    padding: 0 14px;
    border-radius: 12px;
    border: 1px solid var(--dl-border);
    background: var(--chrome-fill);
    color: inherit;
    font: inherit;
    font-size: 12px;
    font-weight: 700;
    cursor: pointer;
    white-space: nowrap;
  }

  .dl-btn:hover:not(:disabled) { background: var(--chrome-fill-stronger); }
  .dl-btn.primary { background: var(--accent, #f2f2ee); color: var(--on-accent, #0a0a0a); border-color: transparent; }
  .dl-btn.compact { height: 32px; padding: 0 10px; font-size: 11px; border-radius: 10px; }
  .dl-btn.danger:hover:not(:disabled) { background: rgba(255, 69, 58, 0.16); color: var(--danger-text); }
  .dl-btn:disabled { opacity: 0.38; cursor: default; }

  .dl-filters { display: flex; gap: 4px; flex-wrap: wrap; }

  .dl-filter {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 32px;
    padding: 0 11px;
    border: none;
    border-radius: 10px;
    background: transparent;
    color: var(--ink-soft);
    font: inherit;
    font-size: 12px;
    font-weight: 700;
    cursor: pointer;
  }

  .dl-filter:hover { color: var(--text, #f2f2ee); }
  .dl-filter.active { background: var(--chrome-fill-stronger); color: var(--text, #f2f2ee); }
  .dl-filter span {
    display: inline-grid;
    place-items: center;
    min-width: 18px;
    height: 17px;
    padding: 0 4px;
    border-radius: 999px;
    background: var(--chrome-fill-strong);
    font-size: 10px;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }

  .dl-error {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 10px;
    padding: 10px 13px;
    border-radius: 12px;
    background: rgba(255, 69, 58, 0.12);
    border: 1px solid rgba(255, 69, 58, 0.28);
    color: var(--danger-text);
    font-size: 12px;
  }

  .dl-list {
    display: flex;
    flex-direction: column;
    gap: 5px;
    border-radius: 18px;
    border: 1px solid var(--dl-border);
    background: var(--chrome-fill-soft);
    padding: 6px;
  }

  .dl-row {
    display: grid;
    grid-template-columns: 52px minmax(0, 1fr) auto;
    align-items: center;
    gap: 12px;
    padding: 8px 10px;
    border-radius: 13px;
    border: 1px solid transparent;
    transition: background-color 120ms ease, border-color 120ms ease;
  }

  .dl-row:hover { background: var(--chrome-fill); }
  .dl-row.active { background: rgba(125, 211, 252, 0.055); border-color: rgba(125, 211, 252, 0.14); }
  .dl-row.paused { background: rgba(251, 191, 36, 0.045); border-color: rgba(251, 191, 36, 0.13); }
  .dl-row.failed { border-color: rgba(255, 69, 58, 0.12); }

  .dl-art {
    width: 52px;
    height: 52px;
    border-radius: 11px;
    overflow: hidden;
    display: grid;
    place-items: center;
    background: var(--chrome-fill);
    color: var(--ink-muted);
  }

  .dl-art img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .dl-main { min-width: 0; }

  .dl-title-line { display: flex; align-items: center; gap: 8px; min-width: 0; }

  .dl-track-title {
    font-size: 14px;
    font-weight: 700;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .dl-chip {
    flex-shrink: 0;
    padding: 2px 7px;
    border-radius: 999px;
    background: var(--chrome-fill-strong);
    color: var(--ink-bright);
    font-size: 9px;
    font-weight: 800;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .dl-chip.done, .dl-chip.completed { background: rgba(134, 239, 172, 0.13); color: var(--ok-text); }
  .dl-chip.downloading, .dl-chip.queued { background: rgba(125, 211, 252, 0.13); color: var(--info-text); }
  .dl-chip.paused { background: rgba(251, 191, 36, 0.14); color: var(--warn-text); }
  .dl-chip.failed, .dl-chip.cancelled { background: rgba(255, 69, 58, 0.13); color: var(--danger-text); }

  .dl-meta-line {
    display: flex;
    align-items: center;
    gap: 6px;
    margin-top: 2px;
    font-size: 12px;
    color: var(--ink-soft);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .dl-dot { opacity: 0.4; }

  .dl-progress-wrap { display: flex; align-items: center; gap: 9px; margin-top: 7px; }

  .dl-progress {
    flex: 1;
    max-width: 360px;
    height: 5px;
    border-radius: 999px;
    background: var(--chrome-fill-strong);
    overflow: hidden;
  }

  .dl-progress span {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: var(--accent, #f2f2ee);
    transition: width 140ms linear;
  }

  .dl-row.paused .dl-progress span { background: var(--warn-text); }
  .dl-progress-text { font-size: 10px; font-variant-numeric: tabular-nums; color: var(--ink-soft); white-space: nowrap; }

  .dl-row-error {
    margin: 4px 0 0;
    font-size: 11px;
    color: var(--danger-text);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .dl-actions { display: flex; align-items: center; gap: 4px; }

  .dl-icon-btn {
    width: 34px;
    height: 34px;
    display: grid;
    place-items: center;
    border: 1px solid transparent;
    border-radius: 10px;
    background: transparent;
    color: var(--ink-bright);
    cursor: pointer;
  }

  .dl-icon-btn:hover:not(:disabled) { background: var(--chrome-fill-strong); color: var(--text, #f2f2ee); }
  .dl-icon-btn.danger:hover:not(:disabled) { background: rgba(255, 69, 58, 0.13); color: var(--danger-text); }
  .dl-icon-btn:disabled { opacity: 0.35; cursor: default; }
  .dl-local-mark { width: 34px; height: 34px; display: grid; place-items: center; color: var(--ok-text); }

  .dl-empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 12px;
    padding: 52px 20px;
    color: var(--ink-soft);
    font-size: 13px;
  }

  .dl-empty p { margin: 0; }

  .dl-spinner {
    width: 26px;
    height: 26px;
    border-radius: 50%;
    border: 2px solid var(--chrome-fill-stronger);
    border-top-color: var(--accent, #f2f2ee);
    animation: dlSpin 800ms linear infinite;
  }

  @keyframes dlSpin { to { transform: rotate(360deg); } }

  .dl-toast {
    position: fixed;
    left: 50%;
    bottom: calc(34px + env(safe-area-inset-bottom, 0px));
    transform: translateX(-50%);
    z-index: 1000;
    padding: 10px 16px;
    border-radius: 999px;
    background: var(--toast-bg);
    border: 1px solid var(--chrome-fill-stronger);
    box-shadow: 0 14px 40px rgba(0, 0, 0, 0.5);
    font-size: 12px;
    font-weight: 700;
  }

  @media (max-width: 760px) {
    .downloads-page { padding-left: 10px; padding-right: 10px; }
    .dl-head { gap: 10px; padding-top: 6px; }
    .back-btn span { display: none; }
    .back-btn { width: 38px; padding: 0; justify-content: center; }
    .dl-ring { width: 52px; height: 52px; }
    .dl-ring span { font-size: 11px; }
    .dl-overview-stats { grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 4px; }
    .dl-metric { padding: 6px 5px; align-items: center; }
    .dl-metric strong { font-size: 15px; }
    .dl-metric span { font-size: 8px; letter-spacing: 0.02em; }
    .dl-toolbar-row { align-items: stretch; }
    .dl-bulk-actions, .dl-transport { width: 100%; }
    .dl-bulk-actions .dl-btn { flex: 1; padding: 0 8px; font-size: 11px; }
    .dl-transport .dl-btn { flex: 1; }
    .dl-filters { width: 100%; flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; padding-bottom: 2px; }
    .dl-filters::-webkit-scrollbar { display: none; }
    .dl-filter { flex-shrink: 0; }
    .dl-row { grid-template-columns: 44px minmax(0, 1fr) auto; gap: 9px; padding: 8px 7px; }
    .dl-art { width: 44px; height: 44px; border-radius: 9px; }
    .dl-track-title { font-size: 13px; }
    .dl-chip { display: none; }
    .dl-progress { max-width: none; }
    .dl-icon-btn { width: 32px; height: 32px; }
  }

  @media (orientation: landscape) and (max-height: 600px) {
    .downloads-page { max-width: none; padding: 8px 12px 150px; }
    .dl-head { padding: 2px 0 10px; }
    .dl-title { font-size: 20px; }
    .dl-ring { width: 46px; height: 46px; }
    .dl-overview { padding: 10px 12px; }
    .dl-overview-stats { margin-top: 8px; }
    .dl-metric { flex-direction: row; align-items: baseline; gap: 6px; padding: 5px 8px; }
    .dl-metric strong { font-size: 14px; }
    .dl-toolbar { gap: 6px; margin: 9px 0; }
    .dl-toolbar-row { flex-wrap: nowrap; }
    .dl-filters { flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; }
    .dl-row { grid-template-columns: 42px minmax(0, 1fr) auto; padding: 6px 8px; }
    .dl-art { width: 42px; height: 42px; }
    .dl-progress-wrap { margin-top: 4px; }
  }</style>
