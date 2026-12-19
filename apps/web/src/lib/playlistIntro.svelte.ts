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
}

let pending: PlaylistIntroFlight | null = null;

function prefersReducedMotion(): boolean {
  if (appState.reducedMotion) return true;
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

export function startPlaylistIntro(playlist: any, originEl?: Element | null): void {
  pending = null;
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
  pending = {
    playlistId: String(playlist.id),
    src,
    x: rect.left,
    y: rect.top,
    w: rect.width,
    h: rect.height,
    radius,
    createdAt: performance.now(),
  };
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
