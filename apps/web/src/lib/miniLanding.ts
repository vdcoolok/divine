import { appState } from "./state.ts";

export interface MiniLandingOptions {
  sourceEl?: Element | null;
  thumbnail?: string | null;
  color?: string | null;
}

const SWAP_MS = 480;
const EXIT_MS = 360;
const ENTER_DELAY_MS = 70;
const GHOST_CLASS = "vinyl-swap-ghost";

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
  let ghost: HTMLElement | null = null;
  let ghostAnim: Animation | null = null;
  let liveAnim: Animation | null = null;
  let liveStage: HTMLElement | null = null;
  let attempts = 0;

  function cleanup() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    if (watchdog) window.clearTimeout(watchdog);
    watchdog = 0;
    if (ghostAnim) {
      try { ghostAnim.cancel(); } catch {}
      ghostAnim = null;
    }
    if (liveAnim) {
      try { liveAnim.cancel(); } catch {}
      liveAnim = null;
    }
    if (ghost) {
      ghost.remove();
      ghost = null;
    }
    if (liveStage) {
      liveStage.style.removeProperty("z-index");
      liveStage = null;
    }
    if (activeCleanup === cleanup) activeCleanup = null;
  }
  activeCleanup = cleanup;

  watchdog = window.setTimeout(() => {
    if (activeCleanup === cleanup) cleanup();
  }, SWAP_MS + 1400);

  const initialFrame = findFrame();
  const initialStage = initialFrame?.querySelector<HTMLElement>(".vinyl-stage") ?? null;
  let snapshot: HTMLElement | null = null;
  let snapshotHost: HTMLElement | null = null;
  if (initialStage) {
    const host = initialStage.parentElement;
    if (host) {
      snapshotHost = host;
      snapshot = initialStage.cloneNode(true) as HTMLElement;
      snapshot.classList.add(GHOST_CLASS);
      snapshot.setAttribute("aria-hidden", "true");
      snapshot.style.removeProperty("z-index");
      snapshot.querySelectorAll("[data-vinyl-disc]").forEach((el) => el.removeAttribute("data-vinyl-disc"));
    }
  }

  function tick() {
    const frame = initialFrame && initialFrame.isConnected ? initialFrame : findFrame();
    const stage = frame?.querySelector<HTMLElement>(".vinyl-stage") ?? null;
    if (!frame || !stage) {
      attempts += 1;
      if (attempts > 40) {
        cleanup();
        return;
      }
      raf = requestAnimationFrame(tick);
      return;
    }

    const vertical = frame.classList.contains("land-mini");
    const host = stage.parentElement;
    if (!host) {
      cleanup();
      return;
    }
    liveStage = stage;
    stage.style.zIndex = "2";

    if (snapshot) {
      const targetHost = snapshotHost && snapshotHost.isConnected ? snapshotHost : host;
      ghost = snapshot;
      snapshot = null;
      ghost.style.zIndex = "3";
      targetHost.appendChild(ghost);
    }

    const exitTransform = vertical
      ? "translate3d(0, -145%, 0) rotate(-200deg)"
      : "translate3d(-145%, 0, 0) rotate(-200deg)";
    const enterTransform = vertical
      ? "translate3d(0, -145%, 0) rotate(200deg)"
      : "translate3d(-145%, 0, 0) rotate(200deg)";

    try {
      if (ghost) {
        ghostAnim = ghost.animate(
          [
            { transform: "translate3d(0, 0, 0) rotate(0deg)", opacity: 1 },
            { transform: exitTransform, opacity: 1 },
          ],
          {
            duration: EXIT_MS,
            easing: "cubic-bezier(0.45, 0, 0.2, 1)",
            fill: "both",
          },
        );
      }
      liveAnim = stage.animate(
        [
          { transform: enterTransform, opacity: 1 },
          { transform: "translate3d(0, 0, 0) rotate(0deg)", opacity: 1 },
        ],
        {
          duration: SWAP_MS - ENTER_DELAY_MS,
          delay: ENTER_DELAY_MS,
          easing: "cubic-bezier(0.22, 0.8, 0.24, 1)",
          fill: "both",
        },
      );
    } catch {
      cleanup();
      return;
    }

    const done = () => {
      if (activeCleanup === cleanup) cleanup();
    };
    if (liveAnim && "finished" in liveAnim) {
      liveAnim.finished.then(done, () => {});
    } else {
      window.setTimeout(done, SWAP_MS + 80);
    }
  }

  raf = requestAnimationFrame(tick);
}
