<script lang="ts">
  import { untrack } from "svelte";
  import { appState, onStateChange, setRoute } from "../state.ts";
  import { browse, getPlaylists, getRecentTracks, getPlaylistTracks } from "../api.ts";
  import { playNow, togglePlayback } from "../player.ts";
  import { openPlayer } from "../transition.ts";
  import {
    readLibraryCache,
    readHomeCache,
    writeHomeCache,
    writePlaylistMeta,
    recordPlaylistPlayed,
    sortPlaylistsForHome,
    lastPlayedAt,
  } from "../cache.ts";
  import Icon from "./Icon.svelte";
  import ProfileOverlay from "./ProfileOverlay.svelte";

  const libraryCache = readLibraryCache();
  const homeCache = readHomeCache();

  let featured = $state<any[]>(homeCache?.featured?.slice(0, 16) ?? []);
  let playlists = $state<any[]>(libraryCache?.playlists ?? []);
  let recent = $state<any[]>(
    (homeCache?.recent?.length ? homeCache.recent : appState.recentTracks).slice(0, 14),
  );
  let loading = $state(!(libraryCache || homeCache));
  let loadError = $state("");
  let activeTrackId = $state<string | null>(null);
  let isAuthenticated = $state(appState.isAuthenticated);
  let isPlaying = $state(appState.isPlaying);
  let currentTrack: any = $state(appState.currentTrack);
  let quickPlaylistId = $state<string | null>(null);
  let toast = $state("");
  let toastTimer: ReturnType<typeof setTimeout> | undefined;
  let homeRoot: HTMLElement | undefined = $state();
  let scrolled = $state(false);
  let playedVersion = $state(0);
  let profileOpen = $state(false);

  const greeting = $derived.by(() => {
    const hour = new Date().getHours();
    if (hour < 12) return "Good morning";
    if (hour < 18) return "Good afternoon";
    return "Good evening";
  });

  const sortedPlaylists = $derived.by(() => {
    void playedVersion;
    return sortPlaylistsForHome(playlists);
  });
  const visiblePlaylists = $derived(sortedPlaylists.slice(0, 8));
  const heroTrack = $derived(currentTrack ?? recent[0] ?? featured[0] ?? null);
  const heroIsCurrent = $derived(!!currentTrack);
  const newestPlayedId = $derived.by(() => {
    void playedVersion;
    for (const p of sortedPlaylists) {
      if (p?.id && lastPlayedAt(p.id) > 0) return p.id;
    }
    return null;
  });

  $effect(() => {
    let alive = true;
    const syncLocal = () => {
      activeTrackId = appState.currentTrack?.id ?? null;
      currentTrack = appState.currentTrack;
      isPlaying = appState.isPlaying;
      isAuthenticated = appState.isAuthenticated;
    };
    syncLocal();
    const off = onStateChange(syncLocal);
    untrack(() => {
      void loadHome(() => alive);
    });
    return () => {
      alive = false;
      off();
      if (toastTimer) clearTimeout(toastTimer);
    };
  });

  $effect(() => {
    const scroller = homeRoot?.closest(".content") as HTMLElement | null;
    if (!scroller) return;
    const onScroll = () => {
      scrolled = scroller.scrollTop > 10;
    };
    onScroll();
    scroller.addEventListener("scroll", onScroll, { passive: true });
    return () => scroller.removeEventListener("scroll", onScroll);
  });

  function showToast(message: string) {
    toast = message;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toast = "";
    }, 2800);
  }

  function scrollTop() {
    const scroller = homeRoot?.closest(".content") as HTMLElement | null;
    if (!scroller) return;
    scroller.scrollTo({ top: 0, behavior: appState.reducedMotion ? "auto" : "smooth" });
  }

  async function loadHome(isAlive: () => boolean) {
    if (featured.length === 0 && playlists.length === 0 && recent.length === 0) loading = true;
    loadError = "";
    try {
      const results = await Promise.allSettled([
        browse(),
        getPlaylists(),
        getRecentTracks(),
      ]);
      if (!isAlive()) return;
      const [browseRes, playlistsRes, recentRes] = results;
      if (browseRes.status === "fulfilled") {
        featured = (browseRes.value ?? []).slice(0, 16);
      }
      if (playlistsRes.status === "fulfilled") {
        playlists = (playlistsRes.value ?? []).slice();
      }
      const serverRecent = recentRes.status === "fulfilled" ? (recentRes.value ?? []) : [];
      const merged = [...appState.recentTracks, ...serverRecent, ...recent];
      const seen = new Set<string>();
      recent = merged.filter((t) => {
        if (!t?.id || seen.has(t.id)) return false;
        seen.add(t.id);
        return true;
      }).slice(0, 14);
      if (results.some((r) => r.status === "fulfilled")) {
        writeHomeCache(featured.slice(0, 12), recent.slice(0, 6));
      }
      if (browseRes.status === "rejected" && playlistsRes.status === "rejected" && playlists.length === 0 && featured.length === 0) {
        loadError = typeof browseRes.reason === "string"
          ? browseRes.reason
          : "Could not load music right now.";
      }
    } catch (e: any) {
      if (isAlive() && featured.length === 0 && playlists.length === 0) {
        loadError = e?.message ?? "Could not load music right now.";
      }
    } finally {
      if (isAlive()) loading = false;
    }
  }

  function playTrackItem(track: any, list: any[] = [], index = 0, originEl?: Element | null) {
    if (!track) return;
    const queueList = list.length > 0 ? list : [track];
    if (originEl) openPlayer(originEl);
    playNow(track, queueList, Math.max(0, index)).catch((e) => {
      showToast(typeof e === "string" ? e : e?.message ?? "Could not play this track.");
    });
    if (!originEl) openPlayer();
  }

  function toggleHeroPlay() {
    if (!heroIsCurrent) {
      if (heroTrack) playTrackItem(heroTrack, recent.length ? recent : featured, 0);
      return;
    }
    togglePlayback().catch((e) => showToast(e?.message ?? "Playback failed."));
  }

  function openHeroPlayer(originEl?: Element | null) {
    if (!heroTrack) return;
    if (!heroIsCurrent) {
      playTrackItem(heroTrack, recent.length ? recent : featured, 0, originEl);
      return;
    }
    openPlayer(originEl);
  }

  function openPlaylist(playlist: any) {
    if (!playlist?.id) return;
    writePlaylistMeta(playlist);
    recordPlaylistPlayed(playlist.id);
    playedVersion += 1;
    setRoute(`/playlist/${encodeURIComponent(playlist.id)}`);
  }

  async function quickPlayPlaylist(playlist: any, e: MouseEvent) {
    e.stopPropagation();
    if (!playlist?.id || quickPlaylistId) return;
    quickPlaylistId = playlist.id;
    try {
      const tracks = await getPlaylistTracks(playlist.id);
      if (!tracks || tracks.length === 0) {
        showToast("This playlist has no playable tracks.");
        return;
      }
      recordPlaylistPlayed(playlist.id);
      playedVersion += 1;
      const start = Math.floor(Math.random() * tracks.length);
      playTrackItem(tracks[start], tracks, start);
    } catch (err: any) {
      showToast(typeof err === "string" ? err : err?.message ?? "Could not play this playlist.");
    } finally {
      quickPlaylistId = null;
    }
  }

  function shufflePlay() {
    const pool = [...featured, ...recent];
    if (pool.length === 0) {
      showToast("Nothing to play yet. Try searching for music.");
      return;
    }
    const pick = Math.floor(Math.random() * pool.length);
    playTrackItem(pool[pick], pool, pick);
  }

  function formatTime(ms: number) {
    const totalSeconds = Math.floor((ms || 0) / 1000);
    const m = Math.floor(totalSeconds / 60);
    const s = totalSeconds % 60;
    return `${m}:${s.toString().padStart(2, "0")}`;
  }

  function sourceShort(source: string) {
    return source === "youtube_music" ? "YouTube Music" : source === "spotify" ? "Spotify" : "Local";
  }
