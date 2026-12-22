<script lang="ts">
  import { tick } from "svelte";
  import { appState, onStateChange, setRoute, goBack as historyGoBack, toggleLikedTrackId, openArtist } from "../state.ts";
  import { getPlaylistTracksPage, getPlaylists, setLiked } from "../api.ts";
  import { trackMenuAction } from "../trackMenu.svelte.ts";
  import type { DivineTrack, DivinePlaylist } from "../api.ts";
  import { playNow } from "../player.ts";
  import { playMiniLanding } from "../miniLanding.ts";
  import {
    clearPlaylistTracks,
    readPlaylistTracks,
    writePlaylistTracks,
    readPlaylistMeta,
    writePlaylistMeta,
    recordPlaylistPlayed,
  } from "../cache.ts";
  import Icon from "./Icon.svelte";
  import PlaylistToolsSheet from "./PlaylistToolsSheet.svelte";
  import { takePlaylistIntro, type PlaylistIntroFlight } from "../playlistIntro.svelte.ts";
  import { downloadState } from "../downloads.svelte.ts";
  import { settingsStore, loadSettings } from "../settings.svelte.ts";

  let { playlistId = "" } = $props();

  const initialIntro = takePlaylistIntro(playlistId);
  let introMode = $state(!!initialIntro);
  let introFlight = $state<PlaylistIntroFlight | null>(initialIntro);
  let coverReady = $state(!initialIntro);
  let coverEl: HTMLElement | undefined = $state();
  let flightEl: HTMLElement | undefined = $state();

  let meta = $state<DivinePlaylist | null>(null);
  let tracks = $state<DivineTrack[]>([]);
  let loading = $state(true);
  let refreshing = $state(false);
  let error = $state("");
  let hasMore = $state(false);
  let loadingMore = $state(false);
  let activeTrackId = $state<string | null>(null);
  let isPlaying = $state(false);
  let isLandscape = $state(appState.isLandscape);
  let likedIds = $state<string[]>(appState.likedTrackIds.slice());
  let toast = $state("");
  let toastTimer: ReturnType<typeof setTimeout> | undefined;
  let toolsOpen = $state(false);
  let loadToken = 0;
  let sentinelEl: HTMLElement | undefined = $state();
  const downloadsById = $derived(new Map(downloadState.entries.map((entry) => [entry.track_id, entry])));
  const offlineMode = $derived(
    settingsStore.value?.offline_display === "subtle"
      ? "subtle"
      : settingsStore.value?.offline_display === "hidden"
        ? "hidden"
        : "badges",
  );
  const offlineCount = $derived(
    tracks.filter((track) => track.source === "local" || downloadsById.get(track.id)?.status === "completed").length,
  );
  const activeDownloadCount = $derived(
    tracks.filter((track) => {
      const status = downloadsById.get(track.id)?.status;
      return status === "queued" || status === "downloading";
    }).length,
  );

  $effect(() => {
    if (!settingsStore.loaded) void loadSettings().catch(() => {});
  });

  function trackOfflineState(track: DivineTrack): "offline" | "active" | "failed" | "none" {
    if (track.source === "local") return "offline";
    const status = downloadsById.get(track.id)?.status;
    if (status === "completed") return "offline";
    if (status === "queued" || status === "downloading") return "active";
    if (status === "failed") return "failed";
    return "none";
  }

  const PAGE_SIZE = 200;
  const CACHE_WINDOW = 400;

  $effect(() => {
    const el = sentinelEl;
    if (!el || loading || loadingMore || !hasMore) return;
    if (typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) void loadMore();
      },
      { rootMargin: "700px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  });

  function cacheTracks(id: string, list: DivineTrack[]) {
    writePlaylistTracks(id, list);
  }

  $effect(() => {
    let alive = true;
    const sync = () => {
      activeTrackId = appState.currentTrack?.id ?? null;
      isPlaying = appState.isPlaying;
      isLandscape = appState.isLandscape;
      likedIds = appState.likedTrackIds.slice();
    };
    sync();
    const off = onStateChange(sync);
    return () => {
      alive = false;
      off();
      if (toastTimer) clearTimeout(toastTimer);
    };
  });

  $effect(() => {
    const id = playlistId;
    if (!id) return;
    const token = ++loadToken;
    recordPlaylistPlayed(id);
    void load(id, token);
  });

  function errorMessage(e: unknown, fallback: string): string {
    if (typeof e === "string") return e;
    if (e && typeof e === "object" && "message" in e) {
      const message = (e as { message?: unknown }).message;
      if (typeof message === "string" && message.trim()) return message;
    }
    return fallback;
  }

  function openImportPage() {
    setRoute(`/playlist/${encodeURIComponent(playlistId)}/import`);
  }

  function sourceLabel(source: string) {
    return source === "youtube_music" ? "YouTube Music" : source === "spotify" ? "Spotify" : source === "monochrome" ? "Monochrome" : "Local";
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

  function showToast(message: string) {
    toast = message;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toast = "";
    }, 3200);
  }

  async function load(id: string, token: number, forceRefresh = false) {
    const cachedMeta = readPlaylistMeta(id);
    meta = cachedMeta;
    const cachedAll = forceRefresh ? null : readPlaylistTracks(id);
    const cachedTracks = cachedAll && cachedAll.length > CACHE_WINDOW ? cachedAll.slice(0, CACHE_WINDOW) : cachedAll;
    if (cachedAll && cachedTracks && cachedTracks.length < cachedAll.length) {
      cacheTracks(id, cachedTracks);
    }
    if (cachedTracks && cachedTracks.length > 0) {
      tracks = cachedTracks;
      loading = false;
      hasMore = cachedMeta?.track_count ? cachedTracks.length < cachedMeta.track_count : true;
    } else if (forceRefresh && tracks.length > 0) {
      loading = false;
      hasMore = false;
      loadingMore = false;
    } else {
      tracks = [];
      loading = true;
      hasMore = false;
      loadingMore = false;
    }
    error = "";
    refreshing = true;

    if (!cachedMeta) {
      getPlaylists()
        .then((list) => {
          if (token !== loadToken) return;
          const found = (list ?? []).find((p) => p.id === id);
          if (found) {
            meta = found;
            writePlaylistMeta(found);
            if (tracks.length > 0 && meta.track_count > 0) {
              hasMore = tracks.length < meta.track_count;
            }
          }
        })
        .catch(() => {});
    }

    try {
      const page = await getPlaylistTracksPage(id, 0, PAGE_SIZE, forceRefresh);
      if (token !== loadToken) return;
      const next = page.tracks ?? [];
      if (forceRefresh || cachedTracks === null || cachedTracks.length === 0 || next.length >= tracks.length) {
        tracks = next;
        if (next.length > 0) cacheTracks(id, next);
      }
      loading = false;
      error = "";
      if (page.playlist) {
        meta = page.playlist;
        writePlaylistMeta(page.playlist);
      }
      hasMore = !!page.has_more;
    } catch (e) {
      if (token !== loadToken) return;
      loading = false;
      if (tracks.length === 0) {
        error = errorMessage(e, "Could not load this playlist.");
      } else {
        showToast("Showing saved copy · refresh failed");
      }
    } finally {
      if (token === loadToken) refreshing = false;
    }
  }

  async function loadMore() {
    if (loading || loadingMore || !hasMore || !playlistId) return;
    const token = loadToken;
    loadingMore = true;
    try {
      const page = await getPlaylistTracksPage(playlistId, tracks.length, PAGE_SIZE, false);
      if (token !== loadToken) return;
      if (page.playlist && !meta) {
        meta = page.playlist;
        writePlaylistMeta(page.playlist);
      }
      const seen = new Set(tracks.map((t) => t.id));
      const additions = (page.tracks ?? []).filter((t) => !seen.has(t.id));
      if (additions.length > 0) {
        const merged = [...tracks, ...additions];
        tracks = merged;
        cacheTracks(playlistId, merged);
      }
      hasMore = !!page.has_more && (additions.length > 0 || (page.tracks?.length ?? 0) > 0);
      if ((page.tracks?.length ?? 0) === 0) hasMore = false;
    } catch {
      if (token === loadToken) showToast("Could not load more songs");
    } finally {
      if (token === loadToken) loadingMore = false;
    }
  }

  function refresh() {
    if (!playlistId) return;
    hasMore = false;
    loadingMore = false;
    void load(playlistId, ++loadToken, true);
  }

  function reloadSavedOrder() {
    if (!playlistId) return;
    clearPlaylistTracks(playlistId);
    hasMore = false;
    loadingMore = false;
    void load(playlistId, ++loadToken, false);
  }

  function handlePlaylistUpdated(updated: DivinePlaylist) {
    if (updated.id !== playlistId) return;
    meta = updated;
    writePlaylistMeta(updated);
  }

  function openOtherPlaylist(id: string) {
    toolsOpen = false;
    setRoute(`/playlist/${encodeURIComponent(id)}`);
  }

  function goBack() {
    historyGoBack("/library");
  }

  function playTrackItem(track: DivineTrack, index: number, originEl?: Element | null) {
    if (!track) return;
    const queue = tracks.length > 0 ? tracks : [track];
    const safeIndex = Math.max(0, Math.min(index, queue.length - 1));
    recordPlaylistPlayed(playlistId);
    const source = playlistId
      ? {
          kind: "playlist" as const,
          playlistId,
          total: meta?.track_count ?? tracks.length,
          loaded: tracks.length,
          hasMore: hasMore && tracks.length > 0,
          loading: false,
        }
      : null;
    playNow(track, queue, safeIndex, source).catch((e) => showToast(errorMessage(e, "Could not play this track.")));
    playMiniLanding({ sourceEl: originEl ?? null, thumbnail: track.thumbnail, color: track.color });
  }

  function viewArtist(e: Event, track: DivineTrack) {
    e.stopPropagation();
    e.preventDefault();
    openArtist(track.artist);
  }

  function handleRemoved(removed: DivineTrack) {
    tracks = tracks.filter((t) => t.id !== removed.id);
    cacheTracks(playlistId, tracks);
    if (meta) {
      meta = { ...meta, track_count: Math.max(0, (meta.track_count || 1) - 1) };
      writePlaylistMeta(meta);
    }
    showToast("Removed from playlist");
  }

  function trackMenuOpts(track: DivineTrack, index: number) {
    return {
      track,
      playlistId,
      queue: tracks,
      index,
      source: {
        kind: "playlist" as const,
        playlistId,
        total: meta?.track_count ?? tracks.length,
        loaded: tracks.length,
        hasMore: hasMore && tracks.length > 0,
        loading: false,
      },
      onRemoved: handleRemoved,
    };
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

  function playAll(shuffle = false, originEl?: Element | null) {
    if (tracks.length === 0) return;
    const index = shuffle ? Math.floor(Math.random() * tracks.length) : 0;
    playTrackItem(tracks[index], index, originEl);
  }

  const displayCount = $derived(Math.max(meta?.track_count ?? 0, tracks.length));
  const totalMs = $derived(tracks.reduce((sum, t) => sum + (t.duration_ms || 0), 0));
  const totalLabel = $derived(formatTotal(totalMs));
  const ambientStyle = $derived(
    coverReady && meta?.thumbnail
      ? `background-image:url('${meta.thumbnail.replace(/'/g, "\\'")}')`
      : "",
  );

  $effect(() => {
    const flight = introFlight;
    if (!flight) return;
    let cancelled = false;
    let frame = 0;
    let fallbackTimer: ReturnType<typeof setTimeout> | undefined;
    let anims: Animation[] = [];

    const settle = () => {
      coverReady = true;
      void (async () => {
        await tick();
        if (cancelled) return;
        const img = coverEl?.querySelector("img") as HTMLImageElement | null;
        if (img && !img.complete) {
          await new Promise<void>((resolve) => {
            const done = () => resolve();
            img.addEventListener("load", done, { once: true });
            img.addEventListener("error", done, { once: true });
            setTimeout(done, 900);
          });
        } else if (img?.decode) {
          try {
            await img.decode();
          } catch {}
        }
        if (cancelled) return;
        frame = requestAnimationFrame(() => {
          frame = requestAnimationFrame(() => {
            if (!cancelled) introFlight = null;
          });
        });
      })();
    };

    const startFrame = requestAnimationFrame(() => {
      if (cancelled) return;
      const cover = coverEl;
      const el = flightEl;
      if (!cover || !el) {
        settle();
        return;
      }
      const dest = cover.getBoundingClientRect();
      if (dest.width < 4 || dest.height < 4) {
        settle();
        return;
      }
      const duration = 720;
      const sx = flight.w / dest.width;
      const sy = flight.h / dest.height;
      const startTransform = `translate3d(${flight.x - dest.left}px, ${flight.y - dest.top}px, 0) scale(${sx}, ${sy})`;
      const coverStyle = getComputedStyle(cover);
      const destRadius = parseFloat(coverStyle.borderTopLeftRadius) || Math.min(dest.width, dest.height) * 0.12;
      const startRadius = flight.radius / Math.max(0.001, Math.min(sx, sy));

      el.style.left = `${dest.left}px`;
      el.style.top = `${dest.top}px`;
      el.style.width = `${dest.width}px`;
      el.style.height = `${dest.height}px`;
      el.style.transformOrigin = "0 0";
      el.style.borderRadius = `${destRadius}px`;

      const move = el.animate(
        [
          { transform: startTransform, borderRadius: `${startRadius}px` },
          { transform: "translate3d(0, 0, 0) scale(1, 1)", borderRadius: `${destRadius}px` },
        ],
        { duration, easing: "cubic-bezier(0.16, 1, 0.3, 1)", fill: "both" },
      );
      const motion = el.animate(
        [
          { filter: "blur(0.4px) saturate(1.02) brightness(1.03)" },
          { filter: "blur(10px) saturate(1.09) brightness(1.06)", offset: 0.34 },
          { filter: "blur(3px) saturate(1.04) brightness(1.02)", offset: 0.7 },
          { filter: "blur(0px) saturate(1) brightness(1)" },
        ],
        { duration, easing: "cubic-bezier(0.25, 0.8, 0.3, 1)", fill: "both" },
      );
      const glow = el.animate(
        [
          { boxShadow: "0 12px 26px rgba(0, 0, 0, 0.48), 0 0 0 1px rgba(255, 255, 255, 0.06)" },
          { boxShadow: "0 44px 110px rgba(0, 0, 0, 0.72), 0 0 0 1px rgba(255, 255, 255, 0.11)", offset: 0.45 },
          { boxShadow: "0 26px 54px rgba(0, 0, 0, 0.68), 0 0 0 1px rgba(255, 255, 255, 0.06)" },
        ],
        { duration, easing: "ease-out", fill: "both" },
      );
      anims = [move, motion, glow];

      let settled = false;
      const finish = () => {
        if (cancelled || settled) return;
        settled = true;
        if (fallbackTimer !== undefined) clearTimeout(fallbackTimer);
        settle();
      };
      Promise.all([move.finished, motion.finished]).then(finish).catch(() => {});
      fallbackTimer = setTimeout(finish, duration + 480);
    });

    return () => {
      cancelled = true;
      cancelAnimationFrame(startFrame);
      if (frame) cancelAnimationFrame(frame);
      if (fallbackTimer !== undefined) clearTimeout(fallbackTimer);
      for (const anim of anims) anim.cancel();
    };
  });
</script>

{#snippet coverBlock()}
  <div class="pl-cover" class:cover-pending={!coverReady} bind:this={coverEl}>
    {#if meta?.thumbnail && coverReady}
      <img src={meta.thumbnail} alt="" draggable="false" />
    {:else if coverReady}
      <div class="pl-cover-placeholder"><Icon name="music" size={48} /></div>
    {/if}
  </div>
{/snippet}

{#snippet infoBlock()}
  <div class="pl-info">
    <span class="eyebrow">Playlist</span>
    <h1 class="pl-title">{meta?.name ?? "Playlist"}</h1>
    <p class="pl-meta">
      <span class="meta-pill">{meta?.owner || sourceLabel(meta?.source ?? "youtube_music")}</span>
      <span class="meta-pill">{displayCount} songs</span>
      {#if totalLabel && settingsStore.value?.show_total_duration !== false}
        <span class="meta-pill">{totalLabel}</span>
      {/if}
      {#if meta}
        <span class="meta-pill">{sourceLabel(meta.source)}</span>
      {/if}
    </p>
    {#if meta?.description}
      <p class="pl-desc">{meta.description}</p>
    {/if}
    <div class="pl-actions">
      <button class="action-btn primary" onclick={(e) => playAll(false, e.currentTarget)} disabled={tracks.length === 0}>
        <Icon name="play" size={18} />
        <span>Play</span>
      </button>
      <button class="action-btn" onclick={(e) => playAll(true, e.currentTarget)} disabled={tracks.length === 0}>
        <Icon name="shuffle" size={18} />
        <span>Shuffle</span>
      </button>
      <button
        class="action-btn download-manager-btn"
        onclick={() => setRoute(`/downloads/${encodeURIComponent(playlistId)}`)}
        disabled={tracks.length === 0}
      >
        <Icon name="cloud-download" size={18} />
        <span>Download manager</span>
        {#if activeDownloadCount > 0}
          <span class="action-count active" aria-label={`${activeDownloadCount} downloading`}>{activeDownloadCount}</span>
        {:else if offlineCount > 0}
          <span class="action-count" aria-label={`${offlineCount} offline`}>{offlineCount}</span>
        {/if}
      </button>
      {#if refreshing}
        <span class="refresh-note" aria-live="polite">Refreshing…</span>
      {/if}
    </div>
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
    <div class="pl-state">This playlist has no playable tracks.</div>
  {:else}
    <div class="pl-tracks">
      {#each tracks as track, i (track.id + ":" + i)}
        {@const offlineState = trackOfflineState(track)}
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
            {#if track.thumbnail}
              <img src={track.thumbnail} alt="" draggable="false" loading="lazy" />
            {:else}
              <Icon name="music" size={16} />
            {/if}
          </span>
          <span class="pl-track-info">
            <span class="pl-title-line">
              <span class="pl-track-title">{track.title}</span>
              {#if offlineState !== "none" && offlineMode !== "hidden"}
                <span
                  class="offline-ind {offlineState}"
                  class:subtle={offlineMode === "subtle"}
                  title={offlineState === "offline"
                    ? "Available offline"
                    : offlineState === "active"
                      ? "Downloading for offline"
                      : "Offline download failed"}
                  aria-label={offlineState === "offline"
                    ? "Available offline"
                    : offlineState === "active"
                      ? "Downloading for offline"
                      : "Offline download failed"}
                >
                  {#if offlineState === "offline"}
                    <Icon name="download-done" size={12} />
                  {:else if offlineState === "active"}
                    <span class="offline-spin" aria-hidden="true"></span>
                  {:else}
                    <Icon name="info" size={12} />
                  {/if}
                  {#if offlineMode === "badges"}
                    <span class="offline-ind-label">
                      {offlineState === "offline" ? "Offline" : offlineState === "active" ? "Saving" : "Failed"}
                    </span>
                  {/if}
                </span>
              {/if}
            </span>
            <span class="pl-track-artist">
              <span
                class="artist-link"
                role="link"
                tabindex="0"
                onclick={(e) => viewArtist(e, track)}
                onkeydown={(e) => { if (e.key === "Enter" || e.key === " ") viewArtist(e, track); }}
              >{track.artist}</span>{track.album ? ` · ${track.album}` : ""}
            </span>
          </span>
          <span class="pl-dur">{formatTime(track.duration_ms)}</span>
          <span class="pl-row-play" aria-hidden="true">
            <Icon name={activeTrackId === track.id && isPlaying ? "pause" : "play"} size={14} />
          </span>
        </button>
      {/each}
      {#if hasMore || loadingMore}
        <div class="pl-more" bind:this={sentinelEl}>
          <button class="pl-more-btn" onclick={() => void loadMore()} disabled={loadingMore}>
            {loadingMore ? "Loading more songs…" : "Load more songs"}
          </button>
        </div>
      {/if}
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
    <div class="pl-state">This playlist has no playable tracks.</div>
  {:else}
    <div class="land-tracks">
      {#each tracks as track, i (track.id + ":" + i)}
        {@const offlineState = trackOfflineState(track)}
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
              {#if track.thumbnail}
                <img src={track.thumbnail} alt="" draggable="false" loading="lazy" />
              {:else}
                <Icon name="music" size={18} />
              {/if}
            </span>
            <span class="pl-track-info">
              <span class="pl-title-line">
                <span class="pl-track-title">{track.title}</span>
                {#if offlineState !== "none" && offlineMode !== "hidden"}
                  <span
                    class="offline-ind {offlineState}"
                    class:subtle={offlineMode === "subtle"}
                    title={offlineState === "offline"
                      ? "Available offline"
                      : offlineState === "active"
                        ? "Downloading for offline"
                        : "Offline download failed"}
                    aria-label={offlineState === "offline"
                      ? "Available offline"
                      : offlineState === "active"
                        ? "Downloading for offline"
                        : "Offline download failed"}
                  >
                    {#if offlineState === "offline"}
                      <Icon name="download-done" size={12} />
                    {:else if offlineState === "active"}
                      <span class="offline-spin" aria-hidden="true"></span>
                    {:else}
                      <Icon name="info" size={12} />
                    {/if}
                    {#if offlineMode === "badges"}
                      <span class="offline-ind-label">
                        {offlineState === "offline" ? "Offline" : offlineState === "active" ? "Saving" : "Failed"}
                      </span>
                    {/if}
                  </span>
                {/if}
              </span>
              <span class="pl-track-artist">
                <span
                  class="artist-link"
                  role="link"
                  tabindex="0"
                  onclick={(e) => viewArtist(e, track)}
                  onkeydown={(e) => { if (e.key === "Enter" || e.key === " ") viewArtist(e, track); }}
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
      {#if hasMore || loadingMore}
        <div class="pl-more" bind:this={sentinelEl}>
          <button class="pl-more-btn" onclick={() => void loadMore()} disabled={loadingMore}>
            {loadingMore ? "Loading more songs…" : "Load more songs"}
          </button>
        </div>
      {/if}
    </div>
  {/if}
{/snippet}

<div class="playlist-view" class:landscape={isLandscape} class:pl-intro={introMode}>
  <div class="pl-bg" aria-hidden="true">
    <div class="pl-ambient" class:ambient-ready={coverReady} style={ambientStyle}></div>
  </div>

  {#if isLandscape}
    <aside class="pl-left">
      <div class="pl-left-inner">
        <header class="pl-left-top">
          <button class="icon-round" aria-label="Back" onclick={goBack}>
            <Icon name="chevron-left" size={22} />
          </button>
          <button
            class="icon-round"
            aria-label="Playlist tools"
            title="Shuffle, sort, color, clone, merge"
            onclick={() => (toolsOpen = true)}
          >
            <Icon name="sliders" size={19} />
          </button>
          <button
            class="icon-round"
            aria-label="Add songs to playlist"
            title="Add songs from a list"
            onclick={openImportPage}
          >
            <Icon name="plus" size={20} />
          </button>
          <button
            class="icon-round"
            class:spinning={refreshing}
            aria-label="Refresh playlist"
            onclick={refresh}
          >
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
          <span class="eyebrow">Playlist</span>
          <span class="pl-top-title">{meta?.name ?? "Playlist"}</span>
        </div>
        <button
          class="icon-round"
          aria-label="Playlist tools"
          title="Shuffle, sort, color, clone, merge"
          onclick={() => (toolsOpen = true)}
        >
          <Icon name="sliders" size={19} />
        </button>
        <button
          class="icon-round"
          aria-label="Add songs to playlist"
          title="Add songs from a list"
          onclick={openImportPage}
        >
          <Icon name="plus" size={20} />
        </button>
        <button
          class="icon-round"
          class:spinning={refreshing}
          aria-label="Refresh playlist"
          onclick={refresh}
        >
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

  {#if toolsOpen && meta}
    <PlaylistToolsSheet
      playlist={meta}
      onClose={() => (toolsOpen = false)}
      onUpdated={handlePlaylistUpdated}
      onOpenPlaylist={openOtherPlaylist}
      onReload={reloadSavedOrder}
      onToast={(message) => showToast(message)}
    />
  {/if}

  {#if toast}
    <div class="pl-toast" role="status">{toast}</div>
  {/if}

  {#if introFlight}
    <div
      class="pl-flight"
      bind:this={flightEl}
      aria-hidden="true"
      style="left:{introFlight.x}px;top:{introFlight.y}px;width:{introFlight.w}px;height:{introFlight.h}px;border-radius:{introFlight.radius}px"
    >
      <img src={introFlight.src} alt="" draggable="false" />
    </div>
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

  .playlist-view.landscape .pl-desc {
    color: var(--ink-soft, rgba(242, 242, 238, 0.56));
    font-size: 14px;
    line-height: 20px;
    text-align: center;
    -webkit-line-clamp: 3;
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
    border-bottom: 1px solid var(--chrome-border-soft, rgba(255, 255, 255, 0.07));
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
    color: var(--ink-soft, rgba(242, 242, 238, 0.56));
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
    color: var(--ink-soft, rgba(242, 242, 238, 0.56));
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
    border: 1px solid var(--chrome-border-soft, rgba(255, 255, 255, 0.07));
    border-radius: 50%;
    background: var(--glass-chrome, rgba(24, 24, 24, 0.82));
    backdrop-filter: blur(calc(18px * var(--bg-blur-scale, 1)));
    -webkit-backdrop-filter: blur(calc(18px * var(--bg-blur-scale, 1)));
    box-shadow: var(--shadow-up, 0 6px 16px rgba(0, 0, 0, 0.35), inset 0 1px 0 rgba(255, 255, 255, 0.07));
    color: var(--text, #f2f2ee);
    cursor: pointer;
    transition: transform 120ms cubic-bezier(0.2, 0, 0, 1), background-color 160ms ease;
  }

  .icon-round:active {
    transform: scale(0.92);
    background: var(--chrome-hover, #262626);
  }

  .icon-round.spinning :global(svg) {
    animation: spin 900ms linear infinite;
  }

  @media (hover: hover) and (pointer: fine) {
    .icon-round:hover {
      background: var(--chrome-hover, #262626);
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
    color: var(--ink-muted, rgba(242, 242, 238, 0.42));
  }

  .pl-top-title {
    max-width: 100%;
    font-size: 14px;
    font-weight: 600;
    color: var(--ink-bright, rgba(242, 242, 238, 0.82));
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
    background: radial-gradient(circle, var(--chrome-fill-strong, rgba(255, 255, 255, 0.09)) 0%, rgba(255, 69, 58, 0.06) 45%, transparent 70%);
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
    background: var(--art-bg, #151515);
    box-shadow: var(--glass-shadow, 0 26px 54px rgba(0, 0, 0, 0.68)), 0 0 0 1px var(--chrome-border-soft, rgba(255, 255, 255, 0.06)), inset 0 1px 0 var(--chrome-border, rgba(255, 255, 255, 0.1));
  }

  .pl-cover.cover-pending {
    opacity: 0;
  }

  .pl-flight {
    position: fixed;
    z-index: 400;
    overflow: hidden;
    background: var(--art-bg, #151515);
    pointer-events: none;
    box-shadow: var(--glass-shadow, 0 26px 54px rgba(0, 0, 0, 0.68)), 0 0 0 1px var(--chrome-border-soft, rgba(255, 255, 255, 0.06));
    will-change: transform, filter;
  }

  .pl-flight img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .playlist-view.pl-intro .pl-hero {
    animation: none;
  }

  .playlist-view.pl-intro .pl-top,
  .playlist-view.pl-intro .pl-left-top {
    animation: plIntroTop 500ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) 50ms both;
  }

  .playlist-view.pl-intro .pl-bg {
    animation: plIntroFade 720ms ease 30ms both;
  }

  .playlist-view.pl-intro .pl-ambient {
    opacity: 0;
    transform: scale(1.28);
    transition: opacity 620ms ease, transform 820ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1));
  }

  .playlist-view.pl-intro .pl-ambient.ambient-ready {
    opacity: 0.24;
    transform: scale(1.18);
  }

  .playlist-view.pl-intro .pl-right-inner {
    animation: plIntroFade 520ms ease 90ms both;
  }

  .playlist-view.pl-intro .pl-info > * {
    animation: plIntroBuild 560ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
  }

  .playlist-view.pl-intro .pl-info > *:nth-child(1) {
    animation-delay: 100ms;
  }

  .playlist-view.pl-intro .pl-info > *:nth-child(2) {
    animation-delay: 150ms;
  }

  .playlist-view.pl-intro .pl-info > *:nth-child(3) {
    animation-delay: 205ms;
  }

  .playlist-view.pl-intro .pl-info > *:nth-child(4) {
    animation-delay: 260ms;
  }

  .playlist-view.pl-intro .pl-info > *:nth-child(5) {
    animation-delay: 315ms;
  }

  .playlist-view.pl-intro .pl-skeleton,
  .playlist-view.pl-intro .pl-state {
    animation: plIntroBuild 560ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) 140ms both;
  }

  .playlist-view.pl-intro .pl-tracks .pl-row,
  .playlist-view.pl-intro .land-tracks .land-row {
    animation: plIntroRow 480ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
    animation-delay: calc(170ms + var(--i, 0) * 30ms);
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
    background: var(--placeholder-gradient, var(--placeholder-gradient));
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
    background: var(--chrome-fill-strong, rgba(255, 255, 255, 0.08));
    border: 1px solid var(--chrome-border-soft, rgba(255, 255, 255, 0.05));
    font-size: 12px;
    font-weight: 600;
    color: var(--ink-bright, rgba(242, 242, 238, 0.82));
    line-height: 1.25;
  }

  .pl-desc {
    margin: 5px 0 0;
    max-width: 560px;
    font-size: 13px;
    line-height: 1.4;
    text-align: center;
    color: var(--ink-soft, rgba(242, 242, 238, 0.56));
    display: -webkit-box;
    -webkit-line-clamp: 3;
    -webkit-box-orient: vertical;
    overflow: hidden;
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
    border: 1px solid var(--chrome-border-soft, rgba(255, 255, 255, 0.08));
    border-radius: 22px;
    background: var(--chrome-fill-strong, rgba(255, 255, 255, 0.08));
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
    box-shadow: var(--shadow-up, 0 10px 24px rgba(0, 0, 0, 0.45));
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
      background: var(--chrome-fill-stronger, rgba(255, 255, 255, 0.13));
    }
  }

  .refresh-note {
    font-size: 12px;
    color: var(--ink-muted, rgba(242, 242, 238, 0.42));
  }

  .pl-tracks {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 2px;
    margin-top: 2px;
    padding-top: 8px;
    border-top: 1px solid var(--chrome-border-soft, rgba(255, 255, 255, 0.06));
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
    background: var(--chrome-fill, rgba(255, 255, 255, 0.07));
  }

  .pl-row.active-track {
    background: var(--chrome-fill, rgba(255, 255, 255, 0.07));
    border-color: var(--chrome-border-soft, rgba(255, 255, 255, 0.09));
  }

  @media (hover: hover) and (pointer: fine) {
    .pl-row:hover {
      background: var(--chrome-fill-soft, rgba(255, 255, 255, 0.055));
    }
  }

  .pl-num {
    width: 28px;
    flex-shrink: 0;
    text-align: center;
    font-size: 14px;
    font-weight: 700;
    color: var(--ink-muted, rgba(242, 242, 238, 0.42));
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
    background: var(--art-bg, #151515);
    box-shadow: var(--shadow-up, 0 4px 10px rgba(0, 0, 0, 0.4));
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

  .pl-title-line {
    display: flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
  }

  .pl-title-line .pl-track-title {
    min-width: 0;
    flex: 0 1 auto;
  }

  .offline-ind {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    flex-shrink: 0;
    height: 19px;
    padding: 0 6px;
    border-radius: 999px;
    border: 1px solid var(--chrome-border, rgba(255, 255, 255, 0.085));
    background: var(--chrome-fill-strong, rgba(255, 255, 255, 0.08));
    color: var(--ink-bright, rgba(242, 242, 238, 0.82));
    font-size: 9.5px;
    font-weight: 800;
    letter-spacing: 0.02em;
    line-height: 1;
    box-shadow: inset 0 1px 0 var(--chrome-border-soft, rgba(255, 255, 255, 0.07));
  }

  .offline-ind.subtle {
    padding: 0;
    border: none;
    background: transparent;
    color: var(--ink-soft, rgba(242, 242, 238, 0.55));
    box-shadow: none;
  }

  .offline-ind.subtle .offline-ind-label {
    display: none;
  }

  .offline-ind.offline {
    background: var(--chrome-fill-stronger, rgba(242, 242, 238, 0.14));
    border-color: var(--chrome-border-strong, rgba(242, 242, 238, 0.16));
    color: var(--text, #f2f2ee);
  }

  .offline-ind.subtle.offline {
    background: transparent;
    border-color: transparent;
    color: var(--ink-soft, rgba(242, 242, 238, 0.62));
  }

  .offline-ind.active {
    background: var(--chrome-fill, rgba(255, 255, 255, 0.07));
    color: var(--ink-bright, rgba(242, 242, 238, 0.86));
  }

  .offline-ind.failed {
    background: transparent;
    border-color: var(--accent-red, #ff453a);
    color: var(--accent-red, #ff453a);
  }

  .offline-ind.subtle.failed {
    background: transparent;
    border-color: transparent;
    color: var(--accent-red, #ff453a);
  }

  .offline-spin {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    border: 1.5px solid var(--chrome-border-strong, rgba(242, 242, 238, 0.22));
    border-top-color: currentColor;
    animation: offlineSpin 0.75s linear infinite;
  }

  .action-count {
    display: inline-grid;
    place-items: center;
    min-width: 20px;
    height: 20px;
    padding: 0 6px;
    border-radius: 999px;
    background: var(--chrome-fill-stronger, rgba(242, 242, 238, 0.16));
    color: inherit;
    font-size: 10.5px;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
    line-height: 1;
  }

  .action-count.active {
    background: var(--chrome-fill-stronger, rgba(242, 242, 238, 0.24));
    box-shadow: 0 0 0 3px var(--chrome-border-soft, rgba(242, 242, 238, 0.09));
  }

  .download-manager-btn {
    position: relative;
  }

  @keyframes offlineSpin {
    to {
      transform: rotate(360deg);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .offline-spin {
      animation: none;
    }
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
    color: var(--accent, #ffffff);
  }

  .artist-link {
    cursor: pointer;
    text-decoration: underline;
    text-decoration-color: var(--chrome-border-strong, rgba(255, 255, 255, 0.22));
    text-underline-offset: 2px;
  }

  .artist-link:hover {
    color: var(--text, #f2f2ee);
    text-decoration-color: var(--text-2, rgba(255, 255, 255, 0.65));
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
    color: var(--ink-muted, rgba(242, 242, 238, 0.46));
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
    background: var(--chrome-fill, rgba(255, 255, 255, 0.06));
    color: var(--ink-bright, rgba(242, 242, 238, 0.82));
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
    background: var(--accent, #ffffff);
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
    border-top: 1px solid var(--chrome-border-soft, rgba(255, 255, 255, 0.06));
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
    background: var(--skeleton-gradient, var(--skeleton-gradient));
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
    border: 1px solid var(--chrome-border-soft, rgba(255, 255, 255, 0.08));
    border-radius: 20px;
    background: var(--chrome-fill-strong, rgba(255, 255, 255, 0.08));
    color: var(--text, #f2f2ee);
    font-weight: 700;
    cursor: pointer;
  }

  .pl-more {
    display: flex;
    justify-content: center;
    padding: 18px 0 10px;
  }

  .pl-more-btn {
    border: 1px solid var(--border, #262626);
    background: var(--chrome-fill-soft, rgba(255, 255, 255, 0.04));
    color: var(--ink-bright, rgba(242, 242, 238, 0.82));
    font-family: inherit;
    font-size: 13px;
    font-weight: 600;
    padding: 10px 18px;
    border-radius: 999px;
    cursor: pointer;
    transition: transform 140ms ease-out, background-color 160ms ease, opacity 160ms ease;
  }

  .pl-more-btn:active:not(:disabled) {
    transform: scale(0.97);
    background: var(--chrome-fill-strong, rgba(255, 255, 255, 0.08));
  }

  .pl-more-btn:disabled {
    opacity: 0.6;
    cursor: default;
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
    background: var(--toast-bg, rgba(28, 28, 28, 0.95));
    border: 1px solid var(--toast-border, rgba(255, 255, 255, 0.09));
    box-shadow: var(--menu-shadow, 0 12px 28px rgba(0, 0, 0, 0.55));
    color: var(--text, #f2f2ee);
    font-size: 14px;
    font-weight: 600;
    text-align: center;
  }

  @keyframes zoomCover {
    from {
      opacity: 0;
      transform: scale(0.94);
    }
    to {
      opacity: 1;
      transform: scale(1);
    }
  }

  @keyframes plIntroTop {
    from {
      opacity: 0;
      transform: translateY(-12px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  @keyframes plIntroBuild {
    from {
      opacity: 0;
      transform: translateY(16px) scale(0.975);
      filter: blur(4px);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
      filter: blur(0);
    }
  }

  @keyframes plIntroRow {
    from {
      opacity: 0;
      transform: translateY(14px) scale(0.985);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }

  @keyframes plIntroFade {
    from {
      opacity: 0;
    }
    to {
      opacity: 1;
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

    .pl-desc {
      font-size: 14px;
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
      background: var(--landscape-bg, var(--landscape-bg));
    }

    .playlist-view.landscape .pl-left {
      width: clamp(290px, 24vw, 360px);
      border-right: 1px solid var(--chrome-border-soft, rgba(255, 255, 255, 0.06));
      background: linear-gradient(180deg, var(--chrome-fill-soft, rgba(255, 255, 255, 0.03)), transparent);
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
      background: var(--chrome-fill-soft, rgba(255, 255, 255, 0.04));
    }

    .playlist-view.landscape .land-row .land-art {
      width: 50px;
      height: 50px;
      border-radius: 11px;
    }

    .playlist-view.landscape .land-row .pl-track-title {
      font-size: 16px;
    }
  }</style>
