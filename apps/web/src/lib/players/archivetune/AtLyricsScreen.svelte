<script lang="ts">
  import AtIcons from "./AtIcons.svelte";
  import type {
    ArchiveTuneCustomizationState,
    ArchiveTuneLyricLine,
    ArchiveTunePalette,
    ArchiveTuneTrack,
  } from "./index.ts";

  let {
    track,
    isPlaying = false,
    isLoading = false,
    positionMs = 0,
    durationMs = 0,
    lines = [],
    synced = true,
    settings,
    palette,
    reducedMotion = false,
    onClose,
    onPlayPause,
    onNext,
    onPrevious,
    onSeek,
    onSeekFinished,
    onSettings,
  }: {
    track: ArchiveTuneTrack | null;
    isPlaying?: boolean;
    isLoading?: boolean;
    positionMs?: number;
    durationMs?: number;
    lines?: ArchiveTuneLyricLine[];
    synced?: boolean;
    settings: ArchiveTuneCustomizationState;
    palette: ArchiveTunePalette;
    reducedMotion?: boolean;
    onClose?: () => void;
    onPlayPause?: () => void;
    onNext?: () => void;
    onPrevious?: () => void;
    onSeek?: (ms: number) => void;
    onSeekFinished?: () => void;
    onSettings?: () => void;
  } = $props();

  let scratchPosition = $state<number | null>(null);
  let scrubbing = $state(false);
  let controlsVisible = $state(true);
  let pointerActive = $state(false);
  let idleTimer: ReturnType<typeof setTimeout> | undefined;
  let sliderEl: HTMLDivElement | undefined = $state();
  let scrollEl: HTMLDivElement | undefined = $state();
  let lineEls: Record<number, HTMLDivElement | undefined> = {};
  let userScrollTimer: ReturnType<typeof setTimeout> | undefined;
  let programmaticScroll = false;

  const DURATION = $derived(durationMs > 0 ? durationMs : (track?.durationMs ?? 0));
  const OFFSET = $derived(settings.lyricsSyncOffsetMs + 0);
  const POSITION = $derived(scratchPosition ?? positionMs);
  const LYRIC_POS = $derived(POSITION - OFFSET);
  const PROGRESS = $derived(DURATION > 0 ? Math.max(0, Math.min(1, POSITION / DURATION)) : 0);
  const ANIM = $derived(settings.lyricsAnimationStyle);
  const ENHANCED = $derived(settings.lyricsMode === "ENHANCED");
  const ALIGN = $derived(settings.lyricsPosition === "CENTER" ? "center" : settings.lyricsPosition === "RIGHT" ? "right" : "left");
  const CONTROLS = $derived(settings.lyricsControlsVisibility);

  const HAS_SYNC = $derived(
    synced || lines.some((line) => line.t != null),
  );

  const activeIndex = $derived.by(() => {
    if (!lines.length || !HAS_SYNC) return -1;
    let found = -1;
    for (let i = 0; i < lines.length; i += 1) {
      const t = lines[i].t;
      if (t == null) continue;
      if (t <= LYRIC_POS) found = i;
      else break;
    }
    return found;
  });

  const activeLine = $derived(activeIndex >= 0 ? lines[activeIndex] : null);

  const lineProgress = $derived.by(() => {
    if (!activeLine || activeLine.t == null) return 0;
    const start = activeLine.t;
    let end = activeLine.end ?? null;
    if (end == null) {
      for (let i = activeIndex + 1; i < lines.length; i += 1) {
        if (lines[i].t != null) { end = lines[i].t; break; }
      }
    }
    if (end == null) end = start + Math.max(2500, DURATION - start);
    if (end <= start) return 0;
    return Math.max(0, Math.min(1, (LYRIC_POS - start) / (end - start)));
  });

  const backgroundStyle = $derived.by(() => {
    if (settings.lyricsBackgroundStyle === "CUSTOM" && settings.customImageUrl) return "CUSTOM";
    if (settings.lyricsBackgroundStyle === "FOLLOW_THEME") return "FOLLOW_THEME";
    if (settings.lyricsBackgroundStyle === "COLORING") return "COLORING";
    if (settings.lyricsBackgroundStyle === "CUSTOM") return "DEFAULT";
    return "DEFAULT";
  });

  const artworkUrl = $derived(track?.artworkUrl ?? track?.thumbnail ?? "");

  const backgroundCss = $derived.by(() => {
    if (backgroundStyle === "FOLLOW_THEME") {
      return `background:${palette.field};color:${palette.onField};`;
    }
    if (backgroundStyle === "CUSTOM") {
      return `--at-lyr-bg-image:url("${settings.customImageUrl}");--at-lyr-bg-blur:${settings.customBlur}px;--at-lyr-bg-contrast:${settings.customContrast};--at-lyr-bg-brightness:${settings.customBrightness};`;
    }
    if (backgroundStyle === "COLORING") {
      return `--at-lyr-c1:${palette.gradient[0]};--at-lyr-c2:${palette.gradient[1]};--at-lyr-c3:${palette.gradient[2]};`;
    }
    return `--at-lyr-art:${artworkUrl ? `url("${artworkUrl}")` : "none"};--at-lyr-c1:${palette.gradient[0]};--at-lyr-c2:${palette.gradient[1]};--at-lyr-c3:${palette.gradient[2]};`;
  });

  const accentColor = $derived(backgroundStyle === "FOLLOW_THEME" ? palette.accent : "#ffffff");
  const dimColor = $derived(
    backgroundStyle === "FOLLOW_THEME" ? `${palette.onField}66` : "rgba(255,255,255,0.42)",
  );

  function formatTime(ms: number): string {
    if (!Number.isFinite(ms) || ms < 0) return "0:00";
    const total = Math.floor(ms / 1000);
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
  }

  function wordFill(word: { t: number; end: number }): number {
    const duration = Math.max(1, (word.end ?? word.t + 450) - word.t);
    return Math.max(0, Math.min(1, (LYRIC_POS - word.t) / duration));
  }

  function commitSeek(ms: number) {
    const clamped = Math.max(0, Math.min(DURATION || ms, Math.round(ms)));
    scratchPosition = null;
    onSeek?.(clamped);
    onSeekFinished?.();
  }

  function seekLine(line: ArchiveTuneLyricLine) {
    if (line.t == null) return;
    commitSeek(line.t + OFFSET);
  }

  function seekFraction(event: PointerEvent): number {
    if (!sliderEl) return 0;
    const rect = sliderEl.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    return Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
  }

  function down(event: PointerEvent) {
    if (DURATION <= 0) return;
    scrubbing = true;
    (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
    scratchPosition = seekFraction(event) * DURATION;
    bumpControls();
  }
  function move(event: PointerEvent) {
    if (!scrubbing) return;
    scratchPosition = seekFraction(event) * DURATION;
  }
  function up(event: PointerEvent) {
    if (!scrubbing) return;
    scrubbing = false;
    (event.currentTarget as HTMLElement).releasePointerCapture?.(event.pointerId);
    commitSeek(seekFraction(event) * DURATION);
  }

  function bumpControls() {
    controlsVisible = true;
    clearTimeout(idleTimer);
    if (CONTROLS === "AUTO" && isPlaying) {
      idleTimer = setTimeout(() => {
        if (!pointerActive && !scrubbing) controlsVisible = false;
      }, 3500);
    }
  }

  $effect(() => {
    if (CONTROLS === "HIDE") controlsVisible = false;
    else controlsVisible = true;
  });

  $effect(() => () => {
    clearTimeout(idleTimer);
    clearTimeout(userScrollTimer);
  });

  function onPointerEnter() {
    pointerActive = true;
    if (CONTROLS === "AUTO") controlsVisible = true;
  }
  function onPointerLeave() {
    pointerActive = false;
    bumpControls();
  }
  function onPointerMove() {
    if (CONTROLS === "AUTO") bumpControls();
  }

  function onScroll() {
    if (programmaticScroll) return;
    clearTimeout(userScrollTimer);
    userScrollTimer = setTimeout(() => {
      // After the reader lets go, active line scrolling resumes on the next change.
    }, 2500);
  }

  $effect(() => {
    const idx = activeIndex;
    if (idx < 0 || !scrollEl) return;
    const el = lineEls[idx];
    if (!el) return;
    if (scratchPosition != null) return;
    const reduce = reducedMotion || settings.reduceAnimation;
    const target = el.offsetTop - scrollEl.clientHeight * 0.42;
    programmaticScroll = true;
    scrollEl.scrollTo({ top: Math.max(0, target), behavior: reduce ? "auto" : "smooth" });
    setTimeout(() => { programmaticScroll = false; }, reduce ? 40 : 420);
  });

  $effect(() => {
    if (isPlaying) bumpControls();
    else controlsVisible = true;
  });

  const activeFill = $derived(
    ANIM === "NONE" && !ENHANCED ? 1 : lineProgress,
  );
</script>

<div
  class="at-lyrics at-lyr-bg-{backgroundStyle.toLowerCase()}"
  class:at-lyr-reduce={reducedMotion || settings.reduceAnimation}
  class:at-lyr-anim-{ANIM.toLowerCase()}
  class:at-lyr-v2={!ENHANCED}
  class:at-lyr-controls-hidden={!controlsVisible}
  data-lyr-align={ALIGN}
  style={`${backgroundCss}--at-lyr-accent:${accentColor};--at-lyr-dim:${dimColor};--at-lyr-size:${settings.lyricsTextSize}px;--at-lyr-spacing:${settings.lyricsLineSpacing};`}
  onpointermove={onPointerMove}
  onpointerenter={onPointerEnter}
  onpointerleave={onPointerLeave}
  role="dialog"
  aria-label="Lyrics"
>
  <div class="at-lyr-backdrop" aria-hidden="true">
    {#if backgroundStyle === "DEFAULT"}
      {#if artworkUrl}
        <div class="at-lyr-art" style={`background-image:url("${artworkUrl}")`}></div>
      {/if}
      <div class="at-lyr-gradient"></div>
      <div class="at-lyr-scrim"></div>
    {:else if backgroundStyle === "COLORING"}
      <div class="at-lyr-coloring"></div>
    {:else if backgroundStyle === "CUSTOM"}
      <div class="at-lyr-custom"></div>
    {/if}
  </div>

  <header class="at-lyr-header">
    <button type="button" class="at-lyr-roundbtn" onclick={() => onClose?.()} aria-label="Back">
      <AtIcons name="collapse" size={22} />
    </button>
    <div class="at-lyr-heading">
      <div class="at-lyr-kicker">{track?.album && typeof track.album === "string" ? track.album : "Lyrics"}</div>
      <div class="at-lyr-headtitle">{track?.title ?? "Nothing playing"}</div>
    </div>
    {#if onSettings}
      <button type="button" class="at-lyr-roundbtn" onclick={onSettings} aria-label="Lyrics settings">
        <AtIcons name="settings" size={19} />
      </button>
    {:else}
      <span class="at-lyr-roundbtn at-lyr-roundbtn-ghost" aria-hidden="true"></span>
    {/if}
  </header>

  <div
    class="at-lyr-scroll"
    bind:this={scrollEl}
    onscroll={onScroll}
    style={`--at-lyr-align:${ALIGN};`}
  >
    {#if lines.length === 0}
      <div class="at-lyr-empty">Lyrics aren’t available for this track yet.</div>
    {:else}
      <div class="at-lyr-list" class:at-lyr-list-unsynced={!HAS_SYNC}>
        {#each lines as line, i (i)}
          <div
            class="at-lyr-line"
            class:at-lyr-line-active={i === activeIndex}
            class:at-lyr-line-past={i < activeIndex}
            bind:this={lineEls[i]}
            style={`--at-line-progress:${i === activeIndex ? activeFill : i < activeIndex ? 1 : 0};`}
            role="button"
            tabindex="0"
            onclick={() => seekLine(line)}
            onkeydown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); seekLine(line); } }}
          >
            {#if i === activeIndex && line.words && line.words.length > 0 && (ANIM === "KARAOKE" || ENHANCED)}
              <span class="at-lyr-words">
                {#each line.words as word, wi (wi)}
                  <span
                    class="at-lyr-word"
                    class:at-lyr-word-on={wordFill(word) > 0}
                    style={`--at-word-progress:${wordFill(word)};`}
                  >{word.text}{wi < (line.words?.length ?? 0) - 1 ? " " : ""}</span>
                {/each}
              </span>
            {:else}
              <span class="at-lyr-text">{line.text || "♪"}</span>
            {/if}
          </div>
        {/each}
      </div>
    {/if}
  </div>

  <footer class="at-lyr-footer" class:at-lyr-footer-off={!controlsVisible}>
    <div class="at-lyr-controls">
      <div class="at-lyr-progress-row">
        <span class="at-lyr-time">{formatTime(POSITION)}</span>
        <div
          class="at-lyr-slider"
          bind:this={sliderEl}
          role="slider"
          tabindex="0"
          aria-label="Seek"
          aria-valuemin="0"
          aria-valuemax={DURATION}
          aria-valuenow={Math.round(POSITION)}
          onpointerdown={down}
          onpointermove={move}
          onpointerup={up}
          onpointercancel={up}
          onkeydown={(e) => {
            if (e.key === "ArrowRight") { e.preventDefault(); commitSeek(POSITION + 5000); }
            if (e.key === "ArrowLeft") { e.preventDefault(); commitSeek(POSITION - 5000); }
          }}
        >
          <div class="at-lyr-slider-track">
            <div class="at-lyr-slider-fill" style={`width:${(PROGRESS * 100).toFixed(2)}%`}></div>
          </div>
        </div>
        <span class="at-lyr-time">{formatTime(DURATION)}</span>
      </div>

      <div class="at-lyr-transport">
        <button type="button" class="at-lyr-ctl" onclick={() => onPrevious?.()} aria-label="Previous">
          <AtIcons name="prev" size={28} />
        </button>
        <button type="button" class="at-lyr-ctl at-lyr-ctl-play" onclick={() => onPlayPause?.()} aria-label={isPlaying ? "Pause" : "Play"}>
          {#if isLoading}<span class="at-spinner"></span>{:else}<AtIcons name={isPlaying ? "pause" : "play"} size={26} />{/if}
        </button>
        <button type="button" class="at-lyr-ctl" onclick={() => onNext?.()} aria-label="Next">
          <AtIcons name="next" size={28} />
        </button>
      </div>

      <div class="at-lyr-meta-row">
        <span class="at-lyr-caption">
          {settings.lyricsMode === "ENHANCED" ? "Enhanced" : "V2"} · {ANIM}
          {#if OFFSET !== 0} · {OFFSET > 0 ? "+" : ""}{OFFSET}ms{/if}
        </span>
        <button type="button" class="at-lyr-exit" onclick={() => onClose?.()}>
          <AtIcons name="music" size={15} /> Now Playing
        </button>
      </div>
    </div>
  </footer>
</div>
