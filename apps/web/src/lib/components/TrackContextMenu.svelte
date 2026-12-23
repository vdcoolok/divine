<script lang="ts">
  import { trackMenu, closeTrackMenu, dismissTrackMenu } from "../trackMenu.svelte.ts";
  import { appState, toggleLikedTrackId, openArtist } from "../state.ts";
  import { playNow, playNextInQueue, addTrackToQueue } from "../player.ts";
  import { setLiked, removeTrackFromPlaylist } from "../api.ts";
  import { entryFor, queueTracks, removeTrackDownload, cancelTrackDownload } from "../downloads.svelte.ts";
  import Icon from "./Icon.svelte";

  let target = $derived(trackMenu.target);
  let menuEl = $state<HTMLDivElement | null>(null);
  let liked = $derived(target ? appState.likedTrackIds.includes(target.track.id) : false);
  let removing = $state(false);
  let offlineBusy = $state(false);
  let offlineEntry = $derived(target ? entryFor(target.track.id) : undefined);
  let offlineActive = $derived(offlineEntry?.status === "queued" || offlineEntry?.status === "downloading");

  $effect(() => {
    if (!target || !menuEl) return;
    const rect = menuEl.getBoundingClientRect();
    const maxX = window.innerWidth - rect.width - 10;
    const maxY = window.innerHeight - rect.height - 10;
    trackMenu.x = Math.max(10, Math.min(trackMenu.anchorX, maxX));
    trackMenu.y = Math.max(10, Math.min(trackMenu.anchorY, maxY));
  });

  $effect(() => {
    if (!target) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closeTrackMenu();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  function playNowAction() {
    const t = target;
    if (!t) return;
    const queue = t.queue && t.queue.length ? t.queue : [t.track];
    const index = t.index ?? Math.max(0, queue.findIndex((item) => item.id === t.track.id));
    closeTrackMenu();
    playNow(t.track, queue, index, t.source ?? null).catch(() => {});
  }

  function playNextAction() {
    const t = target;
    if (!t) return;
    closeTrackMenu();
    playNextInQueue(t.track);
  }

  function addQueueAction() {
    const t = target;
    if (!t) return;
    closeTrackMenu();
    addTrackToQueue(t.track);
  }

  function viewArtistAction() {
    const t = target;
    if (!t) return;
    closeTrackMenu();
    openArtist(t.track.artist);
  }

  function likeAction() {
    const t = target;
    if (!t) return;
    const next = !appState.likedTrackIds.includes(t.track.id);
    toggleLikedTrackId(t.track.id, next);
    setLiked(t.track.id, next).catch(() => toggleLikedTrackId(t.track.id, !next));
    closeTrackMenu();
  }

  async function removeAction() {
    const t = target;
    if (!t?.playlistId || removing) return;
    removing = true;
    try {
      const updated = await removeTrackFromPlaylist(t.playlistId, t.track.id);
      t.onRemoved?.(t.track, updated);
      closeTrackMenu();
    } catch {
      // Leave the menu open so the operator can retry.
    } finally {
      removing = false;
    }
  }

  async function downloadAction() {
    const t = target;
    if (!t || offlineBusy || t.track.source === "local") return;
    offlineBusy = true;
    try {
      await queueTracks([t.track]);
      closeTrackMenu();
    } catch {
      // Keep the menu open so the operator can retry.
    } finally {
      offlineBusy = false;
    }
  }

  async function removeOfflineAction() {
    const t = target;
    if (!t || offlineBusy) return;
    offlineBusy = true;
    try {
      await removeTrackDownload(t.track.id);
      closeTrackMenu();
    } catch {
      // Keep the menu open so the operator can retry.
    } finally {
      offlineBusy = false;
    }
  }

  async function cancelOfflineAction() {
    const t = target;
    if (!t || offlineBusy) return;
    offlineBusy = true;
    try {
      await cancelTrackDownload(t.track.id);
      closeTrackMenu();
    } catch {
      // Keep the menu open so the operator can retry.
    } finally {
      offlineBusy = false;
    }
  }
</script>

{#if target}
  <div
    class="tm-backdrop"
    role="presentation"
    onclick={dismissTrackMenu}
    oncontextmenu={dismissTrackMenu}
  ></div>
  <div
    bind:this={menuEl}
    class="tm-menu"
    role="menu"
    aria-label={`${target.track.title} options`}
    style="left:{trackMenu.x}px; top:{trackMenu.y}px;"
  >
    <div class="tm-head">
      <span class="tm-art">
        {#if target.track.thumbnail}
          <img src={target.track.thumbnail} alt="" draggable="false" />
        {:else}
          <Icon name="music" size={18} />
        {/if}
      </span>
      <span class="tm-copy">
        <span class="tm-title">{target.track.title}</span>
        <span class="tm-artist">{target.track.artist}</span>
      </span>
    </div>
    <div class="tm-sep"></div>
    <button class="tm-item" role="menuitem" onclick={playNowAction}>
      <Icon name="play" size={17} /><span>Play now</span>
    </button>
    <button class="tm-item" role="menuitem" onclick={playNextAction}>
      <Icon name="chevron-right" size={17} /><span>Play next</span>
    </button>
    <button class="tm-item" role="menuitem" onclick={addQueueAction}>
      <Icon name="queue" size={17} /><span>Add to queue</span>
    </button>
    <button class="tm-item" role="menuitem" onclick={viewArtistAction}>
      <Icon name="user" size={17} /><span>View artist</span>
    </button>
    <button class="tm-item" role="menuitemcheckbox" aria-checked={liked} onclick={likeAction}>
      <Icon name="heart" size={17} filled={liked} />
      <span>{liked ? "Remove from Liked Songs" : "Add to Liked Songs"}</span>
    </button>
    {#if target.track.source !== "local"}
      {#if offlineActive}
        <button class="tm-item" role="menuitem" onclick={cancelOfflineAction} disabled={offlineBusy}>
          <Icon name="close" size={17} /><span>{offlineBusy ? "Cancelling…" : "Cancel download"}</span>
        </button>
      {:else if offlineEntry?.status === "completed"}
        <button class="tm-item" role="menuitem" onclick={removeOfflineAction} disabled={offlineBusy}>
          <Icon name="trash" size={17} /><span>{offlineBusy ? "Removing…" : "Remove offline download"}</span>
        </button>
      {:else}
        <button class="tm-item" role="menuitem" onclick={downloadAction} disabled={offlineBusy}>
          <Icon name="download" size={17} />
          <span>
            {offlineBusy
              ? "Starting download…"
              : offlineEntry?.status === "failed" || offlineEntry?.status === "cancelled"
                ? "Retry download"
                : "Download for offline"}
          </span>
        </button>
      {/if}
    {/if}
    {#if target.playlistId}
      <div class="tm-sep"></div>
      <button class="tm-item danger" role="menuitem" onclick={removeAction} disabled={removing}>
        <Icon name="trash" size={17} /><span>{removing ? "Removing…" : "Delete from playlist"}</span>
      </button>
    {/if}
  </div>
{/if}

<style>
  .tm-backdrop {
    position: fixed;
    inset: 0;
    z-index: 1200;
    background: var(--scrim);
    -webkit-tap-highlight-color: transparent;
  }

  .tm-menu {
    position: fixed;
    z-index: 1201;
    width: 252px;
    padding: 8px;
    border-radius: 18px;
    background: var(--glass-menu);
    border: 1px solid var(--chrome-fill-strong);
    box-shadow: 0 24px 60px rgba(0, 0, 0, 0.55);
    backdrop-filter: blur(calc(24px * var(--bg-blur-scale, 1))) saturate(140%);
    -webkit-backdrop-filter: blur(calc(24px * var(--bg-blur-scale, 1))) saturate(140%);
    color: var(--text);
    animation: tm-in 200ms cubic-bezier(0.16, 1, 0.3, 1) both;
    transform-origin: top left;
    will-change: transform, opacity;
    max-height: calc(100dvh - 20px);
    overflow-y: auto;
    overflow-x: hidden;
    scrollbar-width: none;
  }

  .tm-menu::-webkit-scrollbar {
    display: none;
  }

  @keyframes tm-in {
    from {
      opacity: 0;
      transform: translateY(10px) scale(0.96);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .tm-menu {
      animation: none;
    }
  }

  .tm-head {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 4px 6px 8px;
    min-width: 0;
  }

  .tm-art {
    width: 40px;
    height: 40px;
    flex: 0 0 40px;
    border-radius: 10px;
    overflow: hidden;
    display: grid;
    place-items: center;
    background: var(--chrome-fill-strong);
    color: var(--ink-soft);
  }

  .tm-art img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .tm-copy {
    display: flex;
    flex-direction: column;
    min-width: 0;
    gap: 2px;
  }

  .tm-title,
  .tm-artist {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .tm-title {
    font-size: 13.5px;
    font-weight: 650;
  }

  .tm-artist {
    font-size: 12px;
    color: var(--ink-soft);
  }

  .tm-sep {
    height: 1px;
    margin: 4px 6px;
    background: var(--chrome-fill-strong);
  }

  .tm-item {
    width: 100%;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 10px 10px;
    border: none;
    border-radius: 11px;
    background: transparent;
    color: var(--text);
    font: inherit;
    font-size: 13.5px;
    text-align: left;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }

  .tm-item:hover,
  .tm-item:focus-visible {
    background: var(--chrome-fill-strong);
    outline: none;
  }

  .tm-item:active {
    background: var(--chrome-fill-stronger);
  }

  .tm-item:disabled {
    opacity: 0.5;
    cursor: default;
  }

  .tm-item.danger {
    color: var(--danger-text);
  }</style>
