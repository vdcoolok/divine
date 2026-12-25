<script lang="ts">
  import { onDestroy, tick } from "svelte";
  import {
    addTracksToPlaylist,
    createPlaylist,
    getPlaylists,
    shufflePlaylist,
  } from "../api.ts";
  import type { DivinePlaylist, DivineTrack, PlaylistOrderMode } from "../api.ts";
  import { COLOR_BUCKETS } from "../colorSort.ts";
  import Icon from "./Icon.svelte";
  import FluidGlassSelect from "./FluidGlassSelect.svelte";
  import FluidGlassTabs from "./FluidGlassTabs.svelte";
  import { settingsStore } from "../settings.svelte.ts";
  import { rememberPlaylist } from "../cache.ts";
  import {
    OFFLINE_ORDER_OPTIONS,
    OFFLINE_QUALITY_OPTIONS,
    OFFLINE_SORT_OPTIONS,
    type OfflineSortId,
  } from "../offlinePlaylist.ts";

  let {
    rowCount,
    filteredCount,
    artists,
    qualityCounts,
    selectedTracks,
    query = $bindable(""),
    qualityFilter = $bindable("all"),
    artistFilter = $bindable("all"),
    colorFilter = $bindable("all"),
    sortMode = $bindable<OfflineSortId>("recent"),
    colorScanned,
    colorCounts,
    colorScanBusy,
    scanProgress,
    initialTab = "filters",
    onScanColors,
    onSelectVisible,
    onClearSelection,
    onClose,
    onToast,
    onOpenPlaylist,
  }: {
    rowCount: number;
    filteredCount: number;
    artists: { name: string; count: number }[];
    qualityCounts: Record<string, number>;
    selectedTracks: DivineTrack[];
    query?: string;
    qualityFilter?: string;
    artistFilter?: string;
    colorFilter?: string;
    sortMode?: OfflineSortId;
    colorScanned: boolean;
    colorCounts: Record<string, number>;
    colorScanBusy: boolean;
    scanProgress: { done: number; total: number };
    initialTab?: "filters" | "playlist";
    onScanColors: () => void;
    onSelectVisible: () => void;
    onClearSelection: () => void;
    onClose: () => void;
    onToast: (message: string) => void;
    onOpenPlaylist: (playlistId: string) => void;
  } = $props();

  const fluidTheme = $derived(settingsStore.value?.theme === "fluid");

  type Tab = "filters" | "playlist";

  let tab = $state<Tab>(initialTab === "playlist" ? "playlist" : "filters");
  let playlistTab = $state<"new" | "existing">("new");
  let newPlaylistName = $state("Offline songs");
  let newOrder = $state<PlaylistOrderMode>("keep");
  let existingPlaylistId = $state("");
  let playlists = $state<DivinePlaylist[]>([]);
  let playlistsLoading = $state(false);
  let playlistsLoaded = $state(false);
  let busy = $state(false);
  let error = $state("");

  let sheetEl = $state<HTMLDivElement | undefined>();
  let closing = $state(false);
  let dragY = $state(0);
  let dragging = $state(false);
  let pointerId = $state<number | null>(null);
  let dragStartY = 0;
  let dragStartTime = 0;
  let suppressClickUntil = 0;
  let closeTimer: ReturnType<typeof setTimeout> | undefined;

  const backdropDim = $derived(Math.max(0.15, 0.55 - dragY / 900));
  const selectedCount = $derived(selectedTracks.length);
  const hasFilters = $derived(
    query.trim() !== "" ||
      qualityFilter !== "all" ||
      artistFilter !== "all" ||
      colorFilter !== "all",
  );

  $effect(() => {
    if (!sheetEl) return;
    void tick().then(() => sheetEl?.focus({ preventScroll: true }));
  });

  onDestroy(() => {
    if (closeTimer) clearTimeout(closeTimer);
  });

  function errorMessage(e: unknown, fallback: string): string {
    if (typeof e === "string" && e.trim()) return e;
    if (e && typeof e === "object" && "message" in e) {
      const message = (e as { message?: unknown }).message;
      if (typeof message === "string" && message.trim()) return message;
    }
    return fallback;
  }

  function clearFilters() {
    query = "";
    qualityFilter = "all";
    artistFilter = "all";
    colorFilter = "all";
  }

  function dismiss(after?: () => void) {
    if (closing) return;
    closing = true;
    dragging = false;
    dragY = 0;
    closeTimer = setTimeout(() => {
      onClose();
      after?.();
    }, 230);
  }

  function onSheetKeydown(e: KeyboardEvent) {
    if (e.key === "Escape" && !busy && !closing) {
      e.stopPropagation();
      dismiss();
    }
  }

  function onDragStart(e: PointerEvent) {
    if (busy || closing || e.button !== 0) return;
    const target = e.target as HTMLElement;
    const zone = target.closest(".opt-drag-zone");
    if (!zone) return;
    if (target.closest("button:not(.opt-handle-btn), input, textarea, select, a, label")) return;
    dragging = true;
    pointerId = e.pointerId;
    dragStartY = e.clientY;
    dragStartTime = performance.now();
    dragY = 0;
    sheetEl?.setPointerCapture(e.pointerId);
  }

  function onDragMove(e: PointerEvent) {
    if (!dragging || e.pointerId !== pointerId) return;
    dragY = Math.max(0, e.clientY - dragStartY);
  }

  function onDragEnd(e: PointerEvent) {
    if (!dragging || e.pointerId !== pointerId) return;
    const elapsed = Math.max(1, performance.now() - dragStartTime);
    const velocity = dragY / elapsed;
    const moved = dragY;
    dragging = false;
    pointerId = null;
    if (sheetEl?.hasPointerCapture(e.pointerId)) sheetEl.releasePointerCapture(e.pointerId);
    if (moved > 110 || (moved > 36 && velocity > 0.55)) {
      suppressClickUntil = Date.now() + 250;
      dismiss();
    } else {
      if (moved > 8) suppressClickUntil = Date.now() + 250;
      dragY = 0;
    }
  }

  function onDragCancel(e: PointerEvent) {
    if (!dragging || e.pointerId !== pointerId) return;
    dragging = false;
    pointerId = null;
    dragY = 0;
    if (sheetEl?.hasPointerCapture(e.pointerId)) sheetEl.releasePointerCapture(e.pointerId);
  }

  function onHandleTap() {
    if (busy || closing || Date.now() < suppressClickUntil) return;
    dismiss();
  }

  function selectTab(next: Tab) {
    if (busy || closing) return;
    tab = next;
    error = "";
    if (next === "playlist" && playlistTab === "existing") void loadPlaylists();
  }

  async function loadPlaylists() {
    if (playlistsLoading) return;
    playlistsLoading = true;
    try {
      const list = await getPlaylists();
      playlists = (list ?? []).filter((playlist) => !playlist.archived);
      if (!playlists.some((playlist) => playlist.id === existingPlaylistId)) {
        existingPlaylistId = playlists[0]?.id ?? "";
      }
      playlistsLoaded = true;
    } catch {
      playlists = [];
    } finally {
      playlistsLoading = false;
    }
  }

  function pickPlaylistTab(next: "new" | "existing") {
    playlistTab = next;
    error = "";
    if (next === "existing" && !playlistsLoaded) void loadPlaylists();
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
      const added = await addTracksToPlaylist(created.id, selectedTracks);
      const finalPlaylist = added.playlist ?? created;
      if (newOrder !== "keep") {
        try {
          await shufflePlaylist(created.id, newOrder);
        } catch {
          // The playlist still exists with the selected songs in the added order.
        }
      }
      rememberPlaylist(finalPlaylist);
      onToast(`Created "${name}" with ${selectedTracks.length} ${selectedTracks.length === 1 ? "song" : "songs"}`);
      onClearSelection();
      onClose();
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
      error = "Select at least one offline song.";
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
      onToast(
        added > 0
          ? `Added ${added} ${added === 1 ? "song" : "songs"} to ${target?.name ?? "playlist"}`
          : `Those songs are already in ${target?.name ?? "that playlist"}`,
      );
      if (added > 0) onClearSelection();
    } catch (e) {
      error = errorMessage(e, "Could not add the songs to that playlist.");
    } finally {
      busy = false;
    }
  }
