//! App state for Divine using Svelte 5 runes.
//! Singleton state object shared across components.

import type { DivineTrack, DivinePlaylist, PlaybackInfo } from "./api.ts";

export const appState = $state({
  // Auth
  isAuthenticated: false,
  spotifyConnected: false,
  youtubeMusicConnected: false,
  spotifyClientId: "",
  youtubeMusicCookies: "",

  // UI
  route: "/home" as string,
  themeId: "dot" as "dot" | "pop" | "material" | "dark" | "light",
  blur: "medium" as "none" | "light" | "medium" | "heavy",
  reducedMotion: false,
  sidebarOpen: false,
  isLandscape: window.innerWidth > window.innerHeight,

  // Player
  isPlaying: false,
  currentTrack: null as DivineTrack | null,
  playbackState: "stopped" as "playing" | "paused" | "stopped",
  volume: 1.0,
  positionMs: 0,
  durationMs: 0,

  // Library
  libraryTracks: [] as DivineTrack[],
  playlists: [] as DivinePlaylist[],
  searchQuery: "",
  searchResults: [] as DivineTrack[],
  loading: false,

  // Mini player
  showMiniPlayer: true,
});

export function setRoute(path: string) {
  appState.route = path;
  window.history.pushState({}, "", path);
}

export function setLandscape(isLandscape: boolean) {
  appState.isLandscape = isLandscape;
}

export function setPlaying(playing: boolean) {
  appState.isPlaying = playing;
}

export function setCurrentTrack(track: DivineTrack | null) {
  appState.currentTrack = track;
  appState.showMiniPlayer = track !== null;
}

export function setPlaybackState(state: PlaybackInfo) {
  appState.playbackState = state.state;
  appState.currentTrack = state.track ?? null;
  appState.isPlaying = state.state === "playing";
  appState.volume = state.volume;
  appState.positionMs = state.position_ms;
}

export function toggleSidebar() {
  appState.sidebarOpen = !appState.sidebarOpen;
}
