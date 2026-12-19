import { appState } from "./state.ts";

export interface PlaylistIntroFlight {
  playlistId: string;
  src: string;
  x: number;
  y: number;
  w: number;
  h: number;
  radius: number;
  createdAt: number;
  scrollTop: number;
}

interface OutroRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface ReverseSpec {
  el: HTMLElement;
  keyframes: Keyframe[];
  duration: number;
  delay: number;
  easing: string;
}

interface ActiveOutro {
  overlay: HTMLElement;
  flight: HTMLElement | null;
  anims: Animation[];
  timers: ReturnType<typeof setTimeout>[];
  raf: number;
}

let pending: PlaylistIntroFlight | null = null;
let lastFlight: PlaylistIntroFlight | null = null;
let outroToken = 0;
let activeOutro: ActiveOutro | null = null;

function prefersReducedMotion(): boolean {
  if (appState.reducedMotion) return true;
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

function clearActiveOutro(): void {
  const state = activeOutro;
  if (!state) return;
  outroToken += 1;
  activeOutro = null;
  cancelAnimationFrame(state.raf);
  for (const timer of state.timers) clearTimeout(timer);
  for (const anim of state.anims) {
    try {
      anim.cancel();
    } catch {}
  }
  state.overlay.remove();
  state.flight?.remove();
}

export function startPlaylistIntro(playlist: any, originEl?: Element | null): void {
  clearActiveOutro();
  pending = null;
  lastFlight = null;
  if (!playlist?.id || !originEl || prefersReducedMotion()) return;
  const container =
    (originEl.matches(".pl-cover, .cover-box") ? originEl : null) ??
    originEl.querySelector(".pl-cover, .cover-box") ??
    originEl.querySelector("img");
  if (!container) return;
  const rect = container.getBoundingClientRect();
  if (rect.width < 4 || rect.height < 4) return;
  const img = container.querySelector("img") ?? originEl.querySelector("img");
  const src = img?.currentSrc || img?.getAttribute("src") || playlist.thumbnail || "";
  if (!src) return;
  const style = getComputedStyle(container);
  const radius = parseFloat(style.borderTopLeftRadius) || Math.min(rect.width, rect.height) * 0.2;
  const scroller = document.querySelector<HTMLElement>(".content");
  pending = {
    playlistId: String(playlist.id),
    src,
    x: rect.left,
    y: rect.top,
    w: rect.width,
    h: rect.height,
    radius,
    createdAt: performance.now(),
    scrollTop: scroller?.scrollTop ?? 0,
  };
  lastFlight = pending;
}

export function takePlaylistIntro(playlistId: string): PlaylistIntroFlight | null {
  const flight = pending;
  pending = null;
  if (!flight || flight.playlistId !== playlistId) return null;
  if (performance.now() - flight.createdAt > 1500) return null;
  return flight;
}

export function clearPendingPlaylistIntro(): void {
  pending = null;
}

function findPlaylistTile(playlistId: string): HTMLElement | null {
  const nodes = document.querySelectorAll<HTMLElement>("[data-playlist-id]");
  for (const node of nodes) {
    if (node.dataset.playlistId === playlistId) return node;
  }
  return null;
}

function reverseTimeline(clone: HTMLElement): { specs: ReverseSpec[]; total: number } {
  const specs: ReverseSpec[] = [];
  const push = (
    el: Element,
    keyframes: Keyframe[],
    duration: number,
    delay: number,
    easing: string,
  ) => {
    specs.push({ el: el as HTMLElement, keyframes, duration, delay, easing });
  };

  const topEase = "cubic-bezier(0.7, 0, 0.84, 0)";
  const fadeEase = "cubic-bezier(0.75, 0, 0.75, 0.9)";
  const fade = (from: number, to: number): Keyframe[] => [{ opacity: from }, { opacity: to }];
  const build = (): Keyframe[] => [
    { opacity: 1, transform: "translateY(0) scale(1)", filter: "blur(0)" },
    { opacity: 0, transform: "translateY(16px) scale(0.975)", filter: "blur(4px)" },
  ];
  const row = (): Keyframe[] => [
    { opacity: 1, transform: "translateY(0) scale(1)" },
    { opacity: 0, transform: "translateY(14px) scale(0.985)" },
  ];
  const top = (): Keyframe[] => [
    { opacity: 1, transform: "translateY(0)" },
    { opacity: 0, transform: "translateY(-12px)" },
  ];

  clone.querySelectorAll(".pl-top, .pl-left-top").forEach((el) => {
    push(el, top(), 500, 50, topEase);
  });
  clone.querySelectorAll(".pl-bg").forEach((el) => {
    push(el, fade(1, 0), 720, 30, fadeEase);
  });
  clone.querySelectorAll(".pl-right-inner").forEach((el) => {
    push(el, fade(1, 0), 520, 90, fadeEase);
  });
  const infoDelays = [100, 150, 205, 260, 315];
  clone.querySelectorAll(".pl-info > *").forEach((el, index) => {
    push(el, build(), 560, infoDelays[index] ?? 315, topEase);
  });
  clone.querySelectorAll(".pl-skeleton, .pl-state").forEach((el) => {
    push(el, build(), 560, 140, topEase);
  });
  clone.querySelectorAll(".pl-tracks .pl-row, .land-tracks .land-row").forEach((el, index) => {
    const raw = (el as HTMLElement).style.getPropertyValue("--i");
    const parsed = raw ? Number.parseInt(raw, 10) : Number.NaN;
    const order = Number.isFinite(parsed) ? Math.min(parsed, 16) : Math.min(index, 16);
    push(el, row(), 480, 170 + order * 30, topEase);
  });
  clone.querySelectorAll(".pl-ambient").forEach((el) => {
    push(
      el,
      [
        { opacity: 0.32, transform: "scale(1.18)" },
        { opacity: 0, transform: "scale(1.28)" },
      ],
      820,
      0,
      "ease",
    );
  });

  let total = 720;
  for (const spec of specs) {
    total = Math.max(total, spec.delay + spec.duration);
  }
  return { specs, total };
}

function rectRadius(el: Element, fallback: number): number {
  return parseFloat(getComputedStyle(el).borderTopLeftRadius) || fallback;
}

export function startPlaylistOutro(playlistId: string): void {
  clearActiveOutro();
  const id = String(playlistId || "").trim();
  if (!id || prefersReducedMotion()) return;
  const origin = lastFlight && lastFlight.playlistId === id ? lastFlight : null;
  if (!origin) return;
  const view = document.querySelector<HTMLElement>(".playlist-view");
  const cover = view?.querySelector<HTMLElement>(".pl-cover");
  const scroller = document.querySelector<HTMLElement>(".content");
  if (!view || !cover || !scroller) return;
  const from = cover.getBoundingClientRect();
  if (from.width < 4 || from.height < 4) return;
  const img = cover.querySelector("img") as HTMLImageElement | null;
  const src = img?.currentSrc || img?.getAttribute("src") || origin.src;
  if (!src) return;
  const fromRadius = rectRadius(cover, Math.min(from.width, from.height) * 0.12);
  lastFlight = null;

  const contentRect = scroller.getBoundingClientRect();
  const contentStyle = getComputedStyle(scroller);
  const padL = parseFloat(contentStyle.paddingLeft) || 0;
  const padR = parseFloat(contentStyle.paddingRight) || 0;
  const padT = parseFloat(contentStyle.paddingTop) || 0;
  const padB = parseFloat(contentStyle.paddingBottom) || 0;
  const boxX = contentRect.left + padL;
  const boxY = contentRect.top + padT;
  const boxW = scroller.clientWidth - padL - padR;
  const boxH = scroller.clientHeight - padT - padB;
  if (boxW < 4 || boxH < 4) return;
  const exitScrollTop = scroller.scrollTop;

  const overlay = document.createElement("div");
  overlay.className = "pl-outro-overlay";
  overlay.setAttribute("aria-hidden", "true");
  overlay.style.cssText = [
    "position:fixed",
    `left:${boxX}px`,
    `top:${boxY}px`,
    `width:${boxW}px`,
    `height:${boxH}px`,
    "overflow:hidden",
    "pointer-events:none",
    "z-index:90",
    "background:#0a0a0a",
  ].join(";");

  const clone = view.cloneNode(true) as HTMLElement;
  clone.classList.remove("pl-intro");
  clone.classList.add("pl-outro-clone");
  clone.setAttribute("aria-hidden", "true");
  clone.querySelectorAll(".pl-flight, .pl-toast").forEach((node) => node.remove());
  clone.querySelectorAll(".pl-cover").forEach((node) => node.classList.remove("cover-pending"));
  clone.querySelectorAll("[id]").forEach((node) => node.removeAttribute("id"));
  const cloneStyle = clone.style;
  cloneStyle.position = "absolute";
  cloneStyle.left = "0px";
  cloneStyle.top = `${-exitScrollTop}px`;
  cloneStyle.width = `${boxW}px`;
  cloneStyle.maxWidth = "none";
  cloneStyle.margin = "0px";
  if (view.classList.contains("landscape")) {
    cloneStyle.height = `${boxH}px`;
  } else {
    cloneStyle.minHeight = `${Math.max(boxH, view.scrollHeight)}px`;
  }
  overlay.appendChild(clone);
  document.body.appendChild(overlay);

  for (const selector of [".pl-left", ".pl-right", ".pl-tracks", ".land-tracks"]) {
    const source = view.querySelector<HTMLElement>(selector);
    const target = clone.querySelector<HTMLElement>(selector);
    if (source && target) {
      target.scrollTop = source.scrollTop;
      target.scrollLeft = source.scrollLeft;
    }
  }

  const { specs, total } = reverseTimeline(clone);
  const state: ActiveOutro = { overlay, flight: null, anims: [], timers: [], raf: 0 };
  activeOutro = state;
  const token = ++outroToken;

  for (const spec of specs) {
    const reverseDelay = Math.max(0, total - (spec.delay + spec.duration));
    try {
      const anim = spec.el.animate(spec.keyframes, {
        duration: spec.duration,
        delay: reverseDelay,
        easing: spec.easing,
        fill: "both",
      });
      state.anims.push(anim);
    } catch {}
  }

  const flightDelay = Math.max(0, total - 720);
  const cloneCover = clone.querySelector<HTMLElement>(".pl-cover");
  if (cloneCover) {
    try {
      const hide = cloneCover.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: 1,
        delay: flightDelay,
        fill: "both",
      });
      state.anims.push(hide);
    } catch {}
  }

  const fadeMs = Math.min(260, total);
  try {
    const backdropFade = overlay.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: fadeMs,
      delay: Math.max(0, total - fadeMs),
      easing: "ease",
      fill: "both",
    });
    state.anims.push(backdropFade);
  } catch {}

  state.timers.push(
    setTimeout(() => {
      if (token !== outroToken || activeOutro !== state) return;
      overlay.remove();
    }, total + 90),
  );

  const el = document.createElement("div");
  el.className = "pl-outro-flight";
  el.setAttribute("aria-hidden", "true");
  el.style.cssText = [
    "position:fixed",
    "z-index:500",
    "left:0",
    "top:0",
    "overflow:hidden",
    "pointer-events:none",
    "background:#151515",
    "box-shadow:0 26px 54px rgba(0,0,0,0.68), 0 0 0 1px rgba(255,255,255,0.06)",
    "will-change:transform,filter,box-shadow",
    "transform-origin:0 0",
  ].join(";");
  const image = document.createElement("img");
  image.src = src;
  image.alt = "";
  image.draggable = false;
  image.style.cssText = "width:100%;height:100%;object-fit:cover;display:block";
  el.appendChild(image);
  document.body.appendChild(el);
  state.flight = el;

  const placeAt = (rect: OutroRect, radius: number) => {
    el.style.left = `${rect.x}px`;
    el.style.top = `${rect.y}px`;
    el.style.width = `${rect.w}px`;
    el.style.height = `${rect.h}px`;
    el.style.borderRadius = `${radius}px`;
  };

  placeAt({ x: from.left, y: from.top, w: from.width, h: from.height }, fromRadius);

  const startedAt = performance.now();
  let animating = false;

  const animateTo = (dest: OutroRect, destRadius: number) => {
    if (token !== outroToken || activeOutro !== state || animating) return;
    animating = true;
    const elapsed = performance.now() - startedAt;
    const delay = Math.max(0, flightDelay - elapsed);
    const duration = 720;
    const sx = from.width / dest.w;
    const sy = from.height / dest.h;
    const startTransform = `translate3d(${from.left - dest.x}px, ${from.top - dest.y}px, 0) scale(${sx}, ${sy})`;
    const startRadius = fromRadius / Math.max(0.001, Math.min(sx, sy));
    placeAt(dest, destRadius);

    const timing = { duration, delay, fill: "both" as const };
    const move = el.animate(
      [
        { transform: startTransform, borderRadius: `${startRadius}px` },
        { transform: "translate3d(0, 0, 0) scale(1, 1)", borderRadius: `${destRadius}px` },
      ],
      { ...timing, easing: "cubic-bezier(0.7, 0, 0.84, 0)" },
    );
    const motion = el.animate(
      [
        { filter: "blur(0px) saturate(1) brightness(1)", offset: 0 },
        { filter: "blur(3px) saturate(1.04) brightness(1.02)", offset: 0.3 },
        { filter: "blur(10px) saturate(1.09) brightness(1.06)", offset: 0.66 },
        { filter: "blur(0.4px) saturate(1.02) brightness(1.03)", offset: 1 },
      ],
      { ...timing, easing: "cubic-bezier(0.7, 0, 0.75, 0.2)" },
    );
    const glow = el.animate(
      [
        {
          boxShadow: "0 26px 54px rgba(0, 0, 0, 0.68), 0 0 0 1px rgba(255, 255, 255, 0.06)",
          offset: 0,
        },
        {
          boxShadow: "0 44px 110px rgba(0, 0, 0, 0.72), 0 0 0 1px rgba(255, 255, 255, 0.11)",
          offset: 0.55,
        },
        {
          boxShadow: "0 12px 26px rgba(0, 0, 0, 0.48), 0 0 0 1px rgba(255, 255, 255, 0.06)",
          offset: 1,
        },
      ],
      { ...timing, easing: "ease-in" },
    );
    state.anims.push(move, motion, glow);

    let done = false;
    let fallbackTimer: ReturnType<typeof setTimeout> | undefined;
    const finish = () => {
      if (done) return;
      done = true;
      if (fallbackTimer !== undefined) clearTimeout(fallbackTimer);
      el.remove();
    };
    Promise.all([move.finished, motion.finished]).then(finish).catch(finish);
    fallbackTimer = setTimeout(finish, delay + duration + 480);
    state.timers.push(fallbackTimer);
  };

  const fallback = () => {
    animateTo({ x: origin.x, y: origin.y, w: origin.w, h: origin.h }, origin.radius);
  };

  let tileSeen = false;
  let lastRectKey = "";
  let stableFrames = 0;
  const waitForTile = () => {
    if (token !== outroToken || activeOutro !== state) return;
    const elapsed = performance.now() - startedAt;
    const tile = findPlaylistTile(id);
    if (!tile) {
      if (elapsed > 700) {
        fallback();
        return;
      }
      state.raf = requestAnimationFrame(waitForTile);
      return;
    }
    if (!tileSeen) {
      tileSeen = true;
      scroller.scrollTop = origin.scrollTop;
    }
    const coverTarget =
      tile.querySelector<HTMLElement>(".pl-cover, .cover-box") ??
      tile.querySelector<HTMLElement>("img") ??
      tile;
    const dest = coverTarget.getBoundingClientRect();
    if (dest.width >= 4 && dest.height >= 4) {
      const key = `${dest.left.toFixed(1)}:${dest.top.toFixed(1)}:${dest.width.toFixed(1)}:${dest.height.toFixed(1)}`;
      if (key === lastRectKey) stableFrames += 1;
      else {
        lastRectKey = key;
        stableFrames = 0;
      }
      const ready = elapsed >= flightDelay && (stableFrames >= 2 || elapsed >= flightDelay + 180);
      if (ready) {
        animateTo(
          { x: dest.left, y: dest.top, w: dest.width, h: dest.height },
          rectRadius(coverTarget, Math.min(dest.width, dest.height) * 0.2),
        );
        return;
      }
    }
    if (elapsed > Math.max(900, flightDelay + 220)) {
      fallback();
      return;
    }
    state.raf = requestAnimationFrame(waitForTile);
  };
  state.raf = requestAnimationFrame(waitForTile);
}
