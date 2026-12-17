<script lang="ts">
  import { appState, onStateChange, setRoute } from "../state.ts";
  import { browse, getPlaylists, getRecentTracks } from "../api.ts";
  import { playNow } from "../player.ts";
  import { openPlayer } from "../transition.ts";
  import Icon from "./Icon.svelte";

  let featured: any[] = $state([]);
  let playlists: any[] = $state([]);
  let recent: any[] = $state([]);
  let loading = $state(true);
  let loadError = $state("");
  let activeTrackId = $state<string | null>(null);

  $effect(() => {
    let alive = true;
    const syncLocal = () => {
      activeTrackId = appState.currentTrack?.id ?? null;
    };
    syncLocal();
    const off = onStateChange(syncLocal);
    loadHome(() => alive);
    return () => {
      alive = false;
      off();
    };
  });

  async function loadHome(isAlive: () => boolean) {
    loading = true;
    loadError = "";
    try {
      const results = await Promise.allSettled([
        browse(),
        getPlaylists(),
        getRecentTracks(),
      ]);
      if (!isAlive()) return;
      const [browseRes, playlistsRes, recentRes] = results;
      featured = browseRes.status === "fulfilled" ? (browseRes.value ?? []).slice(0, 12) : [];
      playlists = playlistsRes.status === "fulfilled" ? (playlistsRes.value ?? []).slice(0, 8) : [];
      const serverRecent = recentRes.status === "fulfilled" ? (recentRes.value ?? []) : [];
      const merged = [...appState.recentTracks, ...serverRecent];
      const seen = new Set<string>();
      recent = merged.filter((t) => {
        if (!t?.id || seen.has(t.id)) return false;
        seen.add(t.id);
        return true;
      }).slice(0, 6);
      if (browseRes.status === "rejected" && playlistsRes.status === "rejected") {
        loadError = typeof browseRes.reason === "string"
          ? browseRes.reason
          : "Could not load music right now.";
      }
    } catch (e: any) {
      if (isAlive()) {
        featured = [];
        playlists = [];
        loadError = e?.message ?? "Could not load music right now.";
      }
    } finally {
      if (isAlive()) loading = false;
    }
  }

  function playTrackItem(track: any, list: any[] = [], index = 0) {
    if (!track) return;
    const queueList = list.length > 0 ? list : [track];
    playNow(track, queueList, Math.max(0, index)).catch(() => {});
    openPlayer();
  }

  function openPlaylist(playlist: any) {
    appState.openPlaylistId = playlist.id;
    setRoute("/library");
  }

  function formatTime(ms: number) {
    const totalSeconds = Math.floor((ms || 0) / 1000);
    const m = Math.floor(totalSeconds / 60);
    const s = totalSeconds % 60;
    return `${m}:${s.toString().padStart(2, "0")}`;
  }
</script>

