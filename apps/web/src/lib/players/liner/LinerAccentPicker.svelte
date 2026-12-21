<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import { hexToHsv, hsvToHex, type Hsv } from "./color.ts";
  import { accentTones } from "./themes.ts";
  import {
    ACCENT_COLORS,
    MONO_ACCENT,
    isCustomAccent,
    type AccentColor,
  } from "./themes.ts";

  // Port of AccentPicker.tsx + ColorField.tsx: 22px swatches, 10px gap,
  // 4px ring pad, 2px ring drawn in one SVG with 200ms ring slide
  // cubic-bezier(0.32,0.72,0,1), 30px row height, mono + 8 presets + 1 custom
  // slot, FIRST_CUSTOM #FF7A59, 72-slice hue wheel, 216px fixed popover with
  // 160ms (0.32,0.72,0,1) scale/y reveal, HSV field 116px tall with 18px knob,
  // arrow keys (shift 20deg / 0.1, plain 6deg / 0.02).
  const SIZE = 22;
  const GAP = 10;
  const RING_PAD = 4;
  const RING_WIDTH = 2;
  const SLIDE_MS = 200;
  const HEIGHT = SIZE + RING_PAD * 2;
  const PRESETS: readonly AccentColor[] = [MONO_ACCENT, ...ACCENT_COLORS];
  const SLOTS = PRESETS.length + 1;
  const WIDTH = SLOTS * (SIZE + GAP) - GAP + RING_PAD * 2;
  const FIRST_CUSTOM = "#FF7A59";
  const POPOVER_WIDTH = 216;
  const WHEEL_STOPS = [
    [255, 95, 95],
    [255, 212, 95],
    [124, 255, 107],
    [95, 240, 255],
    [107, 123, 255],
    [255, 95, 225],
    [255, 95, 95],
  ];
  const WHEEL_SLICES = 72;
  const WHEEL_RADIUS = SIZE / 2 - 0.3;

  function wheelColor(turn: number): string {
    const at = turn * (WHEEL_STOPS.length - 1);
    const from = Math.min(Math.floor(at), WHEEL_STOPS.length - 2);
    const mix = at - from;
    const channels = WHEEL_STOPS[from]!.map((value, i) =>
      Math.round(value + (WHEEL_STOPS[from + 1]![i]! - value) * mix),
    );
    return `rgb(${channels.join(",")})`;
  }

  const WHEEL = Array.from({ length: WHEEL_SLICES }, (_, i) => {
    const point = (turn: number) => {
      const angle = turn * Math.PI * 2;
      return [Math.sin(angle) * WHEEL_RADIUS, -Math.cos(angle) * WHEEL_RADIUS];
    };
    const [x0, y0] = point(i / WHEEL_SLICES);
    const [x1, y1] = point((i + 1) / WHEEL_SLICES);
    return {
      d: `M0 0L${x0} ${y0}A${WHEEL_RADIUS} ${WHEEL_RADIUS} 0 0 1 ${x1} ${y1}Z`,
      fill: wheelColor((i + 0.5) / WHEEL_SLICES),
    };
  });

  const centerOf = (index: number) => RING_PAD + SIZE / 2 + index * (SIZE + GAP);

  let {
    value = "mono",
    dark = true,
    label = "Accent color",
    onChange,
  }: {
    value?: AccentColor;
    dark?: boolean;
    label?: string;
    onChange?: (color: AccentColor) => void;
  } = $props();

  let shown = $state<AccentColor>(value);
  let canTransition = $state(false);
  let open = $state(false);
  let anchor = $state<{ right: number; top: number } | null>(null);
  let lastCustom = $state(isCustomAccent(value) ? value : FIRST_CUSTOM);
  let rowEl = $state<HTMLDivElement | null>(null);
  let popoverEl = $state<HTMLDivElement | null>(null);
  let pendingTimer: number | null = null;
  let pendingCommit: (() => void) | null = null;

  $effect(() => {
    const next = value;
    shown = next;
    if (isCustomAccent(next)) lastCustom = next;
  });

  $effect(() => {
    if (!open || !rowEl) {
      anchor = null;
      return;
    }
    const rect = rowEl.getBoundingClientRect();
    anchor = {
      right: Math.max(8, window.innerWidth - rect.right - RING_PAD),
      top: rect.bottom + 10,
    };
  });

  function flushPending() {
    if (pendingTimer !== null) window.clearTimeout(pendingTimer);
    pendingTimer = null;
    const commit = pendingCommit;
    pendingCommit = null;
    commit?.();
  }

  const isCustom = $derived(isCustomAccent(shown));
  const index = $derived(
    isCustom ? SLOTS - 1 : Math.max(0, PRESETS.indexOf(shown)),
  );
  const ringColor = $derived(accentTones(shown, dark).fill);

  function pick(color: AccentColor) {
    open = false;
    canTransition = true;
    shown = color;
    flushPending();
    pendingCommit = () => onChange?.(color);
    pendingTimer = window.setTimeout(flushPending, SLIDE_MS);
  }

  function pickCustom() {
    if (open) {
      open = false;
      return;
    }
    if (!isCustom) pick(lastCustom);
    open = true;
  }

  function wheel(color: string) {
    flushPending();
    lastCustom = color;
    shown = color;
    onChange?.(color);
  }

  function onDocMouseDown(event: MouseEvent) {
    if (!open) return;
    const target = event.target as Node | null;
    if (popoverEl?.contains(target) || rowEl?.contains(target)) return;
    open = false;
  }

  function onDocKeyDown(event: KeyboardEvent) {
    if (open && event.key === "Escape") open = false;
  }

  onMount(() => {
    const id = requestAnimationFrame(() => (canTransition = true));
    window.addEventListener("mousedown", onDocMouseDown);
    window.addEventListener("keydown", onDocKeyDown);
    return () => {
      cancelAnimationFrame(id);
    };
  });

  onDestroy(() => {
    window.removeEventListener("mousedown", onDocMouseDown);
    window.removeEventListener("keydown", onDocKeyDown);
    flushPending();
  });

  // --- ColorField ---
  const KNOB = 18;
  const HUES =
    "linear-gradient(90deg, #ff0000, #ffff00, #00ff00, #00ffff, #0000ff, #ff00ff, #ff0000)";
  const FADE = "linear-gradient(180deg, rgba(255,255,255,0), #ffffff)";
  const KNOB_SHADOW = "0 0 0 3px #ffffff, 0 2px 6px rgba(0, 0, 0, 0.45)";

  let hsv = $state<Hsv>(hexToHsv(FIRST_CUSTOM));
  let fieldEl = $state<HTMLDivElement | null>(null);

  $effect(() => {
    if (hsvToHex(hsv) !== lastCustom.toUpperCase()) {
      hsv = hexToHsv(lastCustom);
    }
  });

  const clamp = (v: number) => Math.min(1, Math.max(0, v));

  function commitHsv(next: Hsv) {
    hsv = next;
    wheel(hsvToHex(next));
  }

  function fromPointer(event: PointerEvent) {
    const rect = fieldEl?.getBoundingClientRect();
    if (!rect) return;
    commitHsv({
      h: clamp((event.clientX - rect.left) / rect.width) * 360,
      s: 1 - clamp((event.clientY - rect.top) / rect.height),
      v: 1,
    });
  }

  function handleFieldKey(event: KeyboardEvent) {
    const { h, s } = hsv;
    const hStep = event.shiftKey ? 20 : 6;
    const sStep = event.shiftKey ? 0.1 : 0.02;
    if (event.key === "ArrowLeft") commitHsv({ h: (h + 360 - hStep) % 360, s, v: 1 });
    else if (event.key === "ArrowRight") commitHsv({ h: (h + hStep) % 360, s, v: 1 });
    else if (event.key === "ArrowUp") commitHsv({ h, s: clamp(s + sStep), v: 1 });
    else if (event.key === "ArrowDown") commitHsv({ h, s: clamp(s - sStep), v: 1 });
    else return;
    event.preventDefault();
  }

  const currentHex = $derived(hsvToHex(hsv));
