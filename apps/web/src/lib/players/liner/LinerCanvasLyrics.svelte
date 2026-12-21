<script lang="ts">
  import { onDestroy } from "svelte";
  import {
    LyricsCanvasRenderer,
    type LyricsClock,
  } from "./canvasEngine.ts";
  import { normalizeLinerLyrics, type LyricCursor } from "./lyrics.ts";
  import type { LinerLyricsInput } from "./types.ts";

  let {
    lyrics = null,
    positionMs = 0,
    playing = false,
    offsetMs = 0,
    fogEnabled = true,
    class: className = "",
    onSeekLine,
    onEdges,
  }: {
    lyrics?: LinerLyricsInput | null;
    positionMs?: number;
    playing?: boolean;
    offsetMs?: number;
    fogEnabled?: boolean;
    class?: string;
    onSeekLine?: (lineStartMs: number) => void;
    onEdges?: (atTop: boolean, atBottom: boolean) => void;
  } = $props();

  let hostEl = $state<HTMLDivElement | null>(null);
  let mainCanvas = $state<HTMLCanvasElement | null>(null);
  let liveCanvas = $state<HTMLCanvasElement | null>(null);
  let renderer: LyricsCanvasRenderer | null = null;
  let freeTimer: number | null = null;
  let atTop = $state(true);
  let atBottom = $state(false);

  const clock: LyricsClock = { timeMs: () => 0, playing: () => false };

  $effect(() => {
    if (!hostEl || !mainCanvas || !liveCanvas) return;
    const host = hostEl;
    const main = mainCanvas;
    const live = liveCanvas;
    let r: LyricsCanvasRenderer;
    try {
      r = new LyricsCanvasRenderer(
        main,
        live,
        { timeMs: () => clock.timeMs(), playing: () => clock.playing() },
        (top, bottom) => {
          atTop = top;
          atBottom = bottom;
          onEdges?.(top, bottom);
        },
      );
    } catch {
      return;
    }
    renderer = r;
    const applySize = () => {
      const rect = host.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      r.resize(rect.width, rect.height, window.devicePixelRatio || 1);
    };
    const observer = new ResizeObserver(applySize);
    observer.observe(host);
    applySize();
    return () => {
      observer.disconnect();
      r.dispose();
      if (renderer === r) renderer = null;
    };
  });

  $effect(() => {
    if (!renderer) return;
    clock.timeMs = positionMs + offsetMs;
    clock.playing = playing;
    renderer.invalidate();
  });

  $effect(() => {
    if (!renderer) return;
    renderer.setLyrics(normalizeLinerLyrics(lyrics));
  });

  $effect(() => {
    renderer?.setFogEnabled(fogEnabled);
  });

  onDestroy(() => {
    if (freeTimer !== null) window.clearTimeout(freeTimer);
  });

  function followAgain() {
    if (freeTimer !== null) {
      window.clearTimeout(freeTimer);
      freeTimer = null;
    }
    renderer?.follow();
  }

  function handleWheel(event: WheelEvent) {
    event.preventDefault();
    if (!renderer) return;
    const scale = event.deltaMode === 1 ? 40 : 1;
    renderer.wheel(event.deltaY * scale);
    if (freeTimer !== null) window.clearTimeout(freeTimer);
    freeTimer = window.setTimeout(followAgain, 6000);
  }

  function lineStartAt(clientY: number): number | null {
    if (!mainCanvas || !renderer) return null;
    const rect = mainCanvas.getBoundingClientRect();
    return renderer.lineStartAt(clientY - rect.top);
  }

  function handleClick(event: MouseEvent) {
    const start = lineStartAt(event.clientY);
    if (start === null) return;
    onSeekLine?.(start);
    followAgain();
  }

  function handleMove(event: MouseEvent) {
    if (!mainCanvas) return;
    mainCanvas.style.cursor = lineStartAt(event.clientY) === null ? "default" : "pointer";
  }
</script>

<div class="liner-canvas-lyrics {className}" bind:this={hostEl}>
  <canvas
    bind:this={mainCanvas}
    class="liner-lyrics-canvas"
    aria-hidden="true"
    onwheel={handleWheel}
    onclick={handleClick}
    onmousemove={handleMove}
  ></canvas>
  <canvas bind:this={liveCanvas} class="liner-lyrics-live" aria-hidden="true"></canvas>
  <div
    aria-hidden="true"
    class="liner-lyrics-fog-top"
    class:liner-lyrics-fog--hidden={atTop}
  ></div>
  <div
    aria-hidden="true"
    class="liner-lyrics-fog-bottom"
    class:liner-lyrics-fog--hidden={atBottom}
  ></div>
</div>
