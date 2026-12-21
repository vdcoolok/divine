<script lang="ts">
  import { onDestroy } from "svelte";
  import { formatPlaybackTime } from "./themes.ts";

  // Port of Liner's TimelineSlider: sizes xs/sm/md/lg, hover/drag active scale
  // (spring 400/30/0.8 approximated in CSS), 600ms ease-out fill slide while
  // playing, snapped whole-second display unless dragging, pointer capture
  // with window move/up/cancel, keyboard +/-5s / Home / End, optional times.
  const SIZES = {
    xs: { container: 16, track: 4, scale: 1.5 },
    sm: { container: 20, track: 5, scale: 1.4 },
    md: { container: 24, track: 6, scale: 1.35 },
    lg: { container: 28, track: 7, scale: 1.3 },
  } as const;

  let {
    positionMs = 0,
    durationMs = 0,
    onSeek,
    onScrub,
    className = "",
    trackClassName = "",
    fillClassName = "",
    size = "md",
    trackBg,
    trackActiveBg,
    fillColor,
    showTime = false,
    label = "Seek",
  }: {
    positionMs?: number;
    durationMs?: number;
    onSeek?: (positionMs: number) => void;
    onScrub?: (positionMs: number) => void;
    className?: string;
    trackClassName?: string;
    fillClassName?: string;
    size?: keyof typeof SIZES;
    trackBg?: string;
    trackActiveBg?: string;
    fillColor?: string;
    showTime?: boolean;
    label?: string;
  } = $props();

  let hovered = $state(false);
  let dragging = $state(false);
  let scrubPosition = $state<number | null>(null);
  let trackEl = $state<HTMLDivElement | null>(null);
  let cleanupWindow: (() => void) | null = null;

  const dims = $derived(SIZES[size] ?? SIZES.md);
  const duration = $derived(Math.max(0, durationMs));
  const currentPosition = $derived(
    dragging && scrubPosition !== null
      ? scrubPosition
      : Math.min(Math.max(0, positionMs), duration || Infinity),
  );
  const shownPosition = $derived(
    dragging ? currentPosition : Math.floor(currentPosition / 1000) * 1000,
  );
  const progress = $derived(
    duration > 0 ? Math.min(1, Math.max(0, shownPosition / duration)) : 0,
  );
  const percentage = $derived(progress * 100);
  const active = $derived(hovered || dragging);
  const trackColor = $derived(
    active ? trackActiveBg ?? "rgba(255, 255, 255, 0.30)" : trackBg ?? "rgba(255, 255, 255, 0.16)",
  );

  function positionFromX(clientX: number): number {
    const rect = trackEl?.getBoundingClientRect();
    if (!rect || rect.width === 0) return currentPosition;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return ratio * duration;
  }

  function stopWindowListeners() {
    cleanupWindow?.();
    cleanupWindow = null;
  }

  function handlePointerDown(event: PointerEvent) {
    event.stopPropagation();
    event.preventDefault();
    const target = event.currentTarget as HTMLElement | null;
    dragging = true;
    try {
      target?.setPointerCapture?.(event.pointerId);
    } catch {
      /* pointer capture can fail on synthetic events */
    }
    const targetPos = positionFromX(event.clientX);
    scrubPosition = targetPos;
    onScrub?.(targetPos);

    const move = (ev: PointerEvent) => {
      const pos = positionFromX(ev.clientX);
      scrubPosition = pos;
      onScrub?.(pos);
    };
    const up = (ev: PointerEvent) => {
      const finalPos = positionFromX(ev.clientX);
      dragging = false;
      scrubPosition = null;
      try {
        target?.releasePointerCapture?.(ev.pointerId);
      } catch {
        /* ignore */
      }
      stopWindowListeners();
      onSeek?.(finalPos);
    };
    stopWindowListeners();
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    cleanupWindow = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
  }

  function handleKeyDown(event: KeyboardEvent) {
    if (duration <= 0) return;
    const step = 5000;
    if (event.key === "ArrowRight") {
      event.preventDefault();
      onSeek?.(Math.min(duration, currentPosition + step));
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      onSeek?.(Math.max(0, currentPosition - step));
    } else if (event.key === "Home") {
      event.preventDefault();
      onSeek?.(0);
    } else if (event.key === "End") {
      event.preventDefault();
      onSeek?.(duration);
    }
  }

  onDestroy(stopWindowListeners);
</script>

<div
  class="liner-slider {className}"
  style={`height:${dims.container}px`}
  onmouseenter={() => (hovered = true)}
  onmouseleave={() => (hovered = false)}
>
  {#if showTime}
    <span class="liner-slider__time liner-slider__time--start">
      {formatPlaybackTime(currentPosition)}
    </span>
  {/if}

  <div
    class="liner-slider__hit"
    role="slider"
    aria-label={label}
    aria-valuemin={0}
    aria-valuemax={duration}
    aria-valuenow={currentPosition}
    tabindex="0"
    onkeydown={handleKeyDown}
    onpointerdown={handlePointerDown}
  >
    <div
      bind:this={trackEl}
      class="liner-slider__track {trackClassName}"
      style={`height:${dims.track}px;transform:scaleY(${active ? dims.scale : 1});background-color:${trackColor}`}
    >
      <div
        class="liner-slider__fill {fillClassName}"
        style={`transform:translateX(${percentage - 100}%);transition-duration:${dragging ? "0ms" : "600ms"};${fillColor ? `background-color:${fillColor};` : ""}`}
      ></div>
    </div>
  </div>

  {#if showTime}
    <span class="liner-slider__time liner-slider__time--end">
      {formatPlaybackTime(duration)}
    </span>
  {/if}
</div>
