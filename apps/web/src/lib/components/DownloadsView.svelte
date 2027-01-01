<script lang="ts">
  import { onMount } from "svelte";
  import Icon from "./Icon.svelte";
  import FluidGlassTabs from "./FluidGlassTabs.svelte";
  import FluidGlassSelect from "./FluidGlassSelect.svelte";
  import FluidGlassButton from "./FluidGlassButton.svelte";
  import FluidGlassInput from "./FluidGlassInput.svelte";
  import FluidSwitch from "./FluidSwitch.svelte";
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
    rememberDownloadListPath,
  } from "../downloads.svelte.ts";
  import { goBack } from "../state.ts";
  import { settingsStore, loadSettings, saveSetting } from "../settings.svelte.ts";
  import {
    exportTrackFiles,
    hasAndroidExportBridge,
    listenAndroidExport,
    exportDestinationLabel as destinationLabel,
    openExportedFolder,
    type ExportOutcome,
  } from "../downloadExport.ts";

  let { playlistId = "" } = $props();

  const fluidTheme = $derived(settingsStore.value?.theme === "fluid");

  type FilterId = "all" | "missing" | "active" | "paused" | "offline" | "failed";
  type SortId = "playlist" | "status" | "title" | "artist" | "duration";

  const LOSSLESS_QUALITY = "Lossless (FLAC)";
  const HIGH_QUALITY = "High (320kbps)";
  const QUALITY_OPTIONS = [
    { value: "Lossless (FLAC)", short: "Lossless", detail: "FLAC" },
    { value: "High (320kbps)", short: "High", detail: "320 kbps" },
    { value: "Medium (160kbps)", short: "Medium", detail: "160 kbps" },
    { value: "Low (96kbps)", short: "Low", detail: "96 kbps" },
  ] as const;

  const SORT_OPTIONS: { value: SortId; label: string }[] = [
    { value: "playlist", label: "Playlist order" },
    { value: "status", label: "Download status" },
    { value: "title", label: "Title A-Z" },
    { value: "artist", label: "Artist A-Z" },
    { value: "duration", label: "Duration" },
  ];

  function normalizeQuality(value: string | null | undefined, fallback = HIGH_QUALITY): string {
    return QUALITY_OPTIONS.some((option) => option.value === value) ? (value as string) : fallback;
  }

  let meta = $state<DivinePlaylist | null>(null);
  let tracks = $state<DivineTrack[]>([]);
  let loading = $state(true);
  let loadError = $state("");
  let error = $state("");
  let filter = $state<FilterId>("all");
  let query = $state("");
  let sort = $state<SortId>("playlist");
  let quality = $state(normalizeQuality(settingsStore.value?.download_quality));
  let qualityTouched = $state(false);
  let includeMusicVideos = $state(false);
  const hasMonochrome = $derived(tracks.some((track) => track.source === "monochrome"));
  let busy = $state("");
  let notice = $state("");
  let noticeTimer: ReturnType<typeof setTimeout> | undefined;
  let exporting = $state(false);
  let exportOutcome = $state<ExportOutcome | null>(null);
  let exportPromptOpen = $state(false);
  let exportOpenError = $state("");
  let lastExport = $state<ExportOutcome | null>(null);
  let failedArt = $state<Set<string>>(new Set());

  const entriesById = $derived.by(() => {
    const map = new Map<string, DownloadEntry>();
    for (const entry of downloadState.entries) map.set(entry.track_id, entry);
    return map;
  });

  const rows = $derived.by(() =>
    tracks.map((track, index) => {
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
      const audioOnly =
        !isLocal && track.source === "youtube" && status === "completed" && entry?.has_video !== true;
      const upgrade = audioOnly && includeMusicVideos;
      const downloaded = progress?.downloaded ?? entry?.downloaded ?? 0;
      const total = progress?.total ?? entry?.total ?? 0;
      const percent =
        status === "completed" ? 100 : total > 0 ? Math.max(0, Math.min(100, (downloaded / total) * 100)) : 0;
      const missing = !isLocal && !active && !paused && !failed && (!offline || upgrade);
      return {
        track,
        index,
        entry,
        status,
        isLocal,
        offline,
        active,
        downloading,
        queued,
        paused,
        failed,
        audioOnly,
        upgrade,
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
    let list = rows;
    if (filter === "missing") list = list.filter((row) => row.missing);
    else if (filter === "active") list = list.filter((row) => row.active);
    else if (filter === "paused") list = list.filter((row) => row.paused);
    else if (filter === "offline") list = list.filter((row) => row.offline);
    else if (filter === "failed") list = list.filter((row) => row.failed);

    const needle = query.trim().toLowerCase();
    if (needle) {
      list = list.filter((row) => {
        const haystack = `${row.track.title} ${row.track.artist} ${row.track.album}`.toLowerCase();
        return haystack.includes(needle);
      });
    }

    const sorted = list.slice();
    const statusRank = (row: (typeof rows)[number]): number => {
      if (row.downloading) return 0;
      if (row.queued) return 1;
      if (row.paused) return 2;
      if (row.failed) return 3;
      if (row.missing) return 4;
      if (row.isLocal) return 5;
      return 6;
    };
    if (sort === "status") {
      sorted.sort((a, b) => statusRank(a) - statusRank(b) || a.index - b.index);
    } else if (sort === "title") {
      sorted.sort((a, b) => a.track.title.localeCompare(b.track.title) || a.index - b.index);
    } else if (sort === "artist") {
      sorted.sort(
        (a, b) =>
          a.track.artist.localeCompare(b.track.artist) ||
          a.track.title.localeCompare(b.track.title) ||
          a.index - b.index,
      );
    } else if (sort === "duration") {
      sorted.sort((a, b) => (a.track.duration_ms || 0) - (b.track.duration_ms || 0) || a.index - b.index);
    }
    return sorted;
  });

  const missingTracks = $derived(rows.filter((row) => row.missing).map((row) => row.track));
  const failedTracks = $derived(rows.filter((row) => row.failed).map((row) => row.track));
  const exportableRows = $derived(
    rows.filter((row) => !row.isLocal && row.entry?.status === "completed" && !!row.entry?.file_name),
  );
  const pausedCount = $derived(rows.filter((row) => row.paused).length);
  const activeCount = $derived(rows.filter((row) => row.active).length);
  const stoppedCount = $derived(rows.filter((row) => row.active || row.paused).length);
  const overallPercent = $derived(counts.all > 0 ? Math.round((counts.offline / counts.all) * 100) : 0);
  const offlineBytes = $derived(
    rows.reduce((sum, row) => sum + (row.entry?.status === "completed" ? row.entry.downloaded || 0 : 0), 0),
  );
  const showTransport = $derived(activeCount > 0 || pausedCount > 0);
  const filterOptions = $derived<{ id: FilterId; label: string; count: number; tone: string }[]>([
    { id: "all", label: "All", count: counts.all, tone: "all" },
    { id: "active", label: "Active", count: counts.active, tone: "active" },
    { id: "paused", label: "Paused", count: counts.paused, tone: "paused" },
    { id: "offline", label: "Offline", count: counts.offline, tone: "offline" },
    { id: "missing", label: "Not saved", count: counts.missing, tone: "missing" },
    { id: "failed", label: "Failed", count: counts.failed, tone: "failed" },
  ]);
  const qualityDetail = $derived(
    QUALITY_OPTIONS.find((option) => option.value === quality)?.detail ?? "FLAC",
  );
  const qualityTitle = $derived(
    quality === LOSSLESS_QUALITY
      ? "Lossless FLAC. Songs matched on Monochrome download as FLAC; other songs use the best stream from their provider."
      : quality,
  );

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

  function formatQuality(qualityLabel: string | undefined): string {
    if (!qualityLabel) return "";
    if (qualityLabel.startsWith("Lossless")) return "FLAC";
    if (qualityLabel.startsWith("High")) return "320 kbps";
    if (qualityLabel.startsWith("Medium")) return "160 kbps";
    if (qualityLabel.startsWith("Low")) return "96 kbps";
    return qualityLabel.replace(/\s*\(.*\)/, "");
  }

  function errorMessage(e: unknown, fallback: string): string {
    if (typeof e === "string" && e.trim()) return e;
    if (e && typeof e === "object" && "message" in e) {
      const msg = (e as { message?: unknown }).message;
      if (typeof msg === "string" && msg.trim()) return msg;
    }
    return fallback;
  }

  function markArtFailed(trackId: string) {
    const next = new Set(failedArt);
    next.add(trackId);
    failedArt = next;
  }

  function flash(message: string) {
    notice = message;
    if (noticeTimer) clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => { notice = ""; }, 3200);
  }

  async function loadAll() {
    loading = true;
    loadError = "";
    try {
      const all: DivineTrack[] = [];
      let offset = 0;
      let pageMeta: DivinePlaylist | null = null;
      for (let guard = 0; guard < 60; guard += 1) {
        const page = await getPlaylistTracksPage(playlistId, offset, 200, false);
        if (page.playlist) pageMeta = page.playlist;
        if (page.tracks.length > 0) all.push(...page.tracks);
        offset += page.tracks.length;
        if (!page.has_more || page.tracks.length === 0) break;
      }
      meta = pageMeta;
      failedArt = new Set();
      tracks = all.slice();
    } catch (e) {
      loadError = errorMessage(e, "Could not load this playlist.");
    } finally {
      loading = false;
    }
  }

  onMount(() => {
    rememberDownloadListPath(`/downloads/${encodeURIComponent(playlistId)}`);
    const stopExportListener = listenAndroidExport((outcome) => {
      if (!exporting) return;
      exporting = false;
      if (!outcome) return;
      if (outcome.exported === 0) {
        error = outcome.failed[0] ?? "Export failed.";
        return;
      }
      exportOutcome = outcome;
      lastExport = outcome;
      exportPromptOpen = true;
      exportOpenError = "";
      flash(`Exported ${outcome.exported} ${outcome.exported === 1 ? "track" : "tracks"}`);
    });
    void (async () => {
      await refreshDownloads().catch(() => {});
      void loadSettings().catch(() => {});
      await loadAll();
    })();
    return () => {
      if (noticeTimer) clearTimeout(noticeTimer);
      stopExportListener();
    };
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
      const queued = await queueTracks(list, quality, includeMusicVideos);
      if (queued.length > 0) {
        filter = "active";
        query = "";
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
    error = "";
    try {
      if (kind === "pause") await pauseTrackDownload(track.id);
      else if (kind === "resume") await resumeTrackDownload(track.id);
      else if (kind === "cancel") { await cancelTrackDownload(track.id); flash("Download stopped"); }
      else if (kind === "remove") { await removeTrackDownload(track.id); flash("Removed download"); }
      else if (kind === "retry") {
        const queued = await queueTracks([track], quality, includeMusicVideos);
        if (queued.length > 0) flash(`Queued ${track.title}`);
        else error = "Track is already queued or offline.";
      }
    } catch (e) {
      error = errorMessage(e, "Download action failed.");
    } finally {
      busy = "";
    }
  }

  function statusText(row: (typeof rows)[number]): string {
    if (row.isLocal) return "Local file";
    if (row.audioOnly) return "Audio only";
    if (row.status === "completed") return "Offline";
    if (row.status === "downloading") return "Downloading";
    if (row.status === "queued") return "Queued";
    if (row.status === "paused") return "Paused";
    if (row.status === "failed") return "Failed";
    if (row.status === "cancelled") return "Stopped";
    return "Not saved";
  }

  function statusTone(row: (typeof rows)[number]): string {
    if (row.isLocal) return "local";
    if (row.audioOnly) return "offline";
    if (row.status === "completed") return "offline";
    if (row.status === "downloading") return "active";
    if (row.status === "queued") return "queued";
    if (row.status === "paused") return "paused";
    if (row.status === "failed") return "failed";
    if (row.status === "cancelled") return "cancelled";
    return "missing";
  }

  function progressLabel(row: (typeof rows)[number]): string {
    if (row.status === "queued") return "Waiting in queue";
    if (row.paused) {
      return row.total > 0
        ? `Paused at ${formatBytes(row.downloaded)} of ${formatBytes(row.total)}`
        : "Paused";
    }
    if (row.total > 0) return `${formatBytes(row.downloaded)} / ${formatBytes(row.total)}`;
    return "Starting...";
  }

  function clearFilters() {
    filter = "all";
    query = "";
  }

  async function exportCompleted() {
    if (busy || exporting) return;
    const ids = exportableRows.map((row) => row.track.id);
    if (ids.length === 0) return;
    error = "";
    exportOpenError = "";
    busy = "export";
    try {
      if (hasAndroidExportBridge()) {
        exporting = true;
        const pending = await exportTrackFiles(ids);
        if (pending) {
          exporting = false;
          if (pending.exported > 0) {
            exportOutcome = pending;
            lastExport = pending;
            exportPromptOpen = true;
            flash(`Exported ${pending.exported} ${pending.exported === 1 ? "track" : "tracks"}`);
          }
        }
      } else {
        exporting = true;
        const result = await exportTrackFiles(ids);
        exporting = false;
        if (result && result.exported > 0) {
          exportOutcome = result;
          lastExport = result;
          exportPromptOpen = true;
          flash(`Exported ${result.exported} ${result.exported === 1 ? "track" : "tracks"}`);
        }
      }
    } catch (e) {
      exporting = false;
      error = errorMessage(e, "Could not export downloads.");
    } finally {
      busy = "";
    }
  }

  async function openFolderNow(destination: string) {
    exportOpenError = "";
    try {
      await openExportedFolder(destination);
      exportPromptOpen = false;
    } catch (e) {
      exportOpenError = errorMessage(e, "Could not open the file manager.");
    }
  }

  async function openLastExport() {
    if (!lastExport) return;
    error = "";
    try {
      await openExportedFolder(lastExport.destination);
    } catch (e) {
      error = errorMessage(e, "Could not open the file manager.");
    }
  }

  function handleWindowKeydown(event: KeyboardEvent) {
    if (event.key !== "Escape" || !exportPromptOpen) return;
    event.preventDefault();
    event.stopPropagation();
    exportPromptOpen = false;
  }
</script>

<svelte:window onkeydown={handleWindowKeydown} />

<div class="downloads-page" data-glass-whole-page>
  <header class="dl-header">
    <button type="button" class="dl-back" onclick={() => goBack()} aria-label="Back to playlist">
      <Icon name="back" size={18} />
      <span class="dl-back-label">Back</span>
    </button>
    <div class="dl-heading">
      <span class="dl-eyebrow">Download manager</span>
      <h1 class="dl-title">{meta?.name ?? "Playlist"}</h1>
      <p class="dl-subtitle">
        {counts.all} {counts.all === 1 ? "track" : "tracks"} · {counts.offline} offline
        {#if offlineBytes > 0} · {formatBytes(offlineBytes)} stored{/if}
      </p>
    </div>
    <div
      class="dl-ring"
      style="--p:{overallPercent}%"
      role="img"
      aria-label={`${overallPercent}% of tracks offline`}
      title={`${overallPercent}% offline`}
    >
      <span>{overallPercent}%</span>
    </div>
  </header>

  <section class="dl-summary" data-glass-stack aria-label="Download summary and filters">
    <div
      class="dl-summary-track"
      role="progressbar"
      aria-valuemin="0"
      aria-valuemax="100"
      aria-valuenow={overallPercent}
      aria-valuetext={`${counts.offline} of ${counts.all} tracks offline`}
    >
      <span style="width:{overallPercent}%"></span>
    </div>
    {#if fluidTheme}
      <div class="dl-filters dl-filters-fluid" role="group" aria-label="Filter tracks">
        {#each filterOptions as option (option.id)}
          {@const active = filter === option.id}
          <FluidGlassButton
            label={`${option.label} ${option.count}`}
            size="sm"
            material={active ? "tinted" : "clear"}
            className={`dl-glass-filter${active ? " active" : ""}`}
            ariaPressed={active}
            onClick={() => { filter = option.id; }}
          />
        {/each}
      </div>
    {:else}
      <div class="dl-filters" role="group" aria-label="Filter tracks">
        {#each filterOptions as option (option.id)}
          <button
            type="button"
            class="dl-filter tone-{option.tone}"
            class:active={filter === option.id}
            aria-pressed={filter === option.id}
            onclick={() => { filter = option.id; }}
          >
            <i class="dl-dot"></i>
            <span class="dl-filter-label">{option.label}</span>
            <span class="dl-filter-count">{option.count}</span>
          </button>
        {/each}
      </div>
    {/if}
  </section>

  <section class="dl-controls" data-glass-stack aria-label="Download controls">
    <div class="dl-controls-primary">
      <div class="dl-quality">
        <div class="dl-quality-head">
          <span class="dl-label">Download quality</span>
          <span class="dl-quality-detail" title={qualityTitle}>{qualityDetail}</span>
        </div>
        {#if fluidTheme}
          <FluidGlassTabs
            ariaLabel="Download quality"
            value={quality}
            options={QUALITY_OPTIONS.map((option) => ({ value: option.value, label: option.short }))}
            onChange={(value) => void pickQuality(value)}
          />
        {:else}
          <div class="dl-segmented" role="group" aria-label="Download quality">
            {#each QUALITY_OPTIONS as option (option.value)}
              <button
                type="button"
                class="dl-segment"
                class:active={quality === option.value}
                aria-pressed={quality === option.value}
                title={option.value === LOSSLESS_QUALITY ? qualityTitle : option.value}
                onclick={() => void pickQuality(option.value)}
              >
                {option.short}
              </button>
            {/each}
          </div>
        {/if}
      </div>
      <div class="dl-switch-row">
        <span class="dl-label">Include music videos</span>
        <FluidSwitch
          checked={includeMusicVideos}
          onChange={(value) => { includeMusicVideos = value; }}
          label="Include music videos"
        />
      </div>
      <div class="dl-cta">
        {#if fluidTheme}
          <FluidGlassButton
            label={busy === "queue" ? "Queueing..." : `Download missing${missingTracks.length ? ` (${missingTracks.length})` : ""}`}
            icon="download"
            iconPosition="start"
            size="md"
            material="tinted"
            className="dl-glass-primary"
            disabled={busy !== "" || missingTracks.length === 0}
            onClick={() => void queueList(missingTracks)}
          />
          {#if failedTracks.length > 0}
            <FluidGlassButton
              label={`Retry failed (${failedTracks.length})`}
              size="md"
              material="clear"
              disabled={busy !== ""}
              onClick={() => void queueList(failedTracks)}
            />
          {/if}
          <FluidGlassButton
            label={exporting ? "Exporting..." : `Export${exportableRows.length ? ` (${exportableRows.length})` : ""}`}
            icon="folder"
            iconPosition="start"
            size="md"
            material="clear"
            disabled={busy !== "" || exporting || exportableRows.length === 0}
            title={exportableRows.length === 0 ? "Download tracks first to export them" : "Export downloaded audio to a folder"}
            onClick={() => void exportCompleted()}
          />
        {:else}
          <button
            type="button"
            class="dl-btn primary"
            disabled={busy !== "" || missingTracks.length === 0}
            onclick={() => void queueList(missingTracks)}
          >
            <Icon name="download" size={16} />
            {busy === "queue" ? "Queueing..." : `Download missing${missingTracks.length ? ` (${missingTracks.length})` : ""}`}
          </button>
          {#if failedTracks.length > 0}
            <button type="button" class="dl-btn" disabled={busy !== ""} onclick={() => void queueList(failedTracks)}>
              Retry failed ({failedTracks.length})
            </button>
          {/if}
          <button
            type="button"
            class="dl-btn"
            disabled={busy !== "" || exporting || exportableRows.length === 0}
            title={exportableRows.length === 0 ? "Download tracks first to export them" : "Export downloaded audio to a folder"}
            onclick={() => void exportCompleted()}
          >
            <Icon name="folder" size={16} />
            {exporting ? "Exporting..." : `Export${exportableRows.length ? ` (${exportableRows.length})` : ""}`}
          </button>
        {/if}
      </div>
    </div>

    <div class="dl-controls-secondary">
      {#if fluidTheme}
        <div class="dl-search-fluid" role="search" aria-label="Search tracks">
          <FluidGlassInput
            value={query}
            onValueChange={(value) => (query = value)}
            label="Search tracks"
            placeholder="Search tracks or artists"
            icon="search"
            size="md"
            className="dl-search-input"
          />
        </div>
      {:else}
        <label class="dl-search">
          <Icon name="search" size={15} />
          <span class="dl-sr">Search tracks</span>
          <input
            type="search"
            placeholder="Search tracks or artists"
            autocomplete="off"
            spellcheck="false"
            bind:value={query}
          />
          {#if query}
            <button type="button" class="dl-search-clear" aria-label="Clear search" onclick={() => (query = "")}>
              <Icon name="close" size={14} />
            </button>
          {/if}
        </label>
      {/if}

      {#if fluidTheme}
        <div class="dl-sort-fluid">
          <FluidGlassSelect
            label="Sort tracks"
            value={sort}
            options={SORT_OPTIONS.map((option) => ({ value: option.value, label: option.label }))}
            onChange={(value) => (sort = value as SortId)}
            width="180px"
          />
        </div>
      {:else}
        <label class="dl-sort">
          <span class="dl-sr">Sort tracks</span>
          <select bind:value={sort} aria-label="Sort tracks">
            {#each SORT_OPTIONS as option (option.value)}
              <option value={option.value}>{option.label}</option>
            {/each}
          </select>
          <Icon name="chevron-down" size={14} />
        </label>
      {/if}

      {#if showTransport}
        <div class="dl-transport" role="group" aria-label="Queue controls">
          {#if fluidTheme}
            <FluidGlassButton
              label="Pause all"
              icon="pause"
              iconPosition="start"
              size="sm"
              material="clear"
              className="dl-glass-chip"
              disabled={busy !== "" || activeCount === 0}
              title="Pause all active downloads"
              onClick={() => void pauseAll()}
            />
            <FluidGlassButton
              label="Resume all"
              icon="play"
              iconPosition="start"
              size="sm"
              material="clear"
              className="dl-glass-chip"
              disabled={busy !== "" || pausedCount === 0}
              title="Resume all paused downloads"
              onClick={() => void resumeAll()}
            />
            <FluidGlassButton
              label="Stop all"
              icon="stop"
              iconPosition="start"
              size="sm"
              material="clear"
              className="dl-glass-chip dl-glass-chip-danger"
              disabled={busy !== "" || stoppedCount === 0}
              title="Stop all active and paused downloads"
              onClick={() => void stopAll()}
            />
          {:else}
            <button
              type="button"
              class="dl-chip-btn"
              disabled={busy !== "" || activeCount === 0}
              title="Pause all active downloads"
              onclick={() => void pauseAll()}
            >
              <Icon name="pause" size={13} /> Pause all
            </button>
            <button
              type="button"
              class="dl-chip-btn"
              disabled={busy !== "" || pausedCount === 0}
              title="Resume all paused downloads"
              onclick={() => void resumeAll()}
            >
              <Icon name="play" size={13} /> Resume all
            </button>
            <button
              type="button"
              class="dl-chip-btn danger"
              disabled={busy !== "" || stoppedCount === 0}
              title="Stop all active and paused downloads"
              onclick={() => void stopAll()}
            >
              <Icon name="stop" size={12} /> Stop all
            </button>
          {/if}
        </div>
      {/if}
    </div>
  </section>

  {#if lastExport}
    <div class="dl-exported" data-glass-stack role="status">
      <Icon name="check" size={15} />
      <span class="dl-exported-copy" title={lastExport.destination}>
        Exported {lastExport.exported} {lastExport.exported === 1 ? "track" : "tracks"} to
        {destinationLabel(lastExport.destination)}
      </span>
      {#if fluidTheme}
        <FluidGlassButton
          label="Open folder"
          icon="folder"
          iconPosition="start"
          size="sm"
          material="clear"
          className="dl-glass-chip"
          onClick={() => void openLastExport()}
        />
      {:else}
        <button type="button" class="dl-btn" onclick={() => void openLastExport()}>
          <Icon name="folder" size={15} /> Open folder
        </button>
      {/if}
      <button
        type="button"
        class="dl-icon-btn"
        aria-label="Dismiss export banner"
        onclick={() => (lastExport = null)}
      >
        <Icon name="close" size={14} />
      </button>
    </div>
  {/if}

  {#if error}
    <div class="dl-error" role="alert">
      <Icon name="info" size={16} />
      <span>{error}</span>
      <button type="button" class="dl-error-close" aria-label="Dismiss error" onclick={() => (error = "")}>
        <Icon name="close" size={14} />
      </button>
    </div>
  {/if}

  <section class="dl-list-shell" aria-label="Playlist download list" aria-busy={loading}>
    {#if loading && rows.length === 0}
      <ul class="dl-list" role="list" aria-label="Loading tracks">
        {#each Array(6) as _, i}
          <li class="dl-row dl-skeleton" style="animation-delay:{i * 70}ms" aria-hidden="true">
            <span class="dl-sk-art"></span>
            <span class="dl-sk-main"><i></i><b></b></span>
            <span class="dl-sk-action"></span>
          </li>
        {/each}
      </ul>
    {:else if loadError && rows.length === 0}
      <div class="dl-state" data-glass-stack role="alert">
        <span class="dl-state-icon error"><Icon name="info" size={22} /></span>
        <h2>Could not load this playlist</h2>
        <p>{loadError}</p>
        {#if fluidTheme}
          <FluidGlassButton label="Try again" size="md" material="tinted" className="dl-glass-primary" onClick={() => void loadAll()} />
        {:else}
          <button type="button" class="dl-btn primary" onclick={() => void loadAll()}>Try again</button>
        {/if}
      </div>
    {:else if rows.length === 0}
      <div class="dl-state" data-glass-stack>
        <span class="dl-state-icon"><Icon name="cloud-download" size={24} /></span>
        <h2>Nothing to download yet</h2>
        <p>Add tracks to this playlist, then return here to save them offline.</p>
      </div>
    {:else if filteredRows.length === 0}
      <div class="dl-state" data-glass-stack>
        <span class="dl-state-icon"><Icon name="filter" size={22} /></span>
        <h2>{query.trim() ? `No matches for "${query.trim()}"` : "No tracks in this view"}</h2>
        <p>Try a different search or show the whole playlist.</p>
        {#if fluidTheme}
          <FluidGlassButton label="Show all tracks" size="md" material="clear" onClick={clearFilters} />
        {:else}
          <button type="button" class="dl-btn" onclick={clearFilters}>Show all tracks</button>
        {/if}
      </div>
    {:else}
      <ul class="dl-list" role="list">
        {#each filteredRows as row (row.track.id)}
          {@const showQuality = !!row.entry?.quality && (row.offline || row.active || row.paused)}
          <li
            class="dl-row"
            class:is-offline={row.offline}
            class:is-active={row.active}
            class:is-paused={row.paused}
            class:is-failed={row.failed}
            class:is-local={row.isLocal}
          >
            <div class="dl-art">
              {#if row.track.thumbnail && !failedArt.has(row.track.id)}
                <img
                  src={row.track.thumbnail}
                  alt=""
                  loading="lazy"
                  draggable="false"
                  onerror={() => markArtFailed(row.track.id)}
                />
              {:else}
                <Icon name="music" size={20} />
              {/if}
              {#if row.status === "completed"}
                <span class="dl-art-mark" aria-hidden="true"><Icon name="check" size={11} /></span>
              {/if}
            </div>

            <div class="dl-main">
              <div class="dl-title-line">
                <span class="dl-track-title" title={row.track.title}>{row.track.title}</span>
                <span class="dl-status tone-{statusTone(row)}"><i></i>{statusText(row)}</span>
              </div>
              <div class="dl-meta-line">
                <span class="dl-artist" title={row.track.artist}>{row.track.artist || "Unknown artist"}</span>
                <span class="dl-dot-sep">·</span>
                <span>{formatTime(row.track.duration_ms)}</span>
                {#if showQuality}
                  <span class="dl-dot-sep">·</span>
                  <span class="dl-format-badge" title={row.entry?.quality}>{formatQuality(row.entry?.quality)}</span>
                {/if}
                {#if row.isLocal}
                  <span class="dl-dot-sep">·</span>
                  <span class="dl-local-tag">On device</span>
                {/if}
              </div>

              {#if row.active || row.paused}
                <div class="dl-progress-line">
                  <div
                    class="dl-progress"
                    role="progressbar"
                    aria-label={`${row.track.title} download progress`}
                    aria-valuemin="0"
                    aria-valuemax="100"
                    aria-valuenow={Math.round(row.percent)}
                    aria-valuetext={progressLabel(row)}
                  >
                    <span style="width:{row.total > 0 ? Math.max(row.percent, 2) : row.status === 'queued' ? 4 : 0}%"></span>
                  </div>
                  <span class="dl-progress-text">
                    {#if row.downloading && row.total > 0}{Math.round(row.percent)}% · {/if}{progressLabel(row)}
                  </span>
                </div>
              {:else if row.failed && row.entry?.error}
                <p class="dl-row-error" title={row.entry.error}>
                  <Icon name="info" size={12} />
                  <span>{row.entry.error}</span>
                </p>
              {:else if row.status === "cancelled"}
                <p class="dl-row-note">Stopped before completion</p>
              {/if}
            </div>

            <div class="dl-actions" data-glass-stack>
              {#if row.missing}
                {#if fluidTheme}
                  <FluidGlassButton
                    label=""
                    icon="download"
                    iconPosition="start"
                    size="sm"
                    material="tinted"
                    className="dl-glass-row-btn dl-glass-row-primary"
                    ariaLabel={row.upgrade ? `Download video for ${row.track.title}` : `Download ${row.track.title}`}
                    title={row.upgrade ? `Download video for ${row.track.title}` : `Download ${row.track.title}`}
                    disabled={busy !== ""}
                    onClick={() => void rowAction("retry", row.track)}
                  />
                {:else}
                  <button
                    type="button"
                    class="dl-row-btn primary"
                    title={row.upgrade ? `Download video for ${row.track.title}` : `Download ${row.track.title}`}
                    aria-label={row.upgrade ? `Download video for ${row.track.title}` : `Download ${row.track.title}`}
                    disabled={busy !== ""}
                    onclick={() => void rowAction("retry", row.track)}
                  >
                    <Icon name="download" size={15} />
                    <span class="dl-action-label">{row.upgrade ? "Video" : "Download"}</span>
                  </button>
                {/if}
                {#if row.offline && !row.isLocal}
                  {#if fluidTheme}
                    <FluidGlassButton
                      label=""
                      icon="trash"
                      size="sm"
                      material="clear"
                      className="dl-glass-icon-btn dl-glass-icon-danger"
                      ariaLabel={`Delete download ${row.track.title}`}
                      title="Delete download"
                      disabled={busy !== ""}
                      onClick={() => void rowAction("remove", row.track)}
                    />
                  {:else}
                    <button
                      type="button"
                      class="dl-icon-btn danger"
                      title="Delete download"
                      aria-label={`Delete download ${row.track.title}`}
                      disabled={busy !== ""}
                      onclick={() => void rowAction("remove", row.track)}
                    >
                      <Icon name="trash" size={15} />
                    </button>
                  {/if}
                {/if}
              {:else if row.active}
                {#if fluidTheme}
                  <FluidGlassButton
                    label=""
                    icon="pause"
                    size="sm"
                    material="clear"
                    className="dl-glass-icon-btn"
                    ariaLabel={`Pause ${row.track.title}`}
                    title="Pause download"
                    disabled={busy !== ""}
                    onClick={() => void rowAction("pause", row.track)}
                  />
                  <FluidGlassButton
                    label=""
                    icon="stop"
                    size="sm"
                    material="clear"
                    className="dl-glass-icon-btn dl-glass-icon-danger"
                    ariaLabel={`Stop ${row.track.title}`}
                    title="Stop download"
                    disabled={busy !== ""}
                    onClick={() => void rowAction("cancel", row.track)}
                  />
                {:else}
                  <button
                    type="button"
                    class="dl-icon-btn"
                    title="Pause download"
                    aria-label={`Pause ${row.track.title}`}
                    disabled={busy !== ""}
                    onclick={() => void rowAction("pause", row.track)}
                  >
                    <Icon name="pause" size={16} />
                  </button>
                  <button
                    type="button"
                    class="dl-icon-btn danger"
                    title="Stop download"
                    aria-label={`Stop ${row.track.title}`}
                    disabled={busy !== ""}
                    onclick={() => void rowAction("cancel", row.track)}
                  >
                    <Icon name="stop" size={13} />
                  </button>
                {/if}
              {:else if row.paused}
                {#if fluidTheme}
                  <FluidGlassButton
                    label=""
                    icon="play"
                    size="sm"
                    material="clear"
                    className="dl-glass-icon-btn"
                    ariaLabel={`Resume ${row.track.title}`}
                    title="Resume download"
                    disabled={busy !== ""}
                    onClick={() => void rowAction("resume", row.track)}
                  />
                  <FluidGlassButton
                    label=""
                    icon="stop"
                    size="sm"
                    material="clear"
                    className="dl-glass-icon-btn dl-glass-icon-danger"
                    ariaLabel={`Stop ${row.track.title}`}
                    title="Stop download"
                    disabled={busy !== ""}
                    onClick={() => void rowAction("cancel", row.track)}
                  />
                {:else}
                  <button
                    type="button"
                    class="dl-icon-btn"
                    title="Resume download"
                    aria-label={`Resume ${row.track.title}`}
                    disabled={busy !== ""}
                    onclick={() => void rowAction("resume", row.track)}
                  >
                    <Icon name="play" size={16} />
                  </button>
                  <button
                    type="button"
                    class="dl-icon-btn danger"
                    title="Stop download"
                    aria-label={`Stop ${row.track.title}`}
                    disabled={busy !== ""}
                    onclick={() => void rowAction("cancel", row.track)}
                  >
                    <Icon name="stop" size={13} />
                  </button>
                {/if}
              {:else if row.failed}
                {#if fluidTheme}
                  <FluidGlassButton
                    label=""
                    icon="download"
                    iconPosition="start"
                    size="sm"
                    material="clear"
                    className="dl-glass-row-btn"
                    ariaLabel={`Retry ${row.track.title}`}
                    title={`Retry ${row.track.title}`}
                    disabled={busy !== ""}
                    onClick={() => void rowAction("retry", row.track)}
                  />
                  <FluidGlassButton
                    label=""
                    icon="trash"
                    size="sm"
                    material="clear"
                    className="dl-glass-icon-btn dl-glass-icon-danger"
                    ariaLabel={`Remove ${row.track.title}`}
                    title="Remove from list"
                    disabled={busy !== ""}
                    onClick={() => void rowAction("remove", row.track)}
                  />
                {:else}
                  <button
                    type="button"
                    class="dl-row-btn"
                    title={`Retry ${row.track.title}`}
                    aria-label={`Retry ${row.track.title}`}
                    disabled={busy !== ""}
                    onclick={() => void rowAction("retry", row.track)}
                  >
                    <Icon name="download" size={15} />
                    <span class="dl-action-label">Retry</span>
                  </button>
                  <button
                    type="button"
                    class="dl-icon-btn danger"
                    title="Remove from list"
                    aria-label={`Remove ${row.track.title}`}
                    disabled={busy !== ""}
                    onclick={() => void rowAction("remove", row.track)}
                  >
                    <Icon name="trash" size={15} />
                  </button>
                {/if}
              {:else if row.status === "completed"}
                {#if fluidTheme}
                  <FluidGlassButton
                    label=""
                    icon="trash"
                    size="sm"
                    material="clear"
                    className="dl-glass-icon-btn dl-glass-icon-danger"
                    ariaLabel={`Delete download ${row.track.title}`}
                    title="Delete download"
                    disabled={busy !== ""}
                    onClick={() => void rowAction("remove", row.track)}
                  />
                {:else}
                  <button
                    type="button"
                    class="dl-icon-btn danger"
                    title="Delete download"
                    aria-label={`Delete download ${row.track.title}`}
                    disabled={busy !== ""}
                    onclick={() => void rowAction("remove", row.track)}
                  >
                    <Icon name="trash" size={15} />
                  </button>
                {/if}
              {:else if row.isLocal}
                <span class="dl-local-mark" title="Stored on this device" aria-label="Stored on this device">
                  <Icon name="check" size={15} />
                </span>
              {/if}
            </div>
          </li>
        {/each}
      </ul>
    {/if}
  </section>

  {#if notice}
    <div class="dl-toast" role="status" aria-live="polite">
      <Icon name="check" size={14} />
      <span>{notice}</span>
    </div>
  {/if}
</div>

{#if exportPromptOpen && exportOutcome}
  <div
    class="dl-export-backdrop"
    role="presentation"
    onclick={(event) => {
      if (event.target === event.currentTarget) exportPromptOpen = false;
    }}
  >
    <div class="dl-export-dialog" role="dialog" aria-modal="true" aria-labelledby="dl-export-title">
      <span class="dl-export-icon" aria-hidden="true"><Icon name="folder" size={22} /></span>
      <h2 id="dl-export-title">Export complete</h2>
      <p class="dl-export-copy">
        Exported {exportOutcome.exported} {exportOutcome.exported === 1 ? "track" : "tracks"} to
        <strong title={exportOutcome.destination}>{destinationLabel(exportOutcome.destination)}</strong>.
      </p>
      {#if exportOutcome.failed.length > 0}
        <div class="dl-export-failed" role="alert">
          <span>{exportOutcome.failed.length} could not be exported:</span>
          <ul>
            {#each exportOutcome.failed.slice(0, 4) as item}
              <li>{item}</li>
            {/each}
          </ul>
        </div>
      {/if}
      {#if exportOpenError}
        <p class="dl-export-note" role="alert">{exportOpenError}</p>
      {/if}
      <p class="dl-export-question">Open the file manager to see your files?</p>
      <div class="dl-export-actions" data-glass-stack>
        {#if fluidTheme}
          <FluidGlassButton
            label="Open file manager"
            icon="folder"
            iconPosition="start"
            size="md"
            material="tinted"
            className="dl-glass-primary dl-glass-dialog-btn"
            onClick={() => void openFolderNow(exportOutcome.destination)}
          />
          <FluidGlassButton
            label="Done"
            size="md"
            material="clear"
            className="dl-glass-dialog-btn"
            onClick={() => { exportPromptOpen = false; }}
          />
        {:else}
          <button type="button" class="dl-btn primary" onclick={() => void openFolderNow(exportOutcome.destination)}>
            <Icon name="folder" size={16} /> Open file manager
          </button>
          <button type="button" class="dl-btn" onclick={() => { exportPromptOpen = false; }}>Done</button>
        {/if}
      </div>
    </div>
  </div>
{/if}

<style>
  .downloads-page {
    --dl-surface: var(--chrome-fill-soft);
    --dl-border: var(--chrome-fill-strong);
    --dl-border-strong: var(--chrome-fill-stronger);
    width: 100%;
    max-width: 1120px;
    margin: 0 auto;
    padding: calc(16px + env(safe-area-inset-top, 0px)) clamp(12px, 2.4vw, 28px) 200px;
    color: var(--text, #f2f2ee);
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .dl-sr {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: -1px;
    padding: 0;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
    border: 0;
  }

  .downloads-page button:focus-visible,
  .downloads-page input:focus-visible,
  .downloads-page select:focus-visible {
    outline: 2px solid var(--accent, #f2f2ee);
    outline-offset: 2px;
  }

  .dl-header {
    display: flex;
    align-items: center;
    gap: 16px;
    padding: 4px 2px 2px;
  }

  .dl-back {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    height: 40px;
    padding: 0 13px;
    border-radius: 12px;
    border: 1px solid var(--dl-border);
    background: var(--dl-surface);
    color: inherit;
    font: inherit;
    font-size: 12px;
    font-weight: 700;
    cursor: pointer;
    flex-shrink: 0;
    transition: background-color 120ms ease, border-color 120ms ease;
  }

  .dl-back:hover { background: var(--chrome-fill-strong); border-color: var(--dl-border-strong); }

  .dl-heading { flex: 1; min-width: 0; }

  .dl-eyebrow {
    display: block;
    font-size: 10px;
    font-weight: 800;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    color: var(--ink-muted);
  }

  .dl-title {
    margin: 3px 0 0;
    font-size: clamp(24px, 3.2vw, 38px);
    line-height: 1.06;
    letter-spacing: -0.03em;
    font-weight: 800;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .dl-subtitle {
    margin: 6px 0 0;
    font-size: 12px;
    color: var(--ink-soft);
    font-variant-numeric: tabular-nums;
  }

  .dl-ring {
    --p: 0%;
    width: 68px;
    height: 68px;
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
    background: var(--bg, #0c0c0c);
  }

  .dl-ring span {
    position: relative;
    font-size: 14px;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
    letter-spacing: -0.01em;
  }

  .dl-summary {
    padding: 14px 16px;
    border-radius: 18px;
    border: 1px solid var(--dl-border);
    background: linear-gradient(180deg, var(--chrome-fill), var(--dl-surface));
  }

  .dl-summary-track {
    height: 8px;
    border-radius: 999px;
    background: var(--chrome-fill-strong);
    overflow: hidden;
  }

  .dl-summary-track span {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: linear-gradient(90deg, var(--accent, #f2f2ee), color-mix(in srgb, var(--accent, #f2f2ee) 62%, transparent));
    transition: width 260ms ease;
  }

  .dl-filters {
    display: flex;
    gap: 6px;
    margin-top: 16px;
    flex-wrap: wrap;
  }

  .dl-filters-fluid {
    gap: 8px;
    align-items: center;
  }

  :global(.dl-glass-filter) {
    height: 36px;
    padding: 0 14px;
    font-size: 12.5px;
  }

  :global(.dl-glass-filter.active) {
    background: color-mix(in srgb, var(--accent-red, #ff453a) 18%, rgba(255, 255, 255, 0.06));
    color: var(--text, #f2f2ee);
  }

  .dl-filter {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    height: 32px;
    padding: 0 11px;
    border: 1px solid transparent;
    border-radius: 10px;
    background: transparent;
    color: var(--ink-soft);
    font: inherit;
    font-size: 12px;
    font-weight: 700;
    cursor: pointer;
    white-space: nowrap;
    transition: background-color 120ms ease, color 120ms ease, border-color 120ms ease;
  }

  .dl-filter:hover { background: var(--chrome-fill); color: var(--text, #f2f2ee); }
  .dl-filter.active {
    background: var(--chrome-fill-stronger);
    border-color: var(--dl-border-strong);
    color: var(--text, #f2f2ee);
  }

  .dl-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--ink-muted);
    flex-shrink: 0;
  }

  .dl-filter.tone-active .dl-dot { background: var(--info-text, #7dd3fc); }
  .dl-filter.tone-paused .dl-dot { background: var(--warn-text, #fbbf24); }
  .dl-filter.tone-offline .dl-dot { background: var(--ok-text, #86efac); }
  .dl-filter.tone-missing .dl-dot { background: var(--ink-muted); }
  .dl-filter.tone-failed .dl-dot { background: var(--danger-text, #ff453a); }

  .dl-filter-count {
    display: inline-grid;
    place-items: center;
    min-width: 19px;
    height: 18px;
    padding: 0 5px;
    border-radius: 999px;
    background: var(--chrome-fill-strong);
    font-size: 10px;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
    color: var(--ink-soft);
  }

  .dl-filter.active .dl-filter-count { background: var(--accent, #f2f2ee); color: var(--on-accent, #0a0a0a); }

  .dl-controls {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 14px 16px;
    border-radius: 18px;
    border: 1px solid var(--dl-border);
    background: var(--dl-surface);
  }

  .dl-controls-primary {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
  }

  .dl-quality {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
  }

  .dl-switch-row {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
  }

  .dl-quality-head {
    display: flex;
    align-items: baseline;
    gap: 8px;
  }

  .dl-label {
    font-size: 10px;
    font-weight: 800;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--ink-muted);
  }

  .dl-quality-detail {
    font-size: 11px;
    font-weight: 700;
    color: var(--ink-soft);
  }

  .dl-segmented {
    display: inline-flex;
    padding: 3px;
    gap: 2px;
    border-radius: 12px;
    background: var(--chrome-fill);
    border: 1px solid var(--dl-border);
    align-self: flex-start;
  }

  .dl-segment {
    height: 30px;
    padding: 0 12px;
    border: none;
    border-radius: 9px;
    background: transparent;
    color: var(--ink-soft);
    font: inherit;
    font-size: 11.5px;
    font-weight: 700;
    cursor: pointer;
    transition: background-color 120ms ease, color 120ms ease;
  }

  .dl-segment:hover:not(.active) { color: var(--text, #f2f2ee); }
  .dl-segment.active { background: var(--accent, #f2f2ee); color: var(--on-accent, #0a0a0a); }

  .dl-cta { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }

  .dl-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 7px;
    height: 40px;
    padding: 0 15px;
    border-radius: 12px;
    border: 1px solid var(--dl-border);
    background: var(--chrome-fill);
    color: inherit;
    font: inherit;
    font-size: 12.5px;
    font-weight: 700;
    cursor: pointer;
    white-space: nowrap;
    transition: background-color 120ms ease, border-color 120ms ease, transform 90ms ease;
  }

  .dl-btn:hover:not(:disabled) { background: var(--chrome-fill-strong); border-color: var(--dl-border-strong); }
  .dl-btn:active:not(:disabled) { transform: translateY(1px); }
  .dl-btn.primary {
    background: var(--accent, #f2f2ee);
    color: var(--on-accent, #0a0a0a);
    border-color: transparent;
    box-shadow: 0 6px 18px rgba(0, 0, 0, 0.22);
  }
  .dl-btn.primary:hover:not(:disabled) {
    background: color-mix(in srgb, var(--accent, #f2f2ee) 88%, #000);
    border-color: transparent;
  }
  .dl-btn:disabled { opacity: 0.38; cursor: default; }

  .dl-controls-secondary {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .dl-search-fluid {
    display: flex;
    align-items: center;
    flex: 1 1 240px;
    min-width: 0;
  }

  .dl-sort-fluid {
    display: flex;
    align-items: center;
    flex-shrink: 0;
    min-width: 0;
    max-width: 100%;
  }

  :global(.dl-glass-primary) {
    background: var(--accent, #f2f2ee);
    color: var(--on-accent, #0a0a0a);
    box-shadow: 0 6px 18px rgba(0, 0, 0, 0.22);
  }

  :global(.dl-glass-chip) {
    height: 38px;
    padding: 0 14px;
    font-size: 12px;
  }

  :global(.dl-glass-chip-danger) {
    color: var(--danger-text, #ff98a0);
  }

  :global(.dl-glass-row-btn) {
    height: 36px;
    padding: 0 13px;
    gap: 6px;
    font-size: 11.5px;
  }

  :global(.dl-glass-row-btn.dl-glass-row-primary) {
    background: var(--accent, #f2f2ee);
    color: var(--on-accent, #0a0a0a);
  }

  :global(.dl-glass-icon-btn) {
    width: 36px;
    height: 36px;
    padding: 0;
  }

  :global(.dl-glass-icon-danger) {
    color: var(--danger-text, #ff98a0);
  }

  :global(.dl-glass-dialog-btn) {
    flex: 1;
  }

  .dl-search {
    position: relative;
    display: flex;
    align-items: center;
    gap: 8px;
    flex: 1 1 220px;
    min-width: 0;
    height: 38px;
    padding: 0 10px;
    border-radius: 11px;
    border: 1px solid var(--dl-border);
    background: var(--chrome-fill);
    color: var(--ink-muted);
  }

  .dl-search:focus-within { border-color: var(--dl-border-strong); color: var(--ink-soft); }

  .dl-search input {
    flex: 1;
    min-width: 0;
    height: 100%;
    border: none;
    background: transparent;
    color: var(--text, #f2f2ee);
    font: inherit;
    font-size: 12.5px;
    outline: none;
  }

  .dl-search input::placeholder { color: var(--ink-muted); }
  .dl-search input::-webkit-search-cancel-button { display: none; }

  .dl-search-clear {
    display: grid;
    place-items: center;
    width: 24px;
    height: 24px;
    border: none;
    border-radius: 7px;
    background: transparent;
    color: var(--ink-soft);
    cursor: pointer;
    flex-shrink: 0;
  }
  .dl-search-clear:hover { background: var(--chrome-fill-strong); color: var(--text, #f2f2ee); }

  .dl-sort {
    position: relative;
    display: flex;
    align-items: center;
    height: 38px;
    border-radius: 11px;
    border: 1px solid var(--dl-border);
    background: var(--chrome-fill);
    color: var(--ink-soft);
    flex-shrink: 0;
  }

  .dl-sort select {
    appearance: none;
    height: 100%;
    padding: 0 30px 0 11px;
    border: none;
    border-radius: inherit;
    background: transparent;
    color: inherit;
    font: inherit;
    font-size: 12px;
    font-weight: 700;
    cursor: pointer;
    outline: none;
  }

  .dl-sort select option { background: var(--float, #181818); color: var(--text, #f2f2ee); }
  .dl-sort > :global(svg) { position: absolute; right: 9px; pointer-events: none; }

  .dl-transport { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-left: auto; }

  .dl-chip-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 36px;
    padding: 0 11px;
    border-radius: 10px;
    border: 1px solid var(--dl-border);
    background: var(--chrome-fill);
    color: var(--ink-bright, var(--text, #f2f2ee));
    font: inherit;
    font-size: 11.5px;
    font-weight: 700;
    cursor: pointer;
    white-space: nowrap;
    transition: background-color 120ms ease, border-color 120ms ease;
  }

  .dl-chip-btn:hover:not(:disabled) { background: var(--chrome-fill-strong); border-color: var(--dl-border-strong); }
  .dl-chip-btn.danger:hover:not(:disabled) { background: rgba(255, 69, 58, 0.14); color: var(--danger-text, #ff453a); }
  .dl-chip-btn:disabled { opacity: 0.35; cursor: default; }

  .dl-error {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 10px 12px;
    border-radius: 14px;
    background: rgba(255, 69, 58, 0.11);
    border: 1px solid rgba(255, 69, 58, 0.28);
    color: var(--danger-text, #ff453a);
    font-size: 12px;
  }

  .dl-error span { flex: 1; min-width: 0; overflow-wrap: anywhere; }

  .dl-error-close {
    display: grid;
    place-items: center;
    width: 26px;
    height: 26px;
    border: none;
    border-radius: 8px;
    background: transparent;
    color: inherit;
    cursor: pointer;
    flex-shrink: 0;
  }
  .dl-error-close:hover { background: rgba(255, 69, 58, 0.16); }

  .dl-list-shell {
    border-radius: 20px;
    border: 1px solid var(--dl-border);
    background: var(--dl-surface);
    padding: 6px;
    min-height: 120px;
  }

  .dl-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .dl-row {
    display: grid;
    grid-template-columns: 54px minmax(0, 1fr) auto;
    align-items: center;
    gap: 14px;
    padding: 10px 12px;
    border-radius: 14px;
    border: 1px solid transparent;
    transition: background-color 120ms ease, border-color 120ms ease;
  }

  .dl-row:hover { background: var(--chrome-fill); }
  .dl-row.is-active {
    background: color-mix(in srgb, var(--info-text, #7dd3fc) 6%, transparent);
    border-color: color-mix(in srgb, var(--info-text, #7dd3fc) 17%, transparent);
  }
  .dl-row.is-paused {
    background: color-mix(in srgb, var(--warn-text, #fbbf24) 5%, transparent);
    border-color: color-mix(in srgb, var(--warn-text, #fbbf24) 15%, transparent);
  }
  .dl-row.is-failed { border-color: color-mix(in srgb, var(--danger-text, #ff453a) 16%, transparent); }

  .dl-art {
    position: relative;
    width: 54px;
    height: 54px;
    border-radius: 13px;
    overflow: hidden;
    display: grid;
    place-items: center;
    background: var(--chrome-fill-strong);
    color: var(--ink-muted);
    box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.05);
  }

  .dl-art img { width: 100%; height: 100%; object-fit: cover; display: block; }

  .dl-art-mark {
    position: absolute;
    right: 4px;
    bottom: 4px;
    width: 18px;
    height: 18px;
    display: grid;
    place-items: center;
    border-radius: 50%;
    background: var(--ok-text, #86efac);
    color: #06210f;
    box-shadow: 0 2px 6px rgba(0, 0, 0, 0.4);
  }

  .dl-main { min-width: 0; }

  .dl-title-line {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }

  .dl-track-title {
    font-size: 14px;
    font-weight: 700;
    letter-spacing: -0.005em;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    min-width: 0;
  }

  .dl-status {
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 2px 8px;
    border-radius: 999px;
    background: var(--chrome-fill-strong);
    color: var(--ink-soft);
    font-size: 9.5px;
    font-weight: 800;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .dl-status i { width: 5px; height: 5px; border-radius: 50%; background: currentColor; }
  .dl-status.tone-active, .dl-status.tone-queued { background: rgba(125, 211, 252, 0.13); color: var(--info-text, #7dd3fc); }
  .dl-status.tone-queued { opacity: 0.82; }
  .dl-status.tone-paused { background: rgba(251, 191, 36, 0.14); color: var(--warn-text, #fbbf24); }
  .dl-status.tone-offline, .dl-status.tone-local { background: rgba(134, 239, 172, 0.13); color: var(--ok-text, #86efac); }
  .dl-status.tone-failed, .dl-status.tone-cancelled { background: rgba(255, 69, 58, 0.13); color: var(--danger-text, #ff453a); }
  .dl-status.tone-cancelled { opacity: 0.82; }

  .dl-meta-line {
    display: flex;
    align-items: center;
    gap: 6px;
    margin-top: 3px;
    min-width: 0;
    font-size: 12px;
    color: var(--ink-soft);
    white-space: nowrap;
    overflow: hidden;
  }

  .dl-artist { min-width: 0; flex: 0 1 auto; overflow: hidden; text-overflow: ellipsis; }
  .dl-dot-sep { opacity: 0.4; flex-shrink: 0; }
  .dl-meta-line > span:not(.dl-artist) { flex-shrink: 0; }

  .dl-format-badge {
    padding: 1px 6px;
    border-radius: 6px;
    background: var(--chrome-fill-strong);
    color: var(--ink-bright, var(--text, #f2f2ee));
    font-size: 9.5px;
    font-weight: 800;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .dl-local-tag { color: var(--ok-text, #86efac); font-weight: 700; }

  .dl-progress-line { display: flex; align-items: center; gap: 10px; margin-top: 8px; }

  .dl-progress {
    flex: 1;
    max-width: 420px;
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
    transition: width 160ms linear;
  }

  .dl-row.is-active .dl-progress span {
    background: linear-gradient(90deg, var(--info-text, #7dd3fc), color-mix(in srgb, var(--info-text, #7dd3fc) 70%, #fff));
  }
  .dl-row.is-paused .dl-progress span { background: var(--warn-text, #fbbf24); }

  .dl-progress-text {
    font-size: 10.5px;
    color: var(--ink-soft);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .dl-row-error {
    display: flex;
    align-items: center;
    gap: 5px;
    margin: 6px 0 0;
    font-size: 11.5px;
    line-height: 1.3;
    color: var(--danger-text, #ff453a);
    min-width: 0;
  }

  .dl-row-error :global(svg) { flex-shrink: 0; }
  .dl-row-error span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

  .dl-row-note { margin: 6px 0 0; font-size: 11.5px; color: var(--ink-soft); }

  .dl-actions { display: flex; align-items: center; gap: 6px; }

  .dl-row-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    height: 36px;
    padding: 0 12px;
    border-radius: 10px;
    border: 1px solid var(--dl-border);
    background: var(--chrome-fill);
    color: var(--ink-bright, var(--text, #f2f2ee));
    font: inherit;
    font-size: 11.5px;
    font-weight: 700;
    cursor: pointer;
    white-space: nowrap;
    transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease;
  }

  .dl-row-btn:hover:not(:disabled) { background: var(--chrome-fill-strong); border-color: var(--dl-border-strong); }
  .dl-row-btn.primary { border-color: var(--dl-border-strong); background: var(--chrome-fill-strong); }
  .dl-row-btn:disabled { opacity: 0.4; cursor: default; }

  .dl-icon-btn {
    width: 36px;
    height: 36px;
    display: grid;
    place-items: center;
    border: 1px solid transparent;
    border-radius: 10px;
    background: transparent;
    color: var(--ink-bright, var(--text, #f2f2ee));
    cursor: pointer;
    transition: background-color 120ms ease, color 120ms ease;
  }

  .dl-icon-btn:hover:not(:disabled) { background: var(--chrome-fill-strong); }
  .dl-icon-btn.danger:hover:not(:disabled) { background: rgba(255, 69, 58, 0.14); color: var(--danger-text, #ff453a); }
  .dl-icon-btn:disabled { opacity: 0.35; cursor: default; }

  .dl-local-mark {
    width: 36px;
    height: 36px;
    display: grid;
    place-items: center;
    color: var(--ok-text, #86efac);
  }

  .dl-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    padding: 54px 20px;
    text-align: center;
    color: var(--ink-soft);
  }

  .dl-state-icon {
    width: 50px;
    height: 50px;
    display: grid;
    place-items: center;
    border-radius: 16px;
    background: var(--chrome-fill);
    color: var(--ink-muted);
    margin-bottom: 2px;
  }

  .dl-state-icon.error { color: var(--danger-text, #ff453a); background: rgba(255, 69, 58, 0.11); }
  .dl-state h2 { margin: 0; font-size: 16px; font-weight: 800; color: var(--text, #f2f2ee); }
  .dl-state p { margin: 0 0 8px; font-size: 12.5px; max-width: 360px; line-height: 1.45; }

  .dl-skeleton { pointer-events: none; animation: dlSkeletonIn 260ms ease both; }
  .dl-sk-art {
    width: 54px;
    height: 54px;
    border-radius: 13px;
    background: var(--chrome-fill-strong);
  }
  .dl-sk-main { display: flex; flex-direction: column; gap: 9px; }
  .dl-sk-main i, .dl-sk-main b {
    display: block;
    border-radius: 6px;
    background: var(--chrome-fill-strong);
  }
  .dl-sk-main i { width: min(46%, 260px); height: 13px; }
  .dl-sk-main b { width: min(30%, 170px); height: 10px; }
  .dl-sk-action { width: 72px; height: 34px; border-radius: 10px; background: var(--chrome-fill-strong); }
  .dl-skeleton .dl-sk-art,
  .dl-skeleton .dl-sk-main i,
  .dl-skeleton .dl-sk-main b,
  .dl-skeleton .dl-sk-action { animation: dlPulse 1.35s ease-in-out infinite; }

  @keyframes dlPulse {
    0%, 100% { opacity: 0.55; }
    50% { opacity: 0.95; }
  }

  @keyframes dlSkeletonIn {
    from { opacity: 0; transform: translateY(4px); }
    to { opacity: 1; transform: none; }
  }

  .dl-toast {
    position: fixed;
    left: 50%;
    bottom: calc(max(32px, var(--dock-clearance, 32px)) + env(safe-area-inset-bottom, 0px));
    transform: translateX(-50%);
    z-index: 1000;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 10px 16px;
    border-radius: 999px;
    background: var(--toast-bg, #1c1c1c);
    border: 1px solid var(--chrome-fill-stronger);
    box-shadow: 0 14px 40px rgba(0, 0, 0, 0.5);
    font-size: 12px;
    font-weight: 700;
    white-space: nowrap;
    max-width: calc(100vw - 32px);
    animation: dlToastIn 180ms ease-out;
  }

  @keyframes dlToastIn {
    from { opacity: 0; transform: translate(-50%, 8px); }
    to { opacity: 1; transform: translate(-50%, 0); }
  }

  @media (max-width: 760px) {
    .downloads-page {
      padding: calc(10px + env(safe-area-inset-top, 0px)) 10px 190px;
      gap: 10px;
    }
    .dl-header { gap: 10px; padding-top: 2px; }
    .dl-back { width: 40px; padding: 0; }
    .dl-back-label { display: none; }
    .dl-title { font-size: clamp(20px, 6.2vw, 26px); }
    .dl-subtitle { font-size: 11.5px; }
    .dl-ring { width: 52px; height: 52px; }
    .dl-ring::before { inset: 4px; }
    .dl-ring span { font-size: 11.5px; }
    .dl-summary, .dl-controls { padding: 12px; border-radius: 16px; }
    .dl-filters {
      flex-wrap: wrap;
      overflow: visible;
      margin: 14px 0 0;
      padding: 0;
      row-gap: 8px;
    }
    .dl-filters-fluid { gap: 8px; }
    :global(.dl-glass-filter) { height: 34px; padding: 0 12px; font-size: 11.5px; }
    .dl-filter { flex-shrink: 0; height: 31px; padding: 0 10px; font-size: 11.5px; }
    .dl-controls-primary { align-items: stretch; gap: 10px; }
    .dl-quality { width: 100%; }
    .dl-segmented { align-self: stretch; }
    .dl-segment { flex: 1; padding: 0 6px; }
    .dl-cta { width: 100%; }
    .dl-cta .dl-btn { flex: 1; padding: 0 10px; font-size: 12px; height: 42px; }
    .dl-cta :global(.dl-glass-primary), .dl-cta :global(.divine-glass-button) { flex: 1; }
    .dl-controls-secondary { gap: 8px; }
    .dl-search { flex: 1 1 100%; height: 40px; }
    .dl-search-fluid { flex: 1 1 100%; }
    .dl-sort { height: 36px; flex: 1 1 auto; }
    .dl-sort select { flex: 1; width: 100%; }
    .dl-sort-fluid { flex: 1 1 100%; }
    .dl-sort-fluid :global(.fluid-select-host) { flex: 1 1 auto; min-width: 0; --fluid-select-width: 100% !important; }
    .dl-transport { width: 100%; margin-left: 0; }
    .dl-transport .dl-chip-btn { flex: 1; justify-content: center; height: 36px; padding: 0 6px; font-size: 11px; }
    .dl-transport :global(.dl-glass-chip) { flex: 1; height: 38px; padding: 0 8px; font-size: 11px; }
    .dl-list-shell { padding: 4px; border-radius: 16px; }
    .dl-row {
      grid-template-columns: 46px minmax(0, 1fr) auto;
      gap: 10px;
      padding: 9px 8px;
    }
    .dl-art, .dl-sk-art { width: 46px; height: 46px; border-radius: 11px; }
    .dl-title-line { gap: 6px; align-items: flex-start; }
    .dl-track-title { font-size: 13px; white-space: normal; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; line-height: 1.25; }
    .dl-status { font-size: 8.5px; padding: 2px 6px; margin-top: 1px; }
    .dl-meta-line { gap: 5px; margin-top: 2px; font-size: 11.5px; }
    .dl-progress-line { gap: 7px; margin-top: 7px; }
    .dl-progress { max-width: none; }
    .dl-progress-text { font-size: 9.5px; }
    .dl-row-btn { width: 36px; padding: 0; }
    .dl-action-label { display: none; }
    .dl-icon-btn { width: 34px; height: 34px; }
    .dl-actions { gap: 2px; }
    .dl-row-error { font-size: 11px; }
    .dl-sk-main i { width: 65%; }

  }

  @media (max-width: 360px) {
    .dl-row { grid-template-columns: 42px minmax(0, 1fr) auto; gap: 8px; padding: 8px 6px; }
    .dl-art, .dl-sk-art { width: 42px; height: 42px; border-radius: 10px; }
    .dl-icon-btn, .dl-row-btn { width: 32px; height: 32px; }
    .dl-status { display: none; }
  }

  @media (orientation: landscape) and (max-height: 600px) {
    .downloads-page { max-width: none; padding: 8px 12px 150px; gap: 8px; }
    .dl-header { padding: 0; }
    .dl-title { font-size: 20px; }
    .dl-ring { width: 46px; height: 46px; }
    .dl-ring::before { inset: 4px; }
    .dl-ring span { font-size: 10.5px; }
    .dl-summary, .dl-controls { padding: 10px 12px; border-radius: 14px; }
    .dl-filters { margin-top: 12px; flex-wrap: wrap; }
    .dl-filter { flex-shrink: 0; height: 29px; }
    .dl-controls { gap: 8px; }
    .dl-controls-primary { flex-wrap: wrap; row-gap: 8px; }
    .dl-quality { flex: 1 1 300px; }
    .dl-controls-secondary { flex-wrap: nowrap; }
    .dl-search { flex: 1 1 160px; height: 34px; }
    .dl-sort { height: 34px; }
    .dl-chip-btn { height: 32px; padding: 0 8px; font-size: 10.5px; }
    .dl-segment { height: 28px; }
    .dl-btn { height: 36px; }
    .dl-row { grid-template-columns: 44px minmax(0, 1fr) auto; padding: 7px 9px; gap: 10px; }
    .dl-art, .dl-sk-art { width: 44px; height: 44px; }
    .dl-progress-line { margin-top: 5px; }
    .dl-list-shell { padding: 4px; }
    .dl-toast { bottom: calc(76px + env(safe-area-inset-bottom, 0px)); }
  }

  .dl-exported {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 10px 12px;
    border-radius: 14px;
    border: 1px solid rgba(134, 239, 172, 0.28);
    background: rgba(134, 239, 172, 0.08);
    font-size: 12px;
  }

  .dl-exported > :global(svg) { color: var(--ok-text, #86efac); flex-shrink: 0; }

  .dl-exported-copy {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .dl-export-backdrop {
    position: fixed;
    inset: 0;
    z-index: 1200;
    display: grid;
    place-items: center;
    padding: 20px;
    background: rgba(0, 0, 0, 0.55);
    backdrop-filter: blur(4px);
  }

  .dl-export-dialog {
    width: min(420px, 100%);
    padding: 22px;
    border-radius: 20px;
    border: 1px solid var(--chrome-fill-stronger);
    background: var(--float, #181818);
    color: var(--text, #f2f2ee);
    box-shadow: 0 24px 70px rgba(0, 0, 0, 0.55);
    display: flex;
    flex-direction: column;
    gap: 10px;
    box-sizing: border-box;
  }

  .dl-export-icon {
    width: 44px;
    height: 44px;
    display: grid;
    place-items: center;
    border-radius: 14px;
    background: color-mix(in srgb, var(--accent, #f2f2ee) 16%, transparent);
    color: var(--accent, #f2f2ee);
  }

  .dl-export-dialog h2 {
    margin: 0;
    font-size: 18px;
    font-weight: 800;
    letter-spacing: -0.01em;
  }

  .dl-export-copy {
    margin: 0;
    font-size: 12.5px;
    line-height: 1.5;
    color: var(--ink-soft);
    overflow-wrap: anywhere;
  }

  .dl-export-copy strong { color: var(--text, #f2f2ee); }

  .dl-export-failed {
    padding: 8px 10px;
    border-radius: 10px;
    border: 1px solid rgba(255, 69, 58, 0.25);
    background: rgba(255, 69, 58, 0.1);
    color: var(--danger-text, #ff453a);
    font-size: 11.5px;
    line-height: 1.4;
  }

  .dl-export-failed ul { margin: 4px 0 0; padding-left: 16px; }
  .dl-export-failed li { overflow-wrap: anywhere; }

  .dl-export-note {
    margin: 0;
    font-size: 11.5px;
    color: var(--danger-text, #ff453a);
    overflow-wrap: anywhere;
  }

  .dl-export-question {
    margin: 4px 0 0;
    font-size: 13px;
    font-weight: 700;
  }

  .dl-export-actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    flex-wrap: wrap;
    margin-top: 4px;
  }

  .dl-export-dialog button:focus-visible {
    outline: 2px solid var(--accent, #f2f2ee);
    outline-offset: 2px;
  }

  @media (max-width: 760px) {
    .dl-exported { flex-wrap: wrap; }
    .dl-exported-copy { flex: 1 1 100%; white-space: normal; }
    .dl-export-actions .dl-btn { flex: 1; }
  }

  @media (prefers-reduced-motion: reduce) {
    .downloads-page *,
    .downloads-page *::before,
    .downloads-page *::after {
      animation-duration: 0.01ms !important;
      animation-iteration-count: 1 !important;
      transition-duration: 0.01ms !important;
    }
  }
</style>
