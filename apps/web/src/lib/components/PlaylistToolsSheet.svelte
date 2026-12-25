<script lang="ts">
  import { onDestroy, tick, untrack } from "svelte";
  import {
    clonePlaylist,
    getPlaylistTracks,
    getPlaylists,
    mergePlaylists,
    setPlaylistTrackOrder,
    shufflePlaylist,
    updatePlaylistDetails,
  } from "../api.ts";
  import type { DivinePlaylist, DivineTrack, PlaylistOrderMode } from "../api.ts";
  import { bucketForHue, COLOR_BUCKETS, hueDistance, mapThumbnailHues } from "../colorSort.ts";
  import Icon from "./Icon.svelte";
  import FluidGlassTabs from "./FluidGlassTabs.svelte";
  import { settingsStore } from "../settings.svelte.ts";
  import { rememberPlaylist } from "../cache.ts";

  let {
    playlist,
    onClose,
    onUpdated,
    onOpenPlaylist,
    onReload,
    onToast,
  }: {
    playlist: DivinePlaylist;
    onClose: () => void;
    onUpdated: (playlist: DivinePlaylist) => void;
    onOpenPlaylist: (playlistId: string) => void;
    onReload: () => void;
    onToast: (message: string) => void;
  } = $props();

  const fluidTheme = $derived(settingsStore.value?.theme === "fluid");

  type Tab = "organize" | "clone" | "merge" | "details";

  const initial = untrack(() => playlist);

  let tab = $state<Tab>("organize");
  let busy = $state(false);
  let error = $state("");

  let name = $state(initial.name);
  let description = $state(initial.description ?? "");
  let thumbnail = $state(initial.thumbnail ?? "");

  let sortMode = $state<PlaylistOrderMode>("shuffle");

  let scanBusy = $state(false);
  let scanProgress = $state({ done: 0, total: 0 });
  let scannedTracks = $state<DivineTrack[]>([]);
  let hueByTrack = $state(new Map<string, number | null>());
  let selectedColor = $state<string>("pink");
  let colorScanned = $state(false);

  let cloneTracks = $state<DivineTrack[]>([]);
  let cloneTracksLoading = $state(false);
  let cloneSelected = $state<string[]>([]);
  let cloneName = $state(`${initial.name} Copy`);
  let cloneThumb = $state(initial.thumbnail ?? "");
  let cloneMode = $state<PlaylistOrderMode>("keep");

  let coverInput = $state<HTMLInputElement | undefined>();
  let coverTarget = $state<"clone" | "details">("clone");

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

  $effect(() => {
    if (!sheetEl) return;
    void tick().then(() => sheetEl?.focus({ preventScroll: true }));
  });

  function onSheetKeydown(e: KeyboardEvent) {
    if (e.key === "Escape" && !busy && !closing) {
      e.stopPropagation();
      dismiss();
    }
  }

  onDestroy(() => {
    if (closeTimer) clearTimeout(closeTimer);
  });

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

  function onDragStart(e: PointerEvent) {
    if (busy || closing || e.button !== 0) return;
    const target = e.target as HTMLElement;
    const zone = target.closest(".pt-drag-zone");
    if (!zone) return;
    if (target.closest("button:not(.pt-handle-btn), input, textarea, select, a, label")) return;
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

  function chooseCover(target: "clone" | "details") {
    coverTarget = target;
    if (!coverInput) return;
    coverInput.value = "";
    coverInput.click();
  }

  async function handleCoverFile(file: File | undefined) {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      error = "Choose an image file.";
      return;
    }
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ""));
        reader.onerror = () => reject(new Error("Could not read image"));
        reader.readAsDataURL(file);
      });
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error("Could not decode image"));
        img.src = dataUrl;
      });
      const size = 512;
      const scale = Math.min(1, size / Math.max(img.width || 1, img.height || 1));
      const w = Math.max(1, Math.round((img.width || 1) * scale));
      const h = Math.max(1, Math.round((img.height || 1) * scale));
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Could not process image");
      ctx.drawImage(img, 0, 0, w, h);
      const resized = canvas.toDataURL("image/jpeg", 0.86);
      if (coverTarget === "clone") cloneThumb = resized;
      else thumbnail = resized;
      error = "";
    } catch (e) {
      error = errorMessage(e, "Could not load that image.");
    }
  }

  let otherPlaylists = $state<DivinePlaylist[]>([]);
  let mergeLoading = $state(false);
  let mergeIds = $state<string[]>([]);
  let mergeName = $state(`${initial.name} Mix`);
  let mergeMode = $state<PlaylistOrderMode>("keep");

  const selectedBucket = $derived(COLOR_BUCKETS.find((bucket) => bucket.id === selectedColor) ?? COLOR_BUCKETS[0]);

  const colorCounts = $derived.by(() => {
    const counts: Record<string, number> = {};
    if (!colorScanned) return counts;
    for (const track of scannedTracks) {
      const bucket = bucketForHue(hueByTrack.get(track.id) ?? null);
      if (bucket) counts[bucket.id] = (counts[bucket.id] ?? 0) + 1;
    }
    return counts;
  });

  const selectedColorTracks = $derived.by(() => {
    if (!colorScanned) return [];
    return scannedTracks.filter((track) => bucketForHue(hueByTrack.get(track.id) ?? null)?.id === selectedColor);
  });

  function errorMessage(e: unknown, fallback: string): string {
    if (typeof e === "string" && e.trim()) return e;
    if (e && typeof e === "object" && "message" in e) {
      const message = (e as { message?: unknown }).message;
      if (typeof message === "string" && message.trim()) return message;
    }
    return fallback;
  }

  function toggleCloneTrack(id: string) {
    cloneSelected = cloneSelected.includes(id)
      ? cloneSelected.filter((value) => value !== id)
      : [...cloneSelected, id];
  }

  function toggleMergePlaylist(id: string) {
    mergeIds = mergeIds.includes(id)
      ? mergeIds.filter((value) => value !== id)
      : [...mergeIds, id];
  }

  async function selectTab(next: Tab) {
    if (tab === next) return;
    tab = next;
    error = "";
    if (next === "clone" && cloneTracks.length === 0 && !cloneTracksLoading) {
      cloneTracksLoading = true;
      try {
        const list = await getPlaylistTracks(playlist.id);
        cloneTracks = list ?? [];
        cloneSelected = cloneTracks.map((track) => track.id);
      } catch (e) {
        error = errorMessage(e, "Could not load the songs in this playlist.");
      } finally {
        cloneTracksLoading = false;
      }
    }
    if (next === "merge" && otherPlaylists.length === 0 && !mergeLoading) {
      mergeLoading = true;
      try {
        const list = await getPlaylists();
        otherPlaylists = (list ?? []).filter((item) => item.id !== playlist.id && !item.archived);
      } catch (e) {
        error = errorMessage(e, "Could not load your playlists.");
      } finally {
        mergeLoading = false;
      }
    }
  }

  async function saveDetails() {
    if (busy) return;
    const trimmed = name.trim();
    if (!trimmed) {
      error = "Playlist name cannot be empty.";
      return;
    }
    busy = true;
    error = "";
    try {
      const updated = await updatePlaylistDetails(playlist.id, {
        name: trimmed,
        description,
        thumbnail: thumbnail.trim(),
      });
      onUpdated(updated);
      onToast("Playlist updated");
      dismiss();
    } catch (e) {
      error = errorMessage(e, "Could not save changes.");
    } finally {
      busy = false;
    }
  }

  async function applySort() {
    if (busy) return;
    busy = true;
    error = "";
    try {
      await shufflePlaylist(playlist.id, sortMode);
      onReload();
      const labels: Record<string, string> = {
        shuffle: "Shuffled playlist",
        smart: "Smart shuffle applied",
        artist: "Sorted by artist",
        title: "Sorted by title",
        album: "Sorted by album",
        duration: "Sorted by duration",
      };
      onToast(labels[sortMode] ?? "Playlist reordered");
      dismiss();
    } catch (e) {
      error = errorMessage(e, "Could not reorder this playlist.");
    } finally {
      busy = false;
    }
  }

  async function scanColors() {
    if (scanBusy) return;
    scanBusy = true;
    error = "";
    colorScanned = false;
    scanProgress = { done: 0, total: 0 };
    try {
      const list = (await getPlaylistTracks(playlist.id)) ?? [];
      scannedTracks = list;
      const hues = await mapThumbnailHues(list, (done, total) => {
        scanProgress = { done, total };
      });
      hueByTrack = hues;
      colorScanned = true;
      const firstNonEmpty = COLOR_BUCKETS.find((bucket) => {
        for (const track of list) {
          if (bucketForHue(hues.get(track.id) ?? null)?.id === bucket.id) return true;
        }
        return false;
      });
      if (firstNonEmpty) selectedColor = firstNonEmpty.id;
    } catch (e) {
      error = errorMessage(e, "Could not analyze thumbnail colors.");
    } finally {
      scanBusy = false;
    }
  }

  async function collectColorPlaylist() {
    if (busy || selectedColorTracks.length === 0) return;
    busy = true;
    error = "";
    try {
      const created = await clonePlaylist(
        playlist.id,
        `${playlist.name} · ${selectedBucket.label}`,
        selectedColorTracks.map((track) => track.id),
        "keep",
      );
      rememberPlaylist(created);
      onToast(`Created ${selectedBucket.label} playlist`);
      dismiss(() => onOpenPlaylist(created.id));
    } catch (e) {
      error = errorMessage(e, "Could not create the color playlist.");
    } finally {
      busy = false;
    }
  }

  async function sortByColor() {
    if (busy || !colorScanned || scannedTracks.length === 0) return;
    busy = true;
    error = "";
    try {
      const ordered = [...scannedTracks].sort((a, b) => {
        const ha = hueByTrack.get(a.id) ?? null;
        const hb = hueByTrack.get(b.id) ?? null;
        if (ha === null && hb === null) return 0;
        if (ha === null) return 1;
        if (hb === null) return -1;
        return hueDistance(ha, selectedBucket.hue) - hueDistance(hb, selectedBucket.hue);
      });
      const updated = await setPlaylistTrackOrder(playlist.id, ordered.map((track) => track.id));
      if (updated) onUpdated(updated);
      onReload();
      onToast(`Sorted by closeness to ${selectedBucket.label.toLowerCase()}`);
      dismiss();
    } catch (e) {
      error = errorMessage(e, "Could not sort by color.");
    } finally {
      busy = false;
    }
  }

  async function runClone() {
    if (busy) return;
    const trimmed = cloneName.trim();
    if (!trimmed) {
      error = "Give the copy a name.";
      return;
    }
    if (cloneSelected.length === 0) {
      error = "Select at least one song.";
      return;
    }
    busy = true;
    error = "";
    try {
      const orderedIds = cloneTracks
        .map((track) => track.id)
        .filter((id) => cloneSelected.includes(id));
      const created = await clonePlaylist(playlist.id, trimmed, orderedIds, cloneMode);
      let finalPlaylist = created;
      if (cloneThumb.trim() && cloneThumb.trim() !== (playlist.thumbnail ?? "")) {
        try {
          const updated = await updatePlaylistDetails(created.id, { thumbnail: cloneThumb.trim() });
          finalPlaylist = updated;
          onUpdated(updated);
        } catch {}
      }
      rememberPlaylist(finalPlaylist);
      onToast("Playlist cloned");
      dismiss(() => onOpenPlaylist(created.id));
    } catch (e) {
      error = errorMessage(e, "Could not clone this playlist.");
    } finally {
      busy = false;
    }
  }

  async function runMerge() {
    if (busy) return;
    if (mergeIds.length === 0) {
      error = "Pick at least one more playlist.";
      return;
    }
    const trimmed = mergeName.trim();
    if (!trimmed) {
      error = "Give the merged playlist a name.";
      return;
    }
    busy = true;
    error = "";
    try {
      const created = await mergePlaylists([playlist.id, ...mergeIds], trimmed, mergeMode, null);
      rememberPlaylist(created);
      onToast("Merged playlist created");
      dismiss(() => onOpenPlaylist(created.id));
    } catch (e) {
      error = errorMessage(e, "Could not merge those playlists.");
    } finally {
      busy = false;
    }
  }

  const orderOptions: { value: PlaylistOrderMode; label: string }[] = [
    { value: "keep", label: "Keep order" },
    { value: "shuffle", label: "Shuffle" },
    { value: "smart", label: "Smart shuffle" },
  ];
