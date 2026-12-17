<script lang="ts">
  import { appState, setRoute, setCurrentTrack, setPlaying } from "../state.ts";
  import { browse, getPlaybackState, playTrack } from "../api.ts";

  let featured: any[] = [];
  let recent: any[] = [];
  let loading = false;

  $effect(() => {
    loadHome();
  });

  async function loadHome() {
    loading = true;
    try {
      const [browseTracks, playback] = await Promise.all([
        browse(),
        getPlaybackState(),
      ]);
      featured = browseTracks.slice(0, 6);
      if (playback.track) {
        recent = [playback.track];
        setPlaying(playback.state === "playing");
        setCurrentTrack(playback.track);
      }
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
</script>

<div class="home-view">
  <div class="home-header">
    <h1>Home</h1>
    <p>Welcome back to Divine</p>
  </div>

  {#if loading}
    <div class="loading">Loading your music...</div>
  {:else}
    <div class="hero">
      <div class="hero-content">
        <h2>Your music, your way</h2>
        <p>Stream from Spotify, YouTube Music, and your local library — all in one player.</p>
        <div class="hero-actions" style="margin-top: 16px; display: flex; gap: 10px;">
          <button class="hero-btn primary" onclick={() => setRoute("/library")}>
            <span class="action-icon">▣</span> Browse Library
          </button>
          <button class="hero-btn" onclick={() => setRoute("/player")}>
            <span class="action-icon">♪</span> Open Player
          </button>
        </div>
      </div>
      <div class="hero-vinyl">
        <div class="vinyl-disc" style="border-color: var(--theme-accent, #6366f1);">
          <div class="vinyl-label"></div>
        </div>
      </div>
    </div>

    <div class="section">
      <div class="section-header">
        <h3 class="section-title">Featured</h3>
        <button class="view-all" onclick={() => setRoute("/library")}>Browse all →</button>
      </div>
      <div class="track-grid">
        {#each featured as track, i}
          <div
            class="track-card"
            role="button"
            tabindex="0"
            aria-label={`Play ${track.title} by ${track.artist}`}
            onclick={() => playTrackItem(track)}
            onkeydown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); playTrackItem(track); } }}
            style:transition-delay={i * 60 + "ms"}
          >
            <div class="card-cover">
              {#if track.thumbnail}
                <img class="cover-img" src={track.thumbnail} alt="Cover" />
              {:else}
                <div class="cover-placeholder">⬡</div>
              {/if}
              <button class="card-play" onclick={(e) => { e.stopPropagation(); playTrackItem(track); }}>▶</button>
            </div>
            <div class="card-info">
              <div class="card-title">{track.title}</div>
              <div class="card-artist">{track.artist}</div>
            </div>
          </div>
        {:else}
          <div class="empty-state">
            <div class="empty-icon">◆</div>
            <div class="empty-text">No featured tracks yet</div>
            <div class="empty-hint">Connect Spotify or YouTube Music to see featured content.</div>
          </div>
        {/each}
      </div>
    </div>

    <div class="section">
      <div class="section-header">
        <h3 class="section-title">Recently Played</h3>
      </div>
      <div class="track-list">
        {#each recent as track, i}
          <div
            class="track-row"
            role="button"
            tabindex="0"
            aria-label={`Play ${track.title} by ${track.artist}`}
            onclick={() => playTrackItem(track)}
            onkeydown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); playTrackItem(track); } }}
            style:transition-delay={i * 40 + "ms"}
          >
            <span class="track-number">{i + 1}</span>
            <div class="track-info" onclick={(e) => { e.stopPropagation(); playTrackItem(track); }}>
              <span class="track-title">{track.title}</span>
              <span class="track-artist">{track.artist}</span>
            </div>
            <span class="track-duration">{formatTime(track.duration_ms)}</span>
            <button class="track-play" onclick={(e) => { e.stopPropagation(); playTrackItem(track); }}>▶</button>
          </div>
        {:else}
          <div class="track-row" style="justify-content: center; color: var(--theme-text-muted, #94a3b8);">
            No recently played tracks. Start playing something!
          </div>
        {/each}
      </div>
    </div>

    <div class="section">
      <h3 class="section-title">Quick Actions</h3>
      <div class="quick-actions">
        <button class="action-btn primary" onclick={() => setRoute("/player")}>
          <span class="action-icon">♪</span>
          <span class="action-label">Open Player</span>
        </button>
        <button class="action-btn" onclick={() => setRoute("/library")}>
          <span class="action-icon">▣</span>
          <span class="action-label">Browse Library</span>
        </button>
        <button class="action-btn" onclick={() => setRoute("/settings")}>
          <span class="action-icon">⚙</span>
          <span class="action-label">Settings</span>
        </button>
      </div>
    </div>
  {/if}
</div>

