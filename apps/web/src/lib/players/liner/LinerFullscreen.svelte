<script lang="ts">
  import { cubicBezier } from "./canvasEngine.ts";
  import LinerCanvasLyrics from "./LinerCanvasLyrics.svelte";
  import LinerFrameGlass from "./LinerFrameGlass.svelte";
  import LinerIcon from "./LinerIcon.svelte";
  import LinerKawarp from "./LinerKawarp.svelte";
  import LinerNotch from "./LinerNotch.svelte";
  import LinerPlayerUiElements from "./LinerPlayerUiElements.svelte";
  import LinerTopNotch from "./LinerTopNotch.svelte";
  import type {
    CanvasLyrics,
    LinerOptions,
    LinerTrack,
    RepeatMode,
  } from "./types.ts";

  // Port of FullscreenPlayer: always-dark fullscreen shell with Kawarp
  // backdrop + blurred cover fallback (blur 64px saturate 1.3 scale 1.3),
  // black/40 scrim, 6px frame glass with 18px clipped bottom corners,
  // inset-1.5 content, left art/controls column and right canvas lyrics
  // column (pl-2 pr-6 when active; zero-width compact when no lyrics), top
  // glass notch (lyrics controls / loading / missing status), and close notch
  // at top-left. Mobile/portrait stacks the stage above the lyrics.
  const KAWARP_FADE_IN_MS = 600;

  const notchInEase = cubicBezier(0.32, 0.72, 0, 1);
  const notchOutEase = cubicBezier(0.4, 0, 0.2, 1);

  function notchIn(
    _node: Element,
    params?: { duration?: number },
  ) {
    return {
      duration: params?.duration ?? 400,
      easing: notchInEase,
      css: (t: number) => `opacity:${t};transform:translateY(${(t - 1) * 12}px)`,
    };
  }

  function notchOut(
    _node: Element,
    params?: { duration?: number },
  ) {
    return {
      duration: params?.duration ?? 240,
      easing: notchOutEase,
      css: (t: number) => `opacity:${1 - t};transform:translateY(${-12 * t}px)`,
    };
  }

  let {
    track = null,
    playing = false,
    loading = false,
    positionMs = 0,
    durationMs = 0,
    volume = 1,
    lyrics,
    lyricsLoading = false,
    lyricsError = null,
    instrumental = false,
    liked = false,
    shuffle = false,
    repeat = "off",
    isLandscape = false,
    effectsReady = true,
    options,
    onPlayPause,
    onNext,
    onPrev,
    onSeek,
    onVolumeChange,
    onLike,
    onShuffle,
    onRepeat,
    onClose,
    onOpenSettings,
    onOpenArtist,
    onOffsetChange,
    onSeekLine,
  }: {
    track?: LinerTrack | null;
    playing?: boolean;
    loading?: boolean;
    positionMs?: number;
    durationMs?: number;
    volume?: number;
    lyrics: CanvasLyrics;
    lyricsLoading?: boolean;
    lyricsError?: string | null;
    instrumental?: boolean;
    liked?: boolean;
    shuffle?: boolean;
    repeat?: RepeatMode;
    isLandscape?: boolean;
    effectsReady?: boolean;
    options: LinerOptions;
    onPlayPause?: () => void;
    onNext?: () => void;
    onPrev?: () => void;
    onSeek?: (positionMs: number) => void;
    onVolumeChange?: (gain: number) => void;
    onLike?: () => void;
    onShuffle?: () => void;
    onRepeat?: () => void;
    onClose?: () => void;
    onOpenSettings?: () => void;
    onOpenArtist?: (artistId: string) => void;
    onOffsetChange?: (offsetMs: number) => void;
    onSeekLine?: (lineStartMs: number) => void;
  } = $props();

  const coverUrl = $derived(
    track?.coverUrl || track?.cover || track?.artwork || track?.thumbnail || "",
  );
  const effectiveDuration = $derived(durationMs || track?.durationMs || track?.duration_ms || 0);
  const hasTrack = $derived(Boolean(track));
  const hasLyrics = $derived(lyrics.lines.length > 0);
  const hasTrackQuery = $derived(Boolean(track?.title || track?.artists || track?.artist));
  const isLyricsLoading = $derived(!hasLyrics && lyricsLoading);
  const isLyricsMissing = $derived(hasTrack && !hasLyrics && !lyricsLoading);
  const isInstrumental = $derived(
    instrumental || (hasLyrics && lyrics.lines.length === 1 && (lyrics.lines[0]?.isInstrumental || lyrics.lines[0]?.text === "[INSTRUMENTAL]")),
  );
  const showLyricsControls = $derived(hasLyrics && !lyricsLoading && hasTrackQuery);
  const showTopNotch = $derived(showLyricsControls || isLyricsLoading || isLyricsMissing);

  // Settled layout: while lyrics load keep the previous compact state; once
  // resolved return compact when there are no lyrics, otherwise vertical.
  const initialResolvedCompact = Boolean(track) && !lyricsLoading && !hasLyrics;
  let compactState = $state(initialResolvedCompact);
  const resolved = $derived(Boolean(track) && !lyricsLoading);
  const resolvedCompact = $derived(!hasLyrics);
  $effect(() => {
    if (resolved && compactState !== resolvedCompact) compactState = resolvedCompact;
  });
  const isCompact = $derived(resolved ? resolvedCompact : compactState);

  let kawarpShown = $state(false);
  let kawarpTimer: number | undefined;

  function resetKawarp() {
    kawarpShown = false;
    if (kawarpTimer !== undefined) {
      window.clearTimeout(kawarpTimer);
      kawarpTimer = undefined;
    }
  }

  function handleKawarpLoad() {
    if (kawarpTimer !== undefined) window.clearTimeout(kawarpTimer);
    kawarpTimer = window.setTimeout(() => {
      kawarpTimer = undefined;
      kawarpShown = true;
    }, KAWARP_FADE_IN_MS);
  }

  $effect(() => {
    coverUrl;
    resetKawarp();
    return () => {
      if (kawarpTimer !== undefined) window.clearTimeout(kawarpTimer);
    };
  });

  const backgroundEnabled = $derived(options.lyricsBackground !== false);
  const showFallbackBlur = $derived(
    backgroundEnabled && Boolean(coverUrl) && !kawarpShown,
  );