</script>

<div
  class="pt-backdrop"
  class:closing
  role="presentation"
  style="--pt-dim:{backdropDim}"
  onclick={(e) => { if (e.target === e.currentTarget && !busy && !closing) dismiss(); }}
>
  <div
    class="pt-sheet"
    class:dragging
    class:closing
    bind:this={sheetEl}
    style:transform={dragY > 0 ? `translateY(${dragY}px)` : null}
    role="dialog"
    aria-modal="true"
    aria-label={`Playlist tools for ${playlist.name}`}
    tabindex="-1"
    onkeydown={onSheetKeydown}
    onpointerdown={onDragStart}
    onpointermove={onDragMove}
    onpointerup={onDragEnd}
    onpointercancel={onDragCancel}
  >
    <button type="button" class="pt-handle-btn pt-drag-zone" aria-label="Close playlist tools" onclick={onHandleTap}>
      <span class="pt-handle" aria-hidden="true"></span>
    </button>
    <div class="pt-head pt-drag-zone">
      <div class="pt-head-copy">
        <span class="pt-eyebrow">Playlist tools</span>
        <h2 class="pt-title">{playlist.name}</h2>
      </div>
      <button type="button" class="pt-close" aria-label="Close" onclick={() => dismiss()} disabled={busy || closing}>
        <Icon name="close" size={18} />
      </button>
    </div>

    {#if fluidTheme}
      <FluidGlassTabs
        ariaLabel="Playlist tool sections"
        value={tab}
        options={[
          { value: "organize", label: "Organize" },
          { value: "clone", label: "Clone" },
          { value: "merge", label: "Merge" },
          { value: "details", label: "Details" },
        ]}
        onChange={(value) => void selectTab(value as Tab)}
      />
    {:else}
      <div class="pt-tabs" role="tablist" aria-label="Playlist tool sections">
        <input
          bind:this={coverInput}
          type="file"
          accept="image/*"
          class="pt-file-input"
          tabindex="-1"
          aria-hidden="true"
          onchange={(e) => void handleCoverFile(e.currentTarget.files?.[0])}
        />
        <button type="button" role="tab" class:active={tab === "organize"} aria-selected={tab === "organize"} onclick={() => void selectTab("organize")}>Organize</button>
        <button type="button" role="tab" class:active={tab === "clone"} aria-selected={tab === "clone"} onclick={() => void selectTab("clone")}>Clone</button>
        <button type="button" role="tab" class:active={tab === "merge"} aria-selected={tab === "merge"} onclick={() => void selectTab("merge")}>Merge</button>
        <button type="button" role="tab" class:active={tab === "details"} aria-selected={tab === "details"} onclick={() => void selectTab("details")}>Details</button>
      </div>
    {/if}

    <div class="pt-body">
      {#if tab === "organize"}
        <section class="pt-section">
          <h3>Shuffle &amp; sort</h3>
          <p class="pt-hint">Reorders the songs saved in this playlist.</p>
          <div class="pt-chips" role="group" aria-label="Sort mode">
            {#each [
              { value: "shuffle", label: "Shuffle" },
              { value: "smart", label: "Smart shuffle" },
              { value: "artist", label: "Artist" },
              { value: "title", label: "Title" },
              { value: "album", label: "Album" },
              { value: "duration", label: "Duration" },
            ] as option (option.value)}
              <button
                type="button"
                class="pt-chip"
                class:active={sortMode === option.value}
                aria-pressed={sortMode === option.value}
                onclick={() => (sortMode = option.value as PlaylistOrderMode)}
              >{option.label}</button>
            {/each}
          </div>
          <div class="pt-row-actions">
            <button type="button" class="pt-btn primary" onclick={() => void applySort()} disabled={busy}>
              {busy ? "Working…" : "Apply to playlist"}
            </button>
          </div>
        </section>

        <section class="pt-section">
          <h3>Organize by color</h3>
          <p class="pt-hint">Reads each song thumbnail and groups tracks by its dominant color.</p>
          {#if !colorScanned}
            <button type="button" class="pt-btn" onclick={() => void scanColors()} disabled={scanBusy}>
              {scanBusy ? `Scanning ${scanProgress.done}/${scanProgress.total || "…"}` : "Scan thumbnail colors"}
            </button>
          {:else}
            <div class="pt-swatches" role="group" aria-label="Color">
              {#each COLOR_BUCKETS as bucket (bucket.id)}
                {@const count = colorCounts[bucket.id] ?? 0}
                <button
                  type="button"
                  class="pt-swatch"
                  class:active={selectedColor === bucket.id}
                  aria-pressed={selectedColor === bucket.id}
                  aria-label={`${bucket.label}: ${count} songs`}
                  title={`${bucket.label} · ${count}`}
                  onclick={() => (selectedColor = bucket.id)}
                  style="--swatch:{bucket.sample}"
                >
                  <span class="pt-swatch-dot"></span>
                  <span class="pt-swatch-count">{count}</span>
                </button>
              {/each}
            </div>
            <p class="pt-hint">
              {selectedBucket.label}: {selectedColorTracks.length} {selectedColorTracks.length === 1 ? "song" : "songs"} found.
            </p>
            <div class="pt-row-actions">
              <button type="button" class="pt-btn" onclick={() => void sortByColor()} disabled={busy || scannedTracks.length === 0}>
                Sort this playlist
              </button>
              <button
                type="button"
                class="pt-btn primary"
                onclick={() => void collectColorPlaylist()}
                disabled={busy || selectedColorTracks.length === 0}
              >
                New {selectedBucket.label.toLowerCase()} playlist
              </button>
            </div>
            <button type="button" class="pt-link" onclick={() => void scanColors()} disabled={scanBusy}>Rescan colors</button>
          {/if}
        </section>
      {:else if tab === "clone"}
        <section class="pt-section">
          <h3>Clone playlist</h3>
          <p class="pt-hint">Create a copy with a new name, cover, song selection and order.</p>
          <label class="pt-field">
            <span>Name</span>
            <input type="text" bind:value={cloneName} placeholder="New playlist name" autocomplete="off" />
          </label>
          <div class="pt-field">
            <span>Cover image</span>
            <div class="pt-cover-row">
              {#if cloneThumb}
                <span class="pt-cover-preview"><img src={cloneThumb} alt="" /></span>
              {/if}
              <button type="button" class="pt-btn" onclick={() => chooseCover("clone")}>Choose photo</button>
            </div>
            <input type="text" bind:value={cloneThumb} placeholder="https://… or choose a photo" autocomplete="off" spellcheck="false" />
          </div>
          <div class="pt-field">
            <span>Order</span>
            <div class="pt-chips" role="group" aria-label="Clone order">
              {#each orderOptions as option (option.value)}
                <button
                  type="button"
                  class="pt-chip"
                  class:active={cloneMode === option.value}
                  aria-pressed={cloneMode === option.value}
                  onclick={() => (cloneMode = option.value)}
                >{option.label}</button>
              {/each}
            </div>
          </div>
          <div class="pt-field">
            <span>
              Songs ({cloneSelected.length}/{cloneTracks.length})
            </span>
            {#if cloneTracksLoading}
              <p class="pt-hint">Loading songs…</p>
            {:else if cloneTracks.length === 0}
              <p class="pt-hint">No songs found in this playlist.</p>
            {:else}
              <div class="pt-pick-actions">
                <button type="button" class="pt-link" onclick={() => (cloneSelected = cloneTracks.map((t) => t.id))}>Select all</button>
                <button type="button" class="pt-link" onclick={() => (cloneSelected = [])}>Clear</button>
              </div>
              <div class="pt-song-list">
                {#each cloneTracks as track (track.id)}
                  <button
                    type="button"
                    class="pt-song-row"
                    class:picked={cloneSelected.includes(track.id)}
                    aria-pressed={cloneSelected.includes(track.id)}
                    onclick={() => toggleCloneTrack(track.id)}
                  >
                    <span class="pt-check" aria-hidden="true">
                      {#if cloneSelected.includes(track.id)}
                        <Icon name="check" size={12} />
                      {/if}
                    </span>
                    <span class="pt-song-copy">
                      <strong>{track.title}</strong>
                      <small>{track.artist}</small>
                    </span>
                  </button>
                {/each}
              </div>
            {/if}
          </div>
          <div class="pt-row-actions">
            <button type="button" class="pt-btn primary" onclick={() => void runClone()} disabled={busy || cloneTracksLoading}>
              {busy ? "Cloning…" : "Clone playlist"}
            </button>
          </div>
        </section>
      {:else if tab === "merge"}
        <section class="pt-section">
          <h3>Merge playlists</h3>
          <p class="pt-hint">Combines this playlist with the ones you pick. Duplicate songs are dropped.</p>
          <label class="pt-field">
            <span>Name</span>
            <input type="text" bind:value={mergeName} placeholder="Merged playlist name" autocomplete="off" />
          </label>
          <div class="pt-field">
            <span>Order</span>
            <div class="pt-chips" role="group" aria-label="Merge order">
              {#each orderOptions as option (option.value)}
                <button
                  type="button"
                  class="pt-chip"
                  class:active={mergeMode === option.value}
                  aria-pressed={mergeMode === option.value}
                  onclick={() => (mergeMode = option.value)}
                >{option.label}</button>
              {/each}
            </div>
          </div>
          <div class="pt-field">
            <span>Include playlists</span>
            {#if mergeLoading}
              <p class="pt-hint">Loading playlists…</p>
            {:else if otherPlaylists.length === 0}
              <p class="pt-hint">You have no other playlists to merge.</p>
            {:else}
              <div class="pt-song-list">
                {#each otherPlaylists as other (other.id)}
                  <button
                    type="button"
                    class="pt-song-row"
                    class:picked={mergeIds.includes(other.id)}
                    aria-pressed={mergeIds.includes(other.id)}
                    onclick={() => toggleMergePlaylist(other.id)}
                  >
                    <span class="pt-check" aria-hidden="true">
                      {#if mergeIds.includes(other.id)}
                        <Icon name="check" size={12} />
                      {/if}
                    </span>
                    <span class="pt-song-copy">
                      <strong>{other.name}</strong>
                      <small>{other.track_count} {other.track_count === 1 ? "song" : "songs"}</small>
                    </span>
                  </button>
                {/each}
              </div>
            {/if}
          </div>
          <div class="pt-row-actions">
            <button type="button" class="pt-btn primary" onclick={() => void runMerge()} disabled={busy || mergeIds.length === 0}>
              {busy ? "Merging…" : "Create merged playlist"}
            </button>
          </div>
        </section>
      {:else}
        <section class="pt-section">
          <h3>Edit details</h3>
          <p class="pt-hint">Changes apply to this playlist everywhere it appears.</p>
          <label class="pt-field">
            <span>Name</span>
            <input type="text" bind:value={name} placeholder="Playlist name" autocomplete="off" />
          </label>
          <label class="pt-field">
            <span>Description</span>
            <textarea bind:value={description} rows="3" placeholder="Optional description"></textarea>
          </label>
          <div class="pt-field">
            <span>Cover image</span>
            <div class="pt-cover-row">
              {#if thumbnail}
                <span class="pt-cover-preview"><img src={thumbnail} alt="" /></span>
              {/if}
              <button type="button" class="pt-btn" onclick={() => chooseCover("details")}>Choose photo</button>
            </div>
            <input type="text" bind:value={thumbnail} placeholder="https://… or choose a photo" autocomplete="off" spellcheck="false" />
          </div>
          <div class="pt-row-actions">
            <button type="button" class="pt-btn primary" onclick={() => void saveDetails()} disabled={busy}>
              {busy ? "Saving…" : "Save changes"}
            </button>
          </div>
        </section>
      {/if}

      {#if error}
        <p class="pt-error" role="alert">{error}</p>
      {/if}
    </div>
  </div>
</div>

<style>
  .pt-backdrop {
    position: fixed;
    inset: 0;
    z-index: 130;
    background: rgba(0, 0, 0, var(--pt-dim, 0.55));
    display: flex;
    align-items: flex-end;
    justify-content: center;
    padding: 0 10px calc(10px + env(safe-area-inset-bottom, 0px));
    animation: pt-fade 200ms ease both;
  }

  .pt-backdrop.closing {
    pointer-events: none;
    animation: pt-fade-out 210ms ease both;
  }

  .pt-sheet {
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
    animation: pt-up 260ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
    transition: transform 220ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1));
    outline: none;
  }

  .pt-sheet.dragging {
    transition: none;
  }

  .pt-sheet.closing {
    animation: pt-down 220ms cubic-bezier(0.4, 0, 1, 1) both;
  }

  @keyframes pt-fade {
    from {
      opacity: 0;
    }
    to {
      opacity: 1;
    }
  }

  @keyframes pt-fade-out {
    from {
      opacity: 1;
    }
    to {
      opacity: 0;
    }
  }

  @keyframes pt-up {
    from {
      transform: translateY(100%);
    }
    to {
      transform: translateY(0);
    }
  }

  @keyframes pt-down {
    from {
      transform: translateY(0);
    }
    to {
      transform: translateY(110%);
    }
  }

  .pt-handle-btn {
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

  .pt-handle-btn:active {
    cursor: grabbing;
  }

  .pt-handle {
    width: 38px;
    height: 4px;
    border-radius: 2px;
    background: var(--chrome-border-strong);
    flex: 0 0 auto;
  }

  .pt-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
    padding: 0 4px 10px;
    touch-action: none;
  }

  .pt-eyebrow {
    display: block;
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 1.4px;
    text-transform: uppercase;
    color: var(--text-2, #8c8c87);
  }

  .pt-title {
    margin: 2px 0 0;
    font-size: 20px;
    line-height: 1.2;
    letter-spacing: -0.01em;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .pt-close {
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

  .pt-tabs {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 4px;
    padding: 4px;
    margin-bottom: 10px;
    border-radius: 14px;
    background: var(--recessed, #030303);
    box-shadow: var(--shadow-dn);
    flex: 0 0 auto;
  }

  .pt-tabs button {
    height: 36px;
    border: none;
    border-radius: 10px;
    background: transparent;
    color: var(--text-2, #8c8c87);
    font-size: 12.5px;
    font-weight: 600;
    cursor: pointer;
  }

  .pt-tabs button.active {
    background: var(--chrome-fill-stronger);
    color: var(--text, #f2f2ee);
  }

  .pt-body {
    overflow-y: auto;
    overscroll-behavior: contain;
    -webkit-overflow-scrolling: touch;
    padding: 2px 4px 4px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .pt-section {
    padding: 14px;
    border-radius: 16px;
    border: 1px solid var(--chrome-fill-strong);
    background: var(--chrome-fill-soft);
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .pt-section h3 {
    margin: 0;
    font-size: 15px;
    letter-spacing: -0.01em;
  }

  .pt-hint {
    margin: 0;
    font-size: 12.5px;
    line-height: 1.45;
    color: var(--text-2, #8c8c87);
  }

  .pt-file-input {
    position: absolute;
    width: 1px;
    height: 1px;
    opacity: 0;
    pointer-events: none;
  }

  .pt-cover-row {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .pt-cover-preview {
    width: 46px;
    height: 46px;
    flex: 0 0 auto;
    border-radius: 12px;
    overflow: hidden;
    border: 1px solid var(--chrome-fill-strong);
    background: var(--chrome-fill);
  }

  .pt-cover-preview img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .pt-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .pt-chip {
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

  .pt-chip.active {
    background: var(--accent, #f2f2ee);
    color: var(--on-accent, #0a0a0a);
    border-color: transparent;
  }

  .pt-row-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .pt-btn {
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

  .pt-btn.primary {
    background: var(--accent, #f2f2ee);
    color: var(--on-accent, #0a0a0a);
    border-color: transparent;
  }

  .pt-btn:disabled {
    opacity: 0.42;
    cursor: default;
  }

  .pt-link {
    align-self: flex-start;
    border: none;
    background: transparent;
    color: var(--text-2, #8c8c87);
    font-size: 12px;
    font-weight: 600;
    padding: 2px 0;
    cursor: pointer;
    text-decoration: underline;
    text-underline-offset: 2px;
  }

  .pt-swatches {
    display: grid;
    grid-template-columns: repeat(8, minmax(0, 1fr));
    gap: 6px;
  }

  .pt-swatch {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    padding: 6px 0 4px;
    border: 1px solid var(--chrome-fill-strong);
    border-radius: 12px;
    background: var(--chrome-fill);
    color: var(--text-2, #8c8c87);
    font-size: 10.5px;
    font-weight: 700;
    cursor: pointer;
  }

  .pt-swatch.active {
    border-color: var(--text, #f2f2ee);
    color: var(--text, #f2f2ee);
  }

  .pt-swatch-dot {
    width: 22px;
    height: 22px;
    border-radius: 50%;
    background: var(--swatch);
    box-shadow: 0 2px 6px rgba(0, 0, 0, 0.35);
  }

  .pt-field {
    display: flex;
    flex-direction: column;
    gap: 6px;
    font-size: 12px;
    font-weight: 700;
    color: var(--text-2, #8c8c87);
  }

  .pt-field input,
  .pt-field textarea {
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
    resize: vertical;
  }

  .pt-field input:focus,
  .pt-field textarea:focus {
    border-color: var(--text-2, #8c8c87);
  }

  .pt-pick-actions {
    display: flex;
    gap: 14px;
  }

  .pt-song-list {
    max-height: 220px;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding-right: 2px;
  }

  .pt-song-row {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    padding: 8px 10px;
    border: 1px solid transparent;
    border-radius: 12px;
    background: var(--chrome-fill);
    color: inherit;
    text-align: left;
    cursor: pointer;
  }

  .pt-song-row.picked {
    border-color: var(--chrome-fill-strong);
    background: var(--chrome-fill-stronger);
  }

  .pt-check {
    flex: 0 0 auto;
    width: 18px;
    height: 18px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border: 1.5px solid var(--chrome-border-strong);
    border-radius: 6px;
    color: var(--on-accent, #0a0a0a);
  }

  .pt-song-row.picked .pt-check {
    background: var(--accent, #f2f2ee);
    border-color: transparent;
  }

  .pt-song-copy {
    display: flex;
    flex-direction: column;
    gap: 1px;
    min-width: 0;
  }

  .pt-song-copy strong {
    font-size: 13px;
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .pt-song-copy small {
    font-size: 11.5px;
    color: var(--text-2, #8c8c87);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .pt-error {
    margin: 0;
    font-size: 12.5px;
    font-weight: 700;
    color: var(--danger-text, #ff6961);
  }

  .pt-close:disabled {
    opacity: 0.45;
    cursor: default;
  }

  @media (max-width: 640px) {
    .pt-backdrop {
      padding: 0;
    }

    .pt-sheet {
      width: 100%;
      max-width: none;
      max-height: min(88dvh, 760px);
      border-radius: 22px 22px 0 0;
      border-left: none;
      border-right: none;
      border-bottom: none;
      padding: 4px 12px calc(14px + env(safe-area-inset-bottom, 0px));
    }

    .pt-handle-btn {
      height: 32px;
    }

    .pt-song-list {
      max-height: 34dvh;
    }
  }
</style>