</script>

<div
  class="opt-backdrop"
  class:closing
  role="presentation"
  style="--opt-dim:{backdropDim}"
  onclick={(e) => { if (e.target === e.currentTarget && !busy && !closing) dismiss(); }}
>
  <div
    class="opt-sheet"
    class:dragging
    class:closing
    bind:this={sheetEl}
    style:transform={dragY > 0 ? `translateY(${dragY}px)` : null}
    role="dialog"
    aria-modal="true"
    aria-label="Offline songs tools"
    tabindex="-1"
    onkeydown={onSheetKeydown}
    onpointerdown={onDragStart}
    onpointermove={onDragMove}
    onpointerup={onDragEnd}
    onpointercancel={onDragCancel}
  >
    <button type="button" class="opt-handle-btn opt-drag-zone" aria-label="Close offline song tools" onclick={onHandleTap}>
      <span class="opt-handle" aria-hidden="true"></span>
    </button>
    <div class="opt-head opt-drag-zone">
      <div class="opt-head-copy">
        <span class="opt-eyebrow">Offline tools</span>
        <h2 class="opt-title">Offline songs</h2>
      </div>
      <button type="button" class="opt-close" aria-label="Close" onclick={() => dismiss()} disabled={busy || closing}>
        <Icon name="close" size={18} />
      </button>
    </div>

    {#if fluidTheme}
      <FluidGlassTabs
        ariaLabel="Offline tool sections"
        value={tab}
        size="md"
        options={[
          { value: "filters", label: "Filter & sort" },
          { value: "playlist", label: "Add to playlist" },
        ]}
        onChange={(value) => selectTab(value as Tab)}
      />
    {:else}
      <div class="opt-tabs" role="tablist" aria-label="Offline tool sections">
        <button
          type="button"
          role="tab"
          class:active={tab === "filters"}
          aria-selected={tab === "filters"}
          onclick={() => selectTab("filters")}
        >Filter &amp; sort</button>
        <button
          type="button"
          role="tab"
          class:active={tab === "playlist"}
          aria-selected={tab === "playlist"}
          onclick={() => selectTab("playlist")}
        >Add to playlist</button>
      </div>
    {/if}

    <div class="opt-body">
      {#if tab === "filters"}
        <section class="opt-section">
          <label class="opt-field">
            <span>Search</span>
            <div class="opt-search">
              <Icon name="search" size={15} />
              <input
                type="search"
                bind:value={query}
                placeholder="Search offline songs"
                aria-label="Search offline songs"
                autocomplete="off"
                spellcheck="false"
              />
            </div>
          </label>
        </section>

        <section class="opt-section">
          <h3>File quality</h3>
          <div class="opt-chips" role="group" aria-label="Filter by file quality">
            {#each OFFLINE_QUALITY_OPTIONS as option (option.value)}
              <button
                type="button"
                class="opt-chip"
                class:active={qualityFilter === option.value}
                aria-pressed={qualityFilter === option.value}
                onclick={() => (qualityFilter = option.value)}
              >
                {option.short === "All" ? "All" : option.label}
                <span class="opt-chip-count">{qualityCounts[option.value] ?? 0}</span>
              </button>
            {/each}
          </div>
        </section>

        <section class="opt-section">
          <h3>Artist</h3>
          {#if fluidTheme}
            <FluidGlassSelect
              label="Filter by artist"
              value={artistFilter}
              width="100%"
              options={[
                { value: "all", label: `All artists (${rowCount})` },
                ...artists.map((artist) => ({ value: artist.name, label: `${artist.name} (${artist.count})` })),
              ]}
              onChange={(value) => (artistFilter = value)}
            />
          {:else}
            <select class="opt-select" bind:value={artistFilter} aria-label="Filter by artist">
              <option value="all">All artists ({rowCount})</option>
              {#each artists as artist (artist.name)}
                <option value={artist.name}>{artist.name} ({artist.count})</option>
              {/each}
            </select>
          {/if}
        </section>

        <section class="opt-section">
          <h3>Sort</h3>
          <div class="opt-chips" role="group" aria-label="Sort offline songs">
            {#each OFFLINE_SORT_OPTIONS as option (option.value)}
              <button
                type="button"
                class="opt-chip"
                class:active={sortMode === option.value}
                aria-pressed={sortMode === option.value}
                onclick={() => (sortMode = option.value)}
              >{option.label}</button>
            {/each}
          </div>
        </section>

        <section class="opt-section">
          <h3>Thumbnail color</h3>
          <p class="opt-hint">Reads each song thumbnail and filters by its dominant color.</p>
          {#if !colorScanned}
            <button
              type="button"
              class="opt-btn primary"
              disabled={colorScanBusy || rowCount === 0}
              onclick={onScanColors}
            >
              {colorScanBusy
                ? `Scanning ${scanProgress.done}/${scanProgress.total || "…"}`
                : "Scan thumbnail colors"}
            </button>
          {:else}
            <div class="opt-swatches" role="group" aria-label="Filter by thumbnail color">
              <button
                type="button"
                class="opt-swatch opt-swatch-all"
                class:active={colorFilter === "all"}
                aria-pressed={colorFilter === "all"}
                onclick={() => (colorFilter = "all")}
              >
                <span class="opt-swatch-dot all"></span>
                <span class="opt-swatch-label">All colors</span>
                <span class="opt-swatch-count">{rowCount}</span>
              </button>
              {#each COLOR_BUCKETS as bucket (bucket.id)}
                {@const count = colorCounts[bucket.id] ?? 0}
                <button
                  type="button"
                  class="opt-swatch"
                  class:active={colorFilter === bucket.id}
                  class:empty={count === 0}
                  aria-pressed={colorFilter === bucket.id}
                  aria-label={`${bucket.label}: ${count} songs`}
                  title={`${bucket.label} · ${count}`}
                  onclick={() => (colorFilter = bucket.id)}
                  style="--swatch:{bucket.sample}"
                >
                  <span class="opt-swatch-dot"></span>
                  <span class="opt-swatch-label">{bucket.label}</span>
                  <span class="opt-swatch-count">{count}</span>
                </button>
              {/each}
            </div>
            <div class="opt-row-actions">
              <button
                type="button"
                class="opt-btn"
                disabled={colorScanBusy || rowCount === 0}
                onclick={onScanColors}
              >{colorScanBusy ? "Scanning…" : "Rescan colors"}</button>
            </div>
          {/if}
        </section>

        <section class="opt-section">
          <h3>Selection</h3>
          <p class="opt-hint">
            {filteredCount} of {rowCount} {rowCount === 1 ? "song" : "songs"} shown{hasFilters ? " with current filters" : ""}.
          </p>
          <div class="opt-row-actions">
            <button
              type="button"
              class="opt-btn"
              disabled={filteredCount === 0}
              onclick={onSelectVisible}
            >Select {filteredCount} shown</button>
            {#if selectedCount > 0}
              <button type="button" class="opt-btn" onclick={onClearSelection}>
                Clear {selectedCount} selected
              </button>
            {/if}
            {#if hasFilters}
              <button type="button" class="opt-btn" onclick={clearFilters}>Clear filters</button>
            {/if}
          </div>
        </section>
      {:else}
        <section class="opt-section">
          <div class="opt-selected-line">
            <strong>{selectedCount}</strong>
            {selectedCount === 1 ? "song selected" : "songs selected"}
          </div>
          {#if selectedCount === 0}
            <p class="opt-hint">Select songs on the playlist page first, then add them to a playlist here.</p>
          {/if}
          {#if fluidTheme}
            <FluidGlassTabs
              ariaLabel="Add offline songs to a playlist"
              value={playlistTab}
              options={[
                { value: "new", label: "New playlist" },
                { value: "existing", label: "Existing playlist" },
              ]}
              onChange={(value) => pickPlaylistTab(value as "new" | "existing")}
            />
          {:else}
            <div class="opt-subtabs" role="tablist" aria-label="Add offline songs to a playlist">
              <button
                type="button"
                role="tab"
                class="opt-subtab"
                class:active={playlistTab === "new"}
                aria-selected={playlistTab === "new"}
                onclick={() => pickPlaylistTab("new")}
              >New playlist</button>
              <button
                type="button"
                role="tab"
                class="opt-subtab"
                class:active={playlistTab === "existing"}
                aria-selected={playlistTab === "existing"}
                onclick={() => pickPlaylistTab("existing")}
              >Existing playlist</button>
            </div>
          {/if}
        </section>

        {#if playlistTab === "new"}
          <section class="opt-section">
            <label class="opt-field">
              <span>Name</span>
              <input
                type="text"
                bind:value={newPlaylistName}
                placeholder="Playlist name"
                aria-label="New playlist name"
                autocomplete="off"
              />
            </label>
            <div class="opt-field">
              <span>Order</span>
              <div class="opt-chips" role="group" aria-label="Playlist order">
                {#each OFFLINE_ORDER_OPTIONS as option (option.value)}
                  <button
                    type="button"
                    class="opt-chip"
                    class:active={newOrder === option.value}
                    aria-pressed={newOrder === option.value}
                    onclick={() => (newOrder = option.value)}
                  >{option.label}</button>
                {/each}
              </div>
            </div>
            <div class="opt-row-actions">
              <button
                type="button"
                class="opt-btn primary"
                disabled={busy || selectedCount === 0 || !newPlaylistName.trim()}
                onclick={() => void createPlaylistWithSelected()}
              >
                {#if busy}
                  Working…
                {:else}
                  <Icon name="plus" size={16} />
                  Create with {selectedCount || 0}
                {/if}
              </button>
            </div>
          </section>
        {:else}
          <section class="opt-section">
            <label class="opt-field">
              <span>Playlist</span>
              {#if fluidTheme}
                <FluidGlassSelect
                  label="Choose playlist"
                  value={existingPlaylistId}
                  placeholder={playlistsLoading ? "Loading playlists…" : "Choose a playlist"}
                  disabled={playlistsLoading || playlists.length === 0}
                  width="100%"
                  options={playlists.map((playlist) => ({
                    value: playlist.id,
                    label: `${playlist.name} (${playlist.track_count ?? 0})`,
                  }))}
                  onChange={(value) => (existingPlaylistId = value)}
                />
              {:else}
                <select
                  class="opt-select"
                  bind:value={existingPlaylistId}
                  disabled={playlistsLoading || playlists.length === 0}
                  aria-label="Choose playlist"
                >
                  {#if playlists.length === 0}
                    <option value="">{playlistsLoading ? "Loading playlists…" : "No playlists yet"}</option>
                  {:else}
                    {#each playlists as playlist (playlist.id)}
                      <option value={playlist.id}>{playlist.name} ({playlist.track_count ?? 0})</option>
                    {/each}
                  {/if}
                </select>
              {/if}
            </label>
            <div class="opt-row-actions">
              <button
                type="button"
                class="opt-btn primary"
                disabled={busy || selectedCount === 0 || !existingPlaylistId}
                onclick={() => void addToExistingPlaylist()}
              >
                {#if busy}
                  Working…
                {:else}
                  <Icon name="plus" size={16} />
                  Add {selectedCount || 0} selected
                {/if}
              </button>
            </div>
          </section>
        {/if}
      {/if}

      {#if error}
        <p class="opt-error" role="alert">{error}</p>
      {/if}
    </div>
  </div>
</div>

<style>
  .opt-backdrop {
    position: fixed;
    inset: 0;
    z-index: 130;
    background: rgba(0, 0, 0, var(--opt-dim, 0.55));
    display: flex;
    align-items: flex-end;
    justify-content: center;
    padding: 0 10px calc(10px + env(safe-area-inset-bottom, 0px));
    animation: opt-fade 200ms ease both;
  }

  .opt-backdrop.closing {
    pointer-events: none;
    animation: opt-fade-out 210ms ease both;
  }

  .opt-sheet {
    width: min(560px, 100%);
    max-height: min(86vh, 760px);
    max-height: min(86dvh, 760px);
    display: flex;
    flex-direction: column;
    padding: 4px 12px 14px;
    border-radius: 24px;
    background: var(--float, #1c1c1c);
    border: 1px solid var(--chrome-fill-strong);
    box-shadow: var(--shadow-float);
    animation: opt-up 260ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
    transition: transform 220ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1));
    outline: none;
  }

  .opt-sheet.dragging {
    transition: none;
  }

  .opt-sheet.closing {
    animation: opt-down 220ms cubic-bezier(0.4, 0, 1, 1) both;
  }

  @keyframes opt-fade {
    from { opacity: 0; }
    to { opacity: 1; }
  }

  @keyframes opt-fade-out {
    from { opacity: 1; }
    to { opacity: 0; }
  }

  @keyframes opt-up {
    from { transform: translateY(100%); }
    to { transform: translateY(0); }
  }

  @keyframes opt-down {
    from { transform: translateY(0); }
    to { transform: translateY(110%); }
  }

  .opt-handle-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 100%;
    height: 28px;
    flex: 0 0 auto;
    margin: 0 0 2px;
    padding: 0;
    border: none;
    background: transparent;
    cursor: grab;
    touch-action: none;
  }

  .opt-handle-btn:active {
    cursor: grabbing;
  }

  .opt-handle {
    width: 38px;
    height: 4px;
    border-radius: 2px;
    background: var(--chrome-border-strong);
    flex: 0 0 auto;
  }

  .opt-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
    padding: 0 4px 10px;
    touch-action: none;
  }

  .opt-eyebrow {
    display: block;
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 1.4px;
    text-transform: uppercase;
    color: var(--text-2, #8c8c87);
  }

  .opt-title {
    margin: 2px 0 0;
    font-size: 20px;
    line-height: 1.2;
    letter-spacing: -0.01em;
  }

  .opt-close {
    flex: 0 0 auto;
    width: 36px;
    height: 36px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border: 1px solid var(--chrome-fill-strong);
    border-radius: 50%;
    background: var(--chrome-fill);
    color: inherit;
    cursor: pointer;
  }

  .opt-close:disabled {
    opacity: 0.45;
    cursor: default;
  }

  .opt-tabs {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 4px;
    padding: 4px;
    margin-bottom: 10px;
    border-radius: 14px;
    background: var(--recessed, #030303);
    box-shadow: var(--shadow-dn);
    flex: 0 0 auto;
  }

  .opt-tabs button {
    height: 36px;
    border: none;
    border-radius: 10px;
    background: transparent;
    color: var(--text-2, #8c8c87);
    font-size: 12.5px;
    font-weight: 600;
    cursor: pointer;
  }

  .opt-tabs button.active {
    background: var(--chrome-fill-stronger);
    color: var(--text, #f2f2ee);
  }

  .opt-body {
    overflow-y: auto;
    overscroll-behavior: contain;
    -webkit-overflow-scrolling: touch;
    padding: 2px 4px 4px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .opt-section {
    padding: 14px;
    border-radius: 16px;
    border: 1px solid var(--chrome-fill-strong);
    background: var(--chrome-fill-soft);
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .opt-section h3 {
    margin: 0;
    font-size: 15px;
    letter-spacing: -0.01em;
  }

  .opt-hint {
    margin: 0;
    font-size: 12.5px;
    line-height: 1.45;
    color: var(--text-2, #8c8c87);
  }

  .opt-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .opt-chip {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 34px;
    padding: 0 13px;
    border: 1px solid var(--chrome-fill-strong);
    border-radius: 17px;
    background: var(--chrome-fill);
    color: var(--text-2, #8c8c87);
    font-size: 12.5px;
    font-weight: 600;
    cursor: pointer;
  }

  .opt-chip.active {
    background: var(--accent, #f2f2ee);
    color: var(--on-accent, #0a0a0a);
    border-color: transparent;
  }

  .opt-chip-count {
    display: inline-grid;
    place-items: center;
    min-width: 18px;
    height: 18px;
    padding: 0 5px;
    border-radius: 9px;
    background: var(--chrome-fill-stronger);
    color: inherit;
    font-size: 10.5px;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }

  .opt-chip.active .opt-chip-count {
    background: rgba(0, 0, 0, 0.14);
  }

  .opt-field {
    display: flex;
    flex-direction: column;
    gap: 6px;
    font-size: 12px;
    font-weight: 700;
    color: var(--text-2, #8c8c87);
  }

  .opt-field input,
  .opt-field select,
  .opt-select {
    width: 100%;
    box-sizing: border-box;
    border: 1px solid var(--chrome-fill-strong);
    border-radius: 12px;
    background: var(--bg, #0a0a0a);
    color: var(--text, #f2f2ee);
    font: inherit;
    font-size: 14px;
    font-weight: 500;
    padding: 10px 12px;
    outline: none;
  }

  .opt-search {
    display: flex;
    align-items: center;
    gap: 8px;
    border: 1px solid var(--chrome-fill-strong);
    border-radius: 12px;
    background: var(--bg, #0a0a0a);
    padding: 0 12px;
    color: var(--text-2, #8c8c87);
  }

  .opt-search input {
    border: none;
    background: transparent;
    padding: 10px 0;
    flex: 1;
    min-width: 0;
  }

  .opt-row-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .opt-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 7px;
    min-height: 40px;
    padding: 0 16px;
    border: 1px solid var(--chrome-fill-strong);
    border-radius: 13px;
    background: var(--chrome-fill);
    color: var(--text, #f2f2ee);
    font-size: 13px;
    font-weight: 700;
    cursor: pointer;
  }

  .opt-btn.primary {
    background: var(--accent, #f2f2ee);
    color: var(--on-accent, #0a0a0a);
    border-color: transparent;
  }

  .opt-btn:disabled {
    opacity: 0.42;
    cursor: default;
  }

  .opt-swatches {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 6px;
  }

  .opt-swatch {
    display: flex;
    align-items: center;
    gap: 7px;
    padding: 8px 10px;
    border: 1px solid var(--chrome-fill-strong);
    border-radius: 12px;
    background: var(--chrome-fill);
    color: var(--text-2, #8c8c87);
    font-size: 11.5px;
    font-weight: 700;
    cursor: pointer;
    text-align: left;
  }

  .opt-swatch.active {
    border-color: var(--text, #f2f2ee);
    color: var(--text, #f2f2ee);
  }

  .opt-swatch.empty {
    opacity: 0.5;
  }

  .opt-swatch-dot {
    width: 18px;
    height: 18px;
    flex: 0 0 auto;
    border-radius: 50%;
    background: var(--swatch);
    box-shadow: 0 2px 6px rgba(0, 0, 0, 0.35);
  }

  .opt-swatch-dot.all {
    background: conic-gradient(#ff4d4d, #ff9838, #ffd84d, #4dd67a, #3ad6c8, #4d9bff, #a45cff, #ff5c9a, #ff4d4d);
  }

  .opt-swatch-label {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .opt-swatch-count {
    font-size: 10.5px;
    font-variant-numeric: tabular-nums;
    opacity: 0.75;
  }

  .opt-selected-line {
    display: flex;
    align-items: baseline;
    gap: 6px;
    font-size: 13px;
    font-weight: 600;
    color: var(--text-2, #8c8c87);
  }

  .opt-selected-line strong {
    font-size: 20px;
    color: var(--text, #f2f2ee);
  }

  .opt-subtabs {
    display: flex;
    gap: 6px;
  }

  .opt-subtab {
    flex: 1;
    height: 36px;
    border: 1px solid var(--chrome-fill-strong);
    border-radius: 12px;
    background: var(--chrome-fill);
    color: var(--text-2, #8c8c87);
    font-size: 12.5px;
    font-weight: 700;
    cursor: pointer;
  }

  .opt-subtab.active {
    background: var(--chrome-fill-stronger);
    color: var(--text, #f2f2ee);
  }

  .opt-error {
    margin: 0;
    font-size: 12.5px;
    font-weight: 700;
    color: var(--danger-text, #ff6961);
  }

  @media (max-width: 640px) {
    .opt-backdrop {
      padding: 0;
    }

    .opt-sheet {
      width: 100%;
      max-width: none;
      max-height: min(88dvh, 760px);
      border-radius: 22px 22px 0 0;
      border-left: none;
      border-right: none;
      border-bottom: none;
      padding: 4px 12px calc(14px + env(safe-area-inset-bottom, 0px));
    }

    .opt-handle-btn {
      height: 32px;
    }
  }
</style>
