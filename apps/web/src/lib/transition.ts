// Player open/close transition. A kept-mounted player screen lives inside a
// clipping frame that scales from the tapped pill / card to full screen, with
// a separate cover flight layer and veil/screen opacity curves. Only
// transform, opacity and (for flat pills) frame dimensions are animated.

import { appState, setRoute, syncRouteFromHistory } from "./state.ts";

export interface PlayerOrigin {
  x: number;
  y: number;
  w: number;
  h: number;
  r: number;
  ax: number;
  ay: number;
  aw: number;
  ah: number;
  ar: number;
  sized: boolean;
  fade: boolean;
  slab: boolean;
  vinyl: boolean;
  vw: number;
  vh: number;
}

export const FADE_LAND = 0.08;

let lastOrigin: PlayerOrigin | null = null;
let registeredOrigin: PlayerOrigin | null = null;
let currentOrigin: PlayerOrigin | null = null;
let openSize = { w: 0, h: 0 };
let p = 0;
let rafId = 0;
let activeToken = 0;
let openAnim = false;
let closingAnim = false;
let dragging = false;
let playerSettled = false;
let prewarmHook: (() => void) | null = null;
let live = false;
let artOff = false;
let safetyTimer: ReturnType<typeof setTimeout> | undefined;
let unmountTimer: ReturnType<typeof setTimeout> | undefined;

type SettledListener = (settled: boolean) => void;
const settledListeners = new Set<SettledListener>();

type ProgressListener = (progress: number) => void;
const progressListeners = new Set<ProgressListener>();

type LifecycleListener = () => void;
const openedListeners = new Set<LifecycleListener>();
const closedListeners = new Set<LifecycleListener>();

export function isPlayerSettled(): boolean {
  return playerSettled;
}

export function isPlayerClosing(): boolean {
  return closingAnim;
}

export function getPlayerProgress(): number {
  return p;
}

export function onPlayerProgress(fn: ProgressListener): () => void {
  progressListeners.add(fn);
  fn(p);
  return () => progressListeners.delete(fn);
}

function notifyProgress(pv: number): void {
  for (const fn of progressListeners) fn(pv);
}

export function onPlayerSettled(fn: SettledListener): () => void {
  settledListeners.add(fn);
  return () => settledListeners.delete(fn);
}

function setPlayerSettled(settled: boolean): void {
  if (playerSettled === settled) return;
  playerSettled = settled;
  for (const fn of settledListeners) fn(settled);
}

export function onPlayerOpened(fn: LifecycleListener): () => void {
  openedListeners.add(fn);
  return () => openedListeners.delete(fn);
}

export function onPlayerClosed(fn: LifecycleListener): () => void {
  closedListeners.add(fn);
  return () => closedListeners.delete(fn);
}

function notifyOpened(): void {
  for (const fn of openedListeners) fn();
}

function notifyClosed(): void {
  for (const fn of closedListeners) fn();
}

const SPRING = { stiffness: 210, damping: 24, mass: 1 };
const CLOSE_MS = 360;
const CLOSE_EASE = [0.3, 0, 0.15, 1] as const;

export function setPrewarmHook(fn: (() => void) | null) {
  prewarmHook = fn;
}

export function registerPlayerOrigin(origin: PlayerOrigin | null): void {
  registeredOrigin = origin;
}

export function prewarmPlayer() {
  prewarmHook?.();
}

function clearSafety(): void {
  if (safetyTimer !== undefined) {
    clearTimeout(safetyTimer);
    safetyTimer = undefined;
  }
}

function clearUnmount(): void {
  if (unmountTimer !== undefined) {
    clearTimeout(unmountTimer);
    unmountTimer = undefined;
  }
}

function warmEls(origin: PlayerOrigin): void {
  const els = getEls();
  if (!els) return;
  applyFrame(els, origin, 0);
  els.stage.style.display = "block";
  els.stage.style.visibility = "hidden";
  els.stage.style.pointerEvents = "none";
  els.fly.style.pointerEvents = "none";
  void els.frame.offsetHeight;
  els.stage.style.display = "none";
  els.stage.style.visibility = "";
}

export function warmPlayerStage() {
  if (appState.route === "/player" || openAnim || closingAnim || dragging) return;
  const origin = currentOrigin ?? lastOrigin ?? defaultOrigin();
  warmEls(origin);
}

