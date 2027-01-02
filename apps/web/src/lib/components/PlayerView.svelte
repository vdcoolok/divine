<script module lang="ts">
  let portLyricsSaved: boolean | null = null;
</script>

<script lang="ts">
  import { untrack } from "svelte";
  import {
    appState, onStateChange, openArtist, setRoute,
    toggleLikedTrackId, setQueue,
    selectQueueIndex, setShuffle, cycleRepeat as cycleRepeatState,
    nextQueueIndex, removeQueueIndex, moveQueueIndex, clearUpNext,
  } from "../state.ts";
  import { setLiked, scrobbleNowPlaying, scrobbleTrack } from "../api.ts";
  import {
    playNow, togglePlayback, stopPlaybackNow, seekToMs, setVolumeLevel,
    setSpeed, set8D, setEqGains, setSpatialAudio, SPEED_RATES, currentPlaybackMs, loadMoreQueue,
    fadeOutAndPause, getPlaybackDiagnostics, resumePlayback, audioDspCapabilities,
    isVideoTrack, isWebVideoPlaybackActive, setVideoStage,
    hasDownloadedVideo, setVideoPlaybackMode, switchVideoPlaybackMode,
  } from "../player.ts";
  import { saveSetting, settingsStore } from "../settings.svelte.ts";
  import {
    closePlayer, isPlayerSettled, onPlayerSettled,
    beginPlayerDrag, movePlayerDrag, endPlayerDrag, cancelPlayerDrag,
  } from "../transition.ts";
  import {
    fetchLyrics, cachedLyrics, fetchLyricsOptions, prefetchLyrics,
    getLyricsPref, setLyricsPref, setLyricsOffset, storeLyrics,
    DEFAULT_LYRIC_OFFSET_MS,
  } from "../lyrics.ts";
  import type { DivineTrack } from "../api.ts";
  import type { Lyrics, LyricBackground, LyricLine, LyricWord } from "../lyrics.ts";
  import Icon from "./Icon.svelte";
  import FluidSwitch from "./FluidSwitch.svelte";
  import DynamicBackground from "./DynamicBackground.svelte";
  import { downloadState } from "../downloads.svelte.ts";
  import { showVideoNotice } from "../videoNotice.svelte.ts";
  import QualityBadge from "./QualityBadge.svelte";
  import LyricRowView from "./LyricRowView.svelte";
  import {
    activeRowIndices,
    falloffAlpha,
    falloffBlur,
    gapUntil,
    lyricEase,
    rowPhaseWindow,
    scrollLeadMs,
    LyricClock,
    SCROLL_LEAD_MIN_MS,
    LYRIC_SETTLE_MS,
    STAGGER_FRACTION,
    STAGGER_STEPS,
    UNSUNG_ALPHA,
    BROWSING_ALPHA,
    SKELETON_BLOCKS,
    type ActiveRowShape,
    type LyricPlayhead,
  } from "../lyricsMotion.ts";
  import { buildLyricRows, type LyricRow } from "../lyricsView.ts";
  import {
    readPreferences,
    updatePreferences,
    subscribePreferences,
    playerDiscScale,
    type DivinePreferences,
  } from "../preferences.ts";

  let { reducedMotion = appState.reducedMotion, visible = true, onClose = closePlayer } = $props();

  let prefs: DivinePreferences = $state(readPreferences());
  const playerPrefs = $derived(prefs.player);
  const discScale = $derived(playerDiscScale(playerPrefs.discSize));
  const fluidTheme = $derived(settingsStore.value?.theme === "fluid");

  $effect(() => {
    return subscribePreferences((next) => {
      prefs = next;
    });
  });

  const M = 14;
  const PILL = 46;
  const SHORT = 0.125;
  const RPM = 3;
  const LABEL_RATIO = 0.92;
  const RTL_CHAR_RE = /[\u0590-\u05FF\u0600-\u06FF\u0700-\u074F\u0750-\u077F\u08A0-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF\u{1E800}-\u{1E8DF}\u{1EE00}-\u{1EEFF}]/u;
  const LTR_STRONG_RE = /[A-Za-z\u00C0-\u024F\u0370-\u03FF\u0400-\u052F]/;

  function isRtlText(text: string) {
    for (const ch of text) {
      if (RTL_CHAR_RE.test(ch)) return true;
      if (LTR_STRONG_RE.test(ch)) return false;
    }
    return false;
  }
  const SKIP_DURATION = 560;
  const SKIP_EXIT_DURATION = 220;
  const SKIP_ENTER_DURATION = SKIP_DURATION - SKIP_EXIT_DURATION;

  const SPEED_STOPS = [
    { id: "slowed", label: "Slowed" },
    { id: "normal", label: "Original" },
    { id: "spedUp", label: "Sped up" },
    { id: "nightcore", label: "Nightcore" },
  ] as const;
  type SpeedId = (typeof SPEED_STOPS)[number]["id"];
  const SLEEP_PRESETS = [15, 30, 45, 60] as const;
  const EQ_FREQS = ["60Hz", "170Hz", "310Hz", "600Hz", "1kHz", "3kHz", "6kHz", "12kHz", "14kHz", "16kHz"];
  const EQ_PRESETS: { value: string; name: string; gains: number[] }[] = [
    { value: "flat", name: "Flat", gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
    { value: "acoustic", name: "Acoustic", gains: [4, 3, 2, 0, 1, 1, 2, 3, 3, 2] },
    { value: "bass_boost", name: "Bass Boost", gains: [6, 5, 4, 2, 0, -1, -2, -1, 0, 0] },
    { value: "bass_cut", name: "Bass Cut", gains: [-5, -4, -3, -1, 0, 1, 2, 1, 0, 0] },
    { value: "vocal", name: "Vocal", gains: [-2, -1, 0, 2, 4, 4, 3, 1, 0, 0] },
    { value: "treble_boost", name: "Treble Boost", gains: [0, 0, 0, 0, 1, 2, 4, 5, 5, 5] },
    { value: "treble_cut", name: "Treble Cut", gains: [0, 0, 0, 0, -1, -2, -4, -5, -5, -5] },
    { value: "loudness", name: "Loudness", gains: [5, 4, 2, 1, 0, -1, -2, -2, -1, 0] },
    { value: "spoken_word", name: "Spoken Word", gains: [-1, 0, 1, 2, 3, 3, 2, 1, 0, 0] },
    { value: "electronic", name: "Electronic", gains: [4, 3, 1, 0, 1, 2, 3, 4, 5, 5] },
    { value: "rock", name: "Rock", gains: [4, 3, 1, -1, -2, 0, 2, 3, 4, 4] },
    { value: "hip_hop", name: "Hip-Hop", gains: [5, 4, 3, 1, 0, -1, 1, 2, 3, 3] },
    { value: "jazz", name: "Jazz", gains: [3, 2, 1, 2, -1, -1, 0, 2, 3, 4] },
    { value: "classical", name: "Classical", gains: [4, 3, 2, 0, -1, 0, 1, 2, 4, 5] },
    { value: "small_speakers", name: "Small Speakers", gains: [5, 4, 3, 2, 1, 0, -2, -3, -4, -4] },
    { value: "late_night", name: "Late Night", gains: [2, 1, 0, 0, -1, -2, -3, -4, -5, -5] },
    { value: "custom", name: "Custom", gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  ];

  const DEFAULT_SPATIAL_WIDTH = 0.35;

  function normalizeEqGains(value: unknown): number[] {
    const source = Array.isArray(value) ? value : [];
    return EQ_FREQS.map((_, i) => {
      const gain = Number(source[i] ?? 0);
      return Number.isFinite(gain) ? Math.max(-12, Math.min(12, gain)) : 0;
    });
  }

  function sameEqGains(a: number[], b: number[]) {
    return a.length === b.length && a.every((gain, i) => gain === b[i]);
  }

  function speedIdForRate(rate: number | null | undefined): SpeedId | null {
    if (typeof rate !== "number" || !Number.isFinite(rate)) return null;
    let best: SpeedId | null = null;
    let bestDelta = Number.POSITIVE_INFINITY;
    for (const stop of SPEED_STOPS) {
      const delta = Math.abs((SPEED_RATES[stop.id] ?? 1) - rate);
      if (delta < bestDelta) {
        best = stop.id;
        bestDelta = delta;
      }
    }
    return best;
  }

  function clampSpatialWidth(value: unknown): number {
    const width = Number(value);
    return Number.isFinite(width) ? Math.max(0, Math.min(1, width)) : DEFAULT_SPATIAL_WIDTH;
  }

  let isPlaying = $state(appState.isPlaying);
  let foreground = $state(typeof document === "undefined" ? true : !document.hidden);
  let playerSettled = $state(isPlayerSettled());
  let currentTrack: any = $state.raw(appState.currentTrack);
  let showVideo = $state(false);
  let videoFullscreen = $state(false);
  let videoControlsVisible = $state(true);
  let fsScrubMs = $state<number | null>(null);
  let videoTrackEpoch: string | null | undefined = undefined;
  const videoActive = $derived(isVideoTrack(currentTrack) && isWebVideoPlaybackActive() && showVideo && hasDownloadedVideo(currentTrack));
  setVideoPlaybackMode(false);
  let volume = $state(appState.volume ?? 1.0);
  let positionMs = $state(appState.positionMs ?? 0);
  let durationMs = $state(appState.durationMs ?? 0);
  let likedIds = $state<string[]>(appState.likedTrackIds.slice());

  let scrubbing = $state(false);
  let scrubMs = $state(0);
  let scrubPointer: number | null = null;
  let scrubTouchId: number | null = null;

  let portLyrics = $state(portLyricsSaved ?? readPreferences().player.showLyricsByDefault);
  let landLyrics = $state(true);
  const showLyrics = $derived(geo.land ? landLyrics : portLyrics);
  let lastLyricsDefault = readPreferences().player.showLyricsByDefault;
  let lastShowLyricsSetting: boolean | null = null;

  function setLyrics(open: boolean) {
    if (geo.land) {
      landLyrics = open;
    } else {
      portLyrics = open;
      portLyricsSaved = open;
    }
    if (typeof saveSetting === "function" && settingsStore.value) {
      lastShowLyricsSetting = open;
      void saveSetting("show_lyrics", open).catch(() => {});
    }
  }

  $effect(() => {
    const value = settingsStore.value?.show_lyrics;
    if (typeof value !== "boolean" || value === lastShowLyricsSetting) return;
    lastShowLyricsSetting = value;
    portLyrics = value;
    portLyricsSaved = value;
    landLyrics = value;
  });

  $effect(() => {
    const next = prefs.player.showLyricsByDefault;
    if (next === lastLyricsDefault) return;
    lastLyricsDefault = next;
    portLyricsSaved = next;
    portLyrics = next;
  });

  let showQueue = $state(false);
  let showEffects = $state(false);
  let showEqualizer = $state(false);

  let queue: any[] = $state.raw(appState.queue.slice());
  let queueListEl: HTMLDivElement | undefined = $state();
  let queueScrollRaf: number | undefined;
  let queueScrollOpened = false;
  let recentTracks = $state.raw<any[]>(appState.recentTracks.slice());
  let queueIndex = $state(appState.queueIndex);
  let queueSource = $state(appState.queueSource);
  let shuffleOn = $state(appState.shuffle);
  let repeatMode = $state<"off" | "all" | "one">(appState.repeat);

  const bootSpeedId: SpeedId = speedIdForRate(settingsStore.value?.playback_speed) ?? appState.speed;
  let fx8d = $state(appState.fx8d);
  let spatialEnabled = $state(Boolean(settingsStore.value?.spatial_audio));
  let fxSpeed = $state<SpeedId>(bootSpeedId);
  let spatialWidth = $state(clampSpatialWidth(settingsStore.value?.spatial_width));
  let persistedSpeedRate = typeof settingsStore.value?.playback_speed === "number"
    ? settingsStore.value.playback_speed
    : (SPEED_RATES[bootSpeedId] ?? 1);
  let speedPreview = $state<number | null>(null);
  let speedTrackEl: HTMLDivElement | undefined = $state();
  let detentPointer: number | null = null;
  let pendingAudioWrites = $state(0);
  let spatialWidthPending = $state(false);
  let eqWrite: Promise<void> = Promise.resolve();
  let speedWrite: Promise<void> = Promise.resolve();
  let spatialWrite: Promise<void> = Promise.resolve();
  let spatialWidthTimer: ReturnType<typeof setTimeout> | undefined;

  let sleepKind = $state<"off" | "time" | "end">("off");
  let sleepMinutes = $state(0);
  let sleepRemainingMs = $state(0);
  let sleepOpen = $state(false);
  let sleepInterval: ReturnType<typeof setInterval> | undefined;

  let eqGains = $state<number[]>(normalizeEqGains(settingsStore.value?.eq_gains ?? appState.eqGains));
  let eqPreset = $state<string>(settingsStore.value?.eq_preset || "flat");
  let scrobbledTrackId = "";
  let nowPlayingTrackId = "";

  $effect(() => {
    const next = appState.eqGains;
    if (next.length !== eqGains.length || next.some((g, i) => g !== eqGains[i])) {
      eqGains = next.slice();
    }
  });

  $effect(() => {
    const s = settingsStore.value;
    if (!s) return;
    if (pendingAudioWrites > 0 || spatialWidthPending) return;

    if (Array.isArray(s.eq_gains)) {
      const nextEq = normalizeEqGains(s.eq_gains);
      if (!sameEqGains(nextEq, eqGains)) {
        eqGains = nextEq;
        setEqGains(nextEq);
      }
    }
    if (typeof s.eq_preset === "string" && s.eq_preset && s.eq_preset !== eqPreset) {
      eqPreset = s.eq_preset;
    }

    const nextSpeed = speedIdForRate(s.playback_speed);
    if (nextSpeed) {
      if (typeof s.playback_speed === "number" && Number.isFinite(s.playback_speed)) {
        persistedSpeedRate = s.playback_speed;
      }
      if (nextSpeed !== fxSpeed) {
        fxSpeed = nextSpeed;
        setSpeed(nextSpeed);
      }
    }

    const nextWidth = typeof s.spatial_width === "number" && Number.isFinite(s.spatial_width)
      ? clampSpatialWidth(s.spatial_width)
      : spatialWidth;
    if (Math.abs(nextWidth - spatialWidth) > 0.0005) spatialWidth = nextWidth;

    const nextSpatial = typeof s.spatial_audio === "boolean" ? s.spatial_audio : spatialEnabled;
    if (nextSpatial !== spatialEnabled) spatialEnabled = nextSpatial;
    setSpatialAudio(nextSpatial, nextWidth);

    const nextFx8d = typeof s.fx8d === "boolean" ? s.fx8d : fx8d;
    if (nextFx8d !== fx8d) {
      fx8d = nextFx8d;
      set8D(nextFx8d);
    }
  });

  function scrollQueueToCurrent(behavior: ScrollBehavior = "auto") {
    const list = queueListEl;
    if (!list) return;
    const active = list.querySelector<HTMLElement>(".queue-item.current");
    if (!active) return;
    const listRect = list.getBoundingClientRect();
    const itemRect = active.getBoundingClientRect();
    const target = list.scrollTop + (itemRect.top - listRect.top) - (list.clientHeight - itemRect.height) / 2;
    const max = Math.max(0, list.scrollHeight - list.clientHeight);
    const top = Math.max(0, Math.min(max, target));
    if (Math.abs(top - list.scrollTop) < 1) return;
    if (behavior === "smooth" && typeof list.scrollTo === "function") {
      try {
        list.scrollTo({ top, behavior: "smooth" });
        return;
      } catch {}
    }
    list.scrollTop = top;
  }

  $effect(() => {
    if (!showQueue) {
      queueScrollOpened = false;
      return;
    }
    const list = queueListEl;
    const idx = queueIndex;
    const count = queue.length;
    const activeId = queue[queueIndex]?.id ?? "";
    void list;
    void idx;
    void count;
    void activeId;
    const opened = !queueScrollOpened;
    queueScrollOpened = true;
    if (queueScrollRaf !== undefined) cancelAnimationFrame(queueScrollRaf);
    queueScrollRaf = requestAnimationFrame(() => {
      queueScrollRaf = requestAnimationFrame(() => {
        queueScrollRaf = undefined;
        scrollQueueToCurrent(opened ? "auto" : "smooth");
      });
    });
    return () => {
      if (queueScrollRaf !== undefined) {
        cancelAnimationFrame(queueScrollRaf);
        queueScrollRaf = undefined;
      }
    };
  });

  function queueSpatialWrite(run: () => Promise<unknown>) {
    pendingAudioWrites += 1;
    spatialWrite = spatialWrite
      .then(run)
      .catch(() => {})
      .finally(() => {
        pendingAudioWrites = Math.max(0, pendingAudioWrites - 1);
      });
  }

  function persistSpatialAudio(next: boolean) {
    queueSpatialWrite(() => saveSetting("spatial_audio", next));
  }

  function persistSpatialWidth(next: number) {
    queueSpatialWrite(() => saveSetting("spatial_width", next));
  }

  function persistEqPreset(preset: string, gains: number[]) {
    const nextPreset = preset;
    const nextGains = normalizeEqGains(gains);
    pendingAudioWrites += 1;
    eqWrite = eqWrite
      .then(async () => {
        if (settingsStore.value?.eq_enabled !== true) {
          await saveSetting("eq_enabled", true);
        }
        await saveSetting("eq_preset", nextPreset);
        await saveSetting("eq_gains", nextGains);
      })
      .catch(() => {})
      .finally(() => {
        pendingAudioWrites = Math.max(0, pendingAudioWrites - 1);
      });
  }

  function persistSpeedPreset(id: SpeedId) {
    const rate = SPEED_RATES[id] ?? 1;
    if (Math.abs(rate - persistedSpeedRate) < 0.0001) return;
    persistedSpeedRate = rate;
    pendingAudioWrites += 1;
    speedWrite = speedWrite
      .then(() => saveSetting("playback_speed", rate))
      .catch(() => {})
      .finally(() => {
        pendingAudioWrites = Math.max(0, pendingAudioWrites - 1);
      });
  }

  function apply8DState(next: boolean) {
    fx8d = next;
    set8D(next);
    void saveSetting("fx8d", next).catch(() => {});
  }

  function applySpatialEnabled(next: boolean) {
    spatialEnabled = next;
    setSpatialAudio(next, spatialWidth);
    persistSpatialAudio(next);
  }

  function ensureSpatialEnabledForWidth(next: number) {
    if (next > 0 && !spatialEnabled) {
      spatialEnabled = true;
      persistSpatialAudio(true);
    }
    return spatialEnabled;
  }

  function commitSpatialWidth(value: number) {
    const next = clampSpatialWidth(value / 100);
    spatialWidth = next;
    const enabled = ensureSpatialEnabledForWidth(next);
    setSpatialAudio(enabled, next);
    if (spatialWidthTimer !== undefined) {
      clearTimeout(spatialWidthTimer);
      spatialWidthTimer = undefined;
    }
    spatialWidthPending = false;
    persistSpatialWidth(next);
  }

  function previewSpatialWidth(value: number) {
    const next = clampSpatialWidth(value / 100);
    spatialWidth = next;
    const enabled = ensureSpatialEnabledForWidth(next);
    setSpatialAudio(enabled, next);
    spatialWidthPending = true;
    if (spatialWidthTimer !== undefined) clearTimeout(spatialWidthTimer);
    spatialWidthTimer = setTimeout(() => {
      spatialWidthTimer = undefined;
      spatialWidthPending = false;
      persistSpatialWidth(next);
    }, 90);
  }

  let audioDragY = $state(0);
  let audioDragging = $state(false);
  let audioDragStartY = 0;
  let audioDragStartT = 0;
  let audioDragPointer: number | null = null;

  let queueDragFrom: number | null = null;
  let queueDragPointer: number | null = null;

  let rootEl: HTMLDivElement | undefined = $state();
  let arcSvgEl: SVGSVGElement | undefined = $state();
  let arcHitEl: SVGPathElement | undefined = $state();
  let probeEl: HTMLDivElement | undefined = $state();
  let discLayerEl: HTMLDivElement | undefined = $state();
  let labelEl: HTMLDivElement | undefined = $state();
  let videoStageEl: HTMLDivElement | undefined = $state();
  let volTrackEl: HTMLDivElement | undefined = $state();

  $effect(() => {
    if (!videoActive) {
      return;
    }
    setVideoStage(videoStageEl ?? null);
    return () => {
      setVideoStage(null);
    };
  });
  let volPointer: number | null = null;
  let lastTrackId: string | null = null;
  let lastTrack: any = null;
  let prevTrackIndex = appState.queueIndex;
  let prevTrackQueueLen = appState.queue.length;
  let pendingSkip: { id: string; dir: 1 | -1 } | null = null;
  let discAnim: Animation | null = null;
  let skipTimer: ReturnType<typeof setTimeout> | undefined;
  let ghostNonce = 0;
  interface SkipGhost {
    track: any;
    nonce: number;
    x0: number;
    y0: number;
    x1: number;
    y1: number;
  }
  let ghost: SkipGhost | null = $state(null);

  let winW = $state(typeof window !== "undefined" ? window.innerWidth : 390);
  let winH = $state(typeof window !== "undefined" ? window.innerHeight : 844);
  let insetTop = $state(0);
  let insetBottom = $state(0);
  let insetLeft = $state(0);
  let insetRight = $state(0);

  function clamp1(v: number) {
    return Math.min(1, v);
  }

  function cut(s: number, e: number): [number, number] {
    return [s + (e - s) * SHORT, e - (e - s) * SHORT];
  }

  const geo = $derived.by(() => {
    const W = winW;
    const H = winH;
    if (W > H) {
      const R = Math.round(Math.min(H * 0.74, W * 0.36) * discScale);
      const r = R + 18;
      const rt = r + 14;
      const cx = Math.round(W * 0.4 - R);
      const cy = H / 2;
      const th = Math.asin(clamp1((H / 2 - M) / r));
      const tht = Math.asin(clamp1((H / 2 - M) / rt));
      const [a0, a1] = cut(th, -th);
      const [ta0, ta1] = cut(tht, -tht);
      const panelL = cx + rt + 30;
      const ctlBottom = insetBottom + 12;
      return {
        land: true, W, H, R, r, rt, cx, cy, a0, a1, ta0, ta1,
        cx1: cx, cy1: cy, b0: a0, b1: a1, tb0: ta0, tb1: ta1, rimY: 0, yLow1: 0,
        panelL, iconsTop: 0, ctlBottom, yLeft: 0,
      };
    }
    const R = Math.max(80, Math.round(Math.min(W * 1.46, H - 270 - insetBottom * 0.5) * discScale));
    const r = R + 18;
    const rt = r + 14;
    const A0 = Math.acos(clamp1(M / r));
    const A1 = Math.acos(clamp1((W - M) / r));
    const [a0, a1] = cut(A0, A1);
    const [ta0, ta1] = cut(
      Math.acos(clamp1(M / rt)),
      Math.acos(clamp1((W - M) / rt)),
    );
    const rimY = insetTop + 96;
    const cy1 = rimY - R;
    const half = (rr: number) => Math.asin(clamp1((W / 2 - M) / rr));
    const [b0, b1] = cut(Math.PI / 2 + half(r), Math.PI / 2 - half(r));
    const [tb0, tb1] = cut(Math.PI / 2 + half(rt), Math.PI / 2 - half(rt));
    const yLeft = r * Math.sin(A0);
    const iconsTop = Math.max(0, Math.min(yLeft + 38, H - insetBottom - 212));
    return {
      land: false, W, H, R, r, rt, cx: 0, cy: 0, a0, a1, ta0, ta1,
      cx1: W / 2, cy1, b0, b1, tb0, tb1, rimY, yLow1: cy1 + r,
      panelL: 0, iconsTop, ctlBottom: insetBottom + 12, yLeft,
    };
  });

  const lyricsScale = $derived(geo.land ? prefs.lyricScale.landscape : prefs.lyricScale.portrait);

  function setLyricScale(value: number) {
    const next = Math.round(Math.min(2, Math.max(0.7, value)) * 10) / 10;
    const landscape = geo.land;
    prefs = updatePreferences((current) => ({
      ...current,
      lyricScale: landscape
        ? { ...current.lyricScale, landscape: next }
        : { ...current.lyricScale, portrait: next },
    }));
  }

  function setWordByWord(next: boolean) {
    prefs = updatePreferences((current) => ({
      ...current,
      player: { ...current.player, wordByWordLyrics: next },
    }));
    if (settingsStore.value) {
      void saveSetting("lyrics_word_by_word", next).catch(() => {});
    }
  }

  const wide = $derived(geo.land && winW >= 1200 && winW >= winH * 1.35);

  const portraitVideo = $derived(videoActive && !geo.land && !videoFullscreen);

  const videoStageRect = $derived.by(() => {
    if (geo.land) {
      const margin = 16;
      const rightEdge = geo.cx + geo.R;
      const maxWidth = Math.max(0, rightEdge - margin * 2);
      const maxHeight = Math.max(0, geo.H - margin * 2);
      const width = Math.min(maxWidth, maxHeight * (16 / 9));
      const height = width * (9 / 16);
      return {
        left: margin,
        top: (geo.H - height) / 2,
        width,
        height,
      };
    }
    const margin = 12;
    const top = insetTop + 12;
    const maxWidth = Math.max(0, geo.W - margin * 2);
    const maxHeight = Math.max(0, geo.H * 0.34);
    const width = Math.min(maxWidth, maxHeight * (16 / 9));
    const height = width * (9 / 16);
    return {
      left: (geo.W - width) / 2,
      top,
      width,
      height,
    };
  });

  const lyricsTop = $derived(portraitVideo ? videoStageRect.top + videoStageRect.height + 70 : geo.yLow1 + 26);

  let lyricsTween = $state(0);
  let lyricsRaf = 0;
  let wasLandscape = false;

  $effect(() => {
    if (geo.land && !wasLandscape) landLyrics = true;
    wasLandscape = geo.land;
  });

  $effect(() => {
    const target = showLyrics && !geo.land ? 1 : 0;
    const from = untrack(() => lyricsTween);
    cancelAnimationFrame(lyricsRaf);
    lyricsRaf = 0;
    if (from === target) return;
    const duration = reducedMotion ? 200 : 520;
    const t0 = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - t0) / duration);
      const eased = 1 - Math.pow(1 - t, 4);
      lyricsTween = from + (target - from) * eased;
      if (t < 1) lyricsRaf = requestAnimationFrame(step);
      else lyricsRaf = 0;
    };
    lyricsRaf = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(lyricsRaf);
      lyricsRaf = 0;
    };
  });

  const anim = $derived.by(() => {
    if (geo.land) {
      return { cx: geo.cx, cy: geo.cy, a0: geo.a0, a1: geo.a1, ta0: geo.ta0, ta1: geo.ta1 };
    }
    const k = lyricsTween;
    const mix = (a: number, b: number) => a + (b - a) * k;
    return {
      cx: mix(0, geo.cx1),
      cy: mix(0, geo.cy1),
      a0: mix(geo.a0, geo.b0),
      a1: mix(geo.a1, geo.b1),
      ta0: mix(geo.ta0, geo.tb0),
      ta1: mix(geo.ta1, geo.tb1),
    };
  });

  function svgArc(cx: number, cy: number, rr: number, s0: number, s1: number) {
    const x0 = cx + rr * Math.cos(s0);
    const y0 = cy + rr * Math.sin(s0);
    const x1 = cx + rr * Math.cos(s1);
    const y1 = cy + rr * Math.sin(s1);
    const large = Math.abs(s1 - s0) > Math.PI ? 1 : 0;
    const sweep = s1 > s0 ? 1 : 0;
    return `M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${rr} ${rr} 0 ${large} ${sweep} ${x1.toFixed(2)} ${y1.toFixed(2)}`;
  }

  function labelTransform(th: number, rt: number, cx: number, cy: number) {
    const x = cx + rt * Math.cos(th);
    const y = cy + rt * Math.sin(th);
    const deg = (Math.atan2(-Math.cos(th), Math.sin(th)) * 180) / Math.PI;
    return `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px) rotate(${deg.toFixed(2)}deg)`;
  }

  const trackKey = $derived(currentTrack?.id ?? "idle");
  const durMs = $derived(durationMs > 0 ? durationMs : (currentTrack?.duration_ms ?? 0));
  const shownMs = $derived(scrubbing ? scrubMs : positionMs);
  const progress = $derived(durMs > 0 ? Math.max(0, Math.min(1, shownMs / durMs)) : 0);
  const arcGeom = $derived.by(() => {
    if (portraitVideo) {
      const bottom = videoStageRect.top + videoStageRect.height + 34;
      return {
        cx: geo.W / 2,
        cy: bottom - geo.r,
        a0: geo.b0,
        a1: geo.b1,
        ta0: geo.tb0,
        ta1: geo.tb1,
        rt: geo.rt,
      };
    }
    return {
      cx: anim.cx,
      cy: anim.cy,
      a0: anim.a0,
      a1: anim.a1,
      ta0: anim.ta0,
      ta1: anim.ta1,
      rt: geo.rt,
    };
  });
  const arcTrack = $derived(svgArc(arcGeom.cx, arcGeom.cy, geo.r, arcGeom.a0, arcGeom.a1));
  const arcEndAngle = $derived(arcGeom.a0 + (arcGeom.a1 - arcGeom.a0) * progress);
  const arcFill = $derived(svgArc(arcGeom.cx, arcGeom.cy, geo.r, arcGeom.a0, arcEndAngle));
  const knobX = $derived(arcGeom.cx + geo.r * Math.cos(arcEndAngle));
  const knobY = $derived(arcGeom.cy + geo.r * Math.sin(arcEndAngle));
  const leftLabelStyle = $derived(labelTransform(arcGeom.ta0, arcGeom.rt, arcGeom.cx, arcGeom.cy));
  const rightLabelStyle = $derived(labelTransform(arcGeom.ta1, arcGeom.rt, arcGeom.cx, arcGeom.cy));
  const isLiked = $derived(currentTrack != null && likedIds.includes(currentTrack.id));
  const labelR = $derived(geo.R * LABEL_RATIO);
  const spindleVisible = $derived(Math.max(Math.abs(anim.cx), Math.abs(anim.cy)) > 32);
  const speedIndex = $derived(Math.max(0, SPEED_STOPS.findIndex((s) => s.id === fxSpeed)));
  const speedShown = $derived(speedPreview ?? speedIndex);
  const dspCaps = $derived(audioDspCapabilities());
  const fxOn = $derived(fx8d || spatialEnabled || fxSpeed !== "normal");
  const fxSummary = $derived(
    [fx8d ? "8D" : "", spatialEnabled ? "Spatial" : "", fxSpeed !== "normal" ? SPEED_STOPS[speedIndex].label : ""]
      .filter(Boolean)
      .join(" · ") || "Off"
  );
  const activeEqPreset = $derived.by(() => {
    if (eqPreset === "custom") return "custom";
    const exact = EQ_PRESETS.find((p) => p.value === eqPreset);
    if (exact && sameEqGains(exact.gains, eqGains)) return exact.value;
    const matched = EQ_PRESETS.find((p) => p.value !== "custom" && sameEqGains(p.gains, eqGains));
    return matched ? matched.value : "custom";
  });
  const eqPresetName = $derived(
    EQ_PRESETS.find((p) => p.value === activeEqPreset)?.name ?? "Custom"
  );
  const sleepOn = $derived(sleepKind !== "off");
  const sleepShort = $derived(
    sleepKind === "off" ? "Off" : sleepKind === "end" ? "End" : sleepMinutes === 60 ? "1h" : `${sleepMinutes}m`
  );
  const sleepSub = $derived(
    sleepKind === "off"
      ? "Off"
      : sleepKind === "end"
        ? "Stops after this song"
        : `${formatSleepTime(sleepRemainingMs)} left`
  );
  let lyrics = $state<Lyrics | null>(null);
  let lyricsLoading = $state(false);
  let lyricsTrackId = "";
  let lyricProvider = $state<string | undefined>(undefined);
  let lyricOffsetMs = $state(DEFAULT_LYRIC_OFFSET_MS);
  let lyricsOptionsOpen = $state(false);
  let lyricsOptions = $state<Lyrics[]>([]);
  let lyricsOptionsLoading = $state(false);
  let lyricsOptionsTrackId = "";
  let lyricsOptionsLoaded = $state(false);
  let lyricsMenuHoldTimer: ReturnType<typeof setTimeout> | undefined;
  let lyricsPressX = 0;
  let lyricsPressY = 0;
  let lyricsLongPressed = false;
  let lyricsBoxEl: HTMLDivElement | undefined = $state();
  let landLyricsEl: HTMLDivElement | undefined = $state();
  let lyricSnapshotMs = $state(untrack(() => Math.max(0, currentPlaybackMs() - lyricOffsetMs)));
  let lyricDiscontinuity = 0;
  let lyricDisplayedMs = untrack(() => lyricSnapshotMs);
  let lyricSnapshotKey = "";
  const lyricListeners = new Set<(positionMs: number) => void>();
  const lyricPlayhead: LyricPlayhead = {
    subscribe(listener) {
      lyricListeners.add(listener);
      listener(lyricDisplayedMs);
      return () => {
        lyricListeners.delete(listener);
      };
    },
  };
  const lyricClock = new LyricClock(untrack(() => lyricSnapshotMs));
  let lyricBrowse = $state(false);
  let lyricScrollSuppress = false;
  let lyricBrowseTimer: ReturnType<typeof setTimeout> | undefined;
  let lyricProgrammaticTimer: ReturnType<typeof setTimeout> | undefined;
  let lyricScrollRaf = 0;
  let lyricLastFocus = -1;
  let lyricLastKey = "";
  let lyricScrollAnimId = 0;
  let lyricRun = $state({
    active: false,
    delta: 0,
    durationMs: LYRIC_SETTLE_MS,
    focusLine: -1,
  });

  const lyricsActiveId = $derived(currentTrack?.id ?? "");
  let lyricsOffsetWrite: Promise<void> = Promise.resolve();
  let lastGlobalLyricOffset = settingsStore.value?.lyrics_offset_ms ?? 0;

  function persistTrackLyricOffset(trackId: string, offsetMs: number) {
    if (!trackId) return;
    const map = { ...(settingsStore.value?.lyrics_offsets ?? {}) };
    const value = Math.max(-10000, Math.min(10000, Math.round(offsetMs)));
    if (value === 0) delete map[trackId];
    else map[trackId] = value;
    lyricsOffsetWrite = lyricsOffsetWrite
      .then(() => saveSetting("lyrics_offsets", map))
      .catch(() => {});
  }

  $effect(() => {
    const globalOffset = settingsStore.value?.lyrics_offset_ms;
    if (typeof globalOffset !== "number" || !Number.isFinite(globalOffset)) return;
    if (globalOffset === lastGlobalLyricOffset) return;
    const delta = globalOffset - lastGlobalLyricOffset;
    lastGlobalLyricOffset = globalOffset;
    lyricOffsetMs = Math.max(-10000, Math.min(10000, lyricOffsetMs + delta));
  });

  function lyricsDurationFor(track: any) {
    if (!track) return 0;
    return (durationMs > 0 ? durationMs : (track.duration_ms ?? 0)) / 1000;
  }

  $effect(() => {
    const id = lyricsActiveId;
    return untrack(() => {
      if (id === lyricsTrackId) return;
      lyricsTrackId = id;
      lyricBrowse = false;
      lyricsOptionsOpen = false;
      lyricsOptions = [];
      lyricsOptionsTrackId = "";
      lyricsOptionsLoading = false;
      lyricsOptionsLoaded = false;
      const track = currentTrack;
      const pref = id ? getLyricsPref(id) : { offsetMs: DEFAULT_LYRIC_OFFSET_MS };
      const globalOffset = settingsStore.value?.lyrics_offset_ms ?? 0;
      const savedTrackOffset = id ? settingsStore.value?.lyrics_offsets?.[id] : undefined;
      lyricProvider = pref.provider;
      lyricOffsetMs = Math.max(
        -10000,
        Math.min(10000, (typeof savedTrackOffset === "number" ? savedTrackOffset : pref.offsetMs) + globalOffset),
      );
      const cached = id ? cachedLyrics(id, pref.provider) : undefined;
      lyrics = cached ?? null;
      lyricsLoading = false;
      if (!track) return;
      if (cached !== undefined && !(pref.provider && cached === null)) return;
      let alive = true;
      lyricsLoading = true;
      const durationSec = lyricsDurationFor(track);
      const load = pref.provider
        ? fetchLyrics(track, durationSec, pref.provider).then((result) =>
            result ?? fetchLyrics(track, durationSec),
          )
        : fetchLyrics(track, durationSec);
      load
        .then((result) => {
          if (!alive) return;
          lyrics = result;
          lyricProvider = result?.provider ?? pref.provider;
          lyricsLoading = false;
        })
        .catch(() => {
          if (alive) lyricsLoading = false;
        });
      return () => {
        alive = false;
      };
    });
  });

  const nextPrefetchTrack = $derived.by(() => {
    if (!lyricsActiveId || queue.length === 0) return null;
    if (repeatMode === "one") return null;
    let idx = queueIndex >= 0 ? queueIndex + 1 : 0;
    if (idx >= queue.length) idx = repeatMode === "all" ? 0 : -1;
    if (idx < 0) return null;
    const track = queue[idx];
    if (!track || track.id === lyricsActiveId) return null;
    return track;
  });

  $effect(() => {
    const nextTrack = nextPrefetchTrack;
    if (!nextTrack) return;
    untrack(() => {
      prefetchLyrics(nextTrack, (nextTrack.duration_ms ?? 0) / 1000);
    });
  });

  async function openLyricsOptions() {
    const track = currentTrack;
    if (!track) return;
    showQueue = false;
    showEffects = false;
    showEqualizer = false;
    sleepOpen = false;
    audioDragY = 0;
    audioDragging = false;
    lyricsOptionsOpen = true;
    if (lyricsOptionsTrackId === track.id && (lyricsOptions.length > 0 || lyricsOptionsLoading)) {
      return;
    }
    lyricsOptionsTrackId = track.id;
    lyricsOptions = [];
    lyricsOptionsLoading = true;
    lyricsOptionsLoaded = false;
    const result = await fetchLyricsOptions(track, lyricsDurationFor(track), (partial) => {
      if (lyricsOptionsTrackId !== track.id) return;
      lyricsOptions = partial;
    });
    if (lyricsOptionsTrackId !== track.id) return;
    lyricsOptions = result;
    lyricsOptionsLoaded = true;
    lyricsOptionsLoading = false;
  }

  async function applyLyricsProvider(provider: string | null, preloaded?: Lyrics | null) {
    const track = currentTrack;
    if (!track) return;
    setLyricsPref(track.id, { provider });
    lyricProvider = provider ?? undefined;
    if (!provider) {
      lyricsLoading = true;
      const result = await fetchLyrics(track, lyricsDurationFor(track), undefined, true);
      if (currentTrack?.id !== track.id) return;
      storeLyrics(track.id, result);
      lyrics = result;
      lyricProvider = result?.provider;
      lyricsLoading = false;
      lyricLastFocus = -1;
      if (result) requestAnimationFrame(() => scrollToActiveLyric(false));
      return;
    }
    let result = preloaded ?? cachedLyrics(track.id, provider) ?? null;
    if (!result) {
      lyricsLoading = true;
      result = await fetchLyrics(track, lyricsDurationFor(track), provider);
      if (currentTrack?.id !== track.id) return;
      lyricsLoading = false;
    }
    if (result) {
      storeLyrics(track.id, result, provider);
      lyrics = result;
      lyricProvider = provider;
      lyricLastFocus = -1;
      requestAnimationFrame(() => scrollToActiveLyric(false));
    }
  }

  function nudgeLyricOffset(deltaMs: number) {
    if (!currentTrack) return;
    const globalOffset = settingsStore.value?.lyrics_offset_ms ?? 0;
    lyricOffsetMs = Math.max(-10000, Math.min(10000, lyricOffsetMs + deltaMs));
    const localOffset = Math.max(-10000, Math.min(10000, lyricOffsetMs - globalOffset));
    setLyricsOffset(currentTrack.id, localOffset);
    persistTrackLyricOffset(currentTrack.id, localOffset);
    lyricLastFocus = -1;
    if (showLyrics || geo.land) {
      requestAnimationFrame(() => scrollToActiveLyric(true));
    }
  }

  function resetLyricOffset() {
    if (!currentTrack) return;
    const globalOffset = settingsStore.value?.lyrics_offset_ms ?? 0;
    lyricOffsetMs = Math.max(-10000, Math.min(10000, DEFAULT_LYRIC_OFFSET_MS + globalOffset));
    setLyricsOffset(currentTrack.id, DEFAULT_LYRIC_OFFSET_MS);
    persistTrackLyricOffset(currentTrack.id, DEFAULT_LYRIC_OFFSET_MS);
    lyricLastFocus = -1;
    if (showLyrics || geo.land) {
      requestAnimationFrame(() => scrollToActiveLyric(true));
    }
  }

  function formatLyricOffset(ms: number) {
    const value = ms / 1000;
    if (Math.abs(value) < 0.001) return "0.00s";
    return `${value > 0 ? "+" : "−"}${Math.abs(value).toFixed(2)}s`;
  }

  let closeDragPointer: number | null = null;
  let closeDragStartX = 0;
  let closeDragStartY = 0;
  let closeDragLastY = 0;
  let closeDragActive = false;
  let closeDragCandidate = false;
  let suppressGrabberClickUntil = 0;

  function canStartCloseDrag(target: EventTarget | null) {
    if (!(target instanceof Element)) return true;
    if (target.closest(".grabber-btn")) return true;
    if (target.closest("button, a, input, textarea, select, [role='slider'], svg, .video-stage, .lyrics-inline, .land-lyrics, .queue-panel, .queue-list, .lyrics-options-panel, .overlay-panel, .audio-stack, .land-bottom, .icons-col, .ctl-wrap, .info, .vol-rail, .land-top")) {
      return false;
    }
    if (geo.land && !target.closest(".disc-layer, .player-view, .land-panel")) return false;
    return true;
  }

  function onCloseDragDown(e: PointerEvent) {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (!canStartCloseDrag(e.target)) return;
    closeDragPointer = e.pointerId;
    closeDragStartX = e.clientX;
    closeDragStartY = e.clientY;
    closeDragLastY = e.clientY;
    closeDragActive = false;
    closeDragCandidate = true;
  }

  function onCloseDragMove(e: PointerEvent) {
    if (!closeDragCandidate || e.pointerId !== closeDragPointer) return;
    const dx = e.clientX - closeDragStartX;
    const dy = e.clientY - closeDragStartY;
    if (!closeDragActive) {
      if (dy > 8 && Math.abs(dx) < 24 && dy > Math.abs(dx) * 1.15) {
        closeDragActive = true;
        closeDragLastY = closeDragStartY;
        (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
        beginPlayerDrag();
      } else if (Math.abs(dx) > 24 || dy < -12) {
        closeDragCandidate = false;
        closeDragPointer = null;
      }
    }
    if (closeDragActive) {
      closeDragLastY = e.clientY;
      movePlayerDrag(dy);
    }
  }

  function finishCloseDrag(e: PointerEvent) {
    if (e.pointerId !== closeDragPointer) return;
    closeDragPointer = null;
    closeDragCandidate = false;
    if (!closeDragActive) return;
    closeDragActive = false;
    suppressGrabberClickUntil = performance.now() + 450;
    const dy = Math.max(0, e.clientY - closeDragStartY || closeDragLastY - closeDragStartY);
    endPlayerDrag(dy);
  }

  function onGrabberClick(e: MouseEvent) {
    if (performance.now() < suppressGrabberClickUntil) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    onClose();
  }

  function onCloseDragCancel(e: PointerEvent) {
    if (e.pointerId !== closeDragPointer) return;
    closeDragPointer = null;
    closeDragCandidate = false;
    if (closeDragActive) {
      closeDragActive = false;
      cancelPlayerDrag();
    }
  }

  function onLyricsPointerDown(e: PointerEvent) {
    if (e.button !== undefined && e.button !== 0) return;
    lyricsLongPressed = false;
    lyricsPressX = e.clientX;
    lyricsPressY = e.clientY;
    if (lyricsMenuHoldTimer) clearTimeout(lyricsMenuHoldTimer);
    lyricsMenuHoldTimer = setTimeout(() => {
      lyricsMenuHoldTimer = undefined;
      lyricsLongPressed = true;
      void openLyricsOptions();
    }, 520);
  }

  function onLyricsPointerMove(e: PointerEvent) {
    if (!lyricsMenuHoldTimer) return;
    if (Math.abs(e.clientX - lyricsPressX) + Math.abs(e.clientY - lyricsPressY) > 16) {
      clearTimeout(lyricsMenuHoldTimer);
      lyricsMenuHoldTimer = undefined;
    }
  }

  function onLyricsPointerEnd() {
    if (lyricsMenuHoldTimer) {
      clearTimeout(lyricsMenuHoldTimer);
      lyricsMenuHoldTimer = undefined;
    }
  }

  function onLyricsContextMenu(e: MouseEvent) {
    e.preventDefault();
    if (lyricsMenuHoldTimer) {
      clearTimeout(lyricsMenuHoldTimer);
      lyricsMenuHoldTimer = undefined;
    }
    lyricsLongPressed = true;
    void openLyricsOptions();
  }

  function onLyricsClick(e: MouseEvent) {
    if (lyricsLongPressed) {
      lyricsLongPressed = false;
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    toggleOverlay("lyrics");
  }

  const wordByWord = $derived(
    typeof settingsStore.value?.lyrics_word_by_word === "boolean"
      ? settingsStore.value.lyrics_word_by_word
      : playerPrefs.wordByWordLyrics === true,
  );
  const lyricsSynced = $derived(
    !!lyrics?.synced && settingsStore.value?.synced_lyrics !== false,
  );
  const lyricWaiting = $derived(lyricsLoading && !lyrics);
  const lyricsBlurOn = $derived(settingsStore.value?.lyrics_blur !== false);
  const reduceDynamicBlur = $derived(settingsStore.value?.reduce_dynamic_blur === true);
  const lyricGlowOn = $derived(!reducedMotion && !reduceDynamicBlur && lyricsBlurOn);
  const lyricRows = $derived.by<LyricRow[]>(() =>
    buildLyricRows(
      lyrics,
      durMs / 1000,
      settingsStore.value?.background_vocals !== false,
      wordByWord,
    ),
  );

  const lyricPosMs = $derived(Math.max(0, lyricSnapshotMs));
  const lyricRowShapes = $derived.by<ActiveRowShape[]>(() =>
    lyricRows.map((row) => ({
      t: row.t,
      motionEndMs: row.motion?.endMs ?? (row.t != null ? row.t * 1000 : 0),
      isGap: !row.text,
      hasKnownEnd: row.knownEnd === true,
      backgroundKnownEnd: row.background?.some((group) => group.hasKnownEnd) ?? false,
    })),
  );
  const lyricActiveRows = $derived.by(() =>
    lyricsSynced ? activeRowIndices(lyricRowShapes, lyricPosMs) : [],
  );
  const lyricActiveSet = $derived(new Set(lyricActiveRows));
  const scrollLine = $derived(lyricActiveRows.length ? lyricActiveRows[0] : -1);
  const lyricLeadLine = $derived.by(() => {
    if (!lyricsSynced || lyricRowShapes.length === 0) return -1;
    const lead = scrollLeadMs(lyricRowShapes, lyricPosMs);
    const rows = activeRowIndices(lyricRowShapes, lyricPosMs + lead);
    return rows.length ? rows[0] : -1;
  });
  const focusLine = $derived(lyricLeadLine >= 0 ? lyricLeadLine : scrollLine);

  function lyricStateKey(positionMs: number) {
    const activeRows = lyricsSynced ? activeRowIndices(lyricRowShapes, positionMs) : [];
    const scroll = activeRows.length ? activeRows[0] : -1;
    let focus = scroll;
    if (lyricsSynced && lyricRowShapes.length > 0) {
      const lead = scrollLeadMs(lyricRowShapes, positionMs);
      const rows = activeRowIndices(lyricRowShapes, positionMs + lead);
      if (rows.length) focus = rows[0];
    }
    return `${activeRows.join(",")}|${scroll}|${focus}`;
  }

  function lyricPublish(positionMs: number) {
    lyricDisplayedMs = positionMs;
    for (const listener of lyricListeners) listener(positionMs);
  }

  function applyLyricDisplay(positionMs: number, force = false) {
    lyricPublish(positionMs);
    const key = lyricStateKey(positionMs);
    if (!force && key === lyricSnapshotKey) return;
    lyricSnapshotKey = key;
    lyricSnapshotMs = positionMs;
  }

  function lyricTimelineMs(rawMs: number) {
    return Math.max(0, rawMs - lyricOffsetMs);
  }

  function lyricReading(rawMs: number, nowMs: number) {
    return {
      positionMs: lyricTimelineMs(rawMs),
      sampledAtMs: nowMs,
      discontinuity: lyricDiscontinuity,
      isPlaying,
    };
  }

  function syncLyricClock(rawMs = currentPlaybackMs()) {
    const now = performance.now();
    applyLyricDisplay(lyricClock.frame(now, lyricReading(rawMs, now)));
  }

  function resetLyricClock(rawMs = currentPlaybackMs()) {
    lyricDiscontinuity += 1;
    const now = performance.now();
    applyLyricDisplay(lyricClock.frame(now, lyricReading(rawMs, now)), true);
  }

  let lyricTrackKey = untrack(() => lyricsActiveId);
  let lyricOffsetSeen = untrack(() => lyricOffsetMs);

  $effect(() => {
    const id = lyricsActiveId;
    if (id === lyricTrackKey) return;
    lyricTrackKey = id;
    untrack(() => resetLyricClock(0));
  });

  $effect(() => {
    const offset = lyricOffsetMs;
    if (offset === lyricOffsetSeen) return;
    lyricOffsetSeen = offset;
    untrack(() => resetLyricClock(currentPlaybackMs()));
  });

  $effect(() => {
    lyricRowShapes;
    lyricsSynced;
    untrack(() => applyLyricDisplay(lyricDisplayedMs, true));
  });

  $effect(() => {
    const active = visible && (showLyrics || geo.land) && !!currentTrack;
    const playing = isPlaying;
    if (!active || playing) return;
    untrack(() => syncLyricClock(currentPlaybackMs()));
  });

  $effect(() => {
    const enabled = visible && (showLyrics || geo.land) && !!currentTrack && isPlaying;
    if (!enabled) return;
    lyricClock.restart();
    let raf = 0;
    let lastTick = 0;
    const tick = (ts: number) => {
      raf = requestAnimationFrame(tick);
      if (reducedMotion && ts - lastTick < 50) return;
      lastTick = ts;
      const rawMs = currentPlaybackMs();
      const now = performance.now();
      applyLyricDisplay(lyricClock.frame(now, lyricReading(rawMs, now)));
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  });

  function lyricRowAlpha(index: number, active: boolean) {
    if (!lyricsSynced) return 0.95;
    if (active) return 1;
    if (lyricBrowse) return BROWSING_ALPHA;
    const offset = scrollLine < 0 ? 0 : index - scrollLine;
    return falloffAlpha(Math.abs(offset), !geo.land);
  }

  function lyricRowBlur(index: number, active: boolean) {
    if (!lyricsSynced || reduceDynamicBlur || !lyricsBlurOn || lyricBrowse || active) return 0;
    const offset = scrollLine < 0 ? 0 : index - scrollLine;
    return falloffBlur(Math.abs(offset));
  }

  function lyricRowClock(index: number, row: LyricRow) {
    if (!lyricsSynced) return 0;
    const pos = lyricPosMs;
    const window = rowPhaseWindow(row, row.text ? 0 : gapUntil(lyricRows, index, durMs));
    if (pos < window.startMs) return window.startMs - 1;
    if (pos > window.endMs) return window.endMs + 1;
    return pos;
  }

  function lyricStaggerStep(index: number) {
    if (!lyricRun.active) return 0;
    const behind = lyricRun.delta >= 0 ? index - lyricRun.focusLine : lyricRun.focusLine - index;
    return Math.max(0, Math.min(STAGGER_STEPS, behind));
  }

  function resetLyricStagger(container: HTMLElement | undefined) {
    if (!container) return;
    for (let step = 0; step <= STAGGER_STEPS; step += 1) {
      container.style.setProperty(`--lyric-stagger-${step}`, "0px");
    }
  }

  function applyLyricStagger(container: HTMLElement, delta: number, durationMs: number, elapsed: number) {
    if (durationMs <= 0) {
      resetLyricStagger(container);
      return;
    }
    const e1 = lyricEase(Math.max(0, Math.min(1, elapsed / durationMs)));
    for (let step = 0; step <= STAGGER_STEPS; step += 1) {
      const delay = step * STAGGER_FRACTION * durationMs;
      const e2 = lyricEase(Math.max(0, Math.min(1, (elapsed - delay) / durationMs)));
      container.style.setProperty(`--lyric-stagger-${step}`, `${delta * (e1 - e2)}px`);
    }
  }

  function lyricContainer() {
    return geo.land ? landLyricsEl : lyricsBoxEl;
  }

  function offsetWithin(el: HTMLElement, ancestor: HTMLElement) {
    let top = 0;
    let node: HTMLElement | null = el;
    while (node && node !== ancestor) {
      top += node.offsetTop;
      node = node.offsetParent as HTMLElement | null;
    }
    return node === ancestor ? top : el.getBoundingClientRect().top - ancestor.getBoundingClientRect().top + ancestor.scrollTop;
  }

  function cancelLyricScrollAnimation(container: HTMLElement | undefined = lyricContainer()) {
    lyricScrollAnimId += 1;
    cancelAnimationFrame(lyricScrollRaf);
    lyricScrollRaf = 0;
    lyricRun.active = false;
    resetLyricStagger(container);
  }

  function animateLyricScroll(container: HTMLElement, target: number, durationMs: number) {
    cancelLyricScrollAnimation(container);
    if (lyricProgrammaticTimer) clearTimeout(lyricProgrammaticTimer);
    const from = container.scrollTop;
    const delta = target - from;
    if (Math.abs(delta) < 1) return;
    const id = lyricScrollAnimId;
    const startedAt = performance.now();
    // The list lands on the LYRIC_EASING curve over `durationMs`; the rows keep
    // catching up for the stagger tail after that (BitChord ScrollRun.spanMs).
    const spanMs = durationMs * (1 + STAGGER_FRACTION * STAGGER_STEPS);
    lyricScrollSuppress = true;
    lyricRun.active = true;
    lyricRun.delta = delta;
    lyricRun.durationMs = durationMs;
    lyricRun.focusLine = focusLine;
    let landed = false;
    const step = (ts: number) => {
      if (id !== lyricScrollAnimId) return;
      const elapsed = ts - startedAt;
      if (!landed) {
        const t = Math.max(0, Math.min(1, elapsed / durationMs));
        container.scrollTop = from + delta * lyricEase(t);
        if (t >= 1) landed = true;
      }
      applyLyricStagger(container, delta, durationMs, Math.min(elapsed, spanMs));
      if (elapsed < spanMs) {
        lyricScrollRaf = requestAnimationFrame(step);
        return;
      }
      lyricRun.active = false;
      resetLyricStagger(container);
      lyricScrollRaf = 0;
      lyricProgrammaticTimer = setTimeout(() => {
        lyricScrollSuppress = false;
      }, 80);
    };
    lyricScrollRaf = requestAnimationFrame(step);
  }

  function scrollToActiveLyric(smooth = true, attempt = 0) {
    if (!visible) return;
    const idx = focusLine;
    const container = lyricContainer();
    if (idx < 0 || !container) return;
    const box = container.getBoundingClientRect();
    if (box.width <= 0 || box.height <= 0 || container.clientHeight <= 0) {
      if (attempt < 20) {
        cancelAnimationFrame(lyricScrollRaf);
        lyricScrollRaf = requestAnimationFrame(() => scrollToActiveLyric(smooth, attempt + 1));
      }
      return;
    }
    const el = container.querySelector(`[data-lyric-row="${idx}"]`) as HTMLElement | null;
    if (!el) return;
    const rowH = el.offsetHeight;
    if (rowH <= 0) {
      if (attempt < 20) {
        cancelAnimationFrame(lyricScrollRaf);
        lyricScrollRaf = requestAnimationFrame(() => scrollToActiveLyric(smooth, attempt + 1));
      }
      return;
    }
    const rowTop = offsetWithin(el, container);
    const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
    const centered = lyricsSynced;
    const rawTarget = centered
      ? rowTop - container.clientHeight * 0.5 + rowH / 2
      : rowTop - 30;
    const target = Math.max(0, Math.min(maxScroll, rawTarget));
    if (!smooth || reducedMotion) {
      cancelLyricScrollAnimation(container);
      if (lyricProgrammaticTimer) clearTimeout(lyricProgrammaticTimer);
      lyricScrollSuppress = true;
      container.scrollTop = target;
      lyricProgrammaticTimer = setTimeout(() => {
        lyricScrollSuppress = false;
      }, 80);
      return;
    }
    const duration = lyricsSynced
      ? Math.max(SCROLL_LEAD_MIN_MS, scrollLeadMs(lyricRowShapes, lyricPosMs))
      : LYRIC_SETTLE_MS;
    animateLyricScroll(container, target, duration);
  }

  function lyricFocusVisible() {
    const container = lyricContainer();
    const idx = focusLine;
    if (!container || idx < 0) return false;
    const el = container.querySelector(`[data-lyric-row="${idx}"]`) as HTMLElement | null;
    if (!el) return false;
    const box = container.getBoundingClientRect();
    const row = el.getBoundingClientRect();
    return row.bottom > box.top && row.top < box.bottom;
  }

  function clearLyricBrowse() {
    lyricBrowse = false;
    if (lyricBrowseTimer) {
      clearTimeout(lyricBrowseTimer);
      lyricBrowseTimer = undefined;
    }
  }

  function scheduleLyricBrowseResume() {
    if (lyricBrowseTimer) clearTimeout(lyricBrowseTimer);
    lyricBrowseTimer = undefined;
    if (!lyricBrowse || !isPlaying) return;
    const delay = lyricFocusVisible() ? 600 : 5000;
    lyricBrowseTimer = setTimeout(() => {
      lyricBrowseTimer = undefined;
      if (!lyricBrowse) return;
      lyricBrowse = false;
      scrollToActiveLyric(true);
    }, delay);
  }

  function markLyricBrowse() {
    if (lyricScrollSuppress || !lyricsSynced) return;
    lyricBrowse = true;
    scheduleLyricBrowseResume();
  }

  function seekLyric(seconds: number | null) {
    if (seconds == null) return;
    clearLyricBrowse();
    const targetMs = Math.max(0, seconds * 1000);
    seekToMs(targetMs);
    resetLyricClock(targetMs);
    lyricLastFocus = -1;
    requestAnimationFrame(() => scrollToActiveLyric(true));
  }

  $effect(() => {
    if (lyricBrowse && isPlaying) scheduleLyricBrowseResume();
  });

  $effect(() => {
    const shown = visible;
    if (!shown) return;
    clearLyricBrowse();
    lyricLastKey = "";
    requestAnimationFrame(() => scrollToActiveLyric(false));
  });

  $effect(() => {
    const idx = focusLine;
    if (!visible) return;
    if (!(showLyrics || geo.land)) return;
    if (idx < 0) return;
    const key = `${lyricsActiveId}:${geo.land ? "l" : "p"}:${showLyrics ? "open" : "closed"}:${lyricRows.length}:${visible ? "v" : "h"}`;
    const first = key !== lyricLastKey;
    if (idx === lyricLastFocus && !first) return;
    lyricLastKey = key;
    lyricLastFocus = idx;
    if (lyricBrowse) return;
    if (first) requestAnimationFrame(() => scrollToActiveLyric(false));
    else scrollToActiveLyric(true);
  });

  $effect(() => {
    return () => {
      if (lyricBrowseTimer) clearTimeout(lyricBrowseTimer);
      if (lyricProgrammaticTimer) clearTimeout(lyricProgrammaticTimer);
      cancelLyricScrollAnimation();
      if (lyricsMenuHoldTimer) clearTimeout(lyricsMenuHoldTimer);
      setVideoPlaybackMode(false);
    };
  });

  $effect(() => {
    const trackId = currentTrack?.id ?? null;
    if (trackId === videoTrackEpoch) return;
    videoTrackEpoch = trackId;
    const hasVideo = untrack(() => Boolean(trackId && isVideoTrack(currentTrack) && hasDownloadedVideo(currentTrack)));
    if (hasVideo) return;
    showVideo = false;
    setVideoPlaybackMode(false);
  });

  $effect(() => {
    const trackId = currentTrack?.id;
    const downloaded = trackId ? hasDownloadedVideo(currentTrack) : false;
    if (downloaded) return;
    untrack(() => {
      if (!showVideo) return;
      showVideo = false;
      setVideoPlaybackMode(false);
    });
  });
  const anyOverlay = $derived(showEffects || showEqualizer);

  $effect(() => {
    const root = rootEl;
    const probe = probeEl;
    const shown = visible;
    let raf = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const update = () => {
      const w = root?.clientWidth || window.innerWidth;
      const h = root?.clientHeight || window.innerHeight;
      if (Number.isFinite(w) && w > 0) winW = w;
      if (Number.isFinite(h) && h > 0) winH = h;
      if (probe) {
        const cs = getComputedStyle(probe);
        insetTop = parseFloat(cs.paddingTop) || 0;
        insetBottom = parseFloat(cs.paddingBottom) || 0;
        insetLeft = parseFloat(cs.paddingLeft) || 0;
        insetRight = parseFloat(cs.paddingRight) || 0;
      }
    };
    const schedule = () => {
      update();
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(update);
      if (timer !== undefined) clearTimeout(timer);
      timer = setTimeout(update, 260);
    };

    update();
    if (shown) schedule();
    const initial = requestAnimationFrame(update);
    let observer: ResizeObserver | undefined;
    if (root && typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(schedule);
      observer.observe(root);
    }
    const viewport = window.visualViewport;
    const orientation = window.screen?.orientation;
    window.addEventListener("resize", schedule);
    window.addEventListener("orientationchange", schedule);
    viewport?.addEventListener("resize", schedule);
    orientation?.addEventListener?.("change", schedule);
    return () => {
      cancelAnimationFrame(initial);
      cancelAnimationFrame(raf);
      if (timer !== undefined) clearTimeout(timer);
      observer?.disconnect();
      window.removeEventListener("resize", schedule);
      window.removeEventListener("orientationchange", schedule);
      viewport?.removeEventListener("resize", schedule);
      orientation?.removeEventListener?.("change", schedule);
    };
  });

function sameStringList(a: string[], b: string[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function sameTrackList(a: DivineTrack[], b: DivineTrack[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    const left = a[i];
    const right = b[i];
    if (left === right) continue;
    if (!left || !right) return false;
    if (
      left.id !== right.id ||
      left.title !== right.title ||
      left.artist !== right.artist ||
      left.album !== right.album ||
      left.duration_ms !== right.duration_ms ||
      left.thumbnail !== right.thumbnail ||
      left.color !== right.color ||
      left.source !== right.source ||
      left.stream_url !== right.stream_url
    ) {
      return false;
    }
  }
  return true;
}

  $effect(() => {
    const sync = () => {
      untrack(() => {
        if (appState.currentTrack !== currentTrack) {
          currentTrack = appState.currentTrack;
          durationMs = currentTrack?.duration_ms ?? 0;
        }
        if (appState.isPlaying !== isPlaying) isPlaying = appState.isPlaying;
        if (appState.volume !== volume) volume = appState.volume;
        if (!scrubbing) {
          if (appState.positionMs !== positionMs) positionMs = appState.positionMs ?? 0;
          const trackDur = currentTrack?.duration_ms ?? 0;
          const nextDur = appState.durationMs > 0 ? appState.durationMs : trackDur;
          if (nextDur !== durationMs) durationMs = nextDur;
        }
        if (!sameTrackList(queue, appState.queue)) queue = appState.queue.slice();
        if (!sameTrackList(recentTracks, appState.recentTracks)) recentTracks = appState.recentTracks.slice();
        if (queueIndex !== appState.queueIndex) queueIndex = appState.queueIndex;
        if (queueSource !== appState.queueSource) queueSource = appState.queueSource;
        if (shuffleOn !== appState.shuffle) shuffleOn = appState.shuffle;
        if (repeatMode !== appState.repeat) repeatMode = appState.repeat;
        if (!sameStringList(likedIds, appState.likedTrackIds)) likedIds = appState.likedTrackIds.slice();
        if (appState.fx8d !== fx8d) fx8d = appState.fx8d;
        if (appState.speed !== fxSpeed) fxSpeed = appState.speed;
      });
    };
    const off = onStateChange(sync);
    sync();
    return off;
  });

  function startSkipTransition(from: any, _dir: 1 | -1) {
    if (reducedMotion || !discLayerEl || !from) return;
    const cx = anim.cx;
    const cy = anim.cy;
    const margin = 24;
    const offX = -geo.R - margin;
    const offY = -geo.R - margin;
    let x1: number;
    let y1: number;
    let inX: number;
    let inY: number;
    if (geo.land) {
      x1 = offX;
      y1 = cy;
      inX = offX;
      inY = cy;
    } else if (showLyrics) {
      x1 = cx;
      y1 = offY;
      inX = cx;
      inY = offY;
    } else {
      x1 = offX;
      y1 = offY;
      inX = offX;
      inY = offY;
    }

    discAnim?.cancel();
    discAnim = null;
    const incoming = discLayerEl.animate(
      [
        { opacity: 0, transform: `translate(${inX}px, ${inY}px)` },
        { opacity: 1, transform: `translate(${cx}px, ${cy}px)` },
      ],
      {
        duration: SKIP_ENTER_DURATION,
        delay: SKIP_EXIT_DURATION,
        easing: "cubic-bezier(0.16, 1, 0.3, 1)",
        fill: "both",
      },
    );
    discAnim = incoming;
    incoming.onfinish = () => {
      if (discAnim === incoming) {
        discAnim = null;
        incoming.cancel();
      }
    };

    ghostNonce += 1;
    ghost = { track: from, nonce: ghostNonce, x0: cx, y0: cy, x1, y1 };
    if (skipTimer) clearTimeout(skipTimer);
    skipTimer = setTimeout(() => {
      skipTimer = undefined;
      ghost = null;
    }, SKIP_EXIT_DURATION + 30);
  }

  function ghostMotion(node: HTMLElement, g: SkipGhost) {
    const animation = node.animate(
      [
        { opacity: 1, transform: `translate(${g.x0}px, ${g.y0}px)` },
        { opacity: 0, transform: `translate(${g.x1}px, ${g.y1}px)` },
      ],
      {
        duration: SKIP_EXIT_DURATION,
        easing: "cubic-bezier(0.4, 0, 0.2, 1)",
        fill: "both",
      },
    );
    return {
      destroy() {
        animation.cancel();
      },
    };
  }

  function resolveSkipDir(nextId: string): 1 | -1 {
    if (pendingSkip && pendingSkip.id === nextId) {
      const dir = pendingSkip.dir;
      pendingSkip = null;
      return dir;
    }
    pendingSkip = null;
    const idx = queueIndex;
    const prev = prevTrackIndex;
    const prevLen = prevTrackQueueLen;
    if (idx >= 0 && prev >= 0 && idx !== prev) {
      if (idx === prev + 1) return 1;
      if (idx === prev - 1) return -1;
      if (prev === prevLen - 1 && idx === 0) return 1;
      if (prev === 0 && idx === prevLen - 1) return -1;
      return idx > prev ? 1 : -1;
    }
    return 1;
  }

  $effect(() => {
    const t = currentTrack;
    const id = t?.id ?? null;
    if (id !== lastTrackId) {
      const prevTrack = lastTrack;
      const prevId = lastTrackId;
      if (prevId !== null && sleepKind === "end") {
        const sleepSettings = settingsStore.value;
        if (sleepSettings?.sleep_timer_fade) {
          void fadeOutAndPause((sleepSettings.sleep_timer_fade_seconds ?? 5) * 1000);
        } else {
          stopPlaybackNow();
        }
        stopSleepTimer();
      }
      lastTrackId = id;
      lastTrack = t ?? null;
      durationMs = t?.duration_ms ?? 0;
      positionMs = 0;
      scrubbing = false;
      scrubMs = 0;
      if (prevId !== null && id !== null) {
        const dir = untrack(() => resolveSkipDir(String(id)));
        untrack(() => startSkipTransition(prevTrack, dir));
      } else {
        pendingSkip = null;
      }
      prevTrackIndex = untrack(() => queueIndex);
      prevTrackQueueLen = untrack(() => queue.length);
    }
  });

  $effect(() => {
    if (reducedMotion) {
      discAnim?.cancel();
      discAnim = null;
      if (skipTimer) {
        clearTimeout(skipTimer);
        skipTimer = undefined;
      }
      ghost = null;
    }
  });

  $effect(() => {
    return () => {
      if (skipTimer) clearTimeout(skipTimer);
      skipTimer = undefined;
      discAnim?.cancel();
      discAnim = null;
    };
  });

  $effect(() => {
    return () => {
      if (sleepInterval) clearInterval(sleepInterval);
    };
  });

  // --- Scrobbling: now-playing on start, scrobble once the delay threshold is met ---
  $effect(() => {
    const track = currentTrack;
    const id = track?.id ?? "";
    if (scrobbledTrackId && scrobbledTrackId !== id) scrobbledTrackId = "";
    if (!isPlaying && nowPlayingTrackId === id) nowPlayingTrackId = "";
    if (nowPlayingTrackId && nowPlayingTrackId !== id) nowPlayingTrackId = "";
  });

  $effect(() => {
    const track = currentTrack;
    const playing = isPlaying;
    const s = settingsStore.value;
    if (!track || !playing || !s) return;
    const id = String(track.id || "");
    if (!id || nowPlayingTrackId === id) return;
    if (!s.lastfm_enabled && !s.listenbrainz_enabled && !s.resonance_enabled) return;
    nowPlayingTrackId = id;
    const durationSec = untrack(() => ((track.duration_ms ?? 0) || durationMs) / 1000);
    const positionSec = untrack(() => Math.max(0, positionMs / 1000));
    void scrobbleNowPlaying({
      artist: track.artist || "",
      title: track.title || "",
      album: track.album || "",
      duration_sec: durationSec || null,
      position_sec: positionSec,
    }).catch(() => {});
  });

  $effect(() => {
    const track = currentTrack;
    const playing = isPlaying;
    const s = settingsStore.value;
    if (!track || !playing || !s) return;
    const id = String(track.id || "");
    if (!id || scrobbledTrackId === id) return;
    if (!s.lastfm_enabled && !s.listenbrainz_enabled && !s.resonance_enabled) return;
    const durationSec = ((track.duration_ms ?? 0) || durationMs) / 1000;
    if (!(durationSec > 0)) return;
    const minDuration = Number(s.scrobble_min_duration_sec);
    if (durationSec < (Number.isFinite(minDuration) ? minDuration : 30)) return;
    const pos = Math.max(0, positionMs / 1000);
    const pct = Number(s.scrobble_delay_percent);
    const maxSec = Number(s.scrobble_delay_seconds);
    const share = durationSec * (Number.isFinite(pct) ? Math.max(0, Math.min(1, pct)) : 0.5);
    const due = Number.isFinite(maxSec) && maxSec > 0 ? Math.min(share, maxSec) : share;
    if (pos < due) return;
    scrobbledTrackId = id;
    const playedAt = Math.floor(Date.now() / 1000 - pos);
    void scrobbleTrack({
      artist: track.artist || "",
      title: track.title || "",
      album: track.album || "",
      duration_sec: durationSec,
      position_sec: pos,
      played_at: playedAt,
    }).catch(() => {});
  });

  // --- Vinyl label rotation: 3 RPM while playing, short coast on pause ---
  let rotAngle = 0;
  let spinning = false;
  let rafId = 0;
  let coastRaf = 0;
  let spinStartTimer: ReturnType<typeof setTimeout> | undefined;
  let lastTs = 0;

  $effect(() => {
    const onVisibility = () => {
      foreground = !document.hidden;
    };
    onVisibility();
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  });

  $effect(() => {
    const off = onPlayerSettled((value) => {
      playerSettled = value;
    });
    playerSettled = isPlayerSettled();
    return off;
  });

  function applyRot() {
    if (labelEl) labelEl.style.transform = `rotate(${rotAngle}deg)`;
  }

  function startSpin() {
    if (spinning) return;
    spinning = true;
    cancelAnimationFrame(rafId);
    cancelAnimationFrame(coastRaf);
    rotAngle = ((rotAngle % 360) + 360) % 360;
    applyRot();
    lastTs = performance.now();
    const tick = (now: number) => {
      if (!spinning) return;
      const dt = Math.min(64, now - lastTs);
      lastTs = now;
      rotAngle += (360 / (60000 / RPM)) * dt;
      applyRot();
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
  }

  function stopSpin(coast: boolean) {
    if (!spinning) return;
    spinning = false;
    cancelAnimationFrame(rafId);
    if (coast && !reducedMotion) {
      const from = ((rotAngle % 360) + 360) % 360;
      rotAngle = from;
      const to = from + 10;
      const t0 = performance.now();
      const dur = 1400;
      const step = (now: number) => {
        const k = Math.min(1, (now - t0) / dur);
        const e = 1 - Math.pow(1 - k, 3);
        rotAngle = from + (to - from) * e;
        applyRot();
        if (k < 1) coastRaf = requestAnimationFrame(step);
      };
      coastRaf = requestAnimationFrame(step);
    } else {
      rotAngle = ((rotAngle % 360) + 360) % 360;
      applyRot();
    }
  }

  $effect(() => {
    const allowSpin = playerPrefs.spinDisc;
    const desired = allowSpin && isPlaying && playerSettled && foreground && !reducedMotion;
    if (desired) {
      if (!spinning && !spinStartTimer) {
        spinStartTimer = setTimeout(() => {
          spinStartTimer = undefined;
          if (playerPrefs.spinDisc && isPlaying && playerSettled && foreground && !reducedMotion) startSpin();
        }, 120);
      }
    } else {
      if (spinStartTimer) {
        clearTimeout(spinStartTimer);
        spinStartTimer = undefined;
      }
      if (reducedMotion || !allowSpin) {
        spinning = false;
        cancelAnimationFrame(rafId);
        cancelAnimationFrame(coastRaf);
        rotAngle = ((rotAngle % 360) + 360) % 360;
        applyRot();
      } else {
        stopSpin(playerSettled);
      }
    }
  });

  $effect(() => {
    return () => {
      if (spinStartTimer) clearTimeout(spinStartTimer);
      spinStartTimer = undefined;
      if (spatialWidthTimer !== undefined) clearTimeout(spatialWidthTimer);
      spatialWidthTimer = undefined;
      spinning = false;
      cancelAnimationFrame(rafId);
      cancelAnimationFrame(coastRaf);
    };
  });

  function togglePlay() {
    haptic(8);
    togglePlayback().catch(() => {});
  }

  function stopPlayback() {
    stopPlaybackNow();
  }

  function toggleLike() {
    if (!currentTrack) return;
    const next = !isLiked;
    toggleLikedTrackId(currentTrack.id, next);
    likedIds = appState.likedTrackIds.slice();
    setLiked(currentTrack.id, next).catch(() => {
      toggleLikedTrackId(currentTrack.id, !next);
      likedIds = appState.likedTrackIds.slice();
    });
  }

  function enterVideoFullscreen() {
    if (!videoActive) return;
    videoControlsVisible = true;
    fsScrubMs = null;
    videoFullscreen = true;
    haptic(8);
    try {
      (window as any).DivineNative?.setImmersive?.(true);
    } catch {}
  }

  function exitVideoFullscreen() {
    if (!videoFullscreen) return;
    videoFullscreen = false;
    fsScrubMs = null;
    haptic(8);
  }

  function toggleVideoControls() {
    videoControlsVisible = !videoControlsVisible;
  }

  const fsShownMs = $derived(fsScrubMs ?? shownMs);

  function onFsSeekInput(e: Event) {
    const value = Number((e.currentTarget as HTMLInputElement).value);
    if (Number.isFinite(value)) fsScrubMs = Math.max(0, Math.min(durMs || value, value));
  }

  function onFsSeekCommit(e: Event) {
    const value = Number((e.currentTarget as HTMLInputElement).value);
    fsScrubMs = null;
    if (Number.isFinite(value)) seekTo(Math.max(0, Math.min(durMs || value, value)));
  }

  $effect(() => {
    if (!videoActive || !visible) {
      videoFullscreen = false;
      fsScrubMs = null;
    }
  });

  function onVideoClick() {
    if (!currentTrack) return;
    if (!hasDownloadedVideo(currentTrack)) {
      const playlist = appState.queueSource?.playlistId ?? appState.openPlaylistId ?? null;
      const entry = downloadState.entries.find((item) => item.track_id === currentTrack.id);
      const kind: "audio-only" | "not-downloaded" =
        currentTrack.source === "youtube" && entry?.status === "completed" && entry.has_video !== true
          ? "audio-only"
          : "not-downloaded";
      showVideoNotice(kind, playlist);
      return;
    }
    const next = !showVideo;
    showVideo = next;
    switchVideoPlaybackMode(next).catch(() => {
      showVideo = !next;
      setVideoPlaybackMode(!next);
    });
  }

  function setVol(v: number) {
    setVolumeLevel(v);
    volume = appState.volume;
  }

  function volFromY(clientY: number): number | null {
    if (!volTrackEl) return null;
    const rect = volTrackEl.getBoundingClientRect();
    if (rect.height <= 0) return null;
    return 1 - (clientY - rect.top) / rect.height;
  }

  function onVolDown(e: PointerEvent) {
    const v = volFromY(e.clientY);
    if (v === null) return;
    volPointer = e.pointerId;
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    setVol(v);
    e.preventDefault();
  }

  function onVolMove(e: PointerEvent) {
    if (e.pointerId !== volPointer) return;
    const v = volFromY(e.clientY);
    if (v !== null) setVol(v);
  }

  function onVolUp(e: PointerEvent) {
    if (e.pointerId !== volPointer) return;
    volPointer = null;
    (e.currentTarget as Element).releasePointerCapture?.(e.pointerId);
  }

  function onVolKey(e: KeyboardEvent) {
    if (e.key === "ArrowUp" || e.key === "ArrowRight") { e.preventDefault(); setVol(volume + 0.05); }
    else if (e.key === "ArrowDown" || e.key === "ArrowLeft") { e.preventDefault(); setVol(volume - 0.05); }
    else if (e.key === "Home") { e.preventDefault(); setVol(0); }
    else if (e.key === "End") { e.preventDefault(); setVol(1); }
  }

  function seekTo(ms: number) {
    const clamped = Math.max(0, Math.min(durMs || 0, ms));
    positionMs = clamped;
    scrubbing = false;
    scrubPointer = null;
    scrubTouchId = null;
    scrubMs = clamped;
    seekToMs(clamped);
    resetLyricClock(clamped);
  }

  function progressFromClient(clientX: number, clientY: number): number | null {
    const svg = arcSvgEl;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const sx = ((clientX - rect.left) / rect.width) * geo.W;
    const sy = ((clientY - rect.top) / rect.height) * geo.H;
    let ang = Math.atan2(sy - arcGeom.cy, sx - arcGeom.cx);
    const mid = (arcGeom.a0 + arcGeom.a1) / 2;
    let diff = ang - mid;
    while (diff > Math.PI) diff -= 2 * Math.PI;
    while (diff < -Math.PI) diff += 2 * Math.PI;
    ang = mid + diff;
    const lo = Math.min(arcGeom.a0, arcGeom.a1);
    const hi = Math.max(arcGeom.a0, arcGeom.a1);
    const clamped = Math.max(lo, Math.min(hi, ang));
    const span = arcGeom.a1 - arcGeom.a0;
    if (Math.abs(span) < 1e-6) return 0;
    const raw = (clamped - arcGeom.a0) / span;
    return Math.max(0, Math.min(1, raw));
  }

  function updateScrubAt(clientX: number, clientY: number): number | null {
    const p = progressFromClient(clientX, clientY);
    if (p !== null) scrubMs = p * durMs;
    return p;
  }

  function releaseScrubCapture() {
    if (scrubPointer === null) return;
    try {
      arcHitEl?.releasePointerCapture?.(scrubPointer);
    } catch {
      // Capture is released automatically when the pointer ends.
    }
  }

  function finishScrub() {
    if (!scrubbing && scrubPointer === null && scrubTouchId === null) return;
    const target = scrubMs;
    releaseScrubCapture();
    seekTo(target);
  }

  function cancelScrub() {
    releaseScrubCapture();
    scrubPointer = null;
    scrubTouchId = null;
    scrubbing = false;
  }

  function onArcPointerDown(e: PointerEvent) {
    if (!durMs) return;
    if (e.pointerType === "touch") return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const p = progressFromClient(e.clientX, e.clientY);
    if (p === null) return;
    scrubPointer = e.pointerId;
    scrubTouchId = null;
    scrubbing = true;
    scrubMs = p * durMs;
    e.stopPropagation();
    if (e.cancelable) e.preventDefault();
    try {
      arcHitEl?.setPointerCapture?.(e.pointerId);
    } catch {
      // Window-level move/up handlers still track the drag without capture.
    }
  }

  function onArcPointerMove(e: PointerEvent) {
    if (scrubPointer === null || e.pointerId !== scrubPointer) return;
    updateScrubAt(e.clientX, e.clientY);
    if (e.cancelable) e.preventDefault();
  }

  function onArcPointerUp(e: PointerEvent) {
    if (scrubPointer === null || e.pointerId !== scrubPointer) return;
    updateScrubAt(e.clientX, e.clientY);
    finishScrub();
    if (e.cancelable) e.preventDefault();
  }

  function onArcPointerCancel(e: PointerEvent) {
    if (scrubPointer === null || e.pointerId !== scrubPointer) return;
    finishScrub();
  }

  function onArcWindowBlur() {
    if (!scrubbing) return;
    cancelScrub();
  }

  function findScrubTouch(list: TouchList, id: number): Touch | null {
    for (let i = 0; i < list.length; i++) {
      if (list[i].identifier === id) return list[i];
    }
    return null;
  }

  function onArcTouchStart(e: TouchEvent) {
    if (!durMs) return;
    if (scrubTouchId !== null) return;
    const touch = e.changedTouches[0];
    if (!touch) return;
    const p = progressFromClient(touch.clientX, touch.clientY);
    if (p === null) return;
    scrubTouchId = touch.identifier;
    scrubPointer = null;
    scrubbing = true;
    scrubMs = p * durMs;
    e.stopPropagation();
    if (e.cancelable) e.preventDefault();
  }

  function onArcTouchMove(e: TouchEvent) {
    if (scrubTouchId === null) return;
    if (e.cancelable) e.preventDefault();
    const touch =
      findScrubTouch(e.touches, scrubTouchId) ?? findScrubTouch(e.changedTouches, scrubTouchId);
    if (!touch) return;
    updateScrubAt(touch.clientX, touch.clientY);
  }

  function onArcTouchEnd(e: TouchEvent) {
    if (scrubTouchId === null) return;
    const ended = findScrubTouch(e.changedTouches, scrubTouchId);
    if (!ended) return;
    if (e.cancelable) e.preventDefault();
    updateScrubAt(ended.clientX, ended.clientY);
    finishScrub();
  }

  $effect(() => {
    const hit = arcHitEl;
    if (!hit) return;
    hit.addEventListener("pointerdown", onArcPointerDown, { passive: false });
    hit.addEventListener("touchstart", onArcTouchStart, { passive: false });
    window.addEventListener("pointermove", onArcPointerMove, { passive: false });
    window.addEventListener("pointerup", onArcPointerUp, { passive: false });
    window.addEventListener("pointercancel", onArcPointerCancel);
    window.addEventListener("touchmove", onArcTouchMove, { passive: false });
    window.addEventListener("touchend", onArcTouchEnd, { passive: false });
    window.addEventListener("touchcancel", onArcTouchEnd, { passive: false });
    window.addEventListener("blur", onArcWindowBlur);
    return () => {
      hit.removeEventListener("pointerdown", onArcPointerDown);
      hit.removeEventListener("touchstart", onArcTouchStart);
      window.removeEventListener("pointermove", onArcPointerMove);
      window.removeEventListener("pointerup", onArcPointerUp);
      window.removeEventListener("pointercancel", onArcPointerCancel);
      window.removeEventListener("touchmove", onArcTouchMove);
      window.removeEventListener("touchend", onArcTouchEnd);
      window.removeEventListener("touchcancel", onArcTouchEnd);
      window.removeEventListener("blur", onArcWindowBlur);
      cancelScrub();
    };
  });

  function onArcKeyDown(e: KeyboardEvent) {
    if (!durMs) return;
    if (e.key === "ArrowLeft" || e.key === "ArrowDown") { e.preventDefault(); seekTo(positionMs - 5000); }
    else if (e.key === "ArrowRight" || e.key === "ArrowUp") { e.preventDefault(); seekTo(positionMs + 5000); }
    else if (e.key === "Home") { e.preventDefault(); seekTo(0); }
    else if (e.key === "End") { e.preventDefault(); seekTo(durMs); }
  }

  const queueTotalMs = $derived(
    queue.reduce((sum, t) => sum + (Number(t?.duration_ms) > 0 ? Number(t.duration_ms) : 0), 0),
  );
  const recentHistory = $derived(
    recentTracks.filter((t) => t && t.id !== currentTrack?.id).slice(0, 8),
  );

  function formatTime(ms: number) {
    if (!ms || ms < 0) return "0:00";
    const totalSeconds = Math.floor(ms / 1000);
    const m = Math.floor(totalSeconds / 60);
    const s = totalSeconds % 60;
    return `${m}:${s.toString().padStart(2, "0")}`;
  }

  function playTrackItem(track: any) {
    if (!track) return;
    pendingSkip = { id: String(track.id), dir: 1 };
    currentTrack = track;
    durationMs = track.duration_ms ?? 0;
    positionMs = 0;
    showQueue = false;
    const queue = appState.queue.slice();
    const idx = queue.findIndex((t) => t.id === track.id);
    playNow(
      track,
      idx >= 0 ? queue : undefined,
      idx >= 0 ? idx : 0,
      appState.queueSource ?? undefined,
    ).catch(() => {});
  }

  function playQueueIndex(i: number) {
    const track = appState.queue[i] ?? queue[i];
    if (!track) return;
    const dir: 1 | -1 = appState.queueIndex >= 0 && i < appState.queueIndex ? -1 : 1;
    pendingSkip = { id: String(track.id), dir };
    if (appState.queueIndex !== i) selectQueueIndex(i);
    currentTrack = track;
    durationMs = track.duration_ms ?? 0;
    positionMs = 0;
    showQueue = false;
    playNow(track, appState.queue.slice(), i, appState.queueSource ?? undefined).catch(() => {});
  }

  function stepQueue(dir: 1 | -1) {
    haptic(8);
    const n = appState.queue.length;
    if (n === 0) return;
    let idx: number | null;
    if (appState.queueIndex < 0) {
      idx = dir === 1 ? 0 : n - 1;
    } else if (dir === 1 && appState.repeat === "one") {
      idx = appState.queueIndex;
    } else {
      idx = nextQueueIndex(dir);
    }
    if (idx === null) {
      if (dir === 1 && appState.queueSource?.hasMore) {
        void loadMoreQueue().then((added) => {
          if (added > 0) stepQueue(1);
        });
      }
      return;
    }
    if (idx < 0 || idx >= n) return;
    const track = appState.queue[idx];
    if (!track) return;
    pendingSkip = { id: String(track.id), dir };
    if (appState.queueIndex !== idx) selectQueueIndex(idx);
    currentTrack = track;
    durationMs = track.duration_ms ?? 0;
    positionMs = 0;
    playNow(track, appState.queue.slice(), idx, appState.queueSource ?? undefined).catch(() => {});
  }

  function onQueueScroll(e: Event) {
    const el = e.currentTarget as HTMLElement;
    if (!queueSource?.hasMore || queueSource.loading) return;
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 400) void loadMoreQueue();
  }

  function toggleShuffle() {
    haptic(8);
    setShuffle(!appState.shuffle);
  }

  function cycleRepeat() {
    haptic(8);
    cycleRepeatState();
  }

  function queueRemoveAt(i: number) {
    haptic(10);
    removeQueueIndex(i);
  }

  function queueMoveBy(i: number, dir: -1 | 1) {
    const to = i + dir;
    if (to < 0 || to >= appState.queue.length) return;
    moveQueueIndex(i, to);
  }

  function clearQueueUpNext() {
    clearUpNext();
  }

  let queueGripEl: HTMLElement | null = null;

  function onQueueGripDown(e: PointerEvent, i: number) {
    if (e.button !== undefined && e.button !== 0) return;
    queueDragFrom = i;
    queueDragPointer = e.pointerId;
    queueGripEl = e.currentTarget as HTMLElement;
    queueGripEl.setPointerCapture?.(e.pointerId);
    e.preventDefault();
  }

  function onQueueGripMove(e: PointerEvent) {
    if (e.pointerId !== queueDragPointer || queueDragFrom === null) return;
    const el = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
    const row = el?.closest(".queue-item") as HTMLElement | null;
    const to = row ? Number(row.dataset.qidx) : NaN;
    if (Number.isInteger(to) && to >= 0 && to !== queueDragFrom) {
      moveQueueIndex(queueDragFrom, to);
      queueDragFrom = to;
    }
  }

  function onQueueGripUp(e: PointerEvent) {
    if (e.pointerId !== queueDragPointer) return;
    queueDragPointer = null;
    queueDragFrom = null;
    queueGripEl?.releasePointerCapture?.(e.pointerId);
    queueGripEl = null;
  }

  function onQueueGripKey(e: KeyboardEvent, i: number) {
    if (e.key === "ArrowUp") { e.preventDefault(); queueMoveBy(i, -1); }
    else if (e.key === "ArrowDown") { e.preventDefault(); queueMoveBy(i, 1); }
  }

  function formatSleepTime(ms: number) {
    const totalSeconds = Math.floor(Math.max(0, ms) / 1000);
    const m = Math.floor(totalSeconds / 60);
    const s = totalSeconds % 60;
    return `${m}:${s.toString().padStart(2, "0")}`;
  }

  function clearSleepInterval() {
    if (sleepInterval) {
      clearInterval(sleepInterval);
      sleepInterval = undefined;
    }
  }

  function startSleepTimer(minutes: number) {
    clearSleepInterval();
    sleepKind = "time";
    sleepMinutes = minutes;
    sleepRemainingMs = minutes * 60 * 1000;
    sleepInterval = setInterval(() => {
      sleepRemainingMs = Math.max(0, sleepRemainingMs - 1000);
      if (sleepRemainingMs <= 0) {
        clearSleepInterval();
        sleepKind = "off";
        sleepMinutes = 0;
        sleepRemainingMs = 0;
        if (isPlaying) {
          const sleepSettings = settingsStore.value;
          if (sleepSettings?.sleep_timer_fade) {
            void fadeOutAndPause((sleepSettings.sleep_timer_fade_seconds ?? 5) * 1000);
          } else {
            stopPlayback();
          }
        }
      }
    }, 1000);
  }

  function stopSleepTimer() {
    clearSleepInterval();
    sleepKind = "off";
    sleepMinutes = 0;
    sleepRemainingMs = 0;
  }

  function pickSleep(value: number | "off" | "end") {
    sleepOpen = false;
    if (value === "off") stopSleepTimer();
    else if (value === "end") {
      clearSleepInterval();
      sleepKind = "end";
      sleepMinutes = 0;
      sleepRemainingMs = 0;
    } else startSleepTimer(value);
  }

  function openEqualizer() {
    closeAudioSheet();
    showQueue = false;
    lyricsOptionsOpen = false;
    showEqualizer = true;
  }

  function applyEqPreset(preset: { value: string; name: string; gains: number[] }) {
    haptic(8);
    const next = normalizeEqGains(preset.gains);
    eqPreset = preset.value;
    eqGains = next.slice();
    setEqGains(next);
    persistEqPreset(preset.value, next);
  }

  function updateEqBand(i: number, value: number) {
    const next = eqGains.slice();
    const gain = Number(value);
    next[i] = Number.isFinite(gain) ? Math.max(-12, Math.min(12, gain)) : 0;
    eqPreset = "custom";
    eqGains = next;
    setEqGains(next);
    persistEqPreset("custom", next);
  }

  function speedIndexFromX(clientX: number): number | null {
    if (!speedTrackEl) return null;
    const rect = speedTrackEl.getBoundingClientRect();
    if (rect.width <= 0) return null;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return Math.round(ratio * (SPEED_STOPS.length - 1));
  }

  function onDetentDown(e: PointerEvent) {
    const i = speedIndexFromX(e.clientX);
    if (i === null) return;
    detentPointer = e.pointerId;
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    speedPreview = i;
    fxSpeed = SPEED_STOPS[i].id;
    setSpeed(fxSpeed);
    persistSpeedPreset(fxSpeed);
    e.preventDefault();
  }

  function onDetentMove(e: PointerEvent) {
    if (e.pointerId !== detentPointer) return;
    const i = speedIndexFromX(e.clientX);
    if (i === null) return;
    speedPreview = i;
    fxSpeed = SPEED_STOPS[i].id;
    setSpeed(fxSpeed);
    persistSpeedPreset(fxSpeed);
  }

  function onDetentUp(e: PointerEvent) {
    if (e.pointerId !== detentPointer) return;
    detentPointer = null;
    (e.currentTarget as Element).releasePointerCapture?.(e.pointerId);
    if (speedPreview !== null) {
      fxSpeed = SPEED_STOPS[speedPreview].id;
      setSpeed(fxSpeed);
      persistSpeedPreset(fxSpeed);
    }
    speedPreview = null;
  }

  function onDetentKey(e: KeyboardEvent) {
    const cur = speedIndex;
    let next = cur;
    if (e.key === "ArrowRight" || e.key === "ArrowUp") next = Math.min(SPEED_STOPS.length - 1, cur + 1);
    else if (e.key === "ArrowLeft" || e.key === "ArrowDown") next = Math.max(0, cur - 1);
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = SPEED_STOPS.length - 1;
    else return;
    e.preventDefault();
    speedPreview = null;
    fxSpeed = SPEED_STOPS[next].id;
    setSpeed(fxSpeed);
    persistSpeedPreset(fxSpeed);
  }

  function onAudioDragDown(e: PointerEvent) {
    if (e.button !== undefined && e.button !== 0) return;
    sleepOpen = false;
    audioDragPointer = e.pointerId;
    audioDragStartY = e.clientY;
    audioDragStartT = performance.now();
    audioDragging = true;
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
  }

  function onAudioDragMove(e: PointerEvent) {
    if (e.pointerId !== audioDragPointer) return;
    const dy = e.clientY - audioDragStartY;
    audioDragY = dy > 0 ? dy : dy * 0.2;
  }

  function onAudioDragUp(e: PointerEvent) {
    if (e.pointerId !== audioDragPointer) return;
    audioDragPointer = null;
    audioDragging = false;
    (e.currentTarget as Element).releasePointerCapture?.(e.pointerId);
    const dt = Math.max(1, performance.now() - audioDragStartT);
    const dy = e.clientY - audioDragStartY;
    const velocity = (dy / dt) * 1000;
    if (dy > 180 || velocity > 900) {
      closeAudioSheet();
    } else {
      audioDragY = 0;
    }
  }

  function onAudioDragCancel(e: PointerEvent) {
    if (e.pointerId !== audioDragPointer) return;
    audioDragPointer = null;
    audioDragging = false;
    audioDragY = 0;
  }

  function closeAudioSheet() {
    showEffects = false;
    sleepOpen = false;
    audioDragY = 0;
    audioDragging = false;
  }

  function closeOverlays() {
    showQueue = false;
    showEffects = false;
    showEqualizer = false;
    lyricsOptionsOpen = false;
    sleepOpen = false;
    audioDragY = 0;
    audioDragging = false;
  }

  function toggleOverlay(which: "lyrics" | "queue" | "effects") {
    if (which === "lyrics") {
      showQueue = false;
      showEffects = false;
      showEqualizer = false;
      lyricsOptionsOpen = false;
      sleepOpen = false;
      audioDragY = 0;
      audioDragging = false;
      setLyrics(!showLyrics);
    } else if (which === "queue") {
      showEffects = false;
      showEqualizer = false;
      lyricsOptionsOpen = false;
      sleepOpen = false;
      audioDragY = 0;
      showQueue = !showQueue;
    } else {
      showQueue = false;
      showEqualizer = false;
      lyricsOptionsOpen = false;
      showEffects = !showEffects;
      sleepOpen = false;
      audioDragY = 0;
    }
  }

  $effect(() => {
    if (typeof window === "undefined") return;
    const onSpace = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.code !== "Space" && e.key !== " ") return;
      if (e.ctrlKey || e.metaKey || e.altKey || appState.route !== "/player") return;
      const target = e.target;
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
      ) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat) togglePlayback().catch(() => {});
    };
    window.addEventListener("keydown", onSpace, true);
    return () => window.removeEventListener("keydown", onSpace, true);
  });

  $effect(() => {
    if (typeof window === "undefined") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.key === "Escape") {
        if (appState.route !== "/player") return;
        if (videoFullscreen) {
          e.preventDefault();
          exitVideoFullscreen();
          return;
        }
        if (showQueue || showEffects || showEqualizer || lyricsOptionsOpen || sleepOpen) {
          e.preventDefault();
          closeOverlays();
        }
        return;
      }
      if (!(e.ctrlKey || e.metaKey) || e.altKey || appState.route !== "/player") return;
      const plus = e.key === "+" || e.key === "=" || e.code === "NumpadAdd";
      const minus = e.key === "-" || e.key === "_" || e.code === "NumpadSubtract";
      const reset = e.key === "0" || e.code === "Numpad0";
      if (!plus && !minus && !reset) return;
      e.preventDefault();
      if (reset) setLyricScale(1);
      else setLyricScale(lyricsScale + (plus ? 0.1 : -0.1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // --- Keep screen on ---
  let wakeLockSentinel: any = null;
  $effect(() => {
    const want = settingsStore.value?.keep_screen_on === true && isPlaying;
    if (typeof navigator === "undefined") return;
    const wl = (navigator as any).wakeLock;
    if (!wl || typeof wl.request !== "function") return;
    let cancelled = false;
    const acquire = () => {
      if (cancelled || wakeLockSentinel) return;
      try {
        wl.request("screen").then((sentinel: any) => {
          if (cancelled) {
            try { sentinel?.release?.(); } catch {}
            return;
          }
          wakeLockSentinel = sentinel;
        }).catch(() => {});
      } catch {}
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") acquire();
    };
    if (want) acquire();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisibility);
      const sentinel = wakeLockSentinel;
      wakeLockSentinel = null;
      try { sentinel?.release?.()?.catch?.(() => {}); } catch {}
    };
  });

  // --- Haptics ---
  function haptic(ms = 8) {
    if (settingsStore.value?.haptic_feedback === false) return;
    try {
      if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") navigator.vibrate(ms);
    } catch {}
  }

  // --- Auto-play when an audio output connects ---
  $effect(() => {
    const md = typeof navigator !== "undefined" ? navigator.mediaDevices : undefined;
    if (!md || typeof md.addEventListener !== "function") return;
    const onDeviceChange = () => {
      if (settingsStore.value?.auto_play_on_bluetooth !== true) return;
      if (!appState.currentTrack || appState.isPlaying) return;
      resumePlayback();
    };
    md.addEventListener("devicechange", onDeviceChange);
    return () => md.removeEventListener("devicechange", onDeviceChange);
  });

  // --- Stats for nerds ---
  let statsDiag = $state<ReturnType<typeof getPlaybackDiagnostics> | null>(null);
  $effect(() => {
    if (settingsStore.value?.stats_for_nerds !== true) {
      statsDiag = null;
      return;
    }
    let alive = true;
    const tick = () => {
      if (alive) statsDiag = getPlaybackDiagnostics();
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  });

  // --- Lyrics sharing ---
  let lyricsCopied = $state(false);
  function lyricsPlainText(): string {
    if (!lyrics) return "";
    return lyrics.lines.map((line) => line.text).filter((line) => line.trim().length > 0).join("\n");
  }
  async function copyLyrics() {
    const text = lyricsPlainText();
    if (!text) return;
    const payload = settingsStore.value?.lyrics_share_logo !== false ? `${text}\n\n— Divine` : text;
    try {
      await navigator.clipboard.writeText(payload);
      lyricsCopied = true;
      setTimeout(() => { lyricsCopied = false; }, 1800);
    } catch {}
  }
  async function shareLyrics() {
    const text = lyricsPlainText();
    if (!text) return;
    const logo = settingsStore.value?.lyrics_share_logo !== false ? "\n\n— Divine" : "";
    const share = typeof navigator !== "undefined" ? (navigator as any).share : undefined;
    if (typeof share === "function") {
      try {
        await share.call(navigator, {
          title: `${currentTrack?.title ?? "Lyrics"} — ${currentTrack?.artist ?? ""}`,
          text: `${text}${logo}`,
        });
        return;
      } catch {}
    }
    await copyLyrics();
  }

  // --- Queue swipe: move a row to play next ---
  let queueSwipe: { id: number; x: number; y: number; from: number } | null = null;
  function onQueueSwipeDown(e: PointerEvent, i: number) {
    if (settingsStore.value?.swipe_to_play_next !== true) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const target = e.target as Element | null;
    if (target?.closest(".queue-grip, .queue-remove")) return;
    if (i === appState.queueIndex) return;
    queueSwipe = { id: e.pointerId, x: e.clientX, y: e.clientY, from: i };
  }
  function onQueueSwipeUp(e: PointerEvent) {
    const swipe = queueSwipe;
    if (!swipe || swipe.id !== e.pointerId) return;
    queueSwipe = null;
    if (settingsStore.value?.swipe_to_play_next !== true) return;
    const dx = e.clientX - swipe.x;
    const dy = e.clientY - swipe.y;
    if (Math.abs(dx) < 56 || Math.abs(dx) < Math.abs(dy) * 1.4) return;
    const n = appState.queue.length;
    if (n < 2) return;
    const target = appState.queueIndex < 0 ? 0 : Math.min(n - 1, appState.queueIndex + 1);
    if (swipe.from === target || swipe.from === appState.queueIndex) return;
    moveQueueIndex(swipe.from, target);
    haptic(12);
  }
  function onQueueSwipeCancel(e: PointerEvent) {
    if (queueSwipe && queueSwipe.id === e.pointerId) queueSwipe = null;
  }

</script>

{#snippet iconButtons()}
  <button
    class="col-btn"
    class:active={showLyrics || lyricsOptionsOpen}
    aria-label={`${showLyrics ? "Hide lyrics" : "Show lyrics"}. Right-click or hold for lyrics sources and timing`}
    aria-pressed={showLyrics}
    aria-haspopup="dialog"
    aria-expanded={lyricsOptionsOpen}
    onpointerdown={onLyricsPointerDown}
    onpointermove={onLyricsPointerMove}
    onpointerup={onLyricsPointerEnd}
    onpointercancel={onLyricsPointerEnd}
    oncontextmenu={onLyricsContextMenu}
    onclick={onLyricsClick}
  >
    <Icon name="lyrics" size={24} />
  </button>
  <button class="col-btn" class:active={showQueue} aria-label="Queue" aria-pressed={showQueue} onclick={() => toggleOverlay("queue")}>
    <Icon name="queue" size={24} />
  </button>
  <button class="col-btn" class:active={shuffleOn} class:toggle-on={shuffleOn} aria-label="Shuffle" aria-pressed={shuffleOn} onclick={toggleShuffle}>
    <Icon name="shuffle" size={24} />
  </button>
  <button
    class="col-btn"
    class:active={repeatMode !== "off"}
    class:toggle-on={repeatMode !== "off"}
    aria-label={repeatMode === "one" ? "Repeat one" : repeatMode === "all" ? "Repeat all" : "Repeat off"}
    aria-pressed={repeatMode !== "off"}
    onclick={cycleRepeat}
  >
    <Icon name={repeatMode === "one" ? "repeat-one" : "repeat"} size={24} />
  </button>
{/snippet}

{#snippet toolsPill()}
  <div class="frost pill">
    <button class="pill-cell like-cell" class:on={isLiked} aria-label={isLiked ? "Unlike" : "Like"} aria-pressed={isLiked} onclick={toggleLike}>
      <Icon name="heart" size={wide ? 32 : 22} filled={isLiked} />
    </button>
    <button class="pill-cell video-cell" class:on={videoActive} aria-label="Music video" aria-pressed={videoActive} onclick={onVideoClick}>
      <Icon name="video" size={wide ? 32 : 22} />
    </button>
    <span class="pill-sep" aria-hidden="true"></span>
    <button
      class="pill-cell fx-cell"
      class:active={fxOn || showEffects}
      aria-label="Audio mode"
      aria-haspopup="dialog"
      aria-expanded={showEffects}
      onclick={() => toggleOverlay("effects")}
    >
      <Icon name="headset" size={wide ? 32 : 22} filled={fxOn} />
    </button>
  </div>
{/snippet}

{#snippet transport(land: boolean)}
  <div class="frost controls">
    <button class="ctl-btn" aria-label="Previous" onclick={() => stepQueue(-1)}>
      <Icon name="skip-back" size={wide ? 32 : land ? 24 : 26} />
    </button>
    <button class="ctl-btn play" data-tv-default aria-label={isPlaying ? "Pause" : "Play"} onclick={togglePlay}>
      <span class="play-glyph-wrap" class:playing={isPlaying}>
        <span class="pg pg-play"><Icon name="play" size={wide ? 40 : land ? 26 : 28} /></span>
        <span class="pg pg-pause"><Icon name="pause" size={wide ? 40 : land ? 26 : 28} /></span>
      </span>
    </button>
    <button class="ctl-btn" aria-label="Next" onclick={() => stepQueue(1)}>
      <Icon name="skip-forward" size={wide ? 32 : land ? 24 : 26} />
    </button>
  </div>
{/snippet}

{#snippet volumeRail(bottom: number)}
  <div class="vol-rail" style="right:{18 + insetRight}px; bottom:{bottom}px">
    <button class="vol-sign" aria-label="Volume up" onclick={() => setVol(volume + 0.1)}>+</button>
    <div
      class="vol-track"
      bind:this={volTrackEl}
      role="slider"
      tabindex="0"
      aria-label="Volume"
      aria-orientation="vertical"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(volume * 100)}
      aria-valuetext={`${Math.round(volume * 100)}%`}
      onpointerdown={onVolDown}
      onpointermove={onVolMove}
      onpointerup={onVolUp}
      onpointercancel={onVolUp}
      onkeydown={onVolKey}
    >
      <span class="vol-line"></span>
      <span class="vol-fill" style="height:{volume * 100}%"></span>
    </div>
    <button class="vol-sign" aria-label="Volume down" onclick={() => setVol(volume - 0.1)}>−</button>
  </div>
{/snippet}

{#snippet lyricRowsView()}
  {#if lyricWaiting}
    <div class="lyrics-skeleton" aria-live="polite" aria-label="Loading lyrics">
      {#each SKELETON_BLOCKS as block, bi (bi)}
        <div class="lyrics-skeleton-block">
          {#each block as fraction, ri (ri)}
            <span class="lyrics-skeleton-bar" style="width:{fraction * 100}%"></span>
          {/each}
        </div>
      {/each}
    </div>
  {:else if lyricRows.length === 0}
    <div class="lyrics-empty compact">
      <span class="lyrics-empty-title">{currentTrack ? "No lyrics found" : "Nothing playing"}</span>
    </div>
  {:else}
    <div class="lyrics-spacer" aria-hidden="true"></div>
    {#each lyricRows as row, i (i)}
      {@const active = lyricsSynced && lyricActiveSet.has(i)}
      <LyricRowView
        {row}
        index={i}
        {active}
        sung={lyricsSynced && scrollLine >= 0 && i < scrollLine}
        browsing={lyricBrowse}
        synced={lyricsSynced}
        alphaTarget={lyricRowAlpha(i, active)}
        blurTarget={lyricRowBlur(i, active)}
        staggerStep={lyricStaggerStep(i)}
        nowMs={lyricRowClock(i, row)}
        playhead={lyricPlayhead}
        closeDelayMs={lyricRun.durationMs}
        glowEnabled={lyricGlowOn}
        {reducedMotion}
        landscape={geo.land}
        focusLine={focusLine}
        wordByWord={wordByWord}
        gapUntilMs={!row.text && lyricsSynced ? gapUntil(lyricRows, i, durMs) : 0}
        centerAlign={playerPrefs.lyricAlign === "center"}
        weightBold={playerPrefs.lyricWeight === "bold"}
        onSeek={seekLyric}
      />
    {/each}
    <div class="lyrics-spacer end" aria-hidden="true"></div>
  {/if}
{/snippet}

{#snippet discUnder()}
  <div
    class="disc-under"
    style="left:{-geo.R}px; top:{-geo.R}px; width:{geo.R * 2}px; height:{geo.R * 2}px; border-radius:50%"
  ></div>
{/snippet}

{#snippet discOver()}
  <div class="disc-over">
    <div
      class="ring"
      style="left:{-labelR - 3}px; top:{-labelR - 3}px; width:{labelR * 2 + 6}px; height:{labelR * 2 + 6}px; border:3.5px solid #0b0b0b"
    ></div>
    <div
      class="ring"
      style="left:{-labelR - 4}px; top:{-labelR - 4}px; width:{labelR * 2 + 8}px; height:{labelR * 2 + 8}px; border:1px solid rgba(255,255,255,0.08)"
    ></div>
    <div class="spindle" style:opacity={spindleVisible ? 1 : 0}>
      <div class="ring" style="left:-11px; top:-11px; width:22px; height:22px; background:#6d6862"></div>
      <div class="ring" style="left:-7.5px; top:-7.5px; width:15px; height:15px; background:#c9c3bb"></div>
      <div class="ring" style="left:-5px; top:-5px; width:10px; height:10px; background:#050505"></div>
    </div>
  </div>
{/snippet}

<div
  class="player-view lyric-align-{playerPrefs.lyricAlign} lyric-weight-{playerPrefs.lyricWeight}"
  class:landscape={geo.land}
  class:wide={wide}
  class:reduce-motion={reducedMotion}
  class:lyrics-blur={settingsStore.value?.lyrics_blur !== false}
  style="--lyric-scale:{lyricsScale}; --disc-scale:{discScale}; --lyric-gap:{playerPrefs.lyricLineGap}"
  bind:this={rootEl}
  onpointerdown={onCloseDragDown}
  onpointermove={onCloseDragMove}
  onpointerup={finishCloseDrag}
  onpointercancel={onCloseDragCancel}
>
  <div class="bg-wrap" style="opacity:{playerPrefs.backgroundOpacity}">
    <DynamicBackground
      src={currentTrack?.thumbnail ?? null}
      tint={currentTrack?.color ?? null}
      active={isPlaying}
      {visible}
      {reducedMotion}
    />
  </div>

  <div class="inset-probe" bind:this={probeEl} aria-hidden="true"></div>

  {#if videoActive}
    <div
      class="video-stage"
      class:fullscreen={videoFullscreen}
      bind:this={videoStageEl}
      style={videoFullscreen
        ? "left:0;top:0;width:100vw;height:100vh;"
        : `left:${videoStageRect.left}px; top:${videoStageRect.top}px; width:${videoStageRect.width}px; height:${videoStageRect.height}px;`}
    >
      {#if !videoFullscreen}
        <button
          class="video-stage-hit"
          type="button"
          aria-label="Open video fullscreen"
          onclick={enterVideoFullscreen}
        ></button>
      {:else}
        <button
          class="video-stage-hit"
          type="button"
          aria-label={videoControlsVisible ? "Hide video controls" : "Show video controls"}
          onclick={toggleVideoControls}
        ></button>
        <div class="video-fs-ui" class:hidden={!videoControlsVisible}>
          <div class="video-fs-top">
            <button
              class="video-fs-btn"
              type="button"
              aria-label="Exit fullscreen"
              onclick={(e) => { e.stopPropagation(); exitVideoFullscreen(); }}
            >
              <Icon name="chevron-down" size={26} />
            </button>
            <div class="video-fs-meta">
              <span class="video-fs-title">{currentTrack?.title ?? ""}</span>
              <span class="video-fs-artist">{currentTrack?.artist ?? ""}</span>
            </div>
          </div>
          <div class="video-fs-center">
            <button
              class="video-fs-btn big"
              type="button"
              aria-label="Previous"
              onclick={(e) => { e.stopPropagation(); stepQueue(-1); }}
            >
              <Icon name="skip-back" size={34} />
            </button>
            <button
              class="video-fs-btn big play"
              type="button"
              aria-label={isPlaying ? "Pause" : "Play"}
              onclick={(e) => { e.stopPropagation(); togglePlay(); }}
            >
              {#if isPlaying}
                <Icon name="pause" size={36} />
              {:else}
                <Icon name="play" size={36} />
              {/if}
            </button>
            <button
              class="video-fs-btn big"
              type="button"
              aria-label="Next"
              onclick={(e) => { e.stopPropagation(); stepQueue(1); }}
            >
              <Icon name="skip-forward" size={34} />
            </button>
          </div>
          <div class="video-fs-bottom">
            <span class="video-fs-time">{formatTime(fsShownMs)}</span>
            <input
              class="video-fs-range"
              type="range"
              min="0"
              max={Math.max(1, durMs)}
              step="250"
              value={Math.round(fsShownMs)}
              aria-label="Video progress"
              oninput={onFsSeekInput}
              onchange={onFsSeekCommit}
              onclick={(e) => e.stopPropagation()}
              onpointerdown={(e) => e.stopPropagation()}
            />
            <span class="video-fs-time">{formatTime(durMs)}</span>
          </div>
        </div>
      {/if}
    </div>
  {/if}

  {#if !videoActive}
    <div class="disc-layer" bind:this={discLayerEl} style="--cx:{anim.cx}px; --cy:{anim.cy}px;" aria-hidden="true">
      {@render discUnder()}
      <div
        class="disc-label"
        bind:this={labelEl}
        style:left={`${-labelR}px`}
        style:top={`${-labelR}px`}
        style:width={`${labelR * 2}px`}
        style:height={`${labelR * 2}px`}
        style:border-radius="50%"
      >
        {#key trackKey}
          <div class="label-content" style:background-color={currentTrack?.color ?? "#333333"}>
            {#if currentTrack?.thumbnail}
              <img src={currentTrack.thumbnail} alt="" draggable="false" />
            {/if}
          </div>
        {/key}
      </div>
      {@render discOver()}
    </div>

    {#if ghost && !reducedMotion}
      {#key ghost.nonce}
        <div
          class="disc-layer disc-ghost"
          style="--cx:{ghost.x0}px; --cy:{ghost.y0}px;"
          use:ghostMotion={ghost}
          aria-hidden="true"
        >
          {@render discUnder()}
          <div
            class="disc-label"
            style:left={`${-labelR}px`}
            style:top={`${-labelR}px`}
            style:width={`${labelR * 2}px`}
            style:height={`${labelR * 2}px`}
            style:border-radius="50%"
          >
            <div class="label-content" style:background-color={ghost.track?.color ?? "#333333"}>
              {#if ghost.track?.thumbnail}
                <img src={ghost.track.thumbnail} alt="" draggable="false" />
              {/if}
            </div>
          </div>
          {@render discOver()}
        </div>
      {/key}
    {/if}
  {/if}

  {#if playerPrefs.showProgressArc}
    <svg class="arc-svg" bind:this={arcSvgEl} viewBox="0 0 {geo.W} {geo.H}" width={geo.W} height={geo.H}>
      <path d={arcTrack} stroke="rgba(255,255,255,0.18)" stroke-width="4" stroke-linecap="round" fill="none" />
      {#if progress > 0.001}
        <path d={arcFill} stroke="#F2F2EE" stroke-width="4" stroke-linecap="round" fill="none" />
      {/if}
      <circle cx={knobX} cy={knobY} r={scrubbing ? 10 : 7.5} fill="#FFFFFF" />
      <path
        class="arc-hit"
        bind:this={arcHitEl}
        d={arcTrack}
        stroke="transparent"
        stroke-width="72"
        stroke-linecap="round"
        fill="none"
        role="slider"
        tabindex="0"
        aria-label="Seek"
        aria-valuemin={0}
        aria-valuemax={Math.round(durMs)}
        aria-valuenow={Math.round(shownMs)}
        aria-valuetext={`${formatTime(shownMs)} of ${formatTime(durMs)}`}
        onkeydown={onArcKeyDown}
      />
    </svg>
    <div class="arc-label start" style="transform:{leftLabelStyle}" aria-hidden="true"><span>{formatTime(shownMs)}</span></div>
    <div class="arc-label end" style="transform:{rightLabelStyle}" aria-hidden="true"><span>{formatTime(durMs)}</span></div>
  {/if}

  {#if geo.land}
    <div
      class="land-panel"
      class:lyrics-open={showLyrics}
      style="left:{geo.panelL}px; right:{playerPrefs.showVolRail ? insetRight + 68 : Math.max(insetRight, 12) + 8}px; padding-top:{Math.max(insetTop, 6)}px; padding-bottom:{Math.max(insetBottom, 10)}px;"
    >
      <div class="grabber-wrap">
        <button class="grabber-btn" aria-label="Close player" onclick={onGrabberClick}>
          <span class="grabber"></span>
        </button>
      </div>
      <div class="land-top">
        <div class="land-info" aria-hidden={!showLyrics}>
          <button type="button" class="info-artist artist-link-btn" disabled={!currentTrack} onclick={() => { if (currentTrack) openArtist(currentTrack.artist); }}>{currentTrack?.artist ?? "No track playing"}</button>
          <div class="info-title-row small">
            <div class="info-title small">{currentTrack?.title ?? "Select a track"}</div>
            <QualityBadge />
          </div>
        </div>
        <div class="icons-row">{@render iconButtons()}</div>
      </div>
      <div class="land-center">
        <div class="land-big" aria-hidden={showLyrics}>
          <button type="button" class="big-artist artist-link-btn" disabled={!currentTrack} tabindex={showLyrics ? -1 : 0} onclick={() => { if (currentTrack) openArtist(currentTrack.artist); }}>{currentTrack?.artist ?? "No track playing"}</button>
          <div class="big-title-row">
            <div class="big-title">{currentTrack?.title ?? "Select a track"}</div>
            <QualityBadge />
          </div>
        </div>
        <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
        <div
          class="land-lyrics"
          bind:this={landLyricsEl}
          role="region"
          aria-label="Lyrics"
          aria-hidden={!showLyrics}
          tabindex={showLyrics ? 0 : -1}
          onscroll={markLyricBrowse}
        >
          {@render lyricRowsView()}
        </div>
      </div>
      <div class="land-bottom">
        {#if playerPrefs.showTools}
          {@render toolsPill()}
        {/if}
        {@render transport(true)}
      </div>
    </div>
    {#if playerPrefs.showVolRail}
      {@render volumeRail(geo.ctlBottom)}
    {/if}
  {:else}
    <div class="grabber-wrap" style="top:{insetTop + 4}px">
      <button class="grabber-btn" aria-label="Close player" onclick={onGrabberClick}>
        <span class="grabber"></span>
      </button>
    </div>

    <div class="icons-col" style="left:{12 + insetLeft}px; top:{geo.iconsTop}px">
      {@render iconButtons()}
    </div>

    {#if playerPrefs.showVolRail}
      {@render volumeRail(geo.ctlBottom)}
    {/if}

    <div
      class="info"
      style="left:{64 + insetLeft}px; right:{64 + insetRight}px; bottom:{geo.ctlBottom + 68 + 12 + PILL + 16}px"
    >
      <button type="button" class="info-artist artist-link-btn" disabled={!currentTrack} onclick={() => { if (currentTrack) openArtist(currentTrack.artist); }}>{currentTrack?.artist ?? "No track playing"}</button>
      <div class="info-title-row">
        <div class="info-title">{currentTrack?.title ?? "Select a track"}</div>
        <QualityBadge />
      </div>
    </div>

    <div class="ctl-wrap" style="bottom:{geo.ctlBottom + 68 + 12}px">
      {#if playerPrefs.showTools}
        {@render toolsPill()}
      {/if}
    </div>

    <div class="ctl-wrap" style="bottom:{geo.ctlBottom}px">
      {@render transport(false)}
    </div>

    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <div
      class="lyrics-inline"
      class:synced={lyricsSynced}
      bind:this={lyricsBoxEl}
      role="region"
      aria-label="Lyrics"
      aria-hidden={!showLyrics}
      tabindex={showLyrics ? 0 : -1}
      onscroll={markLyricBrowse}
      style:top={`${lyricsTop}px`}
      style:bottom={`${winH - geo.iconsTop + 2}px`}
      style:opacity={Math.max(0, Math.min(1, (lyricsTween - 0.3) / 0.7))}
      style:transform={`translateY(${(1 - lyricsTween) * 90}px)`}
      style:pointer-events={showLyrics ? 'auto' : 'none'}
    >
      {@render lyricRowsView()}
    </div>
  {/if}

  {#if anyOverlay}
    <div class="overlay-backdrop" role="presentation" onclick={closeOverlays}></div>
  {/if}

  {#if lyricsOptionsOpen}
    <div class="lyrics-options-panel" role="dialog" aria-modal="true" aria-label="Lyrics options" tabindex="-1" onkeydown={(e) => { if (e.key === "Escape") { e.preventDefault(); lyricsOptionsOpen = false; } }}>
      <div class="sheet-grabber" aria-hidden="true"></div>
      <div class="overlay-header">
        <div>
          <span class="eyebrow red">LYRICS</span>
          <h2 class="overlay-title">Sources &amp; timing</h2>
        </div>
        <button class="icon-btn" aria-label="Close lyrics options" onclick={() => (lyricsOptionsOpen = false)}>
          <Icon name="close" size={18} />
        </button>
      </div>
      <div class="lyrics-options-body">
        <div class="lo-current">
          <span class="lo-current-title">{currentTrack?.title ?? "Nothing playing"}</span>
          <span class="lo-current-sub">
            {currentTrack?.artist ?? "—"}
            {#if lyrics?.label || lyricProvider}
              · {(lyrics?.label ?? lyricsOptions.find((o) => o.provider === lyricProvider)?.label ?? lyricProvider)}
            {/if}
          </span>
        </div>

        <div class="lo-section lo-word-section">
          <div class="lo-toggle-row">
            <div class="lo-toggle-copy">
              <span class="lo-toggle-title" id="lbl-word-by-word">Word-by-word lyrics</span>
              <span class="lo-toggle-hint">Highlights each timed word as it is sung. Word-by-word highlighting may be inaccurate for some songs.</span>
            </div>
            {#if fluidTheme}
              <FluidSwitch
                checked={wordByWord}
                onChange={(next) => setWordByWord(next)}
                labelledBy="lbl-word-by-word"
              />
            {:else}
              <button
                type="button"
                class="lo-switch"
                class:on={wordByWord}
                role="switch"
                aria-checked={wordByWord}
                aria-labelledby="lbl-word-by-word"
                onclick={() => setWordByWord(!wordByWord)}
              >
                <span class="lo-switch-knob"></span>
              </button>
            {/if}
          </div>
        </div>

        <div class="lo-section">
          <div class="lo-section-head">
            <span>Available sources</span>
            <button class="lo-auto-btn" class:active={!lyricProvider} onclick={() => void applyLyricsProvider(null)}>
              Auto
            </button>
          </div>
          {#if lyricsOptionsLoading && lyricsOptions.length === 0}
            <div class="lo-loading" aria-live="polite">
              <span class="lyrics-loading-dots" aria-hidden="true"><i></i><i></i><i></i></span>
              <span>Searching lyrics providers…</span>
            </div>
          {:else if lyricsOptions.length === 0}
            <div class="lo-empty">
              {lyricsOptionsLoaded ? "No lyrics found from public sources for this track." : "No lyrics available."}
            </div>
          {:else}
            <div class="lo-options-list">
              {#each lyricsOptions as option (option.provider ?? option.label ?? option.lines.length)}
                <button
                  class="lo-option"
                  class:active={(lyricProvider ?? lyrics?.provider) === option.provider}
                  onclick={() => void applyLyricsProvider(option.provider ?? null, option)}
                >
                  <span class="lo-option-main">
                    <span class="lo-option-label">{option.label ?? option.provider ?? "Lyrics"}</span>
                    <span class="lo-option-sub">
                      {option.lines.length} lines{option.source ? ` · ${option.source}` : ""}
                    </span>
                  </span>
                  <span class="lo-badge" class:timed={option.synced}>{option.synced ? "SYNCED" : "PLAIN"}</span>
                </button>
              {/each}
            </div>
            {#if lyricsOptionsLoading}
              <div class="lo-loading compact" aria-live="polite">
                <span class="lyrics-loading-dots" aria-hidden="true"><i></i><i></i><i></i></span>
                <span>Searching more sources…</span>
              </div>
            {/if}
          {/if}
        </div>

        <div class="lo-section lo-share-row">
          <button type="button" class="lo-share-btn" onclick={() => void shareLyrics()}>
            {lyricsCopied ? "Copied to clipboard" : "Share lyrics"}
          </button>
        </div>

        <div class="lo-section lo-timing">
          <div class="lo-section-head">
            <span>Timing offset</span>
            <span class="lo-offset-value">{formatLyricOffset(lyricOffsetMs)}</span>
          </div>
          <div class="lo-offset-row">
            <button class="lo-offset-btn" aria-label="Shift lyrics 0.5 seconds earlier" onclick={() => nudgeLyricOffset(-500)}>−0.5s</button>
            <button class="lo-offset-btn" aria-label="Shift lyrics 0.25 seconds earlier" onclick={() => nudgeLyricOffset(-250)}>−0.25s</button>
            <button class="lo-offset-btn reset" class:active={lyricOffsetMs === Math.max(-10000, Math.min(10000, DEFAULT_LYRIC_OFFSET_MS + (settingsStore.value?.lyrics_offset_ms ?? 0)))} onclick={resetLyricOffset}>Reset</button>
            <button class="lo-offset-btn" aria-label="Shift lyrics 0.25 seconds later" onclick={() => nudgeLyricOffset(250)}>+0.25s</button>
            <button class="lo-offset-btn" aria-label="Shift lyrics 0.5 seconds later" onclick={() => nudgeLyricOffset(500)}>+0.5s</button>
          </div>
          <p class="lo-hint">Saved for this song. Positive values delay the highlight.</p>
        </div>
      </div>
    </div>
  {/if}

  {#if showQueue}
    <div class="queue-panel" role="dialog" aria-modal="true" aria-label="Queue">
      <div class="sheet-grabber" aria-hidden="true"></div>
      <div class="overlay-header queue-header">
        <div class="queue-head-copy">
          <span class="eyebrow red">UP NEXT</span>
          <div class="queue-title-row">
            <h2 class="overlay-title">Queue</h2>
            {#if queue.length > 0}
              <span class="queue-count">
                {queue.length} {queue.length === 1 ? "track" : "tracks"}{#if settingsStore.value?.show_total_duration !== false && queueTotalMs > 0} · {formatTime(queueTotalMs)}{/if}
              </span>
            {/if}
          </div>
        </div>
        <div class="queue-head-actions">
          {#if queue.length > 1}
            <button class="text-btn queue-clear" onclick={clearQueueUpNext}>Clear up next</button>
          {/if}
          <button class="icon-btn" aria-label="Close queue" onclick={() => showQueue = false}>
            <Icon name="close" size={18} />
          </button>
        </div>
      </div>
      <div class="queue-list" role="list" bind:this={queueListEl} onscroll={onQueueScroll}>
        {#if queue.length === 0}
          <div class="queue-empty">
            <span class="queue-empty-icon" aria-hidden="true"><Icon name="queue" size={24} /></span>
            <span class="queue-empty-title">Queue is empty</span>
            <span class="queue-empty-hint">Play a track from Home or Library to start a queue.</span>
          </div>
        {:else}
          {#each queue as track, i (track.id ?? i)}
            <div
              class="queue-item"
              class:current={i === queueIndex}
              data-qidx={i}
              role="listitem"
              aria-current={i === queueIndex ? "true" : undefined}
              onpointerdown={(e) => onQueueSwipeDown(e, i)}
              onpointerup={onQueueSwipeUp}
              onpointercancel={onQueueSwipeCancel}
            >
              <button
                class="queue-grip"
                aria-label={`Reorder ${track.title}. Use arrow up and arrow down.`}
                onpointerdown={(e) => onQueueGripDown(e, i)}
                onpointermove={onQueueGripMove}
                onpointerup={onQueueGripUp}
                onpointercancel={onQueueGripUp}
                onkeydown={(e) => onQueueGripKey(e, i)}
              >
                <Icon name="reorder-three" size={20} />
              </button>
              <button
                class="queue-main"
                aria-label={`Play ${track.title} by ${track.artist}`}
                onclick={() => playQueueIndex(i)}
              >
                <span class="queue-art">
                  {#if track.thumbnail}
                    <img src={track.thumbnail} alt="" draggable="false" loading="lazy" />
                  {:else}
                    <span class="queue-art-fallback" aria-hidden="true"><Icon name="music" size={20} /></span>
                  {/if}
                  {#if i === queueIndex}
                    <span class="queue-art-playing" aria-hidden="true">
                      <span class="queue-art-play-dot"><Icon name="play" size={12} /></span>
                    </span>
                  {/if}
                </span>
                <span class="queue-info">
                  <span class="queue-title">{track.title}</span>
                  <span class="queue-artist">{track.artist}</span>
                </span>
              </button>
              <span class="queue-dur">{formatTime(track.duration_ms)}</span>
              <button class="queue-remove" aria-label={`Remove ${track.title} from queue`} onclick={() => queueRemoveAt(i)}>
                <Icon name="trash" size={18} />
              </button>
            </div>
          {/each}
          {#if queueSource?.hasMore || queueSource?.loading}
            <div class="queue-more">
              <button class="text-btn queue-more-btn" disabled={queueSource.loading} onclick={() => void loadMoreQueue()}>
                {queueSource.loading ? "Loading more songs…" : "Load more songs"}
              </button>
            </div>
          {/if}
        {/if}
      </div>
      {#if settingsStore.value?.queue_history !== false && recentHistory.length > 0}
        <div class="queue-history">
          <span class="queue-history-title">Recently played</span>
          <div class="queue-history-list">
            {#each recentHistory as track (track.id)}
              <button
                class="queue-history-item"
                aria-label={`Play ${track.title} by ${track.artist}`}
                onclick={() => playTrackItem(track)}
              >
                <span class="queue-history-art">
                  {#if track.thumbnail}
                    <img src={track.thumbnail} alt="" draggable="false" loading="lazy" />
                  {:else}
                    <span class="queue-art-fallback" aria-hidden="true"><Icon name="music" size={16} /></span>
                  {/if}
                </span>
                <span class="queue-history-copy">
                  <span class="queue-history-name">{track.title}</span>
                  <span class="queue-history-artist">{track.artist}</span>
                </span>
              </button>
            {/each}
          </div>
        </div>
      {/if}
    </div>
  {/if}

  {#if showEqualizer}
    <div class="overlay-panel eq-overlay" role="dialog" aria-modal="true" aria-label="Equalizer">
      <div class="sheet-grabber" aria-hidden="true"></div>
      <div class="overlay-header">
        <div>
          <span class="eyebrow red">SOUND</span>
          <h2 class="overlay-title">Equalizer</h2>
        </div>
        <div class="eq-head-actions">
          <span class="eq-current">{eqPresetName}</span>
          <button class="icon-btn" aria-label="Close equalizer" onclick={() => showEqualizer = false}>
            <Icon name="close" size={18} />
          </button>
        </div>
      </div>
      <div class="eq-panel">
        <div class="eq-presets" role="group" aria-label="Equalizer presets">
          {#each EQ_PRESETS as preset}
            <button
              class="chip-btn eq-chip"
              class:active={activeEqPreset === preset.value}
              aria-pressed={activeEqPreset === preset.value}
              onclick={() => applyEqPreset(preset)}
            >
              {preset.name}
            </button>
          {/each}
        </div>
        <div class="eq-bands">
          {#each EQ_FREQS as freq, i}
            <div class="eq-band">
              <span class="eq-freq">{freq}</span>
              <input
                type="range"
                min="-12"
                max="12"
                step="0.5"
                value={eqGains[i]}
                aria-label={`${freq} gain`}
                aria-valuetext={`${eqGains[i] > 0 ? "+" : ""}${eqGains[i]} dB`}
                class="eq-slider"
                style="--eq-fill:{((eqGains[i] + 12) / 24) * 100}%"
                oninput={(e) => updateEqBand(i, Number((e.currentTarget as HTMLInputElement).value))}
              />
              <span class="eq-gain" class:pos={eqGains[i] > 0} class:neg={eqGains[i] < 0}>
                {eqGains[i] > 0 ? `+${eqGains[i]}` : eqGains[i]}
              </span>
            </div>
          {/each}
        </div>
        <div class="eq-footer">
          <span class="eq-scale">-12 dB</span>
          <button class="pill-btn" onclick={() => applyEqPreset(EQ_PRESETS[0])}>Reset to Flat</button>
          <span class="eq-scale">+12 dB</span>
        </div>
      </div>
    </div>
  {/if}

  {#if statsDiag && settingsStore.value?.stats_for_nerds === true}
    <aside class="nerds-stats" aria-label="Playback diagnostics">
      <span class="nerds-title">Stats for nerds</span>
      <span class="nerds-row"><b>Track</b> {statsDiag.track}</span>
      <span class="nerds-row"><b>Audio</b> {statsDiag.audio}</span>
      <span class="nerds-row"><b>Graph</b> {statsDiag.graph}</span>
      <span class="nerds-row"><b>Playback</b> {statsDiag.playback}</span>
      <span class="nerds-row"><b>Volume</b> {statsDiag.volume}</span>
    </aside>
  {/if}

  {#if showEffects}
    <div
      class="audio-stack"
      class:dragging={audioDragging}
      role="dialog"
      aria-modal="true"
      aria-label="Audio mode"
      style={audioDragY !== 0 ? `transform: translateY(${audioDragY}px);` : undefined}
    >
      <div
        class="audio-piece audio-grab-zone"
        role="presentation"
        style="--i:0"
        onpointerdown={onAudioDragDown}
        onpointermove={onAudioDragMove}
        onpointerup={onAudioDragUp}
        onpointercancel={onAudioDragCancel}
      >
        <button class="audio-grabber-btn" aria-label="Close audio mode" onclick={closeAudioSheet}>
          <span class="audio-grabber"></span>
        </button>
      </div>

      <div
        class="audio-piece audio-mode-pill"
        role="presentation"
        style="--i:1"
        onpointerdown={onAudioDragDown}
        onpointermove={onAudioDragMove}
        onpointerup={onAudioDragUp}
        onpointercancel={onAudioDragCancel}
      >
        <span class="audio-icon-well audio-pill-icon"><Icon name="headset" size={wide ? 32 : 22} filled={fxOn} /></span>
        <span class="audio-pill-copy">
          <span class="audio-pill-title">Audio mode</span>
          <span class="audio-pill-sub">{fxSummary}</span>
        </span>
        {#if fxOn}
          <span class="audio-pill-dot" aria-hidden="true"></span>
        {/if}
      </div>

      <div class="audio-row">
        <div class="audio-tile-wrap audio-piece" style="--i:2">
          <button
            class="audio-tile"
            class:on={fx8d}
            role="switch"
            aria-checked={fx8d}
            aria-label="8D audio"
            disabled={!dspCaps.fx8d}
            title={dspCaps.fx8d ? undefined : dspCaps.detail}
            onclick={() => apply8DState(!fx8d)}
          >
            <span class="audio-tile-top">
              <span class="audio-icon-well"><Icon name="radio-outline" size={20} /></span>
              <span class="audio-switch" class:on={fx8d} aria-hidden="true">
                <span class="audio-switch-knob">{#if fx8d}<span class="audio-switch-red"></span>{/if}</span>
              </span>
            </span>
            <span class="audio-tile-copy">
              <span class="audio-tile-title">8D audio</span>
              <span class="audio-tile-sub">{fx8d ? "Spatial rotation on" : "Off"}</span>
            </span>
          </button>
        </div>

        <div class="audio-tile-wrap audio-piece" style="--i:3">
          <button
            class="audio-tile"
            class:on={sleepOn}
            aria-label="Sleep timer"
            aria-haspopup="menu"
            aria-expanded={sleepOpen}
            onclick={() => sleepOpen = !sleepOpen}
          >
            <span class="audio-tile-top">
              <span class="audio-icon-well"><Icon name="moon" size={19} filled={sleepOn} /></span>
              <span class="sleep-pill" class:on={sleepOn}>
                {#if sleepOn}<span class="audio-switch-red" aria-hidden="true"></span>{/if}
                <span class="sleep-pill-text">{sleepShort}</span>
                <Icon name={sleepOpen ? "chevron-up" : "chevron-down"} size={10} />
              </span>
            </span>
            <span class="audio-tile-copy">
              <span class="audio-tile-title">Sleep timer</span>
              <span class="audio-tile-sub">{sleepSub}</span>
            </span>
          </button>
        </div>
      </div>

      <div class="audio-piece audio-speed-tile" style="--i:4">
        <div class="audio-speed-head">
          <span class="audio-icon-well"><Icon name="speedometer-outline" size={20} /></span>
          <div class="audio-speed-copy">
            <span class="audio-tile-title">Playback speed</span>
            <span class="audio-tile-sub">{SPEED_STOPS[speedShown].label}</span>
          </div>
        </div>
        <div class="detent-wrap">
          <div
            class="detent-slider"
            class:dragging={speedPreview !== null}
            role="slider"
            tabindex="0"
            aria-label="Playback speed"
            aria-valuemin={0}
            aria-valuemax={SPEED_STOPS.length - 1}
            aria-valuenow={speedIndex}
            aria-valuetext={SPEED_STOPS[speedIndex].label}
            onpointerdown={onDetentDown}
            onpointermove={onDetentMove}
            onpointerup={onDetentUp}
            onpointercancel={onDetentUp}
            onkeydown={onDetentKey}
          >
            <div class="detent-inner" bind:this={speedTrackEl}>
              <div class="detent-track" aria-hidden="true">
                <div class="detent-fill" style="width:{(speedShown / (SPEED_STOPS.length - 1)) * 100}%"></div>
              </div>
              <div class="detent-dots" aria-hidden="true">
                {#each SPEED_STOPS as _, i}
                  <span class="detent-dot" style="left:{(i / (SPEED_STOPS.length - 1)) * 100}%"></span>
                {/each}
              </div>
              <div class="detent-thumb" style="left:{(speedShown / (SPEED_STOPS.length - 1)) * 100}%"></div>
            </div>
          </div>
          <div class="detent-labels" aria-hidden="true">
            {#each SPEED_STOPS as stop, i}
              <span class="detent-label" class:active={i === speedShown} style="left:{(i / (SPEED_STOPS.length - 1)) * 100}%">{stop.label}</span>
            {/each}
          </div>
        </div>
      </div>

      <div class="audio-piece audio-spatial-tile" style="--i:5">
        <button
          type="button"
          class="audio-spatial-head"
          role="switch"
          aria-checked={spatialEnabled}
          aria-label="Spatial audio"
          disabled={!dspCaps.spatial}
          title={dspCaps.spatial ? undefined : dspCaps.detail}
          onclick={() => applySpatialEnabled(!spatialEnabled)}
        >
          <span class="audio-icon-well"><Icon name="headset" size={20} /></span>
          <span class="audio-spatial-copy">
            <span class="audio-tile-title">Spatial width</span>
            <span class="audio-tile-sub">{spatialEnabled ? `${Math.round(spatialWidth * 100)}% stereo widening` : `Off · ${Math.round(spatialWidth * 100)}% preset`}</span>
          </span>
          <span class="audio-switch" class:on={spatialEnabled} aria-hidden="true">
            <span class="audio-switch-knob">{#if spatialEnabled}<span class="audio-switch-red"></span>{/if}</span>
          </span>
        </button>
        <div class="audio-spatial-slider-row">
          <span class="audio-spatial-edge" aria-hidden="true">0%</span>
          <input
            type="range"
            class="audio-spatial-slider"
            min="0"
            max="100"
            step="1"
            value={Math.round(spatialWidth * 100)}
            aria-label="Spatial width"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(spatialWidth * 100)}
            aria-valuetext={`${Math.round(spatialWidth * 100)}%`}
            disabled={!dspCaps.spatial}
            style="--spatial-fill:{spatialWidth * 100}%"
            oninput={(e) => previewSpatialWidth(Number((e.currentTarget as HTMLInputElement).value))}
            onchange={(e) => commitSpatialWidth(Number((e.currentTarget as HTMLInputElement).value))}
          />
          <span class="audio-spatial-value">{Math.round(spatialWidth * 100)}%</span>
        </div>
      </div>

      <button class="audio-piece audio-eq-tile" style="--i:6" disabled={!dspCaps.eq} title={dspCaps.eq ? undefined : dspCaps.detail} onclick={openEqualizer}>
        <span class="audio-icon-well"><Icon name="sliders" size={20} /></span>
        <span class="audio-eq-copy">
          <span class="audio-tile-title">Equalizer</span>
          <span class="audio-tile-sub">{eqPresetName} · 10 bands</span>
        </span>
        <span class="audio-eq-chev" aria-hidden="true"><Icon name="chevron-right" size={18} /></span>
      </button>
    </div>
  {/if}

  {#if showEffects && sleepOpen}
    <button class="sleep-scrim" aria-label="Close sleep timer options" onclick={() => (sleepOpen = false)}></button>
    <div class="sleep-menu" role="menu" aria-label="Sleep timer options">
      {#each [{ label: "Off", value: "off" as const, on: sleepKind === "off" }, ...SLEEP_PRESETS.map((n) => ({ label: n === 60 ? "1 hour" : `${n} min`, value: n as number, on: sleepKind === "time" && sleepMinutes === n })), { label: "End of track", value: "end" as const, on: sleepKind === "end" }] as opt}
        <button
          class="sleep-row"
          class:on={opt.on}
          role="menuitemradio"
          aria-checked={opt.on}
          onclick={() => pickSleep(opt.value)}
        >
          <span>{opt.label}</span>
          {#if opt.on}<Icon name="checkmark" size={16} />{/if}
        </button>
      {/each}
    </div>
  {/if}
</div>


<style>
  .player-view {
    position: relative;
    height: 100%;
    width: 100%;
    background: var(--bg, #0a0a0a);
    overflow: hidden;
    color: var(--text, #f2f2ee);
    animation: viewIn 320ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
  }

  .player-view.landscape {
    height: 100%;
  }

  .bg-wrap {
    position: absolute;
    inset: 0;
    z-index: 0;
    pointer-events: none;
    transition: opacity 220ms ease;
  }

  .inset-probe {
    position: fixed;
    top: 0;
    left: 0;
    width: 0;
    height: 0;
    visibility: hidden;
    pointer-events: none;
    padding: env(safe-area-inset-top, 0px) env(safe-area-inset-right, 0px) env(safe-area-inset-bottom, 0px)
      env(safe-area-inset-left, 0px);
  }

  .video-stage {
    position: absolute;
    z-index: 5;
    max-width: calc(100% - 32px);
    max-height: calc(100% - 32px);
    aspect-ratio: 16 / 9;
    box-sizing: border-box;
    background: #000;
    border: 1px solid var(--chrome-border-strong, rgba(255, 255, 255, 0.12));
    border-radius: calc(16px * var(--disc-scale, 1));
    overflow: hidden;
    pointer-events: auto;
    box-shadow: 0 18px 48px rgba(0, 0, 0, 0.45);
    animation: fadeIn 320ms ease-out both;
  }

  .video-stage.fullscreen {
    z-index: 70;
    inset: 0;
    max-width: none;
    max-height: none;
    aspect-ratio: auto;
    border: none;
    border-radius: 0;
    background: #000;
    box-shadow: none;
  }

  .player-view.landscape .video-stage {
    border-radius: calc(18px * var(--disc-scale, 1));
  }

  .player-view.wide .video-stage {
    border-radius: calc(22px * var(--disc-scale, 1));
  }

  .video-stage :global(video) {
    position: relative;
    z-index: 0;
    width: 100%;
    height: 100%;
    display: block;
    object-fit: contain;
    background: #000;
    border-radius: inherit;
    pointer-events: none;
  }

  .video-stage.fullscreen :global(video) {
    border-radius: 0;
  }

  .video-stage-hit {
    position: absolute;
    inset: 0;
    z-index: 1;
    width: 100%;
    height: 100%;
    margin: 0;
    padding: 0;
    border: none;
    background: transparent;
    cursor: pointer;
    appearance: none;
    -webkit-tap-highlight-color: transparent;
  }

  .video-fs-ui {
    position: absolute;
    inset: 0;
    z-index: 2;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    box-sizing: border-box;
    color: #f7f7f4;
    pointer-events: none;
    opacity: 1;
    transition: opacity 180ms ease;
    background:
      linear-gradient(to bottom, rgba(0, 0, 0, 0.62) 0%, rgba(0, 0, 0, 0) 26%, rgba(0, 0, 0, 0) 66%, rgba(0, 0, 0, 0.72) 100%);
  }

  .video-fs-ui.hidden {
    opacity: 0;
  }

  .video-fs-ui.hidden .video-fs-btn,
  .video-fs-ui.hidden .video-fs-range {
    pointer-events: none;
  }

  .video-fs-top,
  .video-fs-center,
  .video-fs-bottom {
    display: flex;
    align-items: center;
    pointer-events: none;
  }

  .video-fs-top {
    gap: 12px;
    padding: calc(14px + env(safe-area-inset-top, 0px)) 18px 0 calc(14px + env(safe-area-inset-left, 0px));
  }

  .video-fs-center {
    justify-content: center;
    gap: 26px;
  }

  .video-fs-bottom {
    gap: 12px;
    padding: 0 calc(18px + env(safe-area-inset-right, 0px)) calc(20px + env(safe-area-inset-bottom, 0px)) calc(18px + env(safe-area-inset-left, 0px));
  }

  .video-fs-meta {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .video-fs-title,
  .video-fs-artist {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .video-fs-title {
    font-size: 15px;
    font-weight: 700;
    line-height: 1.25;
  }

  .video-fs-artist {
    font-size: 12px;
    opacity: 0.72;
    line-height: 1.25;
  }

  .video-fs-btn {
    pointer-events: auto;
    flex-shrink: 0;
    width: 46px;
    height: 46px;
    border: 1px solid rgba(255, 255, 255, 0.14);
    border-radius: 50%;
    background: rgba(18, 18, 20, 0.55);
    color: #fff;
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    backdrop-filter: blur(14px);
    -webkit-backdrop-filter: blur(14px);
    transition: transform 120ms cubic-bezier(0.2, 0, 0, 1), background-color 160ms ease;
  }

  .video-fs-btn:active {
    transform: scale(0.92);
  }

  .video-fs-btn.big {
    width: 64px;
    height: 64px;
  }

  .video-fs-btn.big.play {
    width: 76px;
    height: 76px;
    border-color: rgba(255, 255, 255, 0.24);
    background: rgba(242, 242, 238, 0.94);
    color: #111;
  }

  @media (hover: hover) and (pointer: fine) {
    .video-fs-btn:hover {
      background: rgba(40, 40, 44, 0.72);
    }
    .video-fs-btn.big.play:hover {
      background: #fff;
    }
  }

  .video-fs-time {
    flex-shrink: 0;
    width: 42px;
    font-size: 12px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    text-align: center;
    text-shadow: 0 1px 6px rgba(0, 0, 0, 0.6);
  }

  .video-fs-range {
    pointer-events: auto;
    flex: 1;
    min-width: 0;
    height: 28px;
    accent-color: #f2f2ee;
    cursor: pointer;
  }

  /* --- Disc --- */
  .disc-layer {
    position: absolute;
    left: 0;
    top: 0;
    width: 0;
    height: 0;
    z-index: 1;
    pointer-events: auto;
    touch-action: none;
    transform: translate(var(--cx), var(--cy));
    animation: discIn 560ms var(--ease-spring, cubic-bezier(0.22, 1, 0.36, 1)) both;
  }

  .disc-ghost {
    z-index: 2;
    pointer-events: none;
    animation: none;
    will-change: transform, opacity;
  }

  .disc-ghost .label-content {
    animation: none;
  }

  .disc-under {
    position: absolute;
    background: radial-gradient(circle closest-side at 50% 50%, var(--vinyl-1, #1b1b1d) 0%, var(--vinyl-2, #0d0d0e) 70%, var(--vinyl-3, #050505) 100%);
    box-shadow: 0 0 60px 12px rgba(0, 0, 0, 0.5);
  }

  .disc-under::before {
    content: "";
    position: absolute;
    inset: 0;
    border-radius: 50%;
    background: repeating-radial-gradient(
      circle closest-side at 50% 50%,
      transparent 0 4px,
      var(--chrome-fill-soft) 4px 5px
    );
    -webkit-mask: radial-gradient(
      circle closest-side,
      transparent 0 calc(92% + 4px),
      #000 calc(92% + 5px) calc(100% - 1px),
      transparent 100%
    );
    mask: radial-gradient(
      circle closest-side,
      transparent 0 calc(92% + 4px),
      #000 calc(92% + 5px) calc(100% - 1px),
      transparent 100%
    );
  }

  .disc-under::after {
    content: "";
    position: absolute;
    inset: 0;
    border-radius: 50%;
    background: transparent;
    box-shadow: inset 0 0 0 1px var(--chrome-fill);
  }

  .spindle {
    position: absolute;
    left: 0;
    top: 0;
    width: 0;
    height: 0;
    transition: opacity 180ms ease;
  }

  .disc-label {
    position: absolute;
    overflow: hidden;
    will-change: transform;
  }

  .label-content {
    position: absolute;
    inset: 0;
    border-radius: inherit;
    overflow: hidden;
    display: flex;
    align-items: center;
    justify-content: center;
    animation: labelFade 380ms cubic-bezier(0.33, 1, 0.68, 1) both;
  }

  .label-content img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
    border-radius: inherit;
  }

  .disc-over {
    position: absolute;
    left: 0;
    top: 0;
    width: 0;
    height: 0;
  }

  .ring {
    position: absolute;
    border-radius: 50%;
    box-sizing: border-box;
  }

  /* --- Curved progress arc --- */
  .arc-svg {
    position: absolute;
    inset: 0;
    z-index: 3;
    pointer-events: none;
    touch-action: none;
    overflow: visible;
    animation: fadeIn 520ms ease-out both;
  }

  .arc-hit {
    pointer-events: stroke;
    cursor: pointer;
    touch-action: none;
    -webkit-touch-callout: none;
    outline: none;
  }

  .arc-label {
    position: absolute;
    left: 0;
    top: 0;
    width: 0;
    height: 0;
    z-index: 4;
    pointer-events: none;
    animation: fadeIn 520ms ease-out both;
  }

  .arc-label span {
    position: absolute;
    bottom: -3px;
    width: 120px;
    white-space: nowrap;
    font-size: 12px;
    font-weight: 600;
    color: var(--ink-bright);
    font-variant-numeric: tabular-nums;
    line-height: 1;
  }

  .arc-label.start span {
    left: 0;
  }

  .arc-label.end span {
    right: 0;
    text-align: right;
  }

  /* --- Grabber --- */
  .grabber-wrap {
    position: absolute;
    left: 0;
    right: 0;
    z-index: 6;
    display: flex;
    justify-content: center;
    pointer-events: none;
    animation: fadeDown 380ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
  }

  .grabber-btn {
    touch-action: none;
    width: 88px;
    height: 44px;
    display: flex;
    align-items: center;
    justify-content: center;
    border: none;
    border-radius: 22px;
    background: transparent;
    cursor: pointer;
    pointer-events: auto;
    transition: transform 120ms cubic-bezier(0.2, 0, 0, 1), opacity 140ms ease;
  }

  .grabber-btn:active {
    transform: scale(0.94);
  }

  .grabber {
    width: 40px;
    height: 5px;
    border-radius: 3px;
    background: var(--chrome-fill-strong);
  }

  /* --- Left icon column --- */
  .icons-col {
    position: absolute;
    z-index: 6;
    display: flex;
    flex-direction: column;
    gap: 8px;
    animation: fadeUp 420ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) 80ms both;
  }

  .icons-row {
    display: flex;
    align-items: center;
    gap: 4px;
    flex-shrink: 0;
  }

  .col-btn {
    position: relative;
    width: 44px;
    height: 44px;
    border: none;
    border-radius: 50%;
    background: transparent;
    color: var(--ink-bright);
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition:
      transform 120ms cubic-bezier(0.2, 0, 0, 1),
      color 160ms ease,
      background-color 160ms ease;
  }

  .col-btn:active {
    transform: scale(0.9);
  }

  .col-btn.active {
    color: var(--accent, #f2f2ee);
  }

  .col-btn.toggle-on {
    color: var(--on-red);
    background: var(--accent-red, #ff453a);
    box-shadow:
      0 0 0 2px var(--chrome-border-strong),
      0 6px 18px rgba(255, 69, 58, 0.42),
      inset 0 1px 0 var(--chrome-border-strong);
  }

  @media (hover: hover) and (pointer: fine) {
    .col-btn:hover {
      color: var(--text, #f2f2ee);
      background: var(--chrome-fill-strong);
    }

    .col-btn.toggle-on:hover {
      color: var(--on-red);
      background: var(--accent-red, #ff453a);
    }
  }

  /* --- Vertical volume --- */
  .vol-rail {
    position: absolute;
    z-index: 6;
    width: 40px;
    height: 230px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    animation: fadeUp 420ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) 120ms both;
  }

  .vol-sign {
    width: 44px;
    height: 44px;
    margin: 0 -2px;
    border: none;
    border-radius: 22px;
    background: transparent;
    color: var(--ink-bright);
    font-size: 15px;
    font-weight: 700;
    line-height: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    flex-shrink: 0;
    transition: transform 120ms cubic-bezier(0.2, 0, 0, 1), color 150ms ease;
  }

  .vol-sign:active {
    transform: scale(0.9);
    color: var(--text, #f2f2ee);
  }

  @media (hover: hover) and (pointer: fine) {
    .vol-sign:hover {
      color: var(--text, #f2f2ee);
    }
  }

  .vol-track {
    position: relative;
    flex: 1;
    width: 44px;
    margin: 0 -2px;
    display: flex;
    justify-content: center;
    cursor: pointer;
    touch-action: none;
    border-radius: 22px;
  }

  .vol-line {
    width: 6px;
    height: 100%;
    border-radius: 3px;
    background: var(--chrome-border-strong);
    transition: transform 160ms cubic-bezier(0.22, 1, 0.36, 1);
  }

  .vol-fill {
    position: absolute;
    bottom: 0;
    left: 50%;
    width: 6px;
    margin-left: -3px;
    border-radius: 3px;
    background: var(--chrome-fill-stronger);
    pointer-events: none;
    transition:
      height 120ms cubic-bezier(0.23, 1, 0.32, 1),
      transform 160ms cubic-bezier(0.22, 1, 0.36, 1);
  }

  .vol-track:active .vol-line,
  .vol-track:active .vol-fill {
    transform: scaleX(1.6);
  }

  /* --- Track info --- */
  .info {
    position: absolute;
    z-index: 5;
    text-align: center;
    pointer-events: none;
    animation: fadeUp 420ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) 140ms both;
  }

  .artist-link-btn {
    display: block;
    width: 100%;
    max-width: 100%;
    border: none;
    background: none;
    padding: 0;
    margin: 0;
    font: inherit;
    color: inherit;
    text-align: inherit;
    cursor: pointer;
    pointer-events: auto;
    -webkit-tap-highlight-color: transparent;
  }

  .artist-link-btn:hover:not(:disabled) {
    color: var(--text);
    text-decoration: underline;
    text-underline-offset: 2px;
  }

  .artist-link-btn:disabled {
    cursor: default;
  }

  .info-artist {
    font-size: 14px;
    font-weight: 600;
    color: var(--ink-bright);
    line-height: 1.15;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .info-title-row {
    display: flex;
    align-items: center;
    min-width: 0;
    margin-top: 2px;
  }

  .info .info-title-row {
    justify-content: center;
  }

  .info-title-row .info-title {
    flex: 0 1 auto;
    min-width: 0;
    margin-top: 0;
  }

  .info-title {
    font-size: 24px;
    font-weight: 800;
    letter-spacing: -0.3px;
    color: var(--text, #f2f2ee);
    margin-top: 2px;
    line-height: 1.12;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .info-title.small {
    font-size: 20px;
  }

  /* --- Glass pill + transport --- */
  .ctl-wrap {
    position: absolute;
    left: 0;
    right: 0;
    z-index: 6;
    display: flex;
    justify-content: center;
    pointer-events: none;
    animation: fadeUp 420ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) 180ms both;
  }

  .ctl-wrap > * {
    pointer-events: auto;
  }

  .frost {
    position: relative;
    border: 1px solid var(--chrome-fill-stronger);
    overflow: hidden;
    box-sizing: border-box;
  }

  .frost::before {
    content: "";
    position: absolute;
    inset: 0;
    border-radius: inherit;
    background: var(--frost-tint, rgba(8, 8, 14, 0.32));
    pointer-events: none;
  }

  .frost::after {
    content: "";
    position: absolute;
    top: 0;
    left: calc(var(--r, 22px) * 0.6);
    right: calc(var(--r, 22px) * 0.6);
    height: 1px;
    background: var(--chrome-border-strong);
    pointer-events: none;
  }

  .pill {
    --r: 23px;
    display: inline-flex;
    align-items: center;
    height: 46px;
    padding: 0 8px;
    border-radius: 23px;
    animation: fadeUp 420ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) 220ms both;
  }

  .pill-cell {
    position: relative;
    z-index: 1;
    width: 52px;
    height: 46px;
    border: none;
    border-radius: 16px;
    background: transparent;
    color: var(--text, #f2f2ee);
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition: transform 120ms cubic-bezier(0.2, 0, 0, 1), color 160ms ease, background-color 160ms ease;
  }

  .pill-cell:active {
    transform: scale(0.9);
  }

  .pill-cell.on,
  .pill-cell.active {
    color: var(--accent, #f2f2ee);
  }

  .video-cell.on {
    color: var(--accent, #f2f2ee);
  }

  @media (hover: hover) and (pointer: fine) {
    .pill-cell:hover {
      background: var(--chrome-fill);
    }
    .pill-cell:not(.on):not(.active):hover {
      color: var(--accent, #f2f2ee);
    }
  }

  .pill-sep {
    position: relative;
    z-index: 1;
    width: 1px;
    height: 20px;
    background: var(--chrome-border-strong);
    flex-shrink: 0;
  }

  .controls {
    --r: 22px;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 6px;
    border-radius: 22px;
    animation: fadeUp 420ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) 240ms both;
  }

  .ctl-btn {
    position: relative;
    z-index: 1;
    width: 62px;
    height: 56px;
    box-sizing: border-box;
    border: none;
    border-radius: 16px;
    background: transparent;
    color: var(--text, #f2f2ee);
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition:
      transform 120ms cubic-bezier(0.2, 0, 0, 1),
      background-color 160ms ease,
      opacity 140ms ease;
  }

  .ctl-btn:active {
    transform: scale(0.94);
  }

  .ctl-btn.play {
    background: var(--accent);
    color: var(--on-accent);
    border: 1px solid var(--chrome-border-strong);
  }

  .play-glyph-wrap {
    position: relative;
    width: 28px;
    height: 28px;
    display: block;
  }

  .pg {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    transition:
      opacity 200ms cubic-bezier(0.23, 1, 0.32, 1),
      transform 220ms cubic-bezier(0.23, 1, 0.32, 1);
  }

  .pg-play {
    opacity: 1;
    transform: scale(1) rotate(0deg);
  }

  .pg-pause {
    opacity: 0;
    transform: scale(0.65) rotate(90deg);
  }

  .play-glyph-wrap.playing .pg-play {
    opacity: 0;
    transform: scale(0.65) rotate(-90deg);
  }

  .play-glyph-wrap.playing .pg-pause {
    opacity: 1;
    transform: scale(1) rotate(0deg);
  }

  @media (hover: hover) and (pointer: fine) {
    .ctl-btn:not(.play):hover {
      background: var(--chrome-fill-strong);
    }
    .ctl-btn.play:hover {
      background: var(--accent-hover);
    }
  }

  /* --- Landscape right panel --- */
  .land-panel {
    position: absolute;
    top: 0;
    bottom: 0;
    z-index: 6;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    animation: fadeUp 420ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
  }

  .land-panel .grabber-wrap {
    position: static;
    flex-shrink: 0;
    animation: none;
  }

  .land-panel .grabber-btn {
    height: 34px;
  }

  .land-top {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
    min-height: 44px;
  }

  .land-info {
    flex: 1;
    min-width: 0;
    opacity: 0;
    transform: translateY(18px);
    transition:
      opacity 260ms cubic-bezier(0.23, 1, 0.32, 1),
      transform 260ms cubic-bezier(0.23, 1, 0.32, 1);
  }

  .land-panel.lyrics-open .land-info {
    opacity: 1;
    transform: translateY(0);
  }

  .land-center {
    position: relative;
    flex: 1;
    min-height: 0;
    margin-top: 4px;
    display: flex;
    align-items: stretch;
  }

  .land-big {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    justify-content: center;
    pointer-events: none;
    opacity: 1;
    transform: scale(1);
    transition:
      opacity 260ms cubic-bezier(0.23, 1, 0.32, 1),
      transform 260ms cubic-bezier(0.23, 1, 0.32, 1);
  }

  .land-panel.lyrics-open .land-big {
    opacity: 0;
    transform: scale(0.96);
  }

  .big-artist {
    font-size: 16px;
    font-weight: 600;
    color: var(--ink-bright);
    line-height: 1.2;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .big-title-row {
    display: flex;
    align-items: center;
    min-width: 0;
    margin-top: 2px;
  }

  .big-title-row .big-title {
    flex: 0 1 auto;
    min-width: 0;
    margin-top: 0;
  }

  .big-title {
    font-size: 30px;
    font-weight: 800;
    letter-spacing: -0.3px;
    line-height: 1.1;
    color: var(--text, #f2f2ee);
    margin-top: 2px;
    text-align: left;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  .land-lyrics {
    position: absolute;
    inset: 0;
    overflow-y: auto;
    overflow-x: hidden;
    padding: 0 20px;
    opacity: 0;
    transform: translateY(18px);
    pointer-events: none;
    scrollbar-width: none;
    overscroll-behavior: contain;
    mask-image: linear-gradient(
      to bottom,
      transparent 0,
      #000 28px,
      #000 calc(100% - 28px),
      transparent 100%
    );
    -webkit-mask-image: linear-gradient(
      to bottom,
      transparent 0,
      #000 28px,
      #000 calc(100% - 28px),
      transparent 100%
    );
    transition:
      opacity 260ms cubic-bezier(0.23, 1, 0.32, 1),
      transform 260ms cubic-bezier(0.23, 1, 0.32, 1);
  }

  .land-lyrics::-webkit-scrollbar {
    display: none;
  }

  .land-panel.lyrics-open .land-lyrics {
    opacity: 1;
    transform: translateY(0);
    pointer-events: auto;
  }

  .land-lyrics .lyrics-empty {
    padding-top: 28%;
  }

  .land-bottom {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 12px;
    flex-shrink: 0;
    margin-top: 6px;
  }

  .land-bottom .pill,
  .land-bottom .controls {
    animation: none;
  }

  .land-bottom .ctl-btn {
    width: 52px;
    height: 46px;
  }

  .land-bottom .play-glyph-wrap {
    width: 26px;
    height: 26px;
  }

  @media (orientation: landscape) and (max-width: 620px) {
    .land-bottom {
      flex-direction: column;
      gap: 6px;
    }
  }

  .player-view.wide .land-bottom {
    gap: 18px;
    margin-top: 10px;
  }

  .player-view.wide .land-bottom .pill {
    --r: 34px;
    height: 68px;
    padding: 0 12px;
    border-radius: 34px;
  }

  .player-view.wide .land-bottom .pill-cell {
    width: 76px;
    height: 64px;
    border-radius: 24px;
  }

  .player-view.wide .land-bottom .pill-cell :global(svg) {
    width: 32px;
    height: 32px;
  }

  .player-view.wide .land-bottom .pill-sep {
    height: 30px;
  }

  .player-view.wide .land-bottom .controls {
    --r: 34px;
    gap: 10px;
    padding: 9px;
    border-radius: 34px;
  }

  .player-view.wide .land-bottom .ctl-btn {
    width: 86px;
    height: 72px;
    border-radius: 24px;
  }

  .player-view.wide .land-bottom .ctl-btn :global(svg) {
    width: 34px;
    height: 34px;
  }

  .player-view.wide .land-bottom .play-glyph-wrap {
    width: 42px;
    height: 42px;
  }

  .player-view.wide .land-bottom .play-glyph-wrap :global(svg) {
    width: 40px;
    height: 40px;
  }

  /* --- Overlays --- */
  .overlay-backdrop {
    position: fixed;
    inset: 0;
    z-index: 40;
    background: var(--scrim);
    animation: fadeIn 200ms linear both;
  }

  .overlay-panel {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 50;
    max-height: 82dvh;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    padding: 10px 18px calc(26px + env(safe-area-inset-bottom, 0px));
    border-radius: 26px 26px 0 0;
    border: 1px solid var(--border, #262626);
    border-bottom: none;
    background: var(--float, #1c1c1c);
    box-shadow: var(--shadow-float), 0 -18px 48px rgba(0, 0, 0, 0.42);
    animation: sheet 280ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
  }

  .sheet-grabber {
    width: 42px;
    height: 5px;
    border-radius: 3px;
    background: var(--chrome-border-strong);
    margin: 0 auto 10px;
    flex-shrink: 0;
  }

  .overlay-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 12px;
    flex-shrink: 0;
  }

  .eyebrow {
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 1.8px;
    color: var(--text-2, #8c8c87);
    line-height: 1.2;
  }

  .eyebrow.red {
    color: var(--accent-red, #ff453a);
  }

  .overlay-title {
    font-size: 23px;
    font-weight: 700;
    margin: 1px 0 0;
    line-height: 1.1;
  }

  .icon-btn {
    width: 44px;
    height: 44px;
    flex-shrink: 0;
    border: none;
    border-radius: 50%;
    background: var(--surface, #1a1a1a);
    box-shadow: var(--shadow-up);
    color: var(--text, #f2f2ee);
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition:
      transform 120ms cubic-bezier(0.2, 0, 0, 1),
      box-shadow 160ms ease,
      background-color 160ms ease;
  }

  .icon-btn:active {
    transform: scale(0.92);
    box-shadow: var(--shadow-dn);
  }

  @media (hover: hover) and (pointer: fine) {
    .icon-btn:hover {
      background: var(--chrome-fill-strong);
    }
  }

  /* Inline lyrics (vinyl) */
  .lyrics-inline {
    position: absolute;
    left: 0;
    right: 0;
    z-index: 4;
    overflow-y: auto;
    overflow-x: hidden;
    padding: 0 20px;
    scrollbar-width: none;
    -webkit-overflow-scrolling: touch;
    overscroll-behavior: contain;
    mask-image: linear-gradient(
      to bottom,
      transparent 0,
      #000 28px,
      #000 calc(100% - 28px),
      transparent 100%
    );
    -webkit-mask-image: linear-gradient(
      to bottom,
      transparent 0,
      #000 28px,
      #000 calc(100% - 28px),
      transparent 100%
    );
  }

  .lyrics-inline::-webkit-scrollbar {
    display: none;
  }

  .lyrics-spacer {
    height: 50%;
  }

  .lyrics-spacer.end {
    height: 80%;
  }

  .lyrics-inline .lyrics-spacer {
    height: 30px;
  }

  .lyrics-inline.synced .lyrics-spacer {
    height: 50%;
  }

  .lyrics-inline .lyrics-spacer.end {
    height: 80%;
  }

  .lyrics-skeleton {
    display: flex;
    flex-direction: column;
    gap: 35px;
    padding-top: 40px;
  }

  .lyrics-skeleton-block {
    display: flex;
    flex-direction: column;
    gap: 15px;
  }

  .lyrics-skeleton-bar {
    position: relative;
    display: block;
    height: 26px;
    border-radius: 4px;
    background: rgba(255, 255, 255, 0.1);
    overflow: hidden;
  }

  .lyrics-skeleton-bar::after {
    content: "";
    position: absolute;
    top: 0;
    bottom: 0;
    left: 0;
    width: 45%;
    background: linear-gradient(
      90deg,
      rgba(255, 255, 255, 0.1) 0%,
      rgba(255, 255, 255, 0.26) 50%,
      rgba(255, 255, 255, 0.1) 100%
    );
    animation: lyricSkeleton 1400ms linear infinite;
  }

  @keyframes lyricSkeleton {
    0% {
      transform: translateX(-100%);
    }
    100% {
      transform: translateX(calc(100% / 0.45 + 100%));
    }
  }

  .lyrics-loading,
  .lyrics-empty {
    min-height: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 12px;
    text-align: center;
    color: var(--ink-soft);
    font-size: 16px;
    font-weight: 600;
  }

  .lyrics-loading.compact,
  .lyrics-empty.compact {
    min-height: 0;
    padding: 13vh 0 0;
  }

  .lyrics-loading-dots {
    display: inline-flex;
    align-items: flex-end;
    gap: 6px;
    height: 22px;
  }

  .lyrics-loading-dots i {
    display: block;
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--chrome-fill-stronger);
    animation: lyricDot 1.1s ease-in-out infinite;
  }

  .lyrics-loading-dots i:nth-child(2) {
    animation-delay: 0.16s;
  }

  .lyrics-loading-dots i:nth-child(3) {
    animation-delay: 0.32s;
  }

  @keyframes lyricDot {
    0%,
    100% {
      transform: translateY(0);
      opacity: 0.35;
    }
    40% {
      transform: translateY(-6px);
      opacity: 1;
    }
  }

  .lyrics-empty-title {
    font-size: 22px;
    font-weight: 800;
    color: var(--text, #f2f2ee);
  }


  /* Queue */
  .queue-panel {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 56;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    width: 100%;
    max-height: 72dvh;
    padding: 10px calc(16px + env(safe-area-inset-right, 0px)) calc(18px + env(safe-area-inset-bottom, 0px))
      calc(16px + env(safe-area-inset-left, 0px));
    border-radius: 24px 24px 0 0;
    border: 1px solid var(--chrome-fill-stronger);
    border-bottom: none;
    background: var(--glass-chrome);
    -webkit-backdrop-filter: blur(calc(32px * var(--bg-blur-scale, 1))) saturate(160%);
    backdrop-filter: blur(calc(32px * var(--bg-blur-scale, 1))) saturate(160%);
    box-shadow:
      0 -12px 48px rgba(0, 0, 0, 0.52),
      inset 0 1px 0 var(--chrome-border-strong);
    animation: queueDrawerUp 300ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
  }

  .queue-panel .sheet-grabber {
    background: var(--chrome-border-strong);
  }

  .queue-header {
    margin-bottom: 10px;
  }

  .queue-head-copy {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .queue-title-row {
    display: flex;
    align-items: baseline;
    gap: 10px;
    min-width: 0;
  }

  .queue-count {
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.4px;
    color: var(--ink-muted);
    white-space: nowrap;
  }

  .queue-head-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
  }

  .queue-panel .icon-btn {
    background: var(--chrome-fill-strong);
    border: 1px solid var(--chrome-fill-strong);
    box-shadow: inset 0 1px 0 var(--chrome-fill-stronger);
  }

  .queue-panel .text-btn {
    min-height: 40px;
    padding: 0 14px;
    border: 1px solid var(--chrome-fill-strong);
    border-radius: 999px;
    background: var(--chrome-fill);
    color: var(--ink-bright);
    font-size: 12px;
    letter-spacing: 0.2px;
    white-space: nowrap;
  }

  .text-btn {
    min-height: 44px;
    padding: 0 12px;
    border: none;
    border-radius: 14px;
    background: transparent;
    color: var(--text-2, #8c8c87);
    font-size: 13px;
    font-weight: 700;
    cursor: pointer;
    transition: transform 120ms cubic-bezier(0.2, 0, 0, 1), color 160ms ease, background-color 160ms ease;
  }

  .text-btn:active {
    transform: scale(0.95);
  }

  @media (hover: hover) and (pointer: fine) {
    .text-btn:hover {
      color: var(--text, #f2f2ee);
      background: var(--chrome-fill);
    }
  }

  .queue-more {
    display: flex;
    justify-content: center;
    flex-shrink: 0;
    padding: 6px 0 4px;
  }

  .queue-panel .queue-more-btn {
    min-height: 40px;
    padding: 0 18px;
  }

  .queue-more .text-btn:disabled {
    opacity: 0.55;
    cursor: default;
  }

  .queue-list {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    -webkit-overflow-scrolling: touch;
    scrollbar-width: thin;
    scrollbar-color: var(--chrome-border-strong) transparent;
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 10px 12px 14px;
    border-radius: 20px;
    background: var(--chrome-fill-soft);
    border: 1px solid var(--chrome-fill);
    box-shadow: inset 0 1px 0 var(--chrome-fill-soft);
  }

  .queue-list::-webkit-scrollbar {
    width: 6px;
  }

  .queue-list::-webkit-scrollbar-thumb {
    background: var(--chrome-border-strong);
    border-radius: 999px;
  }

  .queue-list::-webkit-scrollbar-track {
    background: transparent;
  }

  .queue-item {
    position: relative;
    display: flex;
    align-items: center;
    gap: 2px;
    flex-shrink: 0;
    min-height: 62px;
    padding: 4px 4px 4px 0;
    border-radius: 18px;
    border: 1px solid var(--chrome-fill);
    background: var(--chrome-fill-soft);
    box-shadow: inset 0 1px 0 var(--chrome-fill);
    transition: background-color 160ms ease, border-color 160ms ease, box-shadow 180ms ease;
  }

  .queue-item:focus-within {
    border-color: var(--chrome-border-strong);
    background: var(--chrome-fill);
  }

  .queue-item:active {
    background: var(--chrome-fill-strong);
  }

  .queue-item.current {
    border-color: rgba(255, 69, 58, 0.32);
    background: linear-gradient(
      100deg,
      rgba(255, 69, 58, 0.16),
      var(--chrome-fill) 58%,
      var(--chrome-fill-soft)
    );
    box-shadow:
      0 6px 16px rgba(0, 0, 0, 0.26),
      inset 0 1px 0 var(--chrome-fill-strong);
  }

  .queue-item.current::before {
    content: "";
    position: absolute;
    left: 0;
    top: 14px;
    bottom: 14px;
    width: 3px;
    border-radius: 0 3px 3px 0;
    background: var(--accent-red, #ff453a);
    box-shadow: 0 0 12px rgba(255, 69, 58, 0.55);
  }

  @media (hover: hover) and (pointer: fine) {
    .queue-item:not(.current):hover {
      background: var(--chrome-fill-strong);
      border-color: var(--chrome-fill-stronger);
    }
  }

  .queue-grip {
    width: 40px;
    height: 44px;
    flex-shrink: 0;
    border: none;
    border-radius: 12px;
    background: transparent;
    color: var(--ink-faint);
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: grab;
    touch-action: none;
    transition: color 140ms ease, background-color 140ms ease;
  }

  .queue-grip:active {
    cursor: grabbing;
    color: var(--ink-bright);
    background: var(--chrome-fill);
  }

  .queue-main {
    flex: 1;
    min-width: 0;
    min-height: 48px;
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 2px 6px 2px 2px;
    border: none;
    border-radius: 12px;
    background: transparent;
    color: inherit;
    text-align: left;
    cursor: pointer;
  }

  .queue-grip:focus-visible,
  .queue-main:focus-visible,
  .queue-remove:focus-visible,
  .queue-panel .text-btn:focus-visible,
  .queue-panel .icon-btn:focus-visible {
    outline: 2px solid rgba(255, 69, 58, 0.7);
    outline-offset: 2px;
  }

  .queue-art {
    position: relative;
    width: 48px;
    height: 48px;
    flex-shrink: 0;
    border-radius: 13px;
    overflow: hidden;
    display: flex;
    align-items: center;
    justify-content: center;
    background: linear-gradient(145deg, var(--knob), var(--panel-dark));
    box-shadow:
      0 8px 18px rgba(0, 0, 0, 0.35),
      inset 0 0 0 1px var(--chrome-fill-strong);
  }

  .queue-art img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .queue-art-fallback {
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--ink-faint);
  }

  .queue-art-playing {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    background: rgba(8, 8, 12, 0.48);
  }

  .queue-art-play-dot {
    width: 24px;
    height: 24px;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--chrome-fill-stronger);
    color: var(--text);
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.35);
  }

  .queue-info {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .queue-title {
    font-size: 15px;
    font-weight: 700;
    line-height: 1.18;
    color: var(--text);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .queue-item.current .queue-title {
    color: var(--text);
  }

  .queue-artist {
    font-size: 13px;
    color: var(--ink-soft);
    line-height: 1.2;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .queue-item.current .queue-artist {
    color: var(--ink-bright);
  }

  .queue-dur {
    min-width: 34px;
    flex-shrink: 0;
    text-align: right;
    font-size: 12px;
    font-weight: 600;
    color: var(--ink-muted);
    font-variant-numeric: tabular-nums;
  }

  .queue-item.current .queue-dur {
    color: var(--ink-bright);
  }

  .queue-remove {
    width: 42px;
    height: 42px;
    flex-shrink: 0;
    border: none;
    border-radius: 12px;
    background: transparent;
    color: var(--ink-muted);
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition: transform 120ms cubic-bezier(0.2, 0, 0, 1), color 150ms ease, background-color 150ms ease;
  }

  .queue-remove:active {
    transform: scale(0.9);
    color: var(--accent-red, #ff453a);
    background: rgba(255, 69, 58, 0.12);
  }

  @media (hover: hover) and (pointer: fine) {
    .queue-grip:hover {
      color: var(--ink-bright);
      background: var(--chrome-fill);
    }

    .queue-remove:hover {
      color: var(--accent-red, #ff453a);
      background: rgba(255, 69, 58, 0.12);
    }

    .queue-panel .text-btn:hover {
      color: var(--text, #f2f2ee);
      background: var(--chrome-fill-strong);
    }
  }

  .queue-empty {
    padding: 36px 16px 32px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    text-align: center;
  }

  .queue-empty-icon {
    width: 52px;
    height: 52px;
    margin-bottom: 4px;
    border-radius: 16px;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--ink-muted);
    background: var(--chrome-fill);
    border: 1px solid var(--chrome-fill-strong);
  }

  .queue-empty-title {
    font-size: 15px;
    font-weight: 700;
    color: var(--text);
  }

  .queue-empty-hint {
    max-width: 240px;
    font-size: 12.5px;
    line-height: 1.4;
    color: var(--ink-muted);
  }

  @media (pointer: coarse) {
    .queue-grip,
    .queue-remove {
      width: 44px;
      height: 44px;
    }

    .queue-panel .text-btn,
    .queue-panel .queue-more-btn {
      min-height: 44px;
    }
  }

  @keyframes queueDrawerUp {
    from {
      opacity: 0;
      transform: translateY(100%);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  @keyframes queueDrawerRight {
    from {
      opacity: 0;
      transform: translateX(100%);
    }
    to {
      opacity: 1;
      transform: translateX(0);
    }
  }

  @media (orientation: landscape) {
    .queue-panel {
      left: auto;
      right: 0;
      top: 0;
      bottom: 0;
      width: clamp(320px, 34vw, 430px);
      height: 100dvh;
      max-height: 100dvh;
      padding: calc(12px + env(safe-area-inset-top, 0px)) calc(16px + env(safe-area-inset-right, 0px))
        calc(18px + env(safe-area-inset-bottom, 0px)) 16px;
      border-radius: 24px 0 0 24px;
      border: 1px solid var(--chrome-fill-stronger);
      border-right: none;
      box-shadow:
        -16px 0 56px rgba(0, 0, 0, 0.52),
        inset 1px 0 0 var(--chrome-border-strong);
      animation: queueDrawerRight 320ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
    }

    .queue-panel .sheet-grabber {
      display: none;
    }
  }

  @media (min-width: 820px) {
    .queue-list {
      gap: 6px;
      padding: 10px 12px 14px;
      border-radius: 22px;
    }

    .queue-item {
      min-height: 66px;
      padding: 5px 6px 5px 0;
      gap: 4px;
    }

    .queue-grip {
      width: 40px;
    }

    .queue-main {
      gap: 14px;
      padding: 2px 8px 2px 4px;
    }

    .queue-art {
      width: 52px;
      height: 52px;
      border-radius: 14px;
    }

    .queue-title {
      font-size: 16px;
    }

    .queue-artist {
      font-size: 13px;
    }

    .queue-remove {
      width: 44px;
      height: 44px;
    }

    .queue-panel .text-btn {
      min-height: 40px;
    }
  }

  @media (orientation: landscape) and (max-height: 520px) {
    .queue-panel {
      padding: calc(8px + env(safe-area-inset-top, 0px)) calc(14px + env(safe-area-inset-right, 0px))
        calc(12px + env(safe-area-inset-bottom, 0px)) 14px;
    }

    .queue-header {
      margin-bottom: 6px;
    }

    .queue-panel .overlay-title {
      font-size: 20px;
    }

    .queue-list {
      gap: 4px;
      padding: 6px 8px 10px;
      border-radius: 18px;
    }

    .queue-item {
      min-height: 54px;
      padding: 3px 4px 3px 0;
      border-radius: 14px;
    }

    .queue-item.current {
      box-shadow:
        0 4px 12px rgba(0, 0, 0, 0.24),
        inset 0 1px 0 var(--chrome-fill-strong);
    }

    .queue-art {
      width: 42px;
      height: 42px;
      border-radius: 11px;
    }

    .queue-main {
      min-height: 42px;
      gap: 10px;
    }

    .queue-title {
      font-size: 14px;
    }

    .queue-artist {
      font-size: 12px;
    }

    .queue-grip {
      height: 42px;
    }

    .queue-remove {
      width: 40px;
      height: 40px;
    }

    .queue-panel .text-btn,
    .queue-panel .queue-more-btn {
      min-height: 36px;
      font-size: 12px;
    }

    .queue-more {
      padding: 4px 0 2px;
    }
  }

  /* Buttons shared by sheets */
  .chip-btn {
    min-height: 44px;
    padding: 0 16px;
    border: none;
    border-radius: 22px;
    background: var(--surface, #1a1a1a);
    box-shadow: var(--shadow-up);
    color: var(--text, #f2f2ee);
    font-size: 14px;
    font-weight: 700;
    cursor: pointer;
    transition:
      transform 120ms cubic-bezier(0.2, 0, 0, 1),
      box-shadow 160ms ease,
      background-color 160ms ease,
      color 160ms ease;
  }

  .chip-btn:active {
    transform: scale(0.95);
    box-shadow: var(--shadow-dn);
  }

  .pill-btn {
    min-height: 44px;
    padding: 0 18px;
    border: none;
    border-radius: 22px;
    background: var(--recessed, #030303);
    box-shadow: var(--shadow-dn);
    color: var(--text, #f2f2ee);
    font-size: 14px;
    font-weight: 700;
    cursor: pointer;
    transition: transform 120ms cubic-bezier(0.2, 0, 0, 1);
  }

  .pill-btn:active {
    transform: scale(0.95);
  }

  @media (hover: hover) and (pointer: fine) {
    .chip-btn:hover {
      background: var(--chrome-fill-strong);
    }
  }

  /* Equalizer */
  .eq-head-actions {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .eq-current {
    font-size: 13px;
    font-weight: 700;
    color: var(--text-2, #8c8c87);
  }

  .eq-panel {
    display: flex;
    flex-direction: column;
    gap: 14px;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 4px 6px 12px;
  }

  .eq-presets {
    display: flex;
    flex-wrap: nowrap;
    gap: 8px;
    overflow-x: auto;
    overflow-y: visible;
    padding: 4px 4px 14px;
    scrollbar-width: none;
    -webkit-overflow-scrolling: touch;
  }

  .eq-presets::-webkit-scrollbar {
    display: none;
  }

  .eq-chip {
    flex-shrink: 0;
    padding: 0 14px;
  }

  .eq-chip.active {
    background: var(--accent, #f2f2ee);
    color: var(--on-accent, #0a0a0a);
    box-shadow: none;
  }

  .eq-bands {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 12px 14px;
    border-radius: 20px;
    background: var(--recessed, #030303);
    box-shadow: var(--shadow-dn);
  }

  .eq-band {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 28px;
  }

  .eq-freq {
    width: 54px;
    flex-shrink: 0;
    font-size: 13px;
    font-weight: 700;
    color: var(--text-2, #8c8c87);
  }

  .eq-slider {
    -webkit-appearance: none;
    appearance: none;
    flex: 1;
    min-width: 0;
    height: 6px;
    border-radius: 3px;
    background: linear-gradient(
      to right,
      var(--accent, #f2f2ee) 0%,
      var(--accent, #f2f2ee) var(--eq-fill, 50%),
      rgba(255, 255, 255, 0.16) var(--eq-fill, 50%),
      var(--chrome-border-strong) 100%
    );
    outline: none;
    cursor: pointer;
  }

  .eq-slider::-webkit-slider-thumb {
    -webkit-appearance: none;
    appearance: none;
    width: 18px;
    height: 18px;
    border-radius: 9px;
    background: var(--knob, #242424);
    box-shadow: var(--shadow-knob), 0 0 0 1px rgba(255, 255, 255, 0.1);
    border: none;
    cursor: pointer;
  }

  .eq-slider::-moz-range-thumb {
    width: 18px;
    height: 18px;
    border-radius: 9px;
    background: var(--knob, #242424);
    box-shadow: var(--shadow-knob), 0 0 0 1px rgba(255, 255, 255, 0.1);
    border: none;
    cursor: pointer;
  }

  .eq-gain {
    width: 34px;
    flex-shrink: 0;
    text-align: right;
    font-size: 13px;
    color: var(--text-2, #8c8c87);
    font-variant-numeric: tabular-nums;
  }

  .eq-gain.pos {
    color: var(--text, #f2f2ee);
  }

  .eq-gain.neg {
    color: var(--accent-red, #ff453a);
  }

  .eq-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }

  .eq-scale {
    font-size: 12px;
    font-weight: 600;
    color: var(--text-2, #8c8c87);
    font-variant-numeric: tabular-nums;
  }

  /* Audio mode stack */
  .audio-stack {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 55;
    width: 100%;
    max-width: 438px;
    max-height: 100dvh;
    margin: 0 auto;
    box-sizing: border-box;
    padding: 10px 20px calc(30px + env(safe-area-inset-bottom, 0px));
    display: flex;
    flex-direction: column;
    gap: 12px;
    overflow-y: auto;
    overscroll-behavior: contain;
    scrollbar-width: none;
    animation: fadeIn 180ms ease-out both;
  }

  .audio-stack::-webkit-scrollbar {
    display: none;
  }

  .audio-stack:not(.dragging) {
    transition: transform 260ms cubic-bezier(0.22, 1, 0.36, 1);
  }

  .audio-piece {
    animation: audioRise 340ms cubic-bezier(0.2, 0.8, 0.2, 1) both;
    animation-delay: calc(var(--i, 0) * 40ms);
    flex-shrink: 0;
  }

  .audio-grab-zone {
    display: flex;
    justify-content: center;
    padding-top: 4px;
    touch-action: none;
    cursor: grab;
  }

  .audio-grabber-btn {
    width: 88px;
    height: 44px;
    border: none;
    border-radius: 22px;
    background: transparent;
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
  }

  .audio-grabber-btn:active {
    transform: scale(0.94);
  }

  .audio-grabber {
    width: 40px;
    height: 5px;
    border-radius: 3px;
    background: var(--chrome-fill-strong);
  }

  .audio-mode-pill {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 68px;
    padding: 12px 16px;
    border-radius: 28px;
    border: 1px solid var(--border, #262626);
    background: var(--surface, #1a1a1a);
    box-shadow: var(--shadow-up), 0 8px 20px rgba(0, 0, 0, 0.22);
    touch-action: none;
    cursor: grab;
  }

  .audio-icon-well {
    width: 42px;
    height: 42px;
    flex-shrink: 0;
    border-radius: 14px;
    background: var(--recessed, #030303);
    box-shadow: var(--shadow-dn);
    color: var(--text, #f2f2ee);
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .audio-pill-copy {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .audio-pill-title {
    font-size: 17px;
    font-weight: 700;
    line-height: 1.12;
    color: var(--text, #f2f2ee);
  }

  .audio-pill-sub {
    font-size: 13px;
    color: var(--text-2, #8c8c87);
    line-height: 1.2;
  }

  .audio-pill-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--accent-red, #ff453a);
    flex-shrink: 0;
  }

  .audio-row {
    position: relative;
    z-index: 6;
    display: flex;
    align-items: stretch;
    gap: 10px;
  }

  .audio-tile-wrap {
    position: relative;
    flex: 1;
    min-width: 0;
    display: flex;
  }

  .audio-tile {
    position: relative;
    width: 100%;
    height: 170px;
    box-sizing: border-box;
    padding: 16px;
    border-radius: 28px;
    border: 1px solid var(--border, #262626);
    background: var(--surface, #1a1a1a);
    box-shadow: var(--shadow-up), 0 8px 20px rgba(0, 0, 0, 0.22);
    color: var(--text, #f2f2ee);
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    text-align: left;
    cursor: pointer;
    transition:
      transform 140ms cubic-bezier(0.2, 0, 0, 1),
      background-color 180ms ease,
      box-shadow 180ms ease;
  }

  .audio-tile.on {
    background: var(--chrome-fill-stronger);
  }

  .audio-tile:active {
    transform: scale(0.97);
    box-shadow: var(--shadow-dn);
  }

  .audio-tile-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .audio-tile-copy {
    display: flex;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
  }

  .audio-tile-title {
    font-size: 17px;
    font-weight: 700;
    line-height: 1.12;
  }

  .audio-tile-sub {
    font-size: 13px;
    color: var(--text-2, #8c8c87);
    line-height: 1.25;
  }

  .audio-switch {
    width: 58px;
    height: 32px;
    flex-shrink: 0;
    box-sizing: border-box;
    padding: 3px;
    border-radius: 16px;
    background: var(--recessed, #030303);
    box-shadow: var(--shadow-dn);
    display: flex;
    align-items: center;
    transition: background-color 180ms ease;
  }

  .audio-switch.on {
    background: var(--accent, #f2f2ee);
    box-shadow: none;
  }

  .audio-switch-knob {
    width: 26px;
    height: 26px;
    border-radius: 50%;
    background: var(--knob, #242424);
    box-shadow: var(--shadow-knob);
    display: flex;
    align-items: center;
    justify-content: center;
    transform: translateX(0);
    transition:
      transform 220ms cubic-bezier(0.22, 1, 0.36, 1),
      background-color 180ms ease;
  }

  .audio-switch.on .audio-switch-knob {
    transform: translateX(26px);
    background: var(--recessed);
  }

  .audio-switch-red {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--accent-red, #ff453a);
    display: block;
  }

  .sleep-pill {
    min-height: 28px;
    padding: 0 10px;
    border-radius: 14px;
    background: var(--recessed, #030303);
    box-shadow: var(--shadow-dn);
    color: var(--text-2, #8c8c87);
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 12px;
    font-weight: 700;
    flex-shrink: 0;
    transition: color 160ms ease, background-color 160ms ease;
  }

  .sleep-pill.on {
    color: var(--text, #f2f2ee);
  }

  .sleep-pill-text {
    line-height: 1;
  }

  .sleep-scrim {
    position: fixed;
    inset: 0;
    z-index: 68;
    margin: 0;
    padding: 0;
    border: none;
    background: transparent;
    cursor: default;
  }

  .sleep-menu {
    position: fixed;
    left: 50%;
    top: 50%;
    z-index: 70;
    width: min(320px, calc(100vw - 32px));
    max-height: 76dvh;
    overflow-y: auto;
    overscroll-behavior: contain;
    box-sizing: border-box;
    padding: 10px;
    border-radius: 24px;
    border: 1px solid var(--border, #262626);
    background: var(--float, #1c1c1c);
    box-shadow: var(--shadow-float), 0 22px 60px rgba(0, 0, 0, 0.45);
    display: flex;
    flex-direction: column;
    gap: 2px;
    transform: translate(-50%, -50%);
    animation: menuPopCenter 180ms cubic-bezier(0.16, 1, 0.3, 1) both;
  }

  .sleep-row {
    min-height: 44px;
    padding: 0 12px;
    border: none;
    border-radius: 16px;
    background: transparent;
    color: var(--text, #f2f2ee);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    font-size: 14px;
    font-weight: 600;
    cursor: pointer;
    transition: background-color 140ms ease, color 140ms ease;
  }

  .sleep-row:active {
    background: var(--recessed, #030303);
  }

  .sleep-row.on {
    color: var(--accent-red, #ff453a);
    background: var(--recessed, #030303);
  }

  @media (hover: hover) and (pointer: fine) {
    .audio-tile:hover {
      background: var(--chrome-fill-strong);
    }
    .audio-tile.on:hover {
      background: var(--chrome-fill-active);
    }
    .sleep-row:not(.on):hover {
      background: var(--chrome-fill);
    }
  }

  .audio-speed-tile {
    position: relative;
    z-index: 1;
    min-height: 166px;
    box-sizing: border-box;
    padding: 16px 16px 14px;
    border-radius: 28px;
    border: 1px solid var(--border, #262626);
    background: var(--surface, #1a1a1a);
    box-shadow: var(--shadow-up), 0 8px 20px rgba(0, 0, 0, 0.22);
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .audio-speed-head {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .audio-speed-copy {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .detent-wrap {
    margin-top: 16px;
    padding: 0 12px;
  }

  .detent-slider {
    position: relative;
    height: 44px;
    display: flex;
    align-items: center;
    cursor: pointer;
    touch-action: none;
    border-radius: 12px;
  }

  .detent-inner {
    position: relative;
    width: 100%;
    height: 44px;
    display: flex;
    align-items: center;
  }

  .detent-track {
    position: absolute;
    left: 0;
    right: 0;
    height: 6px;
    border-radius: 3px;
    background: var(--recessed, #030303);
    box-shadow: var(--shadow-dn);
    overflow: hidden;
  }

  .detent-fill {
    height: 100%;
    border-radius: 3px;
    background: var(--accent, #f2f2ee);
    transition: width 180ms cubic-bezier(0.23, 1, 0.32, 1);
  }

  .detent-slider.dragging .detent-fill,
  .detent-slider.dragging .detent-thumb {
    transition: none;
  }

  .detent-dots {
    position: absolute;
    left: 0;
    right: 0;
    top: 50%;
    height: 6px;
    transform: translateY(-50%);
  }

  .detent-dot {
    position: absolute;
    top: 0;
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--ink-muted);
    transform: translateX(-50%);
  }

  .detent-thumb {
    position: absolute;
    top: 50%;
    width: 24px;
    height: 24px;
    border-radius: 50%;
    background: var(--knob, #242424);
    box-shadow: var(--shadow-knob), 0 0 0 1px rgba(255, 255, 255, 0.1);
    transform: translate(-50%, -50%);
    transition: left 260ms cubic-bezier(0.2, 0.9, 0.3, 1);
    pointer-events: none;
  }

  .detent-labels {
    position: relative;
    height: 18px;
    margin-top: 2px;
  }

  .detent-label {
    position: absolute;
    top: 0;
    transform: translateX(-50%);
    font-size: 12px;
    font-weight: 600;
    color: var(--text-2, #8c8c87);
    white-space: nowrap;
    transition: color 160ms ease;
  }

  .detent-label:first-child {
    transform: translateX(-25%);
  }

  .detent-label:last-child {
    transform: translateX(-75%);
  }

  .detent-label.active {
    color: var(--text, #f2f2ee);
  }

  .audio-eq-tile {
    width: 100%;
    min-height: 64px;
    box-sizing: border-box;
    padding: 12px 16px;
    border-radius: 24px;
    border: 1px solid var(--border, #262626);
    background: var(--surface, #1a1a1a);
    box-shadow: var(--shadow-up), 0 8px 20px rgba(0, 0, 0, 0.22);
    color: var(--text, #f2f2ee);
    display: flex;
    align-items: center;
    gap: 12px;
    text-align: left;
    cursor: pointer;
    transition:
      transform 140ms cubic-bezier(0.2, 0, 0, 1),
      background-color 160ms ease,
      box-shadow 160ms ease;
  }

  .audio-spatial-tile {
    box-sizing: border-box;
    padding: 14px 16px;
    border-radius: 24px;
    border: 1px solid var(--border, #262626);
    background: var(--surface, #1a1a1a);
    box-shadow: var(--shadow-up), 0 8px 20px rgba(0, 0, 0, 0.22);
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-height: 64px;
  }

  .audio-spatial-head {
    display: flex;
    align-items: center;
    gap: 12px;
    min-width: 0;
    width: 100%;
    padding: 0;
    border: none;
    background: transparent;
    color: inherit;
    text-align: left;
    cursor: pointer;
  }

  .audio-spatial-head:focus-visible {
    outline: 2px solid rgba(255, 69, 58, 0.7);
    outline-offset: 2px;
    border-radius: 12px;
  }

  .audio-spatial-copy {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .audio-spatial-slider-row {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
    padding-left: 54px;
  }

  .audio-spatial-edge {
    flex-shrink: 0;
    font-size: 11px;
    font-weight: 600;
    color: var(--text-2, #8c8c87);
    font-variant-numeric: tabular-nums;
  }

  .audio-spatial-slider {
    -webkit-appearance: none;
    appearance: none;
    flex: 1;
    min-width: 0;
    height: 6px;
    border-radius: 3px;
    background: linear-gradient(
      to right,
      var(--accent, #f2f2ee) 0%,
      var(--accent, #f2f2ee) var(--spatial-fill, 35%),
      rgba(255, 255, 255, 0.16) var(--spatial-fill, 35%),
      var(--chrome-border-strong) 100%
    );
    outline: none;
    cursor: pointer;
  }

  .audio-spatial-slider::-webkit-slider-thumb {
    -webkit-appearance: none;
    appearance: none;
    width: 18px;
    height: 18px;
    border-radius: 9px;
    background: var(--knob, #242424);
    box-shadow: var(--shadow-knob), 0 0 0 1px rgba(255, 255, 255, 0.1);
    border: none;
    cursor: pointer;
  }

  .audio-spatial-slider::-moz-range-thumb {
    width: 18px;
    height: 18px;
    border-radius: 9px;
    background: var(--knob, #242424);
    box-shadow: var(--shadow-knob), 0 0 0 1px rgba(255, 255, 255, 0.1);
    border: none;
    cursor: pointer;
  }

  .audio-spatial-slider:focus-visible {
    outline: 2px solid rgba(255, 69, 58, 0.7);
    outline-offset: 4px;
  }

  .audio-spatial-value {
    width: 38px;
    flex-shrink: 0;
    text-align: right;
    font-size: 12px;
    font-weight: 700;
    color: var(--text, #f2f2ee);
    font-variant-numeric: tabular-nums;
  }

  .audio-eq-tile:active {
    transform: scale(0.98);
    box-shadow: var(--shadow-dn);
  }

  @media (hover: hover) and (pointer: fine) {
    .audio-eq-tile:hover {
      background: var(--chrome-fill-strong);
    }
  }

  .audio-eq-copy {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .audio-eq-chev {
    color: var(--text-2, #8c8c87);
    display: flex;
    align-items: center;
    flex-shrink: 0;
  }

  @keyframes viewIn {
    from { opacity: 0; }
    to { opacity: 1; }
  }

  @keyframes discIn {
    from {
      opacity: 0;
      transform: translate(calc(var(--cx) - 64px), calc(var(--cy) - 12px)) rotate(-8deg);
    }
    to {
      opacity: 1;
      transform: translate(var(--cx), var(--cy)) rotate(0deg);
    }
  }

  @keyframes labelFade {
    from { opacity: 0.25; }
    to { opacity: 1; }
  }

  @keyframes fadeIn {
    from { opacity: 0; }
    to { opacity: 1; }
  }

  @keyframes fadeUp {
    from {
      opacity: 0;
      transform: translateY(14px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  @keyframes fadeDown {
    from {
      opacity: 0;
      transform: translateY(-10px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  @keyframes sheet {
    from {
      opacity: 0;
      transform: translateY(28px) scale(0.97);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }

  @keyframes audioRise {
    from {
      opacity: 0;
      transform: translateY(26px) scale(0.98);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }

  @keyframes menuPopCenter {
    from {
      opacity: 0;
      transform: translate(-50%, calc(-50% + 8px)) scale(0.96);
    }
    to {
      opacity: 1;
      transform: translate(-50%, -50%) scale(1);
    }
  }

  @media (orientation: landscape) and (max-height: 520px) {
    .audio-stack {
      max-width: 780px;
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1.15fr);
      gap: 8px;
      align-items: stretch;
      padding: 8px calc(20px + env(safe-area-inset-right, 0px)) calc(12px + env(safe-area-inset-bottom, 0px))
        calc(20px + env(safe-area-inset-left, 0px));
      overflow-y: auto;
      max-height: 100dvh;
    }

    .audio-grab-zone {
      grid-column: 1 / -1;
      height: 28px;
      padding-top: 0;
    }

    .audio-grabber-btn {
      height: 28px;
    }

    .audio-mode-pill {
      grid-column: 1 / -1;
      min-height: 54px;
      padding: 8px 14px;
      border-radius: 24px;
    }

    .audio-pill-icon {
      width: 38px;
      height: 38px;
      border-radius: 12px;
    }

    .audio-row {
      grid-column: 1 / 3;
      gap: 8px;
    }

    .audio-tile {
      height: 132px;
      padding: 12px;
      border-radius: 24px;
    }

    .audio-speed-tile {
      grid-column: 3;
      min-height: 0;
      padding: 12px 12px 8px;
      border-radius: 24px;
      gap: 2px;
    }

    .audio-speed-head {
      gap: 10px;
    }

    .audio-icon-well {
      width: 36px;
      height: 36px;
      border-radius: 12px;
    }

    .detent-wrap {
      margin-top: 6px;
      padding: 0 10px;
    }

    .detent-slider {
      height: 36px;
    }

    .detent-inner {
      height: 36px;
    }

    .audio-spatial-tile {
      grid-column: 1 / 3;
      min-height: 0;
      padding: 10px 12px;
      border-radius: 20px;
      gap: 8px;
    }

    .audio-eq-tile {
      grid-column: 3;
      min-height: 48px;
      padding: 8px 12px;
      border-radius: 20px;
    }

    .audio-spatial-head {
      gap: 10px;
    }

    .audio-spatial-slider-row {
      padding-left: 46px;
      gap: 8px;
    }

    .audio-spatial-tile .audio-tile-title {
      font-size: 15px;
    }

    .audio-spatial-tile .audio-tile-sub {
      font-size: 12px;
    }

  }

  @media (min-width: 820px) {
    .overlay-panel {
      left: 50%;
      right: auto;
      bottom: 24px;
      width: min(520px, calc(100vw - 32px));
      transform: translateX(-50%);
      border-radius: 26px;
      border-bottom: 1px solid var(--border, #262626);
      animation: sheet-center 280ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
    }

    @keyframes sheet-center {
      from {
        opacity: 0;
        transform: translateX(-50%) translateY(24px) scale(0.97);
      }
      to {
        opacity: 1;
        transform: translateX(-50%) translateY(0) scale(1);
      }
    }
  }

  /* --- Lyrics sources + timing drawer --- */
  .lyrics-options-panel {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 57;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    width: 100%;
    max-height: 78dvh;
    padding: 10px 18px calc(20px + env(safe-area-inset-bottom, 0px));
    border-radius: 24px 24px 0 0;
    border: 1px solid var(--chrome-fill-stronger);
    border-bottom: none;
    background: var(--glass-chrome);
    -webkit-backdrop-filter: blur(calc(36px * var(--bg-blur-scale, 1))) saturate(160%);
    backdrop-filter: blur(calc(36px * var(--bg-blur-scale, 1))) saturate(160%);
    box-shadow:
      0 -14px 56px rgba(0, 0, 0, 0.56),
      inset 0 1px 0 var(--chrome-border-strong);
    animation: queueDrawerUp 300ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
    overflow: visible;
  }

  @media (orientation: landscape) {
    .lyrics-options-panel {
      left: auto;
      right: 0;
      top: 0;
      bottom: 0;
      width: clamp(340px, 38vw, 470px);
      height: 100dvh;
      max-height: 100dvh;
      padding: calc(12px + env(safe-area-inset-top, 0px)) calc(16px + env(safe-area-inset-right, 0px))
        calc(18px + env(safe-area-inset-bottom, 0px)) 16px;
      border-radius: 24px 0 0 24px;
      border: 1px solid var(--chrome-fill-stronger);
      border-right: none;
      box-shadow:
        -16px 0 56px rgba(0, 0, 0, 0.56),
        inset 1px 0 0 var(--chrome-border-strong);
      animation: queueDrawerRight 320ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
    }

    .lyrics-options-panel .sheet-grabber {
      display: none;
    }
  }

  .lyrics-options-body {
    display: flex;
    flex-direction: column;
    gap: 14px;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    scrollbar-width: none;
    -webkit-overflow-scrolling: touch;
    padding: 4px 6px 12px;
  }

  .lyrics-options-body::-webkit-scrollbar {
    display: none;
  }

  .lo-current {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 10px 14px;
    border-radius: 20px;
    background: var(--surface, #1a1a1a);
    box-shadow: var(--shadow-dn);
    min-width: 0;
  }

  .lo-current-title,
  .lo-current-sub {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .lo-current-title {
    font-size: 14px;
    font-weight: 700;
    color: var(--text, #f2f2ee);
  }

  .lo-current-sub {
    font-size: 12px;
    color: var(--text-2, #8c8c87);
  }

  .lo-word-section {
    padding: 12px 14px;
    border-radius: 20px;
    background: var(--surface, #1a1a1a);
    box-shadow: var(--shadow-dn);
  }

  .lo-toggle-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
    min-width: 0;
  }

  .lo-toggle-copy {
    display: flex;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
  }

  .lo-toggle-title {
    font-size: 14px;
    font-weight: 700;
    line-height: 1.2;
    color: var(--text, #f2f2ee);
  }

  .lo-toggle-hint {
    font-size: 11px;
    line-height: 1.35;
    color: var(--text-2, #8c8c87);
  }

  .lo-switch {
    position: relative;
    width: 58px;
    height: 32px;
    flex-shrink: 0;
    padding: 0;
    border: none;
    border-radius: 16px;
    background: var(--recessed, #030303);
    box-shadow: var(--shadow-dn);
    cursor: pointer;
    transition:
      background-color 200ms cubic-bezier(0.23, 1, 0.32, 1),
      box-shadow 200ms ease;
  }

  .lo-switch-knob {
    position: absolute;
    top: 3px;
    left: 3px;
    width: 26px;
    height: 26px;
    border-radius: 13px;
    background: var(--knob, #242424);
    box-shadow: var(--shadow-knob);
    transition:
      transform 260ms var(--ease-spring, cubic-bezier(0.22, 1, 0.36, 1)),
      background-color 200ms ease,
      box-shadow 200ms ease;
  }

  .lo-switch.on {
    background: var(--accent-red, #ff453a);
    box-shadow:
      inset 0px 1px 0px var(--chrome-border-strong),
      0px 3px 10px rgba(0, 0, 0, 0.55);
  }

  .lo-switch.on .lo-switch-knob {
    transform: translateX(26px);
    background: var(--recessed);
    box-shadow: 0 2px 5px rgba(0, 0, 0, 0.4);
  }

  .lo-switch:active .lo-switch-knob {
    transform: scale(0.92);
  }

  .lo-switch.on:active .lo-switch-knob {
    transform: translateX(26px) scale(0.92);
  }

  .lo-switch:focus-visible {
    outline: 2px solid rgba(255, 69, 58, 0.7);
    outline-offset: 3px;
  }

  .lo-section {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
  }

  .lo-section-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 1.2px;
    text-transform: uppercase;
    color: var(--text-2, #8c8c87);
  }

  .lo-auto-btn {
    border: none;
    border-radius: 999px;
    padding: 6px 12px;
    background: var(--surface, #1a1a1a);
    box-shadow: var(--shadow-up);
    color: var(--text-2, #8c8c87);
    font: inherit;
    font-size: 10px;
    letter-spacing: 0.8px;
    text-transform: uppercase;
    cursor: pointer;
    transition: transform 120ms ease, color 150ms ease, box-shadow 150ms ease;
  }

  .lo-auto-btn:active {
    transform: scale(0.94);
  }

  .lo-auto-btn.active {
    color: var(--accent-red, #ff453a);
    box-shadow: var(--shadow-dn);
  }

  .lo-loading,
  .lo-empty {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 64px;
    padding: 12px 14px;
    border-radius: 20px;
    background: var(--surface, #1a1a1a);
    box-shadow: var(--shadow-dn);
    font-size: 13px;
    color: var(--text-2, #8c8c87);
  }

  .lo-loading.compact {
    min-height: 0;
    padding: 6px 14px;
    border-radius: 14px;
    background: transparent;
    box-shadow: none;
    font-size: 12px;
  }

  .lo-options-list {
    display: flex;
    flex-direction: column;
    gap: 6px;
    max-height: 230px;
    overflow-y: auto;
    overscroll-behavior: contain;
    scrollbar-width: none;
    padding: 6px 8px 10px;
  }

  .lo-options-list::-webkit-scrollbar {
    display: none;
  }

  .lo-option {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    width: 100%;
    min-height: 54px;
    padding: 9px 12px;
    border: 1px solid transparent;
    border-radius: 20px;
    background: var(--surface, #1a1a1a);
    box-shadow: var(--shadow-up);
    color: var(--text, #f2f2ee);
    text-align: left;
    cursor: pointer;
    transition: transform 120ms cubic-bezier(0.2, 0, 0, 1), background-color 150ms ease, box-shadow 150ms ease;
  }

  .lo-option:active {
    transform: scale(0.985);
  }

  .lo-option.active {
    background: var(--chrome-fill-stronger);
    border-color: rgba(255, 69, 58, 0.45);
    box-shadow: var(--shadow-dn);
  }

  .lo-option-main {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .lo-option-label {
    font-size: 14px;
    font-weight: 700;
    line-height: 1.2;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .lo-option-sub {
    font-size: 11px;
    color: var(--text-2, #8c8c87);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .lo-badge {
    flex-shrink: 0;
    border-radius: 999px;
    padding: 4px 8px;
    background: var(--chrome-fill);
    color: var(--text-2, #8c8c87);
    font-size: 9px;
    font-weight: 700;
    letter-spacing: 0.8px;
  }

  .lo-badge.timed {
    background: rgba(255, 69, 58, 0.16);
    color: var(--danger-text);
  }

  .lo-offset-value {
    color: var(--accent, #f2f2ee);
    font-variant-numeric: tabular-nums;
    letter-spacing: 0.6px;
  }

  .lo-offset-row {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 6px;
  }

  .lo-offset-btn {
    min-height: 42px;
    padding: 6px 4px;
    border: none;
    border-radius: 16px;
    background: var(--surface, #1a1a1a);
    box-shadow: var(--shadow-up);
    color: var(--text, #f2f2ee);
    font: inherit;
    font-size: 12px;
    font-weight: 700;
    cursor: pointer;
    white-space: nowrap;
    transition: transform 120ms cubic-bezier(0.2, 0, 0, 1), box-shadow 150ms ease, color 150ms ease;
  }

  .lo-offset-btn:active {
    transform: scale(0.94);
    box-shadow: var(--shadow-dn);
  }

  .lo-offset-btn.reset {
    color: var(--text-2, #8c8c87);
  }

  .lo-offset-btn.reset.active {
    color: var(--accent-red, #ff453a);
    box-shadow: var(--shadow-dn);
  }

  .lo-hint {
    margin: 0;
    font-size: 11px;
    line-height: 1.35;
    color: var(--text-2, #8c8c87);
  }

  @media (hover: hover) and (pointer: fine) {
    .lo-option:hover,
    .lo-offset-btn:hover,
    .lo-auto-btn:hover {
      background: var(--chrome-fill-strong);
    }
  }

  @media (min-width: 820px) {
    .lyrics-options-panel .sheet-grabber {
      width: 52px;
      height: 6px;
    }

    .lyrics-options-panel .overlay-header {
      margin-bottom: 14px;
    }

    .lyrics-options-panel .eyebrow {
      font-size: 11px;
      letter-spacing: 1.8px;
    }

    .lyrics-options-panel .overlay-title {
      font-size: 22px;
      letter-spacing: -0.01em;
    }

    .lyrics-options-panel .icon-btn {
      width: 42px;
      height: 42px;
    }

    .lyrics-options-body {
      gap: 16px;
    }

    .lo-current {
      padding: 12px 16px;
      border-radius: 20px;
      gap: 3px;
    }

    .lo-current-title {
      font-size: 15px;
    }

    .lo-current-sub {
      font-size: 13px;
    }

    .lo-word-section {
      padding: 13px 16px;
      border-radius: 20px;
    }

    .lo-toggle-title {
      font-size: 15px;
    }

    .lo-toggle-hint {
      font-size: 12px;
    }

    .lo-section {
      gap: 10px;
    }

    .lo-section-head {
      font-size: 12px;
      letter-spacing: 1.3px;
    }

    .lo-auto-btn {
      padding: 7px 14px;
      font-size: 11px;
    }

    .lo-loading,
    .lo-empty {
      min-height: 66px;
      padding: 14px 16px;
      border-radius: 20px;
      font-size: 14px;
    }

    .lo-options-list {
      max-height: 300px;
      gap: 8px;
    }

    .lo-option {
      min-height: 60px;
      padding: 10px 14px;
      border-radius: 20px;
      gap: 12px;
    }

    .lo-option-label {
      font-size: 15px;
    }

    .lo-option-sub {
      font-size: 12px;
      margin-top: 2px;
    }

    .lo-badge {
      padding: 5px 9px;
      font-size: 10px;
      letter-spacing: 1px;
    }

    .lo-offset-value {
      font-size: 13px;
    }

    .lo-offset-row {
      gap: 7px;
    }

    .lo-offset-btn {
      min-height: 46px;
      border-radius: 16px;
      font-size: 13px;
    }

    .lo-hint {
      font-size: 12px;
      line-height: 1.4;
    }
  }

  @media (orientation: landscape) and (max-height: 520px) {
    .lyrics-options-panel {
      width: clamp(320px, 40vw, 420px);
      padding: 8px 16px calc(12px + env(safe-area-inset-bottom, 0px));
    }

    .lyrics-options-panel .overlay-header {
      margin-bottom: 8px;
    }

    .lyrics-options-panel .overlay-title {
      font-size: 18px;
    }

    .lyrics-options-body {
      display: flex;
      flex-direction: column;
      gap: 8px;
      overflow-y: auto;
      padding: 2px 6px 10px;
    }

    .lo-current {
      flex-direction: row;
      align-items: baseline;
      gap: 8px;
      padding: 7px 12px;
    }

    .lo-current-sub {
      flex-shrink: 1;
    }

    .lo-options-list {
      max-height: 140px;
      padding: 4px 6px 8px;
    }

    .lo-option {
      min-height: 42px;
      padding: 6px 10px;
    }

    .lo-offset-btn {
      min-height: 34px;
      font-size: 11px;
    }

    .lo-section {
      gap: 6px;
    }

    .lo-hint {
      display: none;
    }
  }

  @media (max-width: 380px) and (orientation: portrait) {
    .audio-stack {
      padding: 8px 14px calc(24px + env(safe-area-inset-bottom, 0px));
      gap: 10px;
    }

    .audio-mode-pill {
      min-height: 62px;
      padding: 10px 14px;
    }

    .audio-tile {
      height: 156px;
      padding: 14px;
    }

    .audio-speed-tile {
      min-height: 154px;
      padding: 14px 14px 12px;
    }

    .audio-spatial-tile {
      padding: 12px 14px;
    }

    .audio-spatial-slider-row {
      padding-left: 0;
      gap: 8px;
    }

    .audio-eq-tile {
      min-height: 58px;
      padding: 10px 14px;
    }

    .overlay-panel,
    .lyrics-options-panel,
    .queue-panel {
      padding-left: 14px;
      padding-right: 14px;
    }
  }

  .queue-history {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin-top: 12px;
    padding-top: 12px;
    border-top: 1px solid var(--chrome-fill-strong);
  }
  .queue-history-title {
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.5px;
    text-transform: uppercase;
    color: var(--ink-muted);
  }
  .queue-history-list {
    display: flex;
    gap: 8px;
    overflow-x: auto;
    padding-bottom: 4px;
  }
  .queue-history-item {
    display: flex;
    align-items: center;
    gap: 9px;
    flex: 0 0 auto;
    max-width: 210px;
    padding: 7px 12px 7px 7px;
    border-radius: 14px;
    border: 1px solid var(--chrome-fill-strong);
    background: var(--chrome-fill);
    color: inherit;
    text-align: left;
  }
  .queue-history-art {
    width: 34px;
    height: 34px;
    border-radius: 9px;
    overflow: hidden;
    display: grid;
    place-items: center;
    background: var(--chrome-fill-strong);
    flex-shrink: 0;
  }
  .queue-history-art img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .queue-history-copy {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .queue-history-name,
  .queue-history-artist {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .queue-history-name {
    font-size: 12.5px;
    font-weight: 600;
  }
  .queue-history-artist {
    font-size: 11px;
    color: var(--ink-muted);
  }

  .nerds-stats {
    position: fixed;
    top: calc(env(safe-area-inset-top, 0px) + 16px);
    left: calc(env(safe-area-inset-left, 0px) + 68px);
    z-index: 40;
    display: flex;
    flex-direction: column;
    gap: 4px;
    max-width: min(420px, 60vw);
    padding: 12px 14px;
    border-radius: 14px;
    background: var(--glass-menu);
    border: 1px solid var(--chrome-fill-strong);
    box-shadow: 0 12px 30px rgba(0, 0, 0, 0.4);
    backdrop-filter: blur(calc(20px * var(--bg-blur-scale, 1)));
    -webkit-backdrop-filter: blur(calc(20px * var(--bg-blur-scale, 1)));
    font-size: 10.5px;
    line-height: 1.4;
    color: var(--ink-bright);
    pointer-events: none;
  }
  .nerds-title {
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.6px;
    text-transform: uppercase;
    color: var(--ink-muted);
    margin-bottom: 2px;
  }
  .nerds-row {
    overflow-wrap: anywhere;
    font-variant-numeric: tabular-nums;
  }
  .nerds-row b {
    color: var(--ink-bright);
    margin-right: 6px;
  }

  .lo-share-row {
    display: flex;
    justify-content: flex-end;
  }
  .lo-share-btn {
    min-height: 36px;
    padding: 0 16px;
    border-radius: 12px;
    border: 1px solid var(--chrome-fill-stronger);
    background: var(--chrome-fill);
    color: inherit;
    font-size: 12.5px;
    font-weight: 600;
  }
  .lo-share-btn:hover {
    background: var(--chrome-fill-stronger);
  }
</style>
