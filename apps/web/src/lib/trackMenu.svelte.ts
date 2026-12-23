// Shared state and long-press/right-click wiring for the track context menu.
import type { DivinePlaylist, DivineTrack } from "./api.ts";

export interface TrackMenuTarget {
  track: DivineTrack;
  playlistId?: string | null;
  queue?: DivineTrack[];
  index?: number;
  source?: any;
  onRemoved?: (track: DivineTrack, playlist?: DivinePlaylist) => void;
}

export const trackMenu = $state<{
  target: TrackMenuTarget | null;
  openedAt: number;
  x: number;
  y: number;
  anchorX: number;
  anchorY: number;
}>({
  target: null,
  openedAt: 0,
  x: 0,
  y: 0,
  anchorX: 0,
  anchorY: 0,
});

function nowMs() {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

export function openTrackMenu(
  track: DivineTrack,
  x: number,
  y: number,
  opts: Omit<TrackMenuTarget, "track"> = {},
) {
  const width = 252;
  const height = 360;
  const vw = typeof window !== "undefined" ? window.innerWidth : 1024;
  const vh = typeof window !== "undefined" ? window.innerHeight : 768;
  trackMenu.anchorX = x;
  trackMenu.anchorY = y;
  trackMenu.x = Math.max(10, Math.min(x, vw - width - 10));
  trackMenu.y = Math.max(10, Math.min(y, vh - height - 10));
  trackMenu.target = { ...opts, track };
  trackMenu.openedAt = nowMs();
}

export function closeTrackMenu() {
  trackMenu.target = null;
}

let guardsInstalled = false;
let suppressUntil = 0;
let suppressTarget: HTMLElement | null = null;
let awaitingLongPressRelease = false;
let suppressBackdropUntil = 0;

export function dismissTrackMenu(e: Event) {
  e.preventDefault();
  if (awaitingLongPressRelease) return;
  if (nowMs() - trackMenu.openedAt < 360) return;
  if (nowMs() < suppressBackdropUntil) return;
  closeTrackMenu();
}

function ensureGuards() {
  if (guardsInstalled || typeof window === "undefined") return;
  guardsInstalled = true;
  window.addEventListener(
    "click",
    (e) => {
      if (Date.now() >= suppressUntil || !suppressTarget) return;
      const target = e.target as Node | null;
      if (target && (target === suppressTarget || suppressTarget.contains(target))) {
        suppressUntil = 0;
        suppressTarget = null;
        e.preventDefault();
        e.stopPropagation();
      }
    },
    true,
  );
  const onRelease = () => {
    if (!awaitingLongPressRelease) return;
    awaitingLongPressRelease = false;
    suppressBackdropUntil = nowMs() + 450;
  };
  window.addEventListener("pointerup", onRelease, true);
  window.addEventListener("pointercancel", onRelease, true);
}

type TrackMenuOptions = { track: DivineTrack } & Omit<TrackMenuTarget, "track">;

export function trackMenuAction(
  node: HTMLElement,
  getOptions: () => TrackMenuOptions | null,
) {
  ensureGuards();
  let resolveOptions = getOptions;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const origin = { x: 0, y: 0 };
  const press = { x: 0, y: 0, at: 0 };

  const clearTimer = () => {
    if (timer) {
      clearTimeout(timer);
      timer = undefined;
    }
  };

  const onContext = (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.pointerType === "touch" || e.pointerType === "pen") return;
    const opts = resolveOptions();
    if (!opts) return;
    clearTimer();
    suppressUntil = Date.now() + 500;
    suppressTarget = node;
    let x = e.clientX;
    let y = e.clientY;
    if (press.at && Date.now() - press.at < 3000) {
      x = press.x;
      y = press.y;
    } else if (!Number.isFinite(x) || !Number.isFinite(y) || (x === 0 && y === 0)) {
      const rect = node.getBoundingClientRect();
      x = rect.left + rect.width / 2;
      y = rect.top + rect.height / 2;
    }
    openTrackMenu(opts.track, x, y, opts);
  };

  const onMouseDown = (e: MouseEvent) => {
    if (e.button === 2) {
      press.x = e.clientX;
      press.y = e.clientY;
      press.at = Date.now();
    }
  };

  const onDown = (e: PointerEvent) => {
    if (e.pointerType === "mouse") return;
    clearTimer();
    origin.x = e.clientX;
    origin.y = e.clientY;
    timer = setTimeout(() => {
      timer = undefined;
      const opts = resolveOptions();
      if (!opts) return;
      suppressUntil = Date.now() + 900;
      suppressTarget = node;
      awaitingLongPressRelease = true;
      try {
        navigator.vibrate?.(12);
      } catch {}
      openTrackMenu(opts.track, origin.x, origin.y, opts);
    }, 520);
  };

  const onMove = (e: PointerEvent) => {
    if (!timer) return;
    if (Math.hypot(e.clientX - origin.x, e.clientY - origin.y) > 10) clearTimer();
  };

  node.addEventListener("mousedown", onMouseDown);
  node.addEventListener("contextmenu", onContext);
  node.addEventListener("pointerdown", onDown);
  node.addEventListener("pointermove", onMove);
  node.addEventListener("pointerup", clearTimer);
  node.addEventListener("pointercancel", clearTimer);
  node.addEventListener("pointerleave", clearTimer);

  return {
    update(next: () => TrackMenuOptions | null) {
      resolveOptions = next;
    },
    destroy() {
      clearTimer();
      node.removeEventListener("mousedown", onMouseDown);
      node.removeEventListener("contextmenu", onContext);
      node.removeEventListener("pointerdown", onDown);
      node.removeEventListener("pointermove", onMove);
      node.removeEventListener("pointerup", clearTimer);
      node.removeEventListener("pointercancel", clearTimer);
      node.removeEventListener("pointerleave", clearTimer);
    },
  };
}