function prefersReducedMotion(): boolean {
  if (appState.reducedMotion) return true;
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

function rectOf(el: Element): DOMRect {
  return el.getBoundingClientRect();
}

function radiusOf(el: Element, rect: DOMRect): number {
  const style = getComputedStyle(el);
  const parsed = parseFloat(style.borderTopLeftRadius) || 0;
  return parsed > 0 ? parsed : Math.min(rect.width, rect.height) * 0.28;
}

function isVinylPlayer(): boolean {
  return !!document.querySelector("[data-player-screen] .disc-layer");
}

function originFromElements(artEl: Element, frameEl: Element | null): PlayerOrigin {
  const ar = rectOf(artEl);
  const frame = frameEl && frameEl !== artEl ? rectOf(frameEl) : ar;
  const frameRadius = frameEl && frameEl !== artEl
    ? radiusOf(frameEl, frame)
    : radiusOf(artEl, ar);
  const artRadius = radiusOf(artEl, ar);
  const aspect = frame.height > 0 ? frame.width / frame.height : 1;
  return {
    x: frame.left,
    y: frame.top,
    w: frame.width,
    h: frame.height,
    r: frameRadius,
    ax: ar.left,
    ay: ar.top,
    aw: ar.width,
    ah: ar.height,
    ar: artRadius,
    sized: aspect > 2.2,
    fade: !!(frameEl && frameEl.hasAttribute("data-fade")),
    slab: !!(frameEl && frameEl.hasAttribute("data-slab")),
    vinyl: isVinylPlayer(),
    vw: window.innerWidth,
    vh: window.innerHeight,
  };
}

function captureOrigin(el?: Element | null): PlayerOrigin | null {
  let artEl: Element | null = null;
  if (el) {
    const candidate = el.matches("[data-mini-origin]")
      ? el
      : el.querySelector("[data-mini-origin]");
    if (candidate && rectOf(candidate).width > 0) artEl = candidate;
  }
  if (!artEl) {
    const preferred = document.querySelector("[data-player-frame] [data-mini-origin]");
    if (preferred && rectOf(preferred).width > 0) artEl = preferred;
  }
  if (!artEl) {
    const fallback = document.querySelector("[data-mini-origin]");
    if (fallback && rectOf(fallback).width > 0) artEl = fallback;
  }
  if (!artEl) return null;
  const frameEl = artEl.closest("[data-player-frame]");
  const origin = originFromElements(artEl, frameEl);
  if (origin.aw <= 0 || origin.ah <= 0) return null;
  return origin;
}

function defaultOrigin(): PlayerOrigin {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const x = vw / 2 - 24;
  const y = vh - 120;
  return {
    x,
    y,
    w: 48,
    h: 48,
    r: 24,
    ax: x,
    ay: y,
    aw: 48,
    ah: 48,
    ar: 24,
    sized: false,
    fade: false,
    slab: false,
    vinyl: isVinylPlayer(),
    vw,
    vh,
  };
}

function fullscreenOrigin(): PlayerOrigin {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  return {
    x: 0,
    y: 0,
    w: vw,
    h: vh,
    r: 0,
    ax: 0,
    ay: 0,
    aw: vw,
    ah: vh,
    ar: 0,
    sized: false,
    fade: false,
    slab: false,
    vinyl: isVinylPlayer(),
    vw,
    vh,
  };
}

function cloneOrigin(o: PlayerOrigin): PlayerOrigin {
  return { ...o };
}

interface StageEls {
  stage: HTMLElement;
  frame: HTMLElement;
  inner: HTMLElement;
  screen: HTMLElement;
  veil: HTMLElement;
  fly: HTMLElement;
  flyClip: HTMLElement;
  flyShadow: HTMLElement | null;
  flySlab: HTMLElement | null;
}

function getEls(): StageEls | null {
  const stage = document.querySelector("[data-player-stage]") as HTMLElement | null;
  if (!stage) return null;
  const frame = stage.querySelector("[data-player-frame]") as HTMLElement | null;
  const inner = stage.querySelector("[data-player-inner]") as HTMLElement | null;
  const screen = stage.querySelector("[data-player-screen]") as HTMLElement | null;
  const veil = stage.querySelector("[data-player-veil]") as HTMLElement | null;
  const fly = stage.querySelector("[data-player-fly]") as HTMLElement | null;
  const flyClip = stage.querySelector("[data-player-fly-clip]") as HTMLElement | null;
  const flyShadow = stage.querySelector("[data-player-fly-shadow]") as HTMLElement | null;
  const flySlab = stage.querySelector("[data-player-fly-slab]") as HTMLElement | null;
  if (!frame || !inner || !screen || !veil || !fly || !flyClip) return null;
  return { stage, frame, inner, screen, veil, fly, flyClip, flyShadow, flySlab };
}

function clamp(v: number, lo = 0, hi = 1) {
  return Math.max(lo, Math.min(hi, v));
}

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t;
}

