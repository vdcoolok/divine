<script lang="ts">
  import type { ArchiveTuneSliderStyle } from "./index.ts";

  let {
    valueMs = 0,
    durationMs = 0,
    isPlaying = false,
    sliderStyle = "Standard",
    activeColor = "#ffffff",
    inactiveColor = "rgba(255,255,255,0.24)",
    thumbColor = "",
    showTimes = false,
    showRemaining = false,
    compact = false,
    disabled = false,
    onScrub,
    onCommit,
  }: {
    valueMs?: number;
    durationMs?: number;
    isPlaying?: boolean;
    sliderStyle?: ArchiveTuneSliderStyle;
    activeColor?: string;
    inactiveColor?: string;
    thumbColor?: string;
    showTimes?: boolean;
    showRemaining?: boolean;
    compact?: boolean;
    disabled?: boolean;
    onScrub?: (ms: number) => void;
    onCommit?: (ms: number) => void;
  } = $props();

  let el: HTMLDivElement | undefined = $state();
  let dragging = $state(false);
  let scratch = $state<number | null>(null);

  const DURATION = $derived(durationMs > 0 ? durationMs : 0);
  const SHOWN = $derived(scratch ?? valueMs);
  const FRACTION = $derived(DURATION > 0 ? Math.max(0, Math.min(1, SHOWN / DURATION)) : 0);
  const THUMB = $derived(thumbColor || activeColor);
  const CAN_DRAG = $derived(!disabled && DURATION > 0);

  function formatTime(ms: number): string {
    if (!Number.isFinite(ms) || ms < 0) return "0:00";
    const total = Math.floor(ms / 1000);
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
  }

  function fractionAt(event: PointerEvent): number {
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    return Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
  }

  function down(event: PointerEvent) {
    if (!CAN_DRAG || event.button > 0) return;
    dragging = true;
    (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
    const ms = fractionAt(event) * DURATION;
    scratch = ms;
    onScrub?.(ms);
  }

  function move(event: PointerEvent) {
    if (!dragging || !CAN_DRAG) return;
    const ms = fractionAt(event) * DURATION;
    scratch = ms;
    onScrub?.(ms);
  }

  function up(event: PointerEvent) {
    if (!dragging) return;
    dragging = false;
    (event.currentTarget as HTMLElement).releasePointerCapture?.(event.pointerId);
    const ms = fractionAt(event) * DURATION;
    scratch = null;
    onCommit?.(ms);
  }

  function key(event: KeyboardEvent) {
    if (!CAN_DRAG) return;
    const step = event.shiftKey ? 15000 : 5000;
    if (event.key === "ArrowRight" || event.key === "ArrowUp") {
      event.preventDefault();
      onCommit?.(Math.min(DURATION, valueMs + step));
    } else if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
      event.preventDefault();
      onCommit?.(Math.max(0, valueMs - step));
    } else if (event.key === "Home") {
      event.preventDefault();
      onCommit?.(0);
    } else if (event.key === "End") {
      event.preventDefault();
      onCommit?.(DURATION);
    }
  }

  const pct = $derived(`${(FRACTION * 100).toFixed(2)}%`);
</script>

<div class="at-slider-root" class:at-slider-compact={compact} style={`--at-sl-color:${activeColor};--at-sl-track:${inactiveColor};--at-sl-thumb:${THUMB};--at-sl-pct:${pct};`}>
  {#if showTimes}
    <div class="at-slider-time at-slider-time-left">
      {formatTime(SHOWN)}
      {#if !showRemaining}<span class="at-slider-dur"> / {formatTime(DURATION)}</span>{/if}
    </div>
  {/if}
  <div
    class="at-slider at-slider-{sliderStyle.toLowerCase()}"
    class:at-slider-dragging={dragging}
    class:at-slider-playing={isPlaying}
    class:at-slider-disabled={!CAN_DRAG}
    bind:this={el}
    role="slider"
    tabindex={CAN_DRAG ? 0 : -1}
    aria-label="Seek"
    aria-valuemin="0"
    aria-valuemax={DURATION}
    aria-valuenow={Math.round(SHOWN)}
    aria-disabled={!CAN_DRAG}
    onpointerdown={down}
    onpointermove={move}
    onpointerup={up}
    onpointercancel={up}
    onkeydown={key}
  >
    {#if sliderStyle === "Wavy"}
      <svg class="at-slider-wave" viewBox="0 0 100 20" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <clipPath id="at-wave-clip">
            <rect x="0" y="0" width={FRACTION * 100} height="20" />
          </clipPath>
        </defs>
        <path class="at-wave-path at-wave-base" d="M0 10 Q 3.125 3, 6.25 10 T 12.5 10 T 18.75 10 T 25 10 T 31.25 10 T 37.5 10 T 43.75 10 T 50 10 T 56.25 10 T 62.5 10 T 68.75 10 T 75 10 T 81.25 10 T 87.5 10 T 93.75 10 T 100 10" />
        <path class="at-wave-path at-wave-active" clip-path="url(#at-wave-clip)" d="M0 10 Q 3.125 3, 6.25 10 T 12.5 10 T 18.75 10 T 25 10 T 31.25 10 T 37.5 10 T 43.75 10 T 50 10 T 56.25 10 T 62.5 10 T 68.75 10 T 75 10 T 81.25 10 T 87.5 10 T 93.75 10 T 100 10" />
      </svg>
      <span class="at-wave-thumb" style={`left:${pct}`}></span>
    {:else if sliderStyle === "Circular"}
      <div class="at-slider-track">
        <div class="at-slider-fill" style={`width:${pct}`}></div>
      </div>
      <span class="at-slider-thumb" style={`left:${pct}`}></span>
    {:else}
      <div class="at-slider-track">
        <div class="at-slider-fill" style={`width:${pct}`}></div>
      </div>
      {#if sliderStyle !== "Simple"}
        <span class="at-slider-thumb" style={`left:${pct}`}></span>
      {/if}
    {/if}
  </div>
  {#if showTimes}
    <div class="at-slider-time at-slider-time-right">
      {#if showRemaining}
        -{formatTime(Math.max(0, DURATION - SHOWN))}
      {:else}
        {formatTime(DURATION)}
      {/if}
    </div>
  {/if}
</div>
