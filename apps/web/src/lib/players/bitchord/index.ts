// BitChord player surface definition and public types.
// Source: https://github.com/kushagrasinghx/BitChord (local reference /home/vd/projects/BitChord)
// Ported look & behaviour from sharedUi/.../ui/player and app/.../ui/theme.

import type { Component } from "svelte";
import BitChordPlayer from "./BitChordPlayer.svelte";

export type BitchordThemeMode = "SYSTEM" | "LIGHT" | "DARK";
export type BitchordPlayerTheme = "DEFAULT" | "LEGACY" | "SIMPLE";
export type BitchordAppFont = "DEFAULT" | "LEGACY";
export type BitchordRepeatMode = "OFF" | "ALL" | "ONE";
export type BitchordLayoutMode = "auto" | "portrait" | "landscape" | "desktop";

export interface BitchordTrack {
  id?: string;
  title: string;
  artist: string;
  album?: string;
  albumArtist?: string;
  artworkUrl?: string | null;
  /** Looping Spotify Canvas / Apple motion artwork clip. */
  canvasUrl?: string | null;
  /** Music-video surface, when the track has one. */
  videoUrl?: string | null;
  durationMs?: number;
  bestPartMs?: number | null;
  liked?: boolean;
  /** Codec / bitrate / sample rate text for the nerd-stats block. */
  codec?: string | null;
  bitrateKbps?: number | null;
  sampleRateHz?: number | null;
  source?: string | null;
}

export interface BitchordLyricWord {
  t: number;
  end: number;
  text: string;
}

export interface BitchordLyricLine {
  /** Start time in ms; null for unsynced lines. */
  t: number | null;
  end?: number | null;
  text: string;
  words?: BitchordLyricWord[];
  /** Translation line hung under the original. */
  translation?: string | null;
  /** Romanization line hung under the original. */
  romanization?: string | null;
}

export interface BitchordLyrics {
  synced: boolean;
  lines: BitchordLyricLine[];
  source?: string;
  provider?: string;
  label?: string;
}

export interface ArtworkPalette {
  primary: string;
  onPrimary: string;
  background: string;
  surface: string;
  surfaceVariant: string;
  onSurface: string;
  onSurfaceVariant: string;
  outline: string;
  accent: string;
  /** Mesh / blob colours, bottom to top. */
  mesh: [string, string, string, string];
}

export type BitchordCustomizationValue = string | number | boolean;

export interface BitchordCustomizationOption {
  id: string;
  label: string;
  group: "Appearance" | "Player" | "Lyrics" | "Artwork" | "Controls" | "Queue";
  type: "toggle" | "select" | "range" | "number";
  default: BitchordCustomizationValue;
  options?: { value: string; label: string }[];
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  description?: string;
}

export type BitchordCustomizationState = Record<string, BitchordCustomizationValue> & {
  themeMode: BitchordThemeMode;
  appFont: BitchordAppFont;
  playerTheme: BitchordPlayerTheme;
  reduceAnimation: boolean;
  reduceDynamicBlur: boolean;
  lyricsBlur: boolean;
  lyricsOffsetMs: number;
  syncedLyrics: boolean;
  animatedCanvas: boolean;
  canvasOverCellular: boolean;
  disableSpotifyCanvas: boolean;
  spotifyCanvasAutoHide: boolean;
  prioritizeSpotifyCanvas: boolean;
  fullBleedArtwork: boolean;
  portraitCoverArt: boolean;
  showTotalDuration: boolean;
  hideVolumeBar: boolean;
  hidePlayerHandle: boolean;
  hideStatusBarInPlayer: boolean;
  hideSongStatus: boolean;
  hideLyricsPreview: boolean;
  lyricsCardLogo: boolean;
  showListenTogetherButton: boolean;
  showBestPart: boolean;
  showNerdStats: boolean;
  disableBlendEffects: boolean;
  liquidGlass: boolean;
  glassPerformance: boolean;
  progressiveBlur: boolean;
  karaokeFeature: boolean;
  karaokeEnabled: boolean;
  autoMixArtTransition: boolean;
  autoMixMiniPlayerTransition: boolean;
  showQueueHistory: boolean;
  preferMusicOnly: boolean;
};