function interpolate(v: number, stops: number[], outputs: number[]): number {
  if (v <= stops[0]) return outputs[0];
  const last = stops.length - 1;
  if (v >= stops[last]) return outputs[last];
  for (let i = 0; i < last; i++) {
    const s0 = stops[i];
    const s1 = stops[i + 1];
    if (v <= s1) {
      const t = (v - s0) / Math.max(1e-6, s1 - s0);
      return outputs[i] + (outputs[i + 1] - outputs[i]) * t;
    }
  }
  return outputs[last];
}

function radiusAt(o: PlayerOrigin, pv: number, W: number): number {
  const base = interpolate(pv, [0, 0.97, 1], [o.r, 48, 0]);
  const round = o.r >= o.w / 2 - 0.5;
  if (!round) return base;
  const size = lerp(o.w, W, pv);
  const t = clamp(pv / 0.35);
  return (size / 2) * (1 - t) + base * t;
}

function artRadiusAt(o: PlayerOrigin, pv: number, W: number): number {
  if (o.ar === o.r && o.aw === o.w) return radiusAt(o, pv, W);
  return interpolate(pv, [0, 0.97, 1], [o.ar, 48, 0]);
}

function setFlyArt(flyClip: HTMLElement) {
  const track = appState.currentTrack;
  const key = track?.id ?? "idle";
  if (flyClip.dataset.artKey === key) return;
  flyClip.dataset.artKey = key;
  flyClip.textContent = "";
  flyClip.style.backgroundColor = track?.color || "#161616";
  if (track?.thumbnail) {
    const img = document.createElement("img");
    img.src = track.thumbnail;
    img.alt = "";
    img.draggable = false;
    img.style.cssText = "position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block";
    flyClip.appendChild(img);
  }
}

