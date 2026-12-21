<script lang="ts">
  import { tick } from 'svelte';
  import SonoraIcon from './SonoraIcon.svelte';
  import {
    sonoraTrackTitle,
    type SonoraLyricLine,
    type SonoraLyrics,
    type SonoraLyricsCredits,
    type SonoraOptions,
    type SonoraTrack,
  } from './types';

  const FADE = 96;
  const VERSE_FADE = 1.25;
  const PAST_OPACITY = 0.4;
  const AHEAD_OPACITY = 0.6;
  const INACTIVE_BLUR = '0.13rem';
  const VERSE_SIDE_PADDING = 0.45;
  const PIN_RATIO = 0.3;
  const LAG = 24;
  const INSTRUMENTAL_BREAK_MS = 5000;
  const SWELL = 0.1;
  const PLAIN_LYRICS_GROWTH = 1.15;

  let {
    track = null,
    lyrics = null,
    positionMs = 0,
    durationMs = 0,
    lyricsOptions,
    isLoading = false,
    variant = 'panel',
    playing = false,
    onseek,
    oncredit,
  }: {
    track?: SonoraTrack | null;
    lyrics?: SonoraLyrics | null;
    positionMs?: number;
    durationMs?: number;
    lyricsOptions: SonoraOptions['lyrics'];
    isLoading?: boolean;
    variant?: 'panel' | 'fullscreen';
    playing?: boolean;
    onseek?: (positionMs: number) => void;
    oncredit?: (credits: SonoraLyricsCredits) => void;
  } = $props();

  let scrollEl = $state<HTMLDivElement | null>(null);
  let lineEls = $state<Record<number, HTMLDivElement | null>>({});

  function lineStart(line: SonoraLyricLine): number | null {
    const value = line.startMs ?? line.startTime;
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
  }

  function lineEnd(line: SonoraLyricLine): number | null {
    const value = line.endMs ?? line.endTime;
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
  }

  function wordStart(word: { startMs?: number; startTime?: number }): number | null {
    const value = word.startMs ?? word.startTime;
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
  }

  function wordEnd(word: { endMs?: number; endTime?: number }): number | null {
    const value = word.endMs ?? word.endTime;
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
  }

  const scale = $derived(
    variant === 'fullscreen' ? lyricsOptions.fullscreenScale : lyricsOptions.panelScale,
  );

  const lines = $derived.by(() => {
    const raw = lyrics?.lines ?? [];
    return raw.filter((line) => line.text !== undefined || line.instrumental || (line.words && line.words.length > 0));
  });

  const isSynced = $derived(
    lyrics?.synced === true ||
      lyrics?.wordSynced === true ||
      lines.some((line) => lineStart(line) !== null),
  );

  const isWordSynced = $derived(
    lyrics?.wordSynced === true ||
      (lyricsOptions.preferWordSynced && lines.some((line) => (line.words?.length ?? 0) > 0)),
  );

  const plainSource = $derived(lyrics?.plainText ?? '');

  // Resolve end times and build synced entries with interlude breaks.
  const syncedLines = $derived.by(() => {
    const out: Array<{ line: SonoraLyricLine; startMs: number; endMs: number; index: number }> = [];
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      const start = lineStart(line);
      if (start === null) continue;
      out.push({ line, startMs: start, endMs: Number.NaN, index: out.length });
    }
    out.sort((a, b) => a.startMs - b.startMs);
    for (let i = 0; i < out.length; i += 1) {
      const explicitEnd = lineEnd(out[i].line);
      if (explicitEnd !== null && explicitEnd > out[i].startMs) out[i].endMs = explicitEnd;
      else if (out[i + 1]) out[i].endMs = out[i + 1].startMs;
      else out[i].endMs = out[i].startMs + 4000;
      if (out[i].endMs <= out[i].startMs) out[i].endMs = out[i].startMs + 100;
    }
    return out;
  });

  type LyricEntry =
    | { kind: 'break'; fromMs: number; toMs: number }
    | { kind: 'line'; index: number };

  const entries = $derived.by(() => {
    const list: LyricEntry[] = [];
    let prevEnd = 0;
    for (let i = 0; i < syncedLines.length; i += 1) {
      const entry = syncedLines[i];
      if (entry.startMs - prevEnd >= INSTRUMENTAL_BREAK_MS) {
        list.push({ kind: 'break', fromMs: prevEnd, toMs: entry.startMs });
      }
      if (entry.line.instrumental) {
        list.push({ kind: 'break', fromMs: entry.startMs, toMs: entry.endMs });
      } else {
        list.push({ kind: 'line', index: i });
      }
      prevEnd = entry.endMs;
    }
    return list;
  });

  const activeIndex = $derived.by(() => {
    let active = -1;
    for (let i = 0; i < syncedLines.length; i += 1) {
      if (syncedLines[i].startMs <= positionMs && !syncedLines[i].line.instrumental) active = i;
      else if (syncedLines[i].startMs > positionMs) break;
    }
    return active;
  });

  function scrollActiveIntoView(smooth = true) {
    const scroller = scrollEl;
    const el = lineEls[activeIndex];
    if (!scroller || !el) return;
    const target = el.offsetTop - scroller.clientHeight * PIN_RATIO + el.offsetHeight / 2 + LAG * 0.1;
    scroller.scrollTo({
      top: Math.max(0, target),
      behavior: smooth && playing ? 'smooth' : 'auto',
    });
  }

  $effect(() => {
    void activeIndex;
    if (!isSynced) return;
    void tick().then(() => scrollActiveIntoView(true));
  });

  function lineProgress(startMs: number, endMs: number): number {
    if (endMs <= startMs) return 1;
    return Math.min(1, Math.max(0, (positionMs - startMs) / (endMs - startMs)));
  }

  function stateFor(index: number): 'past' | 'active' | 'ahead' {
    if (index < activeIndex) return 'past';
    if (index === activeIndex) return 'active';
    return 'ahead';
  }

  const activeEntry = $derived(activeIndex >= 0 ? syncedLines[activeIndex] : null);

  // Word timings for the active line, falling back to even character distribution.
  function wordFill(
    line: SonoraLyricLine,
    startMs: number,
    endMs: number,
    wordIndex: number,
    wordCount: number,
    word: { text: string; startMs?: number; endMs?: number; startTime?: number; endTime?: number },
  ): { progress: number; active: boolean } {
    const explicitStart = wordStart(word);
    const explicitEnd = wordEnd(word);
    if (explicitStart !== null && explicitStart > 0 && explicitEnd !== null && explicitEnd >= explicitStart) {
      const progress = explicitEnd > explicitStart ? Math.min(1, Math.max(0, (positionMs - explicitStart) / (explicitEnd - explicitStart))) : positionMs >= explicitStart ? 1 : 0;
      return { progress, active: positionMs >= explicitStart };
    }
    const totalChars = line.words?.reduce((sum, item) => sum + Math.max(1, item.text.length), 0) || 1;
    let charCursor = 0;
    for (let i = 0; i < wordIndex; i += 1) charCursor += Math.max(1, line.words?.[i]?.text.length ?? 1);
    const wStart = startMs + ((endMs - startMs) * charCursor) / totalChars;
    const wEnd = startMs + ((endMs - startMs) * (charCursor + Math.max(1, word.text.length))) / totalChars;
    const progress = wEnd > wStart ? Math.min(1, Math.max(0, (positionMs - wStart) / (wEnd - wStart))) : 1;
    return { progress, active: positionMs >= wStart };
  }

  const plainLines = $derived(
    lines.length > 0 && plainSource.length === 0
      ? lines.map((line) => line.text ?? '').filter(Boolean)
      : plainSource.split('\n'),
  );

  const plainScrollTop = $derived.by(() => {
    if (!lyricsOptions.scrollPlain || !isSynced) return 0;
    const scroller = scrollEl;
    if (!scroller) return 0;
    const max = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
    const progress = durationMs > 0 ? Math.min(1, Math.max(0, positionMs / durationMs)) : 0;
    return max * progress * PLAIN_LYRICS_GROWTH;
  });

  const credits = $derived(lyrics?.credits ?? (lyrics?.source ? { source: lyrics.source } : null));
  const creditParts = $derived.by(() => {
    const c = credits;
    if (!c) return [] as string[];
    const parts: string[] = [];
    if (c.source) parts.push(`Source: ${c.source}`);
    if (c.provider && c.provider !== c.source) parts.push(`Provider: ${c.provider}`);
    if (c.attribution) parts.push(c.attribution);
    if (c.submitter) parts.push(`Submitted by ${c.submitter}`);
    if (c.writers && c.writers.length > 0) parts.push(`Writers: ${c.writers.join(', ')}`);
    return parts;
  });

  const verseSize = $derived(
    variant === 'fullscreen'
      ? `clamp(1.25rem, calc(2.15rem * ${scale}), 4.3rem)`
      : `clamp(1rem, calc(1.28rem * ${scale}), 2.4rem)`,
  );

  const empty = $derived(!isLoading && lines.length === 0 && plainSource.trim().length === 0 && !lyrics?.instrumental);
