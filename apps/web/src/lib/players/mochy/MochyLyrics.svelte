<script lang="ts">
  import { tick } from "svelte";
  import {
    activeLineIndex,
    clamp,
    normalizeLyrics,
    type MochyLyricsInput,
  } from "./themes.ts";
  import type { MochyLyricLine, MochyOptions, MochyWord } from "./types.ts";

  let {
    lyrics = null,
    positionMs = 0,
    playing = false,
    options,
    variant = "stage",
    reducedMotion = false,
    onSeek,
    onTitle,
  }: {
    lyrics?: MochyLyricsInput | MochyLyricLine[] | string | null;
    positionMs?: number;
    playing?: boolean;
    options: Pick<
      MochyOptions,
      | "lyricsAnimationStyle"
      | "lyricsMotionStyle"
      | "lyricsTextSize"
      | "lyricsLineSpacing"
      | "lyricsTextPosition"
      | "lyricsClick"
      | "lyricsScroll"
      | "lyricsGlowEffect"
      | "lyricsHighBloom"
      | "lyricsSoftLight"
      | "lyricsWaveAnimation"
      | "appleMusicLyricsBlur"
      | "lyricsStandardBlur"
      | "translateLyrics"
      | "syncLyricsToVideo"
      | "showLyrics"
      | "lyricsReadingScript"
    >;
    variant?: "stage" | "pane" | "tile" | "inline" | "compact";
    reducedMotion?: boolean;
    onSeek?: (positionMs: number) => void;
    onTitle?: () => void;
  } = $props();

  let normalized = $derived(normalizeLyrics(lyrics));
  let lines = $derived(normalized?.lines ?? []);
  let synced = $derived(Boolean(normalized?.synced));
  let wordLevel = $derived(Boolean(normalized?.wordLevel));
  let active = $derived(synced ? activeLineIndex(lines, positionMs) : -1);
  let scrollRef = $state<HTMLDivElement | null>(null);
  let lastActive = $state(-1);

  const anim = $derived(options.lyricsAnimationStyle);
  const motion = $derived(
    reducedMotion || options.lyricsMotionStyle === "PLAIN"
      ? "plain"
      : options.lyricsMotionStyle === "BORING"
        ? "boring"
        : options.lyricsMotionStyle === "LEGACY"
          ? "legacy"
          : "motion",
  );
  const isWordSweep = $derived(
    anim === "KARAOKE" ||
      anim === "APPLE" ||
      anim === "APPLE_V2" ||
      anim === "MOCHY_1" ||
      anim === "LYRICS_V2" ||
      anim === "METRO_LYRICS",
  );
  const lineSweep = $derived(
    anim === "APPLE" ||
      anim === "APPLE_V2" ||
      anim === "MOCHY_1" ||
      anim === "LYRICS_V2" ||
      anim === "METRO_LYRICS" ||
      anim === "KARAOKE",
  );

  function lineEnd(index: number): number {
    const line = lines[index];
    if (!line) return positionMs;
    if (typeof line.end === "number" && line.end > (line.t ?? 0)) return line.end;
    const next = lines[index + 1];
    if (next && typeof next.t === "number" && typeof line.t === "number" && next.t > line.t) {
      return next.t;
    }
    return (line.t ?? 0) + 4200;
  }

  function lineProgress(index: number): number {
    const line = lines[index];
    if (!line || typeof line.t !== "number") return 0;
    const end = lineEnd(index);
    return clamp((positionMs - line.t) / Math.max(1, end - line.t), 0, 1);
  }

  function wordProgress(word: MochyWord, next: MochyWord | undefined, index: number): number {
    if (positionMs < word.t) return 0;
    const end =
      word.end > word.t
        ? Math.min(word.end, next && next.t > word.t ? next.t : word.end)
        : (next?.t ?? word.t + 420);
    if (positionMs >= end) return 1;
    return clamp((positionMs - word.t) / Math.max(1, end - word.t), 0, 1);
  }

  function wordState(word: MochyWord, next: MochyWord | undefined, index: number): string {
    if (positionMs < word.t) return "upcoming";
    const progress = wordProgress(word, next, index);
    return progress >= 1 ? "done" : "active";
  }

  $effect(() => {
    if (!options.lyricsScroll || !synced || !scrollRef || active === lastActive) return;
    lastActive = active;
    void tick().then(() => {
      const el = scrollRef?.querySelector<HTMLElement>(`[data-lyric-line="${active}"]`);
      if (!el) return;
      el.scrollIntoView({
        block: variant === "inline" ? "nearest" : "center",
        behavior: reducedMotion || motion === "plain" ? "auto" : "smooth",
      });
    });
  });

  function seekToLine(line: MochyLyricLine) {
    if (!options.lyricsClick || typeof line.t !== "number" || !onSeek) return;
    onSeek(Math.max(0, line.t));
  }

  function readingText(line: MochyLyricLine): string | null {
    if (!options.translateLyrics) return null;
    const alt = line.background?.[0]?.text;
    return alt && alt !== line.text ? alt : null;
  }