function applyFrame(els: StageEls, o: PlayerOrigin, pv: number) {
  const W = window.innerWidth;
  const H = window.innerHeight;

  if (pv >= 0.999) {
    normalizeFullStage(els);
    notifyProgress(pv);
    return;
  }

  const sw = interpolate(pv, [0, 1], [Math.max(0.001, o.w / W), 1]);
  const sh = interpolate(pv, [0, 1], [Math.max(0.001, o.h / H), 1]);
  const k = Math.max(sw, sh);
  const r = radiusAt(o, pv, W);
  const tx = o.x * (1 - pv);
  const ty = o.y * (1 - pv);

  if (o.sized) {
    els.frame.style.width = `${W * sw}px`;
    els.frame.style.height = `${H * sh}px`;
    els.frame.style.borderRadius = `${Math.max(0, r)}px`;
    els.frame.style.transform = `translate3d(${tx}px, ${ty}px, 0)`;
    els.inner.style.transform = `scale(${k})`;
  } else {
    els.frame.style.width = `${W}px`;
    els.frame.style.height = `${H}px`;
    els.frame.style.transform = `translate3d(${tx}px, ${ty}px, 0) scale(${sw}, ${sh})`;
    els.frame.style.borderRadius = `${Math.max(0, r / Math.max(0.001, (sw + sh) / 2))}px`;
    els.inner.style.transform = `scale(${k / sw}, ${k / sh})`;
  }
  els.inner.style.width = `${W}px`;
  els.inner.style.height = `${H}px`;
  els.frame.style.opacity = "1";

  // Root visibility: fade mode fades the whole overlay in over the final sliver
  // of a pill landing; otherwise a sized pill or an unmounted stage is hidden
  // once p reaches zero, while a slab bubble stays matched over the real one.
  let rootOpacity: number;
  if (o.fade && o.sized) {
    rootOpacity = interpolate(pv, [0.003, FADE_LAND], [0, 1]);
  } else {
    rootOpacity = (o.sized || !live) && pv < 0.003 ? 0 : 1;
  }
  els.stage.style.opacity = `${rootOpacity}`;

  const screenOpacity = interpolate(pv, [0.22, 0.55], [0, 1]);
  els.screen.style.opacity = `${screenOpacity}`;
  const veilOpacity = interpolate(pv, [0, 0.04, 0.3, 0.92], [0, 1, 1, 0]);
  els.veil.style.opacity = `${veilOpacity}`;

  const A = Math.min(W, H);
  const artScale = interpolate(pv, [0, 1], [o.aw / Math.max(1, A), 1]);
  const artR = artRadiusAt(o, pv, W);
  const flyOpacity = artOff
    ? 0
    : o.vinyl
      ? interpolate(pv, [0, 0.2], [1, 0])
      : interpolate(pv, [0.25, 0.6], [1, 0]);
  const hasSlab = o.slab && o.w > 0;
  const slabRadius = hasSlab ? (o.r * A) / o.w : 0;
  const shadowOpacity = hasSlab ? interpolate(pv, [0, 0.25], [1, 0]) : 0;
  const slabOpacity = hasSlab ? interpolate(pv, [0, 0.3], [1, 0]) : 0;

  els.fly.style.width = `${A}px`;
  els.fly.style.height = `${A}px`;
  els.fly.style.opacity = `${flyOpacity}`;
  els.fly.style.transform = `translate3d(${o.ax * (1 - pv)}px, ${o.ay * (1 - pv)}px, 0) scale(${artScale})`;
  els.flyClip.style.opacity = "1";
  els.flyClip.style.borderRadius = `${Math.max(0, artR / Math.max(0.001, artScale))}px`;
  if (els.flyShadow) {
    els.flyShadow.style.opacity = `${shadowOpacity}`;
    els.flyShadow.style.borderRadius = `${slabRadius}px`;
    const themeId = document.documentElement.dataset.theme;
    if (hasSlab && themeId !== "material" && themeId !== "pop") {
      const light = document.documentElement.dataset.themeMode === "light";
      const k2 = light ? 0.55 : 1;
      const e = 7 * 1.15 * (A / o.w);
      els.flyShadow.style.boxShadow = `0px ${(e * 0.25).toFixed(1)}px ${(e * 0.5).toFixed(1)}px rgba(0,0,0,${(0.45 * k2).toFixed(2)}), 0px ${(e * 1.6).toFixed(1)}px ${(e * 4.2).toFixed(1)}px rgba(0,0,0,${(0.32 * k2).toFixed(2)})`;
    } else {
      els.flyShadow.style.boxShadow = "none";
    }
  }
  if (els.flySlab) {
    els.flySlab.style.opacity = `${slabOpacity}`;
    els.flySlab.style.borderRadius = `${hasSlab ? slabRadius : artR}px`;
  }
  setFlyArt(els.flyClip);
  els.fly.style.pointerEvents =
    live && !openAnim && appState.route !== "/player" && els.stage.style.display !== "none" ? "auto" : "none";
  notifyProgress(pv);
}

function normalizeFullStage(els: StageEls) {
  els.frame.style.width = "100%";
  els.frame.style.height = "100%";
  els.frame.style.transform = "translate3d(0px, 0px, 0)";
  els.frame.style.borderRadius = "0px";
  els.frame.style.opacity = "1";
  els.inner.style.width = "100%";
  els.inner.style.height = "100%";
  els.inner.style.transform = "none";
  els.screen.style.opacity = "1";
  els.veil.style.opacity = "0";
  els.fly.style.opacity = "0";
  els.fly.style.pointerEvents = "none";
  els.stage.style.opacity = "1";
  if (appState.route === "/player" || dragging) els.stage.style.pointerEvents = "auto";
}

function showStage(els: StageEls) {
  els.stage.style.display = "block";
  els.stage.style.visibility = "visible";
  els.stage.style.opacity = "1";
  els.stage.style.pointerEvents = appState.route === "/player" ? "auto" : "none";
}

