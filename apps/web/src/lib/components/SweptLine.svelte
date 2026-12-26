<script lang="ts">
  import type { LyricToken } from "../lyricsView.ts";
  import {
    revealedChars,
    wordLift,
    wordFall,
    sampleGrowingWord,
    WIPE_FEATHER,
    WORD_RISE,
    type MotionLine,
    type GrowingWord,
  } from "../lyricsMotion.ts";

  let {
    tokens,
    motion,
    wordSynced,
    positionMs,
    allowRise = true,
    glowEnabled = false,
    glowActive = false,
    feather = false,
    rtl = false,
    dimAlpha = 0.45,
    className = "",
  }: {
    tokens: LyricToken[] | undefined;
    motion: MotionLine | undefined;
    wordSynced: boolean;
    positionMs: number;
    allowRise?: boolean;
    glowEnabled?: boolean;
    glowActive?: boolean;
    feather?: boolean;
    rtl?: boolean;
    dimAlpha?: number;
    className?: string;
  } = $props();

  interface CharGeo {
    ci: number;
    left: number;
    top: number;
    width: number;
    height: number;
    dimEl: HTMLElement;
    litEl: HTMLElement;
    glowEl: HTMLElement | null;
  }

  interface WordGeo {
    wi: number;
    startChar: number;
    endChar: number;
    left: number;
    top: number;
    width: number;
    height: number;
    line: number;
    dimEl: HTMLElement;
    litEl: HTMLElement;
    chars: CharGeo[];
  }

  interface LineGeo {
    index: number;
    left: number;
    right: number;
    top: number;
    bottom: number;
    startChar: number;
    endChar: number;
    words: WordGeo[];
  }

  interface Geometry {
    id: number;
    lines: LineGeo[];
    words: WordGeo[];
  }

  let rootEl: HTMLElement | undefined = $state();
  let geom = $state.raw<Geometry | null>(null);
  let geomSeq = 0;

  const growingSet = $derived(
    new Set<number>((motion?.growingWords ?? []).map((g) => g.index)),
  );
  const growingByIndex = $derived.by(() => {
    const map = new Map<number, GrowingWord>();
    for (const g of motion?.growingWords ?? []) map.set(g.index, g);
    return map;
  });

  // Per-element style memo so per-frame updates only write what changed.
  const cssMemo = new WeakMap<HTMLElement, Record<string, string>>();
  function setCss(el: HTMLElement, key: string, value: string) {
    let memo = cssMemo.get(el);
    if (!memo) {
      memo = {};
      cssMemo.set(el, memo);
    }
    if (memo[key] === value) return;
    memo[key] = value;
    if (key === "mask") {
      el.style.setProperty("mask-image", value || "none");
      el.style.setProperty("-webkit-mask-image", value || "none");
    } else if (key === "transform") {
      el.style.transform = value || "none";
    } else if (key === "opacity") {
      el.style.opacity = value;
    } else if (key === "shadow") {
      el.style.textShadow = value || "";
    }
  }

  function readWordSpan(m: MotionLine, wi: number, fallbackText: string) {
    const span = m.wordSpans[wi];
    if (span) return span;
    let offset = 0;
    for (let i = 0; i < wi && i < m.words.length; i += 1) {
      const idx = m.text.indexOf(m.words[i].text, offset);
      offset = idx >= 0 ? idx + m.words[i].text.length : offset;
    }
    const start = m.text.indexOf(fallbackText, offset);
    const s = start >= 0 ? start : offset;
    return { start: s, end: s + fallbackText.length };
  }

  function measure() {
    const m = motion;
    const root = rootEl;
    if (!root || !m || !wordSynced) return;
    const dim = root.querySelector<HTMLElement>('[data-copy="dim"]');
    const lit = root.querySelector<HTMLElement>('[data-copy="lit"]');
    if (!dim || !lit) return;
    const glowChars = new Map<string, HTMLElement>();
    for (const el of root.querySelectorAll<HTMLElement>('[data-copy="glow"] .lchar')) {
      glowChars.set(`${el.dataset.wi}:${el.dataset.ci}`, el);
    }

    const dimWordEls = new Map<number, HTMLElement>();
    for (const el of dim.querySelectorAll<HTMLElement>(".word")) {
      const wi = Number(el.dataset.wi);
      if (Number.isFinite(wi)) dimWordEls.set(wi, el);
    }
    const litWordEls = new Map<number, HTMLElement>();
    for (const el of lit.querySelectorAll<HTMLElement>(".word")) {
      const wi = Number(el.dataset.wi);
      if (Number.isFinite(wi)) litWordEls.set(wi, el);
    }
    const dimCharEls = new Map<string, HTMLElement>();
    for (const el of dim.querySelectorAll<HTMLElement>(".lchar")) {
      dimCharEls.set(`${el.dataset.wi}:${el.dataset.ci}`, el);
    }
    const litCharEls = new Map<string, HTMLElement>();
    for (const el of lit.querySelectorAll<HTMLElement>(".lchar")) {
      litCharEls.set(`${el.dataset.wi}:${el.dataset.ci}`, el);
    }

    const words: WordGeo[] = [];
    const lines: LineGeo[] = [];
    let currentLine: LineGeo | null = null;

    for (const el of dimWordEls.values()) {
      const wi = Number(el.dataset.wi);
      const litEl = litWordEls.get(wi);
      if (!litEl) continue;
      const left = el.offsetLeft;
      const top = el.offsetTop;
      const width = el.offsetWidth;
      const height = el.offsetHeight;
      const span = readWordSpan(m, wi, m.words[wi]?.text ?? el.textContent ?? "");
      if (!currentLine || Math.abs(top - currentLine.top) > 3) {
        currentLine = {
          index: lines.length,
          left,
          right: left + width,
          top,
          bottom: top + height,
          startChar: span.start,
          endChar: span.end,
          words: [],
        };
        lines.push(currentLine);
      }
      const w: WordGeo = {
        wi,
        startChar: span.start,
        endChar: span.end,
        left,
        top,
        width,
        height,
        line: currentLine.index,
        dimEl: el,
        litEl,
        chars: [],
      };
      currentLine.words.push(w);
      currentLine.left = Math.min(currentLine.left, left);
      currentLine.right = Math.max(currentLine.right, left + width);
      currentLine.top = Math.min(currentLine.top, top);
      currentLine.bottom = Math.max(currentLine.bottom, top + height);
      if (span.start < currentLine.startChar) currentLine.startChar = span.start;
      if (span.end > currentLine.endChar) currentLine.endChar = span.end;

      for (const charEl of el.querySelectorAll<HTMLElement>(".lchar")) {
        const ci = Number(charEl.dataset.ci);
        const litChar = litCharEls.get(`${wi}:${ci}`);
        if (!litChar) continue;
        w.chars.push({
          ci,
          left: charEl.offsetLeft,
          top: charEl.offsetTop,
          width: charEl.offsetWidth,
          height: charEl.offsetHeight,
          dimEl: charEl,
          litEl: litChar,
          glowEl: glowChars.get(`${wi}:${ci}`) ?? null,
        });
      }
      words.push(w);
    }

    geom = { id: ++geomSeq, lines, words };
  }

  $effect(() => {
    // Re-measure whenever the structure or layout inputs change.
    tokens;
    motion;
    wordSynced;
    allowRise;
    rtl;
    measure();
  });

  $effect(() => {
    const root = rootEl;
    if (!root) return;
    let ro: ResizeObserver | undefined;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(() => measure());
      ro.observe(root);
    }
    let alive = true;
    const fonts = typeof document !== "undefined" ? document.fonts : undefined;
    if (fonts?.ready) {
      fonts.ready.then(() => {
        if (alive) measure();
      }).catch(() => {});
    }
    return () => {
      alive = false;
      ro?.disconnect();
    };
  });

  type LineState =
    | { kind: "lit" }
    | { kind: "dim" }
    | { kind: "cut"; x: number; featherPx: number };

  const LIT: LineState = { kind: "lit" };
  const DIM: LineState = { kind: "dim" };

  function applyElementSweep(
    el: HTMLElement,
    left: number,
    right: number,
    state: LineState,
    isRtl: boolean,
  ) {
    if (state.kind === "lit") {
      setCss(el, "opacity", "1");
      setCss(el, "mask", "none");
      return;
    }
    if (state.kind === "dim") {
      setCss(el, "opacity", "0");
      setCss(el, "mask", "none");
      return;
    }
    const { x, featherPx } = state;
    if (!isRtl) {
      if (right <= x) {
        setCss(el, "opacity", "1");
        setCss(el, "mask", "none");
      } else if (left >= x + featherPx) {
        setCss(el, "opacity", "0");
        setCss(el, "mask", "none");
      } else {
        const b = x - left;
        setCss(el, "opacity", "1");
        setCss(
          el,
          "mask",
          `linear-gradient(90deg, rgba(0,0,0,1) ${b.toFixed(2)}px, rgba(0,0,0,0) ${(b + featherPx).toFixed(2)}px)`,
        );
      }
    } else {
      if (left >= x) {
        setCss(el, "opacity", "1");
        setCss(el, "mask", "none");
      } else if (right <= x - featherPx) {
        setCss(el, "opacity", "0");
        setCss(el, "mask", "none");
      } else {
        const b = x - left;
        setCss(el, "opacity", "1");
        setCss(
          el,
          "mask",
          `linear-gradient(90deg, rgba(0,0,0,0) ${(b - featherPx).toFixed(2)}px, rgba(0,0,0,1) ${b.toFixed(2)}px)`,
        );
      }
    }
  }

  let lastApplyKey = "";

  function applyAt(
    rawPos: number,
    m: MotionLine,
    g: Geometry,
    ar: boolean,
    ge: boolean,
    ga: boolean,
    fe: boolean,
    isRtl: boolean,
    growing: Map<number, GrowingWord>,
  ) {
    let pos = rawPos;
    if (pos < m.animatesFromMs) pos = m.animatesFromMs - 1;
    else if (pos > m.animatesUntilMs) pos = m.animatesUntilMs + 1;
    const key = `${pos}|${ar ? 1 : 0}${ge ? 1 : 0}${ga ? 1 : 0}${fe ? 1 : 0}${isRtl ? 1 : 0}|${g.id}`;
    if (key === lastApplyKey) return;
    lastApplyKey = key;

    const textLen = m.text.length;
    let revealed: number;
    if (pos >= m.endMs) revealed = textLen;
    else if (pos <= m.timeMs) revealed = 0;
    else revealed = revealedChars(m, pos);

    const states: LineState[] = g.lines.map(() => DIM);
    if (revealed >= textLen) {
      for (let i = 0; i < states.length; i += 1) states[i] = LIT;
    } else if (revealed > 0) {
      for (const line of g.lines) {
        if (revealed >= line.endChar) {
          states[line.index] = LIT;
          continue;
        }
        if (revealed <= line.startChar) {
          states[line.index] = DIM;
          continue;
        }
        // Boundary visual line: where this visual line's cut sits across it.
        let x = isRtl ? line.right : line.left;
        let found = false;
        for (const w of line.words) {
          if (revealed >= w.startChar && revealed < w.endChar) {
            const frac = (revealed - w.startChar) / Math.max(1, w.endChar - w.startChar);
            x = isRtl ? w.left + w.width * (1 - frac) : w.left + w.width * frac;
            found = true;
            break;
          }
        }
        if (!found) {
          let prev: WordGeo | null = null;
          let next: WordGeo | null = null;
          for (const w of line.words) {
            if (w.endChar <= revealed) prev = w;
            if (!next && w.startChar >= revealed) next = w;
          }
          const prevX = prev
            ? isRtl
              ? prev.left
              : prev.left + prev.width
            : isRtl
              ? line.right
              : line.left;
          const nextX = next
            ? isRtl
              ? next.left + next.width
              : next.left
            : isRtl
              ? line.left
              : line.right;
          if (prev && next) {
            const gap = next.startChar - prev.endChar;
            const frac = gap > 0 ? (revealed - prev.endChar) / gap : 1;
            x = prevX + (nextX - prevX) * frac;
          } else if (prev) {
            x = prevX;
          } else {
            x = nextX;
          }
        }
        x = Math.max(line.left, Math.min(line.right, x));
        let featherPx = 0;
        if (fe) {
          const room = isRtl ? line.right - x : x - line.left;
          featherPx = Math.max(0, Math.min(WIPE_FEATHER, room));
        }
        states[line.index] = { kind: "cut", x, featherPx };
      }
    }

    for (const w of g.words) {
      const gw = ar ? growing.get(w.wi) : undefined;
      const held = !!gw && pos >= gw.startMs && pos <= gw.restsAtMs && w.chars.length > 0;

      // Rise / grow motion, applied identically to both copies.
      if (held && gw) {
        setCss(w.dimEl, "transform", "none");
        setCss(w.litEl, "transform", "none");
        const fall = wordFall(m, w.wi, pos);
        for (const c of w.chars) {
          const growth = sampleGrowingWord(gw, c.ci, pos);
          const dy = -growth.rise * WORD_RISE * fall;
          const tr = `translate(${growth.shift.toFixed(4)}em, ${dy.toFixed(3)}px) scale(${growth.scale.toFixed(4)})`;
          setCss(c.dimEl, "transform", tr);
          setCss(c.litEl, "transform", tr);
          if (c.glowEl) {
            setCss(c.glowEl, "transform", tr);
            const bloom = ge && ga && growth.bloom > 0.01 ? growth.bloom : 0;
            setCss(c.glowEl, "opacity", bloom.toFixed(3));
          }
        }
      } else {
        const lift = ar ? wordLift(m, w.wi, pos) : 0;
        const dy = -lift * WORD_RISE;
        const tr = dy !== 0 ? `translateY(${dy.toFixed(3)}px)` : "none";
        setCss(w.dimEl, "transform", tr);
        setCss(w.litEl, "transform", tr);
        for (const c of w.chars) {
          setCss(c.dimEl, "transform", "none");
          setCss(c.litEl, "transform", "none");
          if (c.glowEl) {
            setCss(c.glowEl, "transform", "none");
            setCss(c.glowEl, "opacity", "0");
          }
        }
      }

      // Sweep clip for the lit copy (word-level, or per character while growing).
      const state = states[w.line] ?? DIM;
      if (w.chars.length > 0) {
        if (state.kind === "dim") {
          setCss(w.litEl, "opacity", "0");
          setCss(w.litEl, "mask", "none");
          for (const c of w.chars) {
            setCss(c.litEl, "mask", "none");
          }
        } else {
          setCss(w.litEl, "opacity", "1");
          setCss(w.litEl, "mask", "none");
          for (const c of w.chars) {
            applyElementSweep(c.litEl, c.left, c.left + c.width, state, isRtl);
          }
        }
      } else {
        applyElementSweep(w.litEl, w.left, w.left + w.width, state, isRtl);
      }
    }
  }

  $effect(() => {
    const pos = positionMs;
    const m = motion;
    const g = geom;
    const ws = wordSynced;
    const ar = allowRise;
    const ge = glowEnabled;
    const ga = glowActive;
    const fe = feather;
    const r = rtl;
    const growing = growingByIndex;
    if (!m || !g || !ws) return;
    applyAt(pos, m, g, ar, ge, ga, fe, r, growing);
  });
