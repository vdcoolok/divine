<script lang="ts">
  import { appState, onStateChange, goBack as historyGoBack, toggleLikedTrackId, openArtist } from "../state.ts";
  import { getAlbumDetails, setLiked } from "../api.ts";
  import type { AlbumDetail, DivineTrack } from "../api.ts";
  import { playNow } from "../player.ts";
  import { playMiniLanding } from "../miniLanding.ts";
  import { trackMenuAction } from "../trackMenu.svelte.ts";
  import { queueTracks } from "../downloads.svelte.ts";
  import Icon from "./Icon.svelte";

  let { albumTitle = "" } = $props();

  let detail = $state<AlbumDetail | null>(null);
  let loading = $state(true);
  let refreshing = $state(false);
  let error = $state("");
  let activeTrackId = $state<string | null>(appState.currentTrack?.id ?? null);
  let isPlaying = $state(appState.isPlaying);
  let isLandscape = $state(appState.isLandscape);
  let likedIds = $state<string[]>(appState.likedTrackIds.slice());
  let toast = $state("");
  let downloadBusy = $state(false);
  let toastTimer: ReturnType<typeof setTimeout> | undefined;
  let loadToken = 0;

  const decodedTitle = $derived.by(() => {
    try {
      return decodeURIComponent(albumTitle);
    } catch {
      return albumTitle;
    }
  });

  const album = $derived(detail?.album ?? null);
  const tracks = $derived(detail?.tracks ?? []);
  const artistName = $derived(album?.artist ?? "");
  const ambientStyle = $derived(
    album?.thumbnail ? `background-image:url('${album.thumbnail.replace(/'/g, "\\'")}')` : "",
  );
  const totalMs = $derived(tracks.reduce((sum, t) => sum + (t.duration_ms || 0), 0));
  const totalLabel = $derived(formatTotal(totalMs));

  $effect(() => {
    const sync = () => {
      activeTrackId = appState.currentTrack?.id ?? null;
      isPlaying = appState.isPlaying;
      isLandscape = appState.isLandscape;
      likedIds = appState.likedTrackIds.slice();
    };
    sync();
    const off = onStateChange(sync);
    return () => {
      off();
      if (toastTimer) clearTimeout(toastTimer);
    };
  });

  $effect(() => {
    const title = decodedTitle;
    if (!title) {
      loading = false;
      error = "Album not found.";
      return;
    }
    const params = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;
    const artist = params?.get("artist") ?? null;
    const albumId = params?.get("id") ?? null;
    const token = ++loadToken;
    loading = true;
    error = "";
    getAlbumDetails(title, artist, albumId)
      .then((res) => {
        if (token !== loadToken) return;
        detail = res;
      })
      .catch((e: unknown) => {
        if (token !== loadToken) return;
        error = errorMessage(e, "Could not load this album.");
      })
      .finally(() => {
        if (token === loadToken) {
          loading = false;
          refreshing = false;
        }
      });
  });

  function errorMessage(e: unknown, fallback: string): string {
    if (typeof e === "string") return e;
    if (e && typeof e === "object" && "message" in e) {
      const message = (e as { message?: unknown }).message;
      if (typeof message === "string" && message.trim()) return message;
    }
    return fallback;
  }

  function sourceLabel(source: string) {
    return source === "youtube_music" ? "YouTube Music" : source === "youtube" ? "YouTube" : source === "spotify" ? "Spotify" : source === "monochrome" ? "Monochrome" : source === "apple_music" ? "Apple Music" : "Local";
  }

  function formatTime(ms: number) {
    const totalSeconds = Math.floor((ms || 0) / 1000);
    const m = Math.floor(totalSeconds / 60);
    const s = totalSeconds % 60;
    return `${m}:${s.toString().padStart(2, "0")}`;
  }

  function formatTotal(ms: number) {
    const totalMinutes = Math.round((ms || 0) / 60000);
    if (totalMinutes <= 0) return "";
    if (totalMinutes < 60) return `${totalMinutes} min`;
    const h = Math.floor(totalMinutes / 60);
    const m = totalMinutes % 60;
    return m > 0 ? `${h} hr ${m} min` : `${h} hr`;
  }

  async function downloadAlbum() {
    if (downloadBusy || tracks.length === 0) return;
    downloadBusy = true;
    try {
      const queued = await queueTracks(tracks);
      showToast(
        queued.length > 0
          ? `Queued ${queued.length} ${queued.length === 1 ? "song" : "songs"} for offline listening`
          : "Those songs are already downloading or offline",
      );
    } catch (e) {
      showToast(errorMessage(e, "Could not queue downloads."));
    } finally {
      downloadBusy = false;
    }
  }

  function releaseTypeLabel(value: string | null | undefined): string {
    if (!value) return "";
    const clean = value.replace(/_/g, " ").toLowerCase();
    return clean.charAt(0).toUpperCase() + clean.slice(1);
  }

  function trackThumb(track: DivineTrack) {
    return track.thumbnail || album?.thumbnail || "";
  }

  function showToast(message: string) {
    toast = message;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toast = "";
    }, 3200);
  }

  function goBack() {
    historyGoBack("/home");
  }

  function refresh() {
    const title = decodedTitle;
    if (!title) return;
    const token = ++loadToken;
    refreshing = true;
    error = "";
    const params = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;
    getAlbumDetails(title, params?.get("artist") ?? null, params?.get("id") ?? null)
      .then((res) => {
        if (token !== loadToken) return;
        detail = res;
      })
      .catch((e: unknown) => {
        if (token !== loadToken) return;
        error = errorMessage(e, "Could not load this album.");
      })
      .finally(() => {
        if (token === loadToken) {
          loading = false;
          refreshing = false;
        }
      });
  }

  function playTrackItem(track: DivineTrack, index: number, originEl?: Element | null) {
    if (!track) return;
    const fallbackThumb = album?.thumbnail ?? null;
    const withThumb = (item: DivineTrack): DivineTrack =>
      item.thumbnail || !fallbackThumb ? item : { ...item, thumbnail: fallbackThumb };
    const queue = (tracks.length > 0 ? tracks : [track]).map(withThumb);
    const safeIndex = Math.max(0, Math.min(index, queue.length - 1));
    playNow(queue[safeIndex] ?? withThumb(track), queue, safeIndex).catch((e) => showToast(errorMessage(e, "Could not play this track.")));
    playMiniLanding({ sourceEl: originEl ?? null, thumbnail: track.thumbnail ?? fallbackThumb, color: track.color });
  }

  function playAll(shuffle = false, originEl?: Element | null) {
    if (tracks.length === 0) return;
    const index = shuffle ? Math.floor(Math.random() * tracks.length) : 0;
    playTrackItem(tracks[index], index, originEl);
  }

  function viewArtist(e: Event, name: string) {
    e.stopPropagation();
    e.preventDefault();
    const clean = name.trim();
    if (clean) openArtist(clean);
  }

  function toggleLike(track: DivineTrack) {
    const next = !likedIds.includes(track.id);
    toggleLikedTrackId(track.id, next);
    likedIds = appState.likedTrackIds.slice();
    setLiked(track.id, next).catch(() => {
      toggleLikedTrackId(track.id, !next);
      likedIds = appState.likedTrackIds.slice();
    });
  }

  function trackMenuOpts(track: DivineTrack, index: number) {
    return { track, queue: tracks, index };
  }
