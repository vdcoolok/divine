// Full-screen player open/close morph. The active surface grows out of the
// mini-player artwork rectangle and collapses back into it.

import { appState, setRoute } from "./state.ts";

interface OriginRect {
  left: number;
  top: number;
  width: number;
  height: number;
  radius: number;
  vw?: number;
  vh?: number;
}

let lastOrigin: OriginRect | null = null;
let activeOverlay: HTMLElement | null = null;

function prefersReducedMotion(): boolean {
  if (appState.reducedMotion) return true;
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

function captureOrigin(el?: Element | null): OriginRect | null {
  const target = (el && (el as HTMLElement).getBoundingClientRect && (el as HTMLElement).getBoundingClientRect().width > 0
    ? el
    : document.querySelector("[data-mini-origin]")) as HTMLElement | null;
  if (!target) return null;
  const rect = target.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;
  const style = getComputedStyle(target);
  const radius = parseFloat(style.borderRadius) || Math.min(rect.width, rect.height) * 0.28;
  return {
    left: rect.left,
    top: rect.top,
    width: rect.width,
    height: rect.height,
    radius,
    vw: window.innerWidth,
    vh: window.innerHeight,
  };
}

function defaultMiniRect(): OriginRect {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const width = 42;
  const height = 42;
  const dockWidth = Math.min(520, vw - 28);
  const left = vw >= 700 ? vw / 2 - dockWidth / 2 + 21 : 21;
  const bottomPad = 14 + (parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--safe-bottom")) || 0);
  const top = vh - bottomPad - 66 - 8 - 29 - 21 + 8;
  return {
    left: Math.max(8, left),
    top: Math.max(8, top),
    width,
    height,
    radius: 12,
    vw,
    vh,
  };
}

function displayTrack() {
  return appState.currentTrack;
}

function removeOverlay() {
  if (activeOverlay) {
    activeOverlay.remove();
    activeOverlay = null;
  }
}

function buildOverlay(rect: OriginRect): HTMLElement {
  const track = displayTrack();
  const overlay = document.createElement("div");
  overlay.className = "divine-player-morph";
  overlay.setAttribute("aria-hidden", "true");
  overlay.style.cssText = [
    "position:fixed",
    "z-index:9999",
    "pointer-events:none",
    "overflow:hidden",
    "will-change:left,top,width,height,border-radius,opacity",
    "background:#0d0d0d",
  ].join(";");
  overlay.style.left = `${rect.left}px`;
  overlay.style.top = `${rect.top}px`;
  overlay.style.width = `${rect.width}px`;
  overlay.style.height = `${rect.height}px`;
  overlay.style.borderRadius = `${rect.radius}px`;
  overlay.style.boxShadow = "0 18px 44px rgba(0,0,0,0.65)";

  const gradient = document.createElement("div");
  gradient.style.cssText = [
    "position:absolute",
    "inset:0",
    "background:radial-gradient(circle at 50% 35%, #242424 0%, #141414 48%, #060606 100%)",
  ].join(";");
  overlay.appendChild(gradient);

  if (track?.thumbnail) {
    const img = document.createElement("img");
    img.src = track.thumbnail;
    img.alt = "";
    img.draggable = false;
    img.style.cssText = [
      "position:absolute",
      "inset:0",
      "width:100%",
      "height:100%",
      "object-fit:cover",
      "display:block",
      "opacity:0.86",
    ].join(";");
    img.addEventListener("error", () => {
      img.style.display = "none";
    });
    overlay.appendChild(img);
  }

  const veil = document.createElement("div");
  veil.style.cssText = [
    "position:absolute",
    "inset:0",
    "background:linear-gradient(180deg, rgba(0,0,0,0.15) 0%, rgba(0,0,0,0.05) 40%, rgba(0,0,0,0.55) 100%)",
  ].join(";");
  overlay.appendChild(veil);
  return overlay;
}

function animateTo(
  overlay: HTMLElement,
  from: OriginRect,
  to: OriginRect,
  duration: number,
): Animation {
  return overlay.animate(
    [
      {
        left: `${from.left}px`,
        top: `${from.top}px`,
        width: `${from.width}px`,
        height: `${from.height}px`,
        borderRadius: `${from.radius}px`,
      },
      {
        left: `${to.left}px`,
        top: `${to.top}px`,
        width: `${to.width}px`,
        height: `${to.height}px`,
        borderRadius: `${to.radius}px`,
      },
    ],
    {
      duration,
      easing: "cubic-bezier(0.22, 1, 0.36, 1)",
      fill: "forwards",
    },
  );
}

export function openPlayer(originEl?: Element | null): void {
  const prev = appState.route;
  if (prev !== "/player") {
    appState.previousRoute = prev === "/login" ? "/home" : prev;
  }
  const reduced = prefersReducedMotion();
  if (prev === "/player") return;
  const origin = captureOrigin(originEl);
  if (origin) lastOrigin = origin;
  setRoute("/player");
  if (reduced) return;

  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const stored = lastOrigin && lastOrigin.vw === vw && lastOrigin.vh === vh
    ? lastOrigin
    : null;
  const start = origin ?? stored ?? defaultMiniRect();
  removeOverlay();
  const overlay = buildOverlay(start);
  activeOverlay = overlay;
  document.body.appendChild(overlay);

  const anim = animateTo(
    overlay,
    start,
    { left: 0, top: 0, width: vw, height: vh, radius: 0 },
    440,
  );
  anim.onfinish = () => {
    if (activeOverlay !== overlay) return;
    overlay.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: 150,
      easing: "cubic-bezier(0.16, 1, 0.3, 1)",
      fill: "forwards",
    }).onfinish = () => {
      if (activeOverlay === overlay) removeOverlay();
    };
  };
}

export function closePlayer(): void {
  const target = appState.previousRoute && appState.previousRoute !== "/player"
    ? appState.previousRoute
    : "/home";
  if (prefersReducedMotion()) {
    removeOverlay();
    setRoute(target);
    return;
  }
  setRoute(target);
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const stored = lastOrigin && lastOrigin.vw === vw && lastOrigin.vh === vh
    ? lastOrigin
    : null;
  const finish = stored ?? defaultMiniRect();
  removeOverlay();
  const overlay = buildOverlay({
    left: 0,
    top: 0,
    width: vw,
    height: vh,
    radius: 0,
  });
  activeOverlay = overlay;
  document.body.appendChild(overlay);

  const anim = animateTo(
    overlay,
    { left: 0, top: 0, width: vw, height: vh, radius: 0 },
    finish,
    420,
  );
  anim.onfinish = () => {
    if (activeOverlay !== overlay) return;
    overlay.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: 130,
      easing: "ease-out",
      fill: "forwards",
    }).onfinish = () => {
      if (activeOverlay === overlay) removeOverlay();
    };
  };
}
