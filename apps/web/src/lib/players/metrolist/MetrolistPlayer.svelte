<script lang="ts">
  import { untrack } from "svelte";
  import type {
    MetrolistCustomizationOption,
    MetrolistCustomizationState,
    MetrolistLyricLine,
    MetrolistLyricsAnimationStyle,
    MetrolistPlayerProps,
    MetrolistRepeatMode,
  } from "./index.ts";
  import {
    METROLIST_CUSTOMIZATIONS,
    METROLIST_DEFAULT_CUSTOMIZATIONS,
  } from "./index.ts";
  import {
    MATERIAL_DEFAULT_ACCENT,
    buildPalette,
    rememberArtworkSeed,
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
    bufferedMs = 0,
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
    accentColor = null,
    settings: settingsOverride = undefined,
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
    onShare,
    onClose,
    onCast,
    onVideo,
    onProviderChange,
    onCustomizationChange,
    emit,
  }: MetrolistPlayerProps = $props();

  let settings = $state<MetrolistCustomizationState>({
    ...METROLIST_DEFAULT_CUSTOMIZATIONS,
    ...(settingsOverride ?? {}),
  });

  let activePanel = $state<"none" | "lyrics" | "queue">("none");
  let showSettings = $state(false);
  let systemDark = $state(true);
  let viewportWidth = $state(typeof window === "undefined" ? 412 : window.innerWidth);
  let viewportHeight = $state(typeof window === "undefined" ? 915 : window.innerHeight);
  let scrubPosition = $state<number | null>(null);
  let scrubbing = $state(false);
  let localVolume = $state(volume);
  let lastAudibleVolume = $state(volume > 0 ? volume : 0.8);
  let localRepeat = $state<MetrolistRepeatMode>(repeatMode);
  let localShuffle = $state(shuffleEnabled);
  let localLiked = $state(isLiked);
  let videoMode = $state(false);
  let seed = $state<ArtworkSeed | null>(null);
  let shareCopied = $state(false);
  let lyricsListEl: HTMLDivElement | undefined = $state();
  let scrubEl: HTMLDivElement | undefined = $state();
  let volumeEl: HTMLDivElement | undefined = $state();

  const WAVE_ALIASES: Record<string, MetrolistLyricsAnimationStyle> = {
    APPLE: "APPLE",
    BRACCATO: "BRACCATO",
    EXPRESSIVE: "EXPRESSIVE",
    GLOW: "EXPRESSIVE",
    SLIDE: "EXPRESSIVE",
    SIMPLE: "SIMPLE",
    FADE: "SIMPLE",
    KARAOKE: "SIMPLE",
    NONE: "NONE",
  };

  const WAVE_SLIDERS = ["WAVY", "SQUIGGLY", "LINEAR_WAVY"];

  const DURATION = $derived(durationMs > 0 ? durationMs : (track?.durationMs ?? 0));
  const SHOWN_POSITION = $derived(
    Math.max(0, Math.min(DURATION || Number.MAX_SAFE_INTEGER, scrubPosition ?? positionMs)),
  );
  const PROGRESS = $derived(DURATION > 0 ? SHOWN_POSITION / DURATION : 0);
  const BUFFER_PROGRESS = $derived(
    DURATION > 0 ? Math.max(PROGRESS, Math.min(1, bufferedMs / DURATION)) : 0,
  );
  const EFFECTIVE_THEME_MODE = $derived(themeMode ?? settings.themeMode);
  const EFFECTIVE_ACCENT = $derived(
    accentColor ?? (settings.accentColor || MATERIAL_DEFAULT_ACCENT),
  );
  const IS_DARK = $derived(
    EFFECTIVE_THEME_MODE === "AUTO"
      ? systemDark
      : EFFECTIVE_THEME_MODE !== "LIGHT",
  );
  const PALETTE = $derived(
    buildPalette(
      EFFECTIVE_ACCENT,
      settings.themePaletteStyle,
      EFFECTIVE_THEME_MODE,
      seed,
      systemDark,
    ),
  );
  const IS_DESKTOP = $derived(
    layout === "desktop" ||
      (layout === "auto" && viewportWidth >= 1024 && viewportWidth > viewportHeight * 1.1),
  );
  const IS_LANDSCAPE = $derived(
    !IS_DESKTOP &&
      (layout === "landscape" ||
        (layout === "auto" &&
          viewportWidth >= 640 &&
          viewportWidth > viewportHeight * 1.15 &&
          viewportHeight < 620)),
  );
  const IS_COMPACT = $derived(IS_LANDSCAPE && viewportHeight < 480);
  const SCALE = $derived(
    settings.enableLandscapeScaling && IS_LANDSCAPE
      ? Math.max(0.78, Math.min(1.1, viewportHeight / 420))
      : 1,
  );
  const ART_URL = $derived(
    track?.artworkUrl ? `url("${track.artworkUrl.replace(/"/g, "%22")}")` : "none",
  );
  const SHOW_CANVAS = $derived(
    Boolean(
      track?.canvasUrl &&
        (settings.playerCanvasEnabled || settings.playerThumbnailStyle === "CANVAS"),
    ),
  );
  const FULLSCREEN_ART = $derived(
    settings.playerThumbnailStyle === "FULLSCREEN" && Boolean(track?.artworkUrl),
  );
  const SHORT_PORTRAIT = $derived(!IS_DESKTOP && !IS_LANDSCAPE && viewportHeight < 560);
  const ARTWORK_BESIDE_TITLE = $derived(
    !IS_DESKTOP && !IS_LANDSCAPE && !FULLSCREEN_ART && viewportHeight < 600,
  );
  const IS_WAVE_SLIDER = $derived(WAVE_SLIDERS.includes(settings.sliderStyle));
  const LYRICS_ANIM = $derived(
    WAVE_ALIASES[String(settings.lyricsAnimationStyle).trim().toUpperCase()] ?? "APPLE",
  );
  const HAS_LYRICS = $derived(Boolean(lyrics && lyrics.lines.length > 0));
  const LINES = $derived<MetrolistLyricLine[]>(lyrics?.lines ?? []);
  const SYNCED = $derived(lyrics?.synced !== false);
  const OFFSET = $derived(lyricsOffsetMs || settings.globalLyricsOffsetMs || 0);
  const LYRIC_POSITION = $derived(SHOWN_POSITION - OFFSET);
  const UNLIT_ALPHA = $derived(
    IS_LANDSCAPE || IS_COMPACT ? 0.58 : settings.lyricsPlusLighter ? 0.2 : 0.35,
  );
  const LYRICS_PROVIDER = $derived(
    lyrics?.provider?.trim() || lyrics?.label?.trim() || lyrics?.source?.trim() || "",
  );
  const HAS_TRANSLATIONS = $derived(LINES.some((line) => Boolean(line.translation)));
  const HAS_ROMANIZATION = $derived(LINES.some((line) => Boolean(line.romanization)));
  const PLAYING_ORIGIN = $derived(
    playedBy
      ? `Played by ${playedBy}`
      : playOrigin
        ? `Playing from ${playOrigin}`
        : track?.source
          ? `Playing from ${track.source}`
          : "",
  );
  const HAS_PREVIOUS = $derived(queueIndex > 0 || positionMs > 3000);
  const HAS_NEXT = $derived(queueIndex < Math.max(0, queue.length - 1));
  const ACTIVE_LYRIC = $derived.by(() => {
    if (!LINES.length || !SYNCED) return -1;
    let found = -1;
    for (let i = 0; i < LINES.length; i += 1) {
      const t = LINES[i].t;
      if (t == null) continue;
      if (t <= LYRIC_POSITION) found = i;
      else break;
    }
    if (found < 0) return -1;
    if (!settings.lyricsActiveByRealTiming) return found;
    const line = LINES[found];
    const nextT = found + 1 < LINES.length ? LINES[found + 1].t : null;
    const end = line.end ?? nextT;
    if (end == null) return found;
    return LYRIC_POSITION <= end + 120 ? found : -1;
  });
  const FOUND_LYRIC = $derived.by(() => {
    if (!LINES.length || !SYNCED) return -1;
    let found = -1;
    for (let i = 0; i < LINES.length; i += 1) {
      const t = LINES[i].t;
      if (t == null) continue;
      if (t <= LYRIC_POSITION) found = i;
      else break;
    }
    return found;
  });
  const CURRENT_LINE = $derived(FOUND_LYRIC >= 0 ? LINES[FOUND_LYRIC] : null);
  const NEXT_LINE = $derived(
    FOUND_LYRIC >= 0 && FOUND_LYRIC + 1 < LINES.length ? LINES[FOUND_LYRIC + 1] : null,
  );
  const ACTIVE_LINE_PROGRESS = $derived.by(() => {
    if (!CURRENT_LINE || CURRENT_LINE.t == null) return 0;
    const start = CURRENT_LINE.t;
    const nextT = FOUND_LYRIC + 1 < LINES.length ? LINES[FOUND_LYRIC + 1].t : null;
    const end = CURRENT_LINE.end ?? nextT ?? DURATION;
    if (end == null || end <= start) return 0;
    return Math.max(0, Math.min(1, (LYRIC_POSITION - start) / (end - start)));
  });
  const WAVE_PATH = $derived(
    settings.sliderStyle === "SQUIGGLY"
      ? wavePath(4.2, 9)
      : settings.sliderStyle === "LINEAR_WAVY"
        ? wavePath(4, 20)
        : wavePath(5, 24),
  );
  const IS_LIQUID = $derived(
    settings.playerBackgroundStyle === "LIQUID" && !FULLSCREEN_ART,
  );
  const GROUPED_OPTIONS = $derived.by(() => {
    const groups = new Map<string, MetrolistCustomizationOption[]>();
    for (const option of METROLIST_CUSTOMIZATIONS) {
      const list = groups.get(option.group) ?? [];
      list.push(option);
      groups.set(option.group, list);
    }
    return [...groups.entries()];
  });
  const CSS_VARS = $derived(
    [
      `--ml-primary:${PALETTE.primary}`,
      `--ml-on-primary:${PALETTE.onPrimary}`,
      `--ml-primary-container:${PALETTE.primaryContainer}`,
      `--ml-on-primary-container:${PALETTE.onPrimaryContainer}`,
      `--ml-secondary:${PALETTE.secondary}`,
      `--ml-on-secondary:${PALETTE.onSecondary}`,
      `--ml-secondary-container:${PALETTE.secondaryContainer}`,
      `--ml-on-secondary-container:${PALETTE.onSecondaryContainer}`,
      `--ml-tertiary:${PALETTE.tertiary}`,
      `--ml-surface:${PALETTE.surface}`,
      `--ml-surface-container-low:${PALETTE.surfaceContainerLow}`,
      `--ml-surface-container:${PALETTE.surfaceContainer}`,
      `--ml-surface-container-high:${PALETTE.surfaceContainerHigh}`,
      `--ml-surface-variant:${PALETTE.surfaceVariant}`,
      `--ml-on-surface:${PALETTE.onSurface}`,
      `--ml-on-surface-variant:${PALETTE.onSurfaceVariant}`,
      `--ml-outline:${PALETTE.outline}`,
      `--ml-outline-variant:${PALETTE.outlineVariant}`,
      `--ml-bg:${PALETTE.background}`,
      `--ml-scrim:${PALETTE.scrim}`,
      `--ml-gradient-1:${PALETTE.gradient[0]}`,
      `--ml-gradient-2:${PALETTE.gradient[1]}`,
      `--ml-gradient-3:${PALETTE.gradient[2]}`,
      `--ml-gradient-4:${PALETTE.gradient[3]}`,
      `--ml-liquid-fg:${PALETTE.isLightSurface ? "#000000" : "#FFFFFF"}`,
      `--ml-art:${ART_URL}`,
      `--ml-lyric-size:${settings.lyricsTextSize}px`,
      `--ml-line-spacing:${settings.lyricsLineSpacing}`,
      `--ml-unlit-alpha:${UNLIT_ALPHA}`,
      `--ml-track-thickness:${settings.sliderTrackThicknessDp}px`,
      `--ml-pane-width:${settings.desktopLyricsPaneWidth}px`,
      `--ml-landscape-scale:${SCALE.toFixed(3)}`,
    ].join(";"),
  );

  function wavePath(amplitude: number, wavelength: number): string {
    const width = 300;
    const mid = 12;
    const half = wavelength / 2;
    let d = `M0 ${mid}`;
    let up = true;
    for (let x = 0; x < width; x += half) {
      const nx = Math.min(width, x + half);
      const cy = up ? mid - amplitude : mid + amplitude;
      d += ` Q ${((x + nx) / 2).toFixed(2)} ${cy} ${nx.toFixed(2)} ${mid}`;
      up = !up;
    }
    return d;
  }

  function lineScale(active: boolean, distance: number): number {
    if (active || !settings.lyricsAutoScroll) return 1;
    if (SYNCED) {
      if (distance <= 1) return 0.97;
      if (distance <= 3) return 0.93;
      if (distance === 4) return 0.9;
      return 0.85;
    }
    return 0.92;
  }

  function lineBlur(active: boolean, distance: number): number {
    if (active || !settings.lyricsProgressiveBlur || !SYNCED) return 0;
    return Math.min(4, distance * 0.85);
  }

  function lineAlpha(active: boolean, index: number): number {
    if (active) return 1;
    if (!SYNCED) return 0.82;
    if (settings.lyricsActiveByRealTiming && FOUND_LYRIC > index) return 0.24;
    return UNLIT_ALPHA;
  }

  function formatTime(ms: number): string {
    if (!Number.isFinite(ms) || ms < 0) return "0:00";
    const total = Math.floor(ms / 1000);
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const seconds = total % 60;
    if (hours > 0) {
      return `${hours}:${minutes.toString().padStart(2, "0")}:${seconds.toString().padStart(2, "0")}`;
    }
    return `${minutes}:${seconds.toString().padStart(2, "0")}`;
  }

  function emitEvent(name: string, detail?: unknown) {
    emit?.(name, detail);
  }

  function notifySettings() {
    onCustomizationChange?.({ ...settings });
  }

  function setOption(id: string, value: string | number | boolean) {
    (settings as Record<string, string | number | boolean>)[id] = value;
    notifySettings();
  }

  function togglePlay() {
    if (isPlaying) {
      onPause?.();
      emitEvent("pause");
    } else {
      onPlay?.();
      emitEvent("play");
    }
  }

  function goNext() {
    if (!HAS_NEXT) return;
    onNext?.();
    emitEvent("next");
  }

  function goPrev() {
    const prevHandler = onPrev ?? onPrevious;
    if (positionMs > 3000 || queueIndex <= 0) {
      commitSeek(0);
      return;
    }
    prevHandler?.();
    emitEvent("prev");
  }

  function commitSeek(ms: number) {
    const clamped = Math.max(0, Math.min(DURATION || ms, Math.round(ms)));
    scrubPosition = null;
    onSeek?.(clamped);
    onSeekFinished?.(clamped);
    emitEvent("seek", clamped);
  }

  function fractionFromPointer(event: PointerEvent, el: HTMLElement | undefined): number {
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    return Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
  }

  function scrubDown(event: PointerEvent) {
    if (DURATION <= 0) return;
    scrubbing = true;
    (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
    scrubPosition = fractionFromPointer(event, scrubEl) * DURATION;
  }

  function scrubMove(event: PointerEvent) {
    if (!scrubbing || DURATION <= 0) return;
    scrubPosition = fractionFromPointer(event, scrubEl) * DURATION;
  }

  function scrubUp(event: PointerEvent) {
    if (!scrubbing) return;
    scrubbing = false;
    (event.currentTarget as HTMLElement).releasePointerCapture?.(event.pointerId);
    commitSeek(fractionFromPointer(event, scrubEl) * DURATION);
  }

  function scrubKey(event: KeyboardEvent) {
    if (!DURATION) return;
    const step = event.shiftKey ? 15000 : 5000;
    if (event.key === "ArrowRight" || event.key === "ArrowUp") {
      event.preventDefault();
      commitSeek(Math.min(DURATION, positionMs + step));
    } else if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
      event.preventDefault();
      commitSeek(Math.max(0, positionMs - step));
    } else if (event.key === "Home") {
      event.preventDefault();
      commitSeek(0);
    } else if (event.key === "End") {
      event.preventDefault();
      commitSeek(DURATION);
    }
  }

  function applyVolume(next: number) {
    const clamped = Math.max(0, Math.min(1, next));
    localVolume = clamped;
    if (clamped > 0) lastAudibleVolume = clamped;
    onVolumeChange?.(clamped);
    emitEvent("volume", clamped);
  }

  function volumeFromPointer(event: PointerEvent) {
    applyVolume(fractionFromPointer(event, volumeEl));
  }

  function volumeKey(event: KeyboardEvent) {
    if (event.key === "ArrowRight" || event.key === "ArrowUp") {
      event.preventDefault();
      applyVolume(localVolume + 0.05);
    } else if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
      event.preventDefault();
      applyVolume(localVolume - 0.05);
    }
  }

  function toggleMute() {
    applyVolume(localVolume > 0 ? 0 : lastAudibleVolume || 0.8);
  }

  function toggleShuffle() {
    localShuffle = !localShuffle;
    onToggleShuffle?.();
    emitEvent("shuffle", localShuffle);
  }

  function cycleRepeat() {
    const order: MetrolistRepeatMode[] = ["OFF", "ALL", "ONE"];
    localRepeat = order[(order.indexOf(localRepeat) + 1) % order.length];
    onCycleRepeat?.();
    emitEvent("repeat", localRepeat);
    if (!autoplayEnabled) {
      onToggleAutoplay?.();
      emitEvent("autoplay", true);
    }
  }

  function toggleLike() {
    localLiked = !localLiked;
    onToggleLike?.(localLiked);
    emitEvent("like", localLiked);
  }

  function shareTrack() {
    onShare?.();
    emitEvent("share");
    shareCopied = true;
    if (typeof window !== "undefined") {
      window.setTimeout(() => (shareCopied = false), 800);
    }
  }

  function stop(event: Event) {
    event.stopPropagation();
  }

  function setVideoMode(next: boolean) {
    if (next === videoMode) return;
    if (next && !track?.videoUrl && !track?.canvasUrl) return;
    videoMode = next;
    onVideo?.();
    emitEvent("video", videoMode);
  }

  function toggleVideo() {
    if (!track?.videoUrl && !track?.canvasUrl) return;
    videoMode = !videoMode;
    onVideo?.();
    emitEvent("video", videoMode);
  }

  function openPanel(panel: "none" | "lyrics" | "queue") {
    const next = activePanel === panel ? "none" : panel;
    if (next === "lyrics" && activePanel !== "lyrics") onOpenLyrics?.();
    if (next === "queue" && activePanel !== "queue") onOpenQueue?.();
    activePanel = next;
  }

  function openLyrics() {
    openPanel("lyrics");
  }

  function openQueue() {
    openPanel("queue");
  }

  function selectTrack(index: number) {
    const item = queue[index];
    if (!item) return;
    onSelectTrack?.(index, item);
    emitEvent("select", { index, track: item });
  }

  function clickLyric(line: MetrolistLyricLine) {
    if (!settings.lyricsClickToSeek || line.t == null) return;
    commitSeek(Math.max(0, line.t + OFFSET));
  }

  function backgroundTextFor(line: MetrolistLyricLine): string {
    if (line.backgroundText && line.backgroundText.trim()) {
      return line.backgroundText.replace(/[()]/g, "");
    }
    const fromWords = line.words
      ?.filter((word) => word.background)
      .map((word) => word.text.replace(/[()]/g, ""))
      .join(" ");
    return fromWords ?? "";
  }

  function hasBackground(line: MetrolistLyricLine): boolean {
    return backgroundTextFor(line).trim().length > 0;
  }

  function lineText(line: MetrolistLyricLine | null): string {
    if (!line) return "";
    if (settings.lyricsShowTranslations && line.translation) return line.translation;
    if (settings.lyricsRomanizationEnabled && line.romanization) return line.romanization;
    return line.text;
  }

  function onKeydown(event: KeyboardEvent) {
    const target = event.target as HTMLElement | null;
    if (target && /input|textarea|select/i.test(target.tagName)) return;
    if (event.key === "Escape") {
      if (showSettings) showSettings = false;
      else if (activePanel !== "none") activePanel = "none";
      return;
    }
    if (event.key === " ") {
      event.preventDefault();
      togglePlay();
    } else if (event.key === "ArrowRight" && event.altKey) {
      goNext();
    } else if (event.key === "ArrowLeft" && event.altKey) {
      goPrev();
    } else if (event.key.toLowerCase() === "q") {
      openQueue();
    } else if (event.key.toLowerCase() === "l") {
      openLyrics();
    }
  }

  $effect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    systemDark = mq.matches;
    const onChange = (event: MediaQueryListEvent) => (systemDark = event.matches);
    mq.addEventListener?.("change", onChange);
    const onResize = () => {
      viewportWidth = window.innerWidth;
      viewportHeight = window.innerHeight;
    };
    window.addEventListener("resize", onResize);
    return () => {
      mq.removeEventListener?.("change", onChange);
      window.removeEventListener("resize", onResize);
    };
  });

  $effect(() => {
    const url = track?.artworkUrl ?? null;
    return rememberArtworkSeed(url, (next) => {
      seed = next;
    });
  });

  $effect(() => {
    localVolume = volume;
    if (volume > 0) lastAudibleVolume = volume;
  });
  $effect(() => {
    localRepeat = repeatMode;
  });
  $effect(() => {
    localShuffle = shuffleEnabled;
  });
  $effect(() => {
    localLiked = isLiked;
  });
  $effect(() => {
    if (!settingsOverride) return;
    const current = untrack(() => settings);
    const next = { ...current, ...settingsOverride } as MetrolistCustomizationState;
    if (JSON.stringify(next) !== JSON.stringify(current)) settings = next;
  });
  $effect(() => {
    const trackKey = track?.id ?? track?.title ?? null;
    if (trackKey !== null) videoMode = false;
  });

  $effect(() => {
    if (!settings.lyricsAutoScroll) return;
    if (activePanel !== "lyrics") return;
    const index = ACTIVE_LYRIC;
    if (index < 0) return;
    const list = lyricsListEl;
    if (!list) return;
    const target = list.querySelector<HTMLElement>(`[data-lyric-index="${index}"]`);
    target?.scrollIntoView({
      block: "center",
      behavior: settings.lyricsAnimationStyle === "NONE" || LYRICS_ANIM === "NONE" ? "auto" : "smooth",
    });
  });
