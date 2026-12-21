<script lang="ts">
  import { clamp, formatTime } from "./themes.ts";

  let {
    positionMs = 0,
    durationMs = 0,
    playing = false,
    variant = "line",
    showThumbs = false,
    showTimes = false,
    endTimestamp = "END_TIME",
    reducedMotion = false,
    onSeek,
    onScrubStart,
    onScrubEnd,
    class: className = "",
  }: {
    positionMs?: number;
    durationMs?: number;
    playing?: boolean;
    variant?: "line" | "split" | "thick" | "thin" | "radius" | "notch";
    showThumbs?: boolean;
    showTimes?: boolean;
    endTimestamp?: "END_TIME" | "TIME_LEFT";
    reducedMotion?: boolean;
    onSeek?: (positionMs: number) => void;
    onScrubStart?: () => void;
    onScrubEnd?: () => void;
    class?: string;
  } = $props();

  let trackEl = $state<HTMLDivElement | null>(null);
  let dragging = $state(false);
  let dragMs = $state(0);
  const duration = $derived(Math.max(1, durationMs || 0));
  const liveMs = $derived(dragging ? dragMs : positionMs);
  const progress = $derived(clamp(liveMs / duration, 0, 1));
  const remaining = $derived(Math.max(0, (durationMs || 0) - liveMs));

  function fromEvent(event: PointerEvent): number {
    const el = trackEl;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const ratio = clamp((event.clientX - rect.left) / Math.max(1, rect.width), 0, 1);
    return ratio * (durationMs || 0);
  }

  function onPointerDown(event: PointerEvent) {
    if (!durationMs || !onSeek) return;
    dragging = true;
    dragMs = fromEvent(event);
    (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
    onScrubStart?.();
  }

  function onPointerMove(event: PointerEvent) {
    if (!dragging) return;
    dragMs = fromEvent(event);
  }

  function onPointerUp(event: PointerEvent) {
    if (!dragging) return;
    const value = fromEvent(event);
    dragging = false;
    (event.currentTarget as HTMLElement).releasePointerCapture?.(event.pointerId);
    onSeek?.(Math.max(0, Math.round(value)));
    onScrubEnd?.();
  }
</script>

<div class={`mochy-progress mochy-progress--${variant} ${className}`} class:mochy-progress--playing={playing}>
  {#if showTimes}
    <div class="mochy-progress__time-row">
      <span>{formatTime(liveMs)}</span>
      <span>{endTimestamp === "TIME_LEFT" ? `-${formatTime(remaining)}` : formatTime(durationMs || 0)}</span>
    </div>
  {/if}
  <div
    class="mochy-progress__track"
    bind:this={trackEl}
    role="slider"
    tabindex="0"
    aria-label="Seek"
    aria-valuemin="0"
    aria-valuemax={durationMs || 0}
    aria-valuenow={Math.round(liveMs)}
    onpointerdown={onPointerDown}
    onpointermove={onPointerMove}
    onpointerup={onPointerUp}
    onpointercancel={onPointerUp}
    onkeydown={(event) => {
      if (!onSeek) return;
      const step = event.shiftKey ? 15000 : 5000;
      if (event.key === "ArrowRight") {
        event.preventDefault();
        onSeek(Math.min(durationMs || 0, positionMs + step));
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        onSeek(Math.max(0, positionMs - step));
      }
    }}
  >
    <div class="mochy-progress__rail">
      <div class="mochy-progress__fill" style:width={`${progress * 100}%`}></div>
      {#if showThumbs}
        <div class="mochy-progress__thumb" style:left={`${progress * 100}%`}></div>
      {/if}
    </div>
  </div>
</div>
