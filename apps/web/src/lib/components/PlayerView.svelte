<script lang="ts">
  import { $state, $derived, $effect } from "svelte";

  export let theme: any;
  export let blur: "none" | "light" | "medium" | "heavy" = "medium";
  export let reducedMotion: boolean = false;

  let isPlaying = $state(false);
  let rotation = $state(0);
  let driftX = $state(0);
  let driftY = $state(0);
  let driftScale = $state(1);

  let animationFrame: number;

  $effect(() => {
    if (!reducedMotion && isPlaying) {
      animate();
    }
  });

  function animate() {
    const time = Date.now();
    driftX = Math.sin(time / 1200) * 12;
    driftY = Math.cos(time / 1500) * 10;
    driftScale = 1 + Math.sin(time / 800) * 0.02;
    
    if (isPlaying) {
      rotation = (rotation + 0.5) % 360;
    }

    animationFrame = requestAnimationFrame(animate);
  }

  function togglePlay() {
    isPlaying = !isPlaying;
    if (isPlaying && !reducedMotion) {
      animate();
    }
  }

  // Cleanup on unmount
  $effect(() => {
    return () => {
      if (animationFrame) cancelAnimationFrame(animationFrame);
    };
  });
</script>

<div class="player-view">
  <!-- Background layer -->
  <div class="player-bg" class:blurred={blur !== "none"}>
    <div class="bg-blur" 
         style:filter={blur === "none" ? "none" : `blur(${blur === "light" ? "30px" : blur === "medium" ? "60px" : "100px"})`}
         style:transform={`translate(${driftX}px, ${driftY}px) scale(${driftScale})`}
    ></div>
  </div>

  <div class="player-content">
    <header class="player-header">
      <button class="back-btn" onclick={() => { /* navigate home */ }}>←</button>
      <h1 class="player-title">Now Playing</h1>
      <button class="menu-btn">⋮</button>
    </header>

    <!-- Vinyl disc -->
    <div class="vinyl-container">
      <div class="vinyl-disc" 
           style:transform={`rotate(${rotation}deg) translate(${driftX}px, ${driftY}px) scale(${driftScale})`}
           class:spinning={isPlaying && !reducedMotion}
      >
        <div class="vinyl-ring"></div>
        <div class="vinyl-grooves"></div>
        <div class="vinyl-label">
          <div class="label-center"></div>
        </div>
        <div class="vinyl-arm">
          <div class="needle"></div>
        </div>
      </div>
    </div>

    <div class="player-info">
      <h2 class="track-title">Select a track</h2>
      <p class="track-artist">No track playing</p>
    </div>

    <div class="player-controls">
      <button class="control-btn prev" onclick={() => {}}>⏮</button>
      <button class="control-btn play-pause" onclick={togglePlay}>
        {isPlaying ? "⏸" : "▶"}
      </button>
      <button class="control-btn next" onclick={() => {}}>⏭</button>
    </div>

    <div class="side-buttons">
      <button class="side-btn sleep" title="Sleep Timer">
        <span class="btn-icon">🌙</span>
      </button>
      <button class="side-btn lyrics" title="Lyrics">
        <span class="btn-icon">📝</span>
      </button>
      <button class="side-btn fx" title="Effects">
        <span class="btn-icon">✦</span>
      </button>
      <button class="side-btn queue" title="Queue">
        <span class="btn-icon">☰</span>
      </button>
    </div>
  </div>

  <div class="player-footer">
    <div class="progress-bar">
      <div class="progress-fill" style:width="0%"></div>
    </div>
    <div class="time-display">
      <span class="current-time">0:00</span>
      <span class="total-time">0:00</span>
    </div>
  </div>
</div>