function hideStage(els: StageEls) {
  els.stage.style.display = "none";
  els.stage.style.pointerEvents = "none";
  els.stage.style.opacity = "";
  els.fly.style.pointerEvents = "none";
}

function cancelAnim() {
  activeToken += 1;
  if (rafId) {
    cancelAnimationFrame(rafId);
    rafId = 0;
  }
  clearSafety();
}

function runSpring(
  els: StageEls,
  o: PlayerOrigin,
  cfg: {
    target: number;
    startP: number;
    startV: number;
    stiffness: number;
    damping: number;
    maxMs: number;
    onDone: () => void;
  },
) {
  cancelAnim();
  const token = activeToken;
  const { target, stiffness, damping, maxMs, onDone } = cfg;
  let x = cfg.startP;
  let v = cfg.startV;
  const t0 = performance.now();
  let lastT = t0;
  p = x;
  applyFrame(els, o, p);

  const step = (now: number) => {
    if (token !== activeToken) return;
    const elapsed = now - t0;
    let dtTotal = Math.min(32, now - lastT) / 1000;
    lastT = now;
    let clamped = false;
    while (dtTotal > 0) {
      const dt = Math.min(0.008, dtTotal);
      dtTotal -= dt;
      const a = -stiffness * (x - target) - damping * v;
      v += a * dt;
      x += v * dt;
      if (target >= 1 && x >= 1) {
        x = 1;
        v = 0;
        clamped = true;
        break;
      }
      if (target <= 0 && x <= 0) {
        x = 0;
        v = 0;
        clamped = true;
        break;
      }
    }
    const settled =
      clamped ||
      elapsed >= maxMs ||
      (Math.abs(target - x) < 0.0015 && Math.abs(v) < 0.02);
    if (target >= 1) x = Math.min(1, x);
    if (target <= 0) x = Math.max(0, x);
    p = settled ? target : x;
    applyFrame(els, o, p);
    if (settled) {
      rafId = 0;
      onDone();
      return;
    }
    rafId = requestAnimationFrame(step);
  };
  rafId = requestAnimationFrame(step);
}

function stopMoving(els: StageEls | null, o: PlayerOrigin | null) {
  openAnim = false;
  clearSafety();
  if (!els || !o) return;
  p = 1;
  applyFrame(els, o, 1);
  if (closingAnim || dragging || appState.route !== "/player") return;
  setPlayerSettled(true);
  notifyOpened();
}

function finishClose() {
  if (appState.route === "/player") {
    // Route did not leave the player (e.g. a close was cancelled); do not
    // leave the closing flag stuck.
    if (!live) return;
    closingAnim = false;
    openAnim = false;
    return;
  }
  clearSafety();
  clearUnmount();
  openAnim = false;
  closingAnim = false;
  dragging = false;
  setPlayerSettled(false);
  notifyClosed();
  unmountTimer = setTimeout(() => {
    unmountTimer = undefined;
    if (appState.route !== "/player") {
      live = false;
      const els = getEls();
      if (els) hideStage(els);
    }
  }, 600);
}

function animateOpenFrom(els: StageEls, o: PlayerOrigin, startP: number, startV = 0) {
  openAnim = true;
  closingAnim = false;
  setPlayerSettled(false);
  els.stage.style.pointerEvents = appState.route === "/player" ? "auto" : "none";
  runSpring(els, o, {
    target: 1,
    startP,
    startV,
    stiffness: SPRING.stiffness,
    damping: SPRING.damping,
    maxMs: 900,
    onDone: () => stopMoving(els, o),
  });
  safetyTimer = setTimeout(() => {
    safetyTimer = undefined;
    if (!openAnim) return;
    stopMoving(els, o);
  }, 900);
}

