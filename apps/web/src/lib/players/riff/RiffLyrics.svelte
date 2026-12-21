<script lang="ts">
  import { RIFF_EASINGS } from "./themes.ts";
  import type { RiffLyricLine, RiffLyricViewProps } from "./types.ts";

  let {
    lines = [],
    plainText = "",
    synced = false,
    wordTimed = false,
    positionMs = 0,
    playing = false,
    mode = "word",
    wordStyle = "gradient",
    ease = "inout",
    speed = 0.5,
    gradientTightness = 2,
    karaokeWords = true,
    autoscroll = true,
    align = "left",
    offsetMs = 0,
    reduceMotion = false,
    onSeek,
  }: RiffLyricViewProps = $props();

  let scrollHost: HTMLDivElement | undefined = $state();
  let lineEls: (HTMLDivElement | null)[] = [];
  const LEAD_MS = 600;

  const shifted = $derived(
    lines.map((line) => ({
      ...line,
      fromMs: Math.max(0, line.fromMs + offsetMs),
      toMs: line.toMs != null ? Math.max(0, line.toMs + offsetMs) : undefined,
      words: line.words?.map((w) => ({
        ...w,
        fromMs: Math.max(0, w.fromMs + offsetMs),
        toMs: Math.max(0, w.toMs + offsetMs),
      })),
    })),
  );

  const hasWords = $derived(karaokeWords && mode === "word" && shifted.some((l) => (l.words?.length ?? 0) > 0));

  const activeIndex = $derived.by(() => {
    if (!synced || shifted.length === 0) return -1;
    const effective = positionMs + offsetMs;
    let found = -1;
    for (let i = 0; i < shifted.length; i += 1) {
      const start = Math.max(0, shifted[i].fromMs - (reduceMotion ? 0 : LEAD_MS));
      if (start <= effective) found = i;
      else break;
    }
    return found;
  });

  function lineTiming(index: number): { start: number; end: number; text: string } {
    const line = shifted[index];
    if (!line) return { start: 0, end: 0, text: "" };
    const next = shifted[index + 1];
    const end = line.toMs ?? next?.fromMs ?? line.fromMs + 5000;
    return { start: line.fromMs, end: Math.max(line.fromMs + 1, end), text: line.text };
  }

  function wordProgress(line: RiffLyricLine, wordIndex: number): number {
    const word = line.words?.[wordIndex];
    if (!word) return 0;
    const now = positionMs + offsetMs;
    if (now >= word.toMs) return 1;
    if (now <= word.fromMs) return 0;
    return Math.min(1, (now - word.fromMs) / Math.max(1, word.toMs - word.fromMs));
  }

  function lineProgress(index: number): number {
    const { start, end } = lineTiming(index);
    const now = positionMs + offsetMs;
    if (now <= start) return 0;
    if (now >= end) return 1;
    return Math.min(1, (now - start) / Math.max(1, end - start));
  }

  const easeCss = $derived(RIFF_EASINGS.find((e) => e.id === ease)?.css ?? "cubic-bezier(0.65, 0, 0.35, 1)");
  const transitionMs = $derived(reduceMotion ? 0 : Math.round(420 / Math.max(0.25, speed)));

  $effect(() => {
    if (!autoscroll || !scrollHost) return;
    const idx = activeIndex;
    if (idx < 0) return;
    const el = lineEls[idx];
    if (!el) return;
    const hostRect = scrollHost.getBoundingClientRect();
    const elRect = el.getBoundingClientRect();
    const target = el.offsetTop - hostRect.height * 0.38 + elRect.height / 2;
    scrollHost.scrollTo({ top: Math.max(0, target), behavior: reduceMotion ? "auto" : "smooth" });
  });

  const isPlain = $derived(!synced || shifted.length === 0);
</script>

<div
  class="riff-lyrics"
  class:align-center={align === "center"}
  class:is-plain={isPlain}
  bind:this={scrollHost}
  style="--ease:{easeCss};--speed-ms:{transitionMs}ms;--tightness:{gradientTightness}%"