<div class="home-view">
  {#if loading}
    <div class="loading" aria-live="polite">Loading your music…</div>
  {:else}
    <section class="section" style="--i: 0" aria-label="Featured">
      <div class="section-header">
        <h2 class="section-title">Featured</h2>
        <button class="link-btn" onclick={() => setRoute("/library")}>
          <span>Browse all</span>
          <Icon name="chevron-right" size={15} />
        </button>
      </div>
      {#if featured.length > 0}
        <div class="track-grid">
          {#each featured as track, i (track.id ?? i)}
            <div
              class="track-card"
              class:playing={activeTrackId === track.id}
              role="button"
              tabindex="0"
              aria-label={`Play ${track.title} by ${track.artist}`}
              onclick={() => playTrackItem(track, featured, i)}
              onkeydown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); playTrackItem(track, featured, i); } }}
              style:--i={Math.min(i, 12)}
            >
              <div class="card-cover">
                {#if track.thumbnail}
                  <img class="cover-img" src={track.thumbnail} alt="" />
                {:else}
                  <div class="cover-placeholder"><Icon name="music" size={30} /></div>
                {/if}
                <button
                  class="card-play"
                  aria-label={`Play ${track.title}`}
                  onclick={(e) => { e.stopPropagation(); playTrackItem(track, featured, i); }}
                >
                  <Icon name="play" size={16} />
                </button>
              </div>
              <div class="card-info">
                <div class="card-title">{track.title}</div>
                <div class="card-artist">{track.artist}</div>
              </div>
            </div>
          {/each}
        </div>
      {:else}
        <div class="empty-state">
          <div class="empty-icon"><Icon name="music" size={26} /></div>
          <div class="empty-text">{loadError || "No featured tracks yet"}</div>
          <div class="empty-hint">Search for a song or open Library to find music.</div>
          <button class="empty-action" onclick={() => setRoute("/library")}>Open Library</button>
        </div>
      {/if}
    </section>

    {#if playlists.length > 0}
      <section class="section" style="--i: 1" aria-label="Playlists">
        <div class="section-header">
          <h2 class="section-title">Playlists</h2>
          <button class="link-btn" onclick={() => setRoute("/library")}>
            <span>All playlists</span>
            <Icon name="chevron-right" size={15} />
          </button>
        </div>
        <div class="playlist-scroll">
          {#each playlists as playlist, i (playlist.id ?? i)}
            <button
              class="playlist-card"
              aria-label={`Open playlist ${playlist.name}`}
              onclick={() => openPlaylist(playlist)}
              style:--i={i}
            >
              <span class="playlist-cover">
                {#if playlist.thumbnail}
                  <img src={playlist.thumbnail} alt="" draggable="false" />
                {:else}
                  <span class="cover-placeholder"><Icon name="library" size={26} /></span>
                {/if}
                <span class="playlist-count">{playlist.track_count} tracks</span>
              </span>
              <span class="playlist-name">{playlist.name}</span>
              <span class="playlist-owner">{playlist.owner || "Playlist"}</span>
            </button>
          {/each}
        </div>
      </section>
    {/if}

    {#if recent.length > 0}
      <section class="section" style="--i: 2" aria-label="Recently played">
        <div class="section-header">
          <h2 class="section-title">Recently Played</h2>
        </div>
        <div class="list-card">
          {#each recent as track, i (track.id ?? i)}
            <div
              class="track-row"
              role="button"
              tabindex="0"
              aria-label={`Play ${track.title} by ${track.artist}`}
              onclick={() => playTrackItem(track, recent, i)}
              onkeydown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); playTrackItem(track, recent, i); } }}
              style:--i={i}
            >
              <span class="track-number">{String(i + 1).padStart(2, "0")}</span>
              <div class="track-info">
                <span class="track-title">{track.title}</span>
                <span class="track-artist">{track.artist}</span>
              </div>
              <span class="track-duration">{formatTime(track.duration_ms)}</span>
              <span class="row-play" aria-hidden="true"><Icon name="play" size={14} /></span>
            </div>
          {/each}
        </div>
      </section>
    {/if}
  {/if}
</div>

<style>
  .home-view {
    padding: 4px 16px 220px;
    max-width: 1040px;
    margin: 0 auto;
  }

  .loading {
    padding: 48px 0;
    text-align: center;
    color: var(--text-2, #8c8c87);
    font-size: 18px;
  }

  .section {
    margin-bottom: 24px;
    animation: rise 460ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
    animation-delay: calc(var(--i, 0) * 65ms);
  }

  .section-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 10px;
    padding: 0 4px;
  }

  .section-title {
    font-size: 21px;
    font-weight: 700;
    margin: 0;
    line-height: 1.1;
  }

  .link-btn {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    min-height: 44px;
    padding: 0 6px;
    border: none;
    background: transparent;
    color: var(--accent-red, #ff453a);
    font-size: 15px;
    font-weight: 700;
    cursor: pointer;
    border-radius: 10px;
    transition: opacity 140ms ease;
  }

  .link-btn:active {
    opacity: 0.65;
  }

  .track-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
    gap: 12px;
  }

  .track-card {
    display: flex;
    flex-direction: column;
    padding: 10px;
    border-radius: 18px;
    background: var(--surface, #1a1a1a);
    box-shadow: var(--shadow-up);
    cursor: pointer;
    animation: rise 380ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
    animation-delay: calc(var(--i, 0) * 45ms);
    transition: transform 140ms cubic-bezier(0.2, 0, 0, 1), box-shadow 180ms ease;
  }

  .track-card:active {
    transform: scale(0.975);
    box-shadow: var(--shadow-dn);
  }

  @media (hover: hover) and (pointer: fine) {
    .track-card:hover {
      transform: translateY(-2px);
    }
  }

  .card-cover {
    position: relative;
    width: 100%;
    aspect-ratio: 1;
    border-radius: 12px;
    overflow: hidden;
    background: var(--recessed, #030303);
    box-shadow: var(--shadow-dn);
    margin-bottom: 10px;
  }

  .cover-img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .cover-placeholder {
    width: 100%;
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--text-2, #8c8c87);
  }

  .card-play {
    position: absolute;
    right: 8px;
    bottom: 8px;
    width: 40px;
    height: 40px;
    border-radius: 50%;
    border: none;
    background: var(--accent, #f2f2ee);
    color: var(--on-accent, #0a0a0a);
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    box-shadow: var(--shadow-knob);
    transition: transform 120ms cubic-bezier(0.2, 0, 0, 1);
  }

  .card-play:active {
    transform: scale(0.88);
  }

  .card-info {
    min-width: 0;
    padding: 0 2px 2px;
  }

  .card-title {
    font-size: 18px;
    font-weight: 700;
    line-height: 1.1;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .card-artist {
    font-size: 14px;
    color: var(--text-2, #8c8c87);
    line-height: 1.2;
    margin-top: 2px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .list-card {
    border-radius: 16px;
    background: var(--surface, #1a1a1a);
    box-shadow: var(--shadow-up);
    padding: 4px;
    overflow: hidden;
  }

  .track-row {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 56px;
    padding: 6px 10px;
    border-radius: 12px;
    cursor: pointer;
    animation: rise 340ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
    animation-delay: calc(var(--i, 0) * 35ms);
    transition: background-color 140ms linear, transform 120ms cubic-bezier(0.2, 0, 0, 1);
  }

  .track-row:active {
    background: var(--recessed, #030303);
    transform: scale(0.99);
  }

  @media (hover: hover) and (pointer: fine) {
    .track-row:hover {
      background: #202020;
    }
  }

  .track-number {
    width: 26px;
    flex-shrink: 0;
    font-size: 13px;
    color: var(--text-2, #8c8c87);
    font-variant-numeric: tabular-nums;
  }

  .track-info {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .track-title {
    font-size: 18px;
    font-weight: 700;
    line-height: 1.1;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .track-artist {
    font-size: 14px;
    color: var(--text-2, #8c8c87);
    line-height: 1.15;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .track-duration {
    font-size: 13px;
    color: var(--text-2, #8c8c87);
    font-variant-numeric: tabular-nums;
    flex-shrink: 0;
  }

  .row-play {
    width: 32px;
    height: 32px;
    border-radius: 50%;
    background: var(--recessed, #030303);
    box-shadow: var(--shadow-dn);
    color: var(--text, #f2f2ee);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .empty-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    gap: 6px;
    padding: 28px 20px;
    border-radius: 18px;
    background: var(--surface, #1a1a1a);
    box-shadow: var(--shadow-up);
  }

  .empty-icon {
    width: 52px;
    height: 52px;
    border-radius: 26px;
    background: var(--recessed, #030303);
    box-shadow: var(--shadow-dn);
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--text-2, #8c8c87);
    margin-bottom: 4px;
  }

  .empty-text {
    font-size: 18px;
    font-weight: 700;
  }

  .empty-hint {
    font-size: 14px;
    color: var(--text-2, #8c8c87);
    max-width: 280px;
    line-height: 1.3;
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


  .empty-action {
    margin-top: 8px;
    min-height: 44px;
    padding: 0 18px;
    border: none;
    border-radius: 22px;
    background: var(--accent, #f2f2ee);
    color: var(--on-accent, #0a0a0a);
    font-size: 15px;
    font-weight: 700;
    cursor: pointer;
    box-shadow: var(--shadow-knob);
    transition: transform 120ms cubic-bezier(0.2, 0, 0, 1), background-color 160ms ease;
  }

  .empty-action:active {
    transform: scale(0.96);
  }

  @media (hover: hover) and (pointer: fine) {
    .empty-action:hover {
      background: #ffffff;
    }
  }

  .track-card.playing {
    box-shadow: var(--shadow-up), 0 0 0 1px var(--accent-red, #ff453a);
  }

  .playlist-scroll {
    display: flex;
    gap: 12px;
    overflow-x: auto;
    padding: 2px 2px 6px;
    margin: 0 -2px;
    scrollbar-width: none;
    scroll-snap-type: x proximity;
  }

  .playlist-scroll::-webkit-scrollbar {
    display: none;
  }

  .playlist-card {
    flex: 0 0 148px;
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 3px;
    padding: 10px;
    border: none;
    border-radius: 18px;
    background: var(--surface, #1a1a1a);
    box-shadow: var(--shadow-up);
    color: var(--text, #f2f2ee);
    text-align: left;
    cursor: pointer;
    scroll-snap-align: start;
    animation: rise 380ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
    animation-delay: calc(var(--i, 0) * 45ms);
    transition: transform 140ms cubic-bezier(0.2, 0, 0, 1), box-shadow 180ms ease;
  }

  .playlist-card:active {
    transform: scale(0.975);
    box-shadow: var(--shadow-dn);
  }

  @media (hover: hover) and (pointer: fine) {
    .playlist-card:hover {
      transform: translateY(-2px);
    }
  }

  .playlist-cover {
    position: relative;
    width: 100%;
    aspect-ratio: 1;
    border-radius: 12px;
    overflow: hidden;
    background: var(--recessed, #030303);
    box-shadow: var(--shadow-dn);
    margin-bottom: 8px;
    display: block;
  }

  .playlist-cover img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .playlist-count {
    position: absolute;
    left: 6px;
    bottom: 6px;
    padding: 3px 7px;
    border-radius: 9px;
    background: rgba(0, 0, 0, 0.62);
    color: var(--text, #f2f2ee);
    font-size: 11px;
    font-weight: 700;
  }

  .playlist-name {
    font-size: 16px;
    font-weight: 700;
    line-height: 1.15;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .playlist-owner {
    font-size: 13px;
    color: var(--text-2, #8c8c87);
    line-height: 1.2;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  @media (min-width: 720px) {
    .home-view {
      padding: 10px 28px 220px;
    }
  }
</style>
