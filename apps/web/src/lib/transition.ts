// Player open/close transition. Mirrors the reference mechanics: a warm,
// kept-mounted player screen lives inside a clipping frame that scales from
// the tapped pill / card to full screen, with a separate cover flight layer
// and veil/screen opacity curves. Only transform and opacity are animated.

import { appState, setRoute } from "./state.ts";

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
  vw: number;
  vh: number;
}

let lastOrigin: PlayerOrigin | null = null;
let p = 0;
let rafId = 0;
let activeToken = 0;
let openAnim = false;
let closingAnim = false;
let playerSettled = false;
let prewarmHook: (() => void) | null = null;
let lastAppliedOrigin: PlayerOrigin | null = null;

type SettledListener = (settled: boolean) => void;
const settledListeners = new Set<SettledListener>();

type ProgressListener = (progress: number) => void;
const progressListeners = new Set<ProgressListener>();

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

const OPEN_SPRING = { stiffness: 210, damping: 24, mass: 1 };
const CLOSE_MS = 360;

export function setPrewarmHook(fn: (() => void) | null) {
  prewarmHook = fn;
}

export function prewarmPlayer() {
  prewarmHook?.();
}

export function warmPlayerStage() {
  // A prewarm scheduled just before openPlayer must not hide the stage once
  // the player transition has already started.
  if (appState.route === "/player" || openAnim || closingAnim || dragging) return;
  const els = getEls();
  if (!els) return;
  const origin = lastOrigin ?? defaultOrigin();
  applyFrame(els, origin, 0);
  els.stage.style.display = "block";
  els.stage.style.visibility = "hidden";
  els.stage.style.pointerEvents = "none";
  // Force layout/style so the player tree is built while hidden.
  void els.frame.offsetHeight;
  els.stage.style.display = "none";
  els.stage.style.visibility = "";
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

function originFromElements(artEl: Element, frameEl: Element | null): PlayerOrigin {
  const ar = rectOf(artEl);
  const frame = frameEl && frameEl !== artEl ? rectOf(frameEl) : ar;
  const frameRadius = frameEl && frameEl !== artEl
    ? radiusOf(frameEl, frame)
    : radiusOf(artEl, ar);
  const artRadius = radiusOf(artEl, ar);
  const aspect = frame.height > 0 ? frame.width / frame.height : 1;
  const sized = aspect > 2.2;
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
    sized,
    fade: sized,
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
  const artSize = 42;
  const pw = Math.min(360, vw - 32);
  const ph = 62;
  const px = vw / 2 - pw / 2;
  const py = vh - 14 - 66 - 10 - ph;
  const ax = px + 10;
  const ay = py + (ph - artSize) / 2;
  return {
    x: px,
    y: py,
    w: pw,
    h: ph,
    r: 31,
    ax,
    ay,
    aw: artSize,
    ah: artSize,
    ar: artSize / 2,
    sized: true,
    fade: true,
    vw,
    vh,
  };
}

interface StageEls {
  stage: HTMLElement;
  frame: HTMLElement;
  inner: HTMLElement;
  screen: HTMLElement;
  veil: HTMLElement;
  fly: HTMLElement;
  flyClip: HTMLElement;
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
  if (!frame || !inner || !screen || !veil || !fly || !flyClip) return null;
  return { stage, frame, inner, screen, veil, fly, flyClip };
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
  const sw0 = Math.max(0.001, o.w / W);
  const sh0 = Math.max(0.001, o.h / H);
  const sw = lerp(sw0, 1, pv);
  const sh = lerp(sh0, 1, pv);
  const k = Math.max(sw, sh);
  const tx = o.x * (1 - pv);
  const ty = o.y * (1 - pv);
  const baseR = interpolate(pv, [0, 0.97, 1], [o.r, 48, 0]);
  const isRound = o.r >= o.w / 2 - 0.5;
  let frameR = baseR;
  if (isRound) {
    const size = lerp(o.w, W, pv);
    const t = clamp(pv / 0.35);
    frameR = (size / 2) * (1 - t) + baseR * t;
  }

  if (o.sized) {
    els.frame.style.width = `${W * sw}px`;
    els.frame.style.height = `${H * sh}px`;
    els.frame.style.borderRadius = `${Math.max(0, frameR)}px`;
    els.frame.style.transform = `translate3d(${tx}px, ${ty}px, 0)`;
    els.inner.style.transform = `scale(${k})`;
  } else {
    els.frame.style.width = `${W}px`;
    els.frame.style.height = `${H}px`;
    els.frame.style.transform = `translate3d(${tx}px, ${ty}px, 0) scale(${sw}, ${sh})`;
    els.frame.style.borderRadius = `${Math.max(0, frameR / Math.max(0.001, (sw + sh) / 2))}px`;
    els.inner.style.transform = `scale(${k / sw}, ${k / sh})`;
  }
  els.inner.style.width = `${W}px`;
  els.inner.style.height = `${H}px`;
  els.frame.style.opacity = "1";

  const screenOpacity = interpolate(pv, [0.22, 0.55], [0, 1]);
  els.screen.style.opacity = `${screenOpacity}`;
  const veilOpacity = interpolate(pv, [0, 0.04, 0.3, 0.92], [0, 1, 1, 0]);
  els.veil.style.opacity = `${veilOpacity}`;

  const A = Math.min(W, H);
  const flyScale = lerp(o.aw / Math.max(1, A), 1, pv);
  // Vinyl player: the cover fades fast at the start instead of flying into the disc label.
  const flyOpacity = interpolate(pv, [0, 0.2], [1, 0]);
  const artRBase = interpolate(pv, [0, 0.97, 1], [o.ar, 48, 0]);
  els.fly.style.width = `${A}px`;
  els.fly.style.height = `${A}px`;
  els.fly.style.opacity = `${flyOpacity}`;
  els.fly.style.transform = `translate3d(${o.ax * (1 - pv)}px, ${o.ay * (1 - pv)}px, 0) scale(${flyScale})`;
  els.flyClip.style.borderRadius = `${Math.max(0, artRBase / Math.max(0.001, flyScale))}px`;
  setFlyArt(els.flyClip);
  lastAppliedOrigin = o;
  notifyProgress(pv);
}

function normalizeFullStage(els: StageEls) {
  els.frame.style.width = "100%";
  els.frame.style.height = "100%";
  els.frame.style.transform = "translate3d(0px, 0px, 0)";
  els.frame.style.borderRadius = "0px";
  els.inner.style.width = "100%";
  els.inner.style.height = "100%";
  els.inner.style.transform = "none";
  els.screen.style.opacity = "1";
  els.veil.style.opacity = "0";
  els.fly.style.opacity = "0";
  els.stage.style.pointerEvents = "auto";
}

function showStage(els: StageEls) {
  els.stage.style.display = "block";
  els.stage.style.visibility = "visible";
}

function hideStage(els: StageEls) {
  els.stage.style.display = "none";
  els.stage.style.pointerEvents = "none";
}

function cancelAnim() {
  activeToken += 1;
  closingAnim = false;
  if (rafId) {
    cancelAnimationFrame(rafId);
    rafId = 0;
  }
}

function animateOpen(els: StageEls, o: PlayerOrigin) {
  cancelAnim();
  const token = activeToken;
  openAnim = true;
  setPlayerSettled(false);
  p = 0;
  showStage(els);
  els.stage.style.pointerEvents = "none";
  applyFrame(els, o, 0);

  const { stiffness, damping, mass } = OPEN_SPRING;
  const w0 = Math.sqrt(stiffness / mass);
  const zeta = damping / (2 * Math.sqrt(stiffness * mass));
  const wd = w0 * Math.sqrt(Math.max(0.0001, 1 - zeta * zeta));
  const t0 = performance.now();
  let lastT = t0;
  let x = 0;
  let v = 0;
  const MAX_MS = 900;

  const step = (now: number) => {
    if (token !== activeToken) return;
    const elapsed = now - t0;
    // Sub-step the spring in 8ms chunks so behaviour stays stable at any fps.
    let dtTotal = Math.min(32, now - lastT) / 1000;
    lastT = now;
    while (dtTotal > 0) {
      const dt = Math.min(0.008, dtTotal);
      dtTotal -= dt;
      const a = -stiffness * (x - 1) - damping * v;
      v += (a / mass) * dt;
      x += v * dt;
      if (x > 1) {
        x = 1;
        if (v > 0) v = 0;
      }
    }
    const settled = elapsed >= MAX_MS || (Math.abs(1 - x) < 0.0015 && Math.abs(v) < 0.02);
    p = settled ? 1 : clamp(x);
    applyFrame(els, o, p);
    if (settled) {
      openAnim = false;
      setPlayerSettled(true);
      rafId = 0;
      normalizeFullStage(els);
      notifyProgress(1);
      return;
    }
    rafId = requestAnimationFrame(step);
  };
  rafId = requestAnimationFrame(step);
}

function animateClose(els: StageEls, o: PlayerOrigin) {
  cancelAnim();
  const token = activeToken;
  openAnim = false;
  closingAnim = true;
  setPlayerSettled(false);
  p = 1;
  showStage(els);
  els.stage.style.pointerEvents = "none";
  applyFrame(els, o, 1);
  els.frame.style.width = "100%";
  els.frame.style.height = "100%";
  els.frame.style.transform = "translate3d(0px, 0px, 0)";
  els.frame.style.borderRadius = "0px";
  els.inner.style.transform = "none";

  const t0 = performance.now();
  // cubic-bezier(0.3, 0, 0.15, 1) approximated with the standard CSS curve.
  const samples = 24;
  const bez = (t: number) => {
    // Solve x(u)=t for cubic-bezier(0.3,0,0.15,1) with Newton iterations.
    const x1 = 0.3, x2 = 0.15, y1 = 0, y2 = 1;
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
  void samples;

  const step = (now: number) => {
    if (token !== activeToken) return;
    const t = clamp((now - t0) / CLOSE_MS);
    const eased = bez(t);
    p = 1 - eased;
    applyFrame(els, o, p);
    if (t >= 1) {
      rafId = 0;
      p = 0;
      closingAnim = false;
      hideStage(els);
      setPlayerSettled(false);
      notifyProgress(0);
      return;
    }
    rafId = requestAnimationFrame(step);
  };
  rafId = requestAnimationFrame(step);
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

function springStage(
  els: StageEls,
  o: PlayerOrigin,
  target: number,
  startP: number,
  startV: number,
  maxMs: number,
  onDone: () => void,
) {
  cancelAnim();
  const token = activeToken;
  const stiffness = 240;
  const damping = 31;
  let x = startP;
  let v = startV;
  const t0 = performance.now();
  let lastT = t0;
  p = startP;
  applyFrame(els, o, p);
  const step = (now: number) => {
    if (token !== activeToken) return;
    const elapsed = now - t0;
    let dtTotal = Math.min(32, now - lastT) / 1000;
    lastT = now;
    while (dtTotal > 0) {
      const dt = Math.min(0.008, dtTotal);
      dtTotal -= dt;
      const a = -stiffness * (x - target) - damping * v;
      v += a * dt;
      x += v * dt;
    }
    const done = elapsed >= maxMs || (Math.abs(x - target) < 0.0015 && Math.abs(v) < 0.02);
    x = Math.max(0, Math.min(1, x));
    p = done ? target : x;
    applyFrame(els, o, p);
    if (done) {
      rafId = 0;
      onDone();
      return;
    }
    rafId = requestAnimationFrame(step);
  };
  rafId = requestAnimationFrame(step);
}

let dragOrigin: PlayerOrigin | null = null;
let dragging = false;
let dragLastY = 0;
let dragLastT = 0;
let dragVelocity = 0;

export function beginPlayerDrag(): void {
  if (appState.route !== "/player") return;
  const els = getEls();
  if (!els) return;
  cancelAnim();
  openAnim = false;
  dragging = true;
  setPlayerSettled(false);
  p = 1;
  showStage(els);
  els.stage.style.pointerEvents = "auto";
  const live = captureOrigin();
  if (live) lastOrigin = live;
  dragOrigin = normalizeDragOrigin(live ?? lastOrigin ?? defaultOrigin());
  dragVelocity = 0;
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
    const stepV = ((nextY - dragLastY) / dt) * 1000;
    dragVelocity = dragVelocity * 0.35 + stepV * 0.65;
    dragLastY = nextY;
    dragLastT = now;
  }
  p = 1 - Math.min(1, Math.max(0, dy) / Math.max(1, H * 0.9));
  applyFrame(els, dragOrigin, p);
}

export function endPlayerDrag(dy: number): void {
  if (!dragging) return;
  dragging = false;
  const els = getEls();
  const o = dragOrigin ?? lastOrigin ?? defaultOrigin();
  dragOrigin = null;
  if (!els) {
    dragVelocity = 0;
    return;
  }
  const velocityY = dragVelocity;
  dragVelocity = 0;
  const target = playerReturnTarget();
  if (dy > 120 || velocityY > 900) {
    const startP = p;
    const H = window.innerHeight;
    const v0 = Math.min(0, -velocityY / Math.max(1, H * 0.9));
    leavePlayer(target);
    springStage(els, o, 0, startP, v0, 520, () => {
      p = 0;
      closingAnim = false;
      hideStage(els);
      setPlayerSettled(false);
      notifyProgress(0);
    });
    closingAnim = true;
  } else {
    const startP = p;
    const H = window.innerHeight;
    const v0 = Math.max(0, -velocityY / Math.max(1, H * 0.9));
    springStage(els, o, 1, startP, v0, 560, () => {
      p = 1;
      normalizeFullStage(els);
      setPlayerSettled(true);
      notifyProgress(1);
    });
  }
}

export function cancelPlayerDrag(): void {
  if (!dragging) return;
  dragging = false;
  dragOrigin = null;
  dragVelocity = 0;
  const els = getEls();
  const o = lastOrigin ?? defaultOrigin();
  if (!els) return;
  springStage(els, o, 1, p, 0, 420, () => {
    p = 1;
    normalizeFullStage(els);
    setPlayerSettled(true);
    notifyProgress(1);
  });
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
  const prev = appState.route;
  if (prev === "/player") return;
  appState.previousRoute = prev && prev !== "/login" ? prev : "/home";

  const origin = captureOrigin(originEl);
  if (origin) lastOrigin = origin;
  prewarmPlayer();
  setRoute("/player");
  if (prefersReducedMotion()) {
    p = 1;
    prewarmPlayer();
    notifyProgress(1);
    void waitForStage().then((els) => {
      if (!els) return;
      showStage(els);
      normalizeFullStage(els);
      setPlayerSettled(true);
    });
    return;
  }

  const startOrigin = origin ?? lastOrigin ?? defaultOrigin();
  if (window.innerWidth !== startOrigin.vw) {
    startOrigin.vw = window.innerWidth;
    startOrigin.vh = window.innerHeight;
  }
  const tokenBefore = activeToken + 1;
  void waitForStage().then((els) => {
    if (!els) return;
    // A close could have started while waiting; only animate if still opening.
    if (appState.route !== "/player") return;
    if (tokenBefore < activeToken) return;
    animateOpen(els, startOrigin);
  });
}

function playerReturnTarget(): string {
  const prev = appState.previousRoute;
  return prev && prev !== "/player" && prev !== "/login" ? prev : "/home";
}

function leavePlayer(target: string): void {
  const state = typeof window !== "undefined" ? window.history.state : null;
  if (state && state.divineRoute === true && state.from === target) {
    window.history.back();
    return;
  }
  setRoute(target, { replace: true });
}

export function closePlayer(): void {
  const target = playerReturnTarget();
  if (prefersReducedMotion()) {
    cancelAnim();
    p = 0;
    const els = getEls();
    if (els) hideStage(els);
    openAnim = false;
    setPlayerSettled(false);
    leavePlayer(target);
    notifyProgress(0);
    return;
  }

  const els = getEls();
  leavePlayer(target);
  if (!els) {
    openAnim = false;
    setPlayerSettled(false);
    notifyProgress(0);
    return;
  }
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  let o: PlayerOrigin;
  if (lastOrigin && Math.abs(lastOrigin.vw - vw) <= 2 && Math.abs(lastOrigin.vh - vh) <= 2) {
    o = lastOrigin;
  } else {
    // Orientation changed while open: remap the close target to where the dock/mini now sits.
    const live = captureOrigin();
    if (live) {
      lastOrigin = live;
      o = live;
    } else {
      const fallback = lastOrigin ?? defaultOrigin();
      fallback.vw = vw;
      fallback.vh = vh;
      fallback.x = Math.max(0, Math.min(vw - fallback.w, fallback.x));
      fallback.y = Math.max(0, Math.min(vh - fallback.h, fallback.y));
      fallback.ax = Math.max(0, Math.min(vw - fallback.aw, fallback.ax));
      fallback.ay = Math.max(0, Math.min(vh - fallback.ah, fallback.ay));
      o = fallback;
    }
  }
  animateClose(els, o);
}

export function syncPlayerStage(): void {
  cancelAnim();
  openAnim = false;
  const els = getEls();
  if (!els) return;
  if (appState.route === "/player") {
    p = 1;
    showStage(els);
    setPlayerSettled(true);
    normalizeFullStage(els);
    notifyProgress(1);
    return;
  }
  p = 0;
  hideStage(els);
  setPlayerSettled(false);
  notifyProgress(0);
}

export function syncStageViewport(): void {
  if (openAnim) return;
  const els = getEls();
  if (!els) return;
  if (appState.route !== "/player" || els.stage.style.display !== "block") return;
  els.frame.style.width = "100%";
  els.frame.style.height = "100%";
  els.frame.style.transform = "translate3d(0px, 0px, 0)";
  els.frame.style.borderRadius = "0px";
  els.inner.style.width = "100%";
  els.inner.style.height = "100%";
  els.inner.style.transform = "none";
}

export function isPlayerAnimating(): boolean {
  return openAnim;
}

export function clearPlayerTransitionOverlay(): void {
  cancelAnim();
  const els = getEls();
  if (els) hideStage(els);
  openAnim = false;
  dragging = false;
  dragOrigin = null;
  setPlayerSettled(false);
  notifyProgress(0);
}
