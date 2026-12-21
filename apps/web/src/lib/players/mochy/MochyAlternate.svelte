<script lang="ts">
  import MochyCover from "./MochyCover.svelte";
  import MochyIcon from "./MochyIcon.svelte";
  import MochyLyrics from "./MochyLyrics.svelte";
  import MochyProgress from "./MochyProgress.svelte";
  import MochyTransport from "./MochyTransport.svelte";
  import { formatTime, rememberStyleTones } from "./themes.ts";
  import type { MochyLyricsInput, MochyOptions, MochyTrack, PlayerStyle } from "./types.ts";

  let {
    style,
    track = null,
    queue = [],
    queueIndex = 0,
    playing = false,
    positionMs = 0,
    durationMs = 0,
    lyrics = null,
    options,
    reducedMotion = false,
    isLandscape = false,
    liked = false,
    shuffle = false,
    repeat = "off",
    onPlayPause,
    onNext,
    onPrev,
    onSeek,
    onSelectTrack,
    onLike,
    onShuffle,
    onRepeat,
    onClose,
    onRequestStyle,
    onOpenQueue,
  }: {
    style: "POSTER" | "TIMELINE" | "LYRICS";
    track?: MochyTrack | null;
    queue?: MochyTrack[];
    queueIndex?: number;
    playing?: boolean;
    positionMs?: number;
    durationMs?: number;
    lyrics?: MochyLyricsInput | null;
    options: MochyOptions;
    reducedMotion?: boolean;
    isLandscape?: boolean;
    liked?: boolean;
    shuffle?: boolean;
    repeat?: "off" | "all" | "one";
    onPlayPause?: () => void;
    onNext?: () => void;
    onPrev?: () => void;
    onSeek?: (positionMs: number) => void;
    onSelectTrack?: (index: number, track: MochyTrack) => void;
    onLike?: () => void;
    onShuffle?: () => void;
    onRepeat?: () => void;
    onClose?: () => void;
    onRequestStyle?: (delta: -1 | 1) => void;
    onOpenQueue?: () => void;
  } = $props();

  let menuOpen = $state(false);
  let gestureStartX = $state<number | null>(null);
  let gestureStartY = $state<number | null>(null);
  let gestureMoved = $state(false);

  const seed = $derived(`${track?.title ?? ""}:${track?.artist ?? ""}`);
  const tones = $derived(rememberStyleTones(seed));
  const effectiveDuration = $derived(durationMs || track?.durationMs || 0);
  const progress = $derived(effectiveDuration > 0 ? Math.min(1, Math.max(0, positionMs / effectiveDuration)) : 0);
  const bars = [0.3, 0.62, 0.45, 0.86, 0.54, 0.72, 0.38, 0.94, 0.6, 0.42, 0.78, 0.5, 0.88, 0.34, 0.64, 0.48];

  const styleLabel = $derived(style === "POSTER" ? "Poster" : style === "TIMELINE" ? "Timeline" : "Lyrics");

  function onStagePointerDown(event: PointerEvent) {
    const target = event.target as HTMLElement;
    if (target.closest("button, input, a, .mochy-alt__menu")) return;
    gestureStartX = event.clientX;
    gestureStartY = event.clientY;
    gestureMoved = false;
  }

  function onStagePointerUp(event: PointerEvent) {
    if (gestureStartX === null || gestureStartY === null) return;
    const dx = event.clientX - gestureStartX;
    const dy = event.clientY - gestureStartY;
    gestureStartX = null;
    gestureStartY = null;
    if (Math.abs(dx) > 64 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      gestureMoved = true;
      onRequestStyle?.(dx < 0 ? 1 : -1);
    } else if (Math.abs(dx) < 10 && Math.abs(dy) < 10) {
      onPlayPause?.();
    }
  }

  function onStagePointerCancel() {
    gestureStartX = null;
    gestureStartY = null;
  }
</script>

<div
  class={`mochy-alt mochy-alt--${style.toLowerCase()}`}
  class:mochy-alt--landscape={isLandscape}
  class:mochy-alt--playing={playing}
  style:--mochy-accent={tones.accent}
  style:--mochy-ink={tones.ink}
  style:--mochy-ink-soft={tones.inkSoft}
  style:--mochy-chip={tones.chip}
  style:--mochy-played={tones.played}
  style:--mochy-remaining={tones.remaining}
  onpointerdown={onStagePointerDown}
  onpointerup={onStagePointerUp}
  onpointercancel={onStagePointerCancel}