function animateClose(els: StageEls, o: PlayerOrigin) {
  cancelAnim();
  const token = activeToken;
  openAnim = false;
  closingAnim = true;
  setPlayerSettled(false);
  live = true;
  p = 1;
  showStage(els);
  els.stage.style.pointerEvents = "none";

  const t0 = performance.now();
  const [x1, y1, x2, y2] = CLOSE_EASE;
  const bez = (t: number) => {
    const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
    const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
    let u = t;
    for (let i = 0; i < 6; i++) {
      const xEst = ((ax * u + bx) * u + cx) * u;
      const dx = (3 * ax * u + 2 * bx) * u + cx;
      if (Math.abs(dx) < 1e-5) break;
      u -= (xEst - t) / dx;
      u = Math.max(0, Math.min(1, u));
    }
    return ((ay * u + by) * u + cy) * u;
  };

  const step = (now: number) => {
    if (token !== activeToken) return;
    const t = clamp((now - t0) / CLOSE_MS);
    p = 1 - bez(t);
    applyFrame(els, o, p);
    if (t >= 1) {
      rafId = 0;
      p = 0;
      applyFrame(els, o, 0);
      finishClose();
      return;
    }
    rafId = requestAnimationFrame(step);
  };
  rafId = requestAnimationFrame(step);
  safetyTimer = setTimeout(() => {
    safetyTimer = undefined;
    if (closingAnim) finishClose();
  }, 900);
}

function normalizeDragOrigin(o: PlayerOrigin): PlayerOrigin {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  if (o.vw !== vw || o.vh !== vh) {
    o.vw = vw;
    o.vh = vh;
  }
  return o;
}

let dragOrigin: PlayerOrigin | null = null;
let dragLastY = 0;
let dragLastT = 0;
let dragVelocity = 0;

export function beginPlayerDrag(): void {
  if (appState.route !== "/player") return;
  const els = getEls();
  if (!els) return;
  cancelAnim();
  openAnim = false;
  closingAnim = false;
  dragging = true;
  live = true;
  setPlayerSettled(false);
  p = Math.max(0.001, Math.min(1, p));
  showStage(els);
  els.stage.style.pointerEvents = "auto";
  const candidate = currentOrigin ?? lastOrigin ?? registeredOrigin ?? defaultOrigin();
  dragOrigin = normalizeDragOrigin(cloneOrigin(candidate));
  currentOrigin = dragOrigin;
  dragVelocity = 0;
  dragLastY = 0;
  dragLastT = performance.now();
  applyFrame(els, dragOrigin, 1);
}

export function movePlayerDrag(dy: number): void {
  if (!dragging || !dragOrigin) return;
  const els = getEls();
  if (!els) return;
  const H = window.innerHeight;
  const now = performance.now();
  const dt = Math.max(1, now - dragLastT);
  if (dt > 0) {
    const nextY = Math.max(0, dy);
    if (nextY !== dragLastY) {
      const stepV = ((nextY - dragLastY) / dt) * 1000;
      dragVelocity = dragVelocity * 0.35 + stepV * 0.65;
    }
    dragLastY = nextY;
    dragLastT = now;
  }
  const t = dy;
  p = t >= 0 ? 1 - Math.min(1, t / Math.max(1, H * 0.9)) : 1;
  applyFrame(els, dragOrigin, p);
}

export function endPlayerDrag(dy: number): void {
  if (!dragging) return;
  dragging = false;
  const els = getEls();
  const o = dragOrigin
    ? normalizeDragOrigin(cloneOrigin(dragOrigin))
    : normalizeDragOrigin(cloneOrigin(currentOrigin ?? lastOrigin ?? defaultOrigin()));
  dragOrigin = null;
  if (!els) {
    dragVelocity = 0;
    return;
  }
  const velocityY = dragVelocity;
  dragVelocity = 0;
  const H = window.innerHeight;
  const dist = Math.max(1, H * 0.9);
  const v = -velocityY / dist;
  if (dy > 120 || velocityY > 900) {
    const startP = p;
    closingAnim = true;
    live = true;
    const target = playerReturnTarget();
    leavePlayer(target);
    openAnim = false;
    setPlayerSettled(false);
    showStage(els);
    els.stage.style.pointerEvents = "none";
    const token = activeToken;
    void token;
    runSpring(els, o, {
      target: 0,
      startP,
      startV: v,
      stiffness: 273.4,
      damping: 33.1,
      maxMs: 900,
      onDone: finishClose,
    });
    safetyTimer = setTimeout(() => {
      safetyTimer = undefined;
      if (closingAnim) finishClose();
    }, 900);
  } else {
    openAnim = true;
    closingAnim = false;
    setPlayerSettled(false);
    runSpring(els, o, {
      target: 1,
      startP: p,
      startV: v,
      stiffness: 246.7,
      damping: 25.1,
      maxMs: 900,
      onDone: () => stopMoving(els, o),
    });
    safetyTimer = setTimeout(() => {
      safetyTimer = undefined;
      if (openAnim) stopMoving(els, o);
    }, 900);
  }
}

