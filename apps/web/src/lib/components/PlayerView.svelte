<script lang="ts">
  import { appState, setRoute, setPlaying, setCurrentTrack, setLandscape } from "../state.ts";
  import {
    getPlaybackState, pauseTrack, resumeTrack, stopTrack,
    setVolume, seek, playTrack,
  } from "../api.ts";

  let { blur = "medium", reducedMotion = false } = $props();

  let isPlaying = $state(false);
  let currentTrack: any = $state(null);
  let rotation = $state(0);
  let driftX = $state(0);
  let driftY = $state(0);
  let driftScale = $state(1);
  let volume = $state(1.0);
  let positionMs = $state(0);
  let durationMs = $state(0);
  let isMuted = $state(false);

  let showLyrics = $state(false);
  let showQueue = $state(false);
  let showSleep = $state(false);
  let showEffects = $state(false);
  let lyricsText = "Lyrics will appear here when a track is playing.";

  let animationFrame: number;
  let sleepTimerMs = 0;
  let sleepInterval: number;

  const eqBands = [
    { freq: "60Hz", gain: 0 },
    { freq: "170Hz", gain: 0 },
    { freq: "310Hz", gain: 0 },
    { freq: "600Hz", gain: 0 },
    { freq: "1kHz", gain: 0 },
    { freq: "3kHz", gain: 0 },
    { freq: "6kHz", gain: 0 },
    { freq: "12kHz", gain: 0 },
    { freq: "14kHz", gain: 0 },
    { freq: "16kHz", gain: 0 },
  ];

  $effect(() => {
    getPlaybackState().then((s: any) => {
      isPlaying = s.state === "playing";
      currentTrack = s.track;
      volume = s.volume;
      positionMs = s.position_ms;
      durationMs = currentTrack?.duration_ms ?? 0;
    });
  });

  $effect(() => {
    appState.blur = blur;
    appState.reducedMotion = reducedMotion;
  });

  $effect(() => {
    if (!reducedMotion && isPlaying) {
      animate();
    }
    return () => {
      if (animationFrame) cancelAnimationFrame(animationFrame);
      if (sleepInterval) clearInterval(sleepInterval);
    };
  });

  function animate() {
    const time = Date.now();
    driftX = Math.sin(time / 1200) * 12;
    driftY = Math.cos(time / 1500) * 10;
    driftScale = 1 + Math.sin(time / 800) * 0.02;
    rotation = (rotation + 0.4) % 360;
    animationFrame = requestAnimationFrame(animate);
  }

  function togglePlay() {
    if (isPlaying) pauseTrack(); else resumeTrack();
    isPlaying = !isPlaying;
  }

  function stop() {
    stopTrack();
    isPlaying = false;
  }

  function setVol(v: number) {
    volume = Math.max(0, Math.min(1, v));
    setVolume(volume);
  }

  function toggleMute() {
    isMuted = !isMuted;
  }

  function seekTo(ms: number) {
    seek(ms);
    positionMs = ms;
  }

  function formatTime(ms: number) {
    if (!ms || ms < 0) return "0:00";
    const totalSeconds = Math.floor(ms / 1000);
    const m = Math.floor(totalSeconds / 60);
    const s = totalSeconds % 60;
    return `${m}:${s.toString().padStart(2, "0")}`;
  }

  function getProgress() {
    if (!durationMs) return 0;
    return Math.min(100, (positionMs / durationMs) * 100);
  }

  $effect(() => {
    if (currentTrack) {
      lyricsText = `[00:00] ${currentTrack.title}\n[00:05] ${currentTrack.artist} - ${currentTrack.album}\n[00:10] Now playing on Divine\n[00:15] Enjoy the music`;
    }
  });

  function startSleep(minutes: number) {
    sleepTimerMs = minutes * 60 * 1000;
    if (sleepInterval) clearInterval(sleepInterval);
    sleepInterval = setInterval(() => {
      sleepTimerMs -= 1000;
      if (sleepTimerMs <= 0) {
        stop();
        clearInterval(sleepInterval);
        sleepTimerMs = 0;
        showSleep = false;
      }
    }, 1000);
  }

  function stopSleep() {
    if (sleepInterval) clearInterval(sleepInterval);
    sleepTimerMs = 0;
  }

  function formatSleepTime(ms: number) {
    const totalSeconds = Math.floor(ms / 1000);
    const m = Math.floor(totalSeconds / 60);
    const s = totalSeconds % 60;
    return `${m}:${s.toString().padStart(2, "0")}`;
  }

  const queue = [
    { id: "q1", title: "Midnight City", artist: "M83", album: "Hurry Up, We're Dreaming", duration_ms: 356000 },
    { id: "q2", title: "Strobe", artist: "Deadmau5", album: "For Lack of a Better Name", duration_ms: 636000 },
    { id: "q3", title: "Intro", artist: "The xx", album: "xx", duration_ms: 258000 },
    { id: "q4", title: "Teardrop", artist: "Massive Attack", album: "Mezzanine", duration_ms: 431000 },
    { id: "q5", title: "Weightless", artist: "Marconi Union", album: "Weightless", duration_ms: 488000 },
  ];
