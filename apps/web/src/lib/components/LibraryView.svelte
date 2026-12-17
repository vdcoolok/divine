<script lang="ts">
  import { appState, setRoute, setCurrentTrack, setPlaying } from "../state.ts";
  import { searchTracks, getLibrary, getPlaylists, playTrack } from "../api.ts";

  let activeTab: "tracks" | "playlists" | "artists" | "albums" = "tracks";
  let searchQuery = "";
  let tracks: any[] = [];
  let playlists: any[] = [];
  let loading = false;
  let offset = 0;
  let limit = 50;
  let hasMore = true;
  let searchResults: any[] = [];
  let searching = false;

  $effect(() => {
    loadLibrary();
  });

  async function loadLibrary() {
    loading = true;
    try {
      [tracks, playlists] = await Promise.all([
        getLibrary(),
        getPlaylists(),
      ]);
      offset = tracks.length;
      hasMore = tracks.length >= limit;
    } catch (e) {
      tracks = [];
      playlists = [];
    } finally {
      loading = false;
    }
  }

  async function handleSearch() {
    if (!searchQuery.trim()) {
      searchResults = [];
      return;
    }
    searching = true;
    try {
      searchResults = await searchTracks(searchQuery, limit);
    } catch (e) {
      searchResults = [];
    } finally {
      searching = false;
    }
  }

  async function loadMore() {
    if (!hasMore || loading) return;
    loading = true;
    try {
      const more = await searchTracks("", limit + offset);
      const newTracks = more.slice(offset);
      tracks = [...tracks, ...newTracks];
      offset = tracks.length;
      hasMore = newTracks.length > 0;
    } catch (e) {
    } finally {
      loading = false;
    }
  }

  function playTrackItem(track: any) {
    playTrack(track).then(() => {
      setCurrentTrack(track);
      setPlaying(true);
      appState.route = "/player";
      window.history.pushState({}, "", "/player");
    });
  }

  function formatTime(ms: number) {
    const totalSeconds = Math.floor(ms / 1000);
    const m = Math.floor(totalSeconds / 60);
    const s = totalSeconds % 60;
    return `${m}:${s.toString().padStart(2, "0")}`;
  }

  const displayTracks = searching ? searchResults : tracks;
</script>

