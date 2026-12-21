<script lang="ts">
  import { onMount } from "svelte";
  import "./styles.css";
  import LinerFullscreen from "./LinerFullscreen.svelte";
  import LinerOverlay from "./LinerOverlay.svelte";
  import LinerSettings from "./LinerSettings.svelte";
  import { normalizeLinerLyrics, toOverlayLyrics } from "./lyrics.ts";
  import {
    accentCssVars,
    accentTones,
    loadLinerOptions,
    mergeLinerOptions,
    resolveTheme,
    saveAccent,
    saveLinerOptions,
    saveOverlaySettings,
  } from "./themes.ts";
  import {
    LINER_ATTRIBUTION,
    type LinerOptions,
    type LinerPlayerProps,
    type LinerVariant,
  } from "./types.ts";

  // Root wrapper for the Liner port. Fullscreen is the desktop player (always
  // dark shell with Kawarp backdrop, frame glass, scaled stage column and
  // canvas lyrics); overlay is the desktop mini player (48px card + 30px
  // lyrics tray). Options persist at divine:liner-options:v1 plus the legacy
  // accent/overlay keys, and the settings dialog exposes the upstream
  // Appearance and Overlay tabs.
  let {
    variant = "fullscreen",
    track = null,
    queue = [],
    queueIndex = 0,
    playing = false,
    loading = false,
    positionMs = 0,
    durationMs = 0,
    volume = 1,
    lyrics = null,
    lyricsLoading = false,
    lyricsError = null,
    liked = false,
    likedTrackIds = [],
    shuffle = false,
    repeat = "off",
    reducedMotion = false,
    isLandscape = false,
    effectsReady = true,
    attribution = LINER_ATTRIBUTION,
    initialOptions,
    settingsOpen = false,
    overlayVisible = true,
    onPlayPause,
    onNext,
    onPrev,
    onSeek,
    onSeekBy,
    onVolumeChange,
    onLike,
    onShuffle,
    onRepeat,
    onClose,
    onOpenMain,
    onOverlayAction,
    onSelectTrack,
    onToggleVariant,
  }: LinerPlayerProps = $props();

  let options = $state<LinerOptions>(
    mergeLinerOptions(loadLinerOptions(), initialOptions),
  );
  let ownsSettings = $state(settingsOpen);
  let internalVariant = $state<LinerVariant>(variant);

  $effect(() => {
    if (variant !== internalVariant) internalVariant = variant;
  });
  $effect(() => {
    if (settingsOpen && !ownsSettings) ownsSettings = true;
  });

  let prefersDark = $state(true);
  let viewportLandscape = $state(false);

  onMount(() => {
    const darkQuery = window.matchMedia("(prefers-color-scheme: dark)");
    const updateDark = () => (prefersDark = darkQuery.matches);
    updateDark();
    darkQuery.addEventListener("change", updateDark);

    const updateViewport = () => {
      viewportLandscape = window.innerWidth > window.innerHeight;
    };
    updateViewport();
    window.addEventListener("resize", updateViewport);

    return () => {
      darkQuery.removeEventListener("change", updateDark);
      window.removeEventListener("resize", updateViewport);
    };
  });

  const resolvedTheme = $derived(
    resolveTheme(options.theme, prefersDark),
  );
  const themeDark = $derived(resolvedTheme === "dark");
  const landscape = $derived(isLandscape || viewportLandscape);
  const activeVariant = $derived(internalVariant);

  const effectiveDuration = $derived(
    durationMs || track?.durationMs || track?.duration_ms || 0,
  );
  const trackId = $derived(track?.id ?? "liner-track");
  const coverUrl = $derived(
    track?.coverUrl || track?.cover || track?.artwork || track?.thumbnail || "",
  );
  const artists = $derived(track?.artists || track?.artist || "");
  const isLocal = $derived(Boolean(track?.isLocal));
  const likedResolved = $derived(
    Boolean(liked) ||
      Boolean(track?.id && likedTrackIds?.includes(track.id)),
  );

  // adapt Divine / caller track aliases into the upstream record shape
  const adaptedTrack = $derived(
    track
      ? {
          ...track,
          id: track.id,
          title: track.title || "Unknown title",
          artist: artists,
          artists,
          coverUrl,
          durationMs: effectiveDuration,
          isLocal,
        }
      : null,
  );

  const normalizedLyrics = $derived(normalizeLinerLyrics(lyrics));
  const overlayLyrics = $derived(
    toOverlayLyrics(lyrics, trackId),
  );

  const rootAccentVars = $derived(accentCssVars(options.accent, themeDark));
  const darkAccentVars = $derived(accentCssVars(options.accent, true));
  const overlayAccentColor = $derived(accentTones(options.accent, true).text);

  function patchOptions(patch: Partial<LinerOptions>) {
    options = { ...options, ...patch };
    saveLinerOptions(options);
    if (patch.accent !== undefined) saveAccent(patch.accent);
    if (patch.overlay !== undefined) saveOverlaySettings(options.overlay);
  }

  function toggleVariant(next?: LinerVariant) {
    const target = next ?? (activeVariant === "fullscreen" ? "overlay" : "fullscreen");
    internalVariant = target;
    onToggleVariant?.(target);
  }

  function handleSeekBy(deltaMs: number) {
    if (onSeekBy) onSeekBy(deltaMs);
    else if (onSeek) onSeek(Math.max(0, Math.min(effectiveDuration || Infinity, positionMs + deltaMs)));
  }

  function handleNext() {
    onNext?.();
  }