export function cancelPlayerDrag(): void {
  if (!dragging) return;
  dragging = false;
  const els = getEls();
  const o = dragOrigin
    ? normalizeDragOrigin(cloneOrigin(dragOrigin))
    : normalizeDragOrigin(cloneOrigin(currentOrigin ?? lastOrigin ?? defaultOrigin()));
  dragOrigin = null;
  dragVelocity = 0;
  if (!els) return;
  openAnim = true;
  closingAnim = false;
  setPlayerSettled(false);
  runSpring(els, o, {
    target: 1,
    startP: p,
    startV: 0,
    stiffness: 246.7,
    damping: 25.1,
    maxMs: 900,
    onDone: () => stopMoving(els, o),
  });
  safetyTimer = setTimeout(() => {
    safetyTimer = undefined;
    if (openAnim) stopMoving(els, o);
  }, 900);
}

function waitForStage(attempt = 0): Promise<StageEls | null> {
  const els = getEls();
  if (els) return Promise.resolve(els);
  if (attempt > 6) return Promise.resolve(null);
  return new Promise((resolve) => {
    requestAnimationFrame(() => resolve(waitForStage(attempt + 1)));
  });
}

export function openPlayer(originEl?: Element | null): void {
  startOpen(captureOrigin(originEl) ?? registeredOrigin);
}

export function openPlayerAt(origin: PlayerOrigin): void {
  startOpen(origin);
}

function startOpen(origin: PlayerOrigin | null): void {
  const prev = appState.route;
  if (prev === "/player") return;
  appState.previousRoute = prev && prev !== "/login" ? prev : "/home";
  clearUnmount();

  const reduced = prefersReducedMotion();
  const provided = origin ?? registeredOrigin;
  if (provided) lastOrigin = provided;
  openSize = { w: window.innerWidth, h: window.innerHeight };
  prewarmPlayer();
  setRoute("/player");

  const alreadyLive = live && currentOrigin !== null;
  if (alreadyLive) {
    // Reopen while the close animation or unmount delay is still running:
    // keep the geometry and spring back to full screen from the current p.
    const els = getEls();
    if (!els) return;
    const o = currentOrigin!;
    showStage(els);
    animateOpenFrom(els, o, p, 0);
    return;
  }

  artOff = reduced;
  const startOrigin = reduced ? fullscreenOrigin() : cloneOrigin(provided ?? lastOrigin ?? defaultOrigin());
  if (window.innerWidth !== startOrigin.vw || window.innerHeight !== startOrigin.vh) {
    startOrigin.vw = window.innerWidth;
    startOrigin.vh = window.innerHeight;
  }
  if (!provided) { lastOrigin = startOrigin; }
  currentOrigin = startOrigin;
  live = true;
  p = 0;
  openAnim = false;
  closingAnim = false;
  dragging = false;
  cancelAnim();
  const tokenBefore = activeToken;
  void waitForStage().then((els) => {
    if (!els) return;
    // A close or another transition could have started while waiting.
    if (appState.route !== "/player") return;
    if (openAnim || closingAnim) return;
    if (tokenBefore !== activeToken) return;
    showStage(els);
    animateOpenFrom(els, startOrigin, 0, 0);
  });
}

export function reopenPlayer(): void {
  if (appState.route === "/player") return;
  const prev = appState.route;
  appState.previousRoute = prev && prev !== "/login" ? prev : "/home";
  clearUnmount();
  setRoute("/player");
  openSize = { w: window.innerWidth, h: window.innerHeight };
  if (!live || !currentOrigin) {
    // Fall back to a fresh open from the registered origin.
    registeredOrigin ??= lastOrigin ?? null;
    const o = registeredOrigin ?? lastOrigin ?? defaultOrigin();
    startOpenReopen(o);
    return;
  }
  const els = getEls();
  if (!els) return;
  showStage(els);
  animateOpenFrom(els, currentOrigin, p, 0);
}

