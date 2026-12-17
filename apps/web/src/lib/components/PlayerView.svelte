<script lang="ts">
  import { untrack } from "svelte";
  import {
    appState, onStateChange,
    toggleLikedTrackId, setQueue,
    selectQueueIndex, setShuffle, cycleRepeat as cycleRepeatState,
    nextQueueIndex, removeQueueIndex, moveQueueIndex, clearUpNext,
  } from "../state.ts";
  import { setLiked } from "../api.ts";
  import {
    playNow, togglePlayback, stopPlaybackNow, seekToMs, setVolumeLevel,
    setSpeed, set8D, setEqGains,
  } from "../player.ts";
  import { closePlayer } from "../transition.ts";
  import Icon from "./Icon.svelte";

  let { reducedMotion = appState.reducedMotion } = $props();

  const M = 14;
  const PILL = 46;
  const SHORT = 0.125;
  const RPM = 3;
  const LABEL_RATIO = 0.84;

  const SPEED_STOPS = [
    { id: "slowed", label: "Slowed" },
    { id: "normal", label: "Original" },
    { id: "spedUp", label: "Sped up" },
    { id: "nightcore", label: "Nightcore" },
  ] as const;
  type SpeedId = (typeof SPEED_STOPS)[number]["id"];
  const SLEEP_PRESETS = [15, 30, 45, 60] as const;
  const EQ_FREQS = ["60Hz", "170Hz", "310Hz", "600Hz", "1kHz", "3kHz", "6kHz", "12kHz", "14kHz", "16kHz"];
  const EQ_PRESETS: { name: string; gains: number[] }[] = [
    { name: "Flat", gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
    { name: "Bass Boost", gains: [6, 5, 4, 2, 0, -1, -2, -1, 0, 0] },
    { name: "Vocal", gains: [-2, -1, 0, 2, 4, 4, 3, 1, 0, 0] },
    { name: "Classical", gains: [4, 3, 2, 0, -1, 0, 1, 2, 4, 5] },
    { name: "Rock", gains: [4, 3, 1, -1, -2, 0, 2, 3, 4, 4] },
  ];

  let isPlaying = $state(appState.isPlaying);
  let currentTrack: any = $state(appState.currentTrack);
  let volume = $state(appState.volume ?? 1.0);
  let positionMs = $state(appState.positionMs ?? 0);
  let durationMs = $state(appState.durationMs ?? 0);
  let likedIds = $state<string[]>(appState.likedTrackIds.slice());

  let scrubbing = $state(false);
  let scrubMs = $state(0);
  let scrubPointer: number | null = null;

  let showLyrics = $state(false);
  let showQueue = $state(false);
  let showEffects = $state(false);
  let showEqualizer = $state(false);

  let queue: any[] = $state(appState.queue.slice());
  let queueIndex = $state(appState.queueIndex);
  let shuffleOn = $state(appState.shuffle);
  let repeatMode = $state<"off" | "all" | "one">(appState.repeat);

  let fx8d = $state(appState.fx8d);
  let fxSpeed = $state<SpeedId>(appState.speed);
  let speedPreview = $state<number | null>(null);
  let speedTrackEl: HTMLDivElement | undefined = $state();
  let detentPointer: number | null = null;

  let sleepKind = $state<"off" | "time" | "end">("off");
  let sleepMinutes = $state(0);
  let sleepRemainingMs = $state(0);
  let sleepOpen = $state(false);
  let sleepInterval: ReturnType<typeof setInterval> | undefined;

  let eqGains = $state<number[]>(appState.eqGains.slice());

  let audioDragY = $state(0);
  let audioDragging = $state(false);
  let audioDragStartY = 0;
  let audioDragStartT = 0;
  let audioDragPointer: number | null = null;

  let queueDragFrom: number | null = null;
  let queueDragPointer: number | null = null;

  let rootEl: HTMLDivElement | undefined = $state();
  let probeEl: HTMLDivElement | undefined = $state();
  let labelEl: HTMLDivElement | undefined = $state();
  let volTrackEl: HTMLDivElement | undefined = $state();
  let volPointer: number | null = null;
  let lastTrackId: string | null = null;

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
      const R = Math.round(Math.min(H * 0.74, W * 0.36));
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
        panelL, iconsTop: 0, ctlBottom, yLeft: 0,
      };
    }
    const R = Math.max(80, Math.round(Math.min(W * 1.46, H - 270 - insetBottom * 0.5)));
    const r = R + 18;
    const rt = r + 14;
    const A0 = Math.acos(clamp1(M / r));
    const A1 = Math.acos(clamp1((W - M) / r));
    const [a0, a1] = cut(A0, A1);
    const [ta0, ta1] = cut(
      Math.acos(clamp1(M / rt)),
      Math.acos(clamp1((W - M) / rt)),
    );
    const yLeft = r * Math.sin(A0);
    return {
      land: false, W, H, R, r, rt, cx: 0, cy: 0, a0, a1, ta0, ta1,
      panelL: 0, iconsTop: yLeft + 38, ctlBottom: insetBottom + 12, yLeft,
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
  const arcTrack = $derived(svgArc(geo.cx, geo.cy, geo.r, geo.a0, geo.a1));
  const arcEndAngle = $derived(geo.a0 + (geo.a1 - geo.a0) * progress);
  const arcFill = $derived(svgArc(geo.cx, geo.cy, geo.r, geo.a0, arcEndAngle));
  const knobX = $derived(geo.cx + geo.r * Math.cos(arcEndAngle));
  const knobY = $derived(geo.cy + geo.r * Math.sin(arcEndAngle));
  const leftLabelStyle = $derived(labelTransform(geo.ta0, geo.rt, geo.cx, geo.cy));
  const rightLabelStyle = $derived(labelTransform(geo.ta1, geo.rt, geo.cx, geo.cy));
  const isLiked = $derived(currentTrack != null && likedIds.includes(currentTrack.id));
  const labelR = $derived(geo.R * LABEL_RATIO);
  const speedIndex = $derived(Math.max(0, SPEED_STOPS.findIndex((s) => s.id === fxSpeed)));
  const speedShown = $derived(speedPreview ?? speedIndex);
  const fxOn = $derived(fx8d || fxSpeed !== "normal");
  const fxSummary = $derived(
    [fx8d ? "8D" : "", fxSpeed !== "normal" ? SPEED_STOPS[speedIndex].label : ""]
      .filter(Boolean)
      .join(" · ") || "Off"
  );
  const eqPresetName = $derived(
    EQ_PRESETS.find((p) => p.gains.every((g, i) => g === eqGains[i]))?.name ?? "Custom"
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
  const lyricLines = $derived(
    currentTrack
      ? [
          currentTrack.title,
          `${currentTrack.artist}${currentTrack.album ? " — " + currentTrack.album : ""}`,
          "Lyrics aren't available for this track.",
        ]
      : ["Nothing playing", "Pick a track to start."]
  );
  const lyricsBody = $derived(lyricLines.join("\n\n"));
  const anyOverlay = $derived((showLyrics && !geo.land) || showQueue || showEffects || showEqualizer);

  $effect(() => {
    const update = () => {
      winW = window.innerWidth;
      winH = window.innerHeight;
      if (probeEl) {
        const cs = getComputedStyle(probeEl);
        insetTop = parseFloat(cs.paddingTop) || 0;
        insetBottom = parseFloat(cs.paddingBottom) || 0;
        insetLeft = parseFloat(cs.paddingLeft) || 0;
        insetRight = parseFloat(cs.paddingRight) || 0;
      }
    };
    update();
    const raf = requestAnimationFrame(update);
    window.addEventListener("resize", update);
    window.addEventListener("orientationchange", update);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", update);
      window.removeEventListener("orientationchange", update);
    };
  });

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
        queue = appState.queue.slice();
        queueIndex = appState.queueIndex;
        shuffleOn = appState.shuffle;
        repeatMode = appState.repeat;
        likedIds = appState.likedTrackIds.slice();
        if (appState.fx8d !== fx8d) fx8d = appState.fx8d;
        if (appState.speed !== fxSpeed) fxSpeed = appState.speed;
      });
    };
    const off = onStateChange(sync);
    sync();
    return off;
  });

  $effect(() => {
    const t = currentTrack;
    const id = t?.id ?? null;
    if (id !== lastTrackId) {
      if (lastTrackId !== null && sleepKind === "end") {
        stopPlaybackNow();
        stopSleepTimer();
      }
      lastTrackId = id;
      durationMs = t?.duration_ms ?? 0;
      positionMs = 0;
      scrubbing = false;
      scrubMs = 0;
    }
  });

  $effect(() => {
    return () => {
      if (sleepInterval) clearInterval(sleepInterval);
    };
  });

  // --- Vinyl label rotation: 3 RPM while playing, short coast on pause ---
  let rotAngle = 0;
  let spinning = false;
  let rafId = 0;
  let coastRaf = 0;
  let lastTs = 0;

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
    if (reducedMotion) {
      spinning = false;
      cancelAnimationFrame(rafId);
      cancelAnimationFrame(coastRaf);
      applyRot();
      return;
    }
    if (isPlaying) startSpin();
    else stopSpin(true);
  });

  $effect(() => {
    return () => {
      spinning = false;
      cancelAnimationFrame(rafId);
      cancelAnimationFrame(coastRaf);
    };
  });

  function togglePlay() {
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
    scrubMs = clamped;
    seekToMs(clamped);
  }

  function progressFromPointer(e: PointerEvent): number | null {
    if (!rootEl) return null;
    const rect = rootEl.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const sx = ((e.clientX - rect.left) / rect.width) * geo.W;
    const sy = ((e.clientY - rect.top) / rect.height) * geo.H;
    let ang = Math.atan2(sy - geo.cy, sx - geo.cx);
    const mid = (geo.a0 + geo.a1) / 2;
    let diff = ang - mid;
    while (diff > Math.PI) diff -= 2 * Math.PI;
    while (diff < -Math.PI) diff += 2 * Math.PI;
    ang = mid + diff;
    const lo = Math.min(geo.a0, geo.a1);
    const hi = Math.max(geo.a0, geo.a1);
    const clamped = Math.max(lo, Math.min(hi, ang));
    const raw = (clamped - geo.a0) / (geo.a1 - geo.a0);
    return Math.max(0, Math.min(1, raw));
  }

  function onArcPointerDown(e: PointerEvent) {
    if (!durMs) return;
    const p = progressFromPointer(e);
    if (p === null) return;
    scrubPointer = e.pointerId;
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    scrubbing = true;
    scrubMs = p * durMs;
    e.preventDefault();
  }

  function onArcPointerMove(e: PointerEvent) {
    if (!scrubbing || e.pointerId !== scrubPointer) return;
    const p = progressFromPointer(e);
    if (p !== null) scrubMs = p * durMs;
  }

  function onArcPointerUp(e: PointerEvent) {
    if (!scrubbing || e.pointerId !== scrubPointer) return;
    scrubPointer = null;
    (e.currentTarget as Element).releasePointerCapture?.(e.pointerId);
    const target = scrubMs;
    scrubbing = false;
    seekTo(target);
  }

  function onArcPointerCancel(e: PointerEvent) {
    if (e.pointerId !== scrubPointer) return;
    scrubPointer = null;
    scrubbing = false;
  }

  function onArcKeyDown(e: KeyboardEvent) {
    if (!durMs) return;
    if (e.key === "ArrowLeft" || e.key === "ArrowDown") { e.preventDefault(); seekTo(positionMs - 5000); }
    else if (e.key === "ArrowRight" || e.key === "ArrowUp") { e.preventDefault(); seekTo(positionMs + 5000); }
    else if (e.key === "Home") { e.preventDefault(); seekTo(0); }
    else if (e.key === "End") { e.preventDefault(); seekTo(durMs); }
  }

  function formatTime(ms: number) {
    if (!ms || ms < 0) return "0:00";
    const totalSeconds = Math.floor(ms / 1000);
    const m = Math.floor(totalSeconds / 60);
    const s = totalSeconds % 60;
    return `${m}:${s.toString().padStart(2, "0")}`;
  }

  function playTrackItem(track: any) {
    if (!track) return;
    currentTrack = track;
    durationMs = track.duration_ms ?? 0;
    positionMs = 0;
    showQueue = false;
    playNow(track).catch(() => {});
  }

  function playQueueIndex(i: number) {
    const track = appState.queue[i] ?? queue[i];
    if (!track) return;
    if (appState.queueIndex !== i) selectQueueIndex(i);
    currentTrack = track;
    durationMs = track.duration_ms ?? 0;
    positionMs = 0;
    showQueue = false;
    playNow(track, appState.queue.slice(), i).catch(() => {});
  }

  function stepQueue(dir: 1 | -1) {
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
    if (idx === null || idx < 0 || idx >= n) return;
    const track = appState.queue[idx];
    if (!track) return;
    if (appState.queueIndex !== idx) selectQueueIndex(idx);
    currentTrack = track;
    durationMs = track.duration_ms ?? 0;
    positionMs = 0;
    playNow(track, appState.queue.slice(), idx).catch(() => {});
  }

  function toggleShuffle() {
    setShuffle(!appState.shuffle);
  }

  function cycleRepeat() {
    cycleRepeatState();
  }

  function queueRemoveAt(i: number) {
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
        if (isPlaying) stopPlayback();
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
    if (!geo.land) showLyrics = false;
    showEqualizer = true;
  }

  function applyEqPreset(preset: { name: string; gains: number[] }) {
    eqGains = preset.gains.slice();
    setEqGains(eqGains);
  }

  function updateEqBand(i: number, value: number) {
    const next = eqGains.slice();
    next[i] = Number(value);
    eqGains = next;
    setEqGains(next);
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
    e.preventDefault();
  }

  function onDetentMove(e: PointerEvent) {
    if (e.pointerId !== detentPointer) return;
    const i = speedIndexFromX(e.clientX);
    if (i === null) return;
    speedPreview = i;
    fxSpeed = SPEED_STOPS[i].id;
    setSpeed(fxSpeed);
  }

  function onDetentUp(e: PointerEvent) {
    if (e.pointerId !== detentPointer) return;
    detentPointer = null;
    (e.currentTarget as Element).releasePointerCapture?.(e.pointerId);
    if (speedPreview !== null) {
      fxSpeed = SPEED_STOPS[speedPreview].id;
      setSpeed(fxSpeed);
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
    sleepOpen = false;
    audioDragY = 0;
    audioDragging = false;
    if (!geo.land) showLyrics = false;
  }

  function toggleOverlay(which: "lyrics" | "queue" | "effects") {
    if (which === "lyrics") {
      showQueue = false;
      showEffects = false;
      showEqualizer = false;
      sleepOpen = false;
      audioDragY = 0;
      audioDragging = false;
      showLyrics = !showLyrics;
    } else if (which === "queue") {
      if (!geo.land) showLyrics = false;
      showEffects = false;
      showEqualizer = false;
      sleepOpen = false;
      audioDragY = 0;
      showQueue = !showQueue;
    } else {
      if (!geo.land) showLyrics = false;
      showQueue = false;
      showEqualizer = false;
      showEffects = !showEffects;
      sleepOpen = false;
      audioDragY = 0;
    }
  }
</script>

{#snippet iconButtons()}
  <button class="col-btn" class:active={showLyrics} aria-label={showLyrics ? "Hide lyrics" : "Show lyrics"} aria-pressed={showLyrics} onclick={() => toggleOverlay("lyrics")}>
    <Icon name="lyrics" size={24} />
  </button>
  <button class="col-btn" class:active={showQueue} aria-label="Queue" aria-pressed={showQueue} onclick={() => toggleOverlay("queue")}>
    <Icon name="queue" size={24} />
  </button>
  <button class="col-btn" class:active={shuffleOn} aria-label="Shuffle" aria-pressed={shuffleOn} onclick={toggleShuffle}>
    <Icon name="shuffle" size={24} />
  </button>
  <button
    class="col-btn"
    class:active={repeatMode !== "off"}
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
      <Icon name="heart" size={22} filled={isLiked} />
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
      <Icon name="headset" size={22} filled={fxOn} />
    </button>
  </div>
{/snippet}

{#snippet transport(land: boolean)}
  <div class="frost controls">
    <button class="ctl-btn" aria-label="Previous" onclick={() => stepQueue(-1)}>
      <Icon name="skip-back" size={land ? 24 : 26} />
    </button>
    <button class="ctl-btn play" aria-label={isPlaying ? "Pause" : "Play"} onclick={togglePlay}>
      <span class="play-glyph-wrap" class:playing={isPlaying}>
        <span class="pg pg-play"><Icon name="play" size={land ? 26 : 28} /></span>
        <span class="pg pg-pause"><Icon name="pause" size={land ? 26 : 28} /></span>
      </span>
    </button>
    <button class="ctl-btn" aria-label="Next" onclick={() => stepQueue(1)}>
      <Icon name="skip-forward" size={land ? 24 : 26} />
    </button>
  </div>
{/snippet}

<div class="player-view" class:landscape={geo.land} bind:this={rootEl}>
  <div class="inset-probe" bind:this={probeEl} aria-hidden="true"></div>

  <div class="disc-layer" style="--cx:{geo.cx}px; --cy:{geo.cy}px;" aria-hidden="true">
    <div
      class="disc-under"
      style="left:{-geo.R}px; top:{-geo.R}px; width:{geo.R * 2}px; height:{geo.R * 2}px; border-radius:50%"
    ></div>
    <div
      class="disc-label"
      bind:this={labelEl}
      style="left:{-labelR}px; top:{-labelR}px; width:{labelR * 2}px; height:{labelR * 2}px; border-radius:{labelR}px"
    >
      {#key trackKey}
        <div class="label-content" style:background-color={currentTrack?.color ?? "#333333"}>
          {#if currentTrack?.thumbnail}
            <img src={currentTrack.thumbnail} alt="" draggable="false" />
          {/if}
        </div>
      {/key}
    </div>
    <div class="disc-over">
      <div
        class="ring"
        style="left:{-labelR - 3}px; top:{-labelR - 3}px; width:{labelR * 2 + 6}px; height:{labelR * 2 + 6}px; border:3.5px solid #0b0b0b"
      ></div>
      <div
        class="ring"
        style="left:{-labelR - 4}px; top:{-labelR - 4}px; width:{labelR * 2 + 8}px; height:{labelR * 2 + 8}px; border:1px solid rgba(255,255,255,0.08)"
      ></div>
      <div class="ring" style="left:-11px; top:-11px; width:22px; height:22px; background:#6d6862"></div>
      <div class="ring" style="left:-7.5px; top:-7.5px; width:15px; height:15px; background:#c9c3bb"></div>
      <div class="ring" style="left:-5px; top:-5px; width:10px; height:10px; background:#050505"></div>
    </div>
  </div>

  <svg class="arc-svg" viewBox="0 0 {geo.W} {geo.H}" width={geo.W} height={geo.H}>
    <path d={arcTrack} stroke="rgba(255,255,255,0.18)" stroke-width="3" stroke-linecap="round" fill="none" />
    {#if progress > 0.001}
      <path d={arcFill} stroke="#F2F2EE" stroke-width="3" stroke-linecap="round" fill="none" />
    {/if}
    <circle cx={knobX} cy={knobY} r={scrubbing ? 9 : 6.5} fill="#FFFFFF" />
    <path
      class="arc-hit"
      d={arcTrack}
      stroke="transparent"
      stroke-width="44"
      stroke-linecap="round"
      fill="none"
      role="slider"
      tabindex="0"
      aria-label="Seek"
      aria-valuemin={0}
      aria-valuemax={Math.round(durMs)}
      aria-valuenow={Math.round(shownMs)}
      aria-valuetext={`${formatTime(shownMs)} of ${formatTime(durMs)}`}
      onpointerdown={onArcPointerDown}
      onpointermove={onArcPointerMove}
      onpointerup={onArcPointerUp}
      onpointercancel={onArcPointerCancel}
      onkeydown={onArcKeyDown}
    />
  </svg>
  <div class="arc-label start" style="transform:{leftLabelStyle}" aria-hidden="true"><span>{formatTime(shownMs)}</span></div>
  <div class="arc-label end" style="transform:{rightLabelStyle}" aria-hidden="true"><span>{formatTime(durMs)}</span></div>

  {#if geo.land}
    <div
      class="land-panel"
      class:lyrics-open={showLyrics}
      style="left:{geo.panelL}px; right:{Math.max(insetRight, 12) + 8}px; padding-top:{Math.max(insetTop, 6)}px; padding-bottom:{Math.max(insetBottom, 10)}px;"
    >
      <div class="grabber-wrap">
        <button class="grabber-btn" aria-label="Close player" onclick={closePlayer}>
          <span class="grabber"></span>
        </button>
      </div>
      <div class="land-top">
        <div class="land-info" aria-hidden={!showLyrics}>
          <div class="info-artist">{currentTrack?.artist ?? "No track playing"}</div>
          <div class="info-title small">{currentTrack?.title ?? "Select a track"}</div>
        </div>
        <div class="icons-row">{@render iconButtons()}</div>
      </div>
      <div class="land-center">
        <div class="land-big" aria-hidden={showLyrics}>
          <div class="big-artist">{currentTrack?.artist ?? "No track playing"}</div>
          <div class="big-title">{currentTrack?.title ?? "Select a track"}</div>
        </div>
        <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
        <div class="land-lyrics" role="region" aria-label="Lyrics" aria-hidden={!showLyrics} tabindex={showLyrics ? 0 : -1}>
          {#each lyricLines as line, i}
            <p class="land-lyric-line" class:first={i === 0}>{line}</p>
          {/each}
        </div>
      </div>
      <div class="land-bottom">
        {@render toolsPill()}
        {@render transport(true)}
      </div>
    </div>
  {:else}
    <div class="grabber-wrap" style="top:{insetTop + 4}px">
      <button class="grabber-btn" aria-label="Close player" onclick={closePlayer}>
        <span class="grabber"></span>
      </button>
    </div>

    <div class="icons-col" style="left:{12 + insetLeft}px; top:{geo.iconsTop}px">
      {@render iconButtons()}
    </div>

    <div class="vol-rail" style="right:{18 + insetRight}px; bottom:{geo.ctlBottom}px">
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

    <div
      class="info"
      style="left:{64 + insetLeft}px; right:{64 + insetRight}px; bottom:{geo.ctlBottom + 68 + 12 + PILL + 16}px"
    >
      <div class="info-artist">{currentTrack?.artist ?? "No track playing"}</div>
      <div class="info-title">{currentTrack?.title ?? "Select a track"}</div>
    </div>

    <div class="ctl-wrap" style="bottom:{geo.ctlBottom + 68 + 12}px">
      {@render toolsPill()}
    </div>

    <div class="ctl-wrap" style="bottom:{geo.ctlBottom}px">
      {@render transport(false)}
    </div>
  {/if}

  {#if anyOverlay}
    <div class="overlay-backdrop" role="presentation" onclick={closeOverlays}></div>
  {/if}

  {#if showLyrics && !geo.land}
    <div class="overlay-panel" role="dialog" aria-modal="true" aria-label="Lyrics">
      <div class="sheet-grabber" aria-hidden="true"></div>
      <div class="overlay-header">
        <div>
          <span class="eyebrow red">LYRICS</span>
          <h2 class="overlay-title">{currentTrack?.title ?? "Lyrics"}</h2>
        </div>
        <button class="icon-btn" aria-label="Close lyrics" onclick={() => showLyrics = false}>
          <Icon name="close" size={18} />
        </button>
      </div>
      <div class="lyrics-content">
        <pre class="lyrics-text">{lyricsBody}</pre>
      </div>
    </div>
  {/if}

  {#if showQueue}
    <div class="overlay-panel queue-panel" role="dialog" aria-modal="true" aria-label="Queue">
      <div class="sheet-grabber" aria-hidden="true"></div>
      <div class="overlay-header">
        <div>
          <span class="eyebrow red">UP NEXT</span>
          <h2 class="overlay-title">Queue</h2>
        </div>
        <div class="queue-head-actions">
          {#if queue.length > 1}
            <button class="text-btn" onclick={clearQueueUpNext}>Clear up next</button>
          {/if}
          <button class="icon-btn" aria-label="Close queue" onclick={() => showQueue = false}>
            <Icon name="close" size={18} />
          </button>
        </div>
      </div>
      <div class="queue-list" role="list">
        {#if queue.length === 0}
          <div class="queue-empty">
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
                <span class="queue-num">
                  {#if i === queueIndex}
                    <Icon name="play" size={12} />
                  {:else}
                    {String(i + 1).padStart(2, "0")}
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
        {/if}
      </div>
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
              class:active={eqPresetName === preset.name}
              aria-pressed={eqPresetName === preset.name}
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
                step="1"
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
        <span class="audio-icon-well audio-pill-icon"><Icon name="headset" size={22} filled={fxOn} /></span>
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
            onclick={() => { fx8d = !fx8d; set8D(fx8d); }}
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

      <button class="audio-piece audio-eq-tile" style="--i:5" onclick={openEqualizer}>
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

  /* --- Disc --- */
  .disc-layer {
    position: absolute;
    left: 0;
    top: 0;
    width: 0;
    height: 0;
    z-index: 1;
    pointer-events: none;
    transform: translate(var(--cx), var(--cy));
    animation: discIn 560ms var(--ease-spring, cubic-bezier(0.22, 1, 0.36, 1)) both;
  }

  .disc-under {
    position: absolute;
    background: radial-gradient(circle closest-side at 50% 50%, #1b1b1d 0%, #0d0d0e 70%, #050505 100%);
    box-shadow: 0 0 60px 12px rgba(0, 0, 0, 0.5);
  }

  .disc-under::before {
    content: "";
    position: absolute;
    inset: 0;
    border-radius: 50%;
    background: repeating-radial-gradient(
      circle closest-side at 50% 50%,
      transparent 0 2px,
      rgba(255, 255, 255, 0.045) 2px 3px
    );
    -webkit-mask: radial-gradient(
      circle closest-side,
      transparent 0 calc(84% + 4px),
      #000 calc(84% + 5px) calc(100% - 1px),
      transparent 100%
    );
    mask: radial-gradient(
      circle closest-side,
      transparent 0 calc(84% + 4px),
      #000 calc(84% + 5px) calc(100% - 1px),
      transparent 100%
    );
  }

  .disc-under::after {
    content: "";
    position: absolute;
    inset: 0;
    border-radius: 50%;
    box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.06);
    background:
      radial-gradient(circle closest-side, transparent 0 87.2%, rgba(255, 255, 255, 0.05) 87.3% 87.9%, transparent 88%),
      radial-gradient(circle closest-side, transparent 0 93.1%, rgba(255, 255, 255, 0.04) 93.2% 93.8%, transparent 93.9%),
      radial-gradient(circle closest-side, transparent 0 97.4%, rgba(255, 255, 255, 0.03) 97.5% 99%, transparent 99.1%);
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
    overflow: visible;
    animation: fadeIn 520ms ease-out both;
  }

  .arc-hit {
    pointer-events: stroke;
    cursor: pointer;
    touch-action: none;
    outline: none;
  }

  .arc-hit:focus-visible {
    stroke: rgba(255, 69, 58, 0.32);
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
    color: rgba(255, 255, 255, 0.68);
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
    background: rgba(255, 255, 255, 0.45);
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
    color: rgba(255, 255, 255, 0.65);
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

  .col-btn:focus-visible,
  .pill-cell:focus-visible,
  .ctl-btn:focus-visible,
  .grabber-btn:focus-visible,
  .vol-sign:focus-visible {
    outline: none;
    box-shadow: 0 0 0 2px var(--accent-red, #ff453a);
  }

  .col-btn.active {
    color: var(--accent, #f2f2ee);
  }

  @media (hover: hover) and (pointer: fine) {
    .col-btn:hover {
      color: var(--text, #f2f2ee);
      background: rgba(255, 255, 255, 0.08);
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
    color: rgba(255, 255, 255, 0.68);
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

  .vol-track:focus-visible {
    outline: none;
    box-shadow: 0 0 0 2px var(--accent-red, #ff453a);
  }

  .vol-line {
    width: 6px;
    height: 100%;
    border-radius: 3px;
    background: rgba(255, 255, 255, 0.22);
    transition: transform 160ms cubic-bezier(0.22, 1, 0.36, 1);
  }

  .vol-fill {
    position: absolute;
    bottom: 0;
    left: 50%;
    width: 6px;
    margin-left: -3px;
    border-radius: 3px;
    background: rgba(255, 255, 255, 0.9);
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

  .info-artist {
    font-size: 14px;
    font-weight: 600;
    color: rgba(255, 255, 255, 0.68);
    line-height: 1.15;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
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
    border: 1px solid rgba(255, 255, 255, 0.12);
    overflow: hidden;
    box-sizing: border-box;
  }

  .frost::before {
    content: "";
    position: absolute;
    inset: 0;
    border-radius: inherit;
    background: rgba(8, 8, 14, 0.32);
    pointer-events: none;
  }

  .frost::after {
    content: "";
    position: absolute;
    top: 0;
    left: calc(var(--r, 22px) * 0.6);
    right: calc(var(--r, 22px) * 0.6);
    height: 1px;
    background: rgba(255, 255, 255, 0.28);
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

  @media (hover: hover) and (pointer: fine) {
    .pill-cell:hover {
      background: rgba(255, 255, 255, 0.07);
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
    background: rgba(255, 255, 255, 0.28);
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
    background: rgba(242, 242, 238, 0.86);
    color: #0a0a0a;
    border: 1px solid rgba(255, 255, 255, 0.35);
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
      background: rgba(255, 255, 255, 0.08);
    }
    .ctl-btn.play:hover {
      background: rgba(255, 255, 255, 0.96);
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
    color: rgba(255, 255, 255, 0.68);
    line-height: 1.2;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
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
    padding: 4px 0 12px;
    opacity: 0;
    transform: translateY(18px);
    pointer-events: none;
    transition:
      opacity 260ms cubic-bezier(0.23, 1, 0.32, 1),
      transform 260ms cubic-bezier(0.23, 1, 0.32, 1);
  }

  .land-panel.lyrics-open .land-lyrics {
    opacity: 1;
    transform: translateY(0);
    pointer-events: auto;
  }

  .land-lyric-line {
    margin: 0 0 8px;
    font-size: 18px;
    font-weight: 600;
    line-height: 1.25;
    color: rgba(255, 255, 255, 0.55);
  }

  .land-lyric-line.first {
    color: var(--text, #f2f2ee);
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

  /* --- Overlays --- */
  .overlay-backdrop {
    position: fixed;
    inset: 0;
    z-index: 40;
    background: rgba(0, 0, 0, 0.66);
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
    box-shadow: var(--shadow-float);
    animation: sheet 280ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
  }

  .sheet-grabber {
    width: 42px;
    height: 5px;
    border-radius: 3px;
    background: rgba(242, 242, 238, 0.22);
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

  .icon-btn:focus-visible {
    outline: none;
    box-shadow: 0 0 0 2px var(--accent-red, #ff453a);
  }

  @media (hover: hover) and (pointer: fine) {
    .icon-btn:hover {
      background: #222222;
    }
  }

  .lyrics-content {
    overflow-y: auto;
    padding: 14px;
    border-radius: 16px;
    background: var(--recessed, #030303);
    box-shadow: var(--shadow-dn);
    max-height: 48dvh;
  }

  .lyrics-text {
    margin: 0;
    font-family: inherit;
    font-size: 17px;
    line-height: 1.55;
    color: var(--text, #f2f2ee);
    white-space: pre-wrap;
  }

  /* Queue */
  .queue-head-actions {
    display: flex;
    align-items: center;
    gap: 8px;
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

  .text-btn:focus-visible,
  .queue-grip:focus-visible,
  .queue-main:focus-visible,
  .queue-remove:focus-visible {
    outline: none;
    box-shadow: 0 0 0 2px var(--accent-red, #ff453a);
  }

  @media (hover: hover) and (pointer: fine) {
    .text-btn:hover {
      color: var(--text, #f2f2ee);
      background: rgba(255, 255, 255, 0.06);
    }
  }

  .queue-list {
    overflow-y: auto;
    border-radius: 18px;
    background: var(--panel-dark, #161616);
    border: 1px solid var(--border, #262626);
    padding: 4px;
  }

  .queue-item {
    display: flex;
    align-items: center;
    gap: 2px;
    min-height: 58px;
    padding: 3px 4px 3px 0;
    border-radius: 14px;
    transition: background-color 140ms linear;
  }

  .queue-item:active {
    background: var(--recessed, #030303);
  }

  .queue-item.current {
    background: var(--recessed, #030303);
    box-shadow: var(--shadow-dn);
  }

  @media (hover: hover) and (pointer: fine) {
    .queue-item:not(.current):hover {
      background: #202020;
    }
  }

  .queue-grip {
    width: 44px;
    height: 44px;
    flex-shrink: 0;
    border: none;
    border-radius: 12px;
    background: transparent;
    color: var(--text-2, #8c8c87);
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: grab;
    touch-action: none;
    transition: color 140ms ease;
  }

  .queue-grip:active {
    cursor: grabbing;
    color: var(--text, #f2f2ee);
  }

  .queue-main {
    flex: 1;
    min-width: 0;
    min-height: 44px;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 4px 4px;
    border: none;
    border-radius: 12px;
    background: transparent;
    color: inherit;
    text-align: left;
    cursor: pointer;
  }

  .queue-num {
    width: 24px;
    flex-shrink: 0;
    font-size: 13px;
    color: var(--text-2, #8c8c87);
    display: flex;
    justify-content: center;
    font-variant-numeric: tabular-nums;
  }

  .queue-item.current .queue-num {
    color: var(--accent-red, #ff453a);
  }

  .queue-info {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .queue-title {
    font-size: 16px;
    font-weight: 700;
    line-height: 1.12;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .queue-item.current .queue-title {
    color: var(--accent-red, #ff453a);
  }

  .queue-artist {
    font-size: 13px;
    color: var(--text-2, #8c8c87);
    line-height: 1.2;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .queue-dur {
    font-size: 12px;
    color: var(--text-2, #8c8c87);
    font-variant-numeric: tabular-nums;
    flex-shrink: 0;
  }

  .queue-remove {
    width: 44px;
    height: 44px;
    flex-shrink: 0;
    border: none;
    border-radius: 12px;
    background: transparent;
    color: var(--text-2, #8c8c87);
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition: transform 120ms cubic-bezier(0.2, 0, 0, 1), color 150ms ease;
  }

  .queue-remove:active {
    transform: scale(0.9);
    color: var(--accent-red, #ff453a);
  }

  @media (hover: hover) and (pointer: fine) {
    .queue-remove:hover {
      color: var(--accent-red, #ff453a);
      background: rgba(255, 255, 255, 0.05);
    }
  }

  .queue-empty {
    padding: 28px 16px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    text-align: center;
  }

  .queue-empty-title {
    font-size: 16px;
    font-weight: 700;
    color: var(--text, #f2f2ee);
  }

  .queue-empty-hint {
    font-size: 13px;
    color: var(--text-2, #8c8c87);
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

  .chip-btn:focus-visible,
  .pill-btn:focus-visible {
    outline: none;
    box-shadow: 0 0 0 2px var(--accent-red, #ff453a);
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
      background: #222222;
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
    padding: 2px 2px 6px;
  }

  .eq-presets {
    display: flex;
    flex-wrap: nowrap;
    gap: 8px;
    overflow-x: auto;
    padding: 2px 2px 4px;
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
    padding: 10px 12px;
    border-radius: 18px;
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
      rgba(255, 255, 255, 0.16) 100%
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

  .eq-slider:focus-visible {
    box-shadow: 0 0 0 2px var(--accent-red, #ff453a);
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
    max-width: 430px;
    max-height: 100dvh;
    margin: 0 auto;
    box-sizing: border-box;
    padding: 8px 14px calc(16px + env(safe-area-inset-bottom, 0px));
    display: flex;
    flex-direction: column;
    gap: 10px;
    overflow-y: auto;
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

  .audio-grabber-btn:focus-visible {
    outline: none;
    box-shadow: 0 0 0 2px var(--accent-red, #ff453a);
  }

  .audio-grabber {
    width: 40px;
    height: 5px;
    border-radius: 3px;
    background: rgba(255, 255, 255, 0.45);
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
    box-shadow: var(--shadow-up);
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
    box-shadow: var(--shadow-up);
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
    background: #222220;
  }

  .audio-tile:active {
    transform: scale(0.97);
    box-shadow: var(--shadow-dn);
  }

  .audio-tile:focus-visible,
  .audio-eq-tile:focus-visible,
  .detent-slider:focus-visible,
  .sleep-row:focus-visible {
    outline: none;
    box-shadow: 0 0 0 2px var(--accent-red, #ff453a);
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
    background: #0a0a0a;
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
    box-sizing: border-box;
    padding: 8px;
    border-radius: 22px;
    border: 1px solid var(--border, #262626);
    background: var(--float, #1c1c1c);
    box-shadow: var(--shadow-float);
    display: flex;
    flex-direction: column;
    gap: 2px;
    transform: translate(-50%, -50%);
    animation: menuPopCenter 180ms cubic-bezier(0.16, 1, 0.3, 1) both;
  }

  .sleep-row {
    min-height: 44px;
    padding: 0 10px;
    border: none;
    border-radius: 12px;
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
      background: #202020;
    }
    .audio-tile.on:hover {
      background: #262624;
    }
    .sleep-row:not(.on):hover {
      background: rgba(255, 255, 255, 0.06);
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
    box-shadow: var(--shadow-up);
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
    background: #4a4a48;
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
    padding: 10px 16px;
    border-radius: 22px;
    border: 1px solid var(--border, #262626);
    background: var(--surface, #1a1a1a);
    box-shadow: var(--shadow-up);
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

  .audio-eq-tile:active {
    transform: scale(0.98);
    box-shadow: var(--shadow-dn);
  }

  @media (hover: hover) and (pointer: fine) {
    .audio-eq-tile:hover {
      background: #222222;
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
      max-width: 760px;
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1.15fr);
      gap: 8px;
      align-items: stretch;
      padding: 6px calc(14px + env(safe-area-inset-right, 0px)) calc(8px + env(safe-area-inset-bottom, 0px))
        calc(14px + env(safe-area-inset-left, 0px));
      overflow-y: visible;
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

    .audio-eq-tile {
      grid-column: 1 / -1;
      min-height: 48px;
      padding: 6px 14px;
      border-radius: 20px;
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
</style>