>
  {#if isPlain}
    {#each (plainText || shifted.map((l) => l.text).join("\n") || "No lyrics for this track.").split("\n") as text, i (i)}
      <p class="riff-plain-line" class:empty={!text.trim()}>{text || "\u00a0"}</p>
    {/each}
  {:else}
    {#each shifted as line, index (index)}
      {@const active = index === activeIndex}
      {@const past = index < activeIndex}
      {@const progress = active ? lineProgress(index) : past ? 1 : 0}
      <div
        class="riff-lyric-line"
        class:active
        class:past
        class:mode-line={mode === "line"}
        bind:this={lineEls[index]}
        data-index={index}
        onclick={() => onSeek?.(Math.round(line.fromMs))}
        role="button"
        tabindex="0"
        onkeydown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onSeek?.(Math.round(line.fromMs));
          }
        }}
      >
        {#if active && hasWords && line.words?.length}
          <span class="line-inner word-mode" class:word-style={wordStyle === "words"}>
            {#each line.words as word, wIndex (wIndex)}
              {@const wp = wordProgress(line, wIndex)}
              <span
                class="lyric-word"
                class:word-highlight={wordStyle === "words"}
                class:passed={wp >= 1}
                class:singing={wp > 0 && wp < 1}
                style={wordStyle === "gradient" ? `--wp:${wp};` : `--wp:${wp};`}
                >{word.text}</span
              >
            {/each}
          </span>
        {:else}
          <span
            class="line-inner"
            class:gradient-mode={active && mode === "word" && hasWords && wordStyle === "gradient"}
            class:words-mode={active && mode === "word" && hasWords && wordStyle === "words"}
            style={active ? `--p:${progress};` : ""}
            >{line.text}</span
          >
        {/if}
      </div>
    {/each}
  {/if}
  {#if isPlain && !plainText && shifted.length === 0}
    <p class="riff-plain-empty">No lyrics for this track.</p>
  {/if}
</div>

<style>
  .riff-lyrics {
    position: relative;
    height: 100%;
    overflow-y: auto;
    padding: 32px clamp(18px, 4vw, 42px) 48vh;
    box-sizing: border-box;
    scrollbar-width: none;
    text-align: left;
    mask-image: linear-gradient(to bottom, transparent 0, #000 7%, #000 78%, transparent 100%);
  }
  .riff-lyrics::-webkit-scrollbar {
    display: none;
  }
  .riff-lyrics.align-center {
    text-align: center;
  }
  .riff-lyric-line {
    padding: clamp(6px, 1.1vh, 12px) 10px;
    margin: 0 -10px;
    border-radius: var(--riff-radius, 8px);
    color: var(--md-sys-color-on-surface-variant, #b9b4c9);
    font-size: clamp(19px, 2.1vw, 30px);
    font-weight: 600;
    line-height: 1.28;
    letter-spacing: -0.01em;
    cursor: pointer;
    opacity: 0.62;
    filter: blur(0.35px);
    transform-origin: left center;
    transition:
      opacity var(--speed-ms, 420ms) var(--ease),
      transform var(--speed-ms, 420ms) var(--ease),
      color var(--speed-ms, 420ms) var(--ease),
      filter var(--speed-ms, 420ms) var(--ease);
  }
  .align-center .riff-lyric-line {
    transform-origin: center center;
  }
  .riff-lyric-line:hover {
    opacity: 0.86;
    background: color-mix(in srgb, var(--md-sys-color-on-surface, #fff) 5%, transparent);
  }
  .riff-lyric-line.past {
    opacity: 0.48;
    filter: none;
  }
  .riff-lyric-line.active {
    opacity: 1;
    color: var(--md-sys-color-on-surface, #f2f2ee);
    filter: none;
    transform: translateX(2px) scale(1.02);
  }
  .align-center .riff-lyric-line.active {
    transform: scale(1.03);
  }
  .line-inner {
    display: inline;
    position: relative;
    background-repeat: no-repeat;
    background-size: 0% 100%;
    transition: background-size var(--speed-ms, 420ms) var(--ease), color var(--speed-ms, 420ms) var(--ease);
  }
  .riff-lyric-line.active .line-inner {
    color: var(--md-sys-color-on-surface, #f2f2ee);
  }
  /* Word mode gradient: clip a primary-coloured copy over the line, widened by progress. */
  .line-inner.gradient-mode {
    background-image:
      linear-gradient(90deg, var(--md-sys-color-primary, #b69df8), var(--md-sys-color-primary, #b69df8)),
      linear-gradient(90deg, var(--md-sys-color-on-surface, #f2f2ee), var(--md-sys-color-on-surface, #f2f2ee));
    background-size: calc(var(--p, 0) * 100%) 100%, 100% 100%;
    background-repeat: no-repeat;
    -webkit-background-clip: text;
    background-clip: text;
    color: transparent;
    -webkit-text-fill-color: transparent;
  }
  .word-mode {
    display: inline;
  }
  .lyric-word {
    display: inline-block;
    white-space: pre;
    position: relative;
    transition: color 160ms var(--ease), opacity 160ms var(--ease), transform 160ms var(--ease);
  }
  .word-style .lyric-word {
    color: color-mix(in srgb, var(--md-sys-color-on-surface, #f2f2ee) 42%, transparent);
  }
  .word-style .lyric-word.passed {
    color: var(--md-sys-color-primary, #b69df8);
  }
  .word-style .lyric-word.singing {
    color: var(--md-sys-color-on-surface, #fff);
    transform: translateY(-1px);
  }
  .lyric-word.word-highlight {
    white-space: pre;
  }
  .lyric-word.word-highlight::after {
    content: "";
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0.08em;
    height: 2px;
    border-radius: 2px;
    background: var(--md-sys-color-primary, #b69df8);
    transform: scaleX(var(--wp, 0));
    transform-origin: left center;
    opacity: 0.7;
  }
  .riff-plain-line {
    margin: 0 0 0.8em;
    font-size: clamp(16px, 1.7vw, 21px);
    line-height: 1.55;
    color: var(--md-sys-color-on-surface, #f2f2ee);
    opacity: 0.92;
  }
  .riff-plain-line.empty {
    height: 0.6em;
  }
  .riff-plain-empty {
    opacity: 0.55;
    font-size: 15px;
  }
</style>
