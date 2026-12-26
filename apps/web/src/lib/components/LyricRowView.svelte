<script lang="ts">
  import type { LyricRow } from "../lyricsView.ts";
  import {
    isRtlText,
    rowPhaseWindow,
    UNSUNG_ALPHA,
    INACTIVE_SCALE,
    GAP_DOTS,
    GAP_DOT_REST,
    BACKING_LEAD_MS,
    BACKING_OPEN_MS,
    BACKING_CLOSE_MS,
    type MotionLine,
    type LyricPlayhead,
  } from "../lyricsMotion.ts";
  import SweptLine from "./SweptLine.svelte";

  let {
    row,
    index,
    nowMs,
    playhead,
    active,
    sung,
    browsing,
    synced,
    alphaTarget,
    blurTarget,
    staggerPx,
    closeDelayMs = 400,
    glowEnabled,
    reducedMotion,
    landscape,
    focusLine,
    wordByWord,
    gapUntilMs,
    centerAlign = false,
    weightBold = true,
    onSeek,
  }: {
    row: LyricRow;
    index: number;
    nowMs: number;
    playhead: LyricPlayhead;
    active: boolean;
    sung: boolean;
    browsing: boolean;
    synced: boolean;
    alphaTarget: number;
    blurTarget: number;
    staggerPx: number;
    closeDelayMs?: number;
    glowEnabled: boolean;
    reducedMotion: boolean;
    landscape: boolean;
    focusLine: number;
    wordByWord: boolean;
    gapUntilMs: number;
    centerAlign?: boolean;
    weightBold?: boolean;
    onSeek: (seconds: number | null) => void;
  } = $props();

  const isGap = $derived(!row.text);
  const isSection = $derived(!synced && row.section === true);
  const rtl = $derived(isRtlText(row.text ?? ""));
  const wordSynced = $derived(
    synced && !!row.wordSynced && !!row.motion && row.motion.words.length > 0,
  );

  let liveNowMs = $state<number | null>(null);
  let lastLiveMs = NaN;

  $effect(() => {
    const head = playhead;
    const enabled = synced;
    const window = rowPhaseWindow(row, row.text ? 0 : gapUntilMs);
    const startMs = window.startMs;
    const endMs = window.endMs;
    lastLiveMs = NaN;
    if (!head || !enabled) {
      liveNowMs = null;
      return;
    }
    const apply = (positionMs: number) => {
      const next = positionMs < startMs ? startMs - 1 : positionMs > endMs ? endMs + 1 : positionMs;
      if (next === lastLiveMs) return;
      lastLiveMs = next;
      liveNowMs = next;
    };
    return head.subscribe(apply);
  });

  const clockMs = $derived(liveNowMs ?? nowMs);

  const plainLit = $derived(!synced || sung || active ? 1 : UNSUNG_ALPHA);

  const backingViews = $derived.by(() => {
    if (!row.background || !row.background.length) return [];
    return row.background.map((group, gi) => {
      const groupRtl = isRtlText(group.text);
      const groupWordSynced =
        synced && !!group.wordSynced && !!group.motion && group.motion.words.length > 0;
      let open = true;
      if (synced) {
        if (groupWordSynced && group.motion) {
          open = clockMs >= group.t * 1000 - BACKING_LEAD_MS && clockMs < group.motion.endMs;
        } else {
          open = active || index === focusLine;
        }
      }
      return {
        gi,
        group,
        open,
        closing: !open && index < focusLine,
        wordSynced: groupWordSynced,
        rtl: groupRtl,
        plainLit: !synced || sung || active ? 1 : UNSUNG_ALPHA,
      };
    });
  });

  const gapSwell = $derived(active ? 1 : 0);
  const gapThrough = $derived.by(() => {
    if (row.t == null || !(gapUntilMs > row.t * 1000)) return 0;
    const span = gapUntilMs - row.t * 1000;
    return Math.max(0, Math.min(1, (clockMs - row.t * 1000) / span));
  });
  const gapDots = $derived(
    Array.from({ length: GAP_DOTS }, (_, dot) => {
      const lit = Math.max(0, Math.min(1, gapThrough * GAP_DOTS - dot));
      return GAP_DOT_REST + (1 - GAP_DOT_REST) * lit;
    }),
  );

  const sectionTitle = $derived(
    row.text ? row.text.replace(/^\[/, "").replace(/\]$/, "").trim().toUpperCase() : "",
  );
  const rowOpacity = $derived(alphaTarget);
  const rowFilter = $derived(blurTarget > 0 ? `blur(${blurTarget}px)` : "none");
  const rowStyle = $derived(
    `opacity:${rowOpacity};filter:${rowFilter};--stagger:${staggerPx}px;--row-rest-scale:${active ? 1 : INACTIVE_SCALE};--row-origin:${centerAlign ? "center center" : "left center"};`,
  );
</script>