</script>

<div
  class={`mochy-lyrics mochy-lyrics--${variant} mochy-lyrics--anim-${anim.toLowerCase()} mochy-lyrics--motion-${motion} mochy-lyrics--pos-${options.lyricsTextPosition.toLowerCase()}`}
  class:mochy-lyrics--glow={options.lyricsGlowEffect}
  class:mochy-lyrics--bloom={options.lyricsHighBloom}
  class:mochy-lyrics--soft={options.lyricsSoftLight}
  class:mochy-lyrics--wave={options.lyricsWaveAnimation}
  class:mochy-lyrics--blur={options.appleMusicLyricsBlur && anim.startsWith("APPLE")}
  class:mochy-lyrics--blur-std={options.lyricsStandardBlur && variant !== "inline"}
  class:mochy-lyrics--word={wordLevel && isWordSweep}
  class:mochy-lyrics--playing={playing}
  bind:this={scrollRef}
  style:--mochy-lyric-size={`${options.lyricsTextSize}px`}
  style:--mochy-lyric-leading={String(options.lyricsLineSpacing)}
  style:--mochy-lyric-position={options.lyricsTextPosition.toLowerCase()}
>
  {#if !normalized || lines.length === 0}
    {#if variant === "stage" || variant === "pane"}
      <div class="mochy-lyrics__empty">
        <span class="mochy-lyrics__empty-title" role="button" tabindex="0" onclick={onTitle}>
          {synced ? "No lyrics for this track" : "Lyrics"}
        </span>
        <span class="mochy-lyrics__empty-note">
          {synced ? "Instrumental or not submitted yet" : "Plain lyrics are not available"}
        </span>
      </div>
    {/if}
  {:else if !synced}
    <div class="mochy-lyrics__plain">
      {#each lines as line, index (index)}
        <p class="mochy-lyrics__plain-line">{line.text}</p>
      {/each}
    </div>
  {:else}
    <div class="mochy-lyrics__list" class:mochy-lyrics__list--center={options.lyricsTextPosition === "CENTER"}>
      {#each lines as line, index (index)}
        {@const distance = Math.abs(index - active)}
        {@const isActive = index === active}
        {@const alt = readingText(line)}
        <button
          type="button"
          class="mochy-lyrics__line"
          class:mochy-lyrics__line--active={isActive}
          class:mochy-lyrics__line--near={distance === 1}
          class:mochy-lyrics__line--far={distance > 1}
          class:mochy-lyrics__line--past={index < active}
          data-lyric-line={index}
          disabled={!options.lyricsClick || typeof line.t !== "number"}
          onclick={() => seekToLine(line)}
          style:--line-progress={String(lineSweep ? lineProgress(index) : 0)}
        >
          {#if line.text}
            {#if wordLevel && line.words?.length}
              <span class="mochy-lyrics__line-text mochy-lyrics__line-text--words">
                {#each line.words as word, wi (wi)}
                  {@const next = line.words[wi + 1]}
                  <span
                    class={`mochy-lyrics__word mochy-lyrics__word--${wordState(word, next, wi)}`}
                    style:--word-progress={String(wordProgress(word, next, wi))}
                  >{word.text}{wi < (line.words?.length ?? 0) - 1 ? " " : ""}</span>
                {/each}
              </span>
            {:else}
              <span class="mochy-lyrics__line-text">{line.text}</span>
            {/if}
          {:else}
            <span class="mochy-lyrics__dots" aria-label="Instrumental">
              <i></i><i></i><i></i>
            </span>
          {/if}
          {#if alt}
            <span class="mochy-lyrics__translation">{alt}</span>
          {/if}
          {#if isActive && line.background && line.background.length > 1 && options.translateLyrics}
            {#each line.background.slice(1) as bg, bi (bi)}
              <span class="mochy-lyrics__translation">{bg.text}</span>
            {/each}
          {/if}
        </button>
      {/each}
    </div>
  {/if}
</div>