</script>

<div
  class="liner-root"
  class:liner-root--fullscreen={activeVariant === "fullscreen"}
  class:liner-root--overlay={activeVariant === "overlay"}
  data-liner-variant={activeVariant}
  data-theme={themeDark ? "dark" : "light"}
  data-reduced-motion={reducedMotion ? "true" : "false"}
  style={`${activeVariant === "fullscreen" ? darkAccentVars : rootAccentVars}`}
>
  {#if activeVariant === "fullscreen"}
    <LinerFullscreen
      track={adaptedTrack}
      {playing}
      {loading}
      {positionMs}
      durationMs={effectiveDuration}
      {volume}
      lyrics={normalizedLyrics}
      {lyricsLoading}
      {lyricsError}
      liked={likedResolved}
      {shuffle}
      {repeat}
      {landscape}
      {effectsReady}
      {options}
      onPlayPause={() => onPlayPause?.()}
      onNext={handleNext}
      onPrev={() => onPrev?.()}
      onSeek={(pos) => onSeek?.(pos)}
      onVolumeChange={(gain) => onVolumeChange?.(gain)}
      onLike={() => track && onLike?.(track)}
      onShuffle={() => onShuffle?.()}
      onRepeat={() => onRepeat?.()}
      onClose={() => onClose?.()}
      onOpenSettings={() => (ownsSettings = true)}
      onOpenArtist={() => onOverlayAction?.("openArtist")}
      onOffsetChange={(offsetMs) => patchOptions({ lyricsOffsetMs: offsetMs })}
      onSeekLine={(startMs) => onSeek?.(startMs)}
    />
  {:else}
    <LinerOverlay
      track={adaptedTrack}
      {playing}
      {positionMs}
      durationMs={effectiveDuration}
      {volume}
      liked={likedResolved}
      {isLocal}
      lyrics={overlayLyrics}
      {overlayVisible}
      showLyrics={options.overlay.showLyrics}
      openMainOnDoubleClick={options.overlay.openMainOnDoubleClick}
      mascot={options.overlay.mascot}
      accentColor={overlayAccentColor}
      onPlayPause={() => onPlayPause?.()}
      onNext={handleNext}
      onPrev={() => onPrev?.()}
      onSeek={(pos) => onSeek?.(pos)}
      onVolumeChange={(gain) => onVolumeChange?.(gain)}
      onLike={() => track && onLike?.(track)}
      onOpenMain={() => onOpenMain?.()}
      onAction={(action, payload) => onOverlayAction?.(action, payload)}
    />
  {/if}

  <div class="liner-attribution" aria-label="Source attribution">{attribution}</div>

  <LinerSettings
    open={ownsSettings}
    {options}
    playing={playing}
    {themeDark}
    onUpdate={patchOptions}
    onClose={() => (ownsSettings = false)}
  />
</div>
