<script lang="ts">
  import { appState, setPlaying, setCurrentTrack } from "../state.ts";
  import { getPlaybackState, pauseTrack, resumeTrack } from "../api.ts";

  let { onOpen = () => {} } = $props();

  let isPlaying = $state(false);
  let currentTrack: any = $state(null);
  let trackTitle = "No track playing";
  let trackArtist = "";

  $effect(() => {
    getPlaybackState().then((s: any) => {
      isPlaying = s.state === "playing";
      currentTrack = s.track;
      trackTitle = s.track?.title ?? "No track playing";
      trackArtist = s.track?.artist ?? "";
    });
  });

  function togglePlay() {
    if (isPlaying) pauseTrack(); else resumeTrack();
    isPlaying = !isPlaying;
  }

  function formatTime(ms: number) {
    const totalSeconds = Math.floor(ms / 1000);
    const m = Math.floor(totalSeconds / 60);
    const s = totalSeconds % 60;
    return `${m}:${s.toString().padStart(2, "0")}`;
  }
</script>

<div class="mini-player" class:playing={isPlaying}>
  <button class="mini-cover" onclick={onOpen}>
    {#if currentTrack?.thumbnail}
      <img class="cover-img" src={currentTrack.thumbnail} alt="Cover" />
    {:else}
      <div class="cover-placeholder">⬡</div>
    {/if}
  </button>

  <div class="mini-info" role="button" tabindex="0" aria-label="Open player" onclick={onOpen} onkeydown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onOpen(); } }} class:clickable={true}>
    <div class="mini-title">{trackTitle}</div>
    <div class="mini-subtitle">{trackArtist}</div>
  </div>

  <div class="mini-controls">
    <button class="mini-play-pause" onclick={togglePlay} title={isPlaying ? "Pause" : "Play"}>
      {isPlaying ? "⏸" : "▶"}
    </button>
    <button class="mini-open" onclick={onOpen}>Open</button>
  </div>
</div>

<style>
  .mini-player {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 12px 16px;
    background: var(--theme-surface, #1e293b);
    border-top: 1px solid var(--theme-border, #334155);
    backdrop-filter: blur(var(--theme-blur-radius, 60px));
    position: fixed;
    bottom: 0;
    left: 0;
    right: 0;
    z-index: 200;
    box-shadow: 0 -4px 20px rgba(0, 0, 0, 0.4);
  }

  .mini-cover {
    width: 48px;
    height: 48px;
    border-radius: var(--radius-md);
    border: 1px solid var(--theme-border, #334155);
    overflow: hidden;
    background: var(--theme-bg, #0f172a);
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    transition: transform var(--dur-press) var(--ease-press), border-color var(--dur-hover) var(--ease-hover);
  }

  .mini-cover:focus-visible {
    outline: none;
    box-shadow: var(--focus-ring);
    border-color: var(--theme-accent, #6366f1);
  }

  .mini-cover:active {
    transform: scale(0.94);
  }

  .cover-img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .cover-placeholder {
    font-size: 24px;
    color: var(--theme-text-muted, #94a3b8);
  }

  .mini-info {
    flex: 1;
    margin: 0 12px;
    min-width: 0;
  }

  .mini-info.clickable {
    cursor: pointer;
    transition: transform var(--dur-press) var(--ease-press);
  }

  .mini-info.clickable:active {
    transform: scale(0.98);
  }

  .mini-title {
    font-weight: 600;
    font-size: 13px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .mini-subtitle {
    font-size: 11px;
    color: var(--theme-text-muted, #94a3b8);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    margin-top: 2px;
  }

  .mini-controls {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
  }

  .mini-play-pause {
    width: var(--touch-target);
    height: var(--touch-target);
    border-radius: var(--radius-md);
    border: none;
    background: var(--theme-accent, #6366f1);
    color: #ffffff;
    font-size: 14px;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    transition: opacity var(--dur-hover) var(--ease-hover), transform var(--dur-press) var(--ease-press);
  }

  .mini-play-pause:focus-visible {
    outline: none;
    box-shadow: var(--focus-ring);
  }

  .mini-play-pause:active {
    transform: scale(0.92);
  }

  .mini-play-pause:hover {
    opacity: 0.9;
    transform: scale(1.05);
  }

  .mini-open {
    padding: 6px 12px;
    border-radius: var(--radius-md);
    border: 1px solid var(--theme-border, #334155);
    background: var(--theme-bg, #0f172a);
    color: var(--theme-text, #f8fafc);
    font-size: 11px;
    font-weight: 600;
    cursor: pointer;
    transition: background var(--dur-hover) var(--ease-hover), border-color var(--dur-hover) var(--ease-hover), transform var(--dur-press) var(--ease-press);
  }

  .mini-open:focus-visible {
    outline: none;
    box-shadow: var(--focus-ring);
  }

  .mini-open:active {
    transform: scale(0.94);
  }

  .mini-open:hover {
    background: rgba(255, 255, 255, 0.05);
    border-color: var(--theme-accent, #6366f1);
  }

  @media (hover: none) {
    .mini-play-pause:hover {
      transform: scale(1);
    }
    .mini-open:hover {
      background: var(--theme-bg, #0f172a);
      border-color: var(--theme-border, #334155);
    }
  }

  @media (orientation: landscape) and (min-width: 768px) {
    .mini-player {
      position: fixed;
      top: 0;
      right: 0;
      bottom: 0;
      width: 72px;
      flex-direction: column;
      justify-content: flex-end;
      padding: 16px 8px;
      border-top: none;
      border-left: 1px solid var(--theme-border, #334155);
      box-shadow: -4px 0 20px rgba(0, 0, 0, 0.4);
    }

    .mini-cover {
      width: 56px;
      height: 56px;
      margin-bottom: 12px;
    }

    .mini-info {
      display: none;
    }

    .mini-controls {
      flex-direction: column;
      gap: 10px;
      margin-bottom: 16px;
    }

    .mini-play-pause {
      width: 44px;
      height: 44px;
      font-size: 18px;
    }

    .mini-open {
      writing-mode: vertical-rl;
      text-orientation: mixed;
      padding: 8px 4px;
      white-space: nowrap;
    }
  }
</style>