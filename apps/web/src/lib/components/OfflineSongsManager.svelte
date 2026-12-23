<script lang="ts">
  import { onMount } from "svelte";
  import Icon from "./Icon.svelte";
  import {
    addTracksToPlaylist,
    createPlaylist,
    getPlaylists,
    shufflePlaylist,
    type DivinePlaylist,
    type DivineTrack,
    type DownloadEntry,
    type PlaylistOrderMode,
  } from "../api.ts";
  import {
    downloadState,
    refreshDownloads,
    removeTrackDownload,
  } from "../downloads.svelte.ts";
  import { playNow } from "../player.ts";
  import { playMiniLanding } from "../miniLanding.ts";
  import { COLOR_BUCKETS, bucketForHue, mapThumbnailHues } from "../colorSort.ts";

  let {
    onclose = () => {},
    ontoast = (_message: string) => {},
    onOpenPlaylist = (_playlistId: string) => {},
  }: {
    onclose?: () => void;
    ontoast?: (message: string) => void;
    onOpenPlaylist?: (playlistId: string) => void;
  } = $props();

  const QUALITY_OPTIONS = [
    { value: "all", label: "All", short: "All" },
    { value: "Lossless (FLAC)", label: "Lossless", short: "FLAC" },
    { value: "High (320kbps)", label: "High", short: "320k" },
    { value: "Medium (160kbps)", label: "Medium", short: "160k" },
    { value: "Low (96kbps)", label: "Low", short: "96k" },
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

  const SORT_OPTIONS = [
    { value: "recent", label: "Recently downloaded" },
    { value: "title", label: "Title A-Z" },
    { value: "artist", label: "Artist A-Z" },
    { value: "album", label: "Album A-Z" },
    { value: "duration", label: "Duration" },
  ] as const;

  type SortId = (typeof SORT_OPTIONS)[number]["value"];

  let query = $state("");
  let qualityFilter = $state("all");
  let artistFilter = $state("all");
  let colorFilter = $state("all");
  let sortMode = $state<SortId>("recent");
  let selectedIds = $state<string[]>([]);
  let playlistTab = $state<"new" | "existing">("new");
  let newPlaylistName = $state("Offline songs");
  let newOrder = $state<PlaylistOrderMode>("keep");
  let existingPlaylistId = $state("");
  let playlists = $state<DivinePlaylist[]>([]);
  let playlistsLoading = $state(false);
  let busy = $state(false);
  let error = $state("");
  let confirmDelete = $state(false);
  let colorScanBusy = $state(false);
  let colorScanned = $state(false);
  let scanProgress = $state({ done: 0, total: 0 });
  let hueByTrack = $state(new Map<string, number | null>());
  let panelEl = $state<HTMLElement | undefined>();
  let closeBtn = $state<HTMLButtonElement | undefined>();

  function entryToTrack(entry: DownloadEntry): DivineTrack {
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

  const entries = $derived(
    downloadState.entries.filter((entry) => entry.status === "completed"),
  );

  const rows = $derived(
    entries.map((entry, index) => ({
      entry,
      track: entryToTrack(entry),
      index,
    })),
  );

  const artists = $derived.by(() => {
    const counts = new Map<string, number>();
    for (const entry of entries) {
      const name = entry.artist.trim() || "Unknown artist";
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([name, count]) => ({ name, count }));
  });

  const qualityCounts = $derived.by(() => {
    const counts: Record<string, number> = { all: entries.length };
    for (const option of QUALITY_OPTIONS) {
      if (option.value !== "all") counts[option.value] = 0;
    }
    for (const entry of entries) {
      if (entry.quality in counts) counts[entry.quality] += 1;
    }
    return counts;
  });

  const colorCounts = $derived.by(() => {
    const counts: Record<string, number> = {};
    if (!colorScanned) return counts;
    for (const row of rows) {
      const bucket = bucketForHue(hueByTrack.get(row.track.id) ?? null);
      if (bucket) counts[bucket.id] = (counts[bucket.id] ?? 0) + 1;
    }
    return counts;
  });

  const filteredRows = $derived.by(() => {
    let list = rows.slice();
    if (qualityFilter !== "all") {
      list = list.filter((row) => row.entry.quality === qualityFilter);
    }
    if (artistFilter !== "all") {
      list = list.filter(
        (row) => (row.entry.artist.trim() || "Unknown artist") === artistFilter,
      );
    }
    if (colorFilter !== "all" && colorScanned) {
      list = list.filter(
        (row) => bucketForHue(hueByTrack.get(row.track.id) ?? null)?.id === colorFilter,
      );
    }
    const needle = query.trim().toLowerCase();
    if (needle) {
      list = list.filter((row) =>
        `${row.entry.title} ${row.entry.artist} ${row.entry.album}`.toLowerCase().includes(needle),
      );
    }
    if (sortMode === "title") {
      list.sort(
        (a, b) =>
          a.entry.title.localeCompare(b.entry.title) || a.index - b.index,
      );
    } else if (sortMode === "artist") {
      list.sort(
        (a, b) =>
          a.entry.artist.localeCompare(b.entry.artist) ||
          a.entry.title.localeCompare(b.entry.title) ||
          a.index - b.index,
      );
    } else if (sortMode === "album") {
      list.sort(
        (a, b) =>
          a.entry.album.localeCompare(b.entry.album) ||
          a.entry.title.localeCompare(b.entry.title) ||
          a.index - b.index,
      );
    } else if (sortMode === "duration") {
      list.sort(
        (a, b) =>
          (a.entry.duration_ms || 0) - (b.entry.duration_ms || 0) || a.index - b.index,
      );
    } else {
      list.sort((a, b) => (b.entry.created_at || 0) - (a.entry.created_at || 0) || b.index - a.index);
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
  const selectedRows = $derived(rows.filter((row) => selectedIds.includes(row.track.id)));
  const selectedTracks = $derived(selectedRows.map((row) => row.track));
  const selectedCount = $derived(selectedTracks.length);
  const totalBytes = $derived(
    entries.reduce((sum, entry) => sum + (entry.downloaded || entry.total || 0), 0),
  );
  const selectedColorBucket = $derived(
    COLOR_BUCKETS.find((bucket) => bucket.id === colorFilter) ?? null,
  );

  onMount(() => {
    void refreshDownloads().catch(() => {});
    void loadPlaylists();
    closeBtn?.focus();
  });

  $effect(() => {
    if (selectedIds.length > 0) confirmDelete = false;
    else confirmDelete = false;
  });

  $effect(() => {
    if (selectedIds.length === 0) {
      playlistTab = "new";
    }
  });

  $effect(() => {
    const alive = new Set(rows.map((row) => row.track.id));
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

  function qualityLabel(value: string | null | undefined): string {
    if (!value) return "Audio";
    if (value.startsWith("Lossless")) return "FLAC";
    if (value.startsWith("High")) return "High";
    if (value.startsWith("Medium")) return "Medium";
    if (value.startsWith("Low")) return "Low";
    return value.replace(/\s*\(.*\)/, "");
  }

  function toggleSelect(id: string) {
    confirmDelete = false;
    selectedIds = selectedIds.includes(id)
      ? selectedIds.filter((entry) => entry !== id)
      : [...selectedIds, id];
  }

  function toggleSelectAllVisible() {
    confirmDelete = false;
    if (allVisibleSelected) {
      const visible = new Set(visibleIds);
      selectedIds = selectedIds.filter((id) => !visible.has(id));
      return;
    }
    const merged = new Set([...selectedIds, ...visibleIds]);
    selectedIds = Array.from(merged);
  }

  function clearSelection() {
    confirmDelete = false;
    selectedIds = [];
  }

  function playTrack(track: DivineTrack, list: DivineTrack[] = [track], index = 0, originEl?: Element | null) {
    const queue = list.length > 0 ? list : [track];
    const safeIndex = Math.max(0, Math.min(index, queue.length - 1));
    playNow(queue[safeIndex] ?? track, queue, safeIndex).catch((e) =>
      ontoast(errorMessage(e, "Could not play this song.")),
    );
    playMiniLanding({ sourceEl: originEl ?? null, thumbnail: track.thumbnail ?? null, color: track.color ?? null });
  }

  function playSelected() {
    if (selectedRows.length === 0) return;
    const queue = selectedRows.map((row) => row.track);
    playTrack(queue[0], queue, 0);
  }

  function playRow(row: (typeof rows)[number], originEl?: Element | null) {
    const queue = filteredRows.length > 0 ? filteredRows.map((item) => item.track) : [row.track];
    const index = Math.max(0, queue.findIndex((track) => track.id === row.track.id));
    playTrack(row.track, queue, index, originEl);
  }

  async function scanColors() {
    if (colorScanBusy) return;
    colorScanBusy = true;
    error = "";
    scanProgress = { done: 0, total: 0 };
    try {
      const list = rows.map((row) => row.track);
      const hues = await mapThumbnailHues(list, (done, total) => {
        scanProgress = { done, total };
      });
      hueByTrack = hues;
      colorScanned = true;
      if (colorFilter !== "all" && !(colorCounts[colorFilter] > 0)) {
        colorFilter = "all";
      }
    } catch (e) {
      error = errorMessage(e, "Could not analyze thumbnail colors.");
    } finally {
      colorScanBusy = false;
    }
  }

  function selectColorBucket() {
    if (colorFilter === "all" || !colorScanned) return;
    const ids = filteredRows.map((row) => row.track.id);
    selectedIds = Array.from(new Set([...selectedIds, ...ids]));
    confirmDelete = false;
  }

  async function removeOne(row: (typeof rows)[number]) {
    if (busy) return;
    busy = true;
    error = "";
    try {
      await removeTrackDownload(row.track.id);
      selectedIds = selectedIds.filter((id) => id !== row.track.id);
      await refreshDownloads();
      ontoast(`Removed ${row.track.title} from offline songs`);
    } catch (e) {
      error = errorMessage(e, "Could not remove this download.");
    } finally {
      busy = false;
    }
  }

  async function deleteSelected() {
    if (busy || selectedTracks.length === 0) return;
    if (!confirmDelete) {
      confirmDelete = true;
      return;
    }
    busy = true;
    error = "";
    const ids = selectedTracks.map((track) => track.id);
    try {
      let removed = 0;
      for (const id of ids) {
        try {
          await removeTrackDownload(id);
          removed += 1;
        } catch {
          // Keep removing the rest of the selection.
        }
      }
      await refreshDownloads();
      selectedIds = selectedIds.filter((id) => !ids.includes(id));
      confirmDelete = false;
      ontoast(`Deleted ${removed} offline ${removed === 1 ? "song" : "songs"}`);
      if (removed > 0 && entries.length === 0) onclose();
    } catch (e) {
      error = errorMessage(e, "Could not delete the selected downloads.");
    } finally {
      busy = false;
    }
  }

  async function createPlaylistWithSelected() {
    if (busy) return;
    const name = newPlaylistName.trim();
    if (!name) {
      error = "Give the playlist a name.";
      return;
    }
    if (selectedTracks.length === 0) {
      error = "Select at least one offline song.";
      return;
    }
    busy = true;
    error = "";
    try {
      const created = await createPlaylist(name);
      await addTracksToPlaylist(created.id, selectedTracks);
      if (newOrder !== "keep") {
        try {
          await shufflePlaylist(created.id, newOrder);
        } catch {
          // The playlist still exists with the selected songs in the added order.
        }
      }
      ontoast(`Created "${name}" with ${selectedTracks.length} ${selectedTracks.length === 1 ? "song" : "songs"}`);
      onOpenPlaylist(created.id);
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
      error = "Select at least one offline song.";
      return;
    }
    const target = playlists.find((playlist) => playlist.id === existingPlaylistId);
    busy = true;
    error = "";
    try {
      const result = await addTracksToPlaylist(existingPlaylistId, selectedTracks);
      const added = result.added_track_ids.length;
      ontoast(
        added > 0
          ? `Added ${added} ${added === 1 ? "song" : "songs"} to ${target?.name ?? "playlist"}`
          : `Those songs are already in ${target?.name ?? "that playlist"}`,
      );
      if (added > 0) selectedIds = [];
      void loadPlaylists();
    } catch (e) {
      error = errorMessage(e, "Could not add the songs to that playlist.");
    } finally {
      busy = false;
    }
  }

  function handleKeydown(event: KeyboardEvent) {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (confirmDelete) {
        confirmDelete = false;
        return;
      }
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
    aria-labelledby="osm-title"
    tabindex="-1"
  >
    <header class="osm-header">
      <div class="osm-head-glow" aria-hidden="true"></div>
      <div class="osm-head-main">
        <span class="osm-mark" aria-hidden="true">
          <Icon name="cloud-download" size={22} />
        </span>
        <div class="osm-head-copy">
          <span class="osm-eyebrow">Downloaded music</span>
          <h2 id="osm-title">Offline songs</h2>
          <p class="osm-subtitle">Browse, organize and share everything saved on this device.</p>
        </div>
        <button
          bind:this={closeBtn}
          type="button"
          class="osm-close"
          aria-label="Close offline songs"
          onclick={onclose}
        >
          <Icon name="close" size={18} />
        </button>
      </div>
      <div class="osm-stats" aria-label="Offline library summary">
        <span class="osm-stat">
          <Icon name="download-done" size={13} />
          <strong>{entries.length}</strong> {entries.length === 1 ? "song" : "songs"} offline
        </span>
        {#if totalBytes > 0}
          <span class="osm-stat">
            <Icon name="hard-drive" size={13} />
            {formatBytes(totalBytes)}
          </span>
        {/if}
        {#if artists.length > 0}
          <span class="osm-stat">
            <Icon name="user" size={13} />
            {artists.length} {artists.length === 1 ? "artist" : "artists"}
          </span>
        {/if}
      </div>
    </header>

    <div class="osm-controls">
      <label class="osm-search">
        <Icon name="search" size={15} />
        <input
          type="search"
          bind:value={query}
          placeholder="Search offline songs"
          aria-label="Search offline songs"
          autocomplete="off"
          spellcheck="false"
        />
      </label>
      <div class="osm-control-block">
        <span class="osm-control-label">File quality</span>
        <div class="osm-quality-row" role="group" aria-label="Filter by file quality">
          {#each QUALITY_OPTIONS as option (option.value)}
            <button
              type="button"
              class="osm-quality"
              class:active={qualityFilter === option.value}
              aria-pressed={qualityFilter === option.value}
              onclick={() => { qualityFilter = option.value; }}
            >
              <span>{option.short}</span>
              <small>{qualityCounts[option.value] ?? 0}</small>
            </button>
          {/each}
        </div>
      </div>
      <div class="osm-control-block">
        <span class="osm-control-label">Artist</span>
        <select class="osm-select" bind:value={artistFilter} aria-label="Filter by artist">
          <option value="all">All artists ({entries.length})</option>
          {#each artists as artist (artist.name)}
            <option value={artist.name}>{artist.name} ({artist.count})</option>
          {/each}
        </select>
      </div>
      <div class="osm-control-block">
        <span class="osm-control-label">Sort</span>
        <select class="osm-select" bind:value={sortMode} aria-label="Sort offline songs">
          {#each SORT_OPTIONS as option (option.value)}
            <option value={option.value}>{option.label}</option>
          {/each}
        </select>
      </div>
    </div>

    <div class="osm-color-bar">
      <div class="osm-color-head">
        <span class="osm-control-label">Thumbnail color</span>
        {#if !colorScanned}
          <button
            type="button"
            class="osm-mini-btn"
            disabled={colorScanBusy || rows.length === 0}
            onclick={() => void scanColors()}
          >
            {colorScanBusy
              ? `Scanning ${scanProgress.done}/${scanProgress.total || "…"}`
              : "Scan thumbnail colors"}
          </button>
        {:else}
          <button type="button" class="osm-mini-btn" disabled={colorScanBusy} onclick={() => void scanColors()}>
            Rescan
          </button>
        {/if}
      </div>
      {#if colorScanned}
        <div class="osm-swatches" role="group" aria-label="Filter by thumbnail color">
          <button
            type="button"
            class="osm-swatch osm-swatch-all"
            class:active={colorFilter === "all"}
            aria-pressed={colorFilter === "all"}
            onclick={() => { colorFilter = "all"; }}
          >
            All colors
          </button>
          {#each COLOR_BUCKETS as bucket (bucket.id)}
            {@const count = colorCounts[bucket.id] ?? 0}
            <button
              type="button"
              class="osm-swatch"
              class:active={colorFilter === bucket.id}
              class:empty={count === 0}
              aria-pressed={colorFilter === bucket.id}
              aria-label={`${bucket.label}: ${count} songs`}
              title={`${bucket.label} · ${count}`}
              onclick={() => { colorFilter = bucket.id; }}
              style="--swatch:{bucket.sample}"
            >
              <span class="osm-swatch-dot"></span>
              <span>{bucket.label}</span>
              <small>{count}</small>
            </button>
          {/each}
        </div>
        {#if selectedColorBucket}
          <div class="osm-color-selection">
            <span>
              {filteredRows.length} {selectedColorBucket.label.toLowerCase()} {filteredRows.length === 1 ? "song" : "songs"} shown
            </span>
            <button type="button" class="osm-link-btn" onclick={selectColorBucket}>
              Select these songs
            </button>
          </div>
        {/if}
      {/if}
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
          {selectedCount} selected
          <button type="button" class="osm-link-btn" onclick={clearSelection}>Clear</button>
        {:else}
          Pick songs to build a playlist or delete downloads
        {/if}
      </span>
      <div class="osm-list-actions">
        <button
          type="button"
          class="osm-mini-btn"
          disabled={selectedCount === 0}
          onclick={playSelected}
        >
          <Icon name="play" size={13} />
          <span>Play selected</span>
        </button>
        <button
          type="button"
          class="osm-mini-btn danger"
          class:confirming={confirmDelete}
          disabled={busy || selectedCount === 0}
          onclick={() => void deleteSelected()}
        >
          <Icon name="trash" size={13} />
          <span>{confirmDelete ? `Confirm delete ${selectedCount}` : "Delete selected"}</span>
        </button>
      </div>
    </div>

    {#if error}
      <div class="osm-error" role="alert">
        <Icon name="info" size={15} />
        <span>{error}</span>
      </div>
    {/if}

    <div class="osm-list" role="list" aria-label="Offline songs">
      {#if downloadState.loading && rows.length === 0}
        <div class="osm-empty">
          <span class="osm-spinner" aria-hidden="true"></span>
          <p>Loading downloads…</p>
        </div>
      {:else if rows.length === 0}
        <div class="osm-empty">
          <span class="osm-empty-icon"><Icon name="download-done" size={24} /></span>
          <p>No songs are saved offline yet.</p>
        </div>
      {:else if filteredRows.length === 0}
        <div class="osm-empty">
          <span class="osm-empty-icon"><Icon name="search" size={24} /></span>
          <p>No offline songs match these filters.</p>
          <button
            type="button"
            class="osm-link-btn"
            onclick={() => {
              query = "";
              qualityFilter = "all";
              artistFilter = "all";
              colorFilter = "all";
            }}
          >
            Clear filters
          </button>
        </div>
      {:else}
        {#each filteredRows as row (row.track.id)}
          {@const entry = row.entry}
          {@const track = row.track}
          <div
            class="osm-row"
            class:selected={selectedIds.includes(track.id)}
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
                <span class="osm-chip done">
                  <Icon name="download-done" size={10} />
                  Offline
                </span>
              </div>
              <div class="osm-meta-line">
                <span class="osm-artist">{track.artist || "Unknown artist"}</span>
                {#if track.album}
                  <span class="osm-dot" aria-hidden="true">·</span>
                  <span class="osm-album">{track.album}</span>
                {/if}
                <span class="osm-dot" aria-hidden="true">·</span>
                <span class="osm-duration">{formatTime(track.duration_ms)}</span>
              </div>
            </div>
            <span class="osm-quality-badge" title={entry.quality || "Audio"}>
              {qualityLabel(entry.quality)}
            </span>
            <div class="osm-row-actions">
              <button
                type="button"
                class="osm-icon-btn"
                aria-label={`Play ${track.title}`}
                title="Play"
                onclick={(event) => playRow(row, event.currentTarget)}
              >
                <Icon name="play" size={15} />
              </button>
              <button
                type="button"
                class="osm-icon-btn danger"
                aria-label={`Delete download of ${track.title}`}
                title="Delete download"
                disabled={busy}
                onclick={() => void removeOne(row)}
              >
                <Icon name="trash" size={15} />
              </button>
            </div>
          </div>
        {/each}
      {/if}
    </div>

    <footer class="osm-footer">
      <div class="osm-playlist-panel">
        <div class="osm-playlist-tabs" role="tablist" aria-label="Add offline songs to a playlist">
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
    width: min(960px, 100%);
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

  .osm-controls {
    flex-shrink: 0;
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: 12px 16px;
    padding: 12px 22px;
    border-bottom: 1px solid var(--chrome-fill);
  }

  .osm-search {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 210px;
    flex: 1 1 220px;
    height: 38px;
    padding: 0 12px;
    border-radius: 12px;
    border: 1px solid var(--chrome-fill-strong);
    background: var(--chrome-fill-soft);
    color: var(--ink-soft);
  }

  .osm-search:focus-within {
    border-color: var(--chrome-border-strong);
    color: var(--text, #f2f2ee);
  }

  .osm-search input {
    flex: 1;
    min-width: 0;
    border: none;
    outline: none;
    background: transparent;
    color: var(--text, #f2f2ee);
    font: inherit;
    font-size: 13px;
  }

  .osm-search input::placeholder {
    color: var(--ink-muted);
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
    min-width: 150px;
    max-width: 230px;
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

  .osm-color-bar {
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 10px 22px;
    border-bottom: 1px solid var(--chrome-fill);
    background: var(--chrome-fill-soft);
  }

  .osm-color-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }

  .osm-swatches {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .osm-swatch {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 30px;
    padding: 0 10px;
    border-radius: 999px;
    border: 1px solid var(--chrome-fill-strong);
    background: var(--chrome-fill);
    color: var(--ink-bright);
    font: inherit;
    font-size: 11.5px;
    font-weight: 650;
    cursor: pointer;
    transition: background-color 140ms ease, border-color 140ms ease;
  }

  .osm-swatch small {
    font-size: 10px;
    opacity: 0.65;
    font-variant-numeric: tabular-nums;
  }

  .osm-swatch.empty {
    opacity: 0.45;
  }

  .osm-swatch.active {
    background: var(--accent, #f2f2ee);
    color: var(--on-accent, #0a0a0a);
    border-color: transparent;
  }

  .osm-swatch-dot {
    width: 11px;
    height: 11px;
    border-radius: 50%;
    background: var(--swatch);
    box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.25) inset;
  }

  .osm-swatch-all {
    padding-inline: 12px;
  }

  .osm-color-selection {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    font-size: 11.5px;
    color: var(--ink-soft);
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
    min-width: 150px;
    display: inline-flex;
    align-items: center;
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

  .osm-mini-btn.danger {
    color: var(--danger-text, #ff6b63);
  }

  .osm-mini-btn.danger.confirming {
    background: rgba(255, 69, 58, 0.2);
    border-color: rgba(255, 69, 58, 0.5);
    color: var(--danger-text, #ff6b63);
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

  .osm-duration {
    font-variant-numeric: tabular-nums;
  }

  .osm-quality-badge {
    flex-shrink: 0;
    font-size: 10px;
    font-weight: 700;
    color: var(--ink-soft);
    text-transform: uppercase;
    letter-spacing: 0.04em;
    padding: 3px 6px;
    border-radius: 6px;
    background: var(--chrome-fill-soft);
    border: 1px solid var(--chrome-fill);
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

  .osm-icon-btn:hover {
    background: var(--chrome-fill-strong);
    color: var(--text, #f2f2ee);
  }

  .osm-icon-btn.danger:hover {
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
    width: 12px;
    height: 12px;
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
    .osm-color-bar,
    .osm-list-bar,
    .osm-footer {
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

    .osm-quality-row {
      flex-wrap: wrap;
    }

    .osm-select {
      max-width: 170px;
      min-width: 120px;
    }

    .osm-quality-badge {
      display: none;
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
      flex: 1 1 160px;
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

    .osm-color-bar {
      padding: 5px 16px;
      flex-direction: row;
      align-items: center;
      flex-wrap: wrap;
      gap: 4px 10px;
    }

    .osm-color-head {
      flex: 0 0 auto;
    }

    .osm-color-head .osm-control-label {
      display: none;
    }

    .osm-swatches {
      flex-wrap: nowrap;
      overflow-x: auto;
      padding-bottom: 1px;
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
