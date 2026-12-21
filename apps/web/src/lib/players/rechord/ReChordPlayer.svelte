<script lang="ts">
  import type {
    LyricsStyle,
    ReChordCustomizationState,
    ReChordLyricLine,
    ReChordPalette,
    ReChordPlayerProps,
    RepeatMode,
  } from "./index.ts";
  import { RECHORD_CUSTOMIZATIONS, RECHORD_DEFAULT_CUSTOMIZATIONS, RECHORD_SURFACE } from "./index.ts";
  import {
    DARK_THEME,
    LIGHT_THEME,
    getRememberedSeed,
    loadArtworkSeed,
    paletteFromSeed,
    safeHexToRgb,
    type ArtworkSeed,
  } from "./palette.ts";
  import "./styles.css";

  let {
    track = null,
    queue = [],
    queueIndex = 0,
    isPlaying = false,
    isLoading = false,
    positionMs = 0,
    durationMs = 0,
    volume = 1,
    lyrics = null,
    lyricsOffsetMs = 0,
    lyricsLoading = false,
    lyricsUnavailable = false,
    shuffleEnabled = false,
    repeatMode = "OFF",
    autoplayEnabled = true,
    playedBy = null,
    playOrigin = null,
    isLiked = false,
    layout = "auto",
    themeMode = null,
    settings: settingsOverride = undefined,
    palette: paletteOverride = null,
    initialScreen = "MAIN",
    showCustomizationPanel = true,
    onPlay,
    onPause,
    onNext,
    onPrev,
    onPrevious,
    onSeek,
    onSeekFinished,
    onVolumeChange,
    onSelectTrack,
    onToggleShuffle,
    onCycleRepeat,
    onToggleAutoplay,
    onToggleLike,
    onOpenLyrics,
    onOpenQueue,
    onOpenAlbum,
    onOpenArtist,
    onShare,
    onClose,
    onBestPart,
    onProviderChange,
    onTranslateLyrics,
    onRomanizeLyrics,
    onCustomizationChange,
    emit,
  }: ReChordPlayerProps = $props();

  const initialSettings = {
    ...RECHORD_DEFAULT_CUSTOMIZATIONS,
    ...(settingsOverride ?? {}),
  } as ReChordCustomizationState;

  let settings = $state<ReChordCustomizationState>(initialSettings);
  let panel = $state<"none" | "lyrics" | "queue">(
    initialScreen === "LYRICS" ? "lyrics" : initialScreen === "QUEUE" ? "queue" : "none",
  );
  let wideTab = $state<"main" | "lyrics" | "queue">(
    initialScreen === "LYRICS" ? "lyrics" : initialScreen === "QUEUE" ? "queue" : "main",
  );
  let showSettings = $state(false);
  let systemDark = $state(true);
  let viewportWidth = $state(typeof window === "undefined" ? 412 : window.innerWidth);
  let viewportHeight = $state(typeof window === "undefined" ? 915 : window.innerHeight);
  let scratchPosition = $state<number | null>(null);
  let localVolume = $state(volume);
  let localRepeat = $state<RepeatMode>(repeatMode);
  let localShuffle = $state(shuffleEnabled);
  let localLiked = $state(isLiked);
  let seed = $state<ArtworkSeed | null>(null);
  let showTranslation = $state(false);
  let showRomanization = $state(false);
  let lyricsEl: HTMLDivElement | undefined = $state();
  let wideLyricsEl: HTMLDivElement | undefined = $state();

  const DURATION = $derived(durationMs > 0 ? durationMs : (track?.durationMs ?? 0));
  const SHOWN_POSITION = $derived(
    Math.max(0, Math.min(DURATION || Number.MAX_SAFE_INTEGER, scratchPosition ?? positionMs)),
  );
  const PROGRESS = $derived(DURATION > 0 ? SHOWN_POSITION / DURATION : 0);
  const EFFECTIVE_THEME_MODE = $derived(themeMode ?? settings.themeMode);
  const IS_DARK = $derived(
    EFFECTIVE_THEME_MODE === "SYSTEM" ? systemDark : EFFECTIVE_THEME_MODE !== "LIGHT",
  );
  const BASE_THEME = $derived<ReChordPalette>(IS_DARK ? DARK_THEME : LIGHT_THEME);
  const PALETTE = $derived<ReChordPalette>({
    ...BASE_THEME,
    ...(seed ? paletteFromSeed(seed, IS_DARK) : {}),
    ...(paletteOverride ?? {}),
  });
  const IS_WIDE = $derived(
    layout === "landscape" ||
      layout === "desktop" ||
      (layout === "auto" && viewportWidth >= 900 && viewportWidth > viewportHeight * 1.05),
  );
  const IS_COMPACT = $derived(IS_WIDE && viewportHeight < 440);
  const HAS_LYRICS = $derived(!!lyrics && lyrics.lines.length > 0);
  const LINES = $derived<ReChordLyricLine[]>(lyrics?.lines ?? []);
  const OFFSET = $derived(lyricsOffsetMs || Number(settings.lyricsOffsetMs) || 0);
  const LYRIC_POSITION = $derived(SHOWN_POSITION - OFFSET);
  const ACTIVE_LYRIC = $derived.by(() => {
    if (!LINES.length) return -1;
    let found = -1;
    for (let i = 0; i < LINES.length; i += 1) {
      const t = LINES[i].t;
      if (t == null) continue;
      if (t <= LYRIC_POSITION) found = i;
      else break;
    }
    return found;
  });
  const CURRENT_LINE = $derived(ACTIVE_LYRIC >= 0 ? LINES[ACTIVE_LYRIC] : null);
  const NEXT_LINE = $derived(ACTIVE_LYRIC >= 0 && ACTIVE_LYRIC + 1 < LINES.length ? LINES[ACTIVE_LYRIC + 1] : null);
  const ACTIVE_LINE_PROGRESS = $derived.by(() => {
    const line = CURRENT_LINE;
    if (!line || line.t == null) return 0;
    const end = line.end ?? LINES[ACTIVE_LYRIC + 1]?.t ?? line.t + 4000;
    if (end <= line.t) return 0;
    return Math.max(0, Math.min(1, (LYRIC_POSITION - line.t) / (end - line.t)));
  });
  const PLAYING_ORIGIN = $derived(
    playedBy
      ? `Played by ${playedBy}`
      : playOrigin
        ? `Playing from ${playOrigin}`
        : track?.source
          ? `Playing from ${track.source}`
          : "",
  );
  const LYRIC_STYLE = $derived.by(() => {
    const style = settings.lyricsStyle as LyricsStyle;
    const effects = !!settings.lyricsEffects && !settings.reduceAnimation;
    if (!effects) return { rise: false, bloom: false, shimmer: false };
    switch (style) {
      case "WAVE": return { rise: false, bloom: true, shimmer: true };
      case "LIFT": return { rise: true, bloom: false, shimmer: false };
      case "PLAIN": return { rise: false, bloom: false, shimmer: false };
      case "DEFAULT":
      case "MOTION":
      default: return { rise: true, bloom: true, shimmer: false };
    }
  });
  const LAYOUT_CLASS = $derived(
    settings.nowPlayingLayout === "VINYL"
      ? "rc-layout-vinyl"
      : settings.nowPlayingLayout === "POSTER"
        ? "rc-layout-poster"
        : settings.nowPlayingLayout === "TAPE_DECK"
          ? "rc-layout-tape"
          : "rc-layout-default",
  );
  const VINYL_BASE = $derived.by(() => {
    if (settings.vinylColorMode === "CUSTOM") {
      return safeHexToRgb(String(settings.vinylCustomColor), { r: 39, g: 92, b: 121 });
    }
    if (settings.vinylColorMode === "ALBUM" && seed) return seed.dominant;
    return { r: 23, g: 24, b: 26 };
  });
  const VINYL_TINT = $derived(
    settings.vinylColorMode === "ALBUM" && seed
      ? seed.vibrant
      : safeHexToRgb(String(settings.vinylSecondaryColor), { r: 178, g: 71, b: 142 }),
  );
  const VINYL_VARS = $derived(
    `--vinyl-a:${rgb(VINYL_BASE)};--vinyl-b:${rgb(VINYL_TINT)};--vinyl-accent:${PALETTE.accent};`,
  );
  const REEL_VARS = $derived.by(() => {
    const custom = safeHexToRgb(String(settings.reelCustomColor), { r: 51, g: 102, b: 141 });
    const album = seed ? seed.vibrant : custom;
    const tint = settings.reelColorMode === "CUSTOM" ? custom : settings.reelColorMode === "ALBUM" ? album : null;
    return `--reel-dye:${tint ? rgb(tint) : "transparent"};--reel-tape:${settings.tapeColor === "BLACK" ? "#26262a" : "#3a2619"};--reel-tape-hi:${settings.tapeColor === "BLACK" ? "#6c6d76" : "#8f6646"};`;
  });
  const CSS_VARS = $derived(
    [
      `--rc-bg:${PALETTE.background}`,
      `--rc-surface:${PALETTE.surface}`,
      `--rc-surface-variant:${PALETTE.surfaceVariant}`,
      `--rc-on-surface:${PALETTE.onSurface}`,
      `--rc-on-variant:${PALETTE.onSurfaceVariant}`,
      `--rc-outline:${PALETTE.outline}`,
      `--rc-accent:${PALETTE.accent}`,
      `--rc-mesh-0:${PALETTE.mesh[0]}`,
      `--rc-mesh-1:${PALETTE.mesh[1]}`,
      `--rc-mesh-2:${PALETTE.mesh[2]}`,
      `--rc-mesh-3:${PALETTE.mesh[3]}`,
      `--rc-dark:${IS_DARK ? 1 : 0}`,
    ].join(";"),
  );
  const WIDE_COLS = $derived(`grid-template-columns:minmax(0,1fr) minmax(360px,${IS_COMPACT ? "44%" : "48%"});`);
  const TAB_INDEX = $derived(wideTab === "main" ? 0 : wideTab === "lyrics" ? 1 : 2);

  function rgb({ r, g, b }: { r: number; g: number; b: number }): string {
    const h = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
    return `#${h(r)}${h(g)}${h(b)}`;
  }

  function formatTime(ms: number): string {
    if (!Number.isFinite(ms) || ms <= 0) return "0:00";
    const total = Math.floor(ms / 1000);
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${m}:${s.toString().padStart(2, "0")}`;
  }

  function fire(event: string, detail?: unknown) {
    emit?.(event, detail);
  }

  function setOption(id: string, value: string | number | boolean | null) {
    settings = { ...settings, [id]: value } as ReChordCustomizationState;
    onCustomizationChange?.(settings);
    fire("customization", { id, value });
  }

  function togglePlay() {
    if (isPlaying) {
      onPause?.();
      fire("pause");
    } else {
      onPlay?.();
      fire("play");
    }
  }

  function prev() {
    (onPrev ?? onPrevious)?.();
    fire("previous");
  }

  function next() {
    onNext?.();
    fire("next");
  }

  function commitSeek(value: number) {
    scratchPosition = null;
    if (onSeekFinished) onSeekFinished(value);
    else onSeek?.(value);
    fire("seek", value);
  }

  function seekTo(position: number) {
    onSeek?.(position);
    fire("seek", position);
  }

  function seekToLyric(line: ReChordLyricLine) {
    if (line.t == null) return;
    seekTo(line.t);
  }

  function jumpBestPart() {
    const ms = track?.bestPartMs;
    if (ms == null) return;
    onBestPart?.(ms);
    seekTo(ms);
    fire("bestpart", ms);
  }

  function selectTrack(index: number) {
    const item = queue[index];
    if (!item) return;
    onSelectTrack?.(index, item);
    fire("select", { index, track: item });
  }

  function cycleRepeat() {
    const order: RepeatMode[] = ["OFF", "ALL", "ONE"];
    const nextMode = order[(order.indexOf(localRepeat) + 1) % order.length];
    localRepeat = nextMode;
    onCycleRepeat?.();
    fire("repeat", nextMode);
  }

  function toggleShuffle() {
    localShuffle = !localShuffle;
    onToggleShuffle?.();
    fire("shuffle", localShuffle);
  }

  function toggleLike() {
    localLiked = !localLiked;
    onToggleLike?.(localLiked);
    fire("like", localLiked);
  }

  function openPanel(target: "lyrics" | "queue") {
    if (IS_WIDE) {
      wideTab = target;
    } else {
      panel = target;
      if (target === "lyrics") onOpenLyrics?.();
      else onOpenQueue?.();
    }
    fire(target === "lyrics" ? "openlyrics" : "openqueue");
  }

  function onKeydown(event: KeyboardEvent) {
    const target = event.target as HTMLElement | null;
    if (target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;
    if (event.code === "Space") { event.preventDefault(); togglePlay(); }
    else if (event.code === "ArrowRight" && event.shiftKey) { event.preventDefault(); next(); }
    else if (event.code === "ArrowLeft" && event.shiftKey) { event.preventDefault(); prev(); }
    else if (event.code === "ArrowRight") { event.preventDefault(); seekTo(Math.min(DURATION, SHOWN_POSITION + 5000)); }
    else if (event.code === "ArrowLeft") { event.preventDefault(); seekTo(Math.max(0, SHOWN_POSITION - 5000)); }
    else if (event.code === "Escape") {
      if (showSettings) showSettings = false;
      else if (panel !== "none") panel = "none";
    }
  }

  $effect(() => {
    const media = typeof window !== "undefined" ? window.matchMedia("(prefers-color-scheme: dark)") : null;
    if (!media) return;
    systemDark = media.matches;
    const onChange = (event: MediaQueryListEvent) => { systemDark = event.matches; };
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  });

  $effect(() => {
    const update = () => {
      viewportWidth = window.innerWidth;
      viewportHeight = window.innerHeight;
    };
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  });

  $effect(() => {
    localVolume = volume;
  });

  $effect(() => {
    const url = track?.artworkUrl ?? null;
    const cached = getRememberedSeed(url);
    if (cached) { seed = cached; return; }
    let cancelled = false;
    if (url) {
      loadArtworkSeed(url).then((result) => {
        if (!cancelled && result) seed = result;
      });
    }
    return () => { cancelled = true; };
  });

  $effect(() => {
    const index = ACTIVE_LYRIC;
    const isOpen = panel !== "none" || (IS_WIDE && wideTab === "lyrics");
    if (index < 0 || !settings.syncedLyrics || !isOpen) return;
    for (const host of [lyricsEl, wideLyricsEl]) {
      if (!host) continue;
      const el = host.querySelector<HTMLElement>(`[data-line="${index}"]`);
      el?.scrollIntoView({ block: "center", behavior: settings.reduceAnimation ? "auto" : "smooth" });
    }
  });
</script>

<svelte:window onkeydown={onKeydown} />

{#snippet glyph(name: string)}
  <svg class="rc-glyph" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    {#if name === "play"}<path d="M7 4.5v15l13-7.5z" fill="currentColor" stroke="none" />
    {:else if name === "pause"}<rect x="6" y="4" width="4" height="16" rx="1.2" fill="currentColor" stroke="none" /><rect x="14" y="4" width="4" height="16" rx="1.2" fill="currentColor" stroke="none" />
    {:else if name === "next"}<path d="M5 4.5v15L17 12z" fill="currentColor" stroke="none" /><rect x="18" y="4" width="2.4" height="16" rx="1" fill="currentColor" stroke="none" />
    {:else if name === "prev"}<path d="M19 4.5v15L7 12z" fill="currentColor" stroke="none" /><rect x="3.6" y="4" width="2.4" height="16" rx="1" fill="currentColor" stroke="none" />
    {:else if name === "shuffle"}<path d="M3 7h3.4c1.4 0 2.7.7 3.5 1.9l4.2 6.2c.8 1.2 2.1 1.9 3.5 1.9H21" /><path d="M18 4l3 3-3 3" /><path d="M18 14l3 3-3 3" /><path d="M3 17h3.4c1.4 0 2.7-.7 3.5-1.9l.8-1.2" />
    {:else if name === "repeat"}<path d="M17 3l3 3-3 3" /><path d="M20 6H8a4 4 0 0 0-4 4v1" /><path d="M7 21l-3-3 3-3" /><path d="M4 18h12a4 4 0 0 0 4-4v-1" />
    {:else if name === "repeat-one"}<path d="M17 3l3 3-3 3" /><path d="M20 6H8a4 4 0 0 0-4 4v1" /><path d="M7 21l-3-3 3-3" /><path d="M4 18h12a4 4 0 0 0 4-4v-1" /><text x="12" y="15.4" text-anchor="middle" font-size="8" fill="currentColor" stroke="none" font-family="system-ui">1</text>
    {:else if name === "heart"}<path d="M12 20s-7.2-4.4-9-8.4C1.5 8 3.4 4.6 6.8 4.2c2-.2 3.6.8 5.2 2.7 1.6-1.9 3.2-2.9 5.2-2.7 3.4.4 5.3 3.8 3.8 7.4-1.8 4-9 8.4-9 8.4z" fill={localLiked ? "currentColor" : "none"} />
    {:else if name === "queue"}<path d="M4 7h11" /><path d="M4 12h11" /><path d="M4 17h7" /><path d="M18 12v6.2a2.2 2.2 0 1 1-2-2.2" />
    {:else if name === "lyrics"}<path d="M4 6h16" /><path d="M4 11h12" /><path d="M4 16h9" /><path d="M17 14l2.2 2.2L23 12" />
    {:else if name === "more"}<circle cx="5" cy="12" r="1.6" fill="currentColor" stroke="none" /><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none" /><circle cx="19" cy="12" r="1.6" fill="currentColor" stroke="none" />
    {:else if name === "chevron"}<path d="M15 5l-7 7 7 7" />
    {:else if name === "close"}<path d="M6 6l12 12M18 6L6 18" />
    {:else if name === "settings"}<circle cx="12" cy="12" r="3.2" /><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M18.7 5.3l-2.1 2.1M7.4 16.6l-2.1 2.1" />
    {:else if name === "volume"}<path d="M4 9h4l5-4v14l-5-4H4z" /><path d="M17 9.5a4 4 0 0 1 0 5" /><path d="M19.5 7a7.5 7.5 0 0 1 0 10" />
    {:else if name === "best"}<path d="M12 3.5l2.5 5.4 5.9.7-4.4 4 1.2 5.8L12 16.6 6.8 19.4 8 13.6l-4.4-4 5.9-.7z" fill="currentColor" stroke="none" />
    {:else if name === "share"}<path d="M12 16V3" /><path d="M7.5 7.5L12 3l4.5 4.5" /><path d="M5 14v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5" />
    {/if}
  </svg>
{/snippet}

{#snippet artworkArt(extraClass = "")}
  <div class={`rc-art ${extraClass}`} class:rc-art-bleed={settings.fullBleedArtwork} class:rc-art-portrait={settings.portraitCoverArt}>
    {#if track?.canvasUrl}
      <video class="rc-art-media rc-art-canvas" src={track.canvasUrl} autoplay loop muted playsinline></video>
    {/if}
    {#if track?.artworkUrl}
      <img class="rc-art-media" src={track.artworkUrl} alt="" draggable="false" />
    {:else}
      <div class="rc-art-fallback" aria-hidden="true">
        <span>{track?.title ? track.title.slice(0, 1).toUpperCase() : "♪"}</span>
      </div>
    {/if}
    <div class="rc-art-sheen" aria-hidden="true"></div>
  </div>
{/snippet}

{#snippet vinylDisc()}
  <div class="rc-vinyl" style={VINYL_VARS} class:rc-vinyl-playing={isPlaying && !settings.reduceAnimation}>
    <div class={`rc-vinyl-disc rc-vinyl-${String(settings.vinylFinish).toLowerCase().replaceAll("_", "-")}`}>
      {#if settings.vinylFinish === "PICTURE_DISC" && track?.artworkUrl}
        <img class="rc-vinyl-picture" src={track.artworkUrl} alt="" draggable="false" />
      {/if}
      <span class="rc-vinyl-grooves" aria-hidden="true"></span>
      <span class="rc-vinyl-label" style={`--label-art:url(${track?.artworkUrl ? `"${track.artworkUrl}"` : "none"})`}>
        {#if track?.artworkUrl}
          <img src={track.artworkUrl} alt="" draggable="false" />
        {:else}
          <span>{track?.title ? track.title.slice(0, 1).toUpperCase() : "♪"}</span>
        {/if}
      </span>
      <span class="rc-vinyl-spindle" aria-hidden="true"></span>
    </div>
    <div class="rc-tonearm" class:rc-tonearm-down={isPlaying} aria-hidden="true">
      <span class="rc-tonearm-pivot"></span>
      <span class="rc-tonearm-arm"></span>
      <span class="rc-tonearm-head"></span>
    </div>
  </div>
{/snippet}

{#snippet posterArt()}
  <div class="rc-poster" class:rc-poster-sideways={IS_WIDE}>
    <div class="rc-poster-media">
      {#if track?.artworkUrl}
        <img src={track.artworkUrl} alt="" draggable="false" />
      {:else}
        <div class="rc-art-fallback" aria-hidden="true"><span>{track?.title ? track.title.slice(0, 1).toUpperCase() : "♪"}</span></div>
      {/if}
      <div class="rc-poster-fade" aria-hidden="true"></div>
      <div class="rc-poster-wave" aria-hidden="true">
        <span class="rc-poster-rim"></span>
      </div>
      <div class="rc-poster-lyrics">
        <span class="rc-poster-line rc-poster-line-0" class:rc-active={!!CURRENT_LINE}>{CURRENT_LINE?.text ?? track?.title ?? ""}</span>
        <span class="rc-poster-line rc-poster-line-1">{NEXT_LINE?.text ?? track?.artist ?? ""}</span>
        <span class="rc-poster-line rc-poster-line-2">{LINES[ACTIVE_LYRIC + 2]?.text ?? ""}</span>
      </div>
      <div class="rc-poster-footer">
        <span class="rc-poster-title">{track?.title ?? "Nothing playing"}</span>
        <span class="rc-poster-artist">{track?.artist ?? "Unknown artist"}</span>
        <span class="rc-poster-progress" style={`--p:${PROGRESS}`} aria-hidden="true"><i></i></span>
      </div>
    </div>
  </div>
{/snippet}

{#snippet tapeDeck()}
  <div class="rc-tape" style={REEL_VARS}>
    <div class="rc-tape-shell">
      <div class="rc-tape-window">
        <div class="rc-reel rc-reel-supply" class:rc-reel-spin={isPlaying && !settings.reduceAnimation}>
          <span class="rc-reel-face"></span>
          <span class="rc-reel-holes" aria-hidden="true"></span>
          {#if settings.reelCover !== "CENTER" && track?.artworkUrl}
            <img class={`rc-reel-cover rc-reel-cover-${String(settings.reelCover).toLowerCase()}`} src={track.artworkUrl} alt="" draggable="false" />
          {/if}
          {#if settings.reelCover === "CENTER" && track?.artworkUrl}
            <img class="rc-reel-hub-art" src={track.artworkUrl} alt="" draggable="false" />
          {/if}
        </div>
        <div class="rc-tape-ribbon" aria-hidden="true"></div>
        <div class="rc-reel rc-reel-takeup" class:rc-reel-spin={isPlaying && !settings.reduceAnimation}>
          <span class="rc-reel-face"></span>
          <span class="rc-reel-holes" aria-hidden="true"></span>
          {#if settings.reelCover !== "CENTER" && track?.artworkUrl}
            <img class={`rc-reel-cover rc-reel-cover-${String(settings.reelCover).toLowerCase()}`} src={track.artworkUrl} alt="" draggable="false" />
          {/if}
        </div>
      </div>
      <div class="rc-tape-label">
        <span class="rc-tape-kicker">ReChord · Type II</span>
        <span class="rc-tape-title">{track?.title ?? "Nothing playing"}</span>
        <span class="rc-tape-artist">{track?.artist ?? "Unknown artist"}</span>
      </div>
      <div class="rc-tape-screws" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
    </div>
  </div>
{/snippet}

{#snippet statusCaption()}
  {#if !settings.hideSongStatus && PLAYING_ORIGIN}
    <div class="rc-status" role="note">{PLAYING_ORIGIN}</div>
  {/if}
{/snippet}

{#snippet metaBlock(compact = false)}
  <div class="rc-meta" class:rc-meta-compact={compact}>
    <button class="rc-title" type="button" onclick={() => track?.albumId && onOpenAlbum?.(track.albumId)} title={track?.title ?? ""}>
      {track?.title ?? "Nothing playing"}
    </button>
    <button
      class="rc-artist"
      type="button"
      onclick={() => onOpenArtist?.(track?.artistId ?? null, track?.artist ?? "")}
      title={track?.artist ?? ""}
    >
      {track?.artist ?? "Unknown artist"}
      {#if track?.album}<span class="rc-album"> · {track.album}</span>{/if}
    </button>
    {#if settings.showNerdStats && track?.codec}
      <div class="rc-nerd">{track.codec}{track.bitrateKbps ? ` · ${track.bitrateKbps} kbps` : ""}{track.sampleRateHz ? ` · ${(track.sampleRateHz / 1000).toFixed(1)} kHz` : ""}</div>
    {/if}
  </div>
{/snippet}

{#snippet progressBar(compact = false)}
  <div class="rc-progress" class:rc-progress-compact={compact}>
    <span class="rc-time">{formatTime(SHOWN_POSITION)}</span>
    <input
      class="rc-scrub"
      type="range"
      min="0"
      max={Math.max(1, DURATION)}
      step="1"
      value={SHOWN_POSITION}
      style={`--p:${PROGRESS}`}
      aria-label="Seek"
      oninput={(event) => { scratchPosition = Number(event.currentTarget.value); }}
      onchange={(event) => commitSeek(Number(event.currentTarget.value))}
    />
    <span class="rc-time">{formatTime(settings.showTotalDuration ? DURATION : Math.max(0, DURATION - SHOWN_POSITION))}</span>
  </div>
{/snippet}

{#snippet transport(compact = false)}
  <div class="rc-transport" class:rc-transport-compact={compact}>
    <button class="rc-btn rc-btn-small" class:rc-on={localShuffle} type="button" aria-label="Shuffle" onclick={toggleShuffle}>{@render glyph("shuffle")}</button>
    <button class="rc-btn rc-btn-skip" type="button" aria-label="Previous" onclick={prev}>{@render glyph("prev")}</button>
    <button class="rc-play" type="button" aria-label={isPlaying ? "Pause" : "Play"} onclick={togglePlay}>
      {#if isLoading}
        <span class="rc-spinner" aria-hidden="true"></span>
      {:else}
        {@render glyph(isPlaying ? "pause" : "play")}
      {/if}
    </button>
    <button class="rc-btn rc-btn-skip" type="button" aria-label="Next" onclick={next}>{@render glyph("next")}</button>
    <button class="rc-btn rc-btn-small" class:rc-on={localRepeat !== "OFF"} type="button" aria-label={`Repeat ${localRepeat.toLowerCase()}`} onclick={cycleRepeat}>
      {@render glyph(localRepeat === "ONE" ? "repeat-one" : "repeat")}
    </button>
  </div>
{/snippet}

{#snippet volumeBar()}
  {#if !settings.hideVolumeBar}
    <div class="rc-volume">
      {@render glyph("volume")}
      <input
        class="rc-scrub rc-volume-range"
        type="range"
        min="0"
        max="1"
        step="0.01"
        value={localVolume}
        aria-label="Volume"
        style={`--p:${localVolume}`}
        oninput={(event) => {
          localVolume = Number(event.currentTarget.value);
          onVolumeChange?.(localVolume);
          fire("volume", localVolume);
        }}
      />
    </div>
  {/if}
{/snippet}

{#snippet actionRail(vertical = true)}
  {#if settings.showActionRail}
    <div class="rc-rail" class:rc-rail-horizontal={!vertical}>
      <button class="rc-rail-btn" class:rc-on={localLiked} type="button" aria-label="Like" onclick={toggleLike}>{@render glyph("heart")}</button>
      <button class="rc-rail-btn" type="button" aria-label="Lyrics" onclick={() => openPanel("lyrics")}>{@render glyph("lyrics")}</button>
      <button class="rc-rail-btn" type="button" aria-label="Queue" onclick={() => openPanel("queue")}>{@render glyph("queue")}</button>
      {#if settings.showBestPart && track?.bestPartMs != null}
        <button class="rc-rail-btn" type="button" aria-label="Best Part" onclick={jumpBestPart}>{@render glyph("best")}</button>
      {/if}
      <button class="rc-rail-btn" type="button" aria-label="Share" onclick={() => { onShare?.(); fire("share"); }}>{@render glyph("share")}</button>
      <button class="rc-rail-btn" type="button" aria-label="Player settings" onclick={() => (showSettings = !showSettings)}>{@render glyph("settings")}</button>
    </div>
  {/if}
{/snippet}

{#snippet lyricItems()}
  {#if !HAS_LYRICS}
    <div class="rc-lyrics-empty">
      {#if lyricsLoading}Loading lyrics…
      {:else if lyricsUnavailable}Lyrics not available for this track.
      {:else}No lyrics found.{/if}
    </div>
  {:else}
    {#each LINES as line, index (index)}
      <button
        type="button"
        class="rc-lyric-line"
        class:rc-lyric-active={index === ACTIVE_LYRIC}
        class:rc-lyric-past={index < ACTIVE_LYRIC}
        class:rc-lyric-rise={LYRIC_STYLE.rise && index === ACTIVE_LYRIC}
        class:rc-lyric-bloom={LYRIC_STYLE.bloom && index === ACTIVE_LYRIC}
        class:rc-lyric-shimmer={LYRIC_STYLE.shimmer && index === ACTIVE_LYRIC}
        data-line={index}
        style={`--line-p:${index === ACTIVE_LYRIC ? ACTIVE_LINE_PROGRESS : index < ACTIVE_LYRIC ? 1 : 0}`}
        onclick={() => seekToLyric(line)}
      >
        <span class="rc-lyric-main">
          {#if line.words && line.words.length && index === ACTIVE_LYRIC && lyrics?.synced && settings.syncedLyrics}
            {#each line.words as word (word.t + word.text)}
              <span
                class="rc-word"
                style={`--lit:${LYRIC_POSITION >= word.end ? 1 : LYRIC_POSITION <= word.t ? 0 : (LYRIC_POSITION - word.t) / Math.max(1, word.end - word.t)}`}
              >{word.text}</span>
            {/each}
          {:else}
            <span class="rc-lyric-sweep" data-text={line.text}>{line.text}</span>
          {/if}
        </span>
        {#if showTranslation && line.translation}<span class="rc-lyric-sub">{line.translation}</span>{/if}
        {#if showRomanization && line.romanization}<span class="rc-lyric-sub rc-lyric-roman">{line.romanization}</span>{/if}
      </button>
    {/each}
  {/if}
{/snippet}

{#snippet lyricLines(host: "panel" | "wide")}
  {#if host === "wide"}
    <div class="rc-lyrics-list" class:rc-lyrics-blur={settings.lyricsBlur && !settings.reduceAnimation} bind:this={wideLyricsEl}>
      {@render lyricItems()}
    </div>
  {:else}
    <div class="rc-lyrics-list" class:rc-lyrics-blur={settings.lyricsBlur && !settings.reduceAnimation} bind:this={lyricsEl}>
      {@render lyricItems()}
    </div>
  {/if}
{/snippet}

{#snippet lyricsPanel(wide = false)}
  <div class="rc-lyrics-panel" class:rc-lyrics-wide={wide}>
    <div class="rc-panel-head">
      <span class="rc-panel-kicker">{lyrics?.label || lyrics?.provider || lyrics?.source || "Lyrics"}</span>
      <div class="rc-panel-tools">
        {#if LINES.some((line) => line.translation)}
          <button type="button" class="rc-chip" class:rc-chip-on={showTranslation} onclick={() => { showTranslation = !showTranslation; onTranslateLyrics?.(); }}>Translate</button>
        {/if}
        {#if LINES.some((line) => line.romanization)}
          <button type="button" class="rc-chip" class:rc-chip-on={showRomanization} onclick={() => { showRomanization = !showRomanization; onRomanizeLyrics?.(); }}>Romanize</button>
        {/if}
        <button type="button" class="rc-chip" onclick={() => { onProviderChange?.(); fire("lyricsprovider"); }}>Source</button>
        {#if !wide}<button type="button" class="rc-panel-close" aria-label="Close lyrics" onclick={() => (panel = "none")}>{@render glyph("close")}</button>{/if}
      </div>
    </div>
    {@render lyricLines(wide ? "wide" : "panel")}
    <div class="rc-offset-row">
      <button type="button" class="rc-chip" onclick={() => setOption("lyricsOffsetMs", Math.max(-10000, Number(settings.lyricsOffsetMs) - 50))} aria-label="Lyrics earlier">−50ms</button>
      <span class="rc-offset-value">{Number(settings.lyricsOffsetMs) > 0 ? "+" : ""}{settings.lyricsOffsetMs} ms</span>
      <button type="button" class="rc-chip" onclick={() => setOption("lyricsOffsetMs", Math.min(10000, Number(settings.lyricsOffsetMs) + 50))} aria-label="Lyrics later">+50ms</button>
    </div>
  </div>
{/snippet}

{#snippet queuePanel(wide = false)}
  <div class="rc-queue-panel" class:rc-queue-wide={wide}>
    <div class="rc-panel-head">
      <div class="rc-queue-title">
        <span class="rc-panel-kicker">Up next</span>
        <strong>{track?.title ?? "Nothing playing"}</strong>
        {#if track?.artist}<span class="rc-queue-artist">{track.artist}</span>{/if}
      </div>
      <div class="rc-panel-tools">
        <label class="rc-inline-toggle">
          <input type="checkbox" checked={settings.showQueueHistory} onchange={(event) => setOption("showQueueHistory", event.currentTarget.checked)} />
          <span>History</span>
        </label>
        {#if !wide}<button type="button" class="rc-panel-close" aria-label="Close queue" onclick={() => (panel = "none")}>{@render glyph("close")}</button>{/if}
      </div>
    </div>
    <div class="rc-queue-scroll">
      {#if settings.showQueueHistory && queue.slice(0, Math.max(0, queueIndex)).length > 0}
        <div class="rc-queue-section">Played</div>
        {#each queue.slice(0, Math.max(0, queueIndex)) as item, index (item.id ?? `${item.title}-${index}`)}
          <button type="button" class="rc-queue-row rc-queue-row-past" onclick={() => selectTrack(index)}>
            <span class="rc-queue-thumb">{#if item.artworkUrl}<img src={item.artworkUrl} alt="" />{:else}<span>{item.title.slice(0, 1).toUpperCase()}</span>{/if}</span>
            <span class="rc-queue-meta"><span class="rc-queue-name">{item.title}</span><span class="rc-queue-sub">{item.artist}</span></span>
            <span class="rc-queue-time">{item.durationMs ? formatTime(item.durationMs) : ""}</span>
          </button>
        {/each}
      {/if}
      <div class="rc-queue-section">Queue</div>
      {#if queue.length === 0}
        <div class="rc-queue-empty">Queue is empty.</div>
      {:else}
        {#each queue as item, index (item.id ?? `${item.title}-${index}`)}
          <button type="button" class="rc-queue-row" class:rc-queue-row-current={index === queueIndex} onclick={() => selectTrack(index)}>
            <span class="rc-queue-thumb">{#if item.artworkUrl}<img src={item.artworkUrl} alt="" />{:else}<span>{item.title.slice(0, 1).toUpperCase()}</span>{/if}</span>
            <span class="rc-queue-meta"><span class="rc-queue-name">{item.title}</span><span class="rc-queue-sub">{item.artist}{item.album ? ` — ${item.album}` : ""}</span></span>
            {#if index === queueIndex}
              <span class="rc-eq" aria-label="Now playing"><i></i><i></i><i></i></span>
            {:else}
              <span class="rc-queue-time">{item.durationMs ? formatTime(item.durationMs) : ""}</span>
            {/if}
          </button>
        {/each}
      {/if}
    </div>
  </div>
{/snippet}

{#snippet settingsPanel()}
  <div class="rc-settings" role="dialog" aria-label="ReChord player settings">
    <div class="rc-settings-head">
      <strong>Player settings</strong>
      <button type="button" class="rc-panel-close" aria-label="Close settings" onclick={() => (showSettings = false)}>{@render glyph("close")}</button>
    </div>
    <div class="rc-settings-scroll">
      <label class="rc-field">
        <span>Layout</span>
        <select value={settings.nowPlayingLayout} onchange={(event) => setOption("nowPlayingLayout", event.currentTarget.value)}>
          {#each RECHORD_CUSTOMIZATIONS.find((o) => o.id === "nowPlayingLayout")?.options ?? [] as option}
            <option value={option.value}>{option.label}</option>
          {/each}
        </select>
      </label>
      <label class="rc-field">
        <span>Player theme</span>
        <select value={settings.playerTheme} onchange={(event) => setOption("playerTheme", event.currentTarget.value)}>
          {#each RECHORD_CUSTOMIZATIONS.find((o) => o.id === "playerTheme")?.options ?? [] as option}
            <option value={option.value}>{option.label}</option>
          {/each}
        </select>
      </label>
      <label class="rc-field">
        <span>Lyrics style</span>
        <select value={settings.lyricsStyle} onchange={(event) => setOption("lyricsStyle", event.currentTarget.value)}>
          {#each RECHORD_CUSTOMIZATIONS.find((o) => o.id === "lyricsStyle")?.options ?? [] as option}
            <option value={option.value}>{option.label}</option>
          {/each}
        </select>
      </label>
      <div class="rc-settings-group">Vinyl</div>
      <label class="rc-field">
        <span>Colour source</span>
        <select value={settings.vinylColorMode} onchange={(event) => setOption("vinylColorMode", event.currentTarget.value)}>
          {#each RECHORD_CUSTOMIZATIONS.find((o) => o.id === "vinylColorMode")?.options ?? [] as option}
            <option value={option.value}>{option.label}</option>
          {/each}
        </select>
      </label>
      <label class="rc-field">
        <span>Finish</span>
        <select value={settings.vinylFinish} onchange={(event) => setOption("vinylFinish", event.currentTarget.value)}>
          {#each RECHORD_CUSTOMIZATIONS.find((o) => o.id === "vinylFinish")?.options ?? [] as option}
            <option value={option.value}>{option.label}</option>
          {/each}
        </select>
      </label>
      {#if settings.vinylColorMode === "CUSTOM"}
        <label class="rc-field">
          <span>Wax colour</span>
          <input type="color" value={settings.vinylCustomColor} oninput={(event) => setOption("vinylCustomColor", event.currentTarget.value)} />
        </label>
      {/if}
      <div class="rc-settings-group">Tape Deck</div>
      <label class="rc-field">
        <span>Reel finish</span>
        <select value={settings.reelFinish} onchange={(event) => setOption("reelFinish", event.currentTarget.value)}>
          {#each RECHORD_CUSTOMIZATIONS.find((o) => o.id === "reelFinish")?.options ?? [] as option}
            <option value={option.value}>{option.label}</option>
          {/each}
        </select>
      </label>
      <label class="rc-field">
        <span>Reel colour</span>
        <select value={settings.reelColorMode} onchange={(event) => setOption("reelColorMode", event.currentTarget.value)}>
          {#each RECHORD_CUSTOMIZATIONS.find((o) => o.id === "reelColorMode")?.options ?? [] as option}
            <option value={option.value}>{option.label}</option>
          {/each}
        </select>
      </label>
      <label class="rc-field">
        <span>Tape</span>
        <select value={settings.tapeColor} onchange={(event) => setOption("tapeColor", event.currentTarget.value)}>
          {#each RECHORD_CUSTOMIZATIONS.find((o) => o.id === "tapeColor")?.options ?? [] as option}
            <option value={option.value}>{option.label}</option>
          {/each}
        </select>
      </label>
      <label class="rc-field">
        <span>Album cover</span>
        <select value={settings.reelCover} onchange={(event) => setOption("reelCover", event.currentTarget.value)}>
          {#each RECHORD_CUSTOMIZATIONS.find((o) => o.id === "reelCover")?.options ?? [] as option}
            <option value={option.value}>{option.label}</option>
          {/each}
        </select>
      </label>
      <div class="rc-settings-group">Player</div>
      {#each RECHORD_CUSTOMIZATIONS.filter((option) => option.type === "toggle") as option (option.id)}
        <label class="rc-inline-toggle rc-settings-toggle">
          <input type="checkbox" checked={!!settings[option.id]} onchange={(event) => setOption(option.id, event.currentTarget.checked)} />
          <span>{option.label}</span>
        </label>
      {/each}
    </div>
    <div class="rc-settings-attribution">{RECHORD_SURFACE.attribution}</div>
  </div>
{/snippet}

<div
  class={`rc-player ${LAYOUT_CLASS}`}
  class:rc-wide={IS_WIDE}
  class:rc-compact={IS_COMPACT}
  class:rc-dark={IS_DARK}
  class:rc-theme-legacy={settings.playerTheme === "LEGACY"}
  class:rc-theme-simple={settings.playerTheme === "SIMPLE"}
  class:rc-reduced={settings.reduceAnimation}
  style={`${CSS_VARS};${WIDE_COLS}`}
  data-layout={settings.nowPlayingLayout}
  data-theme={settings.playerTheme}
  data-lyrics-style={settings.lyricsStyle}
  data-reel-finish={settings.reelFinish}
  data-reel-color={settings.reelColorMode}
>
  <div class="rc-backdrop" aria-hidden="true">
    {#if settings.playerTheme === "SIMPLE" && track?.artworkUrl}
      <img class="rc-backdrop-cover" src={track.artworkUrl} alt="" />
      <div class="rc-backdrop-tint"></div>
    {:else if settings.playerTheme === "LEGACY"}
      <span class="rc-blob rc-blob-a"></span>
      <span class="rc-blob rc-blob-b"></span>
      <span class="rc-blob rc-blob-c"></span>
      <span class="rc-blob rc-blob-d"></span>
    {:else}
      <span class="rc-mesh rc-mesh-a"></span>
      <span class="rc-mesh rc-mesh-b"></span>
      <span class="rc-mesh rc-mesh-c"></span>
      <span class="rc-mesh rc-mesh-d"></span>
      <span class="rc-mesh-fade"></span>
    {/if}
    <span class="rc-grain"></span>
  </div>

  <header class="rc-top">
    <button class="rc-handle" type="button" aria-label="Collapse player" onclick={() => { onClose?.(); fire("close"); }}></button>
    <div class="rc-top-row">
      <span class="rc-kicker">{IS_WIDE ? "Now playing" : "ReChord"}</span>
      <div class="rc-top-actions">
        {#if IS_WIDE}
          <button class="rc-top-btn" type="button" aria-label="Share" onclick={() => { onShare?.(); fire("share"); }}>{@render glyph("share")}</button>
        {/if}
        <button class="rc-top-btn" type="button" aria-label="Player settings" onclick={() => (showSettings = !showSettings)}>{@render glyph("settings")}</button>
        <button class="rc-top-btn" type="button" aria-label="Close player" onclick={() => { onClose?.(); fire("close"); }}>{@render glyph("close")}</button>
      </div>
    </div>
    {@render statusCaption()}
  </header>

  {#if IS_WIDE}
    <div class="rc-wide-body">
      <section class="rc-wide-art" aria-label="Artwork">
        {#if settings.nowPlayingLayout === "VINYL"}
          {@render vinylDisc()}
        {:else if settings.nowPlayingLayout === "POSTER"}
          {@render posterArt()}
        {:else if settings.nowPlayingLayout === "TAPE_DECK"}
          {@render tapeDeck()}
        {:else}
          {@render artworkArt("rc-art-wide")}
        {/if}
        {#if settings.showActionRail}
          {@render actionRail(true)}
        {/if}
      </section>

      <section class="rc-wide-pane" aria-label="Player controls">
        <div class="rc-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={wideTab === "main"} class:rc-tab-on={wideTab === "main"} onclick={() => (wideTab = "main")}>Player</button>
          <button type="button" role="tab" aria-selected={wideTab === "lyrics"} class:rc-tab-on={wideTab === "lyrics"} onclick={() => (wideTab = "lyrics")}>Lyrics</button>
          <button type="button" role="tab" aria-selected={wideTab === "queue"} class:rc-tab-on={wideTab === "queue"} onclick={() => (wideTab = "queue")}>Queue</button>
          <span class="rc-tab-indicator" style={`transform:translateX(${TAB_INDEX * 100}%)`} aria-hidden="true"></span>
        </div>

        <div class="rc-wide-tabbody">
          {#if wideTab === "main"}
            {@render metaBlock(true)}
            <div class="rc-wide-lyrics">
              {#if CURRENT_LINE}
                <button type="button" class="rc-preview-line" onclick={() => openPanel("lyrics")}>
                  <span class="rc-preview-now" class:rc-lyric-rise={LYRIC_STYLE.rise}>{CURRENT_LINE.text}</span>
                  {#if NEXT_LINE}<span class="rc-preview-next">{NEXT_LINE.text}</span>{/if}
                </button>
              {:else if !settings.hideLyricsPreview}
                <div class="rc-preview-empty">{lyricsLoading ? "Loading lyrics…" : lyricsUnavailable ? "No synced lyrics" : "Lyrics unavailable"}</div>
              {/if}
            </div>
            <div class="rc-wide-controls">
              {@render progressBar(IS_COMPACT)}
              {@render transport(IS_COMPACT)}
              {@render volumeBar()}
            </div>
            <div class="rc-wide-footer">
              <button type="button" class="rc-footer-btn" onclick={() => openPanel("queue")}>{@render glyph("queue")}<span>Queue</span></button>
              <button type="button" class="rc-footer-btn" onclick={() => openPanel("lyrics")}>{@render glyph("lyrics")}<span>Lyrics</span></button>
              <button type="button" class="rc-footer-btn" class:rc-on={localLiked} onclick={toggleLike}>{@render glyph("heart")}<span>Like</span></button>
            </div>
          {:else if wideTab === "lyrics"}
            {@render lyricsPanel(true)}
          {:else}
            {@render queuePanel(true)}
          {/if}
        </div>
      </section>
    </div>
  {:else}
    <div class="rc-portrait-body">
      <div class="rc-stage">
        {#if settings.nowPlayingLayout === "VINYL"}
          {@render vinylDisc()}
        {:else if settings.nowPlayingLayout === "POSTER"}
          {@render posterArt()}
        {:else if settings.nowPlayingLayout === "TAPE_DECK"}
          {@render tapeDeck()}
        {:else}
          {@render artworkArt("rc-art-portrait")}
        {/if}
        {#if settings.showActionRail && settings.nowPlayingLayout !== "POSTER"}
          {@render actionRail(true)}
        {/if}
      </div>

      {@render metaBlock(false)}

      {#if !settings.hideLyricsPreview && settings.nowPlayingLayout !== "POSTER"}
        <div class="rc-preview">
          {#if CURRENT_LINE}
            <button type="button" class="rc-preview-line" onclick={() => openPanel("lyrics")}>
              <span class="rc-preview-now" class:rc-lyric-rise={LYRIC_STYLE.rise} class:rc-lyric-bloom={LYRIC_STYLE.bloom} class:rc-lyric-shimmer={LYRIC_STYLE.shimmer}>{CURRENT_LINE.text}</span>
              {#if NEXT_LINE}<span class="rc-preview-next">{NEXT_LINE.text}</span>{/if}
            </button>
          {:else}
            <button type="button" class="rc-preview-empty" onclick={() => openPanel("lyrics")}>
              {lyricsLoading ? "Loading lyrics…" : lyricsUnavailable ? "No lyrics for this track" : "Tap for lyrics"}
            </button>
          {/if}
        </div>
      {/if}

      <div class="rc-controls">
        {@render progressBar(false)}
        {@render transport(false)}
        {@render volumeBar()}
      </div>
      {#if !settings.showActionRail}
        {@render actionRail(false)}
      {/if}
    </div>
  {/if}

  {#if panel !== "none" && !IS_WIDE}
    <div class="rc-sheet" role="dialog" aria-label={panel === "lyrics" ? "Lyrics" : "Queue"}>
      {#if panel === "lyrics"}
        {@render lyricsPanel(false)}
      {:else}
        {@render queuePanel(false)}
      {/if}
    </div>
  {/if}

  {#if showSettings && showCustomizationPanel}
    {@render settingsPanel()}
  {/if}

  <footer class="rc-attribution" aria-label="Source attribution">
    <span>ReChord</span>
    <span class="rc-attribution-sep">·</span>
    <a href="https://github.com/dabestakoh/ReChord" target="_blank" rel="noreferrer">dabestakoh/ReChord</a>
    <span class="rc-attribution-sep">·</span>
    <span>GPL-3.0</span>
  </footer>
</div>
