// Route changes that sweep the old page away from the control that was
// pressed. Where WebGL/View Transitions are unavailable, or motion is reduced,
// it falls back to a short content fade (or an instant change).

import { flushSync } from "svelte";
import { sweepFrom, sweepPage } from "../components/liquid-glass/glass-sweep";
import { setRoute } from "./state.ts";
import { preloadListeningStats } from "./api.ts";

const SWEEP_COLORS = ["#4b0b12", "#ff453a", "#ff8b7d", "#fff1e8"] as const;
const FADE_OUT_MS = 120;
const FADE_TOTAL_MS = 360;

function reducedMotion(): boolean {
  return (
    typeof matchMedia === "function" &&
    matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function clearFade(): void {
  if (typeof document === "undefined") return;
  delete document.documentElement.dataset.routeFade;
}

function fadeNavigate(path: string, options?: { replace?: boolean }): void {
  if (typeof document === "undefined" || reducedMotion()) {
    setRoute(path, options);
    return;
  }
  const root = document.documentElement;
  root.dataset.routeFade = "out";
  window.setTimeout(() => {
    flushSync(() => setRoute(path, options));
    root.dataset.routeFade = "in";
    window.setTimeout(() => {
      if (root.dataset.routeFade === "in") delete root.dataset.routeFade;
    }, FADE_TOTAL_MS);
  }, FADE_OUT_MS);
}

function statsWork(): Promise<unknown> {
  const timeout = new Promise<void>((resolve) => window.setTimeout(resolve, 1200));
  return Promise.race([preloadListeningStats().catch(() => undefined), timeout]);
}

export function setRouteSwept(
  path: string,
  origin?: Element | null,
  options?: { replace?: boolean },
): void {
  if (!origin || !origin.isConnected || reducedMotion()) {
    setRoute(path, options);
    return;
  }
  const work = path === "/stats" ? statsWork() : Promise.resolve();
  let played = false;
  try {
    played = sweepPage({
      ...sweepFrom(origin, "center"),
      from: "center",
      colors: SWEEP_COLORS,
      lean: true,
      tune: { gather: 420, hold: 1.32, strike: 1.9, snap: 340, beat: 0, letGo: 420 },
      work,
      change: () => {
        flushSync(() => setRoute(path, options));
      },
    });
  } catch {
    played = false;
  }
  if (!played) fadeNavigate(path, options);
}

export { clearFade };