</script>

<div
  class="sonora-lyrics sonora-lyrics--{variant}"
  data-testid="sonora-lyrics"
  style="--sonora-lyrics-scale: {scale}; --sonora-verse-size: {verseSize}; --sonora-fade: {FADE}px"
>
  {#if !lyricsOptions.enabled}
    <div class="sonora-lyrics-message">
      <SonoraIcon name="mic" size={28} />
      <span>Lyrics are turned off</span>
    </div>
  {:else if !track}
    <div class="sonora-lyrics-message">
      <SonoraIcon name="mic" size={28} />
      <span>Nothing playing</span>
    </div>
  {:else if isLoading}
    <div class="sonora-lyrics-loading">
      {#each Array(7) as _, i}
        <div class="sonora-lyrics-skeleton" style="width: {[82, 64, 74, 58, 78, 66, 48][i % 7]}%"></div>
      {/each}
    </div>
  {:else if lyrics?.instrumental}
    <div class="sonora-lyrics-message" data-testid="sonora-lyrics-instrumental">
      <div class="sonora-interlude-dots sonora-interlude-dots--large">
        <span></span><span></span><span></span>
      </div>
      <span>Instrumental</span>
      <span class="sonora-lyrics-sub">{sonoraTrackTitle(track)}</span>
    </div>
  {:else if empty}
    <div class="sonora-lyrics-message">
      <SonoraIcon name="mic" size={28} />
      <span>No lyrics for this track</span>
      <span class="sonora-lyrics-sub">{sonoraTrackTitle(track)}</span>
    </div>
  {:else if !isSynced}
    <div
      class="sonora-lyrics-scroll sonora-lyrics-plain"
      bind:this={scrollEl}
      style="--sonora-plain-shift: {plainScrollTop}px"
    >
      <div class="sonora-lyrics-plain-inner" style="transform: translateY(calc(-1 * var(--sonora-plain-shift)))">
        {#each plainLines as line}
          {#if line.trim().length === 0}
            <div class="sonora-plain-gap"></div>
          {:else}
            <p class="sonora-plain-line">{line}</p>
          {/if}
        {/each}
        {#if creditParts.length > 0}
          <button type="button" class="sonora-lyrics-credits" onclick={() => oncredit?.(credits ?? {})}>
            {#each creditParts as part, i}
              <span>{part}</span>
            {/each}
          </button>
        {/if}
      </div>
    </div>
  {:else}
    <div class="sonora-lyrics-scroll" bind:this={scrollEl} data-testid="sonora-lyrics-scroll">
      <div class="sonora-lyrics-inner" style="padding-left: {VERSE_SIDE_PADDING}rem; padding-right: {VERSE_SIDE_PADDING}rem">
        <div class="sonora-lyrics-top-pad"></div>
        {#each entries as entry (`${entry.kind}-${entry.kind === 'break' ? entry.fromMs : entry.index}`)}
          {#if entry.kind === 'break'}
            {@const span = Math.max(1, entry.toMs - entry.fromMs)}
            {@const p = Math.min(1, Math.max(0, (positionMs - entry.fromMs) / span))}
            {@const active = positionMs >= entry.fromMs && positionMs < entry.toMs}
            <div class="sonora-interlude" data-active={active} aria-hidden="true">
              {#each [0, 1, 2] as dot}
                <span class="sonora-interlude-dot" style="--dot-progress: {Math.min(1, Math.max(0, p * 3 - dot))}"></span>
              {/each}
            </div>
          {:else}
            {@const sl = syncedLines[entry.index]}
            {@const state = stateFor(entry.index)}
            {@const progress = state === 'active' ? lineProgress(sl.startMs, sl.endMs) : state === 'past' ? 1 : 0}
            <div
              class="sonora-verse sonora-verse--{state}"
              class:sonora-verse--blurred={lyricsOptions.blur && state !== 'active'}
              class:sonora-verse--karaoke={lyricsOptions.karaoke && isWordSynced && state === 'active'}
              data-state={state}
              data-testid="sonora-lyric-line"
              style="--verse-progress: {progress}; opacity: {state === 'past' ? PAST_OPACITY : state === 'ahead' ? AHEAD_OPACITY : 1}; font-size: var(--sonora-verse-size)"
              bind:this={lineEls[entry.index]}
              role="button"
              tabindex="0"
              onclick={() => onseek?.(sl.startMs)}
              onkeydown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  onseek?.(sl.startMs);
                }
              }}
            >
              <div class="sonora-verse-text">
                {#if lyricsOptions.karaoke && isWordSynced && sl.line.words && sl.line.words.length > 0}
                  {#each sl.line.words as word, wi (wi)}
                    {@const fill = state === 'active' ? wordFill(sl.line, sl.startMs, sl.endMs, wi, sl.line.words.length, word) : { progress: state === 'past' ? 1 : 0, active: state === 'past' }}
                    <span
                      class="sonora-word"
                      class:sonora-word--active={fill.active}
                      class:sonora-word--past={state === 'past'}
                      data-testid="sonora-lyric-word"
                      style="--word-progress: {fill.progress}"
                    >{word.text}</span>{#if wi < sl.line.words.length - 1}{' '}{/if}
                  {/each}
                {:else}
                  <span
                    class="sonora-line-sweep"
                    style="--line-progress: {progress}"
                  >{sl.line.text ?? ''}</span>
                {/if}
              </div>
              {#if lyricsOptions.romanized && sl.line.romanization}
                <div class="sonora-verse-romanization">{sl.line.romanization}</div>
              {/if}
              {#if sl.line.translation}
                <div class="sonora-verse-translation">{sl.line.translation}</div>
              {/if}
            </div>
          {/if}
        {/each}
        <div class="sonora-lyrics-bottom-pad"></div>
        {#if creditParts.length > 0}
          <button type="button" class="sonora-lyrics-credits" onclick={() => oncredit?.(credits ?? {})}>
            {#each creditParts as part}
              <span>{part}</span>
            {/each}
          </button>
        {/if}
      </div>
    </div>
  {/if}
</div>
