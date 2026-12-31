<script lang="ts">
  import { onMount } from "svelte";
  import Icon from "./Icon.svelte";
  import FluidGlassTabs from "./FluidGlassTabs.svelte";
  import FluidSwitch from "./FluidSwitch.svelte";
  import type { DivineTrack, DownloadEntry, DownloadStatus } from "../api.ts";
  import {
    downloadState,
    refreshDownloads,
    queueTracks,
    cancelTrackDownload,
    removeTrackDownload,
  } from "../downloads.svelte.ts";
  import { settingsStore, loadSettings, saveSetting } from "../settings.svelte.ts";

  let {
    playlistName = "Playlist",
    tracks = [],
    landscape = false,
    onclose = () => {},
    ontoast = (_message: string) => {},
  }: {
    playlistName?: string;
    tracks?: DivineTrack[];
    landscape?: boolean;
    onclose?: () => void;
    ontoast?: (message: string) => void;
  } = $props();

  type FilterId = "all" | "missing" | "offline" | "active";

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

  const fluidTheme = $derived(settingsStore.value?.theme === "fluid");
  const hasMonochrome = $derived(tracks.some((track) => track.source === "monochrome"));
  const hasYoutubeTracks = $derived(tracks.some((track) => track.source === "youtube"));
  const videoOnly = $derived(tracks.length > 0 && tracks.every((track) => track.source === "youtube"));
  let quality = $state(
    normalizeQuality(settingsStore.value?.download_quality, hasMonochrome ? LOSSLESS_QUALITY : HIGH_QUALITY),
  );
  let filter = $state<FilterId>("all");
  let selectedIds = $state<string[]>([]);
  let busy = $state(false);
  let rowBusy = $state<string>("");
  let localError = $state("");
  let closeBtn: HTMLButtonElement | undefined = $state();
  let panelEl: HTMLElement | undefined = $state();
  let qualityTouched = $state(false);
  let includeMusicVideos = $state(false);
  const loading = $derived(downloadState.loading);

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
      const active = status === "queued" || status === "downloading";
      const failed = status === "failed";
      const cancelled = status === "cancelled";
      const audioOnly =
        !isLocal && track.source === "youtube" && status === "completed" && entry?.has_video !== true;
      const upgrade = audioOnly && includeMusicVideos;
      const downloaded = progress?.downloaded ?? entry?.downloaded ?? 0;
      const total = progress?.total ?? entry?.total ?? 0;
      const percent =
        status === "completed" ? 100 : total > 0 ? Math.max(0, Math.min(100, (downloaded / total) * 100)) : 0;
      const selectable = !isLocal && !active && (!offline || upgrade);
      return {
        track,
        index,
        entry,
        status,
        isLocal,
        offline,
        active,
        failed,
        cancelled,
        audioOnly,
        upgrade,
        downloaded,
        total,
        percent,
        selectable,
      };
    }),
  );

  const offlineRows = $derived(rows.filter((row) => row.offline));
  const activeRows = $derived(rows.filter((row) => row.active));
  const missingRows = $derived(rows.filter((row) => row.selectable));
  const hasAudioOnlyRows = $derived(rows.some((row) => row.audioOnly));

  const counts = $derived({
    all: rows.length,
    missing: missingRows.length,
    offline: offlineRows.length,
    active: activeRows.length,
  });

  const filteredRows = $derived.by(() => {
    if (filter === "missing") return rows.filter((row) => row.selectable);
    if (filter === "offline") return rows.filter((row) => row.offline);
    if (filter === "active") return rows.filter((row) => row.active);
    return rows;
  });

  const selectableSet = $derived(new Set(missingRows.map((row) => row.track.id)));
  const selectedTracks = $derived(
    rows
      .filter((row) => row.selectable && selectedIds.includes(row.track.id))
      .map((row) => row.track),
  );
  const selectedCount = $derived(selectedTracks.length);
  const allSelected = $derived(missingRows.length > 0 && selectedCount === missingRows.length);

  const offlineBytes = $derived(
    offlineRows.reduce((sum, row) => sum + (row.entry?.status === "completed" ? row.entry.downloaded || 0 : 0), 0),
  );

  const estimatedBytes = $derived.by(() => {
    const bitsPerSecond = quality.startsWith("Lossless")
      ? 1_000_000
      : quality.startsWith("Low")
        ? 96_000
        : quality.startsWith("Medium")
          ? 160_000
          : 320_000;
    const ms = selectedTracks.reduce((sum, track) => sum + (track.duration_ms || 0), 0);
    return Math.round((ms / 1000) * (bitsPerSecond / 8));
  });

  const filterOptions = $derived<{ id: FilterId; label: string; count: number }[]>([
    { id: "all", label: "All", count: counts.all },
    { id: "missing", label: "Missing", count: counts.missing },
    { id: "offline", label: "Offline", count: counts.offline },
    { id: "active", label: "Active", count: counts.active },
  ]);

  onMount(() => {
    void refreshDownloads().catch(() => {});
    void loadSettings().catch(() => {});
    closeBtn?.focus();
  });

  $effect(() => {
    if (busy || qualityTouched) return;
    const current = settingsStore.value?.download_quality;
    if (hasMonochrome) {
      if (quality !== LOSSLESS_QUALITY) quality = LOSSLESS_QUALITY;
      return;
    }
    if (current) {
      const normalized = normalizeQuality(current);
      if (normalized !== quality) quality = normalized;
    }
  });

  $effect(() => {
    const alive = new Set(selectableSet);
    if (selectedIds.some((id) => !alive.has(id))) {
      selectedIds = selectedIds.filter((id) => alive.has(id));
    }
  });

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
    const totalSeconds = Math.floor((ms || 0) / 1000);
    const m = Math.floor(totalSeconds / 60);
    const s = totalSeconds % 60;
    return `${m}:${s.toString().padStart(2, "0")}`;
  }

  function errorMessage(error: unknown, fallback: string): string {
    if (typeof error === "string" && error.trim()) return error;
    if (error && typeof error === "object" && "message" in error) {
      const message = (error as { message?: unknown }).message;
      if (typeof message === "string" && message.trim()) return message;
    }
    return fallback;
  }

  function toggleSelect(id: string) {
    if (!selectableSet.has(id)) return;
    selectedIds = selectedIds.includes(id)
      ? selectedIds.filter((item) => item !== id)
      : [...selectedIds, id];
  }

  function toggleSelectAll() {
    if (allSelected) {
      selectedIds = [];
      return;
    }
    selectedIds = missingRows.map((row) => row.track.id);
  }

  async function pickQuality(value: string) {
    quality = normalizeQuality(value);
    qualityTouched = true;
    try {
      await saveSetting("download_quality", quality);
    } catch {
      // Keep the session choice even if persistence is unavailable.
    }
  }

  async function queueSelected() {
    if (busy || selectedCount === 0) return;
    busy = true;
    localError = "";
    try {
      const queued = await queueTracks(selectedTracks, quality, includeMusicVideos);
      if (queued.length === 0) {
        localError = "Those tracks are already downloading or offline.";
      } else {
        ontoast(`Queued ${queued.length} ${queued.length === 1 ? "track" : "tracks"} for offline listening`);
        selectedIds = [];
      }
    } catch (error) {
      localError = errorMessage(error, "Could not queue downloads.");
    } finally {
      busy = false;
    }
  }

  async function retryRow(track: DivineTrack) {
    if (rowBusy) return;
    rowBusy = track.id;
    localError = "";
    try {
      const queued = await queueTracks([track], quality, includeMusicVideos);
      if (queued.length === 0) localError = "That track is already downloading or offline.";
    } catch (error) {
      localError = errorMessage(error, "Could not queue this track.");
    } finally {
      rowBusy = "";
    }
  }

  async function cancelRow(track: DivineTrack) {
    if (rowBusy) return;
    rowBusy = track.id;
    localError = "";
    try {
      await cancelTrackDownload(track.id);
      ontoast("Download cancelled");
    } catch (error) {
      localError = errorMessage(error, "Could not cancel this download.");
    } finally {
      rowBusy = "";
    }
  }

  async function removeRow(track: DivineTrack) {
    if (rowBusy) return;
    rowBusy = track.id;
    localError = "";
    try {
      await removeTrackDownload(track.id);
      ontoast("Removed offline download");
    } catch (error) {
      localError = errorMessage(error, "Could not remove this download.");
    } finally {
      rowBusy = "";
    }
  }

  function statusLabel(row: (typeof rows)[number]): string {
    if (row.isLocal) return "On device";
    if (row.audioOnly) return "Audio only";
    if (row.status === "completed") return "Offline";
    if (row.status === "failed") return "Failed";
    if (row.status === "cancelled") return "Cancelled";
    if (row.status === "queued") return "Queued";
    if (row.status === "downloading") return "Downloading";
    return "Online";
  }

  function handleKeydown(event: KeyboardEvent) {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onclose();
      return;
    }
    if (event.key !== "Tab" || !panelEl) return;
    const focusables = Array.from(
      panelEl.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    ).filter((el) => el.offsetParent !== null || el === document.activeElement);
    if (focusables.length === 0) {
      event.preventDefault();
      panelEl.focus();
      return;
    }
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = document.activeElement as HTMLElement | null;
    if (event.shiftKey) {
      if (active === first || active === panelEl || !panelEl.contains(active)) {
        event.preventDefault();
        last.focus();
      }
    } else if (active === last) {
      event.preventDefault();
      first.focus();
    }
  }