</script>

<div class="home-view" bind:this={homeRoot}>
  <header class="home-head" class:scrolled={scrolled}>
    <button class="brand-btn" aria-label="Scroll to top" onclick={scrollTop}>
      <img class="brand-logo" src="/cherub.png" alt="" draggable="false" />
      <span class="brand-copy">
        <span class="brand-title dot-display">Divine</span>
        <span class="brand-sub">{greeting}</span>
      </span>
    </button>
    <div class="head-actions">
      {#if !isAuthenticated}
        <button class="head-pill" onclick={() => setRoute("/login")}>Log in</button>
      {/if}
      <button class="head-btn" aria-label="Search" onclick={() => setRoute("/search")}>
        <Icon name="search" size={20} />
      </button>
      <button class="head-btn" aria-label="Profile" onclick={() => (profileOpen = true)}>
        <Icon name="user" size={20} />
      </button>
    </div>
  </header>

  {#if loading}
    <div class="home-skeleton" aria-live="polite" aria-label="Loading your music">
      <div class="sk-hero"></div>
      <div class="sk-heading"></div>
      <div class="sk-grid">
        {#each Array(6) as _, i}
          <div class="sk-tile" style="animation-delay:{i * 60}ms"><span></span><i></i></div>
        {/each}
      </div>
      <div class="sk-strip">
        {#each Array(4) as _, i}
          <div class="sk-card" style="animation-delay:{i * 60}ms"></div>
        {/each}
      </div>
    </div>
  {:else}
    {#if heroTrack}
      <section class="hero" aria-label="Continue listening">
        <div
          class="hero-card"
          class:playing={heroIsCurrent && isPlaying}
          role="button"
          tabindex="0"
          aria-label={heroIsCurrent ? `Open player: ${heroTrack.title}` : `Play ${heroTrack.title} by ${heroTrack.artist}`}
          onclick={(e) => openHeroPlayer(e.currentTarget.querySelector(".hero-cover"))}
          onkeydown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openHeroPlayer(e.currentTarget.querySelector(".hero-cover")); } }}
          style:--hero-color={heroTrack.color || "#1f1f1f"}
        >
          <span class="hero-tint" aria-hidden="true"></span>
          <div class="hero-art" data-mini-origin>
            {#if heroTrack.thumbnail}
              <img src={heroTrack.thumbnail} alt="" draggable="false" />
            {:else}
              <span class="cover-placeholder"><Icon name="music" size={26} /></span>
            {/if}
          </div>
          <div class="hero-copy">
            <span class="hero-eyebrow">{heroIsCurrent ? (isPlaying ? "Now playing" : "Paused") : "Pick up where you left off"}</span>
            <span class="hero-title">{heroTrack.title}</span>
            <span class="hero-artist">{heroTrack.artist}</span>
          </div>
          <div class="hero-actions">
            <button
              class="hero-play"
              aria-label={heroIsCurrent ? (isPlaying ? "Pause" : "Play") : `Play ${heroTrack.title}`}
              onclick={(e) => { e.stopPropagation(); toggleHeroPlay(); }}
            >
              <Icon name={heroIsCurrent && isPlaying ? "pause" : "play"} size={20} />
            </button>
          </div>
        </div>
        <div class="hero-quick">
          <button class="quick-btn" aria-label="Shuffle play" onclick={shufflePlay}>
            <Icon name="shuffle" size={18} />
            <span>Shuffle</span>
          </button>
          <button class="quick-btn" aria-label="Search music" onclick={() => setRoute("/search")}>
            <Icon name="search" size={18} />
            <span>Search</span>
          </button>
        </div>
      </section>
    {:else if loadError}
      <section class="empty-state">
        <div class="empty-icon"><Icon name="music" size={26} /></div>
        <div class="empty-text">{loadError}</div>
        <div class="empty-hint">Search for a song or open Library to find music.</div>
        <button class="empty-action" onclick={() => setRoute("/library")}>Open Library</button>
      </section>
    {/if}

    <section class="section" style="--i: 0" aria-label="Playlists">
      <div class="section-header">
        <div class="section-heading">
          <h2 class="section-title">Your playlists</h2>
          {#if visiblePlaylists.length > 0}
            <span class="section-count">{sortedPlaylists.length}</span>
          {/if}
        </div>
        <button class="link-btn" onclick={() => setRoute("/library")}>
          <span>See all</span>
          <Icon name="chevron-right" size={15} />
        </button>
      </div>
      {#if visiblePlaylists.length > 0}
        <div class="pl-grid">
          {#each visiblePlaylists as playlist, i (playlist.id ?? i)}
            <div
              class="pl-tile"
              class:played-recently={playlist.id === newestPlayedId}
              role="button"
              tabindex="0"
              aria-label={`Open playlist ${playlist.name}`}
              onclick={() => openPlaylist(playlist)}
              onkeydown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openPlaylist(playlist); } }}
              style:--i={i}
            >
              <span class="pl-cover">
                {#if playlist.thumbnail}
                  <img src={playlist.thumbnail} alt="" draggable="false" />
                {:else}
                  <span class="cover-placeholder"><Icon name="library" size={22} /></span>
                {/if}
              </span>
              <span class="pl-copy">
                <span class="pl-name">{playlist.name}</span>
                <span class="pl-meta">{playlist.track_count ?? 0} songs · {playlist.owner || sourceShort(playlist.source)}</span>
              </span>
              <span
                class="pl-quick-play"
                class:busy={quickPlaylistId === playlist.id}
                role="button"
                tabindex="0"
                aria-label={`Play ${playlist.name}`}
                onclick={(e) => quickPlayPlaylist(playlist, e)}
                onkeydown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); quickPlayPlaylist(playlist, e as any); } }}
              >
                <Icon name={quickPlaylistId === playlist.id ? "sync" : "play"} size={15} />
              </span>
            </div>
          {/each}
        </div>
      {:else}
        <div class="soft-empty">No playlists yet. Connect an account or import one from Library.</div>
      {/if}
    </section>

    <section class="section" style="--i: 1" aria-label="Recently played">
      <div class="section-header">
        <div class="section-heading">
          <h2 class="section-title">Recently played</h2>
        </div>
        {#if recent.length > 0}
          <button class="link-btn" onclick={() => setRoute("/search")}>
            <span>Find more</span>
            <Icon name="chevron-right" size={15} />
          </button>
        {/if}
      </div>
      {#if recent.length > 0}
        <div class="recent-strip">
          {#each recent as track, i (track.id ?? i)}
            <div
              class="recent-card"
              class:active={activeTrackId === track.id}
              role="button"
              tabindex="0"
              aria-label={`Play ${track.title} by ${track.artist}`}
              onclick={(e) => playTrackItem(track, recent, i, e.currentTarget.querySelector(".recent-cover"))}
              onkeydown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); playTrackItem(track, recent, i, e.currentTarget.querySelector(".recent-cover")); } }}
              style:--i={i}
            >
              <div class="recent-cover" data-mini-origin>
                {#if track.thumbnail}
                  <img src={track.thumbnail} alt="" draggable="false" loading="lazy" />
                {:else}
                  <span class="cover-placeholder"><Icon name="music" size={26} /></span>
                {/if}
                <span class="recent-play" aria-hidden="true">
                  {#if activeTrackId === track.id && isPlaying}
                    <span class="eq-bars"><i></i><i></i><i></i></span>
                  {:else}
                    <Icon name="play" size={15} />
                  {/if}
                </span>
              </div>
              <div class="recent-info">
                <span class="recent-title">{track.title}</span>
                <span class="recent-artist">{track.artist}</span>
              </div>
            </div>
          {/each}
        </div>
      {:else}
        <div class="soft-empty">Tracks you play will show up here for quick access.</div>
      {/if}
    </section>

    {#if featured.length > 0}
      <section class="section" style="--i: 2" aria-label="Featured">
        <div class="section-header">
          <div class="section-heading">
            <h2 class="section-title">Featured</h2>
          </div>
          <button class="link-btn" onclick={() => setRoute("/library")}>
            <span>Browse all</span>
            <Icon name="chevron-right" size={15} />
          </button>
        </div>
        <div class="featured-strip">
          {#each featured as track, i (track.id ?? i)}
            <div
              class="featured-card"
              class:active={activeTrackId === track.id}
              role="button"
              tabindex="0"
              aria-label={`Play ${track.title} by ${track.artist}`}
              onclick={(e) => playTrackItem(track, featured, i, e.currentTarget.querySelector(".featured-cover"))}
              onkeydown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); playTrackItem(track, featured, i, e.currentTarget.querySelector(".featured-cover")); } }}
              style:--i={i}
            >
              <div class="featured-cover" data-mini-origin>
                {#if track.thumbnail}
                  <img src={track.thumbnail} alt="" draggable="false" loading="lazy" />
                {:else}
                  <span class="cover-placeholder"><Icon name="music" size={28} /></span>
                {/if}
                <span class="featured-play" aria-hidden="true">
                  <Icon name={activeTrackId === track.id && isPlaying ? "pause" : "play"} size={16} />
                </span>
              </div>
              <div class="featured-info">
                <span class="featured-title">{track.title}</span>
                <span class="featured-artist">{track.artist}</span>
                {#if track.duration_ms}
                  <span class="featured-time">{formatTime(track.duration_ms)}</span>
                {/if}
              </div>
            </div>
          {/each}
        </div>
      </section>
    {/if}

    {#if !heroTrack && visiblePlaylists.length === 0 && recent.length === 0 && featured.length === 0 && !loadError}
      <section class="empty-state">
        <div class="empty-icon"><Icon name="music" size={26} /></div>
        <div class="empty-text">Your music lives here</div>
        <div class="empty-hint">Connect Google or Spotify in Library, or search for a song to start.</div>
        <button class="empty-action" onclick={() => setRoute("/search")}>Search music</button>
      </section>
    {/if}
  {/if}

  {#if toast}
    <div class="home-toast" role="status">{toast}</div>
  {/if}
</div>

<ProfileOverlay open={profileOpen} onClose={() => (profileOpen = false)} />

<style>
  .home-view {
    position: relative;
    padding: 0 16px 230px;
    max-width: 1040px;
    margin: 0 auto;
  }

  /* Floating scroll-edge header */
  .home-head {
    position: sticky;
    top: 0;
    z-index: 20;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin: 0 -16px;
    padding: calc(10px + env(safe-area-inset-top, 0px)) 16px 10px;
    background: transparent;
    border-bottom: 1px solid transparent;
    transition: background-color 220ms ease, border-color 220ms ease, backdrop-filter 220ms ease;
  }

  .home-head.scrolled {
    background: rgba(10, 10, 10, 0.74);
    backdrop-filter: blur(22px) saturate(1.25);
    -webkit-backdrop-filter: blur(22px) saturate(1.25);
    border-bottom-color: rgba(255, 255, 255, 0.06);
  }

  .brand-btn {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
    padding: 2px 4px 2px 0;
    border: none;
    background: transparent;
    color: inherit;
    cursor: pointer;
    border-radius: 12px;
    transition: transform 120ms cubic-bezier(0.2, 0, 0, 1), opacity 140ms ease;
  }

  .brand-btn:active {
    transform: scale(0.96);
  }

  .brand-logo {
    width: 34px;
    height: 34px;
    display: block;
    object-fit: contain;
    flex-shrink: 0;
    background: transparent;
    border: none;
    border-radius: 0;
    box-shadow: none;
  }

  .brand-copy {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    line-height: 1.05;
    min-width: 0;
  }

  .brand-title {
    font-size: 23px;
    font-weight: 800;
    letter-spacing: -0.3px;
  }

  .brand-sub {
    font-size: 12px;
    font-weight: 600;
    color: var(--text-2, #8c8c87);
    margin-top: 2px;
  }

  .head-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
  }

  .head-btn {
    width: 40px;
    height: 40px;
    display: flex;
    align-items: center;
    justify-content: center;
    border: 1px solid rgba(255, 255, 255, 0.08);
    border-radius: 50%;
    background: rgba(255, 255, 255, 0.06);
    color: var(--text, #f2f2ee);
    cursor: pointer;
    transition: transform 120ms cubic-bezier(0.2, 0, 0, 1), background-color 160ms ease;
  }

  .head-btn:active {
    transform: scale(0.9);
    background: rgba(255, 255, 255, 0.12);
  }

  .head-pill {
    min-height: 36px;
    padding: 0 14px;
    border: none;
    border-radius: 18px;
    background: var(--accent, #f2f2ee);
    color: var(--on-accent, #0a0a0a);
    font-size: 14px;
    font-weight: 700;
    cursor: pointer;
  }

  @media (hover: hover) and (pointer: fine) {
    .head-btn:hover {
      background: rgba(255, 255, 255, 0.11);
    }
  }

  /* Hero */
  .hero {
    margin: 8px 0 22px;
    display: flex;
    flex-direction: column;
    gap: 10px;
    animation: rise 460ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
  }

  .hero-card {
    position: relative;
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 12px;
    border-radius: 22px;
    overflow: hidden;
    background: linear-gradient(160deg, #1d1d1d 0%, #141414 58%, #101010 100%);
    border: 1px solid rgba(255, 255, 255, 0.07);
    box-shadow: 0 18px 40px rgba(0, 0, 0, 0.42), inset 0 1px 0 rgba(255, 255, 255, 0.08);
    cursor: pointer;
    transition: transform 160ms cubic-bezier(0.2, 0, 0, 1), box-shadow 200ms ease;
  }

  .hero-card:active {
    transform: scale(0.985);
  }

  .hero-card.playing {
    border-color: rgba(255, 255, 255, 0.16);
  }

  @media (hover: hover) and (pointer: fine) {
    .hero-card:hover {
      box-shadow: 0 22px 46px rgba(0, 0, 0, 0.5), inset 0 1px 0 rgba(255, 255, 255, 0.1);
    }
  }

  .hero-tint {
    position: absolute;
    inset: 0;
    background: var(--hero-color, #1f1f1f);
    opacity: 0.26;
    pointer-events: none;
  }

  .hero-card > :not(.hero-tint) {
    position: relative;
    z-index: 1;
  }

  .hero-art {
    width: 78px;
    height: 78px;
    border-radius: 16px;
    overflow: hidden;
    flex-shrink: 0;
    background: #0a0a0a;
    box-shadow: 0 10px 24px rgba(0, 0, 0, 0.5);
  }

  .hero-art img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .hero-copy {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .hero-eyebrow {
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 1.5px;
    text-transform: uppercase;
    color: rgba(255, 255, 255, 0.56);
  }

  .hero-title {
    font-size: 21px;
    font-weight: 800;
    line-height: 1.1;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .hero-artist {
    font-size: 14px;
    color: rgba(242, 242, 238, 0.66);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .hero-actions {
    flex-shrink: 0;
  }

  .hero-play {
    width: 46px;
    height: 46px;
    border: none;
    border-radius: 50%;
    background: var(--accent, #f2f2ee);
    color: var(--on-accent, #0a0a0a);
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    box-shadow: 0 8px 20px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.5);
    transition: transform 120ms cubic-bezier(0.2, 0, 0, 1);
  }

  .hero-play:active {
    transform: scale(0.88);
  }

  .hero-quick {
    display: flex;
    gap: 8px;
  }

  .quick-btn {
    flex: 1;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    min-height: 42px;
    border: 1px solid rgba(255, 255, 255, 0.07);
    border-radius: 14px;
    background: rgba(255, 255, 255, 0.04);
    color: var(--text, #f2f2ee);
    font-size: 15px;
    font-weight: 700;
    cursor: pointer;
    transition: transform 120ms cubic-bezier(0.2, 0, 0, 1), background-color 160ms ease;
  }

  .quick-btn:active {
    transform: scale(0.97);
    background: rgba(255, 255, 255, 0.09);
  }

  /* Sections */
  .section {
    margin-bottom: 24px;
    animation: rise 460ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
    animation-delay: calc(var(--i, 0) * 70ms);
  }

  .section-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 10px;
    padding: 0 2px;
  }

  .section-heading {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }

  .section-title {
    font-size: 21px;
    font-weight: 800;
    margin: 0;
    line-height: 1.1;
  }

  .section-count {
    font-size: 12px;
    font-weight: 700;
    padding: 2px 8px;
    border-radius: 10px;
    background: rgba(255, 255, 255, 0.08);
    color: var(--text-2, #a4a49e);
  }

  .link-btn {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    min-height: 40px;
    padding: 0 4px 0 8px;
    border: none;
    background: transparent;
    color: var(--text-2, #a4a49e);
    font-size: 14px;
    font-weight: 700;
    cursor: pointer;
    border-radius: 10px;
    transition: color 140ms ease, opacity 140ms ease;
  }

  .link-btn:active {
    opacity: 0.65;
  }

  @media (hover: hover) and (pointer: fine) {
    .link-btn:hover {
      color: var(--text, #f2f2ee);
    }
  }

  .cover-placeholder {
    width: 100%;
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--text-2, #8c8c87);
    background: radial-gradient(circle at 38% 30%, #282828, #111111);
  }

  /* Playlist tiles: 2-column compact rows */
  .pl-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
  }

  .pl-tile {
    position: relative;
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
    padding: 8px;
    border: 1px solid rgba(255, 255, 255, 0.05);
    border-radius: 16px;
    background: linear-gradient(160deg, #1b1b1b 0%, #151515 100%);
    box-shadow: 0 6px 14px rgba(0, 0, 0, 0.32), inset 0 1px 0 rgba(255, 255, 255, 0.06);
    color: var(--text, #f2f2ee);
    text-align: left;
    cursor: pointer;
    animation: rise 380ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
    animation-delay: calc(var(--i, 0) * 40ms);
    transition: transform 140ms cubic-bezier(0.2, 0, 0, 1), background-color 180ms ease, border-color 180ms ease;
  }

  .pl-tile:active {
    transform: scale(0.975);
  }

  .pl-cover {
    width: 52px;
    height: 52px;
    border-radius: 11px;
    overflow: hidden;
    flex-shrink: 0;
    background: #0a0a0a;
    box-shadow: 0 5px 12px rgba(0, 0, 0, 0.45);
  }

  .pl-cover img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .pl-copy {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding-right: 22px;
  }

  .pl-name {
    font-size: 15px;
    font-weight: 700;
    line-height: 1.15;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .pl-meta {
    font-size: 12px;
    color: var(--text-2, #8c8c87);
    line-height: 1.15;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .pl-tile.played-recently .pl-meta {
    color: rgba(255, 255, 255, 0.7);
  }

  .pl-quick-play {
    position: absolute;
    right: 8px;
    bottom: 8px;
    width: 28px;
    height: 28px;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    background: rgba(255, 255, 255, 0.1);
    color: var(--text, #f2f2ee);
    transition: transform 120ms cubic-bezier(0.2, 0, 0, 1), background-color 160ms ease;
  }

  .pl-quick-play:active {
    transform: scale(0.86);
    background: rgba(255, 255, 255, 0.2);
  }

  .pl-quick-play.busy :global(svg) {
    animation: spin 900ms linear infinite;
  }

  @media (hover: hover) and (pointer: fine) {
    .pl-tile:hover {
      background: #202020;
      border-color: rgba(255, 255, 255, 0.1);
      transform: translateY(-1px);
    }

    .pl-quick-play:hover {
      background: var(--accent, #f2f2ee);
      color: var(--on-accent, #0a0a0a);
    }
  }

  @media (min-width: 720px) {
    .pl-grid {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }

  /* Horizontal strips */
  .recent-strip,
  .featured-strip {
    display: flex;
    gap: 14px;
    overflow-x: auto;
    padding: 4px 2px 10px;
    margin: 0 -2px;
    scrollbar-width: none;
    scroll-snap-type: x proximity;
  }

  .recent-strip::-webkit-scrollbar,
  .featured-strip::-webkit-scrollbar {
    display: none;
  }

  .recent-card {
    flex: 0 0 132px;
    display: flex;
    flex-direction: column;
    gap: 7px;
    cursor: pointer;
    scroll-snap-align: start;
    animation: rise 400ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
    animation-delay: calc(var(--i, 0) * 40ms);
  }

  .recent-cover {
    position: relative;
    width: 100%;
    aspect-ratio: 1;
    border-radius: 15px;
    overflow: hidden;
    background: #0f0f0f;
    box-shadow: 0 10px 22px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.07);
    transition: transform 150ms cubic-bezier(0.2, 0, 0, 1), box-shadow 180ms ease;
  }

  .recent-card:active .recent-cover {
    transform: scale(0.955);
  }

  .recent-cover img,
  .featured-cover img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .recent-play {
    position: absolute;
    right: 7px;
    bottom: 7px;
    width: 32px;
    height: 32px;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    background: rgba(10, 10, 10, 0.68);
    backdrop-filter: blur(10px);
    -webkit-backdrop-filter: blur(10px);
    color: #ffffff;
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.4), inset 0 1px 0 rgba(255, 255, 255, 0.14);
    transition: transform 130ms cubic-bezier(0.2, 0, 0, 1), background-color 160ms ease;
  }

  .recent-card:active .recent-play {
    transform: scale(0.88);
  }

  .recent-card.active .recent-cover {
    box-shadow: 0 0 0 1.5px rgba(255, 255, 255, 0.36), 0 12px 26px rgba(0, 0, 0, 0.55);
  }

  .recent-info,
  .featured-info {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 1px;
    padding: 0 2px;
  }

  .recent-title,
  .featured-title {
    font-size: 15px;
    font-weight: 700;
    line-height: 1.15;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .recent-artist,
  .featured-artist {
    font-size: 13px;
    color: var(--text-2, #8c8c87);
    line-height: 1.15;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .featured-card {
    flex: 0 0 148px;
    display: flex;
    flex-direction: column;
    gap: 8px;
    cursor: pointer;
    scroll-snap-align: start;
    animation: rise 400ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
    animation-delay: calc(var(--i, 0) * 40ms);
  }

  .featured-cover {
    position: relative;
    width: 100%;
    aspect-ratio: 1;
    border-radius: 16px;
    overflow: hidden;
    background: #0f0f0f;
    box-shadow: 0 10px 24px rgba(0, 0, 0, 0.48), inset 0 1px 0 rgba(255, 255, 255, 0.07);
    transition: transform 150ms cubic-bezier(0.2, 0, 0, 1);
  }

  .featured-card:active .featured-cover {
    transform: scale(0.955);
  }

  .featured-card.active .featured-cover {
    box-shadow: 0 0 0 1.5px rgba(255, 255, 255, 0.36), 0 12px 26px rgba(0, 0, 0, 0.55);
  }

  .featured-play {
    position: absolute;
    right: 8px;
    bottom: 8px;
    width: 34px;
    height: 34px;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    background: rgba(10, 10, 10, 0.68);
    backdrop-filter: blur(10px);
    -webkit-backdrop-filter: blur(10px);
    color: #ffffff;
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.4), inset 0 1px 0 rgba(255, 255, 255, 0.14);
  }

  .featured-time {
    font-size: 11px;
    color: var(--text-2, #8c8c87);
    font-variant-numeric: tabular-nums;
    margin-top: 1px;
  }

  @media (hover: hover) and (pointer: fine) {
    .recent-card:hover .recent-cover,
    .featured-card:hover .featured-cover {
      transform: translateY(-2px);
    }
  }

  .eq-bars {
    display: inline-flex;
    align-items: flex-end;
    gap: 2px;
    height: 13px;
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

  @keyframes eqBounce {
    0%,
    100% {
      transform: scaleY(0.45);
    }
    50% {
      transform: scaleY(1);
    }
  }

  .soft-empty {
    padding: 18px 16px;
    border-radius: 16px;
    border: 1px dashed rgba(255, 255, 255, 0.1);
    background: rgba(255, 255, 255, 0.02);
    color: var(--text-2, #8c8c87);
    font-size: 14px;
    line-height: 1.35;
  }

  .empty-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    gap: 6px;
    padding: 32px 20px;
    margin: 12px 0 22px;
    border-radius: 20px;
    background: linear-gradient(160deg, #1c1c1c, #141414);
    box-shadow: 0 12px 28px rgba(0, 0, 0, 0.4), inset 0 1px 0 rgba(255, 255, 255, 0.07);
  }

  .empty-icon {
    width: 54px;
    height: 54px;
    border-radius: 27px;
    background: rgba(255, 255, 255, 0.06);
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--text-2, #8c8c87);
    margin-bottom: 4px;
  }

  .empty-text {
    font-size: 19px;
    font-weight: 800;
  }

  .empty-hint {
    font-size: 14px;
    color: var(--text-2, #8c8c87);
    max-width: 290px;
    line-height: 1.3;
  }

  .empty-action {
    margin-top: 10px;
    min-height: 44px;
    padding: 0 20px;
    border: none;
    border-radius: 22px;
    background: var(--accent, #f2f2ee);
    color: var(--on-accent, #0a0a0a);
    font-size: 15px;
    font-weight: 700;
    cursor: pointer;
    transition: transform 120ms cubic-bezier(0.2, 0, 0, 1);
  }

  .empty-action:active {
    transform: scale(0.96);
  }

  /* Skeleton */
  .home-skeleton {
    padding-top: 6px;
  }

  .sk-hero,
  .sk-heading,
  .sk-tile,
  .sk-card {
    background: linear-gradient(100deg, #171717 30%, #212121 50%, #171717 70%);
    background-size: 220% 100%;
    animation: shimmer 1.25s linear infinite;
  }

  .sk-hero {
    height: 102px;
    border-radius: 22px;
    margin: 8px 0 24px;
  }

  .sk-heading {
    width: 140px;
    height: 20px;
    border-radius: 8px;
    margin-bottom: 12px;
  }

  .sk-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
    margin-bottom: 26px;
  }

  .sk-tile {
    height: 68px;
    border-radius: 16px;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px;
  }

  .sk-tile span {
    width: 52px;
    height: 52px;
    border-radius: 11px;
    background: rgba(10, 10, 10, 0.45);
    flex-shrink: 0;
  }

  .sk-tile i {
    flex: 1;
    height: 12px;
    border-radius: 6px;
    background: rgba(10, 10, 10, 0.4);
  }

  .sk-strip {
    display: flex;
    gap: 14px;
    overflow: hidden;
  }

  .sk-card {
    flex: 0 0 132px;
    height: 164px;
    border-radius: 15px;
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

  .home-toast {
    position: fixed;
    left: 50%;
    bottom: calc(156px + env(safe-area-inset-bottom, 0px));
    transform: translateX(-50%);
    z-index: 45;
    max-width: calc(100vw - 40px);
    padding: 10px 16px;
    border-radius: 16px;
    background: rgba(28, 28, 28, 0.94);
    border: 1px solid rgba(255, 255, 255, 0.09);
    box-shadow: 0 12px 28px rgba(0, 0, 0, 0.55);
    color: var(--text, #f2f2ee);
    font-size: 14px;
    font-weight: 600;
    text-align: center;
  }

  @media (min-width: 720px) {
    .home-view {
      padding: 0 28px 230px;
    }

    .home-head {
      margin: 0 -28px;
      padding-left: 28px;
      padding-right: 28px;
    }
  }
</style>