</script>

<div
  bind:this={rowEl}
  role="radiogroup"
  aria-label={label}
  class="liner-accent-picker"
  style={`gap:${GAP}px`}
>
  <svg
    aria-hidden="true"
    width={WIDTH}
    height={HEIGHT}
    viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
    class="liner-accent-picker__ring-svg"
    style={`left:${-RING_PAD}px;top:${-RING_PAD}px`}
  >
    {#each PRESETS as color, i (color)}
      <circle
        cx={centerOf(i)}
        cy={HEIGHT / 2}
        r={SIZE / 2}
        fill={accentTones(color, dark).fill}
      />
    {/each}
    <g transform={`translate(${centerOf(PRESETS.length)} ${HEIGHT / 2})`}>
      {#each WHEEL as slice, i (i)}
        <path
          d={slice.d}
          fill={slice.fill}
          stroke={slice.fill}
          stroke-width="0.6"
        />
      {/each}
    </g>
    <circle
      class="liner-accent-picker__ring"
      class:liner-accent-picker__ring--can-transition={canTransition}
      cx={centerOf(index)}
      cy={HEIGHT / 2}
      r={HEIGHT / 2 - RING_WIDTH / 2}
      fill="none"
      stroke-width={RING_WIDTH}
      style={`stroke:${ringColor}`}
    />
  </svg>

  {#each PRESETS as color (color)}
    <button
      type="button"
      role="radio"
      aria-checked={color === shown}
      aria-label={color === MONO_ACCENT ? "Default accent" : color}
      class="liner-accent-picker__swatch"
      style={`width:${SIZE}px;height:${SIZE}px`}
      onclick={() => pick(color)}
    ></button>
  {/each}
  <button
    type="button"
    role="radio"
    aria-checked={isCustom}
    aria-haspopup="dialog"
    aria-expanded={open}
    aria-label="Custom accent"
    class="liner-accent-picker__swatch"
    style={`width:${SIZE}px;height:${SIZE}px`}
    onclick={pickCustom}
  ></button>

  {#if open && anchor}
    <div
      bind:this={popoverEl}
      role="dialog"
      aria-label="Custom accent"
      class="liner-color-popover"
      style={`right:${anchor.right}px;top:${anchor.top}px;width:${POPOVER_WIDTH}px`}
    >
      <div class="liner-color-field" style={`background:${FADE}, ${HUES}`}>
        <div
          bind:this={fieldEl}
          class="liner-color-field__surface"
          onpointerdown={(event) => {
            event.currentTarget.setPointerCapture(event.pointerId);
            fromPointer(event);
          }}
          onpointermove={(event) => {
            if (event.currentTarget.hasPointerCapture(event.pointerId)) {
              fromPointer(event);
            }
          }}
        ></div>
        <div
          role="slider"
          tabindex="0"
          aria-label="Hue"
          aria-valuemin={0}
          aria-valuemax={360}
          aria-valuenow={Math.round(hsv.h)}
          aria-valuetext={currentHex}
          class="liner-color-field__knob"
          onkeydown={handleFieldKey}
          style={`width:${KNOB}px;height:${KNOB}px;left:calc(${(hsv.h / 360) * 100}% - ${KNOB / 2}px);top:calc(${(1 - hsv.s) * 100}% - ${KNOB / 2}px);background:${currentHex};box-shadow:${KNOB_SHADOW}`}
        ></div>
      </div>
    </div>
  {/if}
</div>