</script>

<div
  class="liner-fullscreen"
  data-theme="dark"
  data-compact={isCompact ? "true" : "false"}
  class:liner-fullscreen--landscape={isLandscape}
  class:liner-fullscreen--with-lyrics={hasLyrics}
>
  <div class="liner-fullscreen__backdrop" aria-hidden="true">
    <div class="liner-fullscreen__bg-color"></div>
    {#if showFallbackBlur}
      <img
        src={coverUrl}
        alt=""
        draggable="false"
        class="liner-fullscreen__blur-fallback"
      />
    {/if}
    {#if effectsReady && backgroundEnabled}
      <LinerKawarp
        src={coverUrl || null}
        onLoad={handleKawarpLoad}
        onError={() => {}}
      />
    {/if}
  </div>

  <div class="liner-fullscreen__scrim" aria-hidden="true"></div>

  <LinerFrameGlass />

  <div class="liner-fullscreen__content">
    <div class="liner-fullscreen__stage">
      <LinerPlayerUiElements
        {track}
        {liked}
        {playing}
        loading={loading || (isLyricsLoading && playing)}
        {positionMs}
        durationMs={effectiveDuration}
        {volume}
        {shuffle}
        {repeat}
        layout={isCompact ? "horizontal" : "vertical"}
        onPlayPause={() => onPlayPause?.()}
        onNext={() => onNext?.()}
        onPrev={() => onPrev?.()}
        onSeek={(pos) => onSeek?.(pos)}
        onVolumeChange={(gain) => onVolumeChange?.(gain)}
        onLike={() => onLike?.()}
        onShuffle={() => onShuffle?.()}
        onRepeat={() => onRepeat?.()}
        onOpenArtist={(id) => onOpenArtist?.(id)}
      />
    </div>

    <div
      class="liner-fullscreen__lyrics-col"
      class:liner-fullscreen__lyrics-col--compact={isCompact}
      class:liner-fullscreen__lyrics-col--empty={!hasLyrics}
    >
      <div
        class="liner-fullscreen__lyrics-inner"
        style={`display:${hasLyrics ? "flex" : "none"}`}
      >
        {#key track?.id ?? coverUrl ?? "liner-track"}
          <div class="liner-fullscreen__lyrics-view">
            {#if hasLyrics}
              <LinerCanvasLyrics
                lyrics={lyrics}
                {positionMs}
                {playing}
                offsetMs={options.lyricsOffsetMs}
                fogEnabled={options.lyricsFog}
                class="liner-fullscreen__canvas"
                onSeekLine={(start) => onSeekLine?.(start)}
              />
            {/if}
          </div>
        {/key}
      </div>
    </div>
  </div>

  {#if showTopNotch}
    <div class="liner-fullscreen__top-notch">
      <div in:notchIn={{ duration: 400 }} out:notchOut={{ duration: 240 }}>
        <LinerTopNotch
          showControls={showLyricsControls}
          {hasLyrics}
          loading={isLyricsLoading}
          missing={isLyricsMissing && !lyricsError}
          {instrumental}
          timed={lyrics.timed}
          wordLevel={lyrics.wordLevel}
          {track}
          offsetMs={options.lyricsOffsetMs}
          onOffsetChange={(offset) => onOffsetChange?.(offset)}
        />
      </div>
    </div>
  {/if}

  <div class="liner-fullscreen__close-notch">
    <LinerNotch align="start" tone="glass" blur={true}>
      <button
        type="button"
        class="liner-notch-btn liner-notch-btn--close"
        aria-label="Close fullscreen player"
        onclick={() => onClose?.()}
      >
        <LinerIcon name="down" size={16} />
      </button>
    </LinerNotch>
  </div>

  {#if onOpenSettings}
    <div class="liner-fullscreen__settings-notch">
      <LinerNotch align="end" tone="glass" blur={true}>
        <button
          type="button"
          class="liner-notch-btn"
          aria-label="Player settings"
          onclick={() => onOpenSettings?.()}
        >
          <LinerIcon name="gear" size={15} />
        </button>
      </LinerNotch>
    </div>
  {/if}
</div>
