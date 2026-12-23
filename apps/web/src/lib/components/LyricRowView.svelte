<script lang="ts">
  import type { LyricRow, LyricToken } from "../lyricsView.ts";
  import {
    isLifted,
    wordLift,
    wordReveal,
    wordFall,
    sampleGrowingWord,
    isRtlText,
    UNSUNG_ALPHA,
    WORD_RISE,
    WIPE_FEATHER,
    GAP_DOTS,
    GAP_DOT_REST,
    BACKING_LEAD_MS,
    BACKING_OPEN_MS,
    BACKING_CLOSE_MS,
    type MotionLine,
  } from "../lyricsMotion.ts";

  let {
    row,
    index,
    nowMs,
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

  interface CharView {
    ch: string;
    transform: string;
    glow: string;
  }

  interface WordView {
    wi: number;
    text: string;
    transform: string;
    grow: boolean;
    chars: CharView[] | null;
    reveal: number;
  }

  type TokenView =
    | { kind: "space"; text: string }
    | { kind: "word"; word: WordView };

  const isGap = $derived(!row.text);
  const isSection = $derived(!synced && row.section === true);
  const rtl = $derived(isRtlText(row.text ?? ""));
  const wordSynced = $derived(
    synced && !!row.wordSynced && !!row.motion && row.motion.words.length > 0,
  );

  function litStyle(p: number, isRtl: boolean) {
    if (p <= 0) return "opacity:0;";
    if (p >= 1) return "opacity:1;color:#fff;";
    const dir = isRtl ? "270deg" : "90deg";
    const pct = (p * 100).toFixed(2);
    const gradient = `linear-gradient(${dir}, #fff 0%, #fff ${pct}%, rgba(255,255,255,0) calc(${pct}% + ${WIPE_FEATHER}px))`;
    return `opacity:1;color:transparent;-webkit-text-fill-color:transparent;background-image:${gradient};-webkit-background-clip:text;background-clip:text;`;
  }

  function buildWord(
    motion: MotionLine,
    wi: number,
    text: string,
    positionMs: number,
    isActive: boolean,
    isSung: boolean,
    glowOn: boolean,
    isRtl: boolean,
  ): WordView {
    const p = wordReveal(motion, wi, positionMs);
    const lifted = isLifted(motion, positionMs);
    const lift = lifted ? wordLift(motion, wi, positionMs) : 0;
    const gw = motion.growingWords.find((item) => item.index === wi);
    const held = !!gw && positionMs >= gw.startMs && positionMs <= gw.restsAtMs;
    if (gw && held) {
      const fall = wordFall(motion, wi, positionMs);
      const chars: CharView[] = [];
      const parts = text.split("");
      for (let ci = 0; ci < parts.length; ci += 1) {
        const growth = sampleGrowingWord(gw, ci, positionMs);
        const scale = growth.scale;
        const shift = growth.shift;
        const rise = growth.rise;
        const bloom = growth.bloom;
        const dy = -rise * WORD_RISE * fall;
        const transform = `transform:translate(${shift.toFixed(3)}em, ${dy.toFixed(3)}px) scale(${scale.toFixed(4)});transform-origin:center center;`;
        const glow =
          isActive && glowOn && bloom > 0.01
            ? `filter:drop-shadow(0 0 6px rgba(255,255,255,${(0.62 * bloom).toFixed(3)}));`
            : "";
        chars.push({ ch: parts[ci], transform, glow });
      }
      return {
        wi,
        text,
        transform: "",
        grow: true,
        chars,
        reveal: p,
      };
    }
    const dy = -lift * WORD_RISE;
    return {
      wi,
      text,
      transform: dy !== 0 ? `transform:translateY(${dy.toFixed(3)}px);` : "",
      grow: false,
      chars: null,
      reveal: p,
    };
  }

  function buildTokens(
    tokens: LyricToken[] | undefined,
    motion: MotionLine | undefined,
    positionMs: number,
    isActive: boolean,
    isSung: boolean,
    glowOn: boolean,
    isRtl: boolean,
  ): TokenView[] {
    if (!tokens || !tokens.length || !motion || !motion.words.length) return [];
    const out: TokenView[] = [];
    let fallbackWi = 0;
    for (const token of tokens) {
      if (token.space != null) {
        out.push({ kind: "space", text: token.space });
        continue;
      }
      const text = token.core ?? token.word?.text ?? "";
      if (!text) continue;
      const wi = token.wi ?? fallbackWi;
      fallbackWi = wi + 1;
      if (wi < 0 || wi >= motion.words.length) {
        out.push({ kind: "space", text });
        continue;
      }
      out.push({
        kind: "word",
        word: buildWord(motion, wi, text, positionMs, isActive, isSung, glowOn, isRtl),
      });
    }
    return out;
  }

  const leadTokens = $derived.by<TokenView[]>(() => {
    if (!wordSynced || !row.motion) return [];
    return buildTokens(
      row.tokens,
      row.motion,
      nowMs,
      active,
      sung,
      glowEnabled,
      rtl,
    );
  });

  const plainLit = $derived(!synced || sung || active ? 1 : UNSUNG_ALPHA);

  function groupClock(motion: MotionLine | undefined, pos: number) {
    if (!motion) return 0;
    if (pos < motion.animatesFromMs) return motion.animatesFromMs - 1;
    if (pos > motion.animatesUntilMs) return motion.animatesUntilMs + 1;
    return pos;
  }

  const backingViews = $derived.by(() => {
    if (!row.background || !row.background.length) return [];
    return row.background.map((group, gi) => {
      const groupRtl = isRtlText(group.text);
      const groupWordSynced =
        synced && !!group.wordSynced && !!group.motion && group.motion.words.length > 0;
      let open = true;
      if (synced) {
        if (groupWordSynced && group.motion) {
          open = nowMs >= group.t * 1000 - BACKING_LEAD_MS && nowMs < group.motion.endMs;
        } else {
          open = active || index === focusLine;
        }
      }
      const tokens = groupWordSynced
        ? buildTokens(
            group.tokens,
            group.motion,
            groupClock(group.motion, nowMs),
            active,
            sung,
            false,
            groupRtl,
          )
        : [];
      return {
        gi,
        group,
        open,
        closing: !open && index < focusLine,
        wordSynced: groupWordSynced,
        rtl: groupRtl,
        tokens,
        plainLit: !synced || sung || active ? 1 : UNSUNG_ALPHA,
      };
    });
  });

  const gapSwell = $derived(active ? 1 : 0);
  const gapThrough = $derived.by(() => {
    if (row.t == null || !(gapUntilMs > row.t * 1000)) return 0;
    const span = gapUntilMs - row.t * 1000;
    return Math.max(0, Math.min(1, (nowMs - row.t * 1000) / span));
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
    `opacity:${rowOpacity};filter:${rowFilter};--stagger:${staggerPx}px;--row-origin:${centerAlign ? "center center" : "left center"};`,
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
      style="height:{gapSwell * 56}px;"
      onclick={() => onSeek(row.t)}
      aria-label="Instrumental section"
    >
      <span
        class="gap-inner"
        class:reduce-motion={reducedMotion}
        style="opacity:{alphaTarget * gapSwell};filter:{rowFilter};transform:scale({0.76 + 0.24 * gapSwell});"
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
      {#if wordSynced}
        <span class="swept-line" class:rtl style="--dim-alpha:{sung ? 1 : UNSUNG_ALPHA};">
          {#each leadTokens as tok, ti (ti)}
            {#if tok.kind === "space"}
              <span class="lspace">{tok.text}</span>
            {:else}
              {@const w = tok.word}
              <span class="word" dir="auto">
                <span class="word-dim" style="{w.transform}">
                  {#if w.grow && w.chars}
                    {#each w.chars as ch, ci (ci)}
                      <span class="lchar" style={ch.transform}>{ch.ch}</span>
                    {/each}
                  {:else}
                    {w.text}
                  {/if}
                </span>
                <span
                  class="word-lit"
                  aria-hidden="true"
                  style="{w.transform}{litStyle(w.reveal, rtl)}"
                >
                  {#if w.grow && w.chars}
                    {#each w.chars as ch, ci (ci)}
                      {@const cp = Math.max(0, Math.min(1, w.reveal * w.chars.length - ci))}
                      <span
                        class="lchar"
                        style="{ch.transform}{litStyle(cp, rtl)}{ch.glow}"
                      >{ch.ch}</span>
                    {/each}
                  {:else}
                    {w.text}
                  {/if}
                </span>
              </span>
            {/if}
          {/each}
        </span>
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
            {#if bv.wordSynced}
              <span class="swept-line backing-line" class:rtl={bv.rtl} style="--dim-alpha:{sung ? 1 : UNSUNG_ALPHA};">
                {#each bv.tokens as tok, ti (ti)}
                  {#if tok.kind === "space"}
                    <span class="lspace">{tok.text}</span>
                  {:else}
                    {@const w = tok.word}
                    <span class="word" dir="auto">
                      <span class="word-dim" style="{w.transform}">
                        {#if w.grow && w.chars}
                          {#each w.chars as ch, ci (ci)}
                            <span class="lchar" style={ch.transform}>{ch.ch}</span>
                          {/each}
                        {:else}
                          {w.text}
                        {/if}
                      </span>
                      <span
                        class="word-lit"
                        aria-hidden="true"
                        style="{w.transform}{litStyle(w.reveal, bv.rtl)}"
                      >
                        {#if w.grow && w.chars}
                          {#each w.chars as ch, ci (ci)}
                            {@const cp = Math.max(0, Math.min(1, w.reveal * w.chars.length - ci))}
                            <span class="lchar" style="{ch.transform}{litStyle(cp, bv.rtl)}">{ch.ch}</span>
                          {/each}
                        {:else}
                          {w.text}
                        {/if}
                      </span>
                    </span>
                  {/if}
                {/each}
              </span>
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
    transform: translateY(var(--stagger, 0px)) scale(var(--row-scale, 0.98));
    transform-origin: var(--row-origin, left center);
    will-change: transform, opacity, filter;
    transition:
      transform 400ms cubic-bezier(0.41, 0, 0.12, 0.99),
      opacity 400ms cubic-bezier(0.41, 0, 0.12, 0.99),
      filter 400ms cubic-bezier(0.41, 0, 0.12, 0.99);
  }

  .lyric-row-view.active {
    --row-scale: 1;
  }

  .lyric-row-view:active:not(:disabled) {
    --row-scale: 0.96;
    transition:
      transform 120ms cubic-bezier(0.41, 0, 0.12, 0.99),
      opacity 400ms cubic-bezier(0.41, 0, 0.12, 0.99),
      filter 400ms cubic-bezier(0.41, 0, 0.12, 0.99);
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

  .swept-line {
    display: block;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    word-break: normal;
  }

  .plain-line {
    display: block;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    color: #fff;
    transition: opacity 300ms ease;
  }

  .lspace {
    white-space: pre-wrap;
  }

  .word {
    position: relative;
    display: inline-block;
    white-space: pre;
    vertical-align: baseline;
  }

  .word-dim {
    display: inline-block;
    color: rgba(255, 255, 255, var(--dim-alpha, 0.45));
    transition: color 300ms ease;
    white-space: pre;
  }

  .word-lit {
    position: absolute;
    left: 0;
    top: 0;
    width: 100%;
    display: inline-block;
    color: #fff;
    white-space: pre;
    pointer-events: none;
    overflow: visible;
  }

  .lchar {
    display: inline-block;
    white-space: pre;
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
    transform: none;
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
    transform-origin: left center;
    transition: height 350ms cubic-bezier(0.41, 0, 0.12, 0.99);
  }

  .gap-row.active {
    transition: height 400ms cubic-bezier(0.41, 0, 0.12, 0.99);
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
    transition:
      transform 400ms cubic-bezier(0.41, 0, 0.12, 0.99),
      opacity 400ms cubic-bezier(0.41, 0, 0.12, 0.99),
      filter 400ms cubic-bezier(0.41, 0, 0.12, 0.99);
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