</script>

{#snippet coverBlock()}
  <div class="pl-cover">
    {#if album?.thumbnail}
      <img src={album.thumbnail} alt="" draggable="false" />
    {:else}
      <div class="pl-cover-placeholder"><Icon name="disc" size={52} /></div>
    {/if}
  </div>
{/snippet}

{#snippet infoBlock()}
  <div class="pl-info">
    <span class="eyebrow">Album</span>
    <h1 class="pl-title">{album?.title ?? decodedTitle}</h1>
    <p class="pl-meta">
      {#if artistName}
        <button class="meta-pill artist-pill" onclick={(e) => viewArtist(e, artistName)}>{artistName}</button>
      {/if}
      {#if album?.year}
        <span class="meta-pill">{album.year}</span>
      {/if}
      {#if detail?.release_type}
        <span class="meta-pill">{releaseTypeLabel(detail.release_type)}</span>
      {/if}
      {#if detail?.label}
        <span class="meta-pill">{detail.label}</span>
      {/if}
      <span class="meta-pill">{tracks.length} {tracks.length === 1 ? "song" : "songs"}</span>
      {#if totalLabel}
        <span class="meta-pill">{totalLabel}</span>
      {/if}
      {#if album}
        <span class="meta-pill">{sourceLabel(album.source)}</span>
      {/if}
    </p>
    <div class="pl-actions">
      <button class="action-btn primary" onclick={(e) => playAll(false, e.currentTarget)} disabled={tracks.length === 0}>
        <Icon name="play" size={18} />
        <span>Play</span>
      </button>
      <button class="action-btn" onclick={(e) => playAll(true, e.currentTarget)} disabled={tracks.length === 0}>
        <Icon name="shuffle" size={18} />
        <span>Shuffle</span>
      </button>
      <button class="action-btn" onclick={() => void downloadAlbum()} disabled={tracks.length === 0 || downloadBusy}>
        <Icon name="cloud-download" size={18} />
        <span>{downloadBusy ? "Queuing…" : "Download"}</span>
      </button>
      {#if refreshing}
        <span class="refresh-note" aria-live="polite">Refreshing…</span>
      {/if}
    </div>
    {#if detail?.description}
      <p class="pl-desc">{detail.description}</p>
    {/if}
  </div>
{/snippet}

{#snippet tracksBlock()}
  {#if loading}
    <div class="pl-skeleton" aria-live="polite">
      {#each Array(6) as _, i}
        <div class="sk-row" style="animation-delay:{i * 55}ms">
          <span class="sk-art"></span>
          <span class="sk-lines"><i></i><b></b></span>
          <span class="sk-dur"></span>
        </div>
      {/each}
    </div>
  {:else if error && tracks.length === 0}
    <div class="pl-state error" role="alert">
      <span>{error}</span>
      <button class="retry-btn" onclick={refresh}>Try again</button>
    </div>
  {:else if tracks.length === 0}
    <div class="pl-state">No tracks found for this album.</div>
  {:else}
    <div class="pl-tracks">
      {#each tracks as track, i (track.id + ":" + i)}
        <button
          class="pl-row"
          class:active-track={activeTrackId === track.id}
          use:trackMenuAction={() => trackMenuOpts(track, i)}
          aria-label={`Play ${track.title} by ${track.artist}`}
          onclick={(e) => playTrackItem(track, i, e.currentTarget.querySelector(".pl-art"))}
          style:--i={Math.min(i, 16)}
        >
          <span class="pl-num">
            {#if activeTrackId === track.id}
              {#if isPlaying}
                <span class="eq-bars" aria-hidden="true"><i></i><i></i><i></i></span>
              {:else}
                <Icon name="play" size={13} />
              {/if}
            {:else}
              {String(i + 1).padStart(2, "0")}
            {/if}
          </span>
          <span class="pl-art" data-mini-origin>
            {#if trackThumb(track)}
              <img src={trackThumb(track)} alt="" draggable="false" loading="lazy" />
            {:else}
              <Icon name="music" size={16} />
            {/if}
          </span>
          <span class="pl-track-info">
            <span class="pl-track-title">{track.title}</span>
            <span class="pl-track-artist">
              <span
                class="artist-link"
                role="link"
                tabindex="0"
                onclick={(e) => viewArtist(e, track.artist)}
                onkeydown={(e) => { if (e.key === "Enter" || e.key === " ") viewArtist(e, track.artist); }}
              >{track.artist}</span>
            </span>
          </span>
          <span class="pl-dur">{formatTime(track.duration_ms)}</span>
          <span class="pl-row-play" aria-hidden="true">
            <Icon name={activeTrackId === track.id && isPlaying ? "pause" : "play"} size={14} />
          </span>
        </button>
      {/each}
    </div>
  {/if}
{/snippet}

{#snippet landTracksBlock()}
  {#if loading}
    <div class="pl-skeleton" aria-live="polite">
      {#each Array(7) as _, i}
        <div class="sk-row" style="animation-delay:{i * 55}ms">
          <span class="sk-art"></span>
          <span class="sk-lines"><i></i><b></b></span>
          <span class="sk-dur"></span>
        </div>
      {/each}
    </div>
  {:else if error && tracks.length === 0}
    <div class="pl-state error" role="alert">
      <span>{error}</span>
      <button class="retry-btn" onclick={refresh}>Try again</button>
    </div>
  {:else if tracks.length === 0}
    <div class="pl-state">No tracks found for this album.</div>
  {:else}
    <div class="land-tracks">
      {#each tracks as track, i (track.id + ":" + i)}
        <div
          class="land-row"
          class:active-track={activeTrackId === track.id}
          use:trackMenuAction={() => trackMenuOpts(track, i)}
          style:--i={Math.min(i, 16)}
        >
          <button
            class="land-row-main"
            aria-label={`Play ${track.title} by ${track.artist}`}
            onclick={(e) => playTrackItem(track, i, e.currentTarget.querySelector(".pl-art"))}
          >
            <span class="pl-art land-art" data-mini-origin>
              {#if trackThumb(track)}
                <img src={trackThumb(track)} alt="" draggable="false" loading="lazy" />
              {:else}
                <Icon name="music" size={18} />
              {/if}
            </span>
            <span class="pl-track-info">
              <span class="pl-track-title">{track.title}</span>
              <span class="pl-track-artist">
                <span
                  class="artist-link"
                  role="link"
                  tabindex="0"
                  onclick={(e) => viewArtist(e, track.artist)}
                  onkeydown={(e) => { if (e.key === "Enter" || e.key === " ") viewArtist(e, track.artist); }}
                >{track.artist}</span>
              </span>
            </span>
          </button>
          <button
            class="land-like"
            class:on={likedIds.includes(track.id)}
            aria-label={likedIds.includes(track.id) ? `Unlike ${track.title}` : `Like ${track.title}`}
            aria-pressed={likedIds.includes(track.id)}
            onclick={() => toggleLike(track)}
          >
            <Icon name="heart" size={20} filled={likedIds.includes(track.id)} />
          </button>
        </div>
      {/each}
    </div>
  {/if}
{/snippet}

<div class="playlist-view" class:landscape={isLandscape}>
  <div class="pl-bg" aria-hidden="true">
    <div class="pl-ambient" style={ambientStyle}></div>
  </div>

  {#if isLandscape}
    <aside class="pl-left">
      <div class="pl-left-inner">
        <header class="pl-left-top">
          <button class="icon-round" aria-label="Back" onclick={goBack}>
            <Icon name="chevron-left" size={22} />
          </button>
          <button class="icon-round" class:spinning={refreshing} aria-label="Refresh album" onclick={refresh}>
            <Icon name="sync" size={19} />
          </button>
        </header>
        {@render coverBlock()}
        {@render infoBlock()}
      </div>
    </aside>
    <section class="pl-right">
      <div class="pl-right-inner">
        {@render landTracksBlock()}
      </div>
    </section>
  {:else}
    <div class="pl-portrait">
      <header class="pl-top">
        <button class="icon-round" aria-label="Back" onclick={goBack}>
          <Icon name="chevron-left" size={22} />
        </button>
        <div class="pl-top-copy">
          <span class="eyebrow">Album</span>
          <span class="pl-top-title">{album?.title ?? decodedTitle}</span>
        </div>
        <button class="icon-round" class:spinning={refreshing} aria-label="Refresh album" onclick={refresh}>
          <Icon name="sync" size={19} />
        </button>
      </header>
      <section class="pl-hero">
        {@render coverBlock()}
        {@render infoBlock()}
      </section>
      {@render tracksBlock()}
    </div>
  {/if}

  {#if toast}
    <div class="pl-toast" role="status">{toast}</div>
  {/if}
</div>

<style>
  
  .playlist-view {
    --pl-pad: 16px;
    position: relative;
    width: calc(100% + var(--dock-gutter, 0px));
    min-height: 100%;
    padding: calc(10px + env(safe-area-inset-top, 0px)) calc(var(--pl-pad) + var(--dock-gutter, 0px)) 230px var(--pl-pad);
    max-width: none;
    margin: 0 calc(-1 * var(--dock-gutter, 0px)) 0 0;
    overflow-x: clip;
  }

  .playlist-view.landscape {
    height: 100%;
    min-height: 0;
    padding: 0 var(--dock-gutter, 0px) 0 0;
    display: flex;
    align-items: stretch;
    overflow: hidden;
  }

  .pl-bg {
    position: absolute;
    left: 0;
    right: 0;
    top: 0;
    height: clamp(270px, 72vw, 380px);
    overflow: hidden;
    pointer-events: none;
    z-index: 0;
    mask-image: linear-gradient(to bottom, #000 0%, rgba(0, 0, 0, 0.72) 38%, rgba(0, 0, 0, 0.25) 62%, transparent 80%);
    -webkit-mask-image: linear-gradient(to bottom, #000 0%, rgba(0, 0, 0, 0.72) 38%, rgba(0, 0, 0, 0.25) 62%, transparent 80%);
  }

  .pl-portrait {
    position: relative;
    z-index: 1;
  }

  .pl-ambient {
    position: absolute;
    inset: 0;
    background-size: cover;
    background-position: center 26%;
    filter: blur(56px) saturate(125%);
    opacity: 0.24;
    transform: scale(1.18);
    transform-origin: top center;
    pointer-events: none;
    transition: opacity 620ms ease;
  }

  .pl-left {
    position: relative;
    z-index: 1;
    width: min(300px, max(250px, 36vw));
    flex: 0 0 auto;
    min-height: 0;
    overflow-y: auto;
    scrollbar-width: none;
  }

  .pl-left::-webkit-scrollbar,
  .pl-right::-webkit-scrollbar {
    display: none;
  }

  .pl-left-inner {
    padding: calc(10px + env(safe-area-inset-top, 0px)) 16px calc(24px + env(safe-area-inset-bottom, 0px))
      calc(16px + env(safe-area-inset-left, 0px));
    display: flex;
    flex-direction: column;
  }

  .pl-left-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }

  .playlist-view.landscape .icon-round {
    width: 42px;
    height: 42px;
  }

  .playlist-view.landscape .pl-cover {
    align-self: center;
    width: clamp(110px, min(calc(36vw - 96px), 170px, calc(100dvh - 250px)), 300px);
    margin-top: 8px;
    border-radius: 16px;
    box-shadow: none;
  }

  .playlist-view.landscape .pl-info {
    align-items: center;
    text-align: center;
    gap: 0;
    margin-top: 14px;
    padding: 0 8px;
  }

  .playlist-view.landscape .pl-info > .eyebrow {
    display: none;
  }

  .playlist-view.landscape .pl-title {
    font-size: 28px;
    font-weight: 700;
    letter-spacing: 0;
    line-height: 1.15;
    text-align: center;
    -webkit-line-clamp: 2;
  }

  .playlist-view.landscape .pl-meta {
    justify-content: center;
    margin-top: 6px;
  }


  .playlist-view.landscape .pl-actions {
    justify-content: center;
    gap: 12px;
    margin-top: 20px;
  }

  .playlist-view.landscape .action-btn {
    min-height: 44px;
    padding: 0 18px;
    font-size: 15px;
  }

  .pl-right {
    position: relative;
    z-index: 1;
    flex: 1;
    min-width: 0;
    min-height: 0;
    overflow-y: auto;
    scrollbar-width: none;
  }

  .pl-right-inner {
    padding: calc(8px + env(safe-area-inset-top, 0px)) 16px calc(24px + env(safe-area-inset-bottom, 0px));
  }

  .land-tracks {
    display: flex;
    flex-direction: column;
  }

  .land-row {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 8px 0;
    border-bottom: 1px solid var(--chrome-fill);
  }

  .land-row-main {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 0;
    border: none;
    background: transparent;
    color: inherit;
    font-family: inherit;
    text-align: left;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }

  .land-row .land-art {
    width: 48px;
    height: 48px;
    border-radius: 10px;
    box-shadow: none;
  }

  .land-row .pl-track-title {
    font-size: 17px;
    font-weight: 600;
    color: var(--text, #f2f2ee);
  }

  .land-row.active-track .pl-track-title {
    color: var(--accent-red, #ff453a);
  }

  .land-row .pl-track-artist {
    margin-top: 3px;
    font-size: 14px;
    color: var(--ink-soft);
  }

  .land-like {
    width: 40px;
    height: 44px;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    border: none;
    background: transparent;
    color: var(--ink-soft);
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }

  .land-like.on {
    color: var(--accent-red, #ff453a);
  }

  .land-like:active {
    transform: scale(0.9);
  }

  .playlist-view.landscape .pl-toast {
    bottom: calc(22px + env(safe-area-inset-bottom, 0px));
  }

  .pl-top {
    position: relative;
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 2px 0 8px;
  }

  .icon-round {
    width: 44px;
    height: 44px;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    border: 1px solid var(--chrome-fill);
    border-radius: 50%;
    background: var(--glass-chrome);
    backdrop-filter: blur(calc(18px * var(--bg-blur-scale, 1)));
    -webkit-backdrop-filter: blur(calc(18px * var(--bg-blur-scale, 1)));
    box-shadow: 0 6px 16px rgba(0, 0, 0, 0.35), inset 0 1px 0 var(--chrome-fill);
    color: var(--text, #f2f2ee);
    cursor: pointer;
    transition: transform 120ms cubic-bezier(0.2, 0, 0, 1), background-color 160ms ease;
  }

  .icon-round:active {
    transform: scale(0.92);
    background: var(--glass-hover);
  }

  .icon-round.spinning :global(svg) {
    animation: spin 900ms linear infinite;
  }

  @media (hover: hover) and (pointer: fine) {
    .icon-round:hover {
      background: var(--glass-hover);
    }
  }

  .pl-top-copy {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
    line-height: 1.1;
    text-align: center;
  }

  .eyebrow {
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 1.8px;
    text-transform: uppercase;
    color: var(--ink-muted);
  }

  .pl-top-title {
    max-width: 100%;
    font-size: 14px;
    font-weight: 600;
    color: var(--ink-bright);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .pl-hero {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    gap: 18px;
    padding: 18px 4px 26px;
    animation: rise 440ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
  }

  .pl-hero::before {
    content: "";
    position: absolute;
    top: 6px;
    left: 50%;
    width: min(74vw, 360px);
    height: min(74vw, 360px);
    transform: translateX(-50%);
    border-radius: 50%;
    background: radial-gradient(circle, var(--chrome-fill-strong) 0%, rgba(255, 69, 58, 0.06) 45%, transparent 70%);
    filter: blur(28px);
    pointer-events: none;
    z-index: -1;
  }

  .pl-cover {
    width: clamp(176px, 50vw, 232px);
    aspect-ratio: 1;
    flex-shrink: 0;
    border-radius: 24px;
    overflow: hidden;
    background: var(--art-bg);
    box-shadow: 0 26px 54px rgba(0, 0, 0, 0.68), 0 0 0 1px var(--chrome-fill), inset 0 1px 0 var(--chrome-fill-strong);
  }


















  .pl-cover img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .pl-cover-placeholder {
    width: 100%;
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--text-2, #8c8c87);
    background: var(--placeholder-gradient);
  }

  .pl-info {
    flex: 1;
    min-width: 0;
    width: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 7px;
  }

  .pl-title {
    margin: 0;
    max-width: 100%;
    font-size: clamp(28px, 8vw, 42px);
    font-weight: 800;
    letter-spacing: -0.7px;
    line-height: 1.05;
    color: var(--text, #f2f2ee);
    text-align: center;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  .pl-meta {
    margin: 2px 0 0;
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 6px;
    align-items: center;
  }

  .meta-pill {
    display: inline-flex;
    align-items: center;
    padding: 4px 10px;
    border-radius: 12px;
    background: var(--chrome-fill-strong);
    border: 1px solid var(--chrome-fill);
    font-size: 12px;
    font-weight: 600;
    color: var(--ink-bright);
    line-height: 1.25;
  }


  .pl-actions {
    display: flex;
    align-items: center;
    justify-content: center;
    flex-wrap: wrap;
    gap: 10px;
    margin-top: 12px;
  }

  .action-btn {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    min-height: 44px;
    padding: 0 22px;
    border: 1px solid var(--chrome-fill-strong);
    border-radius: 22px;
    background: var(--chrome-fill-strong);
    color: var(--text, #f2f2ee);
    font-size: 15px;
    font-weight: 700;
    cursor: pointer;
    transition: transform 120ms cubic-bezier(0.2, 0, 0, 1), background-color 160ms ease, opacity 140ms ease;
  }

  .action-btn.primary {
    min-width: 132px;
    justify-content: center;
    border-color: transparent;
    background: var(--accent, #f2f2ee);
    color: var(--on-accent, #0a0a0a);
    box-shadow: 0 10px 24px rgba(0, 0, 0, 0.45), inset 0 1px 0 var(--chrome-border-strong);
  }

  .action-btn:active {
    transform: scale(0.95);
  }

  .action-btn:disabled {
    opacity: 0.42;
    cursor: default;
  }

  @media (hover: hover) and (pointer: fine) {
    .action-btn:not(.primary):hover {
      background: var(--chrome-fill-stronger);
    }
  }

  .refresh-note {
    font-size: 12px;
    color: var(--ink-muted);
  }

  .pl-tracks {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 2px;
    margin-top: 2px;
    padding-top: 8px;
    border-top: 1px solid var(--chrome-fill);
  }

  .pl-row {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    min-height: 58px;
    padding: 6px 8px;
    border: 1px solid transparent;
    border-radius: 14px;
    background: transparent;
    color: var(--text, #f2f2ee);
    text-align: left;
    cursor: pointer;
    animation: rise 340ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
    animation-delay: calc(var(--i, 0) * 22ms);
    transition: background-color 140ms ease, transform 120ms cubic-bezier(0.2, 0, 0, 1), border-color 140ms ease;
  }

  .pl-row:active {
    transform: scale(0.993);
    background: var(--chrome-fill);
  }

  .pl-row.active-track {
    background: var(--chrome-fill);
    border-color: var(--chrome-fill-strong);
  }

  @media (hover: hover) and (pointer: fine) {
    .pl-row:hover {
      background: var(--chrome-fill);
    }
  }

  .pl-num {
    width: 28px;
    flex-shrink: 0;
    text-align: center;
    font-size: 14px;
    font-weight: 700;
    color: var(--ink-muted);
    font-variant-numeric: tabular-nums;
  }

  .active-track .pl-num {
    color: var(--text, #f2f2ee);
  }

  .pl-art {
    width: 44px;
    height: 44px;
    flex-shrink: 0;
    border-radius: 11px;
    overflow: hidden;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--art-bg);
    box-shadow: 0 4px 10px rgba(0, 0, 0, 0.4);
    color: var(--text-2, #8c8c87);
  }

  .pl-art img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .pl-track-info {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .pl-track-title {
    font-size: 17px;
    font-weight: 700;
    line-height: 1.12;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .active-track .pl-track-title {
    color: var(--text);
  }

  .artist-link {
    cursor: pointer;
    text-decoration: underline;
    text-decoration-color: var(--ink-faint);
    text-underline-offset: 2px;
  }

  .artist-link:hover {
    color: var(--text);
    text-decoration-color: var(--ink-bright);
  }

  .pl-track-artist {
    font-size: 13px;
    color: var(--text-2, #8c8c87);
    line-height: 1.15;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .pl-dur {
    font-size: 13px;
    color: var(--ink-muted);
    font-variant-numeric: tabular-nums;
    flex-shrink: 0;
  }

  .pl-row-play {
    width: 30px;
    height: 30px;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    background: var(--chrome-fill);
    color: var(--ink-bright);
    opacity: 0;
    transition: opacity 140ms ease, background-color 160ms ease, transform 120ms cubic-bezier(0.2, 0, 0, 1);
  }

  .active-track .pl-row-play,
  .pl-row:active .pl-row-play {
    opacity: 1;
  }

  @media (hover: hover) and (pointer: fine) {
    .pl-row:hover .pl-row-play {
      opacity: 1;
    }

    .pl-row-play:hover {
      background: var(--accent, #f2f2ee);
      color: var(--on-accent, #0a0a0a);
    }
  }

  .eq-bars {
    display: inline-flex;
    align-items: flex-end;
    justify-content: center;
    gap: 2px;
    height: 13px;
    vertical-align: middle;
  }

  .eq-bars i {
    display: block;
    width: 3px;
    border-radius: 2px;
    background: var(--accent);
    animation: eqBounce 900ms ease-in-out infinite;
  }

  .eq-bars i:nth-child(1) {
    height: 55%;
    animation-delay: -160ms;
  }

  .eq-bars i:nth-child(2) {
    height: 100%;
    animation-delay: -40ms;
  }

  .eq-bars i:nth-child(3) {
    height: 70%;
  }

  @keyframes eqBounce {
    0%,
    100% {
      transform: scaleY(0.45);
    }
    50% {
      transform: scaleY(1);
    }
  }

  .pl-skeleton {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding-top: 10px;
    border-top: 1px solid var(--chrome-fill);
  }

  .sk-row {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 6px 8px;
  }

  .sk-art {
    width: 44px;
    height: 44px;
    border-radius: 11px;
    flex-shrink: 0;
  }

  .sk-lines {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 7px;
  }

  .sk-lines i,
  .sk-lines b,
  .sk-dur,
  .sk-art {
    background: var(--skeleton-gradient);
    background-size: 220% 100%;
    animation: shimmer 1.25s linear infinite;
  }

  .sk-lines i {
    display: block;
    width: 52%;
    height: 13px;
    border-radius: 6px;
  }

  .sk-lines b {
    display: block;
    width: 34%;
    height: 10px;
    border-radius: 5px;
  }

  .sk-dur {
    width: 34px;
    height: 10px;
    border-radius: 5px;
  }

  .pl-state {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
    padding: 44px 20px;
    text-align: center;
    color: var(--text-2, #8c8c87);
    font-size: 15px;
  }

  .retry-btn {
    min-height: 40px;
    padding: 0 16px;
    border: 1px solid var(--chrome-fill-strong);
    border-radius: 20px;
    background: var(--chrome-fill-strong);
    color: var(--text, #f2f2ee);
    font-weight: 700;
    cursor: pointer;
  }





  .pl-toast {
    position: fixed;
    left: 50%;
    bottom: calc(156px + env(safe-area-inset-bottom, 0px));
    transform: translateX(-50%);
    z-index: 1300;
    max-width: calc(100vw - 40px);
    padding: 10px 16px;
    border-radius: 16px;
    background: var(--glass-menu);
    border: 1px solid var(--chrome-fill-strong);
    box-shadow: 0 12px 28px rgba(0, 0, 0, 0.55);
    color: var(--text, #f2f2ee);
    font-size: 14px;
    font-weight: 600;
    text-align: center;
  }






  @keyframes rise {
    from {
      opacity: 0;
      transform: translateY(10px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  @keyframes shimmer {
    from {
      background-position: 120% 0;
    }
    to {
      background-position: -120% 0;
    }
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  @media (min-width: 720px) {
    .playlist-view {
      --pl-pad: 28px;
    }

    .pl-hero {
      gap: 22px;
      padding: 28px 4px 34px;
    }

    .pl-cover {
      width: 248px;
      border-radius: 28px;
    }

    .pl-title {
      font-size: 44px;
    }

  }

  @media (max-width: 380px) {
    .pl-hero {
      gap: 12px;
    }

    .pl-cover {
      width: 152px;
      border-radius: 20px;
    }

    .pl-hero {
      gap: 14px;
      padding: 12px 0 20px;
    }

    .pl-title {
      font-size: 26px;
    }

    .pl-dur {
      display: none;
    }
  }

  /* Desktop / fullscreen landscape */
  @media (orientation: landscape) and (min-width: 1000px) {
    .playlist-view.landscape {
      background: var(--landscape-bg);
    }

    .playlist-view.landscape .pl-left {
      width: clamp(290px, 24vw, 360px);
      border-right: 1px solid var(--chrome-fill);
      background: linear-gradient(180deg, var(--chrome-fill-soft), var(--chrome-fill-soft));
    }

    .playlist-view.landscape .pl-left-inner {
      padding: calc(20px + env(safe-area-inset-top, 0px)) 22px calc(32px + env(safe-area-inset-bottom, 0px));
    }

    .playlist-view.landscape .pl-cover {
      width: clamp(150px, min(17vw, 28vh), 240px);
      margin-top: 18px;
      border-radius: 20px;
    }

    .playlist-view.landscape .pl-title {
      font-size: 30px;
    }

    .playlist-view.landscape .pl-right-inner {
      max-width: 1240px;
      margin: 0 auto;
      padding: calc(18px + env(safe-area-inset-top, 0px)) 36px calc(80px + env(safe-area-inset-bottom, 0px));
    }

    .playlist-view.landscape .land-tracks {
      gap: 2px;
    }

    .playlist-view.landscape .land-row {
      padding: 8px 12px;
      border-bottom: none;
      border-radius: 14px;
      transition: background-color 140ms linear;
    }

    .playlist-view.landscape .land-row:hover {
      background: var(--chrome-fill-soft);
    }

    .playlist-view.landscape .land-row .land-art {
      width: 50px;
      height: 50px;
      border-radius: 11px;
    }

    .playlist-view.landscape .land-row .pl-track-title {
      font-size: 16px;
    }
  }

  .artist-pill {
    font-family: inherit;
    cursor: pointer;
    transition: background-color 140ms ease, color 140ms ease;
  }

  .artist-pill:active {
    transform: scale(0.96);
  }

  @media (hover: hover) and (pointer: fine) {
    .artist-pill:hover {
      background: var(--chrome-fill-stronger);
      color: var(--text);
    }
  }
  .pl-desc {
    margin: 10px 0 0;
    font-size: 13px;
    line-height: 1.5;
    color: var(--text-2, #b9b9b4);
    white-space: pre-line;
  }
</style>
