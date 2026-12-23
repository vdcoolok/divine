<script lang="ts">
  import { onMount } from "svelte";
  import Icon from "./Icon.svelte";
  import { rememberPlaylist } from "../cache.ts";
  import {
    addTracksToPlaylist,
    createPlaylist,
    getPlaylists,
    shufflePlaylist,
    type DivinePlaylist,
    type DivineTrack,
    type DownloadEntry,
    type DownloadStatus,
    type PlaylistOrderMode,
  } from "../api.ts";
  import {
    downloadState,
    refreshDownloads,
    queueTracks,
    cancelTrackDownload,
    pauseTrackDownload,
    resumeTrackDownload,
    removeTrackDownload,
  } from "../downloads.svelte.ts";
  import { settingsStore, loadSettings, saveSetting } from "../settings.svelte.ts";
  import { playNow } from "../player.ts";
  import { playMiniLanding } from "../miniLanding.ts";

  let {
    artistName = "Artist",
    tracks = [],
    onclose = () => {},
    ontoast = (_message: string) => {},
    onOpenPlaylist = (_playlistId: string) => {},
  }: {
    artistName?: string;
    tracks?: DivineTrack[];
    onclose?: () => void;
    ontoast?: (message: string) => void;
    onOpenPlaylist?: (playlistId: string) => void;
  } = $props();

  type FilterId = "all" | "missing" | "offline" | "active" | "failed";
  type SortId = "default" | "title" | "artist" | "album" | "duration" | "shuffle";

  const LOSSLESS_QUALITY = "Lossless (FLAC)";
  const HIGH_QUALITY = "High (320kbps)";
  const QUALITY_OPTIONS = [
    { value: "Lossless (FLAC)", short: "Lossless", detail: "FLAC" },
    { value: "High (320kbps)", short: "High", detail: "320 kbps" },
    { value: "Medium (160kbps)", short: "Medium", detail: "160 kbps" },
    { value: "Low (96kbps)", short: "Low", detail: "96 kbps" },
  ] as const;

  const ORDER_OPTIONS: { value: PlaylistOrderMode; label: string }[] = [
    { value: "keep", label: "Keep order" },
    { value: "shuffle", label: "Shuffle" },
    { value: "smart", label: "Smart shuffle" },
    { value: "artist", label: "Artist" },
    { value: "title", label: "Title" },
    { value: "album", label: "Album" },
    { value: "duration", label: "Duration" },
  ];

  const SORT_OPTIONS: { value: SortId; label: string }[] = [
    { value: "default", label: "Artist order" },
    { value: "title", label: "Title A-Z" },
    { value: "artist", label: "Artist A-Z" },
    { value: "album", label: "Album A-Z" },
    { value: "duration", label: "Duration" },
    { value: "shuffle", label: "Shuffle order" },
  ];

  function normalizeQuality(value: string | null | undefined, fallback = HIGH_QUALITY): string {
    return QUALITY_OPTIONS.some((option) => option.value === value) ? (value as string) : fallback;
  }

  let quality = $state(
    normalizeQuality(settingsStore.value?.download_quality, HIGH_QUALITY),
  );
  let qualityTouched = $state(false);
  let filter = $state<FilterId>("all");
  let albumFilter = $state("all");
  let sortMode = $state<SortId>("default");
  let shuffleRank = $state(new Map<string, number>());
  let selectedIds = $state<string[]>([]);
  let selectionInitialized = false;
  let busy = $state(false);
  let rowBusy = $state("");
  let error = $state("");
  let playlistTab = $state<"new" | "existing">("new");
  let newPlaylistName = $state("");
  let newOrder = $state<PlaylistOrderMode>("keep");
  let existingPlaylistId = $state("");
  let playlists = $state<DivinePlaylist[]>([]);
  let playlistsLoading = $state(false);
  let panelEl = $state<HTMLElement | undefined>();
  let closeBtn = $state<HTMLButtonElement | undefined>();

  const hasMonochrome = $derived(tracks.some((track) => track.source === "monochrome"));
  const loading = $derived(downloadState.loading && downloadState.entries.length === 0);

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
      const paused = status === "paused";
      const selectable = !isLocal && !offline && !active;
      const downloaded = progress?.downloaded ?? entry?.downloaded ?? 0;
      const total = progress?.total ?? entry?.total ?? 0;
      const percent =
        status === "completed" ? 100 : total > 0 ? Math.max(0, Math.min(100, (downloaded / total) * 100)) : 0;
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
        paused,
        selectable,
        downloaded,
        total,
        percent,
      };
    }),
  );

  const albums = $derived.by(() => {
    const counts = new Map<string, number>();
    for (const row of rows) {
      const album = row.track.album.trim();
      if (!album) continue;
      counts.set(album, (counts.get(album) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([name, count]) => ({ name, count }));
  });

  const offlineRows = $derived(rows.filter((row) => row.offline));
  const activeRows = $derived(rows.filter((row) => row.active));
  const missingRows = $derived(rows.filter((row) => row.selectable));
  const failedRows = $derived(rows.filter((row) => row.failed || row.cancelled));

  const counts = $derived({
    all: rows.length,
    missing: missingRows.length,
    offline: offlineRows.length,
    active: activeRows.length,
    failed: failedRows.length,
  });

  const filterOptions = $derived<{ id: FilterId; label: string; count: number }[]>([
    { id: "all", label: "All", count: counts.all },
    { id: "missing", label: "Missing", count: counts.missing },
    { id: "offline", label: "Offline", count: counts.offline },
    { id: "active", label: "Active", count: counts.active },
    { id: "failed", label: "Failed", count: counts.failed },
  ]);

  function shuffleRows<T>(list: T[]): T[] {
    const out = list.slice();
    for (let i = out.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  }

  function refreshShuffleRank() {
    const ids = shuffleRows(rows.map((row) => row.track.id));
    const next = new Map<string, number>();
    ids.forEach((id, index) => next.set(id, index));
    shuffleRank = next;
  }

  const filteredRows = $derived.by(() => {
    let list = rows.slice();
    if (filter === "missing") list = list.filter((row) => row.selectable);
    else if (filter === "offline") list = list.filter((row) => row.offline);
    else if (filter === "active") list = list.filter((row) => row.active);
    else if (filter === "failed") list = list.filter((row) => row.failed || row.cancelled);

    if (albumFilter !== "all") {
      list = list.filter((row) => row.track.album.trim() === albumFilter);
    }

    if (sortMode === "title") {
      list.sort((a, b) => a.track.title.localeCompare(b.track.title) || a.index - b.index);
    } else if (sortMode === "artist") {
      list.sort(
        (a, b) =>
          a.track.artist.localeCompare(b.track.artist) ||
          a.track.title.localeCompare(b.track.title) ||
          a.index - b.index,
      );
    } else if (sortMode === "album") {
      list.sort(
        (a, b) =>
          a.track.album.localeCompare(b.track.album) ||
          a.track.title.localeCompare(b.track.title) ||
          a.index - b.index,
      );
    } else if (sortMode === "duration") {
      list.sort((a, b) => (a.track.duration_ms || 0) - (b.track.duration_ms || 0) || a.index - b.index);
    } else if (sortMode === "shuffle") {
      if (shuffleRank.size === 0) {
        list.sort(() => Math.random() - 0.5);
      } else {
        list.sort(
          (a, b) =>
            (shuffleRank.get(a.track.id) ?? 0) - (shuffleRank.get(b.track.id) ?? 0) || a.index - b.index,
        );
      }
    }
    return list;
  });

  const visibleIds = $derived(filteredRows.map((row) => row.track.id));
  const visibleSelectedCount = $derived(
    visibleIds.filter((id) => selectedIds.includes(id)).length,
  );
  const allVisibleSelected = $derived(
    visibleIds.length > 0 && visibleSelectedCount === visibleIds.length,
  );
  const selectedRows = $derived.by(() => {
    const visible = filteredRows.filter((row) => selectedIds.includes(row.track.id));
    const visibleSet = new Set(visible.map((row) => row.track.id));
    const rest = rows.filter(
      (row) => selectedIds.includes(row.track.id) && !visibleSet.has(row.track.id),
    );
    return [...visible, ...rest];
  });
  const selectedTracks = $derived(selectedRows.map((row) => row.track));
  const selectedCount = $derived(selectedTracks.length);
  const downloadableSelected = $derived(selectedRows.filter((row) => row.selectable));
  const downloadBusy = $derived(rowBusy === "__all__" || rowBusy === "__selected__");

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
    const ms = downloadableSelected.reduce((sum, row) => sum + (row.track.duration_ms || 0), 0);
    return Math.round((ms / 1000) * (bitsPerSecond / 8));
  });

  onMount(() => {
    if (!newPlaylistName) newPlaylistName = `${artistName} Offline`;
    void refreshDownloads().catch(() => {});
    void loadSettings().catch(() => {});
    void loadPlaylists();
    closeBtn?.focus();
  });

  $effect(() => {
    if (!selectionInitialized && tracks.length > 0) {
      selectedIds = tracks.map((track) => track.id);
      selectionInitialized = true;
    }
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
    const alive = new Set(tracks.map((track) => track.id));
    if (selectedIds.some((id) => !alive.has(id))) {
      selectedIds = selectedIds.filter((id) => alive.has(id));
    }
  });

  async function loadPlaylists() {
    playlistsLoading = true;
    try {
      const list = await getPlaylists();
      playlists = (list ?? []).filter((playlist) => !playlist.archived);
      if (!playlists.some((playlist) => playlist.id === existingPlaylistId)) {
        existingPlaylistId = playlists[0]?.id ?? "";
      }
    } catch {
      playlists = [];
    } finally {
      playlistsLoading = false;
    }
  }

  function errorMessage(e: unknown, fallback: string): string {
    if (typeof e === "string" && e.trim()) return e;
    if (e && typeof e === "object" && "message" in e) {
      const message = (e as { message?: unknown }).message;
      if (typeof message === "string" && message.trim()) return message;
    }
    return fallback;
  }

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

  function selectionCleanup() {
    const alive = new Set(tracks.map((track) => track.id));
    if (selectedIds.some((id) => !alive.has(id))) {
      selectedIds = selectedIds.filter((id) => alive.has(id));
    }
  }

  function toggleSelect(id: string) {
    selectionCleanup();
    selectedIds = selectedIds.includes(id)
      ? selectedIds.filter((item) => item !== id)
      : [...selectedIds, id];
  }

  function toggleSelectAllVisible() {
    selectionCleanup();
    if (allVisibleSelected) {
      const visible = new Set(visibleIds);
      selectedIds = selectedIds.filter((id) => !visible.has(id));
      return;
    }
    selectedIds = Array.from(new Set([...selectedIds, ...visibleIds]));
  }

  function clearSelection() {
    selectedIds = [];
  }

  function selectAllTracks() {
    selectedIds = tracks.map((track) => track.id);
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

  function cycleShuffleView() {
    refreshShuffleRank();
    sortMode = "shuffle";
  }

  async function importAll() {
    if (downloadBusy || tracks.length === 0) return;
    rowBusy = "__all__";
    error = "";
    try {
      const queued = await queueTracks(tracks, quality);
      if (queued.length === 0) {
        error = "Every song is already downloading or offline.";
      } else {
        ontoast(`Queued ${queued.length} ${queued.length === 1 ? "song" : "songs"} for offline listening`);
      }
    } catch (e) {
      error = errorMessage(e, "Could not queue downloads.");
    } finally {
      rowBusy = "";
    }
  }

  async function downloadSelected() {
    if (downloadBusy || downloadableSelected.length === 0) return;
    rowBusy = "__selected__";
    error = "";
    try {
      const queued = await queueTracks(
        downloadableSelected.map((row) => row.track),
        quality,
      );
      if (queued.length === 0) {
        error = "Those songs are already downloading or offline.";
      } else {
        ontoast(`Queued ${queued.length} ${queued.length === 1 ? "song" : "songs"} for offline listening`);
      }
    } catch (e) {
      error = errorMessage(e, "Could not queue downloads.");
    } finally {
      rowBusy = "";
    }
  }

  async function retryRow(track: DivineTrack) {
    if (rowBusy) return;
    rowBusy = track.id;
    error = "";
    try {
      const queued = await queueTracks([track], quality);
      if (queued.length === 0) error = "That song is already downloading or offline.";
    } catch (e) {
      error = errorMessage(e, "Could not queue this song.");
    } finally {
      rowBusy = "";
    }
  }

  async function cancelRow(track: DivineTrack) {
    if (rowBusy) return;
    rowBusy = track.id;
    error = "";
    try {
      await cancelTrackDownload(track.id);
      ontoast("Download cancelled");
    } catch (e) {
      error = errorMessage(e, "Could not cancel this download.");
    } finally {
      rowBusy = "";
    }
  }

  async function togglePauseRow(row: (typeof rows)[number]) {
    if (rowBusy) return;
    rowBusy = row.track.id;
    error = "";
    try {
      if (row.paused) await resumeTrackDownload(row.track.id);
      else await pauseTrackDownload(row.track.id);
    } catch (e) {
      error = errorMessage(e, "Could not update this download.");
    } finally {
      rowBusy = "";
    }
  }

  async function removeRow(track: DivineTrack) {
    if (rowBusy) return;
    rowBusy = track.id;
    error = "";
    try {
      await removeTrackDownload(track.id);
      ontoast("Removed download");
    } catch (e) {
      error = errorMessage(e, "Could not remove this download.");
    } finally {
      rowBusy = "";
    }
  }

  function playTrack(track: DivineTrack, list: DivineTrack[], index: number, originEl?: Element | null) {
    const queue = list.length > 0 ? list : [track];
    const safeIndex = Math.max(0, Math.min(index, queue.length - 1));
    playNow(queue[safeIndex] ?? track, queue, safeIndex).catch((e) =>
      ontoast(errorMessage(e, "Could not play this song.")),
    );
    playMiniLanding({ sourceEl: originEl ?? null, thumbnail: track.thumbnail ?? null, color: track.color ?? null });
  }

  function playRow(row: (typeof rows)[number], originEl?: Element | null) {
    const queue = filteredRows.length > 0 ? filteredRows.map((item) => item.track) : [row.track];
    const index = Math.max(0, queue.findIndex((track) => track.id === row.track.id));
    playTrack(row.track, queue, index, originEl);
  }

  function playSelected() {
    if (selectedRows.length === 0) return;
    const queue = selectedRows.map((row) => row.track);
    playTrack(queue[0], queue, 0);
  }

  function playAll() {
    if (tracks.length === 0) return;
    playTrack(tracks[0], tracks, 0);
  }

  async function createPlaylistWithSelected() {
    if (busy) return;
    const name = newPlaylistName.trim();
    if (!name) {
      error = "Give the playlist a name.";
      return;
    }
    if (selectedTracks.length === 0) {
      error = "Select at least one song.";
      return;
    }
    busy = true;
    error = "";
    try {
      const created = await createPlaylist(name);
      const added = await addTracksToPlaylist(created.id, selectedTracks);
      const finalPlaylist = added.playlist ?? created;
      if (newOrder !== "keep") {
        try {
          await shufflePlaylist(created.id, newOrder);
        } catch {
          // The playlist still exists with the added song order.
        }
      }
      rememberPlaylist(finalPlaylist);
      ontoast(`Created "${name}" with ${selectedTracks.length} ${selectedTracks.length === 1 ? "song" : "songs"}`);
      onOpenPlaylist(finalPlaylist.id ?? created.id);
    } catch (e) {
      error = errorMessage(e, "Could not create the playlist.");
    } finally {
      busy = false;
    }
  }

  async function addToExistingPlaylist() {
    if (busy) return;
    if (!existingPlaylistId) {
      error = "Pick a playlist first.";
      return;
    }
    if (selectedTracks.length === 0) {
      error = "Select at least one song.";
      return;
    }
    const target = playlists.find((playlist) => playlist.id === existingPlaylistId);
    busy = true;
    error = "";
    try {
      const result = await addTracksToPlaylist(existingPlaylistId, selectedTracks);
      if (result.playlist) {
        playlists = playlists.map((playlist) =>
          playlist.id === result.playlist.id ? result.playlist : playlist,
        );
        rememberPlaylist(result.playlist);
      }
      const added = result.added_track_ids.length;
      ontoast(
        added > 0
          ? `Added ${added} ${added === 1 ? "song" : "songs"} to ${target?.name ?? "playlist"}`
          : `Those songs are already in ${target?.name ?? "that playlist"}`,
      );
      if (added > 0) selectedIds = [];
    } catch (e) {
      error = errorMessage(e, "Could not add songs to that playlist.");
    } finally {
      busy = false;
    }
  }

  function statusLabel(row: (typeof rows)[number]): string {
    if (row.isLocal) return "On device";
    if (row.status === "completed") return "Offline";
    if (row.status === "failed") return "Failed";
    if (row.status === "cancelled") return "Cancelled";
    if (row.status === "queued") return "Queued";
    if (row.status === "downloading") return "Downloading";
    if (row.status === "paused") return "Paused";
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
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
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
  class="osm-backdrop"
  role="presentation"
  onclick={(event) => {
    if (event.target === event.currentTarget) onclose();
  }}
>
  <div
    class="osm-panel"
    bind:this={panelEl}
    role="dialog"
    aria-modal="true"
    aria-labelledby="adm-title"
    tabindex="-1"
  >
    <header class="osm-header">
      <div class="osm-head-glow" aria-hidden="true"></div>
      <div class="osm-head-main">
        <span class="osm-mark" aria-hidden="true">
          <Icon name="cloud-download" size={22} />
        </span>
        <div class="osm-head-copy">
          <span class="osm-eyebrow">Artist download manager</span>
          <h2 id="adm-title">Download manager</h2>
          <p class="osm-subtitle">{artistName}</p>
        </div>
        <button
          bind:this={closeBtn}
          type="button"
          class="osm-close"
          aria-label="Close download manager"
          onclick={onclose}
        >
          <Icon name="close" size={18} />
        </button>
      </div>
      <div class="osm-stats" aria-label="Artist offline summary">
        <span class="osm-stat">
          <Icon name="download-done" size={13} />
          <strong>{offlineRows.length}</strong> of {rows.length} offline
        </span>
        {#if offlineBytes > 0}
          <span class="osm-stat">
            <Icon name="hard-drive" size={13} />
            {formatBytes(offlineBytes)}
          </span>
        {/if}
        {#if activeRows.length > 0}
          <span class="osm-stat accent">
            <span class="osm-pulse" aria-hidden="true"></span>
            {activeRows.length} active
          </span>
        {/if}
        {#if failedRows.length > 0}
          <span class="osm-stat">
            <Icon name="info" size={13} />
            {failedRows.length} failed
          </span>
        {/if}
      </div>
    </header>

    <div class="osm-controls">
      <div class="osm-control-block">
        <span class="osm-control-label">Quality</span>
        <div class="osm-quality-row" role="group" aria-label="Download quality">
          {#each QUALITY_OPTIONS as option (option.value)}
            <button
              type="button"
              class="osm-quality"
              class:active={quality === option.value}
              aria-pressed={quality === option.value}
              onclick={() => void pickQuality(option.value)}
            >
              <span>{option.short}</span>
              <small>{option.detail}</small>
            </button>
          {/each}
        </div>
      </div>
      <div class="osm-control-block">
        <span class="osm-control-label">Show</span>
        <div class="osm-quality-row" role="tablist" aria-label="Filter songs">
          {#each filterOptions as option (option.id)}
            <button
              type="button"
              role="tab"
              class="osm-quality"
              class:active={filter === option.id}
              aria-selected={filter === option.id}
              onclick={() => { filter = option.id; }}
            >
              <span>{option.label}</span>
              <small>{option.count}</small>
            </button>
          {/each}
        </div>
      </div>
      {#if albums.length > 1}
        <div class="osm-control-block">
          <span class="osm-control-label">Album</span>
          <select class="osm-select" bind:value={albumFilter} aria-label="Filter by album">
            <option value="all">All albums ({rows.length})</option>
            {#each albums as album (album.name)}
              <option value={album.name}>{album.name} ({album.count})</option>
            {/each}
          </select>
        </div>
      {/if}
      <div class="osm-control-block">
        <span class="osm-control-label">Order</span>
        <div class="osm-order-inline">
          <select class="osm-select" bind:value={sortMode} aria-label="Order songs">
            {#each SORT_OPTIONS as option (option.value)}
              <option value={option.value}>{option.label}</option>
            {/each}
          </select>
          <button
            type="button"
            class="osm-mini-btn"
            aria-label="Shuffle order"
            title="Shuffle order"
            onclick={cycleShuffleView}
          >
            <Icon name="shuffle" size={14} />
          </button>
        </div>
      </div>
    </div>

    <div class="osm-list-bar">
      <button
        type="button"
        class="osm-select-all"
        class:disabled={filteredRows.length === 0}
        disabled={filteredRows.length === 0}
        onclick={toggleSelectAllVisible}
      >
        <span class="osm-check" class:on={allVisibleSelected} aria-hidden="true">
          {#if allVisibleSelected}<Icon name="check" size={12} />{/if}
        </span>
        {allVisibleSelected ? "Clear shown" : `Select all shown (${filteredRows.length})`}
      </button>
      <span class="osm-list-hint">
        {#if selectedCount > 0}
          {selectedCount} of {rows.length} selected
          <button type="button" class="osm-link-btn" onclick={clearSelection}>Clear</button>
          {#if selectedCount < rows.length}
            <button type="button" class="osm-link-btn" onclick={selectAllTracks}>Select all</button>
          {/if}
        {:else}
          Select songs to queue or add to a playlist
        {/if}
      </span>
      <div class="osm-list-actions">
        <button type="button" class="osm-mini-btn" disabled={rows.length === 0} onclick={playAll}>
          <Icon name="play" size={13} />
          <span>Play all</span>
        </button>
        <button
          type="button"
          class="osm-mini-btn"
          disabled={downloadBusy || rows.length === 0 || missingRows.length === 0}
          onclick={() => void importAll()}
        >
          {#if rowBusy === "__all__"}
            <span class="osm-mini-spin" aria-hidden="true"></span>
            Queueing…
          {:else}
            <Icon name="cloud-download" size={13} />
            <span>Import all{missingRows.length ? ` (${missingRows.length})` : ""}</span>
          {/if}
        </button>
        <button
          type="button"
          class="osm-mini-btn"
          class:primary={downloadableSelected.length > 0}
          disabled={downloadBusy || downloadableSelected.length === 0}
          onclick={() => void downloadSelected()}
        >
          {#if rowBusy === "__selected__"}
            <span class="osm-mini-spin dark" aria-hidden="true"></span>
            Queueing…
          {:else}
            <Icon name="download" size={13} />
            <span>Download selected{downloadableSelected.length ? ` (${downloadableSelected.length})` : ""}</span>
          {/if}
        </button>
      </div>
    </div>

    {#if downloadableSelected.length > 0}
      <div class="osm-estimate">
        <span>
          {downloadableSelected.length} {downloadableSelected.length === 1 ? "song" : "songs"} will download at
          {quality.replace(/\s*\(.*\)/, "")} · ~{formatBytes(estimatedBytes)}
        </span>
      </div>
    {/if}

    {#if error}
      <div class="osm-error" role="alert">
        <Icon name="info" size={15} />
        <span>{error}</span>
      </div>
    {/if}

    <div class="osm-list" role="list" aria-label="Artist songs">
      {#if loading && rows.length === 0}
        <div class="osm-empty">
          <span class="osm-spinner" aria-hidden="true"></span>
          <p>Loading downloads…</p>
        </div>
      {:else if rows.length === 0}
        <div class="osm-empty">
          <span class="osm-empty-icon"><Icon name="music" size={24} /></span>
          <p>This artist has no songs to manage yet.</p>
        </div>
      {:else if filteredRows.length === 0}
        <div class="osm-empty">
          <span class="osm-empty-icon"><Icon name="download-done" size={24} /></span>
          <p>
            {filter === "offline"
              ? "No offline songs from this artist yet."
              : filter === "active"
                ? "No downloads are running right now."
                : filter === "failed"
                  ? "No failed downloads."
                  : filter === "missing"
                    ? "Every song is already downloaded or in progress."
                    : "No songs match these filters."}
          </p>
          <button
            type="button"
            class="osm-link-btn"
            onclick={() => {
              filter = "all";
              albumFilter = "all";
              sortMode = "default";
            }}
          >
            Clear filters
          </button>
        </div>
      {:else}
        {#each filteredRows as row (row.track.id)}
          {@const track = row.track}
          <div
            class="osm-row"
            class:selected={selectedIds.includes(track.id)}
            class:offline={row.offline}
            class:active={row.active}
            class:failed={row.failed || row.cancelled}
            role="listitem"
          >
            <button
              type="button"
              class="osm-check hit"
              class:on={selectedIds.includes(track.id)}
              role="checkbox"
              aria-checked={selectedIds.includes(track.id)}
              aria-label={`Select ${track.title}`}
              onclick={() => toggleSelect(track.id)}
            >
              {#if selectedIds.includes(track.id)}
                <Icon name="check" size={12} />
              {/if}
            </button>
            <button
              type="button"
              class="osm-art"
              aria-label={`Play ${track.title}`}
              onclick={(event) => playRow(row, event.currentTarget)}
            >
              {#if track.thumbnail}
                <img src={track.thumbnail} alt="" draggable="false" loading="lazy" />
              {:else}
                <Icon name="music" size={17} />
              {/if}
              <span class="osm-art-play" aria-hidden="true"><Icon name="play" size={13} /></span>
            </button>
            <div class="osm-main">
              <div class="osm-title-line">
                <span class="osm-title">{track.title}</span>
                {#if row.offline && !row.isLocal}
                  <span class="osm-chip done"><Icon name="download-done" size={10} /> Offline</span>
                {:else if row.isLocal}
                  <span class="osm-chip done">On device</span>
                {:else if row.failed}
                  <span class="osm-chip error">Failed</span>
                {:else if row.cancelled}
                  <span class="osm-chip muted">Cancelled</span>
                {:else if row.paused}
                  <span class="osm-chip muted">Paused</span>
                {:else if row.active}
                  <span class="osm-chip active"><span class="osm-mini-spin" aria-hidden="true"></span> {statusLabel(row)}</span>
                {/if}
              </div>
              <div class="osm-meta-line">
                <span class="osm-artist">{track.artist || artistName}</span>
                {#if track.album}
                  <span class="osm-dot" aria-hidden="true">·</span>
                  <span class="osm-album">{track.album}</span>
                {/if}
                <span class="osm-dot" aria-hidden="true">·</span>
                <span class="osm-duration">{formatTime(track.duration_ms)}</span>
                {#if row.entry?.quality && (row.offline || row.active || row.paused) && !row.isLocal}
                  <span class="osm-dot" aria-hidden="true">·</span>
                  <span class="osm-quality-inline">{row.entry.quality.replace(/\s*\(.*\)/, "")}</span>
                {/if}
              </div>
              {#if row.active || row.paused}
                <div class="osm-progress-wrap">
                  <div
                    class="osm-progress"
                    role="progressbar"
                    aria-label={`${track.title} download progress`}
                    aria-valuemin="0"
                    aria-valuemax="100"
                    aria-valuenow={Math.round(row.percent)}
                  >
                    <span class="osm-progress-fill" style="width:{Math.max(row.percent, 3)}%"></span>
                  </div>
                  <span class="osm-progress-text">
                    {row.paused
                      ? `Paused · ${Math.round(row.percent)}%`
                      : row.status === "queued"
                        ? "Waiting…"
                        : row.total > 0
                          ? `${formatBytes(row.downloaded)} / ${formatBytes(row.total)}`
                          : "Starting…"}
                  </span>
                </div>
              {:else if row.failed}
                <p class="osm-row-error" title={row.entry?.error ?? ""}>
                  {row.entry?.error || "Download failed. Try again."}
                </p>
              {/if}
            </div>

            <div class="osm-row-actions">
              {#if row.status === "failed" || row.status === "cancelled"}
                <button
                  type="button"
                  class="osm-icon-btn"
                  aria-label={`Download ${track.title} again`}
                  title="Download again"
                  disabled={rowBusy === track.id}
                  onclick={() => void retryRow(track)}
                >
                  <Icon name="download" size={15} />
                </button>
                <button
                  type="button"
                  class="osm-icon-btn danger"
                  aria-label={`Remove ${track.title} from download list`}
                  title="Remove from list"
                  disabled={rowBusy === track.id}
                  onclick={() => void removeRow(track)}
                >
                  <Icon name="trash" size={15} />
                </button>
              {:else if row.active || row.paused}
                <button
                  type="button"
                  class="osm-icon-btn"
                  aria-label={row.paused ? `Resume ${track.title}` : `Pause ${track.title}`}
                  title={row.paused ? "Resume download" : "Pause download"}
                  disabled={rowBusy === track.id}
                  onclick={() => void togglePauseRow(row)}
                >
                  <Icon name={row.paused ? "play" : "pause"} size={15} />
                </button>
                <button
                  type="button"
                  class="osm-icon-btn danger"
                  aria-label={`Cancel download of ${track.title}`}
                  title="Cancel download"
                  disabled={rowBusy === track.id}
                  onclick={() => void cancelRow(track)}
                >
                  <Icon name="close" size={15} />
                </button>
              {:else if row.offline && !row.isLocal}
                <button
                  type="button"
                  class="osm-icon-btn danger"
                  aria-label={`Remove offline download of ${track.title}`}
                  title="Remove download"
                  disabled={rowBusy === track.id}
                  onclick={() => void removeRow(track)}
                >
                  <Icon name="trash" size={15} />
                </button>
              {:else if row.selectable}
                <button
                  type="button"
                  class="osm-icon-btn"
                  aria-label={`Download ${track.title}`}
                  title="Download now"
                  disabled={rowBusy === track.id}
                  onclick={() => void retryRow(track)}
                >
                  <Icon name="download" size={15} />
                </button>
              {/if}
              <button
                type="button"
                class="osm-icon-btn"
                aria-label={`Play ${track.title}`}
                title="Play"
                onclick={(event) => playRow(row, event.currentTarget)}
              >
                <Icon name="play" size={15} />
              </button>
            </div>
          </div>
        {/each}
      {/if}
    </div>

    <footer class="osm-footer">
      <div class="osm-playlist-panel">
        <div class="osm-playlist-tabs" role="tablist" aria-label="Add artist songs to a playlist">
          <button
            type="button"
            role="tab"
            class="osm-playlist-tab"
            class:active={playlistTab === "new"}
            aria-selected={playlistTab === "new"}
            onclick={() => { playlistTab = "new"; }}
          >
            New playlist
          </button>
          <button
            type="button"
            role="tab"
            class="osm-playlist-tab"
            class:active={playlistTab === "existing"}
            aria-selected={playlistTab === "existing"}
            onclick={() => { playlistTab = "existing"; void loadPlaylists(); }}
          >
            Existing playlist
          </button>
        </div>
        {#if playlistTab === "new"}
          <div class="osm-playlist-form">
            <label class="osm-field">
              <span>Name</span>
              <input
                type="text"
                bind:value={newPlaylistName}
                placeholder="Playlist name"
                autocomplete="off"
              />
            </label>
            <div class="osm-field osm-field-order">
              <span>Order</span>
              <div class="osm-order-chips" role="group" aria-label="Playlist order">
                {#each ORDER_OPTIONS as option (option.value)}
                  <button
                    type="button"
                    class="osm-chip-btn"
                    class:active={newOrder === option.value}
                    aria-pressed={newOrder === option.value}
                    onclick={() => { newOrder = option.value; }}
                  >
                    {option.label}
                  </button>
                {/each}
              </div>
            </div>
            <button
              type="button"
              class="osm-btn primary"
              disabled={busy || selectedCount === 0 || !newPlaylistName.trim()}
              onclick={() => void createPlaylistWithSelected()}
            >
              {#if busy}
                <span class="osm-mini-spin dark" aria-hidden="true"></span>
                Working…
              {:else}
                <Icon name="plus" size={16} />
                Create with {selectedCount || 0}
              {/if}
            </button>
          </div>
        {:else}
          <div class="osm-playlist-form">
            <label class="osm-field osm-field-grow">
              <span>Playlist</span>
              <select class="osm-select" bind:value={existingPlaylistId} disabled={playlistsLoading || playlists.length === 0}>
                {#if playlists.length === 0}
                  <option value="">{playlistsLoading ? "Loading playlists…" : "No playlists yet"}</option>
                {:else}
                  {#each playlists as playlist (playlist.id)}
                    <option value={playlist.id}>{playlist.name} ({playlist.track_count ?? 0})</option>
                  {/each}
                {/if}
              </select>
            </label>
            <button
              type="button"
              class="osm-btn primary"
              disabled={busy || selectedCount === 0 || !existingPlaylistId}
              onclick={() => void addToExistingPlaylist()}
            >
              {#if busy}
                <span class="osm-mini-spin dark" aria-hidden="true"></span>
                Working…
              {:else}
                <Icon name="plus" size={16} />
                Add {selectedCount || 0} selected
              {/if}
            </button>
          </div>
        {/if}
      </div>
      <div class="osm-footer-end">
        <span>
          {filteredRows.length} of {rows.length} {rows.length === 1 ? "song" : "songs"} shown
          {#if selectedCount > 0}
            · {selectedCount} selected
          {/if}
        </span>
        <button type="button" class="osm-btn ghost" onclick={onclose}>Done</button>
      </div>
    </footer>
  </div>
</div>

<style>
  .osm-backdrop {
    position: fixed;
    inset: 0;
    z-index: 1450;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 20px;
    background: var(--scrim);
    backdrop-filter: blur(calc(16px * var(--bg-blur-scale, 1))) saturate(120%);
    -webkit-backdrop-filter: blur(calc(16px * var(--bg-blur-scale, 1))) saturate(120%);
    animation: osmFade 180ms ease-out both;
    -webkit-tap-highlight-color: transparent;
  }

  .osm-panel {
    position: relative;
    width: min(980px, 100%);
    max-height: min(92dvh, 920px);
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
    animation: osmIn 260ms cubic-bezier(0.16, 1, 0.3, 1) both;
    outline: none;
  }

  .osm-header {
    position: relative;
    flex-shrink: 0;
    padding: 18px 22px 14px;
    overflow: hidden;
    border-bottom: 1px solid var(--chrome-fill);
    background: linear-gradient(180deg, var(--chrome-fill), var(--chrome-fill-soft));
  }

  .osm-head-glow {
    position: absolute;
    top: -110px;
    right: -60px;
    width: 280px;
    height: 220px;
    border-radius: 50%;
    background: radial-gradient(circle, var(--chrome-fill-stronger), transparent 68%);
    pointer-events: none;
  }

  .osm-head-main {
    position: relative;
    display: flex;
    align-items: center;
    gap: 13px;
  }

  .osm-mark {
    width: 46px;
    height: 46px;
    flex-shrink: 0;
    display: grid;
    place-items: center;
    border-radius: 15px;
    background: linear-gradient(145deg, var(--chrome-border-strong), var(--chrome-fill));
    border: 1px solid var(--chrome-fill-stronger);
    box-shadow: 0 10px 24px rgba(0, 0, 0, 0.35), inset 0 1px 0 var(--chrome-fill-stronger);
    color: var(--text, #f2f2ee);
  }

  .osm-head-copy {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .osm-eyebrow {
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: var(--ink-muted);
  }

  .osm-head-copy h2 {
    margin: 0;
    font-size: 22px;
    font-weight: 800;
    letter-spacing: -0.4px;
    line-height: 1.12;
  }

  .osm-subtitle {
    margin: 1px 0 0;
    font-size: 12.5px;
    color: var(--ink-soft);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .osm-close {
    width: 38px;
    height: 38px;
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

  .osm-close:hover {
    background: var(--chrome-fill-stronger);
  }

  .osm-close:active {
    transform: scale(0.92);
  }

  .osm-stats {
    position: relative;
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 7px;
    margin-top: 12px;
  }

  .osm-stat {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    min-height: 25px;
    padding: 0 10px;
    border-radius: 999px;
    border: 1px solid var(--chrome-fill-strong);
    background: var(--chrome-fill);
    font-size: 11.5px;
    font-weight: 600;
    color: var(--ink-bright);
    font-variant-numeric: tabular-nums;
  }

  .osm-stat strong {
    color: var(--text, #f2f2ee);
    font-weight: 800;
  }

  .osm-stat.accent {
    color: var(--text, #f2f2ee);
    background: var(--chrome-fill-stronger);
  }

  .osm-pulse {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--text, #f2f2ee);
    box-shadow: 0 0 0 0 var(--chrome-border-strong);
    animation: osmPulse 1.4s ease-out infinite;
  }

  .osm-controls {
    flex-shrink: 0;
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: 12px 16px;
    padding: 12px 22px;
    border-bottom: 1px solid var(--chrome-fill);
  }

  .osm-control-block {
    display: flex;
    flex-direction: column;
    gap: 5px;
    min-width: 0;
  }

  .osm-control-label {
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--ink-muted);
  }

  .osm-quality-row {
    display: inline-flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 2px;
    padding: 3px;
    border-radius: 12px;
    background: var(--chrome-fill-soft);
    border: 1px solid var(--chrome-fill);
  }

  .osm-quality {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 30px;
    padding: 0 10px;
    border: none;
    border-radius: 9px;
    background: transparent;
    color: var(--ink-soft);
    font: inherit;
    font-size: 12px;
    font-weight: 700;
    cursor: pointer;
    transition: background-color 140ms ease, color 140ms ease;
  }

  .osm-quality small {
    font-size: 10px;
    opacity: 0.65;
    font-variant-numeric: tabular-nums;
  }

  .osm-quality:hover {
    color: var(--text, #f2f2ee);
  }

  .osm-quality.active {
    background: var(--accent, #f2f2ee);
    color: var(--on-accent, #0a0a0a);
  }

  .osm-select {
    height: 36px;
    min-width: 140px;
    max-width: 220px;
    padding: 0 10px;
    border-radius: 11px;
    border: 1px solid var(--chrome-fill-strong);
    background: var(--chrome-fill-soft);
    color: var(--text, #f2f2ee);
    font: inherit;
    font-size: 12.5px;
    font-weight: 650;
    outline: none;
  }

  .osm-select:focus-visible {
    border-color: var(--chrome-border-strong);
  }

  .osm-order-inline {
    display: inline-flex;
    align-items: center;
    gap: 5px;
  }

  .osm-list-bar {
    flex-shrink: 0;
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px 14px;
    padding: 9px 22px;
    border-bottom: 1px solid var(--chrome-fill);
    background: var(--chrome-fill-soft);
  }

  .osm-select-all {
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

  .osm-select-all:hover {
    background: var(--chrome-fill);
  }

  .osm-select-all.disabled {
    opacity: 0.45;
    cursor: default;
  }

  .osm-check {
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

  .osm-check.on {
    background: var(--accent, #f2f2ee);
    border-color: var(--accent, #f2f2ee);
  }

  .osm-check.hit {
    padding: 0;
    cursor: pointer;
  }

  .osm-check.hit:hover {
    transform: scale(1.05);
  }

  .osm-list-hint {
    flex: 1;
    min-width: 140px;
    display: inline-flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    font-size: 11.5px;
    color: var(--ink-muted);
  }

  .osm-list-actions {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }

  .osm-mini-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 30px;
    padding: 0 10px;
    border-radius: 10px;
    border: 1px solid var(--chrome-fill-strong);
    background: var(--chrome-fill);
    color: var(--text, #f2f2ee);
    font: inherit;
    font-size: 11.5px;
    font-weight: 650;
    cursor: pointer;
    transition: background-color 140ms ease, border-color 140ms ease;
  }

  .osm-mini-btn:hover:not(:disabled) {
    background: var(--chrome-fill-stronger);
  }

  .osm-mini-btn:disabled {
    opacity: 0.42;
    cursor: default;
  }

  .osm-mini-btn.primary {
    background: var(--accent, #f2f2ee);
    border-color: transparent;
    color: var(--on-accent, #0a0a0a);
  }

  .osm-mini-btn.primary:hover:not(:disabled) {
    background: var(--accent, #f2f2ee);
    opacity: 0.92;
  }

  .osm-link-btn {
    border: none;
    background: transparent;
    padding: 0;
    color: var(--text, #f2f2ee);
    font: inherit;
    font-size: 11.5px;
    font-weight: 700;
    text-decoration: underline;
    text-underline-offset: 2px;
    cursor: pointer;
  }

  .osm-estimate {
    flex-shrink: 0;
    padding: 6px 22px;
    border-bottom: 1px solid var(--chrome-fill);
    background: var(--chrome-fill-soft);
    font-size: 11.5px;
    color: var(--ink-soft);
  }

  .osm-error {
    flex-shrink: 0;
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 8px 22px 0;
    padding: 8px 11px;
    border-radius: 11px;
    border: 1px solid rgba(255, 69, 58, 0.28);
    background: rgba(255, 69, 58, 0.11);
    color: var(--danger-text, #ff6b63);
    font-size: 12px;
    font-weight: 600;
  }

  .osm-list {
    flex: 1;
    min-height: 120px;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 6px 10px 8px;
    scrollbar-width: thin;
    scrollbar-color: var(--chrome-border-strong) transparent;
  }

  .osm-list::-webkit-scrollbar {
    width: 8px;
  }

  .osm-list::-webkit-scrollbar-thumb {
    border-radius: 999px;
    background: var(--chrome-fill-stronger);
  }

  .osm-row {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 58px;
    padding: 6px 10px;
    border-radius: 14px;
    border: 1px solid transparent;
    transition: background-color 140ms ease, border-color 140ms ease;
  }

  .osm-row + .osm-row {
    margin-top: 2px;
  }

  .osm-row:hover {
    background: var(--chrome-fill-soft);
  }

  .osm-row.selected {
    background: var(--chrome-fill);
    border-color: var(--chrome-fill-strong);
  }

  .osm-row.active {
    background: var(--chrome-fill);
  }

  .osm-row.failed {
    background: rgba(255, 69, 58, 0.055);
  }

  .osm-art {
    position: relative;
    width: 42px;
    height: 42px;
    flex-shrink: 0;
    padding: 0;
    border: none;
    border-radius: 11px;
    overflow: hidden;
    display: grid;
    place-items: center;
    background: var(--art-bg);
    color: var(--text-2, #8c8c87);
    box-shadow: 0 5px 12px rgba(0, 0, 0, 0.35);
    cursor: pointer;
  }

  .osm-art img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .osm-art-play {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    background: rgba(0, 0, 0, 0.46);
    color: #fff;
    opacity: 0;
    transition: opacity 140ms ease;
  }

  .osm-art:hover .osm-art-play,
  .osm-art:focus-visible .osm-art-play {
    opacity: 1;
  }

  .osm-main {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .osm-title-line {
    display: flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
  }

  .osm-title {
    font-size: 14px;
    font-weight: 700;
    line-height: 1.18;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .osm-chip {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    flex-shrink: 0;
    height: 18px;
    padding: 0 7px;
    border-radius: 999px;
    font-size: 9.5px;
    font-weight: 800;
    background: var(--chrome-fill-stronger);
    color: var(--text, #f2f2ee);
  }

  .osm-chip.muted {
    color: var(--ink-soft);
  }

  .osm-chip.error {
    background: rgba(255, 69, 58, 0.16);
    color: var(--danger-text, #ff6b63);
  }

  .osm-chip.active {
    background: var(--chrome-fill-strong);
  }

  .osm-meta-line {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 5px;
    min-width: 0;
    font-size: 12px;
    color: var(--ink-soft);
  }

  .osm-artist {
    color: var(--ink-bright);
    font-weight: 600;
  }

  .osm-album {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    max-width: 180px;
  }

  .osm-dot {
    opacity: 0.55;
  }

  .osm-duration,
  .osm-quality-inline {
    font-variant-numeric: tabular-nums;
  }

  .osm-quality-inline {
    font-weight: 650;
    color: var(--ink-soft);
  }

  .osm-progress-wrap {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-top: 3px;
  }

  .osm-progress {
    flex: 1;
    max-width: 260px;
    height: 5px;
    border-radius: 999px;
    overflow: hidden;
    background: var(--chrome-fill-strong);
  }

  .osm-progress-fill {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: var(--accent, #f2f2ee);
    transition: width 180ms linear;
  }

  .osm-progress-text {
    font-size: 10.5px;
    color: var(--ink-muted);
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }

  .osm-row-error {
    margin: 2px 0 0;
    font-size: 11px;
    color: var(--danger-text, #ff6b63);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .osm-row-actions {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    flex-shrink: 0;
  }

  .osm-icon-btn {
    width: 30px;
    height: 30px;
    display: grid;
    place-items: center;
    border-radius: 9px;
    border: none;
    background: transparent;
    color: var(--ink-soft);
    cursor: pointer;
    transition: background-color 140ms ease, color 140ms ease;
  }

  .osm-icon-btn:hover:not(:disabled) {
    background: var(--chrome-fill-strong);
    color: var(--text, #f2f2ee);
  }

  .osm-icon-btn:disabled {
    opacity: 0.4;
    cursor: default;
  }

  .osm-icon-btn.danger:hover:not(:disabled) {
    color: var(--danger-text, #ff6b63);
    background: rgba(255, 69, 58, 0.12);
  }

  .osm-empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 10px;
    min-height: 170px;
    padding: 24px;
    text-align: center;
    color: var(--ink-soft);
    font-size: 13px;
  }

  .osm-empty p {
    margin: 0;
  }

  .osm-empty-icon {
    width: 50px;
    height: 50px;
    display: grid;
    place-items: center;
    border-radius: 15px;
    background: var(--chrome-fill);
    border: 1px solid var(--chrome-fill-strong);
    color: var(--ink-soft);
  }

  .osm-spinner {
    width: 22px;
    height: 22px;
    border-radius: 50%;
    border: 2px solid var(--chrome-border-strong);
    border-top-color: var(--text, #f2f2ee);
    animation: osmSpin 0.8s linear infinite;
  }

  .osm-mini-spin {
    width: 11px;
    height: 11px;
    border-radius: 50%;
    border: 1.6px solid var(--chrome-border-strong);
    border-top-color: var(--text, #f2f2ee);
    animation: osmSpin 0.75s linear infinite;
  }

  .osm-mini-spin.dark {
    border-color: var(--on-accent-fill);
    border-top-color: var(--on-accent, #0a0a0a);
  }

  .osm-footer {
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 12px 22px 14px;
    border-top: 1px solid var(--chrome-fill);
    background: linear-gradient(180deg, var(--chrome-fill-soft), transparent);
  }

  .osm-playlist-panel {
    display: flex;
    flex-direction: column;
    gap: 9px;
  }

  .osm-playlist-tabs {
    display: inline-flex;
    align-self: flex-start;
    padding: 3px;
    gap: 2px;
    border-radius: 11px;
    border: 1px solid var(--chrome-fill);
    background: var(--chrome-fill-soft);
  }

  .osm-playlist-tab {
    height: 28px;
    padding: 0 12px;
    border: none;
    border-radius: 8px;
    background: transparent;
    color: var(--ink-soft);
    font: inherit;
    font-size: 11.5px;
    font-weight: 700;
    cursor: pointer;
  }

  .osm-playlist-tab.active {
    background: var(--chrome-fill-stronger);
    color: var(--text, #f2f2ee);
  }

  .osm-playlist-form {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: 10px;
  }

  .osm-field {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 160px;
    flex: 0 1 210px;
  }

  .osm-field-grow {
    flex: 1 1 240px;
    max-width: 360px;
  }

  .osm-field-order {
    flex: 1 1 320px;
    min-width: 240px;
  }

  .osm-field > span {
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--ink-muted);
  }

  .osm-field input {
    height: 36px;
    padding: 0 10px;
    border-radius: 11px;
    border: 1px solid var(--chrome-fill-strong);
    background: var(--chrome-fill-soft);
    color: var(--text, #f2f2ee);
    font: inherit;
    font-size: 12.5px;
    outline: none;
  }

  .osm-field input:focus-visible {
    border-color: var(--chrome-border-strong);
  }

  .osm-field .osm-select {
    width: 100%;
    max-width: none;
  }

  .osm-order-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }

  .osm-chip-btn {
    height: 30px;
    padding: 0 10px;
    border-radius: 9px;
    border: 1px solid var(--chrome-fill-strong);
    background: var(--chrome-fill);
    color: var(--ink-soft);
    font: inherit;
    font-size: 11.5px;
    font-weight: 650;
    cursor: pointer;
    transition: background-color 140ms ease, color 140ms ease;
  }

  .osm-chip-btn:hover {
    color: var(--text, #f2f2ee);
  }

  .osm-chip-btn.active {
    background: var(--accent, #f2f2ee);
    border-color: transparent;
    color: var(--on-accent, #0a0a0a);
  }

  .osm-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 7px;
    height: 38px;
    padding: 0 16px;
    border-radius: 12px;
    border: 1px solid var(--chrome-fill-strong);
    background: var(--chrome-fill);
    color: var(--text, #f2f2ee);
    font: inherit;
    font-size: 12.5px;
    font-weight: 700;
    cursor: pointer;
    white-space: nowrap;
    transition: transform 120ms ease, background-color 140ms ease, opacity 140ms ease;
  }

  .osm-btn:hover:not(:disabled) {
    background: var(--chrome-fill-stronger);
  }

  .osm-btn:active:not(:disabled) {
    transform: scale(0.975);
  }

  .osm-btn:disabled {
    opacity: 0.42;
    cursor: default;
  }

  .osm-btn.primary {
    background: var(--accent, #f2f2ee);
    border-color: transparent;
    color: var(--on-accent, #0a0a0a);
  }

  .osm-btn.primary:hover:not(:disabled) {
    background: var(--accent, #f2f2ee);
    opacity: 0.92;
  }

  .osm-btn.ghost {
    background: transparent;
  }

  .osm-footer-end {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    font-size: 11.5px;
    color: var(--ink-muted);
  }

  @keyframes osmFade {
    from { opacity: 0; }
    to { opacity: 1; }
  }

  @keyframes osmIn {
    from { opacity: 0; transform: translateY(14px) scale(0.985); }
    to { opacity: 1; transform: translateY(0) scale(1); }
  }

  @keyframes osmSpin {
    to { transform: rotate(360deg); }
  }

  @keyframes osmPulse {
    0% { box-shadow: 0 0 0 0 var(--chrome-border-strong); }
    70% { box-shadow: 0 0 0 6px transparent; }
    100% { box-shadow: 0 0 0 0 transparent; }
  }

  @media (max-width: 720px) {
    .osm-backdrop {
      padding: 10px;
      align-items: flex-end;
    }

    .osm-panel {
      max-height: 94dvh;
      border-radius: 24px 24px 18px 18px;
    }

    .osm-controls,
    .osm-list-bar,
    .osm-footer,
    .osm-estimate {
      padding-inline: 16px;
    }

    .osm-header {
      padding-inline: 16px;
    }

    .osm-subtitle {
      display: none;
    }

    .osm-list-bar {
      gap: 6px;
    }

    .osm-list-hint {
      order: 3;
      flex-basis: 100%;
    }

    .osm-list-actions {
      margin-left: auto;
    }

    .osm-select {
      max-width: 160px;
      min-width: 110px;
    }
  }

  @media (max-height: 560px) {
    .osm-backdrop {
      padding: 8px;
    }

    .osm-panel {
      max-height: calc(100dvh - 16px);
      border-radius: 20px;
    }

    .osm-header {
      padding: 8px 16px 7px;
    }

    .osm-head-glow,
    .osm-eyebrow,
    .osm-subtitle {
      display: none;
    }

    .osm-mark {
      width: 32px;
      height: 32px;
      border-radius: 11px;
    }

    .osm-head-copy h2 {
      font-size: 17px;
    }

    .osm-close {
      width: 30px;
      height: 30px;
    }

    .osm-stats {
      margin-top: 6px;
      gap: 4px;
      flex-wrap: nowrap;
      overflow-x: auto;
    }

    .osm-stat {
      min-height: 20px;
      padding: 0 7px;
      font-size: 10.5px;
      white-space: nowrap;
    }

    .osm-controls {
      padding: 6px 16px;
      gap: 6px 10px;
      align-items: center;
      flex-wrap: nowrap;
      overflow-x: auto;
    }

    .osm-control-block {
      flex-direction: row;
      align-items: center;
      gap: 5px;
      flex-shrink: 0;
    }

    .osm-control-label {
      display: none;
    }

    .osm-search {
      height: 32px;
      min-width: 140px;
    }

    .osm-quality-row {
      padding: 2px;
    }

    .osm-quality {
      height: 26px;
      padding: 0 8px;
      font-size: 11px;
      gap: 3px;
    }

    .osm-select {
      height: 32px;
      min-width: 110px;
      max-width: 160px;
      font-size: 11.5px;
    }

    .osm-list-bar {
      padding: 5px 16px;
      gap: 4px 10px;
      flex-wrap: nowrap;
    }

    .osm-list-hint {
      min-width: 0;
      flex: 1 1 120px;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      font-size: 10.5px;
    }

    .osm-mini-btn {
      height: 27px;
      padding: 0 8px;
      font-size: 11px;
    }

    .osm-estimate {
      padding: 4px 16px;
      font-size: 10.5px;
    }

    .osm-list {
      min-height: 60px;
      padding: 4px 10px;
    }

    .osm-footer {
      flex-direction: row;
      align-items: flex-end;
      flex-wrap: nowrap;
      gap: 8px;
      padding: 6px 16px 8px;
    }

    .osm-playlist-panel {
      flex: 1 1 auto;
      min-width: 0;
      flex-direction: row;
      align-items: flex-end;
      gap: 6px;
    }

    .osm-playlist-tabs {
      padding: 2px;
      flex-shrink: 0;
    }

    .osm-playlist-tab {
      height: 24px;
      padding: 0 9px;
      font-size: 11px;
    }

    .osm-playlist-form {
      flex: 1 1 auto;
      min-width: 0;
      flex-wrap: nowrap;
      gap: 6px;
    }

    .osm-field {
      min-width: 90px;
      flex: 1 1 120px;
      gap: 2px;
    }

    .osm-field > span {
      font-size: 9px;
    }

    .osm-field input,
    .osm-field .osm-select {
      height: 30px;
      font-size: 11.5px;
    }

    .osm-field-order {
      min-width: 0;
      flex: 1 1 200px;
    }

    .osm-order-chips {
      flex-wrap: nowrap;
      overflow-x: auto;
    }

    .osm-chip-btn {
      height: 27px;
      padding: 0 7px;
      font-size: 10.5px;
      white-space: nowrap;
    }

    .osm-btn {
      height: 32px;
      padding: 0 10px;
      font-size: 11.5px;
    }

    .osm-footer-end {
      justify-content: flex-end;
      gap: 6px;
      white-space: nowrap;
    }

    .osm-footer-end > span {
      display: none;
    }
  }
</style>