{#if isSection}
  <div
    class="lyric-row-view section-row"
    class:first={index === 0}
    data-lyric-row={index}
    style="opacity:1;filter:{rowFilter};"
  >
    <span class="section-pill">{sectionTitle}</span>
  </div>
{:else if isGap}
  {#if synced}
    <button
      type="button"
      class="lyric-row-view gap-row"
      class:reduce-motion={reducedMotion}
      class:active
      class:gap-center={centerAlign}
      data-lyric-row={index}
      style="height:{gapSwell * 56}px;opacity:{alphaTarget};filter:{rowFilter};"
      onclick={() => onSeek(row.t)}
      aria-label="Instrumental section"
    >
      <span
        class="gap-inner"
        class:reduce-motion={reducedMotion}
        style="transform:scale({0.76 + 0.24 * gapSwell});"
      >
        {#each gapDots as alpha, di (di)}
          <span class="gap-dot" style="opacity:{alpha.toFixed(3)}"></span>
        {/each}
      </span>
    </button>
  {:else}
    <div class="unsynced-gap" data-lyric-row={index}></div>
  {/if}
{:else}
  <button
    type="button"
    class="lyric-row-view text-row"
    class:active
    class:sung
    class:unsynced={!synced}
    class:reduce-motion={reducedMotion}
    class:center={centerAlign}
    class:weight-bold={weightBold}
    class:weight-regular={!weightBold}
    data-lyric-row={index}
    dir="auto"
    disabled={!synced || row.t == null}
    style={rowStyle}
    onclick={() => onSeek(row.t)}
  >
    <span class="row-voice">
      {#if wordSynced && row.motion}
        <SweptLine
          tokens={row.tokens}
          motion={row.motion}
          {wordSynced}
          positionMs={clockMs}
          allowRise
          {glowEnabled}
          glowActive={active}
          feather={active}
          {rtl}
          dimAlpha={sung ? 1 : UNSUNG_ALPHA}
        />
      {:else}
        <span class="plain-line" style="opacity:{plainLit};">{row.text}</span>
      {/if}
    </span>

    {#each backingViews as bv (bv.gi)}
      <span
        class="backing-wrap"
        class:open={bv.open}
        class:closing={bv.closing}
        class:center={centerAlign}
        style="--backing-open-ms:{BACKING_OPEN_MS}ms;--backing-close-ms:{BACKING_CLOSE_MS}ms;--backing-close-delay:{bv.closing ? closeDelayMs : 0}ms;"
      >
        <span class="backing-clip">
          <span class="backing-inner">
            {#if bv.wordSynced && bv.group.motion}
              <SweptLine
                tokens={bv.group.tokens}
                motion={bv.group.motion}
                wordSynced={bv.wordSynced}
                positionMs={clockMs}
                allowRise={false}
                glowEnabled={false}
                glowActive={false}
                feather={false}
                rtl={bv.rtl}
                dimAlpha={sung ? 1 : UNSUNG_ALPHA}
              />
            {:else}
              <span class="plain-line backing-plain" style="opacity:{bv.plainLit};">{bv.group.text}</span>
            {/if}
          </span>
        </span>
      </span>
    {/each}
  </button>
{/if}

<style>
  .lyric-row-view {
    position: relative;
    display: block;
    box-sizing: border-box;
    width: 100%;
    margin: 0;
    padding: 10px;
    border: none;
    border-radius: 10px;
    background: transparent;
    color: #fff;
    font-family: inherit;
    text-align: left;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
    overflow: visible;
    translate: 0 var(--stagger, 0px);
    scale: var(--row-rest-scale, 1);
    transform-origin: var(--row-origin, left center);
    transition:
      opacity 400ms cubic-bezier(0.41, 0, 0.12, 0.99),
      filter 400ms cubic-bezier(0.41, 0, 0.12, 0.99),
      scale 400ms cubic-bezier(0.41, 0, 0.12, 0.99);
  }

  .text-row:active:not(:disabled) {
    scale: 0.96;
    transition:
      opacity 400ms cubic-bezier(0.41, 0, 0.12, 0.99),
      filter 400ms cubic-bezier(0.41, 0, 0.12, 0.99),
      scale 120ms cubic-bezier(0.41, 0, 0.12, 0.99);
  }

  .lyric-row-view:disabled {
    cursor: default;
  }

  .lyric-row-view.center {
    text-align: center;
  }

  .text-row {
    font-size: calc(34px * var(--lyric-scale, 1));
    line-height: calc(41px * var(--lyric-scale, 1));
    letter-spacing: 0;
  }

  .text-row.unsynced {
    font-size: calc(30px * var(--lyric-scale, 1));
    line-height: calc(38px * var(--lyric-scale, 1));
  }

  .text-row.weight-bold {
    font-weight: 800;
  }

  .text-row.weight-regular {
    font-weight: 400;
  }

  .text-row.weight-regular .backing-wrap {
    font-weight: 400;
  }

  .text-row.weight-bold .backing-wrap {
    font-weight: 800;
  }

  .row-voice {
    display: block;
    width: 100%;
  }

  .plain-line {
    display: block;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    color: #fff;
  }

  .backing-wrap {
    display: grid;
    grid-template-rows: 0fr;
    width: 100%;
    margin-top: 0;
    font-size: calc(23px * var(--lyric-scale, 1));
    line-height: calc(29px * var(--lyric-scale, 1));
    transition: grid-template-rows var(--backing-open-ms, 400ms) cubic-bezier(0.41, 0, 0.12, 0.99);
  }

  .backing-wrap.open {
    grid-template-rows: 1fr;
  }

  .backing-wrap.closing {
    transition:
      grid-template-rows var(--backing-close-ms, 450ms) cubic-bezier(0.4, 0, 0.2, 1)
        var(--backing-close-delay, 0ms);
  }

  .backing-clip {
    min-height: 0;
    overflow: hidden;
    width: 100%;
  }

  .backing-inner {
    display: block;
    width: 100%;
    padding-bottom: 10px;
    opacity: 0;
    transform: translateY(6px) scale(0.94);
    transform-origin: left top;
    transition:
      opacity calc(var(--backing-open-ms, 400ms) * 0.625) linear,
      transform var(--backing-open-ms, 400ms) cubic-bezier(0.41, 0, 0.12, 0.99);
    will-change: transform, opacity;
  }

  .backing-wrap.center .backing-inner {
    transform-origin: center top;
  }

  .backing-wrap.open .backing-inner {
    opacity: 0.72;
    transform: translateY(0) scale(1);
  }

  .backing-wrap.closing .backing-inner {
    transition:
      opacity calc(var(--backing-close-ms, 450ms) * 0.625) linear var(--backing-close-delay, 0ms),
      transform var(--backing-close-ms, 450ms) cubic-bezier(0.4, 0, 0.2, 1)
        var(--backing-close-delay, 0ms);
  }

  .backing-plain {
    display: block;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .section-row {
    padding: 0 10px;
    translate: none;
    scale: none;
    cursor: default;
  }

  .section-pill {
    display: inline-block;
    margin-top: 6px;
    margin-bottom: 8px;
    padding: 4px 11px;
    border-radius: 6px;
    background: rgba(255, 255, 255, 0.14);
    color: rgba(255, 255, 255, 0.9);
    font-size: 11.5px;
    line-height: 1.3;
    font-weight: 700;
    letter-spacing: 1.3px;
    text-transform: uppercase;
  }

  .section-row:not(.first) .section-pill {
    margin-top: 24px;
  }

  .gap-row {
    display: flex;
    align-items: center;
    padding: 0 10px;
    overflow: hidden;
    cursor: pointer;
    translate: 0 var(--stagger, 0px);
    transform-origin: left center;
    transition:
      height 350ms cubic-bezier(0.41, 0, 0.12, 0.99),
      opacity 400ms cubic-bezier(0.41, 0, 0.12, 0.99),
      filter 400ms cubic-bezier(0.41, 0, 0.12, 0.99);
  }

  .gap-row.active {
    transition:
      height 400ms cubic-bezier(0.41, 0, 0.12, 0.99),
      opacity 400ms cubic-bezier(0.41, 0, 0.12, 0.99),
      filter 400ms cubic-bezier(0.41, 0, 0.12, 0.99);
  }

  .gap-row.gap-center {
    justify-content: center;
  }

  .gap-inner {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 13px;
    padding: 10px;
    box-sizing: content-box;
    transform-origin: left center;
    transition: transform 400ms cubic-bezier(0.41, 0, 0.12, 0.99);
  }

  .gap-row.gap-center .gap-inner {
    transform-origin: center center;
  }

  .gap-dot {
    display: block;
    width: 13px;
    height: 13px;
    border-radius: 50%;
    background: radial-gradient(circle at 35% 30%, #fff 0%, #fff 48%, rgba(255, 255, 255, 0.72) 100%);
    box-shadow: 0 0 10px rgba(255, 255, 255, 0.28);
    flex: 0 0 auto;
    animation: gap-dot-dance 1.35s cubic-bezier(0.4, 0, 0.2, 1) infinite;
    will-change: transform;
  }

  .gap-dot:nth-child(2) {
    animation-delay: 0.16s;
  }

  .gap-dot:nth-child(3) {
    animation-delay: 0.32s;
  }

  @keyframes gap-dot-dance {
    0%,
    55%,
    100% {
      transform: translateY(0) scale(0.82);
      filter: brightness(0.9);
    }
    22% {
      transform: translateY(-6px) scale(1.08);
      filter: brightness(1.25);
    }
    38% {
      transform: translateY(-1px) scale(0.94);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .gap-dot {
      animation: none;
    }
  }

  .gap-inner.reduce-motion .gap-dot {
    animation: none;
  }

  .unsynced-gap {
    height: 14px;
  }

  .reduce-motion {
    transition: none !important;
  }

  .reduce-motion .backing-inner,
  .reduce-motion .backing-wrap,
  .gap-inner.reduce-motion {
    transition: none !important;
  }
</style>