export interface BitchordPlayerProps {
  track: BitchordTrack | null;
  queue?: BitchordTrack[];
  queueIndex?: number;
  isPlaying?: boolean;
  isLoading?: boolean;
  positionMs?: number;
  durationMs?: number;
  volume?: number;
  lyrics?: BitchordLyrics | null;
  lyricsOffsetMs?: number;
  lyricsLoading?: boolean;
  lyricsUnavailable?: boolean;
  shuffleEnabled?: boolean;
  repeatMode?: BitchordRepeatMode;
  autoplayEnabled?: boolean;
  /** Who selected the current track in Listen Together. */
  playedBy?: string | null;
  /** "Playing from" source label. */
  playOrigin?: string | null;
  isLiked?: boolean;
  layout?: BitchordLayoutMode;
  themeMode?: BitchordThemeMode | null;
  settings?: Partial<BitchordCustomizationState>;
  palette?: Partial<ArtworkPalette> | null;
  /** Render an inline settings drawer; false folds it into the parent picker. */
  showCustomizationPanel?: boolean;
  /** Generic callback handlers. Aliases kept for host compatibility. */
  onPlay?: () => void;
  onPause?: () => void;
  onNext?: () => void;
  onPrev?: () => void;
  onPrevious?: () => void;
  onSeek?: (positionMs: number) => void;
  onSeekFinished?: (positionMs: number) => void;
  onVolumeChange?: (volume: number) => void;
  onSelectTrack?: (index: number, track: BitchordTrack) => void;
  onToggleShuffle?: () => void;
  onCycleRepeat?: () => void;
  onToggleAutoplay?: () => void;
  onToggleLike?: (liked: boolean) => void;
  onOpenLyrics?: () => void;
  onOpenQueue?: () => void;
  onShare?: () => void;
  onClose?: () => void;
  onBestPart?: (positionMs: number) => void;
  onProviderChange?: () => void;
  onTranslateLyrics?: () => void;
  onRomanizeLyrics?: () => void;
  onCustomizationChange?: (settings: BitchordCustomizationState) => void;
  /** Unified emit hook: play/pause/next/prev/seek/select/volume/... */
  emit?: (event: string, detail?: unknown) => void;
}

export interface PlayerSurfaceDef {
  id: string;
  name: string;
  sourceRepo: string;
  sourcePath: string;
  attribution: string;
  license: string;
  description: string;
  supportedModes: string[];
  supportedThemes: string[];
  customizations: BitchordCustomizationOption[];
  component: Component<any>;
}

