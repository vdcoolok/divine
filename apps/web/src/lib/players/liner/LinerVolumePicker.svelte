<script lang="ts">
  import { onDestroy } from "svelte";
  import LinerIcon from "./LinerIcon.svelte";
  import { toVolumeGain, toVolumeLevel } from "./themes.ts";

  // Port of VolumePicker: perceptual slider level via toVolumeLevel(gain),
  // horizontal (sm/md/lg heights 24/28/32, tracks 6/7/8) and vertical (72px
  // rail, 6px wide, scaleX 1.25), 400/30/0.8 hover/drag pop, wheel +/-0.04,
  // keys +/-0.05 + Home/End, mute toggle restoring the last nonzero level
  // (default 0.7).
  const SIZES = {
    sm: { container: 24, track: 6, scale: 1.35 },
    md: { container: 28, track: 7, scale: 1.3 },
    lg: { container: 32, track: 8, scale: 1.3 },
  } as const;

  let {
    value = 1,
    orientation = "horizontal",
    size = "md",
    showIcon = true,
    showValue = false,
    className = "",
    trackClassName = "",
    fillClassName = "",
    iconClassName = "",
    iconSize,
    valueClassName = "",
    trackBg,
    trackActiveBg,
    fillColor,
    label = "Volume",
    onVolumeChange,
    onDraggingChange,
  }: {
    /** linear playback gain 0..1 */
    value?: number;
    orientation?: "horizontal" | "vertical";
    size?: keyof typeof SIZES;
    showIcon?: boolean;
    showValue?: boolean;
    className?: string;
    trackClassName?: string;
    fillClassName?: string;
    iconClassName?: string;
    iconSize?: number;
    valueClassName?: string;
    trackBg?: string;
    trackActiveBg?: string;
    fillColor?: string;
    label?: string;
    onVolumeChange?: (gain: number) => void;
    onDraggingChange?: (isDragging: boolean) => void;
  } = $props();

  const isVertical = $derived(orientation === "vertical");
  const dims = $derived(SIZES[size] ?? SIZES.md);
  const iconSizes = $derived(iconSize ?? (size === "sm" ? 16 : size === "md" ? 18 : 20));
  const volumeLevel = $derived(toVolumeLevel(value));

  let hovered = $state(false);
  let dragging = $state(false);
  let dragLevel = $state<number | null>(null);
  let trackEl = $state<HTMLDivElement | null>(null);
  let lastNonZero = 0.7;
  let cleanupWindow: (() => void) | null = null;

  const currentLevel = $derived(
    dragging && dragLevel !== null ? dragLevel : volumeLevel,
  );
  const percentage = $derived(Math.round(currentLevel * 100));
  const active = $derived(hovered || dragging);

  $effect(() => {
    onDraggingChange?.(dragging);
  });

  function levelFromPointer(clientX: number, clientY: number): number {
    const rect = trackEl?.getBoundingClientRect();
    if (!rect) return currentLevel;
    if (isVertical) {
      if (rect.height === 0) return currentLevel;
      return Math.min(1, Math.max(0, (rect.bottom - clientY) / rect.height));
    }
    if (rect.width === 0) return currentLevel;
    return Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
  }

  function updateVolume(level: number) {
    const clamped = Math.min(1, Math.max(0, level));
    if (clamped > 0) lastNonZero = clamped;
    onVolumeChange?.(toVolumeGain(clamped));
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
      /* ignore */
    }
    const nextLevel = levelFromPointer(event.clientX, event.clientY);
    dragLevel = nextLevel;
    updateVolume(nextLevel);

    const move = (ev: PointerEvent) => {
      const level = levelFromPointer(ev.clientX, ev.clientY);
      dragLevel = level;
      updateVolume(level);
    };
    const up = (ev: PointerEvent) => {
      dragging = false;
      dragLevel = null;
      try {
        target?.releasePointerCapture?.(ev.pointerId);
      } catch {
        /* ignore */
      }
      stopWindowListeners();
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

  function handleWheel(event: WheelEvent) {
    event.stopPropagation();
    event.preventDefault();
    const delta = event.deltaY < 0 ? 0.04 : -0.04;
    updateVolume(currentLevel + delta);
  }

  function handleKeyDown(event: KeyboardEvent) {
    if (event.key === "ArrowRight" || event.key === "ArrowUp") {
      event.preventDefault();
      updateVolume(currentLevel + 0.05);
    } else if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
      event.preventDefault();
      updateVolume(currentLevel - 0.05);
    } else if (event.key === "Home") {
      event.preventDefault();
      updateVolume(0);
    } else if (event.key === "End") {
      event.preventDefault();
      updateVolume(1);
    }
  }

  function toggleMute() {
    if (volumeLevel > 0) {
      lastNonZero = volumeLevel;
      updateVolume(0);
    } else {
      updateVolume(lastNonZero || 0.7);
    }
  }

  const iconName = $derived(
    percentage === 0 ? "volumeMute" : percentage < 40 ? "volumeLow" : "volumeHigh",
  );
  const muteLabel = $derived(volumeLevel === 0 ? "Unmute" : "Mute");

  onDestroy(stopWindowListeners);