>
  <div class="mochy-alt__stage" aria-hidden="true"></div>

  <header class="mochy-alt__top">
    <button type="button" class="mochy-alt__icon-btn" aria-label="Previous style" onclick={() => onRequestStyle?.(-1)}>
      <MochyIcon name="chevronLeft" size={20} />
    </button>
    <button type="button" class="mochy-alt__style-chip" onclick={() => (menuOpen = !menuOpen)} aria-expanded={menuOpen}>
      {styleLabel}
      <MochyIcon name={menuOpen ? "chevronUp" : "chevronDown"} size={15} />
    </button>
    <div class="mochy-alt__top-right">
      <button type="button" class="mochy-alt__icon-btn" aria-label="Like" class:mochy-alt__icon-btn--on={liked} onclick={onLike}>
        <MochyIcon name="heart" size={19} />
      </button>
      <button type="button" class="mochy-alt__icon-btn" aria-label="Next style" onclick={() => onRequestStyle?.(1)}>
        <MochyIcon name="chevronRight" size={20} />
      </button>
      {#if onClose}
        <button type="button" class="mochy-alt__icon-btn" aria-label="Close player" onclick={onClose}>
          <MochyIcon name="close" size={19} />
        </button>
      {/if}
    </div>
  </header>

  {#if menuOpen}
    <div class="mochy-alt__menu mochy-popover" role="menu">
      <button type="button" class="mochy-popover__row" onclick={() => { menuOpen = false; onOpenQueue?.(); }}>
        <MochyIcon name="queue" size={18} /><span>Open queue · {queue.length}</span>
      </button>
      <button type="button" class="mochy-popover__row" onclick={() => { menuOpen = false; onRequestStyle?.(-1); }}>
        <MochyIcon name="chevronLeft" size={18} /><span>Previous style</span>
      </button>
      <button type="button" class="mochy-popover__row" onclick={() => { menuOpen = false; onRequestStyle?.(1); }}>
        <MochyIcon name="chevronRight" size={18} /><span>Next style</span>
      </button>
      <button type="button" class="mochy-popover__row" onclick={onShuffle}>
        <MochyIcon name="shuffle" size={18} /><span>Shuffle {shuffle ? "on" : "off"}</span>
      </button>
      <button type="button" class="mochy-popover__row" onclick={onRepeat}>
        <MochyIcon name={repeat === "one" ? "repeatOne" : "repeat"} size={18} /><span>Repeat: {repeat}</span>
      </button>
    </div>
  {/if}

  {#if style === "POSTER"}
    <section class="mochy-poster">
      <div class="mochy-poster__disc-wrap">
        <div class="mochy-poster__disc" class:mochy-poster__disc--spinning={playing && !reducedMotion}>
          <MochyCover
            coverStyle="DISC_BIG_FULL"
            discRotating={false}
            {track}
            size="100%"
            {reducedMotion}
          />
        </div>
        <div class="mochy-poster__ring" aria-hidden="true"></div>
      </div>

      <div class="mochy-poster__body">
        <div class="mochy-poster__meta">
          <span class="mochy-poster__eyebrow">Now playing</span>
          <h1 class="mochy-poster__title">{track?.title ?? "Nothing playing"}</h1>
          <p class="mochy-poster__artist">{[track?.artist, track?.album].filter(Boolean).join(" — ") || "Unknown artist"}</p>
        </div>

        <div class="mochy-poster__pills">
          <button type="button" class="mochy-poster__pill mochy-poster__pill--square" aria-label="Queue" onclick={onOpenQueue}>
            <MochyIcon name="queue" size={20} />
          </button>
          <button type="button" class="mochy-poster__pill mochy-poster__pill--ring" aria-label={liked ? "Unlike" : "Like"} onclick={onLike}>
            <MochyIcon name="heart" size={20} color={liked ? tones.accent : "currentColor"} />
          </button>
          <button type="button" class="mochy-poster__pill mochy-poster__pill--wide" onclick={onShuffle} aria-pressed={shuffle}>
            <MochyIcon name="shuffle" size={18} /> Shuffle
          </button>
          <button type="button" class="mochy-poster__pill mochy-poster__pill--wide" onclick={onRepeat}>
            <MochyIcon name={repeat === "one" ? "repeatOne" : "repeat"} size={18} /> {repeat === "off" ? "Repeat" : repeat === "all" ? "All" : "One"}
          </button>
        </div>

        {#if options.posterVisualizer}
          <div class="mochy-poster__visualizer" aria-hidden="true">
            {#each bars as level, index (index)}
              <span
                style:--bar={String(level)}
                style:animation-delay={`${(index % 7) * 80}ms`}
                style:animation-duration={`${700 + (index % 5) * 140}ms`}
              ></span>
            {/each}
          </div>
        {/if}

        <div class="mochy-poster__progress">
          <MochyProgress
            {positionMs}
            durationMs={effectiveDuration}
            {playing}
            variant="split"
            showTimes
            endTimestamp={options.endTimestamp}
            onSeek={onSeek}
            {reducedMotion}
          />
        </div>

        <MochyTransport
          {playing}
          buttonsStyle={options.buttonsStyle === "DEFAULT" ? "PRIMARY" : options.buttonsStyle}
          transportLayout={options.transportLayout}
          {shuffle}
          {repeat}
          accent={tones.accent}
          onPlayPause={onPlayPause}
          onNext={onNext}
          onPrev={onPrev}
          onShuffle={onShuffle}
          onRepeat={onRepeat}
        />
      </div>
    </section>
  {:else if style === "TIMELINE"}
    <section class="mochy-timeline">
      <div class="mochy-timeline__header">
        <MochyCover coverStyle="SQUARED" {track} size="56px" radius={16} />
        <div class="mochy-timeline__ident">
          <h1>{track?.title ?? "Nothing playing"}</h1>
          <p>{track?.artist ?? "Unknown artist"}{track?.album ? ` · ${track.album}` : ""}</p>
        </div>
        <button type="button" class="mochy-alt__icon-btn" aria-label="Queue" onclick={onOpenQueue}>
          <MochyIcon name="queue" size={20} />
        </button>
      </div>

      <div class="mochy-timeline__clock-wrap">
        <div class="mochy-timeline__clock" aria-live="off">
          <span class="mochy-timeline__elapsed">{formatTime(positionMs)}</span>
          <span class="mochy-timeline__total">{formatTime(effectiveDuration)}</span>
        </div>
        <div class="mochy-timeline__icon" class:mochy-timeline__icon--playing={playing}>
          <MochyIcon name={playing ? "pause" : "play"} size={30} />
        </div>
      </div>

      <div class="mochy-timeline__report" aria-hidden="true">
        <div class="mochy-timeline__report-half mochy-timeline__report-half--played" style:width={`${progress * 100}%`}>
          <span>PLAYED</span>
          <strong>{Math.round(progress * 100)}%</strong>
        </div>
        <div class="mochy-timeline__report-half mochy-timeline__report-half--remaining" style:width={`${(1 - progress) * 100}%`}>
          <strong>{formatTime(Math.max(0, effectiveDuration - positionMs))}</strong>
          <span>REMAINING</span>
        </div>
      </div>

      <div class="mochy-timeline__scrub">
        <MochyProgress
          {positionMs}
          durationMs={effectiveDuration}
          {playing}
          variant="thick"
          showThumbs
          onSeek={onSeek}
          {reducedMotion}
        />
      </div>

      {#if options.showLyrics && lyrics}
        <div class="mochy-timeline__lyrics">
          <MochyLyrics {lyrics} {positionMs} {playing} {options} {reducedMotion} variant="inline" onSeek={onSeek} />
        </div>
      {/if}

      <MochyTransport
        {playing}
        buttonsStyle="DEFAULT"
        transportLayout={options.transportLayout}
        {shuffle}
        {repeat}
        accent={tones.accent}
        onPlayPause={onPlayPause}
        onNext={onNext}
        onPrev={onPrev}
        onShuffle={onShuffle}
        onRepeat={onRepeat}
        class="mochy-timeline__transport"
      />
    </section>
  {:else}
    <section class="mochy-lyricstyle">
      <div class="mochy-lyricstyle__header">
        <MochyCover coverStyle="DISC_SMALL_FULL" {track} size="64px" discRotating={options.discRotating} {playing} {reducedMotion} />
        <div class="mochy-lyricstyle__ident">
          <h1>{track?.title ?? "Nothing playing"}</h1>
          <p>{track?.artist ?? "Unknown artist"}</p>
        </div>
        <button type="button" class="mochy-alt__icon-btn" aria-label="Queue" onclick={onOpenQueue}>
          <MochyIcon name="queue" size={20} />
        </button>
      </div>

      <div class="mochy-lyricstyle__lyrics">
        <MochyLyrics
          {lyrics}
          {positionMs}
          {playing}
          {options}
          {reducedMotion}
          variant="stage"
          onSeek={onSeek}
          onTitle={onPlayPause}
        />
      </div>

      <div class="mochy-lyricstyle__footer">
        <MochyProgress
          {positionMs}
          durationMs={effectiveDuration}
          {playing}
          variant="line"
          showThumbs
          onSeek={onSeek}
          {reducedMotion}
        />
        <div class="mochy-lyricstyle__times">
          <span>{formatTime(positionMs)}</span>
          <span>{options.endTimestamp === "TIME_LEFT" ? `-${formatTime(Math.max(0, effectiveDuration - positionMs))}` : formatTime(effectiveDuration)}</span>
        </div>
        <MochyTransport
          {playing}
          buttonsStyle={options.buttonsStyle}
          transportLayout={options.transportLayout}
          {shuffle}
          {repeat}
          accent={tones.accent}
          onPlayPause={onPlayPause}
          onNext={onNext}
          onPrev={onPrev}
          onShuffle={onShuffle}
          onRepeat={onRepeat}
        />
      </div>
    </section>
  {/if}

  <div class="mochy-alt__queue-strip" class:mochy-alt__queue-strip--hidden={queue.length < 2}>
    {#each queue.slice(0, 6) as item, index (item.id ?? `${item.title}:${index}`)}
      <button
        type="button"
        class="mochy-alt__queue-dot"
        class:mochy-alt__queue-dot--active={index === queueIndex}
        aria-label={`Play ${item.title}`}
        onclick={() => onSelectTrack?.(index, item)}
      ></button>
    {/each}
  </div>
</div>
