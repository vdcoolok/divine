//! App state for Divine using Svelte 5 runes.
//! NOTE: $state() only works in .svelte files — this is a .ts file,
//! so appState is a plain object. Components create their own $state()
//! copies from appState values where needed.

import type { DivineTrack, DivinePlaylist, PlaybackInfo } from "./api.ts";

export interface AppState {
  // Auth
  isAuthenticated: boolean;
  spotifyConnected: boolean;
  youtubeMusicConnected: boolean;
  spotifyClientId: string;
  youtubeMusicCookies: string;

  // UI
  route: string;
  themeId: "dot" | "pop" | "material" | "dark" | "light";
  blur: "none" | "light" | "medium" | "heavy";
  reducedMotion: boolean;
  sidebarOpen: boolean;
  isLandscape: boolean;

  // Player
  isPlaying: boolean;
  currentTrack: DivineTrack | null;
  playbackState: "playing" | "paused" | "stopped";
  volume: number;
  positionMs: number;
  durationMs: number;

  // Library
  libraryTracks: DivineTrack[];
  playlists: DivinePlaylist[];
  searchQuery: string;
  searchResults: DivineTrack[];
  loading: boolean;

  // Mini player
  showMiniPlayer: boolean;
}

export const appState: AppState = {
  // Auth
  isAuthenticated: false,
  spotifyConnected: false,
  youtubeMusicConnected: false,
  spotifyClientId: "",
  youtubeMusicCookies: "",

  // UI
  route: "/home",
  themeId: "dot",
  blur: "medium",
  reducedMotion: false,
  sidebarOpen: false,
  isLandscape: typeof window !== "undefined" && window.innerWidth > window.innerHeight,

  // Player
  isPlaying: false,
  currentTrack: null,
  playbackState: "stopped",
  volume: 1.0,
  positionMs: 0,
  durationMs: 0,

  // Library
  libraryTracks: [],
  playlists: [],
  searchQuery: "",
  searchResults: [],
  loading: false,

  // Mini player
  showMiniPlayer: true,
};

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