<div class="library-view">
  <div class="library-header">
    <h1>Library</h1>
    <p>Your music collection</p>
  </div>

  <div class="search-bar">
    <input
      type="text"
      placeholder="Search tracks, artists, albums (1000+ supported)..."
      bind:value={searchQuery}
      oninput={handleSearch}
    />
    {#if searching}
      <span class="search-loading">Searching...</span>
    {:else if searchQuery.trim() && searchResults.length === 0}
      <span class="search-empty">No results</span>
    {/if}
  </div>

  <div class="library-tabs">
    <button
      class="tab-btn"
      class:active={activeTab === "tracks"}
      onclick={() => { activeTab = "tracks"; searching = false; }}
    >
      <span class="tab-icon">♪</span>
      <span class="tab-label">Tracks</span>
      <span class="tab-count">{tracks.length}</span>
    </button>
    <button
      class="tab-btn"
      class:active={activeTab === "playlists"}
      onclick={() => { activeTab = "playlists"; searching = false; }}
    >
      <span class="tab-icon">▣</span>
      <span class="tab-label">Playlists</span>
      <span class="tab-count">{playlists.length}</span>
    </button>
    <button class="tab-btn" onclick={() => { activeTab = "artists"; searching = false; }}>
      <span class="tab-icon">👤</span>
      <span class="tab-label">Artists</span>
    </button>
    <button class="tab-btn" onclick={() => { activeTab = "albums"; searching = false; }}>
      <span class="tab-icon">▭</span>
      <span class="tab-label">Albums</span>
    </button>
  </div>

  {#if activeTab === "tracks"}
    <div class="tracks-view">
      {#if displayTracks.length > 0}
        <div class="track-list">
          {#each displayTracks as track, i}
            <div
              class="track-row"
              role="button"
              tabindex="0"
              aria-label={`Play ${track.title} by ${track.artist}`}
              onclick={() => playTrackItem(track)}
              onkeydown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); playTrackItem(track); } }}
              style:transition-delay={i * 40 + "ms"}
            >
              <span class="track-number">{searching ? (i + 1) : offset - displayTracks.length + i + 1}</span>
              <div class="track-info" onclick={(e) => { e.stopPropagation(); playTrackItem(track); }}>
                <span class="track-title">{track.title}</span>
                <span class="track-artist">{track.artist} • {track.album}</span>
              </div>
              <span class="track-source" style="font-size: 10px; opacity: 0.6; text-transform: uppercase; letter-spacing: 0.5px;">
                {track.source}
              </span>
              <span class="track-duration">{formatTime(track.duration_ms)}</span>
              <button class="track-play" onclick={(e) => { e.stopPropagation(); playTrackItem(track); }}>▶</button>
            </div>
          {/each}
        </div>
        {#if hasMore}
          <button class="load-more" onclick={loadMore}>Load more tracks →</button>
        {/if}
      {:else if !searching && tracks.length === 0 && !loading}
        <div class="empty-state">
          <div class="empty-icon">◆</div>
          <div class="empty-text">No tracks in library</div>
          <div class="empty-hint">Search for music or connect Spotify / YouTube Music to import your collection.</div>
        </div>
      {/if}
    </div>
  {:else if activeTab === "playlists"}
    <div class="playlists-view">
      {#if playlists.length > 0}
        <div class="playlist-grid">
          {#each playlists as playlist, i}
            <div
              class="playlist-card"
              role="button"
              tabindex="0"
              aria-label={`Open playlist ${playlist.name}`}
              onclick={() => { /* open playlist */ }}
              onkeydown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); } }}
              style:transition-delay={i * 60 + "ms"}
            >
              <div class="card-cover">
                {#if playlist.thumbnail}
                  <img class="cover-img" src={playlist.thumbnail} alt="Cover" />
                {:else}
                  <div class="cover-placeholder">▣</div>
                {/if}
                <div class="card-count">{playlist.track_count} tracks</div>
              </div>
              <div class="card-info">
                <div class="card-title">{playlist.name}</div>
                <div class="card-artist">{playlist.owner}</div>
              </div>
            </div>
          {/each}
        </div>
      {:else}
        <div class="empty-state">
          <div class="empty-icon">▣</div>
          <div class="empty-text">No playlists yet</div>
          <div class="empty-hint">Import playlists from Spotify or YouTube Music.</div>
        </div>
      {/if}
    </div>
  {:else if activeTab === "artists"}
    <div class="artists-view">
      <div class="empty-state">
        <div class="empty-icon">👤</div>
        <div class="empty-text">Artists view</div>
        <div class="empty-hint">Coming soon — browse artists from your connected libraries.</div>
      </div>
    </div>
  {:else if activeTab === "albums"}
    <div class="albums-view">
      <div class="empty-state">
        <div class="empty-icon">▭</div>
        <div class="empty-text">Albums view</div>
        <div class="empty-hint">Coming soon — browse albums from your connected libraries.</div>
      </div>
    </div>
  {/if}

  {#if loading}
    <div class="loading-overlay">Loading...</div>
  {/if}
</div>

<style>
  .library-view {
    padding: 24px;
    overflow-y: auto;
    height: calc(100vh - 56px - 72px);
  }

  @media (orientation: landscape) and (min-width: 768px) {
    .library-view {
      height: calc(100vh - 56px);
      padding: 32px 40px;
    }
  }

  .library-header {
    margin-bottom: 24px;
  }

  .library-header h1 {
    font-size: 28px;
    font-weight: 700;
    margin: 0 0 4px 0;
  }

  .library-header p {
    font-size: 15px;
    color: var(--theme-text-muted, #94a3b8);
    margin: 0;
  }

  .search-bar {
    position: relative;
    margin-bottom: 24px;
  }

  .search-bar input {
    width: 100%;
    padding: 12px 48px 12px 16px;
    border-radius: 10px;
    border: 1px solid var(--theme-border, #334155);
    background: var(--theme-surface, #1e293b);
    color: var(--theme-text, #f8fafc);
    font-size: 15px;
    outline: none;
  }

  .search-bar input:focus {
    border-color: var(--theme-accent, #6366f1);
  }

  .search-loading {
    position: absolute;
    right: 12px;
    top: 50%;
    transform: translateY(-50%);
    font-size: 12px;
    color: var(--theme-accent, #6366f1);
    opacity: 0.8;
  }

  .search-empty {
    position: absolute;
    right: 12px;
    top: 50%;
    transform: translateY(-50%);
    font-size: 12px;
    color: var(--theme-text-muted, #94a3b8);
  }

  .library-tabs {
    display: flex;
    gap: 8px;
    margin-bottom: 24px;
    overflow-x: auto;
    padding-bottom: 8px;
  }

  .tab-btn {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 10px 16px;
    border-radius: var(--radius-md);
    border: 1px solid var(--theme-border, #334155);
    background: var(--theme-surface, #1e293b);
    color: var(--theme-text-muted, #94a3b8);
    font-size: 13px;
    font-weight: 500;
    cursor: pointer;
    transition: border-color var(--dur-hover) var(--ease-hover), color var(--dur-hover) var(--ease-hover), background var(--dur-hover) var(--ease-hover), transform var(--dur-press) var(--ease-press);
    white-space: nowrap;
    flex-shrink: 0;
    min-height: var(--touch-target);
  }

  .tab-btn:focus-visible {
    outline: none;
    box-shadow: var(--focus-ring);
    border-color: var(--theme-accent, #6366f1);
  }

  .tab-btn:active {
    transform: scale(0.96);
  }

  .tab-btn:hover {
    border-color: var(--theme-accent, #6366f1);
    color: var(--theme-text, #f8fafc);
  }

  .tab-btn.active {
    background: var(--theme-accent, #6366f1);
    border-color: var(--theme-accent, #6366f1);
    color: #ffffff;
  }

  @media (hover: none) {
    .tab-btn:hover {
      border-color: var(--theme-border, #334155);
      color: var(--theme-text-muted, #94a3b8);
    }
    .tab-btn:active {
      transform: scale(0.96);
    }
  }

  .tab-icon {
    font-size: 16px;
  }

  .tab-count {
    font-size: 11px;
    opacity: 0.8;
    background: rgba(0, 0, 0, 0.3);
    padding: 2px 8px;
    border-radius: 10px;
    margin-left: 6px;
  }

  .tracks-view, .playlists-view, .artists-view, .albums-view {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .track-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .track-row {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 12px 16px;
    background: var(--theme-surface, #1e293b);
    border-radius: var(--radius-md);
    border: 1px solid var(--theme-border, #334155);
    cursor: pointer;
    transition: background var(--dur-hover) var(--ease-hover), transform var(--dur-press) var(--ease-press);
    animation: enter var(--dur-enter) var(--ease-enter) both;
  }

  .track-row:focus-visible {
    outline: none;
    box-shadow: var(--focus-ring);
    border-color: var(--theme-accent, #6366f1);
  }

  .track-row:active {
    transform: scale(0.98);
  }

  .track-row:hover {
    background: rgba(255, 255, 255, 0.05);
  }

  @media (hover: none) {
    .track-row:hover {
      background: var(--theme-surface, #1e293b);
    }
    .track-row:active {
      transform: scale(0.98);
    }
  }

  .track-number {
    font-size: 13px;
    color: var(--theme-text-muted, #94a3b8);
    font-variant-numeric: tabular-nums;
    min-width: 24px;
  }

  .track-info {
    flex: 1;
    min-width: 0;
  }

  .track-title {
    display: block;
    font-size: 14px;
    font-weight: 600;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .track-artist {
    display: block;
    font-size: 12px;
    color: var(--theme-text-muted, #94a3b8);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .track-source {
    font-size: 10px;
    opacity: 0.6;
    text-transform: uppercase;
    letter-spacing: 0.5px;
    min-width: 60px;
  }

  .track-duration {
    font-size: 12px;
    color: var(--theme-text-muted, #94a3b8);
    font-variant-numeric: tabular-nums;
    min-width: 36px;
    text-align: right;
  }

  .track-play {
    width: var(--touch-target);
    height: var(--touch-target);
    border-radius: var(--radius-md);
    border: none;
    background: var(--theme-accent, #6366f1);
    color: #ffffff;
    font-size: 12px;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    opacity: 0;
    transition: opacity var(--dur-hover) var(--ease-hover), transform var(--dur-press) var(--ease-press);
  }

  .track-row:hover .track-play {
    opacity: 1;
  }

  .track-play:focus-visible {
    outline: none;
    box-shadow: var(--focus-ring);
  }

  .track-play:active {
    transform: scale(0.92);
  }

  .load-more {
    display: block;
    margin: 24px auto 0;
    padding: 10px 20px;
    border-radius: var(--radius-md);
    border: 1px solid var(--theme-border, #334155);
    background: transparent;
    color: var(--theme-text, #f8fafc);
    font-size: 14px;
    cursor: pointer;
    transition: border-color var(--dur-hover) var(--ease-hover), background var(--dur-hover) var(--ease-hover), transform var(--dur-press) var(--ease-press);
  }

  .load-more:focus-visible {
    outline: none;
    box-shadow: var(--focus-ring);
  }

  .load-more:active {
    transform: scale(0.96);
  }

  .load-more:hover {
    border-color: var(--theme-accent, #6366f1);
    background: rgba(99, 102, 241, 0.1);
  }

  .playlist-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
    gap: 16px;
  }

  .playlist-card {
    background: var(--theme-surface, #1e293b);
    border: 1px solid var(--theme-border, #334155);
    border-radius: var(--radius-lg);
    overflow: hidden;
    cursor: pointer;
    transition: border-color var(--dur-hover) var(--ease-hover), transform var(--dur-press) var(--ease-press), background var(--dur-hover) var(--ease-hover);
    display: flex;
    flex-direction: column;
    animation: enter var(--dur-enter) var(--ease-enter) both;
  }

  .playlist-card:focus-visible {
    outline: none;
    box-shadow: var(--focus-ring);
    border-color: var(--theme-accent, #6366f1);
  }

  .playlist-card:active {
    transform: scale(0.98);
  }

  .playlist-card:hover {
    border-color: var(--theme-accent, #6366f1);
    transform: translateY(-2px);
  }

  @media (hover: none) {
    .playlist-card:hover {
      transform: translateY(0);
      border-color: var(--theme-border, #334155);
    }
    .playlist-card:active {
      transform: scale(0.98);
    }
  }

  @keyframes enter {
    from { opacity: 0; transform: translateY(12px); }
    to { opacity: 1; transform: translateY(0); }
  }

  .card-cover {
    position: relative;
    width: 100%;
    height: 200px;
    background: var(--theme-bg, #0f172a);
    overflow: hidden;
  }

  .cover-img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .cover-placeholder {
    width: 100%;
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 48px;
    color: var(--theme-text-muted, #94a3b8);
  }

  .card-count {
    position: absolute;
    bottom: 8px;
    right: 8px;
    background: rgba(0, 0, 0, 0.6);
    color: #ffffff;
    font-size: 11px;
    padding: 4px 8px;
    border-radius: 6px;
    font-weight: 600;
  }

  .card-info {
    padding: 12px;
  }

  .card-title {
    font-size: 15px;
    font-weight: 600;
    margin: 0 0 4px 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .card-artist {
    font-size: 12px;
    color: var(--theme-text-muted, #94a3b8);
    margin: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .empty-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 60px 20px;
    color: var(--theme-text-muted, #94a3b8);
    text-align: center;
  }

  .empty-icon {
    font-size: 48px;
    margin-bottom: 12px;
    opacity: 0.5;
  }

  .empty-text {
    font-size: 16px;
    font-weight: 600;
    margin: 0 0 6px 0;
    color: var(--theme-text, #f8fafc);
  }

  .empty-hint {
    font-size: 13px;
    opacity: 0.7;
    margin: 0;
  }

  .loading-overlay {
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    bottom: 0;
    background: rgba(0, 0, 0, 0.7);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 100;
    color: var(--theme-text, #f8fafc);
    font-size: 16px;
  }
</style>