function startOpenReopen(o: PlayerOrigin) {
  clearUnmount();
  cancelAnim();
  if (!currentOrigin) currentOrigin = cloneOrigin(o);
  live = true;
  p = 0;
  openAnim = false;
  closingAnim = false;
  dragging = false;
  artOff = prefersReducedMotion();
  const tokenBefore = activeToken;
  void waitForStage().then((els) => {
    if (!els || appState.route !== "/player") return;
    if (openAnim || closingAnim) return;
    if (tokenBefore !== activeToken) return;
    showStage(els);
    animateOpenFrom(els, currentOrigin!, 0, 0);
  });
}

function playerReturnTarget(): string {
  const prev = appState.previousRoute;
  return prev && prev !== "/player" && prev !== "/login" ? prev : "/home";
}

function leavePlayer(target: string): void {
  const state = typeof window !== "undefined" ? window.history.state : null;
  if (state && state.divineRoute === true && state.from === target) {
    // Update the route synchronously so the close animation can finish even
    // if the webview delivers popstate late; history.back() mirrors it.
    syncRouteFromHistory(target);
    try { window.history.back(); } catch {}
    return;
  }
  setRoute(target, { replace: true });
}

function refreshOriginForResize(vw: number, vh: number): PlayerOrigin {
  const resized = openSize.w > 0 && (Math.abs(openSize.w - vw) > 1 || Math.abs(openSize.h - vh) > 1);
  const base = currentOrigin ?? lastOrigin ?? defaultOrigin();
  if (!resized) return base;
  const o = registeredOrigin ?? captureOrigin();
  if (o && o.w > 0) {
    const next = cloneOrigin(base);
    next.x = o.x; next.y = o.y; next.w = o.w; next.h = o.h; next.r = o.r;
    next.ax = o.ax; next.ay = o.ay; next.aw = o.aw; next.ah = o.ah; next.ar = o.ar;
    next.vw = vw; next.vh = vh;
    lastOrigin = next;
    return next;
  }
  const fallback = cloneOrigin(base);
  fallback.vw = vw; fallback.vh = vh;
  fallback.x = Math.max(0, Math.min(vw - fallback.w, fallback.x));
  fallback.y = Math.max(0, Math.min(vh - fallback.h, fallback.y));
  fallback.ax = Math.max(0, Math.min(vw - fallback.aw, fallback.ax));
  fallback.ay = Math.max(0, Math.min(vh - fallback.ah, fallback.ay));
  return fallback;
}

export function closePlayer(): void {
  if (closingAnim) return;
  const target = playerReturnTarget();
  const els = getEls();
  if (!els) {
    live = false;
    openAnim = false;
    closingAnim = false;
    dragging = false;
    p = 0;
    setPlayerSettled(false);
    leavePlayer(target);
    notifyProgress(0);
    notifyClosed();
    return;
  }
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const o = refreshOriginForResize(vw, vh);
  currentOrigin = o;
  closingAnim = true;
  openAnim = false;
  leavePlayer(target);
  animateClose(els, o);
}

export function syncPlayerStage(): void {
  cancelAnim();
  clearUnmount();
  openAnim = false;
  closingAnim = false;
  dragging = false;
  dragOrigin = null;
  const els = getEls();
  if (appState.route === "/player") {
    live = true;
    p = 1;
    if (!els) return;
    showStage(els);
    setPlayerSettled(true);
    normalizeFullStage(els);
    notifyProgress(1);
    return;
  }
  live = false;
  p = 0;
  if (els) hideStage(els);
  setPlayerSettled(false);
  notifyProgress(0);
  notifyClosed();
}

export function syncStageViewport(): void {
  if (openAnim || closingAnim || dragging) return;
  const els = getEls();
  if (!els) return;
  if (appState.route !== "/player" || els.stage.style.display !== "block") return;
  if (p >= 0.999) normalizeFullStage(els);
}

export function isPlayerAnimating(): boolean {
  return openAnim;
}

export function clearPlayerTransitionOverlay(): void {
  cancelAnim();
  clearUnmount();
  const els = getEls();
  if (els) hideStage(els);
  live = false;
  openAnim = false;
  closingAnim = false;
  dragging = false;
  dragOrigin = null;
  artOff = false;
  setPlayerSettled(false);
  notifyProgress(0);
}

