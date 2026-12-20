import { appState } from "./state.ts";

export interface MiniLandingOptions {
  sourceEl?: Element | null;
  thumbnail?: string | null;
  color?: string | null;
}

const SWEEP_CLASS = "mini-landing-sweep";
const SWEEP_MS = 720;
const SWEEP_PROP = "--mini-sweep";

let activeCleanup: (() => void) | null = null;

function prefersReducedMotion(): boolean {
  if (appState.reducedMotion) return true;
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

function findFrame(): HTMLElement | null {
  return document.querySelector<HTMLElement>("[data-mini-player]");
}

export function playMiniLanding(_opts: MiniLandingOptions = {}): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  if (activeCleanup) {
    activeCleanup();
    activeCleanup = null;
  }
  if (prefersReducedMotion()) return;

  let raf = 0;
  let watchdog = 0;
  let frame: HTMLElement | null = null;
  let startTime = 0;
  let attempts = 0;

  function cleanup() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    if (watchdog) window.clearTimeout(watchdog);
    watchdog = 0;
    if (frame) {
      frame.classList.remove(SWEEP_CLASS);
      frame.style.removeProperty(SWEEP_PROP);
    }
    frame = null;
    if (activeCleanup === cleanup) activeCleanup = null;
  }
  activeCleanup = cleanup;

  watchdog = window.setTimeout(() => {
    if (activeCleanup === cleanup) cleanup();
  }, SWEEP_MS + 1200);

  function easeInOutCubic(t: number): number {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }

  function tick(now: number) {
    if (frame && !frame.isConnected) {
      frame = null;
      attempts = 0;
    }
    if (!frame) {
      frame = findFrame();
      if (!frame) {
        attempts += 1;
        if (attempts > 60) {
          cleanup();
          return;
        }
        raf = requestAnimationFrame(tick);
        return;
      }
      frame.style.setProperty(SWEEP_PROP, "0");
      void frame.offsetWidth;
      frame.classList.add(SWEEP_CLASS);
      startTime = now;
    }

    const t = Math.min(1, (now - startTime) / SWEEP_MS);
    const eased = easeInOutCubic(t);
    frame.style.setProperty(SWEEP_PROP, eased.toFixed(4));
    if (t < 1) {
      raf = requestAnimationFrame(tick);
    } else {
      cleanup();
    }
  }

  raf = requestAnimationFrame(tick);
}