</script>

<div class="player-view" class:landscape={appState.isLandscape}>
  <div class="player-bg" class:blurred={blur !== "none"}>
    <div class="bg-blur"
         style:filter={blur === "none" ? "none" : `blur(${blur === "light" ? "30px" : blur === "medium" ? "60px" : "100px"})`}
         style:transform={`translate(${driftX}px, ${driftY}px) scale(${driftScale})`}
    ></div>
  </div>

  <div class="player-content">
    <header class="player-header">
      <button class="back-btn" onclick={() => { setRoute("/home"); window.history.pushState({}, "", "/home"); }}>←</button>
      <h1 class="player-title">Now Playing</h1>
      <button class="menu-btn" onclick={() => showEffects = !showEffects}>✦</button>
    </header>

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
        {#if currentTrack?.thumbnail}
          <div class="vinyl-cover" style:background-image={`url(${currentTrack.thumbnail})`}></div>
        {/if}
      </div>
    </div>

    <div class="player-info">
      <h2 class="track-title">{currentTrack?.title ?? "Select a track"}</h2>
      <p class="track-artist">{currentTrack?.artist ?? "No track playing"}</p>
      <p class="track-album">{currentTrack?.album ?? ""}</p>
    </div>

    <div class="player-controls">
      <button class="control-btn prev" onclick={() => {}} title="Previous">⏮</button>
      <button class="control-btn play-pause" onclick={togglePlay} title={isPlaying ? "Pause" : "Play"}>
        {isPlaying ? "⏸" : "▶"}
      </button>
      <button class="control-btn next" onclick={() => {}} title="Next">⏭</button>
      <button class="control-btn stop" onclick={stop} title="Stop">■</button>
    </div>

    <div class="side-buttons">
      <button class="side-btn sleep" onclick={() => { showSleep = !showSleep; showLyrics = false; showQueue = false; showEffects = false; }} title="Sleep Timer">
        <span class="btn-icon">🌙</span>
        {#if sleepTimerMs > 0}
          <span class="sleep-badge">{Math.ceil(sleepTimerMs / 60000)}m</span>
        {/if}
      </button>
      <button class="side-btn lyrics" class:active={showLyrics} onclick={() => { showLyrics = !showLyrics; showQueue = false; showSleep = false; showEffects = false; }} title="Lyrics">
        <span class="btn-icon">📝</span>
      </button>
      <button class="side-btn queue" class:active={showQueue} onclick={() => { showQueue = !showQueue; showLyrics = false; showSleep = false; showEffects = false; }} title="Queue">
        <span class="btn-icon">☰</span>
      </button>
      <button class="side-btn fx" class:active={showEffects} onclick={() => { showEffects = !showEffects; showLyrics = false; showQueue = false; showSleep = false; }} title="Effects">
        <span class="btn-icon">✦</span>
      </button>
    </div>

    <div class="progress-section">
      <div class="progress-bar">
        <div class="progress-track" role="button" tabindex="0" aria-label="Seek to position" onclick={(e) => {
          const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
          const pct = (e.clientX - rect.left) / rect.width;
          seekTo(pct * durationMs);
        }} onkeydown={(e) => {
          if (e.key === "Enter" || e.key === " ") { e.preventDefault(); }
          if (e.key === "ArrowLeft") { e.preventDefault(); seekTo(Math.max(0, positionMs - 5000)); }
          if (e.key === "ArrowRight") { e.preventDefault(); seekTo(Math.min(durationMs, positionMs + 5000)); }
        }}>
          <div class="progress-fill" style:width={`${getProgress()}%`}></div>
        </div>
      </div>
      <div class="time-display">
        <span class="current-time">{formatTime(positionMs)}</span>
        <span class="total-time">{formatTime(durationMs)}</span>
      </div>
    </div>

    <div class="volume-section">
      <div class="volume-row">
        <span class="vol-icon">🔊</span>
        <input type="range" min="0" max="1" step="0.01" bind:value={volume} oninput={(e) => setVol(Number((e.target as HTMLInputElement).value))} class="volume-slider" />
        <button class="vol-mute" onclick={toggleMute} title={isMuted ? "Unmute" : "Mute"}>
          {isMuted ? "🔇" : "🔊"}
        </button>
      </div>
    </div>
  </div>

  {#if showLyrics}
    <div class="overlay-panel" onclick={(e) => e.stopPropagation()}>
      <div class="overlay-header">
        <span class="overlay-title">Lyrics</span>
          <button class="overlay-close" onclick={() => showLyrics = false}>✕</button>
      </div>
      <div class="lyrics-content">
        <pre class="lyrics-text">{lyricsText}</pre>
      </div>
    </div>
  {/if}

  {#if showQueue}
    <div class="overlay-panel" onclick={(e) => e.stopPropagation()}>
      <div class="overlay-header">
        <span class="overlay-title">Queue</span>
        <button class="overlay-close" onclick={() => showQueue = false}>✕</button>
      </div>
      <div class="queue-list">
        {#each queue as track, i}
          <div
            class="queue-item"
            class:current={currentTrack?.id === track.id}
            role="button"
            tabindex="0"
            aria-label={`Play ${track.title} by ${track.artist}`}
            aria-current={currentTrack?.id === track.id ? "true" : undefined}
            onclick={() => playTrackItem(track)}
            onkeydown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); playTrackItem(track); } }}
          >
            <span class="queue-num">{i + 1}</span>
            <div class="queue-info">
              <div class="queue-title">{track.title}</div>
              <div class="queue-artist">{track.artist}</div>
            </div>
            <span class="queue-dur">{formatTime(track.duration_ms)}</span>
          </div>
        {/each}
      </div>
    </div>
  {/if}

  {#if showSleep}
    <div class="overlay-panel" onclick={(e) => e.stopPropagation()}>
      <div class="overlay-header">
        <span class="overlay-title">Sleep Timer</span>
        <button class="overlay-close" onclick={() => showSleep = false}>✕</button>
      </div>
      <div class="sleep-content">
        <div class="sleep-display">{formatSleepTime(sleepTimerMs)}</div>
        <div class="sleep-presets">
          <button class="sleep-preset" onclick={() => startSleep(15)}>15 min</button>
          <button class="sleep-preset" onclick={() => startSleep(30)}>30 min</button>
          <button class="sleep-preset" onclick={() => startSleep(60)}>60 min</button>
          <button class="sleep-preset" onclick={() => startSleep(90)}>90 min</button>
        </div>
        {#if sleepTimerMs > 0}
          <button class="sleep-cancel" onclick={stopSleep}>Cancel</button>
        {/if}
      </div>
    </div>
  {/if}

  {#if showEffects}
    <div class="overlay-panel" onclick={(e) => e.stopPropagation()}>
      <div class="overlay-header">
        <span class="overlay-title">Effects / EQ</span>
        <button class="overlay-close" onclick={() => showEffects = false}>✕</button>
      </div>
      <div class="eq-panel">
        {#each eqBands as band}
          <div class="eq-band">
            <span class="eq-freq">{band.freq}</span>
            <input type="range" min="-12" max="12" value={band.gain} class="eq-slider" />
            <span class="eq-gain">{band.gain > 0 ? "+" + band.gain : band.gain}</span>
          </div>
        {/each}
        <div class="eq-presets" style="margin-top: 16px; display: flex; gap: 8px;">
          <button class="eq-preset">Flat</button>
          <button class="eq-preset">Bass Boost</button>
          <button class="eq-preset">Vocal</button>
          <button class="eq-preset">Classical</button>
        </div>
      </div>
    </div>
  {/if}

  {#if showLyrics || showQueue || showSleep || showEffects}
    <div class="overlay-backdrop" onclick={() => {
      showLyrics = false;
      showQueue = false;
      showSleep = false;
      showEffects = false;
    }}></div>
  {/if}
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

  .player-view.landscape {
    flex-direction: row;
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

  .player-view.landscape .player-content {
    width: 60vw;
    padding: 32px;
  }

  .player-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 16px;
  }

  .back-btn {
    background: none;
    border: none;
    color: var(--theme-text, #f8fafc);
    font-size: 20px;
    cursor: pointer;
    padding: 4px;
    border-radius: var(--radius-md);
    transition: background var(--dur-hover) var(--ease-hover), transform var(--dur-press) var(--ease-press);
  }

  .back-btn:focus-visible {
    outline: none;
    box-shadow: var(--focus-ring);
  }

  .back-btn:active {
    transform: scale(0.92);
  }

  .back-btn:hover {
    background: rgba(255, 255, 255, 0.05);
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
    border-radius: var(--radius-md);
    transition: color var(--dur-hover) var(--ease-hover), background var(--dur-hover) var(--ease-hover), transform var(--dur-press) var(--ease-press);
  }

  .menu-btn:focus-visible {
    outline: none;
    box-shadow: var(--focus-ring);
  }

  .menu-btn:active {
    transform: scale(0.92);
  }

  .menu-btn:hover {
    color: var(--theme-text, #f8fafc);
    background: rgba(255, 255, 255, 0.05);
  }

  @media (hover: none) {
    .back-btn:hover {
      background: transparent;
    }
    .menu-btn:hover {
      color: var(--theme-text-muted, #94a3b8);
      background: transparent;
    }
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

  .vinyl-cover {
    position: absolute;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    width: 70%;
    height: 70%;
    border-radius: 50%;
    background-size: cover;
    background-position: center;
    border: 3px solid var(--theme-bg, #0f172a);
    box-shadow: 0 0 20px rgba(0, 0, 0, 0.5);
    z-index: 5;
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
    margin: 0 0 4px 0;
  }

  .track-album {
    font-size: 13px;
    color: var(--theme-text-muted, #94a3b8);
    margin: 0;
    opacity: 0.8;
  }

  .player-controls {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 14px;
    margin-bottom: 24px;
  }

  .control-btn {
    width: 48px;
    height: 48px;
    border-radius: var(--radius-full);
    border: none;
    background: var(--theme-surface, #1e293b);
    color: var(--theme-text, #f8fafc);
    font-size: 24px;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    transition: background var(--dur-hover) var(--ease-hover), transform var(--dur-press) var(--ease-press);
  }

  .control-btn:focus-visible {
    outline: none;
    box-shadow: var(--focus-ring);
  }

  .control-btn:active {
    transform: scale(0.92);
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
    transform: scale(1.05);
  }

  .control-btn.stop {
    width: 40px;
    height: 40px;
    font-size: 18px;
    opacity: 0.7;
  }

  @media (hover: none) {
    .control-btn:hover {
      transform: scale(1);
    }
    .control-btn.play-pause:hover {
      transform: scale(1);
    }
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
    width: var(--touch-target);
    height: var(--touch-target);
    border-radius: var(--radius-md);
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
    transition: background var(--dur-hover) var(--ease-hover), transform var(--dur-press) var(--ease-press), border-color var(--dur-hover) var(--ease-hover);
  }

  .side-btn:focus-visible {
    outline: none;
    box-shadow: var(--focus-ring);
  }

  .side-btn:active {
    transform: scale(0.92);
  }

  .side-btn:hover {
    background: rgba(255, 255, 255, 0.15);
    transform: scale(1.05);
  }

  .side-btn.active {
    background: var(--theme-accent, #6366f1);
    color: #ffffff;
    border-color: var(--theme-accent, #6366f1);
  }

  @media (hover: none) {
    .side-btn:hover {
      transform: scale(1);
    }
  }

  .side-btn.sleep {
    background: rgba(15, 15, 15, 0.9);
    color: #fbbf24;
  }

  .sleep-badge {
    position: absolute;
    top: -6px;
    right: -6px;
    background: #fbbf24;
    color: #000;
    font-size: 9px;
    font-weight: 700;
    padding: 1px 4px;
    border-radius: 6px;
  }

  .player-footer {
    padding: 16px;
    border-top: 1px solid var(--theme-border, #334155);
    background: rgba(0, 0, 0, 0.2);
  }

  .progress-section {
    margin-bottom: 16px;
  }

  .progress-bar {
    height: 4px;
    background: rgba(255, 255, 255, 0.1);
    border-radius: 2px;
    margin-bottom: 8px;
    overflow: hidden;
    cursor: pointer;
  }

  .progress-track {
    height: 100%;
    width: 100%;
    position: relative;
  }

  .progress-fill {
    height: 100%;
    background: var(--theme-accent, #6366f1);
    border-radius: 2px;
    transition: width var(--dur-track) var(--ease-track);
  }

  .time-display {
    display: flex;
    justify-content: space-between;
    font-size: 11px;
    color: var(--theme-text-muted, #94a3b8);
  }

  .volume-section {
    margin-bottom: 24px;
  }

  .volume-row {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .vol-icon {
    font-size: 16px;
    opacity: 0.7;
  }

  .volume-slider {
    flex: 1;
    height: 4px;
    background: rgba(255, 255, 255, 0.1);
    border-radius: 2px;
    outline: none;
    -webkit-appearance: none;
    margin: 0 4px;
  }

  .volume-slider::-webkit-slider-thumb {
    -webkit-appearance: none;
    width: 14px;
    height: 14px;
    background: var(--theme-accent, #6366f1);
    border-radius: 50%;
    cursor: pointer;
  }

  .vol-mute {
    width: var(--touch-target);
    height: var(--touch-target);
    border-radius: var(--radius-md);
    border: none;
    background: var(--theme-surface, #1e293b);
    color: var(--theme-text, #f8fafc);
    font-size: 14px;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    transition: background var(--dur-hover) var(--ease-hover), transform var(--dur-press) var(--ease-press);
  }

  .vol-mute:focus-visible {
    outline: none;
    box-shadow: var(--focus-ring);
  }

  .vol-mute:active {
    transform: scale(0.92);
  }

  .overlay-backdrop {
    position: fixed;
    top: 0;
    left: 0;
    width: 100vw;
    height: 100vh;
    background: rgba(0, 0, 0, 0.5);
    backdrop-filter: blur(4px);
    z-index: 200;
    animation: backdropEnter var(--dur-enter) var(--ease-enter) both;
  }

  .overlay-panel {
    position: fixed;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%) scale(0.9);
    width: 90vw;
    max-width: 500px;
    max-height: 80vh;
    background: var(--theme-surface, #1e293b);
    border: 1px solid var(--theme-border, #334155);
    border-radius: var(--radius-xl);
    z-index: 210;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    box-shadow: 0 20px 60px rgba(0, 0, 0, 0.6);
    animation: panelEnter var(--dur-enter) var(--ease-enter) both;
  }

  @keyframes backdropEnter {
    from { opacity: 0; }
    to { opacity: 1; }
  }

  @keyframes panelEnter {
    from { opacity: 0; transform: translate(-50%, -50%) scale(0.9); }
    to { opacity: 1; transform: translate(-50%, -50%) scale(1); }
  }

  .overlay-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 16px 20px;
    border-bottom: 1px solid var(--theme-border, #334155);
    background: rgba(0, 0, 0, 0.2);
  }

  .overlay-title {
    font-size: 16px;
    font-weight: 600;
  }

  .overlay-close {
    background: none;
    border: none;
    color: var(--theme-text-muted, #94a3b8);
    font-size: 18px;
    cursor: pointer;
    padding: 4px;
    border-radius: var(--radius-sm);
    transition: color var(--dur-hover) var(--ease-hover), background var(--dur-hover) var(--ease-hover), transform var(--dur-press) var(--ease-press);
  }

  .overlay-close:focus-visible {
    outline: none;
    box-shadow: var(--focus-ring);
  }

  .overlay-close:active {
    transform: scale(0.92);
  }

  .overlay-close:hover {
    color: var(--theme-text, #f8fafc);
    background: rgba(255, 255, 255, 0.05);
  }

  .lyrics-content {
    padding: 20px;
    overflow-y: auto;
    flex: 1;
  }

  .lyrics-text {
    font-size: 16px;
    line-height: 1.8;
    color: var(--theme-text, #f8fafc);
    margin: 0;
    white-space: pre-wrap;
  }

  .queue-list {
    padding: 20px;
    overflow-y: auto;
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .queue-item {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 10px 14px;
    background: rgba(255, 255, 255, 0.03);
    border-radius: var(--radius-md);
    border: 1px solid transparent;
    cursor: pointer;
    transition: background var(--dur-hover) var(--ease-hover), border-color var(--dur-hover) var(--ease-hover), transform var(--dur-press) var(--ease-press);
  }

  .queue-item:focus-visible {
    outline: none;
    box-shadow: var(--focus-ring);
    border-color: var(--theme-accent, #6366f1);
  }

  .queue-item:active {
    transform: scale(0.96);
  }

  .queue-item:hover {
    background: rgba(255, 255, 255, 0.08);
    border-color: var(--theme-border, #334155);
  }

  @media (hover: none) {
    .queue-item:hover {
      background: rgba(255, 255, 255, 0.03);
      border-color: transparent;
    }
    .queue-item:active {
      transform: scale(0.96);
    }
  }

  .queue-item.current {
    background: var(--theme-accent, #6366f1);
    color: #ffffff;
    border-color: var(--theme-accent, #6366f1);
  }

  .queue-num {
    font-size: 12px;
    color: var(--theme-text-muted, #94a3b8);
    font-variant-numeric: tabular-nums;
    min-width: 20px;
  }

  .queue-item.current .queue-num {
    color: rgba(255, 255, 255, 0.8);
  }

  .queue-info {
    flex: 1;
    min-width: 0;
  }

  .queue-title {
    font-size: 14px;
    font-weight: 600;
    margin: 0 0 2px 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .queue-artist {
    font-size: 12px;
    color: var(--theme-text-muted, #94a3b8);
    margin: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .queue-item.current .queue-artist {
    color: rgba(255, 255, 255, 0.8);
  }

  .queue-dur {
    font-size: 12px;
    color: var(--theme-text-muted, #94a3b8);
    font-variant-numeric: tabular-nums;
    min-width: 36px;
    text-align: right;
  }

  .sleep-content {
    padding: 24px;
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 16px;
  }

  .sleep-display {
    font-size: 48px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    color: var(--theme-text, #f8fafc);
  }

  .sleep-presets {
    display: flex;
    gap: 10px;
    flex-wrap: wrap;
    justify-content: center;
  }

  .sleep-preset {
    padding: 8px 16px;
    border-radius: var(--radius-md);
    border: 1px solid var(--theme-border, #334155);
    background: var(--theme-bg, #0f172a);
    color: var(--theme-text, #f8fafc);
    font-size: 13px;
    cursor: pointer;
    transition: border-color var(--dur-hover) var(--ease-hover), background var(--dur-hover) var(--ease-hover), transform var(--dur-press) var(--ease-press);
  }

  .sleep-preset:focus-visible {
    outline: none;
    box-shadow: var(--focus-ring);
  }

  .sleep-preset:active {
    transform: scale(0.96);
  }

  .sleep-preset:hover {
    border-color: var(--theme-accent, #6366f1);
    background: rgba(99, 102, 241, 0.1);
  }

  .sleep-cancel {
    padding: 10px 20px;
    border-radius: var(--radius-md);
    border: 1px solid rgba(239, 68, 68, 0.3);
    background: transparent;
    color: #fca5a5;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    transition: border-color var(--dur-hover) var(--ease-hover), background var(--dur-hover) var(--ease-hover), transform var(--dur-press) var(--ease-press);
  }

  .sleep-cancel:focus-visible {
    outline: none;
    box-shadow: var(--focus-ring);
  }

  .sleep-cancel:active {
    transform: scale(0.96);
  }

  .sleep-cancel:hover {
    background: rgba(239, 68, 68, 0.1);
  }

  .eq-panel {
    padding: 24px;
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 14px;
    overflow-y: auto;
  }

  .eq-band {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .eq-freq {
    font-size: 12px;
    color: var(--theme-text-muted, #94a3b8);
    min-width: 56px;
  }

  .eq-slider {
    flex: 1;
    height: 4px;
    background: rgba(255, 255, 255, 0.1);
    border-radius: 2px;
    outline: none;
    -webkit-appearance: none;
    accent-color: var(--theme-accent, #6366f1);
  }

  .eq-gain {
    font-size: 11px;
    color: var(--theme-text-muted, #94a3b8);
    min-width: 24px;
    text-align: right;
    font-variant-numeric: tabular-nums;
  }

  .eq-presets button {
    padding: 8px 14px;
    border-radius: var(--radius-md);
    border: 1px solid var(--theme-border, #334155);
    background: var(--theme-bg, #0f172a);
    color: var(--theme-text, #f8fafc);
    font-size: 13px;
    cursor: pointer;
    transition: border-color var(--dur-hover) var(--ease-hover), background var(--dur-hover) var(--ease-hover), transform var(--dur-press) var(--ease-press);
  }

  .eq-presets button:focus-visible {
    outline: none;
    box-shadow: var(--focus-ring);
  }

  .eq-presets button:active {
    transform: scale(0.96);
  }

  .eq-presets button:hover {
    border-color: var(--theme-accent, #6366f1);
  }

  [data-reduced-motion="on"] .vinyl-disc {
    animation: none !important;
  }

  [data-reduced-motion="on"] .bg-blur {
    transition: none !important;
  }
</style>