</script>

{#if isVertical}
  <div
    class="liner-volume liner-volume--vertical {className}"
    role="group"
    aria-label={label}
    onwheel={handleWheel}
    onmouseenter={() => (hovered = true)}
    onmouseleave={() => (hovered = false)}
  >
    {#if showValue}
      <span class="liner-volume__value liner-volume__value--vertical {valueClassName}">
        {percentage}%
      </span>
    {/if}

    <div
      class="liner-volume__rail-v"
      role="slider"
      aria-label={label}
      aria-orientation="vertical"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percentage}
      tabindex="0"
      onkeydown={handleKeyDown}
      onpointerdown={handlePointerDown}
    >
      <div
        bind:this={trackEl}
        class="liner-volume__track-v {trackClassName}"
        style={`transform:scaleX(${active ? 1.25 : 1});background-color:${trackBg ? (active ? trackActiveBg || trackBg : trackBg) : active ? "rgba(255, 255, 255, 0.22)" : "rgba(255, 255, 255, 0.18)"}`}
      >
        <div
          class="liner-volume__fill-v {fillClassName}"
          style={`height:${percentage}%;${fillColor ? `background-color:${fillColor};` : ""}`}
        ></div>
      </div>
    </div>

    {#if showIcon}
      <button
        type="button"
        class="liner-volume__mute liner-volume__mute--vertical {iconClassName}"
        aria-label={muteLabel}
        onclick={toggleMute}
      >
        <span class="liner-volume__mute-pop">
          <LinerIcon name={iconName} size={15} />
        </span>
      </button>
    {/if}
  </div>
{:else}
  <div
    class="liner-volume liner-volume--horizontal {className}"
    style={`height:${dims.container}px`}
    role="group"
    aria-label={label}
    onwheel={handleWheel}
    onmouseenter={() => (hovered = true)}
    onmouseleave={() => (hovered = false)}
  >
    {#if showIcon}
      <button
        type="button"
        class="liner-volume__mute {iconClassName}"
        aria-label={muteLabel}
        onclick={toggleMute}
      >
        <span class="liner-volume__mute-pop">
          <LinerIcon name={iconName} size={iconSizes} />
        </span>
      </button>
    {/if}

    <div
      class="liner-volume__rail"
      role="slider"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percentage}
      tabindex="0"
      onkeydown={handleKeyDown}
      onpointerdown={handlePointerDown}
    >
      <div
        bind:this={trackEl}
        class="liner-volume__track {trackClassName}"
        style={`height:${dims.track}px;transform:scaleY(${active ? dims.scale : 1});background-color:${trackBg ? (active ? trackActiveBg || trackBg : trackBg) : active ? "rgba(255, 255, 255, 0.28)" : "rgba(255, 255, 255, 0.18)"}`}
      >
        <div
          class="liner-volume__fill {fillClassName}"
          style={`width:${percentage}%;transition-duration:${dragging ? "0ms" : "100ms"};${fillColor ? `background-color:${fillColor};` : ""}`}
        ></div>
      </div>
    </div>

    {#if showValue}
      <span class="liner-volume__value {valueClassName}">{percentage}%</span>
    {/if}
  </div>
{/if}
