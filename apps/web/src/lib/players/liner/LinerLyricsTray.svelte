<script lang="ts">
  import LinerPixelMascot from "./LinerPixelMascot.svelte";
  import { overlayLyricCursor } from "./lyrics.ts";
  import type { OverlayLyrics } from "./types.ts";

  // Port of OverlayLyricsTray: slides under the card, line swap from below,
  // word-level gradient sweep, three breathing dots before first line /
  // instrumental breaks, optional pixel mascot.
  let {
    open = false,
    lyrics = null,
    positionMs = 0,
    playing = false,
    mascot = false,
    reducedMotion = false,
  }: {
    open?: boolean;
    lyrics?: OverlayLyrics | null;
    positionMs?: number;
    playing?: boolean;
    mascot?: boolean;
    reducedMotion?: boolean;
  } = $props();

  const cursor = $derived(overlayLyricCursor(lyrics, positionMs));
  const line = $derived(lyrics && cursor.line >= 0 ? lyrics.lines[cursor.line] : null);
  const nextLineT = $derived(
    lyrics && cursor.line >= 0 && cursor.line + 1 < lyrics.lines.length
      ? lyrics.lines[cursor.line + 1]?.t ?? null
      : null,
  );
  const wordLevel = $derived(Boolean(lyrics?.wordLevel && line?.words && line.words.length > 0));

  const sweep = $derived.by(() => {
    if (!line) return 0;
    if (wordLevel && line.words && line.words.length > 0) {
      const index = Math.max(0, cursor.word);
      const word = line.words[index];
      if (!word) return 0;
      const next = line.words[index + 1]?.t ?? Math.max(word.e, word.t + 1);
      const span = Math.max(1, next - word.t);
      const progress = Math.min(1, Math.max(0, (positionMs - word.t) / span));
      return Math.min(100, ((index + progress) / line.words.length) * 100);
    }
    const start = line.t ?? 0;
    const end = nextLineT ?? start + 5000;
    return Math.min(100, Math.max(0, ((positionMs - start) / Math.max(1, end - start)) * 100));
  });

  function wordState(index: number): "past" | "active" | "future" {
    if (!wordLevel) return "active";
    if (index < cursor.word) return "past";
    if (index === cursor.word) return "active";
    return "future";
  }
</script>

<div class="liner-tray" class:liner-tray--open={open} aria-live="off">
  {#if open}
    {#if !line || (!line.text && !(line.words && line.words.length > 0))}
      <div class="liner-tray__line" aria-label="Instrumental break">
        <span class="liner-tray__dots"><span class="liner-tray__dot"></span><span class="liner-tray__dot"></span><span class="liner-tray__dot"></span></span>
      </div>
    {:else if wordLevel && line.words}
      {#key cursor.line}
        <div class="liner-tray__line">
          <span class="liner-tray__text">
            {#each line.words as word, index (index + ":" + word.t)}
              <span
                class="liner-tray__word"
                class:liner-tray__word--past={wordState(index) === "past"}
                class:liner-tray__word--active={wordState(index) === "active"}
                style={wordState(index) === "active" ? `--liner-word-sweep:${Math.max(0, Math.min(100, (sweep - (index / line.words.length) * 100) * line.words.length))}%` : undefined}
              >{word.text}</span>
            {/each}
          </span>
        </div>
      {/key}
    {:else}
      {#key cursor.line}
        <div class="liner-tray__line">
          <span
            class="liner-tray__text liner-tray__text--gradient"
            style={`--liner-sweep:${sweep}%`}
          >{line.text}</span>
        </div>
      {/key}
    {/if}
    {#if mascot}
      <LinerPixelMascot {playing} {reducedMotion} />
    {/if}
  {/if}
</div>