export const BITCHORD_CUSTOMIZATIONS: BitchordCustomizationOption[] = [
  {
    id: "themeMode",
    label: "App theme",
    group: "Appearance",
    type: "select",
    default: "DARK",
    options: [
      { value: "SYSTEM", label: "System" },
      { value: "LIGHT", label: "Light" },
      { value: "DARK", label: "Dark" },
    ],
  },
  {
    id: "appFont",
    label: "Typeface cut",
    group: "Appearance",
    type: "select",
    default: "DEFAULT",
    options: [
      { value: "DEFAULT", label: "Default (lighter, Apple-spaced)" },
      { value: "LEGACY", label: "Legacy (tight)" },
    ],
  },
  {
    id: "playerTheme",
    label: "Player backdrop",
    group: "Appearance",
    type: "select",
    default: "DEFAULT",
    options: [
      { value: "DEFAULT", label: "Default — artwork mesh" },
      { value: "LEGACY", label: "Legacy — four drifting blobs" },
      { value: "SIMPLE", label: "Simple — blurred cover" },
    ],
  },
  { id: "reduceAnimation", label: "Freeze mesh animation", group: "Appearance", type: "toggle", default: false },
  { id: "reduceDynamicBlur", label: "Reduce dynamic blur", group: "Appearance", type: "toggle", default: false },
  { id: "disableBlendEffects", label: "Plain white glyphs (disable blend)", group: "Appearance", type: "toggle", default: false },
  { id: "liquidGlass", label: "Liquid Glass nav", group: "Appearance", type: "toggle", default: false },
  { id: "glassPerformance", label: "Liquid Glass performance mode", group: "Appearance", type: "toggle", default: false },
  { id: "progressiveBlur", label: "Progressive scroll blur", group: "Appearance", type: "toggle", default: false },
  { id: "fullBleedArtwork", label: "Full-bleed artwork", group: "Artwork", type: "toggle", default: true },
  { id: "portraitCoverArt", label: "Portrait 3:4 cover crop", group: "Artwork", type: "toggle", default: false },
  { id: "animatedCanvas", label: "Animated Canvas behind cover", group: "Artwork", type: "toggle", default: true },
  { id: "canvasOverCellular", label: "Canvas over cellular", group: "Artwork", type: "toggle", default: false },
  { id: "disableSpotifyCanvas", label: "Disable Spotify Canvas", group: "Artwork", type: "toggle", default: false },
  { id: "spotifyCanvasAutoHide", label: "Auto-collapse controls after Canvas settles", group: "Artwork", type: "toggle", default: true },
  { id: "prioritizeSpotifyCanvas", label: "Prefer Spotify Canvas", group: "Artwork", type: "toggle", default: false },
  { id: "preferMusicOnly", label: "Prefer audio-only for music videos", group: "Player", type: "toggle", default: false },
  { id: "showTotalDuration", label: "Show total duration", group: "Player", type: "toggle", default: false },
  { id: "showBestPart", label: "Best Part button", group: "Player", type: "toggle", default: true },
  { id: "showNerdStats", label: "Codec / bitrate stats", group: "Player", type: "toggle", default: false },
  { id: "showListenTogetherButton", label: "Listen Together pill", group: "Player", type: "toggle", default: false },
  { id: "hideSongStatus", label: "Hide Playing from / Played by caption", group: "Player", type: "toggle", default: false },
  { id: "hideStatusBarInPlayer", label: "Hide status bar", group: "Player", type: "toggle", default: false },
  { id: "hidePlayerHandle", label: "Hide top drag handle", group: "Player", type: "toggle", default: false },
  { id: "hideVolumeBar", label: "Hide volume slider", group: "Controls", type: "toggle", default: false },
  { id: "hideLyricsPreview", label: "Hide one-line lyric preview", group: "Lyrics", type: "toggle", default: false },
  { id: "syncedLyrics", label: "Time-synced lyrics", group: "Lyrics", type: "toggle", default: true },
  { id: "lyricsBlur", label: "Blur unfocused lyric lines", group: "Lyrics", type: "toggle", default: true },
  {
    id: "lyricsOffsetMs",
    label: "Lyrics offset",
    group: "Lyrics",
    type: "range",
    default: 0,
    min: -10000,
    max: 10000,
    step: 50,
    unit: "ms",
    description: "Positive delays lyrics; negative brings them forward.",
  },
  { id: "lyricsCardLogo", label: "BitChord mark on shared lyric cards", group: "Lyrics", type: "toggle", default: true },
  { id: "karaokeFeature", label: "Karaoke mic (beta)", group: "Lyrics", type: "toggle", default: false },
  { id: "karaokeEnabled", label: "Karaoke active", group: "Lyrics", type: "toggle", default: false },
  { id: "autoMixArtTransition", label: "AutoMix artwork transition", group: "Player", type: "toggle", default: false },
  { id: "autoMixMiniPlayerTransition", label: "AutoMix mini-player transition", group: "Player", type: "toggle", default: false },
  { id: "showQueueHistory", label: "Show queue history", group: "Queue", type: "toggle", default: false },
];

export const BITCHORD_DEFAULT_CUSTOMIZATIONS = Object.fromEntries(
  BITCHORD_CUSTOMIZATIONS.map((option) => [option.id, option.default]),
) as BitchordCustomizationState;

export const BITCHORD_SURFACE: PlayerSurfaceDef = {
  id: "bitchord",
  name: "BitChord",
  sourceRepo: "https://github.com/kushagrasinghx/BitChord",
  sourcePath:
    "sharedUi/src/jvmSharedMain/kotlin/com/music/bitchord/ui/player + app/src/main/java/com/music/bitchord/ui/theme + shared/.../data/settings",
  attribution: "BitChord by Kushagra Singh (kushagrasinghx/BitChord, GPL-3.0) — look, layout, lyrics and controls ported 1:1.",
  license: "GPL-3.0",
  description:
    "Apple Music-style Now Playing player from BitChord: artwork mesh/legacy/simple backdrops, full-bleed or framed sleeve, hairline scrubber, oversized transport, volume capsule, synced sweep lyrics with glow, queue drawer, landscape two-column player and desktop panes.",
  supportedModes: ["portrait", "landscape", "desktop"],
  supportedThemes: ["DARK", "LIGHT", "SYSTEM", "playerTheme:DEFAULT", "playerTheme:LEGACY", "playerTheme:SIMPLE", "appFont:DEFAULT", "appFont:LEGACY"],
  customizations: BITCHORD_CUSTOMIZATIONS,
  component: BitChordPlayer,
};

export { BitChordPlayer };
export default BITCHORD_SURFACE;
