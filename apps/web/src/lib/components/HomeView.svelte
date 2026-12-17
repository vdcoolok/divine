<script lang="ts">
  export let theme: any;
</script>

<div class="home-view">
  <div class="home-header">
    <h1>Home</h1>
    <p>Welcome back to Divine</p>
  </div>

  <div class="hero">
    <div class="hero-content">
      <h2>Your music, your way</h2>
      <p>Stream from Spotify, YouTube Music, and your local library — all in one player.</p>
    </div>
    <div class="hero-vinyl">
      <div class="vinyl-disc" style="border-color: var(--theme-accent, #6366f1);">
        <div class="vinyl-label"></div>
      </div>
    </div>
  </div>

  <div class="section">
    <h3 class="section-title">Recent</h3>
    <div class="track-list">
      <div class="track-row">
        <span class="track-number">01</span>
        <span class="track-info">
          <span class="track-title">Open your library</span>
          <span class="track-artist">Start playing music</span>
        </span>
      </div>
    </div>
  </div>

  <div class="section">
    <h3 class="section-title">Quick Actions</h3>
    <div class="quick-actions">
      <button class="action-btn" style="background: var(--theme-accent, #6366f1);">
        <span class="action-icon">▶</span>
        <span class="action-label">Open Player</span>
      </button>
      <button class="action-btn">
        <span class="action-icon">⬡</span>
        <span class="action-label">Browse Library</span>
      </button>
      <button class="action-btn">
        <span class="action-icon">⚙</span>
        <span class="action-label">Settings</span>
      </button>
    </div>
  </div>
</div>

<style>
  .home-view {
    padding: 24px;
    overflow-y: auto;
    height: calc(100vh - 56px - 72px);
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

  .hero-vinyl {
    width: 140px;
    height: 140px;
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

  .section-title {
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
    border-radius: 10px;
    color: #ffffff;
    font-size: 14px;
    font-weight: 600;
    cursor: pointer;
    transition: opacity 0.2s;
  }

  .action-btn:not([style*="background"]) {
    background: var(--theme-surface, #1e293b);
    border: 1px solid var(--theme-border, #334155);
  }

  .action-btn:hover {
    opacity: 0.85;
  }

  .action-icon {
    font-size: 18px;
  }
</style>