<style>
  .home-view {
    padding: 24px;
    overflow-y: auto;
    height: calc(100vh - 56px - 72px);
  }

  @media (orientation: landscape) and (min-width: 768px) {
    .home-view {
      height: calc(100vh - 56px);
      padding: 32px 40px;
    }
  }

  .home-header {
    margin-bottom: 24px;
  }

  .home-header h1 {
    font-size: 28px;
    font-weight: 700;
    margin: 0 0 4px 0;
  }

  .home-header p {
    font-size: 15px;
    color: var(--theme-text-muted, #94a3b8);
    margin: 0;
  }

  .hero {
    display: flex;
    align-items: center;
    gap: 32px;
    margin-bottom: 32px;
    padding: 32px;
    background: var(--theme-surface, #1e293b);
    border-radius: 20px;
    border: 1px solid var(--theme-border, #334155);
  }

  .hero-content {
    flex: 1;
  }

  .hero-content h2 {
    font-size: 24px;
    font-weight: 700;
    margin: 0 0 8px 0;
  }

  .hero-content p {
    font-size: 16px;
    color: var(--theme-text-muted, #94a3b8);
    margin: 0;
  }

  .hero-actions {
    display: flex;
    gap: 10px;
  }

  .hero-btn {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 10px 16px;
    border-radius: var(--radius-md);
    border: none;
    font-size: 14px;
    font-weight: 600;
    cursor: pointer;
    transition: background var(--dur-hover) var(--ease-hover), transform var(--dur-press) var(--ease-press), opacity var(--dur-hover) var(--ease-hover);
    color: #ffffff;
  }

  .hero-btn.primary {
    background: var(--theme-accent, #6366f1);
  }

  .hero-btn:not(.primary) {
    background: var(--theme-surface, #1e293b);
    border: 1px solid var(--theme-border, #334155);
    color: var(--theme-text, #f8fafc);
  }

  .hero-btn:focus-visible {
    outline: none;
    box-shadow: var(--focus-ring);
  }

  .hero-btn:active {
    transform: scale(0.96);
  }

  .hero-btn:hover {
    opacity: 0.9;
    transform: translateY(-1px);
  }

  @media (hover: none) {
    .hero-btn:hover {
      opacity: 1;
      transform: translateY(0);
    }
  }

  .action-icon {
    font-size: 16px;
  }

  .hero-vinyl {
    width: 140px;
    height: 140px;
    flex-shrink: 0;
  }

  .vinyl-disc {
    width: 100%;
    height: 100%;
    border: 4px solid var(--theme-accent, #6366f1);
    border-radius: 50%;
    position: relative;
    animation: spin 4s linear infinite;
  }

  .vinyl-label {
    position: absolute;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    width: 40%;
    height: 40%;
    background: var(--theme-bg, #0f172a);
    border-radius: 50%;
    border: 2px solid var(--theme-accent, #6366f1);
  }

  @keyframes spin {
    from { transform: rotate(0deg); }
    to { transform: rotate(360deg); }
  }

  .section {
    margin-bottom: 24px;
  }

  .section-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 16px;
  }

  .section-title {
    font-size: 18px;
    font-weight: 600;
    margin: 0;
  }

  .view-all {
    background: none;
    border: none;
    color: var(--theme-accent, #6366f1);
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    padding: 4px 8px;
    border-radius: var(--radius-sm);
    transition: background var(--dur-hover) var(--ease-hover), color var(--dur-hover) var(--ease-hover);
  }

  .view-all:focus-visible {
    outline: none;
    box-shadow: var(--focus-ring);
  }

  .view-all:active {
    transform: scale(0.96);
  }

  .view-all:hover {
    background: rgba(99, 102, 241, 0.1);
  }

  .track-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
    gap: 16px;
  }

  .track-card {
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

  .track-card:focus-visible {
    outline: none;
    box-shadow: var(--focus-ring);
    border-color: var(--theme-accent, #6366f1);
  }

  .track-card:active {
    transform: scale(0.98);
  }

  .track-card:hover {
    border-color: var(--theme-accent, #6366f1);
    transform: translateY(-2px);
    background: rgba(255, 255, 255, 0.03);
  }

  @media (hover: none) {
    .track-card:hover {
      transform: translateY(0);
      border-color: var(--theme-border, #334155);
      background: var(--theme-surface, #1e293b);
    }
    .track-card:active {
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
    height: 160px;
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
    font-size: 40px;
    color: var(--theme-text-muted, #94a3b8);
  }

  .card-play {
    position: absolute;
    bottom: 12px;
    right: 12px;
    width: var(--touch-target);
    height: var(--touch-target);
    border-radius: var(--radius-full);
    background: var(--theme-accent, #6366f1);
    color: #ffffff;
    border: none;
    font-size: 14px;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    opacity: 0;
    transform: translateY(10px);
    transition: opacity var(--dur-hover) var(--ease-hover), transform var(--dur-hover) var(--ease-hover);
  }

  .track-card:hover .card-play {
    opacity: 1;
    transform: translateY(0);
  }

  .card-play:focus-visible {
    outline: none;
    box-shadow: var(--focus-ring);
  }

  .card-play:active {
    transform: translateY(0) scale(0.92);
  }

  .card-info {
    padding: 12px;
  }

  .card-title {
    font-size: 14px;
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

  .quick-actions {
    display: flex;
    gap: 12px;
  }

  .action-btn {
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 10px;
    padding: 14px;
    border: none;
    border-radius: var(--radius-md);
    color: #ffffff;
    font-size: 14px;
    font-weight: 600;
    cursor: pointer;
    transition: opacity var(--dur-hover) var(--ease-hover), transform var(--dur-press) var(--ease-press);
  }

  .action-btn.primary {
    background: var(--theme-accent, #6366f1);
  }

  .action-btn:not(.primary) {
    background: var(--theme-surface, #1e293b);
    border: 1px solid var(--theme-border, #334155);
  }

  .action-btn:focus-visible {
    outline: none;
    box-shadow: var(--focus-ring);
  }

  .action-btn:active {
    transform: scale(0.96);
  }

  .action-btn:hover {
    opacity: 0.85;
  }

  @media (hover: none) {
    .action-btn:hover {
      opacity: 1;
    }
  }

  .loading {
    display: flex;
    justify-content: center;
    padding: 60px;
    color: var(--theme-text-muted, #94a3b8);
  }

  .empty-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 40px;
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
</style>