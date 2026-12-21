<script lang="ts">
  // Full-screen Scene stage used after "Songs You Can Watch" hands off.
  // Derived from Nuvo's scene visual engine (14 ready scenes, 9:16 / 1:1 / 16:9,
  // 1080p / 4K) and keeps the Nuvo author-credit term on scene output.
  import {
    WATCH_ASPECTS,
    WATCH_CREDIT,
    WATCH_SCENES,
    sceneForTrack,
    trackArtists,
    trackCover,
  } from "./helpers.ts";
  import type { NuvoWatchTrack } from "../types.ts";

  let {
    open = false,
    track = null,
    sceneId = "kinetic-ice",
    aspect = "9:16",
    quality = "1080p",
    playing = false,
    positionMs = 0,
    durationMs = 0,
    onClose,
    onPlayPause,
    onNext,
    onPrev,
    onSeek,
  }: {
    open?: boolean;
    track?: NuvoWatchTrack | null;
    sceneId?: string;
    aspect?: string;
    quality?: string;
    playing?: boolean;
    positionMs?: number;
    durationMs?: number;
    onClose?: () => void;
    onPlayPause?: () => void;
    onNext?: () => void;
    onPrev?: () => void;
    onSeek?: (positionMs: number) => void;
  } = $props();

  const scene = $derived.by(() => {
    if (!track) return WATCH_SCENES.find((entry) => entry.id === sceneId) ?? WATCH_SCENES[0];
    return sceneForTrack(track, sceneId);
  });
  const aspectSpec = $derived(WATCH_ASPECTS.find((option) => option.id === aspect) ?? WATCH_ASPECTS[0]);
  const totalMs = $derived(durationMs > 0 ? durationMs : (track?.durationMs ?? 0));
  const progress = $derived(totalMs > 0 ? Math.max(0, Math.min(1, positionMs / totalMs)) : 0);
  const cover = $derived(track ? trackCover(track) : "");

  function formatTime(ms: number): string {
    const secs = Math.max(0, Math.floor(ms / 1000));
    return `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`;
  }

  function seekAt(event: PointerEvent) {
    if (!onSeek || totalMs <= 0) return;
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (event.clientX - box.left) / Math.max(1, box.width)));
    onSeek(Math.round(ratio * totalMs));
  }

  function keydown(event: KeyboardEvent) {
    if (!open) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose?.();
    } else if (event.key === " ") {
      event.preventDefault();
      onPlayPause?.();
    }
  }
</script>

<svelte:window onkeydown={keydown} />