</script>

{#snippet icon(name: string)}
  <svg class="ml-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    {#if name === "play"}
      <path d="M8 5v14l11-7z" fill="currentColor" />
    {:else if name === "pause"}
      <path d="M6 5h4v14H6zM14 5h4v14h-4z" fill="currentColor" />
    {:else if name === "prev"}
      <path d="M6 6h2.2v12H6zM19 6v12l-9.5-6z" fill="currentColor" />
    {:else if name === "next"}
      <path d="M15.8 6H18v12h-2.2zM5 6v12l9.5-6z" fill="currentColor" />
    {:else if name === "shuffle"}
      <path d="M10.59 9.17 5.41 4 4 5.41l5.17 5.17 1.42-1.41zM14.5 4l2.04 2.04L4 18.59 5.41 20 17.96 7.46 20 9.5V4h-5.5zm.33 9.41-1.41 1.41 3.13 3.13L14.5 20H20v-5.5l-2.04 2.04-3.13-3.13z" fill="currentColor" />
    {:else if name === "repeat"}
      <path d="M7 7h10v3l4-4-4-4v3H5v6h2V7zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2v4z" fill="currentColor" />
    {:else if name === "repeat1"}
      <path d="M7 7h10v3l4-4-4-4v3H5v6h2V7zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2v4z" fill="currentColor" />
      <path d="M11 10.2h1.8V15h-1.5v-3.4H10V10.2h1z" fill="currentColor" />
    {:else if name === "heart"}
      <path d="M16.5 3c-1.74 0-3.41.81-4.5 2.09C10.91 3.81 9.24 3 7.5 3 4.42 3 2 5.42 2 8.5c0 3.78 3.4 6.86 8.55 11.54L12 21.35l1.45-1.32C18.6 15.36 22 12.28 22 8.5 22 5.42 19.58 3 16.5 3zm-4.4 15.55-.1.1-.1-.1C7.14 14.24 4 11.39 4 8.5 4 6.5 5.5 5 7.5 5c1.54 0 3.04.99 3.57 2.36h1.87C13.46 5.99 14.96 5 16.5 5c2 0 3.5 1.5 3.5 3.5 0 2.89-3.14 5.74-7.9 10.05z" fill="currentColor" />
    {:else if name === "heartFilled"}
      <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" fill="currentColor" />
    {:else if name === "queue"}
      <path d="M15 6H3v2h12V6zm0 4H3v2h12v-2zM3 16h8v-2H3v2zM17 6v8.18c-.31-.11-.65-.18-1-.18-1.66 0-3 1.34-3 3s1.34 3 3 3 3-1.34 3-3V8h3V6h-5z" fill="currentColor" />
    {:else if name === "lyrics"}
      <path d="M20 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zM4 12h4v2H4v-2zm10 6H4v-2h10v2zm6 0h-4v-2h4v2zm0-4H10v-2h10v2z" fill="currentColor" />
    {:else if name === "cast"}
      <path d="M1 18v3h3c0-1.66-1.34-3-3-3zm0-4v2c2.76 0 5 2.24 5 5h2c0-3.87-3.13-7-7-7zm0-4v2c4.97 0 9 4.03 9 9h2c0-6.08-4.93-11-11-11zm20-7H3c-1.1 0-2 .9-2 2v3h2V5h18v14h-7v2h7c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2z" fill="currentColor" />
    {:else if name === "video"}
      <path d="M17 10.5V7c0-.55-.45-1-1-1H4c-.55 0-1 .45-1 1v10c0 .55.45 1 1 1h12c.55 0 1-.45 1-1v-3.5l4 4v-11l-4 4z" fill="currentColor" />
    {:else if name === "tune"}
      <path d="M3 17v2h6v-2H3zM3 5v2h10V5H3zm10 16v-2h8v-2h-8v-2h-2v6h2zM7 9v2H3v2h4v2h2V9H7zm14 4v-2H11v2h10zm-6-4h2V7h4V5h-4V3h-2v6z" fill="currentColor" />
    {:else if name === "close"}
      <path d="M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z" fill="currentColor" />
    {:else if name === "chevronDown"}
      <path d="M7.41 8.59 12 13.17l4.59-4.58L18 10l-6 6-6-6 1.41-1.41z" fill="currentColor" />
    {:else if name === "chevronUp"}
      <path d="M7.41 15.41 12 10.83l4.59 4.58L18 14l-6-6-6 6z" fill="currentColor" />
    {:else if name === "volume"}
      <path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z" fill="currentColor" />
    {:else if name === "volumeOff"}
      <path d="M16.5 12c0-1.77-1.02-3.29-2.5-4.03v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51C20.63 14.91 21 13.5 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3 3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06c1.38-.31 2.63-.95 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4 9.91 6.09 12 8.18V4z" fill="currentColor" />
    {:else if name === "timer"}
      <path d="M15 1H9v2h6V1zm-4 13h2V8h-2v6zm8.03-6.61 1.42-1.42c-.43-.51-.9-.99-1.41-1.41l-1.42 1.42C16.07 4.74 14.12 4 12 4c-4.97 0-9 4.03-9 9s4.02 9 9 9 9-4.03 9-9c0-2.12-.74-4.07-1.97-5.61zM12 20c-3.87 0-7-3.13-7-7s3.13-7 7-7 7 3.13 7 7-3.13 7-7 7z" fill="currentColor" />
    {:else if name === "share"}
      <path d="M18 16.08c-.76 0-1.44.3-1.96.77L8.91 12.7c.05-.23.09-.46.09-.7s-.04-.47-.09-.7l7.05-4.11c.54.5 1.25.81 2.04.81 1.66 0 3-1.34 3-3s-1.34-3-3-3-3 1.34-3 3c0 .24.04.47.09.7L8.04 9.81C7.5 9.31 6.79 9 6 9c-1.66 0-3 1.34-3 3s1.34 3 3 3c.79 0 1.5-.31 2.04-.81l7.12 4.16c-.05.21-.08.43-.08.65 0 1.61 1.31 2.92 2.92 2.92s2.92-1.31 2.92-2.92-1.31-2.92-2.92-2.92z" fill="currentColor" />
    {:else if name === "note"}
      <path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z" fill="currentColor" />
    {:else if name === "castAudio"}
      <path d="M3 4c-1.1 0-2 .9-2 2v3h2V6h18v12h-6v2h6c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2H3zm0 8v2c2.76 0 5 2.24 5 5h2c0-3.87-3.13-7-7-7zm0 4v2h2c0-1.1-.9-2-2-2z" fill="currentColor" />
    {:else if name === "headphones"}
      <path d="M12 3a9 9 0 0 0-9 9v7c0 1.1.9 2 2 2h2v-6H5v-3a7 7 0 0 1 14 0v3h-2v6h2c1.1 0 2-.9 2-2v-7a9 9 0 0 0-9-9z" fill="currentColor" />
    {:else if name === "headphonesOutlined"}
      <path d="M12 3a9 9 0 0 0-9 9v7c0 1.1.9 2 2 2h4v-8H5v-1a7 7 0 0 1 14 0v1h-4v8h4c1.1 0 2-.9 2-2v-7a9 9 0 0 0-9-9zm-2 12v4H5v-4h5zm9 4h-5v-4h5v4z" fill="currentColor" />
    {:else if name === "smartDisplay"}
      <path d="M20 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zM9.5 16.5v-9l7 4.5-7 4.5z" fill="currentColor" />
    {:else if name === "smartDisplayOutlined"}
      <path d="M20 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm0 14H4V6h16v12zM9.5 16.5l7-4.5-7-4.5v9z" fill="currentColor" />
    {:else if name === "moreVert"}
      <path d="M12 8c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm0 2c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm0 6c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2z" fill="currentColor" />
    {:else if name === "bedtime"}
      <path d="M12.34 2.02C6.59 1.82 2 6.42 2 12c0 5.52 4.48 10 10 10 3.71 0 6.93-2.02 8.66-5.02-7.51-.25-12.09-8.43-8.32-14.96z" fill="currentColor" />
    {:else if name === "check"}
      <path d="M9 16.17 4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z" fill="currentColor" />
    {/if}
  </svg>
{/snippet}

{#snippet backdrop()}
  <div class="ml-backdrop" aria-hidden="true">
    {#if FULLSCREEN_ART}
      <div class="ml-bg-fullscreen" style={`background-image:${ART_URL}`}></div>
      <div class="ml-bg-fullscreen-scrim"></div>
      {#if SHOW_CANVAS && track?.canvasUrl}
        <video class="ml-bg-canvas" src={track.canvasUrl} autoplay loop muted playsinline></video>
      {/if}
    {:else if settings.playerBackgroundStyle === "BLURRED_ARTWORK"}
      <div class="ml-bg-blur" style={`background-image:${ART_URL}`}></div>
      <div class="ml-bg-scrim"></div>
    {:else if settings.playerBackgroundStyle === "GRADIENT"}
      <div class="ml-bg-gradient"></div>
    {:else if settings.playerBackgroundStyle === "ANIMATED_GRADIENT"}
      <div class="ml-bg-gradient ml-bg-gradient-animated" class:ml-paused={!isPlaying}></div>
    {:else if settings.playerBackgroundStyle === "LIQUID"}
      <div class="ml-liquid" class:ml-liquid-idle={!isPlaying}>
        <span class="ml-liquid-blob ml-liquid-1"></span>
        <span class="ml-liquid-blob ml-liquid-2"></span>
        <span class="ml-liquid-blob ml-liquid-3"></span>
        <span class="ml-liquid-blob ml-liquid-4"></span>
      </div>
      <div class="ml-liquid-scrim"></div>
    {:else}
      <div class="ml-bg-solid"></div>
    {/if}
  </div>
{/snippet}

{#snippet artworkCard(size: string)}
  {#if FULLSCREEN_ART}
    <div class="ml-art-fullscreen-note" data-size={size}>
      <span class="ml-art-fullscreen-glyph">{@render icon('note')}</span>
      {#if size !== "mobile"}
        <span class="ml-art-fullscreen-caption">{track?.title ?? ""}</span>
      {/if}
    </div>
  {:else}
    <div class="ml-art-card" data-size={size} class:ml-art-fullscreen-style={settings.playerThumbnailStyle === "CANVAS"}>
      {#if videoMode && track?.videoUrl}
        <video class="ml-art-media" src={track.videoUrl} autoplay loop muted playsinline></video>
      {:else if SHOW_CANVAS && track?.canvasUrl}
        {#if track.artworkUrl}
          <img class="ml-art-media ml-art-still" src={track.artworkUrl} alt="" draggable="false" />
        {/if}
        <video class="ml-art-media ml-art-canvas" src={track.canvasUrl} autoplay loop muted playsinline></video>
      {:else if track?.artworkUrl}
        <img class="ml-art-media" src={track.artworkUrl} alt="" draggable="false" />
      {:else}
        <div class="ml-art-fallback" aria-hidden="true">
          <span>{@render icon('note')}</span>
        </div>
      {/if}
      {#if track?.videoUrl && settings.showPlayerVideoButton}
        <button class="ml-art-video-chip" type="button" class:ml-chip-on={videoMode} onclick={toggleVideo}>
          {@render icon('video')}<span>{videoMode ? "Audio" : "Video"}</span>
        </button>
      {/if}
    </div>
  {/if}
{/snippet}

{#snippet aboveArt()}
  {#if settings.activeLyricsAboveArtwork && CURRENT_LINE && activePanel !== "lyrics"}
    <div class="ml-above-art">
      <span class="ml-above-art-text">{lineText(CURRENT_LINE)}</span>
    </div>
  {/if}
{/snippet}

{#snippet inlineLyrics()}
  {#if settings.showLyricsOnPlayer && HAS_LYRICS && activePanel === "none"}
    <button type="button" class="ml-inline-lyrics" onclick={openLyrics}>
      {#if CURRENT_LINE}
        <span class="ml-inline-current">{lineText(CURRENT_LINE)}</span>
        {#if NEXT_LINE}<span class="ml-inline-next">{NEXT_LINE.text}</span>{/if}
      {:else}
        <span class="ml-inline-current ml-dim">{LINES[0]?.text ?? "Lyrics"}</span>
      {/if}
    </button>
  {/if}
{/snippet}

{#snippet slider(timers: "inline" | "below" = "inline")}
  <div class="ml-slider-row" class:ml-slider-below={timers === "below"}>
    {#if timers === "inline"}<span class="ml-time">{formatTime(SHOWN_POSITION)}</span>{/if}
    <div
      class="ml-slider"
      class:ml-scrubbing={scrubbing}
      bind:this={scrubEl}
      role="slider"
      tabindex="0"
      aria-label="Playback position"
      aria-valuemin="0"
      aria-valuemax={Math.round(DURATION / 1000)}
      aria-valuenow={Math.round(SHOWN_POSITION / 1000)}
      onpointerdown={scrubDown}
      onpointermove={scrubMove}
      onpointerup={scrubUp}
      onpointercancel={scrubUp}
      onkeydown={scrubKey}
    >
      {#if IS_WAVE_SLIDER}
        <svg class="ml-slider-svg" viewBox="0 0 300 24" preserveAspectRatio="none" aria-hidden="true">
          <path class="ml-slider-wave-bg" d={WAVE_PATH} />
          <path class="ml-slider-wave-fg" d={WAVE_PATH} style={`clip-path:inset(0 ${(100 - PROGRESS * 100).toFixed(2)}% 0 0)`} />
        </svg>
      {:else}
        <div class="ml-slider-track">
          {#if settings.sliderStyle === "DEFAULT_BUFFERED"}
            <div class="ml-slider-buffer" style={`width:${(BUFFER_PROGRESS * 100).toFixed(2)}%`}></div>
          {/if}
          <div class="ml-slider-fill" style={`width:${(PROGRESS * 100).toFixed(3)}%`}></div>
        </div>
        {#if isLoading}
          <div class="ml-slider-loading"></div>
        {/if}
      {/if}
      <span class="ml-slider-thumb" style={`left:${(PROGRESS * 100).toFixed(3)}%`}></span>
    </div>
    {#if timers === "inline"}<span class="ml-time ml-time-total">{formatTime(DURATION)}</span>{/if}
  </div>
  {#if timers === "below"}
    <div class="ml-timer-row">
      <span class="ml-time">{formatTime(SHOWN_POSITION)}</span>
      <span class="ml-time ml-time-total">{formatTime(DURATION)}</span>
    </div>
  {/if}
{/snippet}

{#snippet volumeControl()}
  <div class="ml-volume">
    <button type="button" class="ml-icon-btn ml-volume-btn" onclick={toggleMute} aria-label={localVolume > 0 ? "Mute" : "Unmute"}>
      {@render icon(localVolume > 0 ? "volume" : "volumeOff")}
    </button>
    <div
      class="ml-volume-track"
      bind:this={volumeEl}
      role="slider"
      tabindex="0"
      aria-label="Volume"
      aria-valuemin="0"
      aria-valuemax="100"
      aria-valuenow={Math.round(localVolume * 100)}
      onpointerdown={(event) => {
        (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
        volumeFromPointer(event);
      }}
      onpointermove={(event) => {
        if (event.buttons === 1) volumeFromPointer(event);
      }}
      onkeydown={volumeKey}
    >
      <div class="ml-volume-fill" style={`width:${(localVolume * 100).toFixed(1)}%`}></div>
    </div>
  </div>
{/snippet}

{#snippet transport()}
  <div class="ml-transport" data-type={settings.playerType}>
    {#if settings.playerType === "CLASSIC"}
      <button type="button" class="ml-ctl ml-ctl-small" class:ml-ctl-on={localRepeat !== "OFF"} onclick={cycleRepeat} aria-label="Repeat">
        {@render icon(localRepeat === "ONE" ? "repeat1" : "repeat")}
      </button>
      <button type="button" class="ml-ctl" onclick={goPrev} disabled={!HAS_PREVIOUS} aria-label="Previous">
        {@render icon("prev")}
      </button>
      <button type="button" class="ml-play" class:ml-play-rounded={settings.useRoundedRectPlayButton} onclick={togglePlay} aria-label={isPlaying ? "Pause" : "Play"}>
        {#if isLoading}<span class="ml-spinner"></span>{:else}{@render icon(isPlaying ? "pause" : "play")}{/if}
      </button>
      <button type="button" class="ml-ctl" onclick={goNext} disabled={!HAS_NEXT} aria-label="Next">
        {@render icon("next")}
      </button>
      <button type="button" class="ml-ctl ml-ctl-like" class:ml-liked={localLiked} onclick={toggleLike} aria-label={localLiked ? "Remove from favourites" : "Add to favourites"}>
        {@render icon(localLiked ? "heartFilled" : "heart")}
      </button>
    {:else if settings.playerType === "VINTAGE"}
      <button type="button" class="ml-ctl ml-vintage-skip" onclick={goPrev} disabled={!HAS_PREVIOUS} aria-label="Previous">
        {@render icon("prev")}
      </button>
      <button type="button" class="ml-play ml-play-vintage" class:ml-play-rounded={settings.useRoundedRectPlayButton} onclick={togglePlay} aria-label={isPlaying ? "Pause" : "Play"}>
        {#if isLoading}<span class="ml-spinner"></span>{:else}{@render icon(isPlaying ? "pause" : "play")}{/if}
      </button>
      <button type="button" class="ml-ctl ml-vintage-skip" onclick={goNext} disabled={!HAS_NEXT} aria-label="Next">
        {@render icon("next")}
      </button>
    {:else}
      <button type="button" class="ml-ctl ml-ctl-small" class:ml-ctl-on={localShuffle} onclick={toggleShuffle} aria-label="Shuffle">
        {@render icon("shuffle")}
      </button>
      <button type="button" class="ml-ctl" onclick={goPrev} disabled={!HAS_PREVIOUS} aria-label="Previous">
        {@render icon("prev")}
      </button>
      <button type="button" class="ml-play" class:ml-play-rounded={settings.useRoundedRectPlayButton} onclick={togglePlay} aria-label={isPlaying ? "Pause" : "Play"}>
        {#if isLoading}<span class="ml-spinner"></span>{:else}{@render icon(isPlaying ? "pause" : "play")}{/if}
      </button>
      <button type="button" class="ml-ctl" onclick={goNext} disabled={!HAS_NEXT} aria-label="Next">
        {@render icon("next")}
      </button>
      <button type="button" class="ml-ctl ml-ctl-small" class:ml-ctl-on={localRepeat !== "OFF"} onclick={cycleRepeat} aria-label="Repeat">
        {@render icon(localRepeat === "ONE" ? "repeat1" : "repeat")}
      </button>
    {/if}
  </div>
{/snippet}

{#snippet portraitTransport()}
  {#if settings.playerType === "MODERN"}
    <div class="ml-primary-controls">
      <button type="button" class="ml-side-btn" onclick={goPrev} aria-label="Previous">
        {@render icon("prev")}
      </button>
      <button
        type="button"
        class="ml-play-pill"
        class:ml-playing={isPlaying}
        onclick={togglePlay}
        aria-label={isPlaying ? "Pause" : "Play"}
      >
        {#if isLoading}
          <span class="ml-spinner ml-spinner-on-primary"></span>
        {:else}
          {@render icon(isPlaying ? "pause" : "play")}
          <span class="ml-play-label">{isPlaying ? "Pause" : "Play"}</span>
        {/if}
      </button>
      <button type="button" class="ml-side-btn" onclick={goNext} disabled={!HAS_NEXT} aria-label="Next">
        {@render icon("next")}
      </button>
    </div>
  {:else}
    {@render transport()}
  {/if}
{/snippet}

{#snippet portraitTop()}
  <div class="ml-portrait-top">
    {#if onClose && settings.showPlayerCastButton}
      <button type="button" class="ml-round-btn ml-top-collapse" onclick={onClose} aria-label="Collapse player">
        {@render icon("chevronDown")}
      </button>
    {/if}
    {#if settings.showPlayerVideoButton && (track?.videoUrl || track?.canvasUrl)}
      <div class="ml-mode-group" role="group" aria-label="Playback mode">
        <button
          type="button"
          class="ml-mode-btn"
          class:ml-mode-on={!videoMode}
          aria-pressed={!videoMode}
          onclick={() => setVideoMode(false)}
          aria-label="Song"
        >
          {@render icon(videoMode ? "headphonesOutlined" : "headphones")}
        </button>
        <button
          type="button"
          class="ml-mode-btn"
          class:ml-mode-on={videoMode}
          aria-pressed={videoMode}
          onclick={() => setVideoMode(true)}
          aria-label="Video"
        >
          {@render icon(videoMode ? "smartDisplay" : "smartDisplayOutlined")}
        </button>
      </div>
    {/if}
    {#if settings.showPlayerCastButton && onCast}
      <button
        type="button"
        class="ml-round-btn ml-top-cast"
        onclick={() => {
          onCast?.();
          emitEvent("cast");
        }}
        aria-label="Cast"
      >
        {@render icon("cast")}
      </button>
    {/if}
  </div>
{/snippet}

{#snippet portraitMeta()}
  <div class="ml-meta-row">
    <div class="ml-meta-left">
      {#if (ARTWORK_BESIDE_TITLE || SHOW_CANVAS) && track?.artworkUrl}
        <img class="ml-meta-thumb" src={track.artworkUrl} alt="" draggable="false" />
      {/if}
      <div class="ml-meta-text">
        <div class="ml-title" title={track?.title ?? ""}>{track?.title ?? "Nothing playing"}</div>
        <div class="ml-artist" title={track?.artist ?? ""}>{track?.artist ?? "Unknown artist"}</div>
      </div>
    </div>
    <div class="ml-meta-actions">
      {#if onShare}
        <div class="ml-group">
          <button
            type="button"
            class="ml-group-btn ml-group-leading"
            onclick={shareTrack}
            aria-label={shareCopied ? "Link copied" : "Share"}
          >
            {@render icon(shareCopied ? "check" : "share")}
          </button>
          <button
            type="button"
            class="ml-group-btn ml-group-trailing"
            class:ml-group-on={localLiked}
            onclick={toggleLike}
            aria-label={localLiked ? "Remove from favourites" : "Add to favourites"}
          >
            {@render icon(localLiked ? "heartFilled" : "heart")}
          </button>
        </div>
      {:else}
        <button
          type="button"
          class="ml-round-btn ml-like-round"
          class:ml-group-on={localLiked}
          onclick={toggleLike}
          aria-label={localLiked ? "Remove from favourites" : "Add to favourites"}
        >
          {@render icon(localLiked ? "heartFilled" : "heart")}
        </button>
      {/if}
    </div>
  </div>
{/snippet}

{#snippet portraitBottomBar()}
  <div class="ml-bottom-bar" role="presentation" onclick={openQueue}>
    <div class="ml-bottom-group">
      <button
        type="button"
        class="ml-group-btn ml-group-leading"
        onclick={(event) => {
          stop(event);
          openQueue();
        }}
        aria-label="Queue"
      >
        {@render icon("queue")}
      </button>
      <button
        type="button"
        class="ml-group-btn"
        onclick={(event) => {
          stop(event);
          emitEvent("sleepTimer");
        }}
        aria-label="Sleep timer"
      >
        {@render icon("bedtime")}
      </button>
      <button
        type="button"
        class="ml-group-btn"
        class:ml-group-on={localShuffle}
        onclick={(event) => {
          stop(event);
          toggleShuffle();
        }}
        aria-label="Shuffle"
      >
        {@render icon("shuffle")}
      </button>
      <button
        type="button"
        class="ml-group-btn"
        class:ml-group-on={activePanel === "lyrics"}
        onclick={(event) => {
          stop(event);
          openLyrics();
        }}
        aria-label="Lyrics"
      >
        {@render icon("lyrics")}
      </button>
      <button
        type="button"
        class="ml-group-btn ml-group-trailing"
        class:ml-group-on={localRepeat !== "OFF"}
        onclick={(event) => {
          stop(event);
          cycleRepeat();
        }}
        aria-label="Repeat"
      >
        {@render icon(localRepeat === "ONE" ? "repeat1" : "repeat")}
      </button>
    </div>
    <button
      type="button"
      class="ml-round-btn ml-more-btn"
      onclick={(event) => {
        stop(event);
        if (showCustomizationPanel) showSettings = !showSettings;
        else emitEvent("menu");
      }}
      aria-label="More options"
    >
      {@render icon("moreVert")}
    </button>
  </div>
{/snippet}


{#snippet actionStrip()}
  <div class="ml-actions-strip">
    {#if settings.playerType === "VINTAGE"}
      <button type="button" class="ml-strip-btn" class:ml-ctl-on={localShuffle} onclick={toggleShuffle} aria-label="Shuffle">
        {@render icon("shuffle")}
      </button>
      <button type="button" class="ml-strip-btn" class:ml-ctl-on={localRepeat !== "OFF"} onclick={cycleRepeat} aria-label="Repeat">
        {@render icon(localRepeat === "ONE" ? "repeat1" : "repeat")}
      </button>
      <button type="button" class="ml-strip-btn" class:ml-liked={localLiked} onclick={toggleLike} aria-label={localLiked ? "Remove from favourites" : "Add to favourites"}>
        {@render icon(localLiked ? "heartFilled" : "heart")}
      </button>
    {/if}
    <button type="button" class="ml-strip-btn" class:ml-strip-on={activePanel === "lyrics"} onclick={openLyrics} aria-label="Lyrics">
      {@render icon("lyrics")}
    </button>
    <button type="button" class="ml-strip-btn" class:ml-strip-on={activePanel === "queue"} onclick={openQueue} aria-label="Queue">
      {@render icon("queue")}
    </button>
    {#if settings.showPlayerCastButton}
      <button type="button" class="ml-strip-btn" onclick={() => { onCast?.(); emitEvent("cast"); }} aria-label="Cast">
        {@render icon("cast")}
      </button>
    {/if}
    {#if settings.showPlayerVideoButton && (track?.videoUrl || track?.canvasUrl)}
      <button type="button" class="ml-strip-btn" class:ml-strip-on={videoMode} onclick={toggleVideo} aria-label="Video">
        {@render icon("video")}
      </button>
    {/if}
    {#if onShare}
      <button type="button" class="ml-strip-btn" onclick={onShare} aria-label="Share">
        {@render icon("share")}
      </button>
    {/if}
    {#if showCustomizationPanel}
      <button type="button" class="ml-strip-btn" class:ml-strip-on={showSettings} onclick={() => (showSettings = !showSettings)} aria-label="Player settings">
        {@render icon("tune")}
      </button>
    {/if}
  </div>
{/snippet}

{#snippet metaBlock()}
  <div class="ml-meta">
    <div class="ml-meta-text">
      <div class="ml-title" title={track?.title ?? ""}>{track?.title ?? "Nothing playing"}</div>
      <div class="ml-artist" title={track?.artist ?? ""}>{track?.artist ?? "Unknown artist"}</div>
      {#if track?.album}<div class="ml-album">{track.album}</div>{/if}
      {#if !IS_DESKTOP && PLAYING_ORIGIN && !settings.showLyricsOnPlayer}
        <div class="ml-origin">{PLAYING_ORIGIN}</div>
      {/if}
    </div>
    {#if settings.playerType === "MODERN"}
      <button type="button" class="ml-like-btn" class:ml-liked={localLiked} onclick={toggleLike} aria-label={localLiked ? "Remove from favourites" : "Add to favourites"}>
        {@render icon(localLiked ? "heartFilled" : "heart")}
      </button>
    {/if}
  </div>
{/snippet}

{#snippet lyricsPane(wide: boolean, sheet = false, chrome = true)}
  <div
    class="ml-lyrics-pane"
    class:ml-lyrics-wide={wide}
    class:ml-lyrics-sheet={sheet}
    class:ml-lyrics-plain={!chrome}
  >
    {#if chrome}
    <div class="ml-lyrics-head">
      <div class="ml-lyrics-head-left">
        {#if !wide}
          <button type="button" class="ml-icon-btn" onclick={() => (activePanel = "none")} aria-label="Back to player">
            {@render icon("chevronDown")}
          </button>
        {/if}
        <div class="ml-lyrics-heading">
          <span class="ml-lyrics-title">Lyrics</span>
          <span class="ml-lyrics-source">
            {lyrics?.label || lyrics?.provider || lyrics?.source || ""}
          </span>
        </div>
      </div>
      <div class="ml-lyrics-tools">
        {#if HAS_TRANSLATIONS}
          <button
            type="button"
            class="ml-chip"
            class:ml-chip-on={settings.lyricsShowTranslations}
            onclick={() => setOption("lyricsShowTranslations", !settings.lyricsShowTranslations)}
          >
            Translate
          </button>
        {/if}
        {#if HAS_ROMANIZATION}
          <button
            type="button"
            class="ml-chip"
            class:ml-chip-on={settings.lyricsRomanizationEnabled}
            onclick={() => setOption("lyricsRomanizationEnabled", !settings.lyricsRomanizationEnabled)}
          >
            Romanize
          </button>
        {/if}
        <button type="button" class="ml-chip" onclick={onProviderChange} aria-label="Change lyrics source">Source</button>
        {#if wide}
          <button type="button" class="ml-icon-btn" onclick={() => (activePanel = "none")} aria-label="Close lyrics">
            {@render icon("close")}
          </button>
        {/if}
      </div>
    </div>
    {/if}
    <div
      class="ml-lyrics-list"
      class:ml-lyrics-neutral={settings.lyricsNeutralColor}
      class:ml-lyrics-blur-active={settings.lyricsProgressiveBlur}
      bind:this={lyricsListEl}
    >
      {#if !HAS_LYRICS}
        <div class="ml-lyrics-empty">
          {#if lyricsLoading}
            Finding lyrics…
          {:else if lyricsUnavailable}
            Lyrics not available for this track.
          {:else}
            No lyrics found.
          {/if}
        </div>
      {:else}
        {#each LINES as line, index (index)}
          {@const active = index === ACTIVE_LYRIC}
          {@const past = FOUND_LYRIC >= 0 && index < FOUND_LYRIC}
          {@const distance = ACTIVE_LYRIC >= 0 ? Math.abs(index - ACTIVE_LYRIC) : 99}
          {@const progress = active ? ACTIVE_LINE_PROGRESS : past ? 1 : 0}
          {@const align = active ? settings.activeLyricsTextPosition : settings.lyricsTextPosition}
          {@const bgText = backgroundTextFor(line)}
          {@const showBg = bgText.length > 0 && (settings.lyricsAlwaysShowBackgroundLines || active)}
          {@const useWords = Boolean(active && settings.preferWordSyncedLyrics && SYNCED && line.words && line.words.length)}
          <button
            type="button"
            class="ml-lyric-line"
            class:ml-line-active={active}
            class:ml-line-past={past}
            class:ml-align-left={align === "LEFT"}
            class:ml-align-center={align === "CENTER"}
            class:ml-align-right={align === "RIGHT"}
            data-lyric-index={index}
            style={`--ml-line-progress:${progress.toFixed(3)}; --ml-line-alpha:${lineAlpha(active, index).toFixed(3)}; --ml-line-scale:${lineScale(active, distance).toFixed(3)}; --ml-line-blur:${lineBlur(active, distance).toFixed(2)}px;`}
            onclick={() => clickLyric(line)}
            aria-current={active ? "true" : undefined}
          >
            {#if showBg}
              <span class="ml-lyric-bg">{bgText}</span>
            {/if}
            <span class="ml-lyric-main">
              {#if useWords && line.words}
                {#each line.words as word, wi (wi + ":" + word.t)}
                  {#if !word.background}
                    {@const lit = word.end <= word.t
                      ? LYRIC_POSITION >= word.t
                        ? 1
                        : 0
                      : Math.max(0, Math.min(1, (LYRIC_POSITION - word.t) / (word.end - word.t)))}
                    <span class="ml-word" style={`--ml-word-lit:${lit.toFixed(3)}`}>{word.text}</span>
                  {/if}
                {/each}
              {:else}
                <span class="ml-lyric-text">{line.text}</span>
              {/if}
            </span>
            {#if settings.lyricsShowTranslations && line.translation}
              <span class="ml-lyric-translation">{line.translation}</span>
            {/if}
            {#if settings.lyricsRomanizationEnabled && line.romanization}
              <span class="ml-lyric-romanization">{line.romanization}</span>
            {/if}
          </button>
        {/each}
      {/if}
      {#if LYRICS_PROVIDER}
        <div
          class="ml-lyrics-provider"
          class:ml-align-center={settings.lyricsTextPosition === "CENTER"}
          class:ml-align-left={settings.lyricsTextPosition === "LEFT"}
          class:ml-align-right={settings.lyricsTextPosition === "RIGHT"}
        >
          Lyrics provided by {LYRICS_PROVIDER}
        </div>
      {/if}
    </div>
    {#if chrome}
    <div class="ml-lyrics-offset-row">
      <button
        type="button"
        class="ml-chip"
        onclick={() => setOption("globalLyricsOffsetMs", Math.max(-10000, Number(settings.globalLyricsOffsetMs) - 50))}
        aria-label="Lyrics earlier"
      >
        −50 ms
      </button>
      <span class="ml-offset-value">{OFFSET > 0 ? "+" : ""}{OFFSET} ms</span>
      <button
        type="button"
        class="ml-chip"
        onclick={() => setOption("globalLyricsOffsetMs", Math.min(10000, Number(settings.globalLyricsOffsetMs) + 50))}
        aria-label="Lyrics later"
      >
        +50 ms
      </button>
    </div>
    {/if}
  </div>
{/snippet}

{#snippet queuePane(wide: boolean, sheet = false)}
  <div class="ml-queue-pane" class:ml-queue-wide={wide} class:ml-queue-sheet={sheet}>
    <div class="ml-queue-head">
      {#if !wide}
        <button type="button" class="ml-icon-btn" onclick={() => (activePanel = "none")} aria-label="Close queue">
          {@render icon("chevronDown")}
        </button>
      {/if}
      <div class="ml-queue-heading">
        <strong>Up next</strong>
        <span>{track?.title ?? "Nothing playing"}{track?.artist ? ` · ${track.artist}` : ""}</span>
      </div>
      {#if wide}
        <button type="button" class="ml-icon-btn" onclick={() => (activePanel = "none")} aria-label="Close queue">
          {@render icon("close")}
        </button>
      {/if}
    </div>
    {#if PLAYING_ORIGIN}
      <div class="ml-queue-origin">{PLAYING_ORIGIN}</div>
    {/if}
    <div class="ml-queue-scroll">
      {#if queue.length === 0}
        <div class="ml-queue-empty">Queue is empty.</div>
      {:else}
        {#each queue as item, index (item.id ?? `${item.title}-${index}`)}
          <button
            type="button"
            class="ml-queue-row"
            class:ml-queue-current={index === queueIndex}
            class:ml-queue-played={index < queueIndex}
            onclick={() => selectTrack(index)}
          >
            <span class="ml-queue-thumb">
              {#if item.artworkUrl}
                <img src={item.artworkUrl} alt="" draggable="false" />
              {:else}
                <span>{@render icon("note")}</span>
              {/if}
            </span>
            <span class="ml-queue-meta">
              <span class="ml-queue-name">{item.title}</span>
              <span class="ml-queue-sub">{item.artist}{item.album ? ` · ${item.album}` : ""}</span>
            </span>
            {#if index === queueIndex}
              <span class="ml-eq" aria-label="Now playing"><i></i><i></i><i></i></span>
            {:else}
              <span class="ml-queue-time">{item.durationMs ? formatTime(item.durationMs) : ""}</span>
            {/if}
          </button>
        {/each}
      {/if}
    </div>
  </div>
{/snippet}

<svelte:window onkeydown={onKeydown} />

<div
  class="ml-player"
  class:ml-desktop={IS_DESKTOP}
  class:ml-landscape={IS_LANDSCAPE}
  class:ml-portrait={!IS_DESKTOP && !IS_LANDSCAPE}
  class:ml-compact={IS_COMPACT}
  class:ml-liquid={IS_LIQUID}
  class:ml-liquid-light={IS_LIQUID && PALETTE.isLightSurface}
  class:ml-immersive={settings.immersivePlayer}
  class:ml-monochrome={settings.monochromePlayerControls}
  class:ml-swapped={settings.swapPlayerControls}
  data-theme={IS_DARK ? "dark" : "light"}
  data-player-type={settings.playerType}
  data-bg={settings.playerBackgroundStyle}
  data-slider={settings.sliderStyle}
  data-thumb={settings.playerThumbnailStyle}
  data-anim={LYRICS_ANIM}
  data-neutral-lyrics={settings.lyricsNeutralColor}
  data-lighter={settings.lyricsPlusLighter}
  data-crop={settings.cropAlbumArt}
  data-rounded={settings.useRoundedRectPlayButton}
  style={CSS_VARS}
>
  {@render backdrop()}

  {#if IS_DESKTOP}
    <div class="ml-desktop">
      {#if !settings.immersivePlayer}
        <header class="ml-desktop-top">
          <div class="ml-desktop-top-left">
            {#if onClose}
              <button type="button" class="ml-icon-btn" onclick={onClose} aria-label="Close player">
                {@render icon("chevronDown")}
              </button>
            {/if}
            <span class="ml-desktop-origin">{PLAYING_ORIGIN}</span>
          </div>
          <div class="ml-desktop-top-right">
            {#if settings.showPlayerCastButton}
              <button type="button" class="ml-icon-btn" onclick={() => { onCast?.(); emitEvent("cast"); }} aria-label="Cast">
                {@render icon("cast")}
              </button>
            {/if}
            {#if settings.showPlayerVideoButton && (track?.videoUrl || track?.canvasUrl)}
              <button type="button" class="ml-icon-btn" class:ml-icon-on={videoMode} onclick={toggleVideo} aria-label="Video">
                {@render icon("video")}
              </button>
            {/if}
            {#if onShare}
              <button type="button" class="ml-icon-btn" onclick={onShare} aria-label="Share">
                {@render icon("share")}
              </button>
            {/if}
            {#if showCustomizationPanel}
              <button type="button" class="ml-icon-btn" class:ml-icon-on={showSettings} onclick={() => (showSettings = !showSettings)} aria-label="Player settings">
                {@render icon("tune")}
              </button>
            {/if}
          </div>
        </header>
      {/if}
      <main class="ml-desktop-main">
        <section class="ml-desktop-stage">
          <div class="ml-desktop-art-wrap">
            {@render artworkCard("desktop")}
          </div>
          {@render aboveArt()}
          {@render inlineLyrics()}
        </section>
        {#if activePanel === "lyrics"}
          <aside class="ml-side-pane ml-side-lyrics" aria-label="Lyrics">
            {@render lyricsPane(true)}
          </aside>
        {:else if activePanel === "queue"}
          <aside class="ml-side-pane ml-side-queue" aria-label="Queue">
            {@render queuePane(true)}
          </aside>
        {/if}
      </main>
      <footer class="ml-desktop-bottom">
        <div class="ml-bottom-group ml-bottom-left">
          <span class="ml-bottom-thumb">
            {#if track?.artworkUrl}
              <img src={track.artworkUrl} alt="" draggable="false" />
            {:else}
              {@render icon("note")}
            {/if}
          </span>
          <div class="ml-bottom-meta">
            <strong>{track?.title ?? "Nothing playing"}</strong>
            <span>{track?.artist ?? "Unknown artist"}{track?.album ? ` · ${track.album}` : ""}</span>
            {#if track?.codec || track?.bitrateKbps}
              <small>{[track?.codec, track?.bitrateKbps ? `${track.bitrateKbps} kbps` : null].filter(Boolean).join(" · ")}</small>
            {/if}
          </div>
        </div>
        <div class="ml-bottom-center">
          {@render slider()}
          {@render transport()}
        </div>
        <div class="ml-bottom-group ml-bottom-right">
          {#if settings.playerType === "VINTAGE"}
            <button type="button" class="ml-strip-btn" class:ml-ctl-on={localShuffle} onclick={toggleShuffle} aria-label="Shuffle">
              {@render icon("shuffle")}
            </button>
            <button type="button" class="ml-strip-btn" class:ml-ctl-on={localRepeat !== "OFF"} onclick={cycleRepeat} aria-label="Repeat">
              {@render icon(localRepeat === "ONE" ? "repeat1" : "repeat")}
            </button>
          {/if}
          {#if settings.playerType !== "CLASSIC"}
            <button type="button" class="ml-strip-btn" class:ml-liked={localLiked} onclick={toggleLike} aria-label={localLiked ? "Remove from favourites" : "Add to favourites"}>
              {@render icon(localLiked ? "heartFilled" : "heart")}
            </button>
          {/if}
          <button type="button" class="ml-strip-btn" class:ml-strip-on={activePanel === "lyrics"} onclick={openLyrics} aria-label="Lyrics">
            {@render icon("lyrics")}
          </button>
          <button type="button" class="ml-strip-btn" class:ml-strip-on={activePanel === "queue"} onclick={openQueue} aria-label="Queue">
            {@render icon("queue")}
          </button>
          <button type="button" class="ml-strip-btn" onclick={() => emitEvent("sleepTimer")} aria-label="Sleep timer">
            {@render icon("timer")}
          </button>
          {@render volumeControl()}
        </div>
      </footer>
    </div>
  {:else if IS_LANDSCAPE}
    <div class="ml-landscape">
      <div class="ml-land-left">
        <div class="ml-land-art">{@render artworkCard("landscape")}</div>
        {@render aboveArt()}
      </div>
      <div class="ml-land-right">
        {#if !settings.immersivePlayer}
          <header class="ml-land-head">
            {#if onClose}
              <button type="button" class="ml-icon-btn" onclick={onClose} aria-label="Close player">
                {@render icon("chevronDown")}
              </button>
            {/if}
            <span class="ml-origin">{PLAYING_ORIGIN}</span>
          </header>
        {/if}
        {@render metaBlock()}
        {@render inlineLyrics()}
        <div class="ml-land-controls">
          {#if !settings.playerActionsAtBottom}{@render actionStrip()}{/if}
          {@render slider()}
          {@render transport()}
          {#if settings.playerActionsAtBottom}{@render actionStrip()}{/if}
        </div>
      </div>
    </div>
  {:else}
    <div class="ml-portrait" class:ml-portrait-short={SHORT_PORTRAIT}>
      {#if activePanel === "lyrics"}
        {@render lyricsPane(false, false, false)}
      {:else}
        {#if !settings.immersivePlayer}{@render portraitTop()}{/if}
        <div class="ml-portrait-stage">
          {#if !ARTWORK_BESIDE_TITLE}
            {@render artworkCard("mobile")}
          {/if}
          {@render aboveArt()}
        </div>
        <div class="ml-portrait-bottom">
          {@render portraitMeta()}
          {@render inlineLyrics()}
          <div class="ml-portrait-gap"></div>
          {@render slider("below")}
          <div class="ml-portrait-controls">{@render portraitTransport()}</div>
        </div>
      {/if}
      {@render portraitBottomBar()}
    </div>
  {/if}

  {#if !IS_DESKTOP && IS_LANDSCAPE && activePanel === "lyrics"}
    <div class="ml-lyrics-screen" role="dialog" aria-label="Lyrics">
      {@render lyricsPane(false)}
    </div>
  {/if}

  {#if !IS_DESKTOP && activePanel === "queue"}
    <div class="ml-sheet-scrim" role="presentation" onclick={() => (activePanel = "none")}></div>
    <div class="ml-sheet" role="dialog" aria-label="Queue">
      <div class="ml-sheet-handle" aria-hidden="true"></div>
      {@render queuePane(false, true)}
    </div>
  {/if}

  {#if showSettings && showCustomizationPanel}
    <div class="ml-settings-scrim" role="presentation" onclick={() => (showSettings = false)}></div>
    <aside class="ml-settings" aria-label="Player settings">
      <div class="ml-settings-head">
        <div>
          <strong>Player settings</strong>
          <span class="ml-settings-sub">Player customisations</span>
        </div>
        <button type="button" class="ml-icon-btn" onclick={() => (showSettings = false)} aria-label="Close settings">
          {@render icon("close")}
        </button>
      </div>
      <div class="ml-settings-body">
        {#each GROUPED_OPTIONS as [group, options] (group)}
          <section class="ml-settings-group">
            <h4>{group}</h4>
            {#each options as option (option.id)}
              <label class="ml-setting-row">
                <span class="ml-setting-label">
                  {option.label}
                  {#if option.description}<small>{option.description}</small>{/if}
                </span>
                {#if option.type === "toggle"}
                  <input
                    type="checkbox"
                    checked={Boolean(settings[option.id])}
                    onchange={(event) => setOption(option.id, event.currentTarget.checked)}
                  />
                {:else if option.type === "select"}
                  <select
                    value={String(settings[option.id])}
                    onchange={(event) => setOption(option.id, event.currentTarget.value)}
                  >
                    {#each option.options ?? [] as choice (choice.value)}
                      <option value={choice.value}>{choice.label}</option>
                    {/each}
                  </select>
                {:else if option.type === "range"}
                  <span class="ml-range-wrap">
                    <input
                      type="range"
                      min={option.min ?? 0}
                      max={option.max ?? 100}
                      step={option.step ?? 1}
                      value={Number(settings[option.id])}
                      oninput={(event) => setOption(option.id, Number(event.currentTarget.value))}
                    />
                    <output>{Number(settings[option.id])}{option.unit ?? ""}</output>
                  </span>
                {:else if option.type === "color"}
                  <span class="ml-color-wrap">
                    <input
                      type="color"
                      value={String(settings[option.id])}
                      oninput={(event) => setOption(option.id, event.currentTarget.value)}
                    />
                    <code>{String(settings[option.id])}</code>
                  </span>
                {:else}
                  <input
                    type="number"
                    min={option.min}
                    max={option.max}
                    step={option.step ?? 1}
                    value={Number(settings[option.id])}
                    oninput={(event) => setOption(option.id, Number(event.currentTarget.value))}
                  />
                {/if}
              </label>
            {/each}
          </section>
        {/each}
      </div>
    </aside>
  {/if}

  {#if settings.immersivePlayer}
    <button
      type="button"
      class="ml-immersive-exit"
      onclick={() => setOption("immersivePlayer", false)}
      aria-label="Exit immersive player"
      title="Exit immersive player"
    >
      {@render icon("tune")}
    </button>
  {/if}
</div>