</script>

{#snippet lineCopy(role: "glow" | "dim" | "lit")}
  <span
    class="lyric-copy {role}-copy"
    class:glow-on={role === "glow" && glowEnabled && glowActive}
    data-copy={role}
    aria-hidden={role !== "dim" ? "true" : undefined}
    dir="auto"
  >
    {#each tokens ?? [] as tok, ti (ti)}
      {#if tok.space != null}
        <span class="lspace">{tok.space}</span>
      {:else}
        {@const wi = tok.wi ?? -1}
        {@const wtext = tok.core ?? tok.word?.text ?? ""}
        {#if allowRise && growingSet.has(wi)}
          <span class="word word-grow" data-wi={wi} dir="auto">{#each wtext.split("") as ch, ci (ci)}<span class="lchar{role === "glow" ? " gchar" : ""}" data-wi={wi} data-ci={ci}>{ch}</span>{/each}</span>
        {:else}
          <span class="word" data-wi={wi} dir="auto">{wtext}</span>
        {/if}
      {/if}
    {/each}
  </span>
{/snippet}

<span
  class="swept-line {className}"
  bind:this={rootEl}
  style="--dim-alpha:{dimAlpha};"
>
  {@render lineCopy("glow")}
  {@render lineCopy("dim")}
  {@render lineCopy("lit")}
</span>

<style>
  .swept-line {
    display: grid;
    width: 100%;
    min-width: 0;
  }

  .lyric-copy {
    grid-area: 1 / 1;
    position: relative;
    display: block;
    width: 100%;
    min-width: 0;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    word-break: normal;
    text-align: inherit;
    font: inherit;
    letter-spacing: inherit;
  }

  .dim-copy {
    color: rgba(255, 255, 255, var(--dim-alpha, 0.45));
    transition: color 400ms cubic-bezier(0.41, 0, 0.12, 0.99);
  }

  .lit-copy {
    color: #fff;
  }

  .glow-copy {
    color: transparent;
    pointer-events: none;
    filter: blur(6px);
    opacity: 0;
    visibility: hidden;
    transition:
      opacity 420ms cubic-bezier(0.4, 0, 0.2, 1),
      visibility 0s linear 420ms;
    will-change: opacity;
  }

  .glow-copy.glow-on {
    opacity: 0.62;
    visibility: visible;
    transition:
      opacity 420ms cubic-bezier(0.4, 0, 0.2, 1),
      visibility 0s;
  }

  .gchar {
    color: #fff;
    will-change: transform, opacity;
  }

  .lspace {
    white-space: pre-wrap;
  }

  .word {
    position: static;
    display: inline-block;
    vertical-align: baseline;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    transform-origin: center center;
  }

  .word-grow {
    white-space: pre;
    overflow-wrap: normal;
  }

  .lchar {
    display: inline-block;
    white-space: pre;
    vertical-align: baseline;
    transform-origin: center center;
    will-change: transform;
  }

  .word,
  .lchar {
    -webkit-mask-repeat: no-repeat;
    mask-repeat: no-repeat;
    -webkit-mask-size: 100% 100%;
    mask-size: 100% 100%;
    -webkit-mask-position: 0 0;
    mask-position: 0 0;
  }
</style>