{#if open && track}
  <div class="ws-layer" role="dialog" aria-modal="true" aria-label={`Scene: ${scene.name}`}>
    <div class="ws-topbar">
      <span class="ws-badge">{scene.name} · {aspectSpec.id} · {quality}</span>
      <button type="button" class="ws-close" aria-label="Close scene" onclick={() => onClose?.()}>✕</button>
    </div>

    <div class="ws-frame" style={`--ws-ratio:${aspectSpec.width} / ${aspectSpec.height};`}>
      <div
        class="ws-canvas"
        data-bg={scene.background}
        data-lyrics={scene.lyrics ?? ""}
        data-atmo={scene.atmosphere.join(" ")}
        data-centrepiece={scene.centrepiece ?? ""}
      >
        {#if cover}
          <div class="ws-cover" style={`background-image:url('${cover}')`}></div>
        {/if}
        <div class="ws-tone"></div>
        <div class="ws-atmo" aria-hidden="true"></div>
        {#if scene.centrepiece === "emblem"}
          <div class="ws-emblem" aria-hidden="true"></div>
        {:else if scene.centrepiece === "disc"}
          <div class="ws-disc" style={`background-image:url('${cover}')`} aria-hidden="true"></div>
        {/if}
        <div class="ws-words" data-style={scene.lyrics ?? "none"}>
          {#if scene.lyrics}
            <span class="ws-word" data-style={scene.lyrics}>{track.videoTitle ?? track.title}</span>
            <small>{trackArtists(track)}</small>
          {/if}
        </div>
        <span class="ws-credit">{WATCH_CREDIT}</span>
      </div>
    </div>

    <div class="ws-controls">
      <div class="ws-meta">
        <strong>{track.title}</strong>
        <small>{trackArtists(track)}</small>
      </div>
      <div class="ws-transport">
        <button type="button" aria-label="Previous track" onclick={() => onPrev?.()}>‹‹</button>
        <button type="button" class="ws-play" aria-label={playing ? "Pause" : "Play"} onclick={() => onPlayPause?.()}>
          {playing ? "❚❚" : "▶"}
        </button>
        <button type="button" aria-label="Next track" onclick={() => onNext?.()}>››</button>
      </div>
      <span class="ws-time">{formatTime(positionMs)} / {formatTime(totalMs)}</span>
      <div
        class="ws-progress"
        role="slider"
        tabindex="0"
        aria-label="Playback position"
        aria-valuemin={0}
        aria-valuemax={totalMs > 0 ? Math.round(totalMs) : 0}
        aria-valuenow={totalMs > 0 ? Math.round(Math.max(0, Math.min(totalMs, positionMs))) : 0}
        onpointerdown={seekAt}
        onkeydown={(event) => {
          if (!onSeek || totalMs <= 0) return;
          if (event.key === "ArrowLeft") {
            event.preventDefault();
            onSeek(Math.max(0, positionMs - 5000));
          } else if (event.key === "ArrowRight") {
            event.preventDefault();
            onSeek(Math.min(totalMs, positionMs + 5000));
          }
        }}
      >
        <span style={`width:${totalMs > 0 ? `${progress * 100}%` : "0%"}`}></span>
      </div>
      <span class="ws-note">{scene.note} · Credits stay on every clip: “{WATCH_CREDIT}”.</span>
    </div>
  </div>
{/if}

<style>
  .ws-layer {
    position: fixed;
    inset: 0;
    z-index: 90;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 14px;
    padding: max(18px, env(safe-area-inset-top, 18px)) max(18px, env(safe-area-inset-right, 18px))
      max(18px, env(safe-area-inset-bottom, 18px)) max(18px, env(safe-area-inset-left, 18px));
    box-sizing: border-box;
    background: color-mix(in srgb, var(--bg, #050505) 88%, #000);
    backdrop-filter: blur(26px) saturate(140%);
    -webkit-backdrop-filter: blur(26px) saturate(140%);
    color: var(--text, #f2f2ee);
    font-family: var(--font-body, -apple-system, BlinkMacSystemFont, "Segoe UI Variable", system-ui, sans-serif);
  }

  .ws-topbar {
    position: fixed;
    top: calc(14px + env(safe-area-inset-top, 0px));
    left: 0;
    right: 0;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 18px;
    pointer-events: none;
  }

  .ws-badge {
    padding: 7px 12px;
    border-radius: 999px;
    border: 1px solid var(--chrome-border, rgba(255, 255, 255, 0.14));
    background: var(--glass-chrome, rgba(24, 24, 24, 0.72));
    font-size: 12px;
    font-weight: 650;
    letter-spacing: 0.01em;
    backdrop-filter: blur(18px);
    pointer-events: auto;
  }

  .ws-close {
    width: 38px;
    height: 38px;
    border-radius: 50%;
    border: 1px solid var(--chrome-border, rgba(255, 255, 255, 0.14));
    background: var(--glass-chrome, rgba(24, 24, 24, 0.72));
    color: var(--text, #f2f2ee);
    font-size: 16px;
    cursor: pointer;
    pointer-events: auto;
    backdrop-filter: blur(18px);
  }

  .ws-frame {
    display: grid;
    place-items: center;
    width: min(100%, 720px);
    max-height: calc(100vh - 190px);
    min-height: 0;
  }

  .ws-canvas {
    position: relative;
    width: min(100%, calc((100vh - 190px) * var(--ws-ratio)));
    aspect-ratio: var(--ws-ratio);
    max-height: calc(100vh - 190px);
    overflow: hidden;
    border-radius: 26px;
    isolation: isolate;
    box-shadow: 0 32px 90px -32px rgba(0, 0, 0, 0.85), inset 0 0 0 1px rgba(255, 255, 255, 0.12);
    background: radial-gradient(120% 120% at 20% 0%, #2a2d4a 0%, #0c0e19 58%, #04050a 100%);
    color: #f4f7ff;
  }

  .ws-canvas[data-bg="duo"] {
    background: linear-gradient(150deg, #06112d 0%, #0b93c8 48%, #f2fbff 52%, #081020 100%);
  }
  .ws-canvas[data-bg="print"] {
    background: #f1e8d4;
    color: #17130d;
  }
  .ws-canvas[data-bg="engraving"] {
    background: repeating-linear-gradient(115deg, #160f0c 0 3px, #2a1d16 3px 6px);
  }
  .ws-canvas[data-bg="dusk"] {
    background: linear-gradient(180deg, #17142b 0%, #49315d 55%, #c08574 100%);
  }
  .ws-canvas[data-bg="ascii"] {
    background: #050805;
    color: #9effb0;
  }
  .ws-canvas[data-bg="glass"] {
    background: linear-gradient(180deg, #1c2838 0%, #536b83 55%, #b9c9d5 100%);
  }
  .ws-canvas[data-bg="still"] {
    background: #121214;
  }
  .ws-canvas[data-bg="night"] {
    background: radial-gradient(90% 90% at 50% 20%, #283452 0%, #0b101f 62%, #03050b 100%);
  }

  .ws-cover {
    position: absolute;
    inset: -12%;
    background-size: cover;
    background-position: center;
    filter: blur(32px) saturate(1.25);
    opacity: 0.5;
    z-index: -2;
  }

  .ws-tone {
    position: absolute;
    inset: 0;
    z-index: -1;
    background: radial-gradient(80% 70% at 50% 38%, transparent 0%, rgba(0, 0, 0, 0.54) 100%);
  }

  .ws-canvas[data-bg="print"] .ws-tone {
    background: radial-gradient(80% 70% at 50% 38%, transparent 0%, rgba(23, 19, 13, 0.18) 100%);
  }

  .ws-atmo {
    position: absolute;
    inset: 0;
    pointer-events: none;
    opacity: 0.7;
  }

  .ws-canvas[data-atmo~="rain"] .ws-atmo {
    background-image: repeating-linear-gradient(102deg, transparent 0 18px, rgba(255, 255, 255, 0.2) 18px 19px, transparent 19px 42px);
    background-size: 160px 160px;
    animation: ws-drift 2.8s linear infinite;
  }

  .ws-canvas[data-atmo~="snow"] .ws-atmo {
    background-image: radial-gradient(circle, rgba(255, 255, 255, 0.85) 1.2px, transparent 1.6px);
    background-size: 52px 52px;
    animation: ws-drift 12s linear infinite;
  }

  .ws-canvas[data-atmo~="dust"] .ws-atmo {
    background-image: radial-gradient(circle, rgba(255, 255, 255, 0.35) 1px, transparent 1.4px);
    background-size: 72px 64px;
    animation: ws-drift 18s linear infinite;
  }

  .ws-canvas[data-atmo~="film"] .ws-atmo {
    background: repeating-linear-gradient(0deg, transparent 0 3px, rgba(255, 255, 255, 0.04) 3px 4px);
    mix-blend-mode: screen;
  }

  .ws-canvas[data-atmo~="streak"] .ws-atmo {
    background: linear-gradient(110deg, transparent 30%, rgba(255, 220, 180, 0.16) 48%, transparent 62%);
    animation: ws-streak 5s ease-in-out infinite alternate;
  }

  .ws-disc {
    position: absolute;
    top: 50%;
    left: 50%;
    width: 46%;
    aspect-ratio: 1;
    transform: translate(-50%, -50%);
    border-radius: 50%;
    background-size: cover;
    background-position: center;
    box-shadow: 0 0 0 12px rgba(0, 0, 0, 0.28), 0 24px 60px rgba(0, 0, 0, 0.55);
    animation: ws-spin 16s linear infinite;
  }

  .ws-emblem {
    position: absolute;
    top: 50%;
    left: 50%;
    width: 44%;
    aspect-ratio: 1;
    transform: translate(-50%, -50%);
    border-radius: 28% 72% 42% 58% / 48% 38% 62% 52%;
    border: 2px solid rgba(255, 236, 205, 0.65);
    box-shadow: 0 0 0 18px rgba(255, 236, 205, 0.08), inset 0 0 36px rgba(255, 236, 205, 0.25);
    animation: ws-float 5s ease-in-out infinite alternate;
  }

  .ws-words {
    position: absolute;
    inset: auto 8% 12%;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    text-align: center;
    text-wrap: balance;
    z-index: 1;
  }

  .ws-words small {
    font-size: clamp(11px, 1.6vw, 15px);
    letter-spacing: 0.08em;
    text-transform: uppercase;
    opacity: 0.78;
  }

  .ws-word {
    font-size: clamp(24px, 5.2vw, 58px);
    line-height: 0.98;
    font-weight: 800;
    letter-spacing: -0.045em;
    animation: ws-pop 1.8s ease-in-out infinite alternate;
  }

  .ws-words[data-style="poster"] .ws-word {
    font-family: Georgia, "Times New Roman", serif;
    letter-spacing: -0.02em;
  }

  .ws-words[data-style="caption"] .ws-word,
  .ws-words[data-style="whisper"] .ws-word {
    font-weight: 500;
    letter-spacing: 0.02em;
  }

  .ws-words[data-style="kinetic"] .ws-word {
    text-transform: uppercase;
    text-shadow: 0 4px 0 rgba(0, 0, 0, 0.35);
  }

  .ws-credit {
    position: absolute;
    right: 14px;
    bottom: 12px;
    padding: 4px 8px;
    border-radius: 999px;
    background: rgba(0, 0, 0, 0.42);
    color: #fff;
    font-size: 10px;
    font-weight: 600;
    letter-spacing: 0.04em;
    z-index: 2;
  }

  .ws-controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 10px 16px;
    width: min(100%, 720px);
  }

  .ws-meta {
    display: flex;
    flex-direction: column;
    min-width: 0;
    max-width: 46%;
  }

  .ws-meta strong,
  .ws-meta small {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .ws-meta strong {
    font-size: 14px;
    font-weight: 700;
  }

  .ws-meta small {
    font-size: 12px;
    color: var(--text-2, #a8a8a2);
  }

  .ws-transport {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .ws-transport button {
    width: 38px;
    height: 38px;
    border-radius: 50%;
    border: 1px solid var(--chrome-border, rgba(255, 255, 255, 0.14));
    background: var(--glass-chrome, rgba(24, 24, 24, 0.72));
    color: inherit;
    font-size: 14px;
    cursor: pointer;
  }

  .ws-transport .ws-play {
    width: 44px;
    height: 44px;
    background: var(--accent, #f2f2ee);
    color: var(--on-accent, #0a0a0a);
    border-color: transparent;
  }

  .ws-time {
    font-size: 12px;
    font-variant-numeric: tabular-nums;
    color: var(--text-2, #a8a8a2);
  }

  .ws-progress {
    flex: 1 0 100%;
    height: 5px;
    border-radius: 999px;
    background: var(--chrome-border, rgba(255, 255, 255, 0.14));
    overflow: hidden;
    cursor: pointer;
    touch-action: none;
  }

  .ws-progress span {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: var(--accent, #f2f2ee);
  }

  .ws-note {
    flex: 1 0 100%;
    text-align: center;
    font-size: 11px;
    color: var(--text-3, var(--text-2, #8c8c87));
  }

  @keyframes ws-drift {
    from { background-position: 0 0; }
    to { background-position: -80px 160px; }
  }

  @keyframes ws-streak {
    from { opacity: 0.35; transform: translateX(-4%); }
    to { opacity: 0.8; transform: translateX(4%); }
  }

  @keyframes ws-spin {
    to { transform: translate(-50%, -50%) rotate(360deg); }
  }

  @keyframes ws-float {
    from { transform: translate(-50%, -50%) rotate(-4deg) scale(0.97); }
    to { transform: translate(-50%, -50%) rotate(4deg) scale(1.03); }
  }

  @keyframes ws-pop {
    from { transform: translateY(0) scale(1); opacity: 0.86; }
    to { transform: translateY(-4px) scale(1.025); opacity: 1; }
  }

  @media (max-width: 640px) {
    .ws-layer {
      justify-content: flex-start;
      padding-top: calc(64px + env(safe-area-inset-top, 0px));
      gap: 10px;
    }
    .ws-frame,
    .ws-controls {
      width: 100%;
    }
    .ws-canvas {
      width: min(100%, calc((100vh - 230px) * var(--ws-ratio)));
      max-height: calc(100vh - 230px);
      border-radius: 20px;
    }
    .ws-meta {
      max-width: 100%;
      flex: 1 0 100%;
      align-items: center;
      text-align: center;
    }
    .ws-word {
      font-size: clamp(22px, 9vw, 46px);
    }
    .ws-topbar {
      padding: 0 12px;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .ws-atmo,
    .ws-disc,
    .ws-emblem,
    .ws-word {
      animation: none;
    }
  }
</style>