</script>

<svelte:window onkeydown={handleKeydown} />

<div
  class="dlm-backdrop"
  class:landscape
  role="presentation"
  onclick={(event) => {
    if (event.target === event.currentTarget) onclose();
  }}
>
  <div
    class="dlm-panel"
    class:landscape
    bind:this={panelEl}
    role="dialog"
    aria-modal="true"
    aria-labelledby="dlm-title"
    tabindex="-1"
  >
    <header class="dlm-header">
      <div class="dlm-head-glow" aria-hidden="true"></div>
      <div class="dlm-head-main">
        <span class="dlm-mark" aria-hidden="true">
          <Icon name="cloud-download" size={22} />
        </span>
        <div class="dlm-head-copy">
          <span class="dlm-eyebrow">Available offline</span>
          <h2 id="dlm-title">Download manager</h2>
          <p class="dlm-subtitle">{playlistName}</p>
        </div>
        <button
          bind:this={closeBtn}
          type="button"
          class="dlm-close"
          aria-label="Close download manager"
          onclick={onclose}
        >
          <Icon name="close" size={18} />
        </button>
      </div>
      <div class="dlm-stats" aria-label="Playlist offline summary">
        <span class="dlm-stat">
          <Icon name="download-done" size={13} />
          <strong>{offlineRows.length}</strong> of {rows.length} offline
        </span>
        {#if offlineBytes > 0}
          <span class="dlm-stat">
            <Icon name="hard-drive" size={13} />
            {formatBytes(offlineBytes)}
          </span>
        {/if}
        {#if activeRows.length > 0}
          <span class="dlm-stat accent">
            <span class="dlm-pulse" aria-hidden="true"></span>
            {activeRows.length} active
          </span>
        {/if}
      </div>
    </header>

    <div class="dlm-controls" data-glass-stack>
      {#if hasYoutubeTracks}
        <div class="dlm-note">
          <Icon name="info" size={14} />
          <span>{includeMusicVideos ? (hasAudioOnlyRows ? "YouTube videos download as MP4 with audio. Audio-only tracks can be re-downloaded as video." : "YouTube videos download as MP4 with audio.") : "YouTube tracks download as audio only."}</span>
        </div>
      {/if}
      <div class="dlm-control-block">
        <span class="dlm-control-label">Include music videos</span>
        <FluidSwitch
          checked={includeMusicVideos}
          onChange={(value) => { includeMusicVideos = value; }}
          label="Include music videos"
        />
      </div>
      {#if !videoOnly}
        <div class="dlm-control-block">
          <span class="dlm-control-label">Quality</span>
          {#if fluidTheme}
            <FluidGlassTabs
              ariaLabel="Download quality"
              value={quality}
              options={QUALITY_OPTIONS.map((option) => ({ value: option.value, label: option.short }))}
              onChange={(value) => void pickQuality(value)}
            />
          {:else}
            <div class="dlm-segmented" role="group" aria-label="Download quality">
              {#each QUALITY_OPTIONS as option (option.value)}
                <button
                  type="button"
                  class="dlm-segment"
                  class:active={quality === option.value}
                  aria-pressed={quality === option.value}
                  onclick={() => void pickQuality(option.value)}
                >
                  <span>{option.short}</span>
                  <small>{option.detail}</small>
                </button>
              {/each}
            </div>
          {/if}
        </div>
      {/if}
      <div class="dlm-control-block dlm-filters-block">
        <span class="dlm-control-label">Show</span>
        {#if fluidTheme}
          <FluidGlassTabs
            ariaLabel="Filter tracks"
            value={filter}
            options={filterOptions.map((option) => ({
              value: option.id,
              label: `${option.label} ${option.count}`,
            }))}
            onChange={(value) => { filter = value as FilterId; }}
          />
        {:else}
          <div class="dlm-filters" role="tablist" aria-label="Filter tracks">
            {#each filterOptions as option (option.id)}
              <button
                type="button"
                role="tab"
                class="dlm-filter"
                class:active={filter === option.id}
                aria-selected={filter === option.id}
                onclick={() => { filter = option.id; }}
              >
                {option.label}
                <span class="dlm-filter-count">{option.count}</span>
              </button>
            {/each}
          </div>
        {/if}
      </div>
    </div>

    <div class="dlm-list-bar">
      <button
        type="button"
        class="dlm-select-all"
        class:disabled={missingRows.length === 0}
        disabled={missingRows.length === 0}
        onclick={toggleSelectAll}
      >
        <span class="dlm-check" class:on={allSelected} aria-hidden="true">
          {#if allSelected}<Icon name="check" size={12} />{/if}
        </span>
        {allSelected ? "Clear selection" : `Select all missing${missingRows.length ? ` (${missingRows.length})` : ""}`}
      </button>
      <span class="dlm-list-hint">
        {#if activeRows.length > 0}
          {activeRows.length} {activeRows.length === 1 ? "download" : "downloads"} in progress
        {:else}
          Pick songs with the check circles
        {/if}
      </span>
    </div>

    {#if localError}
      <div class="dlm-error" role="alert">
        <Icon name="info" size={15} />
        <span>{localError}</span>
      </div>
    {/if}

    <div class="dlm-list" role="list" aria-label="Playlist tracks">
      {#if loading && rows.length === 0}
        <div class="dlm-empty">
          <span class="dlm-spinner" aria-hidden="true"></span>
          <p>Loading downloads…</p>
        </div>
      {:else if rows.length === 0}
        <div class="dlm-empty">
          <span class="dlm-empty-icon"><Icon name="music" size={24} /></span>
          <p>This playlist has no tracks yet.</p>
        </div>
      {:else if filteredRows.length === 0}
        <div class="dlm-empty">
          <span class="dlm-empty-icon">
            <Icon
              name={filter === "offline" ? "download-done" : filter === "active" ? "download" : "check"}
              size={24}
            />
          </span>
          <p>
            {filter === "offline"
              ? "No offline tracks in this playlist yet."
              : filter === "active"
                ? "No downloads are running right now."
                : "Every track in this playlist is already offline."}
          </p>
          {#if filter !== "missing" && missingRows.length > 0}
            <button type="button" class="dlm-link-btn" onclick={() => { filter = "missing"; }}>
              Show {missingRows.length} missing
            </button>
          {/if}
        </div>
      {:else}
        {#each filteredRows as row (row.track.id + ":" + row.index)}
          {@const track = row.track}
          <div
            class="dlm-row"
            class:selected={selectedIds.includes(track.id)}
            class:offline={row.offline}
            class:active={row.active}
            class:failed={row.failed}
            role="listitem"
          >
            <button
              type="button"
              class="dlm-check hit"
              class:on={selectedIds.includes(track.id)}
              class:done={row.offline && !row.selectable}
              class:spinning={row.active}
              role="checkbox"
              aria-checked={row.selectable ? selectedIds.includes(track.id) : row.offline ? true : false}
              aria-label={
                row.isLocal
                  ? `${track.title} is stored on this device`
                  : row.upgrade
                    ? `${track.title} can be re-downloaded with video`
                    : row.offline
                      ? `${track.title} is available offline`
                      : row.active
                        ? `${track.title} is downloading`
                        : `Select ${track.title}`
              }
              disabled={!row.selectable}
              onclick={() => toggleSelect(track.id)}
            >
              {#if row.offline && !row.selectable}
                <Icon name="check" size={12} />
              {:else if row.active}
                <span class="dlm-mini-spin" aria-hidden="true"></span>
              {:else if selectedIds.includes(track.id)}
                <Icon name="check" size={12} />
              {/if}
            </button>

            <span class="dlm-art" aria-hidden="true">
              {#if track.thumbnail}
                <img src={track.thumbnail} alt="" draggable="false" loading="lazy" />
              {:else}
                <Icon name="music" size={17} />
              {/if}
            </span>

            <div class="dlm-main">
              <div class="dlm-title-line">
                <span class="dlm-title">{track.title}</span>
                {#if row.audioOnly}
                  <span class="dlm-chip muted"><Icon name="music" size={10} /> Audio only</span>
                {:else if row.offline && !row.isLocal}
                  <span class="dlm-chip done"><Icon name="download-done" size={10} /> Offline</span>
                {:else if row.isLocal}
                  <span class="dlm-chip done">On device</span>
                {:else if row.failed}
                  <span class="dlm-chip error">Failed</span>
                {:else if row.cancelled}
                  <span class="dlm-chip muted">Cancelled</span>
                {/if}
              </div>
              <div class="dlm-meta-line">
                <span class="dlm-artist">{track.artist}</span>
                <span class="dlm-dot" aria-hidden="true">·</span>
                <span class="dlm-duration">{formatTime(track.duration_ms)}</span>
                {#if row.entry?.quality && (row.offline || row.active) && !row.isLocal}
                  <span class="dlm-dot" aria-hidden="true">·</span>
                  <span class="dlm-quality">{row.entry.quality.replace(/\s*\(.*\)/, "")}</span>
                {/if}
              </div>
              {#if row.active}
                <div class="dlm-progress-wrap">
                  <div
                    class="dlm-progress"
                    role="progressbar"
                    aria-label={`${track.title} download progress`}
                    aria-valuemin="0"
                    aria-valuemax="100"
                    aria-valuenow={Math.round(row.percent)}
                  >
                    <span class="dlm-progress-fill" style="width:{Math.max(row.percent, 3)}%"></span>
                  </div>
                  <span class="dlm-progress-text">
                    {row.status === "queued"
                      ? "Waiting…"
                      : row.total > 0
                        ? `${formatBytes(row.downloaded)} / ${formatBytes(row.total)}`
                        : "Starting…"}
                  </span>
                </div>
              {:else if row.failed}
                <p class="dlm-row-error" title={row.entry?.error ?? ""}>
                  {row.entry?.error || "Download failed. Try again."}
                </p>
              {/if}
            </div>

            <span class="dlm-duration end">{formatTime(track.duration_ms)}</span>

            <div class="dlm-row-actions">
              {#if row.status === "failed" || row.status === "cancelled"}
                <button
                  type="button"
                  class="dlm-icon-btn"
                  aria-label={`Download ${track.title} again`}
                  title="Download again"
                  disabled={rowBusy === track.id}
                  onclick={() => void retryRow(track)}
                >
                  <Icon name="download" size={16} />
                </button>
                <button
                  type="button"
                  class="dlm-icon-btn danger"
                  aria-label={`Remove ${track.title} from download list`}
                  title="Remove from list"
                  disabled={rowBusy === track.id}
                  onclick={() => void removeRow(track)}
                >
                  <Icon name="trash" size={16} />
                </button>
              {/if}
              {#if row.active}
                <button
                  type="button"
                  class="dlm-icon-btn"
                  aria-label={`Cancel download of ${track.title}`}
                  title="Cancel download"
                  disabled={rowBusy === track.id}
                  onclick={() => void cancelRow(track)}
                >
                  <Icon name="close" size={16} />
                </button>
              {/if}
              {#if row.status === "completed"}
                <button
                  type="button"
                  class="dlm-icon-btn danger"
                  aria-label={`Remove offline download of ${track.title}`}
                  title="Remove download"
                  disabled={rowBusy === track.id}
                  onclick={() => void removeRow(track)}
                >
                  <Icon name="trash" size={16} />
                </button>
              {/if}
              {#if row.selectable && row.failed === false && row.cancelled === false}
                <button
                  type="button"
                  class="dlm-icon-btn"
                  aria-label={row.upgrade ? `Download ${track.title} with video` : `Download ${track.title}`}
                  title={row.upgrade ? "Download with video" : "Download now"}
                  disabled={rowBusy === track.id}
                  onclick={() => void retryRow(track)}
                >
                  <Icon name="download" size={16} />
                </button>
              {/if}
            </div>
          </div>
        {/each}
      {/if}
    </div>

    <footer class="dlm-footer">
      <div class="dlm-footer-copy">
        {#if selectedCount > 0}
          <strong>{selectedCount} selected</strong>
          {#if !videoOnly}
            <span>Estimated ~{formatBytes(estimatedBytes)} at {quality.replace(/\s*\(.*\)/, "").toLowerCase()} quality</span>
          {/if}
        {:else}
          <strong>Offline listening</strong>
          <span>Pick songs above, or use “Select all missing”.</span>
        {/if}
      </div>
      <div class="dlm-footer-actions">
        <button type="button" class="dlm-btn ghost" onclick={onclose}>Done</button>
        <button
          type="button"
          class="dlm-btn primary"
          disabled={busy || selectedCount === 0}
          onclick={() => void queueSelected()}
        >
          {#if busy}
            <span class="dlm-mini-spin dark" aria-hidden="true"></span>
            Queueing…
          {:else}
            <Icon name="download" size={16} />
            Download {selectedCount > 0 ? `${selectedCount} ${selectedCount === 1 ? "track" : "tracks"}` : "selected"}
          {/if}
        </button>
      </div>
    </footer>
  </div>
</div>

<style>
  .dlm-backdrop {
    position: fixed;
    inset: 0;
    z-index: 1400;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 20px;
    background: var(--scrim);
    backdrop-filter: blur(calc(18px * var(--bg-blur-scale, 1))) saturate(120%);
    -webkit-backdrop-filter: blur(calc(18px * var(--bg-blur-scale, 1))) saturate(120%);
    animation: dlmFade 180ms ease-out both;
    -webkit-tap-highlight-color: transparent;
  }

  .dlm-panel {
    position: relative;
    width: min(800px, 100%);
    max-height: min(86dvh, 820px);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    border-radius: 28px;
    border: 1px solid var(--chrome-fill-stronger);
    background: var(--popover-gradient);
    box-shadow:
      0 34px 90px rgba(0, 0, 0, 0.72),
      0 2px 0 var(--chrome-fill) inset,
      0 0 0 1px rgba(0, 0, 0, 0.4);
    color: var(--text, #f2f2ee);
    animation: dlmIn 280ms cubic-bezier(0.16, 1, 0.3, 1) both;
    outline: none;
  }

  .dlm-header {
    position: relative;
    flex-shrink: 0;
    padding: 20px 22px 16px;
    overflow: hidden;
    border-bottom: 1px solid var(--chrome-fill);
    background: linear-gradient(180deg, var(--chrome-fill), var(--chrome-fill-soft));
  }

  .dlm-head-glow {
    position: absolute;
    top: -110px;
    right: -60px;
    width: 280px;
    height: 220px;
    border-radius: 50%;
    background: radial-gradient(circle, var(--chrome-fill-stronger), transparent 68%);
    pointer-events: none;
  }

  .dlm-head-main {
    position: relative;
    display: flex;
    align-items: center;
    gap: 13px;
  }

  .dlm-mark {
    width: 48px;
    height: 48px;
    flex-shrink: 0;
    display: grid;
    place-items: center;
    border-radius: 16px;
    background: linear-gradient(145deg, var(--chrome-border-strong), var(--chrome-fill));
    border: 1px solid var(--chrome-fill-stronger);
    box-shadow: 0 10px 24px rgba(0, 0, 0, 0.35), inset 0 1px 0 var(--chrome-fill-stronger);
    color: var(--text, #f2f2ee);
  }

  .dlm-head-copy {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .dlm-eyebrow {
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: var(--ink-muted);
  }

  .dlm-head-copy h2 {
    margin: 0;
    font-size: 22px;
    font-weight: 800;
    letter-spacing: -0.4px;
    line-height: 1.12;
  }

  .dlm-subtitle {
    margin: 1px 0 0;
    font-size: 12.5px;
    color: var(--ink-soft);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .dlm-close {
    width: 40px;
    height: 40px;
    flex-shrink: 0;
    display: grid;
    place-items: center;
    border-radius: 50%;
    border: 1px solid var(--chrome-fill-strong);
    background: var(--chrome-fill);
    color: var(--text, #f2f2ee);
    cursor: pointer;
    transition: background-color 140ms ease, transform 120ms ease;
  }

  .dlm-close:hover {
    background: var(--chrome-fill-stronger);
  }

  .dlm-close:active {
    transform: scale(0.92);
  }

  .dlm-stats {
    position: relative;
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 7px;
    margin-top: 14px;
  }

  .dlm-stat {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    min-height: 26px;
    padding: 0 10px;
    border-radius: 999px;
    border: 1px solid var(--chrome-fill-strong);
    background: var(--chrome-fill);
    font-size: 11.5px;
    font-weight: 600;
    color: var(--ink-bright);
    font-variant-numeric: tabular-nums;
  }

  .dlm-stat strong {
    color: var(--text, #f2f2ee);
    font-weight: 800;
  }

  .dlm-stat.accent {
    color: var(--text, #f2f2ee);
    background: var(--chrome-fill-stronger);
  }

  .dlm-pulse {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--text, #f2f2ee);
    box-shadow: 0 0 0 0 var(--chrome-border-strong);
    animation: dlmPulse 1.4s ease-out infinite;
  }

  .dlm-controls {
    flex-shrink: 0;
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 14px 18px;
    padding: 14px 22px 12px;
    border-bottom: 1px solid var(--chrome-fill);
  }

  .dlm-control-block {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
  }

  .dlm-note {
    flex-basis: 100%;
    display: flex;
    align-items: center;
    gap: 7px;
    padding: 8px 11px;
    border-radius: 12px;
    border: 1px solid var(--chrome-fill-strong);
    background: var(--chrome-fill);
    color: var(--ink-soft);
    font-size: 12px;
    font-weight: 600;
  }

  .dlm-control-label {
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--ink-muted);
  }

  .dlm-segmented,
  .dlm-filters {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    padding: 3px;
    border-radius: 14px;
    background: var(--chrome-fill-soft);
    border: 1px solid var(--chrome-fill);
  }

  .dlm-segment {
    display: inline-flex;
    align-items: baseline;
    gap: 5px;
    height: 34px;
    padding: 0 12px;
    border: none;
    border-radius: 11px;
    background: transparent;
    color: var(--ink-soft);
    font: inherit;
    font-size: 12.5px;
    font-weight: 700;
    cursor: pointer;
    transition: background-color 140ms ease, color 140ms ease;
  }

  .dlm-segment small {
    font-size: 10px;
    font-weight: 600;
    opacity: 0.62;
  }

  .dlm-segment:hover {
    color: var(--text, #f2f2ee);
  }

  .dlm-segment.active {
    background: var(--accent, #f2f2ee);
    color: var(--on-accent, #0a0a0a);
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.35);
  }

  .dlm-segment.active small {
    opacity: 0.7;
  }

  .dlm-filter {
    display: inline-flex;
    align-items: center;
    gap: 5px;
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
    transition: background-color 140ms ease, color 140ms ease;
  }

  .dlm-filter:hover {
    color: var(--text, #f2f2ee);
  }

  .dlm-filter.active {
    background: var(--chrome-fill-stronger);
    color: var(--text, #f2f2ee);
  }

  .dlm-filter-count {
    display: inline-grid;
    place-items: center;
    min-width: 17px;
    height: 17px;
    padding: 0 4px;
    border-radius: 999px;
    background: var(--chrome-fill-strong);
    font-size: 10px;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }

  .dlm-filter.active .dlm-filter-count {
    background: var(--chrome-fill-stronger);
  }

  .dlm-list-bar {
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 9px 22px;
    border-bottom: 1px solid var(--chrome-fill);
    background: var(--chrome-fill-soft);
  }

  .dlm-select-all {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 5px 8px;
    margin-left: -8px;
    border: none;
    border-radius: 10px;
    background: transparent;
    color: var(--text, #f2f2ee);
    font: inherit;
    font-size: 12.5px;
    font-weight: 700;
    cursor: pointer;
  }

  .dlm-select-all:hover {
    background: var(--chrome-fill);
  }

  .dlm-select-all.disabled {
    opacity: 0.45;
    cursor: default;
  }

  .dlm-check {
    width: 20px;
    height: 20px;
    flex-shrink: 0;
    display: inline-grid;
    place-items: center;
    border-radius: 7px;
    border: 1.5px solid var(--chrome-border-strong);
    background: transparent;
    color: var(--on-accent, #0a0a0a);
    transition: background-color 140ms ease, border-color 140ms ease, transform 120ms ease;
  }

  .dlm-check.on {
    background: var(--accent, #f2f2ee);
    border-color: var(--accent, #f2f2ee);
  }

  .dlm-list-hint {
    font-size: 11.5px;
    color: var(--ink-muted);
    white-space: nowrap;
  }

  .dlm-error {
    flex-shrink: 0;
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 10px 22px 0;
    padding: 9px 12px;
    border-radius: 12px;
    border: 1px solid rgba(255, 69, 58, 0.28);
    background: rgba(255, 69, 58, 0.11);
    color: var(--danger-text);
    font-size: 12.5px;
    font-weight: 600;
  }

  .dlm-list {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 8px 10px 10px;
    scrollbar-width: thin;
    scrollbar-color: var(--chrome-border-strong) transparent;
  }

  .dlm-list::-webkit-scrollbar {
    width: 8px;
  }

  .dlm-list::-webkit-scrollbar-thumb {
    border-radius: 999px;
    background: var(--chrome-fill-stronger);
  }

  .dlm-row {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 62px;
    padding: 8px 12px;
    border-radius: 15px;
    border: 1px solid transparent;
    transition: background-color 140ms ease, border-color 140ms ease;
  }

  .dlm-row + .dlm-row {
    margin-top: 2px;
  }

  .dlm-row:hover {
    background: var(--chrome-fill-soft);
  }

  .dlm-row.selected {
    background: var(--chrome-fill);
    border-color: var(--chrome-fill-strong);
  }

  .dlm-row.active {
    background: var(--chrome-fill);
  }

  .dlm-row.failed {
    background: rgba(255, 69, 58, 0.055);
  }

  .dlm-check.hit {
    padding: 0;
    cursor: pointer;
  }

  .dlm-check.hit:hover:not(:disabled) {
    border-color: var(--chrome-border-strong);
    transform: scale(1.05);
  }

  .dlm-check.hit:disabled {
    cursor: default;
  }

  .dlm-check.hit.done {
    background: var(--chrome-fill-stronger);
    border-color: var(--chrome-border-strong);
    color: var(--text, #f2f2ee);
  }

  .dlm-check.hit.spinning {
    border-color: var(--chrome-border-strong);
  }

  .dlm-mini-spin {
    width: 11px;
    height: 11px;
    border-radius: 50%;
    border: 1.6px solid var(--chrome-border-strong);
    border-top-color: var(--text, #f2f2ee);
    animation: dlmSpin 0.75s linear infinite;
  }

  .dlm-mini-spin.dark {
    border-color: var(--on-accent-fill);
    border-top-color: var(--on-accent, #0a0a0a);
  }

  .dlm-art {
    width: 44px;
    height: 44px;
    flex-shrink: 0;
    border-radius: 11px;
    overflow: hidden;
    display: grid;
    place-items: center;
    background: var(--art-bg);
    color: var(--text-2, #8c8c87);
    box-shadow: 0 5px 12px rgba(0, 0, 0, 0.35);
  }

  .dlm-art img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .dlm-main {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .dlm-title-line {
    display: flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
  }

  .dlm-title {
    font-size: 14.5px;
    font-weight: 700;
    line-height: 1.18;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .dlm-chip {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    flex-shrink: 0;
    height: 19px;
    padding: 0 7px;
    border-radius: 999px;
    font-size: 10px;
    font-weight: 800;
    letter-spacing: 0.01em;
  }

  .dlm-chip.done {
    background: var(--chrome-fill-stronger);
    color: var(--text, #f2f2ee);
  }

  .dlm-chip.error {
    background: rgba(255, 69, 58, 0.16);
    color: var(--danger-text);
  }

  .dlm-chip.muted {
    background: var(--chrome-fill-strong);
    color: var(--ink-soft);
  }

  .dlm-meta-line {
    display: flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
    font-size: 12px;
    color: var(--ink-muted);
    white-space: nowrap;
    overflow: hidden;
  }

  .dlm-artist {
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .dlm-dot {
    opacity: 0.5;
  }

  .dlm-duration {
    font-variant-numeric: tabular-nums;
  }

  .dlm-duration.end {
    flex-shrink: 0;
    font-size: 12px;
    color: var(--ink-muted);
  }

  .dlm-quality {
    font-weight: 600;
    color: var(--ink-soft);
  }

  .dlm-progress-wrap {
    display: flex;
    align-items: center;
    gap: 9px;
    margin-top: 3px;
  }

  .dlm-progress {
    position: relative;
    flex: 1;
    height: 5px;
    border-radius: 999px;
    background: var(--chrome-fill-strong);
    overflow: hidden;
  }

  .dlm-progress-fill {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: linear-gradient(90deg, var(--ink-soft), var(--accent));
    transition: width 180ms linear;
  }

  .dlm-progress-text {
    flex-shrink: 0;
    font-size: 10.5px;
    font-weight: 600;
    color: var(--ink-soft);
    font-variant-numeric: tabular-nums;
  }

  .dlm-row-error {
    margin: 2px 0 0;
    font-size: 11px;
    color: var(--danger-text);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .dlm-row-actions {
    display: flex;
    align-items: center;
    gap: 2px;
    flex-shrink: 0;
    min-width: 32px;
    justify-content: flex-end;
  }

  .dlm-icon-btn {
    width: 34px;
    height: 34px;
    display: grid;
    place-items: center;
    border: none;
    border-radius: 50%;
    background: transparent;
    color: var(--ink-soft);
    cursor: pointer;
    transition: background-color 140ms ease, color 140ms ease, transform 120ms ease;
  }

  .dlm-icon-btn:hover:not(:disabled) {
    background: var(--chrome-fill-strong);
    color: var(--text, #f2f2ee);
  }

  .dlm-icon-btn.danger:hover:not(:disabled) {
    background: rgba(255, 69, 58, 0.13);
    color: var(--danger-text);
  }

  .dlm-icon-btn:active:not(:disabled) {
    transform: scale(0.9);
  }

  .dlm-icon-btn:disabled {
    opacity: 0.35;
    cursor: default;
  }

  .dlm-empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 10px;
    padding: 46px 24px;
    text-align: center;
    color: var(--ink-soft);
    font-size: 13px;
  }

  .dlm-empty p {
    margin: 0;
  }

  .dlm-empty-icon {
    width: 54px;
    height: 54px;
    display: grid;
    place-items: center;
    border-radius: 18px;
    background: var(--chrome-fill);
    border: 1px solid var(--chrome-fill);
    color: var(--ink-soft);
  }

  .dlm-link-btn {
    padding: 7px 12px;
    border: none;
    border-radius: 999px;
    background: var(--chrome-fill-strong);
    color: var(--text, #f2f2ee);
    font: inherit;
    font-size: 12px;
    font-weight: 700;
    cursor: pointer;
  }

  .dlm-link-btn:hover {
    background: var(--chrome-fill-stronger);
  }

  .dlm-spinner {
    width: 24px;
    height: 24px;
    border-radius: 50%;
    border: 2px solid var(--chrome-fill-stronger);
    border-top-color: var(--text, #f2f2ee);
    animation: dlmSpin 0.8s linear infinite;
  }

  .dlm-footer {
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
    padding: 14px 22px calc(14px + env(safe-area-inset-bottom, 0px));
    border-top: 1px solid var(--chrome-fill);
    background: var(--scrim);
    backdrop-filter: blur(calc(18px * var(--bg-blur-scale, 1)));
    -webkit-backdrop-filter: blur(calc(18px * var(--bg-blur-scale, 1)));
  }

  .dlm-footer-copy {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .dlm-footer-copy strong {
    font-size: 12.5px;
    font-weight: 750;
  }

  .dlm-footer-copy span {
    font-size: 11.5px;
    color: var(--ink-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .dlm-footer-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
  }

  .dlm-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 7px;
    min-height: 42px;
    padding: 0 17px;
    border-radius: 14px;
    border: 1px solid var(--chrome-fill-strong);
    background: var(--chrome-fill);
    color: var(--text, #f2f2ee);
    font: inherit;
    font-size: 13px;
    font-weight: 750;
    cursor: pointer;
    transition: background-color 140ms ease, transform 120ms ease;
  }

  .dlm-btn:hover:not(:disabled) {
    background: var(--chrome-fill-stronger);
  }

  .dlm-btn:active:not(:disabled) {
    transform: scale(0.96);
  }

  .dlm-btn.primary {
    border-color: transparent;
    background: var(--accent, #f2f2ee);
    color: var(--on-accent, #0a0a0a);
    box-shadow: 0 10px 24px rgba(0, 0, 0, 0.42);
  }

  .dlm-btn.primary:hover:not(:disabled) {
    background: var(--accent);
  }

  .dlm-btn:disabled {
    opacity: 0.42;
    cursor: default;
  }

  .dlm-btn.ghost {
    background: transparent;
  }

  .dlm-backdrop button:focus-visible {
    outline: 2px solid var(--chrome-border-strong);
    outline-offset: 2px;
  }

  /* Portrait: bottom sheet */
  @media (max-width: 640px) {
    .dlm-backdrop:not(.landscape) {
      align-items: flex-end;
      padding: 0;
    }

    .dlm-panel:not(.landscape) {
      width: 100%;
      max-height: 92dvh;
      border-radius: 26px 26px 0 0;
      border-bottom: none;
      animation: dlmSheetIn 300ms cubic-bezier(0.16, 1, 0.3, 1) both;
    }

    .dlm-panel:not(.landscape) .dlm-header {
      padding: 18px 16px 14px;
    }

    .dlm-panel:not(.landscape) .dlm-controls {
      padding: 12px 16px 10px;
      gap: 12px;
    }

    .dlm-panel:not(.landscape) .dlm-filters-block {
      width: 100%;
      overflow-x: auto;
      scrollbar-width: none;
    }

    .dlm-panel:not(.landscape) .dlm-filters-block::-webkit-scrollbar {
      display: none;
    }

    .dlm-panel:not(.landscape) .dlm-segmented,
    .dlm-panel:not(.landscape) .dlm-filters {
      width: max-content;
      max-width: 100%;
    }

    .dlm-panel:not(.landscape) .dlm-list-bar {
      padding: 8px 16px;
    }

    .dlm-panel:not(.landscape) .dlm-list {
      padding: 6px 8px 8px;
    }

    .dlm-panel:not(.landscape) .dlm-row {
      padding: 8px 9px;
      gap: 8px;
    }

    .dlm-panel:not(.landscape) .dlm-art {
      width: 40px;
      height: 40px;
    }

    .dlm-panel:not(.landscape) .dlm-duration.end {
      display: none;
    }

    .dlm-panel:not(.landscape) .dlm-footer {
      padding: 12px 16px calc(12px + env(safe-area-inset-bottom, 0px));
      flex-direction: column;
      align-items: stretch;
      gap: 10px;
    }

    .dlm-panel:not(.landscape) .dlm-footer-actions {
      width: 100%;
    }

    .dlm-panel:not(.landscape) .dlm-btn.primary {
      flex: 1;
    }
  }

  @media (max-width: 400px) {
    .dlm-segment {
      padding: 0 9px;
    }

    .dlm-segment small {
      display: none;
    }

    .dlm-list-hint {
      display: none;
    }

    .dlm-stats {
      gap: 5px;
    }

    .dlm-stat {
      font-size: 10.5px;
      padding: 0 8px;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .dlm-backdrop,
    .dlm-panel,
    .dlm-pulse,
    .dlm-mini-spin,
    .dlm-spinner {
      animation: none !important;
    }

    .dlm-progress-fill {
      transition: none;
    }
  }

  :global([data-reduced-motion="on"]) .dlm-backdrop,
  :global([data-reduced-motion="on"]) .dlm-panel,
  :global([data-reduced-motion="on"]) .dlm-pulse,
  :global([data-reduced-motion="on"]) .dlm-mini-spin {
    animation: none !important;
  }

  @keyframes dlmFade {
    from {
      opacity: 0;
    }
    to {
      opacity: 1;
    }
  }

  @keyframes dlmIn {
    from {
      opacity: 0;
      transform: translateY(14px) scale(0.97);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }

  @keyframes dlmSheetIn {
    from {
      opacity: 0;
      transform: translateY(48px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  @keyframes dlmSpin {
    to {
      transform: rotate(360deg);
    }
  }

  @keyframes dlmPulse {
    0% {
      box-shadow: 0 0 0 0 var(--chrome-border-strong);
    }
    70% {
      box-shadow: 0 0 0 6px var(--chrome-fill-strong);
    }
    100% {
      box-shadow: 0 0 0 0 var(--chrome-fill-strong);
    }
  }</style>
