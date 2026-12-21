<script lang="ts">
  import { untrack } from "svelte";
  import type {
    ArtworkPalette,
    BitchordCustomizationOption,
    BitchordCustomizationState,
    BitchordLyricLine,
    BitchordPlayerProps,
    BitchordRepeatMode,
  } from "./index.ts";
  import { BITCHORD_CUSTOMIZATIONS, BITCHORD_DEFAULT_CUSTOMIZATIONS } from "./index.ts";
  import { DARK_THEME, LIGHT_THEME, paletteFromSeed, rememberSeed, type ArtworkSeed } from "./palette.ts";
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
    onBestPart,
    onProviderChange,
    onTranslateLyrics,
    onRomanizeLyrics,
    onCustomizationChange,
    emit,
  }: BitchordPlayerProps = $props();

  const initialSettings = {
    ...BITCHORD_DEFAULT_CUSTOMIZATIONS,
    ...(settingsOverride ?? {}),
  } as BitchordCustomizationState;

  let settings = $state<BitchordCustomizationState>(initialSettings);
  let activePanel = $state<"none" | "lyrics" | "queue">("none");
  let showSettings = $state(false);
  let systemDark = $state(true);
  let viewportWidth = $state(typeof window === "undefined" ? 412 : window.innerWidth);
  let viewportHeight = $state(typeof window === "undefined" ? 915 : window.innerHeight);
  let scratchPosition = $state<number | null>(null);
  let localVolume = $state(volume);
  let localRepeat = $state<BitchordRepeatMode>(repeatMode);
  let localShuffle = $state(shuffleEnabled);
  let localAutoplay = $state(autoplayEnabled);
  let localLiked = $state(isLiked);
  let bestPartHeard = $state(false);
  let bestPartTrackKey = "";
  let showTranslation = $state(false);
  let showRomanization = $state(false);
  let videoMode = $state(false);
  let queuePull = $state(0);
  let lyricsListEl: HTMLDivElement | undefined = $state();
  let scrubEl: HTMLDivElement | undefined = $state();
  let volumeEl: HTMLDivElement | undefined = $state();
  let scrubbing = $state(false);
  let seed = $state<ArtworkSeed | null>(null);
  let nowClock = $state(formatClock(new Date()));

  const DURATION = $derived(durationMs > 0 ? durationMs : (track?.durationMs ?? 0));
  const SHOWN_POSITION = $derived(Math.max(0, Math.min(DURATION || Number.MAX_SAFE_INTEGER, scratchPosition ?? positionMs)));
  const PROGRESS = $derived(DURATION > 0 ? SHOWN_POSITION / DURATION : 0);
  const EFFECTIVE_THEME_MODE = $derived(themeMode ?? settings.themeMode);
  const IS_DARK = $derived(
    EFFECTIVE_THEME_MODE === "SYSTEM" ? systemDark : EFFECTIVE_THEME_MODE !== "LIGHT",
  );
  const BASE_THEME = $derived(IS_DARK ? DARK_THEME : LIGHT_THEME);
  const ART_PALETTE = $derived<ArtworkPalette>({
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
  const QUALITY_LABEL = $derived.by(() => {
    const t = track;
    if (!t) return "";
    const codec = String(t.codec ?? "").toLowerCase();
    const sampleRate = t.sampleRateHz ?? 0;
    const bitrate = t.bitrateKbps ?? 0;
    if (codec.includes("eac3") || codec.includes("atmos") || codec.includes("ac-3")) return "Dolby Atmos";
    if (sampleRate >= 88200) return "Hi-Res Lossless";
    if (codec.includes("flac") || codec.includes("alac") || codec.includes("lossless") || bitrate >= 700) return "Lossless";
    if (bitrate >= 256) return "High Quality";
    return "";
  });
  const SHOWN_QUALITY = $derived(
    isLoading && QUALITY_LABEL.includes("Lossless") ? "Upgrading Quality" : QUALITY_LABEL,
  );
  const LINES = $derived<BitchordLyricLine[]>(lyrics?.lines ?? []);
  const OFFSET = $derived(lyricsOffsetMs || settings.lyricsOffsetMs || 0);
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
  const PLAYING_ORIGIN = $derived.by(() => {
    if (playedBy) return `Played by ${playedBy}`;
    const radio = (track as { radioName?: string | null } | null)?.radioName;
    if (radio) return `Playing ${radio} Radio`;
    const rawSource = track?.source ? String(track.source) : "";
    const source = /spotify/i.test(rawSource)
      ? "Spotify"
      : /youtube/i.test(rawSource)
        ? "YouTube Music"
        : /local/i.test(rawSource)
          ? "Local files"
          : rawSource;
    const origin = playOrigin || source || track?.album || "Queue";
    return `Playing from ${origin}`;
  });
  const SHOW_BEST_PART = $derived(
    settings.showBestPart &&
      track?.bestPartMs != null &&
      SHOWN_POSITION < (track.bestPartMs as number) - 400 &&
      !bestPartHeard,
  );
  const HAS_PREVIOUS = $derived(queueIndex > 0 || positionMs > 3000);
  const HAS_NEXT = $derived(queueIndex < Math.max(0, queue.length - 1));
  const NEXT_TARGET_TIME = $derived(ACTIVE_LYRIC >= 0 && ACTIVE_LYRIC < LINES.length - 1 ? LINES[ACTIVE_LYRIC + 1].t : DURATION);
  const ACTIVE_LINE_PROGRESS = $derived.by(() => {
    if (!CURRENT_LINE || CURRENT_LINE.t == null) return 0;
    const start = CURRENT_LINE.t;
    const end = CURRENT_LINE.end ?? NEXT_TARGET_TIME ?? start + 4000;
    if (end <= start) return 0;
    return Math.max(0, Math.min(1, (LYRIC_POSITION - start) / (end - start)));
  });
  const CSS_VARS = $derived(
    [
      `--bc-primary:${ART_PALETTE.primary}`,
      `--bc-on-primary:${ART_PALETTE.onPrimary}`,
      `--bc-bg:${ART_PALETTE.background}`,
      `--bc-surface:${ART_PALETTE.surface}`,
      `--bc-surface-variant:${ART_PALETTE.surfaceVariant}`,
      `--bc-on-surface:${ART_PALETTE.onSurface}`,
      `--bc-on-surface-variant:${ART_PALETTE.onSurfaceVariant}`,
      `--bc-outline:${ART_PALETTE.outline}`,
      `--bc-accent:${ART_PALETTE.accent}`,
      `--bc-mesh-1:${ART_PALETTE.mesh[0]}`,
      `--bc-mesh-2:${ART_PALETTE.mesh[1]}`,
      `--bc-mesh-3:${ART_PALETTE.mesh[2]}`,
      `--bc-mesh-4:${ART_PALETTE.mesh[3]}`,
      `--bc-art:${track?.artworkUrl ? `url("${track.artworkUrl}")` : "none"}`,
      `--bc-cover-ratio:${settings.portraitCoverArt ? "3 / 4" : "1 / 1"}`,
    ].join(";"),
  );
  const groupedOptions = $derived.by(() => {
    const groups = new Map<string, BitchordCustomizationOption[]>();
    for (const option of BITCHORD_CUSTOMIZATIONS) {
      const list = groups.get(option.group) ?? [];
      list.push(option);
      groups.set(option.group, list);
    }
    return [...groups.entries()];
  });

  const LYRIC_FALLOFF_PHONE = [1, 0.74, 0.6, 0.48, 0.4, 0.34];
  const LYRIC_FALLOFF_WIDE = [1, 0.8, 0.7, 0.58, 0.46];
  const LYRIC_BLUR_STEPS = [0, 1, 1, 1.7, 2.4];
  function lyricAlpha(index: number): number {
    if (!lyrics?.synced) return 0.95;
    const arr = IS_WIDE ? LYRIC_FALLOFF_WIDE : LYRIC_FALLOFF_PHONE;
    const distance = ACTIVE_LYRIC < 0 ? 0 : Math.abs(index - ACTIVE_LYRIC);
    return arr[Math.min(distance, arr.length - 1)];
  }
  function lyricBlur(index: number): number {
    if (!lyrics?.synced || !settings.lyricsBlur || settings.reduceAnimation) return 0;
    const distance = ACTIVE_LYRIC < 0 ? 0 : Math.abs(index - ACTIVE_LYRIC);
    return LYRIC_BLUR_STEPS[Math.min(distance, LYRIC_BLUR_STEPS.length - 1)];
  }
  function formatClock(d: Date): string {
    return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }

  function formatTime(ms: number): string {
    if (!Number.isFinite(ms) || ms < 0) return "0:00";
    const total = Math.floor(ms / 1000);
    const minutes = Math.floor(total / 60);
    const seconds = total % 60;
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
    if (positionMs > 3000) {
      commitSeek(0);
      return;
    }
    if (queueIndex <= 0) {
      commitSeek(0);
      return;
    }
    prevHandler?.();
    emitEvent("prev");
  }

  function commitSeek(ms: number) {
    const clamped = Math.max(0, Math.min(DURATION || ms, Math.round(ms)));
    scratchPosition = null;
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
    scratchPosition = fractionFromPointer(event, scrubEl) * DURATION;
  }

  function scrubMove(event: PointerEvent) {
    if (!scrubbing || DURATION <= 0) return;
    scratchPosition = fractionFromPointer(event, scrubEl) * DURATION;
  }

  function scrubUp(event: PointerEvent) {
    if (!scrubbing) return;
    scrubbing = false;
    (event.currentTarget as HTMLElement).releasePointerCapture?.(event.pointerId);
    const next = fractionFromPointer(event, scrubEl) * DURATION;
    commitSeek(next);
  }

  function scrubKey(event: KeyboardEvent) {
    if (!DURATION) return;
    if (event.key === "ArrowRight" || event.key === "ArrowUp") {
      event.preventDefault();
      commitSeek(Math.min(DURATION, positionMs + (event.shiftKey ? 15000 : 5000)));
    } else if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
      event.preventDefault();
      commitSeek(Math.max(0, positionMs - (event.shiftKey ? 15000 : 5000)));
    } else if (event.key === "Home") {
      event.preventDefault();
      commitSeek(0);
    } else if (event.key === "End") {
      event.preventDefault();
      commitSeek(DURATION);
    }
  }

  function setVolumeFromPointer(event: PointerEvent) {
    const next = fractionFromPointer(event, volumeEl);
    localVolume = next;
    onVolumeChange?.(next);
    emitEvent("volume", next);
  }

  function volumeDown(event: PointerEvent) {
    (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
    setVolumeFromPointer(event);
  }

  function volumeMove(event: PointerEvent) {
    if (event.buttons !== 1) return;
    setVolumeFromPointer(event);
  }

  function toggleShuffle() {
    localShuffle = !localShuffle;
    onToggleShuffle?.();
    emitEvent("shuffle", localShuffle);
  }

  function cycleRepeat() {
    const order: BitchordRepeatMode[] = ["OFF", "ALL", "ONE"];
    localRepeat = order[(order.indexOf(localRepeat) + 1) % order.length];
    onCycleRepeat?.();
    emitEvent("repeat", localRepeat);
  }

  function toggleAutoplay() {
    localAutoplay = !localAutoplay;
    onToggleAutoplay?.();
    emitEvent("autoplay", localAutoplay);
  }

  function toggleLike() {
    localLiked = !localLiked;
    onToggleLike?.(localLiked);
    emitEvent("like", localLiked);
  }

  function openLyrics() {
    activePanel = activePanel === "lyrics" ? "none" : "lyrics";
    if (activePanel === "lyrics") onOpenLyrics?.();
  }

  function openQueue() {
    activePanel = activePanel === "queue" ? "none" : "queue";
    if (activePanel === "queue") onOpenQueue?.();
  }

  function openPanel(panel: "none" | "lyrics" | "queue") {
    if (panel === "lyrics" && activePanel !== "lyrics") onOpenLyrics?.();
    if (panel === "queue" && activePanel !== "queue") onOpenQueue?.();
    activePanel = panel;
  }

  function selectTrack(index: number) {
    const item = queue[index];
    if (!item) return;
    onSelectTrack?.(index, item);
    emitEvent("select", { index, track: item });
  }

  function seekToLyric(line: BitchordLyricLine) {
    if (line.t == null) return;
    commitSeek(Math.max(0, line.t + OFFSET));
  }

  function jumpBestPart() {
    const best = track?.bestPartMs;
    if (best == null) return;
    bestPartHeard = true;
    onBestPart?.(best);
    emitEvent("bestpart", best);
    commitSeek(best);
  }

  function artPointerDown(event: PointerEvent) {
    if (IS_WIDE || activePanel !== "none") return;
    const startY = event.clientY;
    const target = event.currentTarget as HTMLElement;
    target.setPointerCapture?.(event.pointerId);
    const move = (ev: PointerEvent) => {
      const pull = startY - ev.clientY;
      queuePull = pull > 0 ? Math.min(140, pull) : 0;
    };
    const up = () => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", up);
      target.removeEventListener("pointercancel", up);
      if (queuePull > 54) openPanel("queue");
      queuePull = 0;
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", up);
    target.addEventListener("pointercancel", up);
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

  function lineText(line: BitchordLyricLine): string {
    if (showTranslation && line.translation) return line.translation;
    if (showRomanization && line.romanization) return line.romanization;
    return line.text;
  }

  $effect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    systemDark = mq.matches;
    const onChange = (e: MediaQueryListEvent) => (systemDark = e.matches);
    mq.addEventListener?.("change", onChange);
    const onResize = () => {
      viewportWidth = window.innerWidth;
      viewportHeight = window.innerHeight;
    };
    window.addEventListener("resize", onResize);
    const clock = window.setInterval(() => (nowClock = formatClock(new Date())), 30000);
    return () => {
      mq.removeEventListener?.("change", onChange);
      window.removeEventListener("resize", onResize);
      window.clearInterval(clock);
    };
  });

  $effect(() => {
    return rememberSeed(track?.artworkUrl ?? null, (next) => {
      seed = next;
    });
  });

  $effect(() => {
    localVolume = volume;
  });
  $effect(() => {
    localRepeat = repeatMode;
  });
  $effect(() => {
    localShuffle = shuffleEnabled;
  });
  $effect(() => {
    localAutoplay = autoplayEnabled;
  });
  $effect(() => {
    localLiked = isLiked;
  });
  $effect(() => {
    if (!settingsOverride) return;
    const current = untrack(() => settings);
    const next = { ...current, ...settingsOverride } as BitchordCustomizationState;
    if (JSON.stringify(next) !== JSON.stringify(current)) settings = next;
  });
  $effect(() => {
    if (!settings.showBestPart) return;
    if (track?.bestPartMs == null) return;
    if (videoMode || videoMode && settings.preferMusicOnly) videoMode = false;
  });
  $effect(() => {
    if (!track) return;
    videoMode = false;
    showTranslation = false;
    showRomanization = false;
  });
  $effect(() => {
    const key = track?.id ?? track?.title ?? "";
    if (key !== bestPartTrackKey) {
      bestPartTrackKey = key;
      bestPartHeard = false;
    }
  });
  $effect(() => {
    const best = track?.bestPartMs;
    if (best == null) return;
    if (positionMs >= best - 400 && positionMs <= best + 20000) bestPartHeard = true;
  });
  $effect(() => {
    if (activePanel !== "lyrics" || !lyricsListEl) return;
    const active = lyricsListEl.querySelector<HTMLElement>(`[data-line="${ACTIVE_LYRIC}"]`);
    if (!active) return;
    active.scrollIntoView({
      block: "center",
      behavior: settings.reduceAnimation ? "auto" : "smooth",
    });
  });
</script>

<svelte:window onkeydown={onKeydown} />

{#snippet glyph(name: string)}
  {#if name === "play"}
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.2 19.4 12 7 19.8Z" fill="currentColor" /></svg>
  {:else if name === "pause"}
    <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="4" width="4.6" height="16" rx="1.8" fill="currentColor" /><rect x="14.4" y="4" width="4.6" height="16" rx="1.8" fill="currentColor" /></svg>
  {:else if name === "prev"}
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11.4 5v14L3 12Z" fill="currentColor" /><path d="M20.4 5v14L12 12Z" fill="currentColor" /></svg>
  {:else if name === "next"}
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.6 5v14L12 12Z" fill="currentColor" /><path d="M12.6 5v14L21 12Z" fill="currentColor" /></svg>
  {:else if name === "lyrics"}
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><path d="M5 6.5h14M5 11h10M5 15.5h7" /><path d="M17.5 13.5v4.2a2 2 0 1 1-1.4-1.9" /></svg>
  {:else if name === "queue"}
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><path d="M5 7h14M5 12h14M5 17h9" /><path d="M18 14v4l3-2Z" fill="currentColor" stroke="none" /></svg>
  {:else if name === "output"}
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 10v4h3l4 3.5v-11L7 10Z" /><path d="M15 9.4a3.6 3.6 0 0 1 0 5.2M17.6 7a7 7 0 0 1 0 10" /></svg>
  {:else if name === "settings"}
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M5 7h9M18 7h1M5 12h3M12 12h7M5 17h7M16 17h3" /><circle cx="16" cy="7" r="2" /><circle cx="10" cy="12" r="2" /><circle cx="14" cy="17" r="2" /></svg>
  {:else if name === "heart"}
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.2S4 15.2 4 9.4A4.4 4.4 0 0 1 12 6.6a4.4 4.4 0 0 1 8 2.8c0 5.8-8 10.8-8 10.8Z" fill={localLiked ? "currentColor" : "none"} stroke="currentColor" stroke-width="1.8" /></svg>
  {:else if name === "shuffle"}
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M3 7h3.4c4.4 0 6.8 10 11.2 10H21" /><path d="M3 17h3.4c1.5 0 2.7-1.2 3.8-2.8M13.8 9.8C14.9 8.2 16.1 7 17.6 7H21" /><path d="m18 4 3 3-3 3M18 14l3 3-3 3" /></svg>
  {:else if name === "repeat"}
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 3l3 3-3 3" /><path d="M4 11V9a3 3 0 0 1 3-3h13" /><path d="M7 21l-3-3 3-3" /><path d="M20 13v2a3 3 0 0 1-3 3H4" /></svg>
  {:else if name === "repeat-one"}
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 3l3 3-3 3" /><path d="M4 11V9a3 3 0 0 1 3-3h13" /><path d="M7 21l-3-3 3-3" /><path d="M20 13v2a3 3 0 0 1-3 3H4" /><path d="M11.2 10.5 12.6 9.5v5" /></svg>
  {:else if name === "infinity"}
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M12 12c-2-2.6-3.3-4-5.2-4a4 4 0 0 0 0 8c1.9 0 3.2-1.4 5.2-4Zm0 0c2 2.6 3.3 4 5.2 4a4 4 0 0 0 0-8c-1.9 0-3.2 1.4-5.2 4Z" /></svg>
  {:else if name === "more"}
    <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="6" cy="12" r="1.6" fill="currentColor" /><circle cx="12" cy="12" r="1.6" fill="currentColor" /><circle cx="18" cy="12" r="1.6" fill="currentColor" /></svg>
  {:else if name === "volume-low"}
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 10v4h3l4 3.5v-11L7 10Z" /></svg>
  {:else if name === "volume-high"}
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 10v4h3l4 3.5v-11L7 10Z" /><path d="M15 9.4a3.6 3.6 0 0 1 0 5.2M17.6 7a7 7 0 0 1 0 10" /></svg>
  {:else if name === "video"}
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="6" width="12" height="12" rx="2.5" /><path d="m15 10 6-3v10l-6-3Z" /></svg>
  {:else if name === "chevron"}
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="m6 15 6-6 6 6" /></svg>
  {/if}
{/snippet}

{#snippet artworkBlock(large: boolean)}
  <div
    class="bc-art-wrap"
    class:bc-art-fullbleed={settings.fullBleedArtwork && !IS_WIDE}
    class:bc-art-paused={!isPlaying}
    class:bc-art-video={videoMode}
    class:bc-art-large={large}
    onpointerdown={artPointerDown}
    role="presentation"
  >
    <div class="bc-art" style={`--bc-pull:${queuePull}px`}>
      {#if videoMode && track?.videoUrl && !settings.preferMusicOnly}
        <video class="bc-art-media bc-video-surface" src={track.videoUrl} autoplay loop muted playsinline></video>
      {:else if track?.canvasUrl && settings.animatedCanvas && !settings.disableSpotifyCanvas && !settings.preferMusicOnly}
        {#if track.artworkUrl}
          <img class="bc-art-media bc-art-still" src={track.artworkUrl} alt="" draggable="false" />
        {/if}
        <video class="bc-art-media bc-canvas" src={track.canvasUrl} autoplay loop muted playsinline></video>
      {:else if track?.artworkUrl}
        <img class="bc-art-media" src={track.artworkUrl} alt="" draggable="false" />
      {:else}
        <div class="bc-art-fallback" aria-hidden="true">
          <span>{track?.title ? track.title.slice(0, 1).toUpperCase() : "♪"}</span>
        </div>
      {/if}
      {#if SHOW_BEST_PART}
        <button class="bc-best-part" type="button" onclick={jumpBestPart} aria-label="Skip to the Best Part">
          <svg class="bc-best-note" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18.5a2.6 2.6 0 1 1-1.6-2.4V5.2l9-2v10.9a2.6 2.6 0 1 1-1.6-2.4V6.5l-5.8 1.3Z" fill="currentColor" /></svg>
          <span>Best Part</span>
        </button>
      {/if}
      {#if track?.videoUrl && !settings.preferMusicOnly}
        <button
          class="bc-video-toggle"
          type="button"
          aria-label={videoMode ? "Audio only" : "Music video"}
          onclick={(e) => { e.stopPropagation(); videoMode = !videoMode; }}
        >
          {@render glyph('video')}
        </button>
      {/if}
    </div>
  </div>
{/snippet}

{#snippet lyricLinesList(compact: boolean)}
  <div class="bc-lyrics-list" data-synced={lyrics?.synced ? "true" : "false"} bind:this={lyricsListEl}>
    {#if !HAS_LYRICS}
      <div class="bc-lyrics-empty">
        {#if lyricsLoading}
          Loading lyrics…
        {:else if lyricsUnavailable}
          Lyrics not available for this track.
        {:else}
          No lyrics found.
        {/if}
      </div>
    {:else}
      {#each LINES as line, index (index)}
        <button
          type="button"
          class="bc-lyric-line"
          class:bc-lyric-active={index === ACTIVE_LYRIC}
          class:bc-lyric-past={index < ACTIVE_LYRIC}
          data-line={index}
          style={`--bc-line-progress:${index === ACTIVE_LYRIC ? ACTIVE_LINE_PROGRESS : index < ACTIVE_LYRIC ? 1 : 0};--bc-line-alpha:${lyricAlpha(index)};--bc-line-blur:${lyricBlur(index)}px`}
          onclick={() => seekToLyric(line)}
        >
          <span class="bc-lyric-main">
            {#if line.words && line.words.length && index === ACTIVE_LYRIC && lyrics?.synced}
              {#each line.words as word (word.t + word.text)}
                <span
                  class="bc-word"
                  style={`--bc-word-lit:${LYRIC_POSITION >= word.end ? 1 : LYRIC_POSITION <= word.t ? 0 : (LYRIC_POSITION - word.t) / Math.max(1, word.end - word.t)}`}
                >{word.text}</span>
              {/each}
            {:else}
              <span class="bc-lyric-sweep" data-text={line.text}>{line.text}</span>
            {/if}
          </span>
          {#if showTranslation && line.translation}
            <span class="bc-lyric-sub">{line.translation}</span>
          {/if}
          {#if showRomanization && line.romanization}
            <span class="bc-lyric-sub bc-lyric-roman">{line.romanization}</span>
          {/if}
        </button>
      {/each}
    {/if}
  </div>
{/snippet}

{#snippet lyricsPanel(inWide: boolean)}
  <div class="bc-lyrics-panel" class:bc-lyrics-wide={inWide}>
    <div class="bc-lyrics-scrim" aria-hidden="true"></div>
    <div class="bc-lyrics-head">
      <span class="bc-lyrics-source" role="note">
        {#if settings.lyricsCardLogo}<span class="bc-mark" aria-hidden="true">♫</span>{/if}
        {lyrics?.label || lyrics?.provider || lyrics?.source || (HAS_LYRICS ? "Lyrics" : "")}
      </span>
      <div class="bc-lyrics-tools">
        {#if lyrics?.lines?.some((l) => l.translation)}
          <button type="button" class="bc-chip" class:bc-chip-on={showTranslation} onclick={() => { showTranslation = !showTranslation; onTranslateLyrics?.(); }}>
            Translate
          </button>
        {/if}
        {#if lyrics?.lines?.some((l) => l.romanization)}
          <button type="button" class="bc-chip" class:bc-chip-on={showRomanization} onclick={() => { showRomanization = !showRomanization; onRomanizeLyrics?.(); }}>
            Romanize
          </button>
        {/if}
        <button type="button" class="bc-chip" onclick={onProviderChange} aria-label="Change lyrics source">Source</button>
        {#if settings.karaokeFeature}
          <button type="button" class="bc-chip" class:bc-chip-on={settings.karaokeEnabled} onclick={() => setOption("karaokeEnabled", !settings.karaokeEnabled)}>
            Karaoke Mic
          </button>
        {/if}
      </div>
    </div>
    {@render lyricLinesList(inWide)}
    <div class="bc-offset-row">
      <button type="button" class="bc-chip" onclick={() => setOption("lyricsOffsetMs", Math.max(-10000, settings.lyricsOffsetMs - 50))} aria-label="Lyrics earlier">−50ms</button>
      <span class="bc-offset-value">{settings.lyricsOffsetMs > 0 ? "+" : ""}{settings.lyricsOffsetMs} ms</span>
      <button type="button" class="bc-chip" onclick={() => setOption("lyricsOffsetMs", Math.min(10000, settings.lyricsOffsetMs + 50))} aria-label="Lyrics later">+50ms</button>
    </div>
  </div>
{/snippet}

{#snippet queuePanel(inWide: boolean)}
  <div class="bc-queue-panel" class:bc-queue-wide={inWide}>
    <div class="bc-queue-head">
      <button type="button" class="bc-queue-back" onclick={() => (activePanel = "none")} aria-label="Back to player">
        {@render glyph('chevron')}
      </button>
      <div class="bc-queue-title">
        <span class="bc-queue-kicker">Up next</span>
        <strong>{track?.title ?? "Nothing playing"}</strong>
        {#if track?.artist}<span class="bc-queue-artist">{track.artist}</span>{/if}
      </div>
      <label class="bc-toggle-inline">
        <input type="checkbox" checked={settings.showQueueHistory} onchange={(e) => setOption("showQueueHistory", e.currentTarget.checked)} />
        <span>History</span>
      </label>
    </div>
    <div class="bc-queue-scroll">
      {#if settings.showQueueHistory && queue.slice(0, Math.max(0, queueIndex)).length > 0}
        <div class="bc-queue-section">Played</div>
        {#each queue.slice(0, Math.max(0, queueIndex)) as item, index (item.id ?? `${item.title}-${index}`)}
          <button type="button" class="bc-queue-row bc-queue-row-past" onclick={() => selectTrack(index)}>
            <span class="bc-queue-thumb">
              {#if item.artworkUrl}<img src={item.artworkUrl} alt="" />{:else}<span>{item.title.slice(0, 1).toUpperCase()}</span>{/if}
            </span>
            <span class="bc-queue-meta">
              <span class="bc-queue-name">{item.title}</span>
              <span class="bc-queue-sub">{item.artist}</span>
            </span>
            <span class="bc-queue-time">{item.durationMs ? formatTime(item.durationMs) : ""}</span>
          </button>
        {/each}
      {/if}
      <div class="bc-queue-section">Queue</div>
      {#if queue.length === 0}
        <div class="bc-queue-empty">Queue is empty.</div>
      {:else}
        {#each queue as item, index (item.id ?? `${item.title}-${index}`)}
          <button
            type="button"
            class="bc-queue-row"
            class:bc-queue-row-current={index === queueIndex}
            onclick={() => selectTrack(index)}
          >
            <span class="bc-queue-thumb">
              {#if item.artworkUrl}<img src={item.artworkUrl} alt="" />{:else}<span>{item.title.slice(0, 1).toUpperCase()}</span>{/if}
            </span>
            <span class="bc-queue-meta">
              <span class="bc-queue-name">{item.title}</span>
              <span class="bc-queue-sub">{item.artist}{item.album ? ` — ${item.album}` : ""}</span>
            </span>
            {#if index === queueIndex}
              <span class="bc-eq" aria-label="Now playing"><i></i><i></i><i></i></span>
            {:else}
              <span class="bc-queue-time">{item.durationMs ? formatTime(item.durationMs) : ""}</span>
            {/if}
          </button>
        {/each}
      {/if}
    </div>
  </div>
{/snippet}

{#snippet nowPlayingMeta()}
  <div class="bc-meta">
    <div class="bc-meta-line">
      <div class="bc-title-wrap">
        <div class="bc-title" title={track?.title ?? ""}>{track?.title ?? "Nothing playing"}</div>
        <div class="bc-artist" title={track?.artist ?? ""}>{track?.artist ?? "Unknown artist"}</div>
        {#if track?.album}<div class="bc-album">{track.album}</div>{/if}
        {#if settings.showNerdStats && track}
          <div class="bc-nerd">
            {[track.codec, track.bitrateKbps ? `${track.bitrateKbps} kbps` : null, track.sampleRateHz ? `${(track.sampleRateHz / 1000).toFixed(1)} kHz` : null]
              .filter(Boolean)
              .join(" · ") || "No signal info"}
          </div>
        {/if}
      </div>
      <button type="button" class="bc-icon-btn bc-like" class:bc-liked={localLiked} onclick={toggleLike} aria-label={localLiked ? "Unlike" : "Like"}>
        {@render glyph('heart')}
      </button>
    </div>
  </div>
{/snippet}

{#snippet currentLyricStrip()}
  {#if settings.syncedLyrics && !settings.hideLyricsPreview && activePanel !== "lyrics"}
    <button type="button" class="bc-lyric-strip" onclick={openLyrics}>
      {#if CURRENT_LINE}
        <span class="bc-lyric-strip-text">{lineText(CURRENT_LINE)}</span>
      {:else if lyricsLoading}
        <span class="bc-lyric-strip-text bc-dim">Finding lyrics…</span>
      {:else if lyricsUnavailable}
        <span class="bc-lyric-strip-text bc-dim">Lyrics unavailable</span>
      {:else if HAS_LYRICS}
        <span class="bc-lyric-strip-text bc-dim">{LINES[0]?.text ?? ""}</span>
      {:else}
        <span class="bc-lyric-strip-text bc-dim">Lyrics</span>
      {/if}
    </button>
  {/if}
{/snippet}

{#snippet scrubber()}
  <div class="bc-scrubber-row">
    <div
      class="bc-scrubber"
      class:bc-scrubbing={scrubbing}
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
      <div class="bc-scrub-track">
        <div class="bc-scrub-fill" class:bc-scrub-fill-hidden={isLoading} style={`width:${(PROGRESS * 100).toFixed(3)}%`}></div>
        {#if isLoading}<div class="bc-scrub-loading"></div>{/if}
      </div>
    </div>
    <div class="bc-scrub-labels">
      <span class="bc-time">{formatTime(SHOWN_POSITION)}</span>
      {#if SHOWN_QUALITY}
        <span class="bc-quality" class:bc-quality-pulse={SHOWN_QUALITY === "Upgrading Quality"}>{SHOWN_QUALITY}</span>
      {/if}
      <span class="bc-time bc-time-right">
        {#if settings.showTotalDuration}
          {formatTime(DURATION)}
        {:else}
          -{formatTime(Math.max(0, DURATION - SHOWN_POSITION))}
        {/if}
      </span>
    </div>
  </div>
{/snippet}

{#snippet transport(compact: boolean)}
  <div class="bc-transport" class:bc-transport-compact={compact}>
    <button type="button" class="bc-skip" onclick={goPrev} disabled={!HAS_PREVIOUS} aria-label="Previous">
      {@render glyph('prev')}
    </button>
    {#if isLoading}
      <div class="bc-play bc-play-loading" aria-label="Loading">
        <span class="bc-spinner"></span>
      </div>
    {:else}
      <button type="button" class="bc-play" class:bc-playing={isPlaying} onclick={togglePlay} aria-label={isPlaying ? "Pause" : "Play"}>
        <span class="bc-play-glyph">
          {#if isPlaying}
            <span class="bc-pause-bar bc-pause-a"></span>
            <span class="bc-pause-bar bc-pause-b"></span>
          {:else}
            <span class="bc-play-tri"></span>
          {/if}
        </span>
      </button>
    {/if}
    <button type="button" class="bc-skip" onclick={goNext} disabled={!HAS_NEXT} aria-label="Next">
      {@render glyph('next')}
    </button>
  </div>
{/snippet}

{#snippet volumeRow()}
  {#if !settings.hideVolumeBar}
    <div class="bc-volume-row">
      <span class="bc-volume-icon" aria-hidden="true">{@render glyph('volume-low')}</span>
      <div
        class="bc-volume"
        bind:this={volumeEl}
        role="slider"
        tabindex="0"
        aria-label="Volume"
        aria-valuemin="0"
        aria-valuemax="100"
        aria-valuenow={Math.round(localVolume * 100)}
        onpointerdown={volumeDown}
        onpointermove={volumeMove}
        onkeydown={(e) => {
          if (e.key === "ArrowRight") { localVolume = Math.min(1, localVolume + 0.05); onVolumeChange?.(localVolume); emitEvent("volume", localVolume); }
          if (e.key === "ArrowLeft") { localVolume = Math.max(0, localVolume - 0.05); onVolumeChange?.(localVolume); emitEvent("volume", localVolume); }
        }}
      >
        <div class="bc-volume-track">
          <div class="bc-volume-fill" style={`width:${(localVolume * 100).toFixed(1)}%`}></div>
        </div>
      </div>
      <span class="bc-volume-icon" aria-hidden="true">{@render glyph('volume-high')}</span>
    </div>
  {/if}
{/snippet}

{#snippet actionRow()}
  <div class="bc-action-row">
    <button type="button" class="bc-action" class:bc-action-on={activePanel === "lyrics"} onclick={openLyrics} aria-label="Lyrics">
      {@render glyph('lyrics')}
    </button>
    <div class="bc-output-pill">
      <button type="button" class="bc-pill-segment" aria-label="Output device">
        {@render glyph('output')}
      </button>
      {#if settings.showListenTogetherButton}
        <span class="bc-pill-divider"></span>
        <button type="button" class="bc-pill-segment" aria-label="Listen Together">
          <span class="bc-party-dot"></span>
        </button>
      {/if}
      {#if localShuffle || localRepeat !== "OFF" || localAutoplay}
        <span class="bc-pill-divider"></span>
        <button type="button" class="bc-pill-segment bc-pill-status" aria-label="Queue modes" onclick={openQueue}>
          {#if localShuffle}{@render glyph('shuffle')}{/if}
          {#if localRepeat === "ONE"}{@render glyph('repeat-one')}{:else if localRepeat === "ALL"}{@render glyph('repeat')}{/if}
          {#if localAutoplay}{@render glyph('infinity')}{/if}
        </button>
      {/if}
    </div>
    <button type="button" class="bc-action bc-action-queue" class:bc-action-on={activePanel === "queue"} onclick={openQueue} aria-label="Queue">
      {@render glyph('queue')}
    </button>
  </div>
{/snippet}

{#snippet deck()}
  <div class="bc-deck">
    {@render currentLyricStrip()}
    {@render scrubber()}
    {@render transport(IS_COMPACT)}
    {@render volumeRow()}
    {@render actionRow()}
  </div>
{/snippet}

<div
  class="bc-player"
  class:bc-wide={IS_WIDE}
  class:bc-portrait={!IS_WIDE}
  class:bc-compact-layout={IS_COMPACT}
  class:bc-fullbleed-art={settings.fullBleedArtwork && !IS_WIDE}
  class:bc-reduce-animation={settings.reduceAnimation}
  class:bc-reduce-blur={settings.reduceDynamicBlur}
  class:bc-plain-glyphs={settings.disableBlendEffects}
  class:bc-liquid-glass={settings.liquidGlass}
  class:bc-canvas-autohide={settings.spotifyCanvasAutoHide}
  data-theme={IS_DARK ? "dark" : "light"}
  data-font={settings.appFont}
  data-player-theme={settings.playerTheme}
  style={CSS_VARS}
>
  <div class="bc-backdrop" aria-hidden="true">
    {#if settings.playerTheme === "DEFAULT"}
      <div class="bc-mesh">
        <span class="bc-mesh-stop bc-mesh-1"></span>
        <span class="bc-mesh-stop bc-mesh-2"></span>
        <span class="bc-mesh-stop bc-mesh-3"></span>
        <span class="bc-mesh-stop bc-mesh-4"></span>
      </div>
    {:else if settings.playerTheme === "LEGACY"}
      <div class="bc-blobs">
        <span class="bc-blob bc-blob-1"></span>
        <span class="bc-blob bc-blob-2"></span>
        <span class="bc-blob bc-blob-3"></span>
        <span class="bc-blob bc-blob-4"></span>
      </div>
    {:else if track?.artworkUrl}
      <div class="bc-simple-bg" style={`background-image:url("${track.artworkUrl}")`}></div>
      <div class="bc-simple-tint"></div>
    {/if}
  </div>

  <div class="bc-surface">
    {#if IS_WIDE}
      <div class="bc-landscape">
        <div class="bc-left">
          {#if !settings.hidePlayerHandle}
            <div class="bc-landscape-handle" aria-hidden="true"><span></span></div>
          {/if}
          <div class="bc-left-art">{@render artworkBlock(true)}</div>
          {@render actionRow()}
        </div>
        <div class="bc-right">
          <header class="bc-wide-head">
            <div class="bc-wide-caption">
              {#if !settings.hideSongStatus && PLAYING_ORIGIN}
                <button type="button" class="bc-caption-link bc-wide-caption" onclick={openQueue}>{PLAYING_ORIGIN}</button>
              {/if}
            </div>
            <nav class="bc-wide-tabs" aria-label="Player panes">
              <button type="button" class:bc-tab-on={activePanel === "none"} onclick={() => openPanel("none")}>Now Playing</button>
              <button type="button" class:bc-tab-on={activePanel === "lyrics"} onclick={() => openPanel("lyrics")}>Lyrics</button>
              <button type="button" class:bc-tab-on={activePanel === "queue"} onclick={() => openPanel("queue")}>Queue</button>
            </nav>
            <div class="bc-wide-actions">
              {#if showCustomizationPanel}
                <button type="button" class="bc-icon-btn" class:bc-icon-on={showSettings} onclick={() => (showSettings = !showSettings)} aria-label="Player settings">
                  {@render glyph('settings')}
                </button>
              {/if}
              {#if onClose}
                <button type="button" class="bc-icon-btn" onclick={onClose} aria-label="Close player">✕</button>
              {/if}
            </div>
          </header>
          <div class="bc-pane">
            {#if activePanel === "lyrics"}
              {@render lyricsPanel(true)}
            {:else if activePanel === "queue"}
              {@render queuePanel(true)}
            {:else}
              <div class="bc-main-pane">
                {@render nowPlayingMeta()}
                {@render currentLyricStrip()}
                {@render scrubber()}
                {@render transport(IS_COMPACT)}
                {@render volumeRow()}
              </div>
            {/if}
          </div>
        </div>
      </div>
    {:else}
      <div class="bc-portrait">
        {#if !settings.hideStatusBarInPlayer}
          <div class="bc-status" aria-hidden="true">
            <span class="bc-status-time">{nowClock}</span>
            <span class="bc-status-right"><i class="bc-signal"></i><i class="bc-wifi"></i><i class="bc-battery"></i></span>
          </div>
        {/if}
        <header class="bc-topbar">
          <div class="bc-handle-wrap">
            {#if !settings.hidePlayerHandle}<span class="bc-handle" aria-hidden="true"></span>{/if}
          </div>
          {#if !settings.hideSongStatus && PLAYING_ORIGIN}
            <div class="bc-topbar-caption">
              <button type="button" class="bc-caption bc-caption-link" onclick={openQueue}>{PLAYING_ORIGIN}</button>
            </div>
          {/if}
          <div class="bc-topbar-right">
            {#if showCustomizationPanel}
              <button type="button" class="bc-icon-btn" class:bc-icon-on={showSettings} onclick={() => (showSettings = !showSettings)} aria-label="Player settings">
                {@render glyph('settings')}
              </button>
            {/if}
          </div>
        </header>

        <div class="bc-stage">
          {#if activePanel === "lyrics"}
            <div class="bc-stage-pane bc-stage-lyrics">{@render lyricsPanel(false)}</div>
          {:else if activePanel === "queue"}
            <div class="bc-stage-pane bc-stage-queue">{@render queuePanel(false)}</div>
          {:else}
            <div class="bc-stage-pane bc-stage-art">{@render artworkBlock(false)}</div>
          {/if}
          {#if queuePull > 0 && activePanel === "none"}
            <div class="bc-pull-hint" style={`opacity:${Math.min(1, queuePull / 90)}`}>Release for Up next</div>
          {/if}
        </div>

        <div class="bc-lower">
          {@render nowPlayingMeta()}
          {@render deck()}
        </div>
      </div>
    {/if}
  </div>

  {#if showSettings && showCustomizationPanel}
    <div class="bc-settings-scrim" role="presentation" onclick={() => (showSettings = false)}></div>
    <aside class="bc-settings" aria-label="BitChord player settings">
      <div class="bc-settings-head">
        <div>
          <strong>Player settings</strong>
          <span class="bc-settings-sub">BitChord customisations</span>
        </div>
        <button type="button" class="bc-icon-btn" onclick={() => (showSettings = false)} aria-label="Close settings">✕</button>
      </div>
      <div class="bc-settings-body">
        {#each groupedOptions as [group, options] (group)}
          <section class="bc-settings-group">
            <h4>{group}</h4>
            {#each options as option (option.id)}
              <label class="bc-setting-row">
                <span class="bc-setting-label">
                  {option.label}
                  {#if option.description}<small>{option.description}</small>{/if}
                </span>
                {#if option.type === "toggle"}
                  <input
                    type="checkbox"
                    checked={Boolean(settings[option.id])}
                    onchange={(e) => setOption(option.id, e.currentTarget.checked)}
                  />
                {:else if option.type === "select"}
                  <select
                    value={String(settings[option.id])}
                    onchange={(e) => setOption(option.id, e.currentTarget.value)}
                  >
                    {#each option.options ?? [] as choice (choice.value)}
                      <option value={choice.value}>{choice.label}</option>
                    {/each}
                  </select>
                {:else if option.type === "range"}
                  <span class="bc-range-wrap">
                    <input
                      type="range"
                      min={option.min ?? 0}
                      max={option.max ?? 100}
                      step={option.step ?? 1}
                      value={Number(settings[option.id])}
                      oninput={(e) => setOption(option.id, Number(e.currentTarget.value))}
                    />
                    <output>{Number(settings[option.id])}{option.unit ?? ""}</output>
                  </span>
                {:else}
                  <input
                    type="number"
                    min={option.min}
                    max={option.max}
                    step={option.step ?? 1}
                    value={Number(settings[option.id])}
                    oninput={(e) => setOption(option.id, Number(e.currentTarget.value))}
                  />
                {/if}
              </label>
            {/each}
          </section>
        {/each}
      </div>
    </aside>
  {/if}
</div>