<style>
  .player-view {
    display: flex;
    flex-direction: column;
    height: 100vh;
    width: 100vw;
    background: var(--theme-bg, #0f172a);
    overflow: hidden;
  }

  .player-bg {
    position: fixed;
    top: 0;
    left: 0;
    width: 100vw;
    height: 100vh;
    z-index: -1;
    overflow: hidden;
  }

  .bg-blur {
    position: absolute;
    top: 50%;
    left: 50%;
    width: 130%;
    height: 130%;
    transform-origin: center;
    background: linear-gradient(135deg, var(--theme-accent, #6366f1), #0f172a);
    filter: blur(var(--theme-blur-radius, 60px));
    opacity: 0.85;
    transition: filter 0.3s ease, transform 0.1s linear;
  }

  .player-bg.blurred .bg-blur {
    filter: blur(var(--theme-blur-radius, 60px));
  }

  .player-content {
    position: relative;
    z-index: 1;
    display: flex;
    flex-direction: column;
    height: 100%;
    padding: 16px;
  }

  .player-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 8px;
  }

  .back-btn {
    background: none;
    border: none;
    color: var(--theme-text, #f8fafc);
    font-size: 20px;
    cursor: pointer;
    padding: 4px;
  }

  .player-title {
    font-size: 14px;
    font-weight: 600;
    opacity: 0.8;
    margin: 0;
  }

  .menu-btn {
    background: none;
    border: none;
    color: var(--theme-text-muted, #94a3b8);
    font-size: 18px;
    cursor: pointer;
    padding: 4px;
  }

  .vinyl-container {
    display: flex;
    justify-content: center;
    margin: 24px 0;
  }

  .vinyl-disc {
    width: 260px;
    height: 260px;
    border-radius: 50%;
    border: 3px solid var(--theme-border, #334155);
    background: radial-gradient(
      circle,
      var(--theme-surface, #1e293b) 40%,
      #0f172a 100%
    );
    box-shadow: 
      0 0 0 2px var(--theme-accent, #6366f1),
      inset 0 0 40px rgba(0, 0, 0, 0.5);
    position: relative;
    transition: transform 0.1s linear;
  }

  .vinyl-disc.spinning {
    animation: spin 3s linear infinite;
  }

  @keyframes spin {
    from { transform: rotate(0deg); }
    to { transform: rotate(360deg); }
  }

  .vinyl-ring {
    position: absolute;
    top: 8px;
    left: 8px;
    right: 8px;
    bottom: 8px;
    border: 1px solid rgba(255, 255, 255, 0.1);
    border-radius: 50%;
  }

  .vinyl-grooves {
    position: absolute;
    top: 20px;
    left: 20px;
    right: 20px;
    bottom: 20px;
    border-radius: 50%;
    background-image: repeating-conic-gradient(
      transparent 0deg,
      transparent 1deg,
      rgba(255, 255, 255, 0.03) 1deg,
      rgba(255, 255, 255, 0.03) 2deg
    );
    mask: radial-gradient(circle, black 70%, transparent 70%);
    -webkit-mask: radial-gradient(circle, black 70%, transparent 70%);
  }

  .vinyl-label {
    position: absolute;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    width: 32%;
    height: 32%;
    background: var(--theme-accent, #6366f1);
    border-radius: 50%;
    border: 3px solid var(--theme-bg, #0f172a);
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .label-center {
    width: 30%;
    height: 30%;
    background: var(--theme-bg, #0f172a);
    border-radius: 50%;
  }

  .vinyl-arm {
    position: absolute;
    top: 20px;
    right: -40px;
    width: 60px;
    height: 100px;
  }

  .needle {
    position: absolute;
    top: 10px;
    left: 40px;
    width: 2px;
    height: 12px;
    background: #ffffff;
    border-radius: 1px;
  }

  .player-info {
    text-align: center;
    margin-bottom: 24px;
  }

  .track-title {
    font-size: 22px;
    font-weight: 700;
    margin: 0 0 6px 0;
  }

  .track-artist {
    font-size: 15px;
    color: var(--theme-text-muted, #94a3b8);
    margin: 0;
  }

  .player-controls {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 16px;
    margin-bottom: 24px;
  }

  .control-btn {
    width: 48px;
    height: 48px;
    border-radius: 50%;
    border: none;
    background: var(--theme-surface, #1e293b);
    color: var(--theme-text, #f8fafc);
    font-size: 24px;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    transition: all 0.2s;
  }

  .control-btn:hover {
    background: rgba(255, 255, 255, 0.1);
    transform: scale(1.05);
  }

  .control-btn.play-pause {
    width: 56px;
    height: 56px;
    background: var(--theme-accent, #6366f1);
    font-size: 28px;
  }

  .control-btn.play-pause:hover {
    opacity: 0.9;
  }

  .side-buttons {
    position: absolute;
    right: 24px;
    top: 50%;
    transform: translateY(-50%);
    display: flex;
    flex-direction: column;
    gap: 12px;
    z-index: 10;
  }

  .side-btn {
    width: 48px;
    height: 48px;
    border-radius: 14px;
    border: none;
    background: rgba(255, 255, 255, 0.08);
    color: var(--theme-text, #f8fafc);
    font-size: 20px;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    backdrop-filter: blur(12px);
    border: 1px solid rgba(255, 255, 255, 0.1);
    transition: all 0.2s;
  }

  .side-btn:hover {
    background: rgba(255, 255, 255, 0.15);
    transform: scale(1.1);
  }

  .side-btn.sleep {
    background: rgba(15, 15, 15, 0.9);
    color: #fbbf24;
  }

  .player-footer {
    padding: 16px;
    border-top: 1px solid var(--theme-border, #334155);
    background: rgba(0, 0, 0, 0.2);
  }

  .progress-bar {
    height: 4px;
    background: rgba(255, 255, 255, 0.1);
    border-radius: 2px;
    margin-bottom: 8px;
    overflow: hidden;
  }

  .progress-fill {
    height: 100%;
    background: var(--theme-accent, #6366f1);
    border-radius: 2px;
    transition: width 0.1s linear;
  }

  .time-display {
    display: flex;
    justify-content: space-between;
    font-size: 11px;
    color: var(--theme-text-muted, #94a3b8);
  }

  /* Reduced motion */
  [data-reduced-motion="on"] .vinyl-disc {
    animation: none !important;
  }

  [data-reduced-motion="on"] .bg-blur {
    transition: none !important;
  }
</style>