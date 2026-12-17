<script lang="ts">
  import { $state } from "svelte";

  export let theme: any;

  let searchQuery = "";
  let tracks: any[] = [];
  let loading = false;

  async function handleSearch() {
    if (!searchQuery.trim()) {
      tracks = [];
      return;
    }
    loading = true;
    // In production, this calls Tauri command `search_tracks`
    await new Promise((r) => setTimeout(r, 300));
    tracks = [
      { id: "1", title: "Search Result 1", artist: "Artist A", album: "Album A", duration_ms: 180000 },
      { id: "2", title: "Search Result 2", artist: "Artist B", album: "Album B", duration_ms: 210000 },
    ];
    loading = false;
  }
</script>

<div class="library-view">
  <div class="library-header">
    <h1>Library</h1>
    <p>Your music collection</p>
  </div>

  <div class="search-bar">
    <input 
      type="text" 
      placeholder="Search tracks, artists, albums..." 
      bind:value={searchQuery}
      oninput={handleSearch}
    />
  </div>

  <div class="library-grid">
    <div class="library-card">
      <div class="card-icon">♬</div>
      <div class="card-title">Liked Songs</div>
      <div class="card-subtitle">Your favorite tracks</div>
    </div>
    <div class="library-card">
      <div class="card-icon">▣</div>
      <div class="card-title">Playlists</div>
      <div class="card-subtitle">Curated collections</div>
    </div>
    <div class="library-card">
      <div class="card-icon">⬡</div>
      <div class="card-title">Artists</div>
      <div class="card-subtitle">Musicians you follow</div>
    </div>
    <div class="library-card">
      <div class="card-icon">▭</div>
      <div class="card-title">Albums</div>
      <div class="card-subtitle">Full-length releases</div>
    </div>
  </div>

  {#if tracks.length > 0}
    <div class="search-results">
      <h3 class="results-title">Search Results</h3>
      <div class="track-list">
        {#each tracks as track}
          <div class="track-row">
            <span class="track-number">{track.id}</span>
            <span class="track-info">
              <span class="track-title">{track.title}</span>
              <span class="track-artist">{track.artist} • {track.album}</span>
            </span>
          </div>
        {/each}
      </div>
    </div>
  {:else if loading}
    <div class="loading">Searching...</div>
  {/if}
</div>

<style>
  .library-view {
    padding: 24px;
    overflow-y: auto;
    height: calc(100vh - 56px - 72px);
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
    margin-bottom: 24px;
  }

  .search-bar input {
    width: 100%;
    padding: 12px 16px;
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

  .library-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
    gap: 16px;
    margin-bottom: 32px;
  }

  .library-card {
    padding: 20px;
    background: var(--theme-surface, #1e293b);
    border-radius: 16px;
    border: 1px solid var(--theme-border, #334155);
    cursor: pointer;
    transition: all 0.2s;
  }

  .library-card:hover {
    background: rgba(255, 255, 255, 0.05);
    border-color: var(--theme-accent, #6366f1);
    transform: translateY(-2px);
  }

  .card-icon {
    font-size: 32px;
    margin-bottom: 12px;
  }

  .card-title {
    font-size: 16px;
    font-weight: 600;
    margin: 0 0 4px 0;
  }

  .card-subtitle {
    font-size: 13px;
    color: var(--theme-text-muted, #94a3b8);
    margin: 0;
  }

  .results-title {
    font-size: 18px;
    font-weight: 600;
    margin: 0 0 12px 0;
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
    border-radius: 10px;
    border: 1px solid var(--theme-border, #334155);
    cursor: pointer;
  }

  .track-row:hover {
    background: rgba(255, 255, 255, 0.05);
  }

  .track-number {
    font-size: 13px;
    color: var(--theme-text-muted, #94a3b8);
    font-variant-numeric: tabular-nums;
    min-width: 24px;
  }

  .track-info {
    flex: 1;
  }

  .track-title {
    display: block;
    font-size: 14px;
    font-weight: 600;
  }

  .track-artist {
    display: block;
    font-size: 12px;
    color: var(--theme-text-muted, #94a3b8);
  }

  .loading {
    display: flex;
    justify-content: center;
    padding: 40px;
    color: var(--theme-text-muted, #94a3b8);
  }
</style>