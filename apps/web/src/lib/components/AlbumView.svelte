<script lang="ts">
  import { appState, onStateChange, goBack as historyGoBack, toggleLikedTrackId, openArtist } from "../state.ts";
  import { getAlbumDetails, setLiked } from "../api.ts";
  import type { AlbumDetail, DivineTrack } from "../api.ts";
  import { playNow } from "../player.ts";
  import { openPlayer } from "../transition.ts";
  import { trackMenuAction } from "../trackMenu.svelte.ts";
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

  function formatTime(ms: number) {
    const totalSeconds = Math.floor((ms || 0) / 1000);
    const m = Math.floor(totalSeconds / 60);
    const s = totalSeconds % 60;
    return `${m}:${s.toString().padStart(2, "0")}`;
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
    const list = tracks.length > 0 ? tracks : [track];
    const safeIndex = Math.max(0, Math.min(index, list.length - 1));
    if (originEl) openPlayer(originEl);
    playNow(track, list, safeIndex).catch((e) => showToast(errorMessage(e, "Could not play this track.")));
    if (!originEl) openPlayer();
  }

  function playAll(shuffle = false) {
    if (tracks.length === 0) return;
    const index = shuffle ? Math.floor(Math.random() * tracks.length) : 0;
    playTrackItem(tracks[index], index);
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

<div class="album-view" class:landscape={isLandscape}>
  <div class="al-bg" aria-hidden="true">
    <div class="al-ambient" style={ambientStyle}></div>
  </div>

  <div class="al-inner">
    <header class="al-top">
      <button class="icon-round" aria-label="Back" onclick={goBack}>
        <Icon name="chevron-left" size={22} />
      </button>
      <div class="al-top-copy">
        <span class="eyebrow">Album</span>
        <span class="al-top-title">{album?.title ?? decodedTitle}</span>
      </div>
      <button class="icon-round" class:spinning={refreshing} aria-label="Refresh album" onclick={refresh}>
        <Icon name="sync" size={19} />
      </button>
    </header>

    <section class="al-hero">
      <div class="al-cover">
        {#if album?.thumbnail}
          <img src={album.thumbnail} alt="" draggable="false" />
        {:else}
          <div class="al-cover-placeholder"><Icon name="disc" size={52} /></div>
        {/if}
      </div>

      <div class="al-info">
        <span class="eyebrow">Album</span>
        <h1 class="al-title">{album?.title ?? decodedTitle}</h1>
        <div class="al-meta">
          {#if artistName}
            <button class="artist-pill" onclick={(e) => viewArtist(e, artistName)}>{artistName}</button>
          {/if}
          {#if album?.year}
            <span class="meta-pill">{album.year}</span>
          {/if}
          <span class="meta-pill">{tracks.length} {tracks.length === 1 ? "song" : "songs"}</span>
        </div>
        <div class="al-actions">
          <button class="action-btn primary" onclick={() => playAll(false)} disabled={tracks.length === 0}>
            <Icon name="play" size={16} /><span>Play</span>
          </button>
          <button class="action-btn" onclick={() => playAll(true)} disabled={tracks.length === 0}>
            <Icon name="shuffle" size={16} /><span>Shuffle</span>
          </button>
        </div>
      </div>
    </section>

    <section class="al-tracks-wrap" aria-label="Album tracks">
      {#if loading && !detail}
        <div class="al-skeleton" aria-live="polite">
          {#each Array(8) as _, i}
            <div class="sk-row">
              <span class="sk-art"></span>
              <span class="sk-lines"><i></i><b></b></span>
              <span class="sk-dur"></span>
            </div>
          {/each}
        </div>
      {:else if error && tracks.length === 0}
        <div class="al-state error" role="alert">
          <span>{error}</span>
          <button class="retry-btn" onclick={refresh}>Try again</button>
        </div>
      {:else if tracks.length === 0}
        <div class="al-state">No tracks found for this album.</div>
      {:else}
        <div class="al-tracks">
          {#each tracks as track, i (track.id + ":" + i)}
            <div
              class="al-row"
              class:active-track={activeTrackId === track.id}
              use:trackMenuAction={() => trackMenuOpts(track, i)}
            >
              <button
                class="al-row-main"
                aria-label={`Play ${track.title} by ${track.artist}`}
                onclick={(e) => playTrackItem(track, i, e.currentTarget.querySelector(".al-art"))}
              >
                <span class="al-num">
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
                <span class="al-art" data-mini-origin>
                  {#if track.thumbnail}
                    <img src={track.thumbnail} alt="" draggable="false" loading="lazy" />
                  {:else}
                    <Icon name="music" size={18} />
                  {/if}
                </span>
                <span class="al-track-info">
                  <span class="al-track-title">{track.title}</span>
                  <span class="al-track-artist">
                    <span
                      class="artist-link"
                      role="link"
                      tabindex="0"
                      onclick={(e) => viewArtist(e, track.artist)}
                      onkeydown={(e) => { if (e.key === "Enter" || e.key === " ") viewArtist(e, track.artist); }}
                    >{track.artist}</span>
                  </span>
                </span>
                <span class="al-dur">{formatTime(track.duration_ms)}</span>
              </button>
              <button
                class="like-btn"
                class:on={likedIds.includes(track.id)}
                aria-label={likedIds.includes(track.id) ? `Unlike ${track.title}` : `Like ${track.title}`}
                aria-pressed={likedIds.includes(track.id)}
                onclick={() => toggleLike(track)}
              >
                <Icon name="heart" size={19} filled={likedIds.includes(track.id)} />
              </button>
            </div>
          {/each}
        </div>
      {/if}
    </section>
  </div>

  {#if toast}
    <div class="al-toast" role="status">{toast}</div>
  {/if}
</div>

<style>
  .album-view {
    --al-pad: 16px;
    position: relative;
    width: 100%;
    min-height: 100%;
    padding: calc(10px + env(safe-area-inset-top, 0px)) var(--al-pad) 230px;
    margin: 0;
    color: var(--text, #f2f2ee);
    overflow-x: clip;
  }

  .al-bg {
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

  .al-ambient {
    position: absolute;
    inset: 0;
    background-size: cover;
    background-position: center 26%;
    filter: blur(56px) saturate(125%);
    opacity: 0.24;
    transform: scale(1.18);
    transform-origin: top center;
    pointer-events: none;
  }

  .al-inner {
    position: relative;
    z-index: 1;
    width: 100%;
    max-width: 1320px;
    margin: 0 auto;
  }

  .al-top {
    position: relative;
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 2px 0 8px;
  }

  .al-top-copy {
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
    color: rgba(255, 255, 255, 0.5);
  }

  .al-top-title {
    max-width: 100%;
    font-size: 14px;
    font-weight: 600;
    color: rgba(242, 242, 238, 0.72);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .icon-round {
    width: 44px;
    height: 44px;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    border: 1px solid rgba(255, 255, 255, 0.07);
    border-radius: 50%;
    background: rgba(24, 24, 24, 0.82);
    backdrop-filter: blur(18px);
    -webkit-backdrop-filter: blur(18px);
    box-shadow: 0 6px 16px rgba(0, 0, 0, 0.35), inset 0 1px 0 rgba(255, 255, 255, 0.07);
    color: var(--text, #f2f2ee);
    cursor: pointer;
    transition: transform 120ms cubic-bezier(0.2, 0, 0, 1), background-color 160ms ease;
  }

  .icon-round:active {
    transform: scale(0.92);
    background: rgba(40, 40, 40, 0.9);
  }

  .icon-round.spinning :global(svg) {
    animation: spin 900ms linear infinite;
  }

  .al-hero {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    gap: 18px;
    padding: 18px 4px 26px;
  }

  .al-hero::before {
    content: "";
    position: absolute;
    top: 6px;
    left: 50%;
    width: min(74vw, 360px);
    height: min(74vw, 360px);
    transform: translateX(-50%);
    border-radius: 50%;
    background: radial-gradient(circle, rgba(255, 255, 255, 0.08) 0%, rgba(255, 69, 58, 0.05) 45%, transparent 70%);
    filter: blur(28px);
    pointer-events: none;
    z-index: -1;
  }

  .al-cover {
    width: clamp(176px, 50vw, 232px);
    aspect-ratio: 1;
    flex-shrink: 0;
    border-radius: 24px;
    overflow: hidden;
    background: #151515;
    box-shadow: 0 26px 54px rgba(0, 0, 0, 0.68), 0 0 0 1px rgba(255, 255, 255, 0.06), inset 0 1px 0 rgba(255, 255, 255, 0.1);
  }

  .al-cover img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .al-cover-placeholder {
    width: 100%;
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    background: linear-gradient(145deg, #262628, #151516);
    color: rgba(242, 242, 238, 0.4);
  }

  .al-info {
    flex: 1;
    min-width: 0;
    width: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 7px;
  }

  .al-title {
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

  .al-meta {
    margin: 2px 0 0;
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 6px;
    align-items: center;
  }

  .artist-pill,
  .meta-pill {
    display: inline-flex;
    align-items: center;
    padding: 4px 10px;
    border-radius: 12px;
    border: 1px solid rgba(255, 255, 255, 0.05);
    background: rgba(255, 255, 255, 0.08);
    font: inherit;
    font-size: 12px;
    font-weight: 600;
    color: rgba(242, 242, 238, 0.82);
    line-height: 1.25;
  }

  .artist-pill {
    cursor: pointer;
    text-decoration: underline;
    text-decoration-color: rgba(255, 255, 255, 0.22);
    text-underline-offset: 2px;
  }

  .artist-pill:active {
    transform: scale(0.96);
  }

  .al-actions {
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
    border: 1px solid rgba(255, 255, 255, 0.08);
    border-radius: 22px;
    background: rgba(255, 255, 255, 0.08);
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
    box-shadow: 0 10px 24px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.5);
  }

  .action-btn:active {
    transform: scale(0.95);
  }

  .action-btn:disabled {
    opacity: 0.42;
    cursor: default;
  }

  .al-tracks {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding-top: 8px;
    border-top: 1px solid rgba(255, 255, 255, 0.06);
  }

  .al-row {
    display: flex;
    align-items: center;
    gap: 6px;
    width: 100%;
    min-height: 58px;
    padding: 4px;
    border: 1px solid transparent;
    border-radius: 14px;
    transition: background-color 140ms ease, border-color 140ms ease;
  }

  .al-row.active-track {
    background: rgba(255, 255, 255, 0.07);
    border-color: rgba(255, 255, 255, 0.09);
  }

  .al-row-main {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 48px;
    padding: 2px 4px;
    border: none;
    background: transparent;
    color: var(--text, #f2f2ee);
    text-align: left;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }

  .al-row-main:active {
    transform: scale(0.995);
  }

  .al-num {
    width: 28px;
    flex-shrink: 0;
    text-align: center;
    font-size: 14px;
    font-weight: 700;
    color: rgba(242, 242, 238, 0.42);
    font-variant-numeric: tabular-nums;
  }

  .active-track .al-num {
    color: var(--text, #f2f2ee);
  }

  .al-art {
    width: 44px;
    height: 44px;
    flex-shrink: 0;
    border-radius: 11px;
    overflow: hidden;
    display: flex;
    align-items: center;
    justify-content: center;
    background: #151515;
    box-shadow: 0 4px 10px rgba(0, 0, 0, 0.4);
    color: var(--text-2, #8c8c87);
  }

  .al-art img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .al-track-info {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .al-track-title {
    font-size: 17px;
    font-weight: 700;
    line-height: 1.12;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .active-track .al-track-title {
    color: #ffffff;
  }

  .al-track-artist {
    font-size: 13px;
    color: var(--text-2, #8c8c87);
    line-height: 1.15;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .artist-link {
    cursor: pointer;
    text-decoration: underline;
    text-decoration-color: rgba(255, 255, 255, 0.22);
    text-underline-offset: 2px;
  }

  .al-dur {
    font-size: 13px;
    color: rgba(242, 242, 238, 0.46);
    font-variant-numeric: tabular-nums;
    flex-shrink: 0;
  }

  .like-btn {
    width: 42px;
    height: 44px;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    border: none;
    background: transparent;
    color: rgba(242, 242, 238, 0.5);
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }

  .like-btn.on {
    color: var(--accent-red, #ff453a);
  }

  .like-btn:active {
    transform: scale(0.9);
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
    background: #ffffff;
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

  .al-skeleton {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding-top: 10px;
    border-top: 1px solid rgba(255, 255, 255, 0.06);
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
    background: linear-gradient(100deg, #171717 30%, #212121 50%, #171717 70%);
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

  .al-state {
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
    border: 1px solid rgba(255, 255, 255, 0.08);
    border-radius: 20px;
    background: rgba(255, 255, 255, 0.08);
    color: var(--text, #f2f2ee);
    font-weight: 700;
    cursor: pointer;
  }

  .al-toast {
    position: fixed;
    left: 50%;
    bottom: calc(112px + env(safe-area-inset-bottom, 0px));
    transform: translateX(-50%);
    z-index: 60;
    padding: 10px 16px;
    border-radius: 999px;
    background: rgba(24, 24, 24, 0.94);
    border: 1px solid rgba(255, 255, 255, 0.1);
    color: #f2f2ee;
    font-size: 13px;
    font-weight: 600;
    box-shadow: 0 12px 30px rgba(0, 0, 0, 0.45);
    max-width: calc(100vw - 32px);
    text-align: center;
  }

  @media (hover: hover) and (pointer: fine) {
    .icon-round:hover {
      background: rgba(40, 40, 40, 0.9);
    }

    .action-btn:not(.primary):hover {
      background: rgba(255, 255, 255, 0.13);
    }

    .al-row:hover {
      background: rgba(255, 255, 255, 0.055);
    }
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
    .album-view {
      --al-pad: 28px;
    }

    .al-hero {
      gap: 22px;
      padding: 28px 4px 34px;
    }

    .al-cover {
      width: 248px;
      border-radius: 28px;
    }

    .al-title {
      font-size: 44px;
    }
  }

  @media (max-width: 380px) {
    .al-hero {
      gap: 14px;
      padding: 12px 0 20px;
    }

    .al-cover {
      width: 152px;
      border-radius: 20px;
    }

    .al-title {
      font-size: 26px;
    }

    .al-dur {
      display: none;
    }
  }

  .album-view.landscape {
    height: 100%;
    min-height: 0;
    padding: 0;
    overflow: hidden;
  }

  .album-view.landscape .al-inner {
    height: 100%;
    display: grid;
    grid-template-columns: minmax(250px, 34vw) minmax(0, 1fr);
    grid-template-rows: auto minmax(0, 1fr);
    gap: 0 18px;
    padding: 0 16px;
  }

  .album-view.landscape .al-top {
    grid-column: 1;
    grid-row: 1;
    padding-top: calc(10px + env(safe-area-inset-top, 0px));
  }

  .album-view.landscape .al-hero {
    grid-column: 1;
    grid-row: 2;
    justify-content: flex-start;
    min-height: 0;
    overflow-y: auto;
    padding: 10px 4px 24px;
    scrollbar-width: none;
  }

  .album-view.landscape .al-cover {
    width: clamp(130px, min(30vw, 32vh), 240px);
    border-radius: 18px;
  }

  .album-view.landscape .al-title {
    font-size: clamp(24px, 2.6vw, 34px);
  }

  .album-view.landscape .al-tracks-wrap {
    grid-column: 2;
    grid-row: 1 / 3;
    min-height: 0;
    overflow-y: auto;
    padding: calc(12px + env(safe-area-inset-top, 0px)) 0 calc(24px + env(safe-area-inset-bottom, 0px));
    scrollbar-width: none;
  }

  .album-view.landscape .al-tracks-wrap::-webkit-scrollbar,
  .album-view.landscape .al-hero::-webkit-scrollbar {
    display: none;
  }

  .album-view.landscape .al-tracks {
    border-top: none;
    padding-top: 4px;
  }

  @media (max-width: 720px) {
    .album-view.landscape .al-inner {
      grid-template-columns: minmax(170px, 40vw) minmax(0, 1fr);
      gap: 0 10px;
      padding: 0 10px;
    }

    .album-view.landscape .al-cover {
      width: clamp(96px, min(28vw, 30vh), 170px);
      border-radius: 14px;
    }

    .album-view.landscape .al-hero {
      gap: 10px;
      padding: 6px 2px 16px;
    }

    .album-view.landscape .al-actions {
      gap: 8px;
      margin-top: 6px;
    }

    .album-view.landscape .action-btn {
      min-height: 38px;
      padding: 0 14px;
      font-size: 13px;
    }

    .album-view.landscape .al-row {
      min-height: 52px;
    }

    .album-view.landscape .al-num {
      display: none;
    }
  }
</style>
