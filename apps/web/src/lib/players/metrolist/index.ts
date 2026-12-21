// Metrolist player surface definition and public types.
// Source: https://github.com/MetrolistGroup/Metrolist (local reference /home/vd/projects/Metrolist)
// Ported look & behaviour from shared/.../ui/player, ui/components/lyrics, ui/theme
// and desktopApp/.../components (FullscreenPlayer, ClassicPlayerControls, LyricsSideSheet).

import type { Component } from "svelte";
import MetrolistPlayer from "./MetrolistPlayer.svelte";

export type MetrolistThemeMode = "LIGHT" | "DARK" | "AUTO" | "PURE_BLACK";
export type MetrolistPaletteStyle =
  | "TONAL_SPOT"
  | "VIBRANT"
  | "EXPRESSIVE"
  | "RAINBOW"
  | "FRUIT_SALAD"
  | "MONOCHROME"
  | "NEUTRAL"
  | "CONTENT"
  | "DYNAMIC";
export type MetrolistPlayerType = "MODERN" | "VINTAGE" | "CLASSIC";
export type MetrolistBackgroundStyle =
  | "BLURRED_ARTWORK"
  | "SOLID"
  | "GRADIENT"
  | "ANIMATED_GRADIENT"
  | "LIQUID";
export type MetrolistSliderStyle =
  | "DEFAULT"
  | "WAVY"
  | "SLIM"
  | "SQUIGGLY"
  | "LINEAR"
  | "LINEAR_WAVY"
  | "DEFAULT_BUFFERED"
  | "METRO";
export type MetrolistThumbnailStyle = "COMPACT" | "FULLSCREEN" | "CANVAS";
export type MetrolistLyricsAnimationStyle =
  | "APPLE"
  | "BRACCATO"
  | "EXPRESSIVE"
  | "SIMPLE"
  | "NONE";
export type MetrolistTextPosition = "LEFT" | "CENTER" | "RIGHT";
export type MetrolistRepeatMode = "OFF" | "ALL" | "ONE";
export type MetrolistLayoutMode = "auto" | "portrait" | "landscape" | "desktop";

export interface MetrolistTrack {
  id?: string;
  title: string;
  artist: string;
  album?: string;
  albumArtist?: string;
  artworkUrl?: string | null;
  /** Animated cover / Spotify Canvas clip. */
  canvasUrl?: string | null;
  /** Music video stream, when present. */
  videoUrl?: string | null;
  durationMs?: number;
  liked?: boolean;
  source?: string | null;
  /** Codec / bitrate info shown in the desktop info strip. */
  codec?: string | null;
  bitrateKbps?: number | null;
}

export interface MetrolistLyricWord {
  t: number;
  end: number;
  text: string;
  /** Background vocal (parenthesised) word. */
  background?: boolean;
}

export interface MetrolistLyricLine {
  /** Start time in ms; null for unsynced lines. */
  t: number | null;
  end?: number | null;
  text: string;
  words?: MetrolistLyricWord[];
  /** Parenthesised background vocal line. */
  backgroundText?: string | null;
  translation?: string | null;
  romanization?: string | null;
}

export interface MetrolistLyrics {
  synced: boolean;
  lines: MetrolistLyricLine[];
  source?: string;
  provider?: string;
  label?: string;
}

export type MetrolistCustomizationValue = string | number | boolean;

export interface MetrolistCustomizationOption {
  id: string;
  label: string;
  group:
    | "Theme"
    | "Player"
    | "Background"
    | "Slider"
    | "Lyrics"
    | "Layout";
  type: "toggle" | "select" | "range" | "number" | "color";
  default: MetrolistCustomizationValue;
  options?: { value: string; label: string }[];
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  description?: string;
}

export interface MetrolistCustomizationState extends Record<string, MetrolistCustomizationValue> {
  themeMode: MetrolistThemeMode;
  themePaletteStyle: MetrolistPaletteStyle;
  accentColor: string;
  playerType: MetrolistPlayerType;
  playerBackgroundStyle: MetrolistBackgroundStyle;
  sliderStyle: MetrolistSliderStyle;
  sliderTrackThicknessDp: number;
  playerThumbnailStyle: MetrolistThumbnailStyle;
  useRoundedRectPlayButton: boolean;
  playerActionsAtBottom: boolean;
  monochromePlayerControls: boolean;
  swapPlayerControls: boolean;
  immersivePlayer: boolean;
  enableLandscapeScaling: boolean;
  showPlayerCastButton: boolean;
  showPlayerVideoButton: boolean;
  playerCanvasEnabled: boolean;
  cropAlbumArt: boolean;
  lyricsAnimationStyle: MetrolistLyricsAnimationStyle;
  lyricsTextSize: number;
  lyricsLineSpacing: number;
  lyricsPlusLighter: boolean;
  lyricsNeutralColor: boolean;
  lyricsAlwaysShowBackgroundLines: boolean;
  lyricsClickToSeek: boolean;
  showLyricsOnPlayer: boolean;
  activeLyricsAboveArtwork: boolean;
  lyricsActiveByRealTiming: boolean;
  lyricsProgressiveBlur: boolean;
  lyricsTextPosition: MetrolistTextPosition;
  activeLyricsTextPosition: MetrolistTextPosition;
  lyricsAutoScroll: boolean;
  preferWordSyncedLyrics: boolean;
  lyricsShowTranslations: boolean;
  lyricsRomanizationEnabled: boolean;
  globalLyricsOffsetMs: number;
  desktopLyricsPaneWidth: number;
}

export interface MetrolistPlayerProps {
  track: MetrolistTrack | null;
  queue?: MetrolistTrack[];
  queueIndex?: number;
  isPlaying?: boolean;
  isLoading?: boolean;
  positionMs?: number;
  durationMs?: number;
  /** Buffered position in ms, drives the DEFAULT_BUFFERED slider shading. */
  bufferedMs?: number;
  volume?: number;
  lyrics?: MetrolistLyrics | null;
  lyricsOffsetMs?: number;
  lyricsLoading?: boolean;
  lyricsUnavailable?: boolean;
  shuffleEnabled?: boolean;
  repeatMode?: MetrolistRepeatMode;
  autoplayEnabled?: boolean;
  playedBy?: string | null;
  playOrigin?: string | null;
  isLiked?: boolean;
  layout?: MetrolistLayoutMode;
  themeMode?: MetrolistThemeMode | null;
  /** Accent override; falls back to settings.accentColor / artwork seed. */
  accentColor?: string | null;
  settings?: Partial<MetrolistCustomizationState>;
  showCustomizationPanel?: boolean;
  onPlay?: () => void;
  onPause?: () => void;
  onNext?: () => void;
  onPrev?: () => void;
  onPrevious?: () => void;
  onSeek?: (positionMs: number) => void;
  onSeekFinished?: (positionMs: number) => void;
  onVolumeChange?: (volume: number) => void;
  onSelectTrack?: (index: number, track: MetrolistTrack) => void;
  onToggleShuffle?: () => void;
  onCycleRepeat?: () => void;
  onToggleAutoplay?: () => void;
  onToggleLike?: (liked: boolean) => void;
  onOpenLyrics?: () => void;
  onOpenQueue?: () => void;
  onShare?: () => void;
  onClose?: () => void;
  onCast?: () => void;
  onVideo?: () => void;
  onProviderChange?: () => void;
  onCustomizationChange?: (settings: MetrolistCustomizationState) => void;
  emit?: (event: string, detail?: unknown) => void;
}

export interface MetrolistSurfaceDef {
  id: string;
  name: string;
  sourceRepo: string;
  sourcePath: string;
  attribution: string;
  license: string;
  description: string;
  supportedModes: string[];
  supportedThemes: string[];
  customizations: MetrolistCustomizationOption[];
  component: Component<any>;
}

export const METROLIST_CUSTOMIZATIONS: MetrolistCustomizationOption[] = [
  {
    id: "themeMode",
    label: "Theme mode",
    group: "Theme",
    type: "select",
    default: "AUTO",
    options: [
      { value: "AUTO", label: "Auto (follow system)" },
      { value: "LIGHT", label: "Light" },
      { value: "DARK", label: "Dark" },
      { value: "PURE_BLACK", label: "Pure black" },
    ],
  },
  {
    id: "themePaletteStyle",
    label: "Palette style",
    group: "Theme",
    type: "select",
    default: "DYNAMIC",
    options: [
      { value: "DYNAMIC", label: "Dynamic (artwork + system)" },
      { value: "TONAL_SPOT", label: "Tonal spot" },
      { value: "VIBRANT", label: "Vibrant" },
      { value: "EXPRESSIVE", label: "Expressive" },
      { value: "RAINBOW", label: "Rainbow" },
      { value: "FRUIT_SALAD", label: "Fruit salad" },
      { value: "MONOCHROME", label: "Monochrome" },
      { value: "NEUTRAL", label: "Neutral" },
      { value: "CONTENT", label: "Content (artwork hue)" },
    ],
  },
  {
    id: "accentColor",
    label: "Theme seed colour",
    group: "Theme",
    type: "color",
    default: "#6750A4",
    description: "Material default #6750A4; override or leave for DYNAMIC artwork theming.",
  },
  {
    id: "playerType",
    label: "Player type",
    group: "Player",
    type: "select",
    default: "MODERN",
    options: [
      { value: "MODERN", label: "Modern — filled play, actions row" },
      { value: "VINTAGE", label: "Vintage — oversized glyph transport" },
      { value: "CLASSIC", label: "Classic — compact five-button row" },
    ],
  },
  {
    id: "playerBackgroundStyle",
    label: "Background style",
    group: "Background",
    type: "select",
    default: "SOLID",
    options: [
      { value: "SOLID", label: "Solid surface" },
      { value: "BLURRED_ARTWORK", label: "Blurred artwork" },
      { value: "GRADIENT", label: "Gradient" },
      { value: "ANIMATED_GRADIENT", label: "Animated gradient" },
      { value: "LIQUID", label: "Liquid" },
    ],
  },
  {
    id: "playerThumbnailStyle",
    label: "Artwork style",
    group: "Background",
    type: "select",
    default: "COMPACT",
    options: [
      { value: "COMPACT", label: "Compact thumbnail" },
      { value: "FULLSCREEN", label: "Fullscreen artwork backdrop" },
      { value: "CANVAS", label: "Animated canvas" },
    ],
  },
  {
    id: "cropAlbumArt",
    label: "Crop album art to square",
    group: "Background",
    type: "toggle",
    default: true,
  },
  {
    id: "playerCanvasEnabled",
    label: "Animated canvas covers",
    group: "Background",
    type: "toggle",
    default: false,
  },
  {
    id: "sliderStyle",
    label: "Seek slider style",
    group: "Slider",
    type: "select",
    default: "DEFAULT",
    options: [
      { value: "DEFAULT", label: "Default (Material 3)" },
      { value: "DEFAULT_BUFFERED", label: "Default with buffered track" },
      { value: "WAVY", label: "Wavy" },
      { value: "SLIM", label: "Slim" },
      { value: "SQUIGGLY", label: "Squiggly" },
      { value: "LINEAR", label: "Linear" },
      { value: "LINEAR_WAVY", label: "Linear wavy" },
      { value: "METRO", label: "Metro" },
    ],
  },
  {
    id: "sliderTrackThicknessDp",
    label: "Slider track thickness",
    group: "Slider",
    type: "range",
    default: 5,
    min: 1,
    max: 12,
    step: 0.5,
    unit: "dp",
  },
  {
    id: "useRoundedRectPlayButton",
    label: "Rounded-rectangle play button",
    group: "Player",
    type: "toggle",
    default: false,
  },
  {
    id: "playerActionsAtBottom",
    label: "Player actions at bottom",
    group: "Player",
    type: "toggle",
    default: false,
  },
  {
    id: "monochromePlayerControls",
    label: "Monochrome player controls",
    group: "Player",
    type: "toggle",
    default: false,
  },
  {
    id: "swapPlayerControls",
    label: "Swap desktop control groups",
    group: "Layout",
    type: "toggle",
    default: false,
  },
  {
    id: "immersivePlayer",
    label: "Immersive player (hide chrome)",
    group: "Layout",
    type: "toggle",
    default: false,
  },
  {
    id: "enableLandscapeScaling",
    label: "Scale layout in landscape",
    group: "Layout",
    type: "toggle",
    default: false,
  },
  {
    id: "showPlayerCastButton",
    label: "Show cast button",
    group: "Player",
    type: "toggle",
    default: true,
  },
  {
    id: "showPlayerVideoButton",
    label: "Show video button",
    group: "Player",
    type: "toggle",
    default: true,
  },
  {
    id: "desktopLyricsPaneWidth",
    label: "Desktop lyrics pane width",
    group: "Layout",
    type: "range",
    default: 360,
    min: 280,
    max: 620,
    step: 10,
    unit: "px",
  },
  {
    id: "lyricsAnimationStyle",
    label: "Lyrics animation",
    group: "Lyrics",
    type: "select",
    default: "APPLE",
    options: [
      { value: "APPLE", label: "Apple" },
      { value: "BRACCATO", label: "Braccato" },
      { value: "EXPRESSIVE", label: "Expressive" },
      { value: "SIMPLE", label: "Simple" },
      { value: "NONE", label: "None" },
    ],
  },
  {
    id: "lyricsTextSize",
    label: "Lyrics text size",
    group: "Lyrics",
    type: "range",
    default: 36,
    min: 18,
    max: 64,
    step: 1,
    unit: "sp",
  },
  {
    id: "lyricsLineSpacing",
    label: "Lyrics line spacing",
    group: "Lyrics",
    type: "range",
    default: 1.3,
    min: 1,
    max: 2.4,
    step: 0.05,
    unit: "x",
  },
  {
    id: "lyricsPlusLighter",
    label: "Lighter unlit lyric lines",
    group: "Lyrics",
    type: "toggle",
    default: true,
  },
  {
    id: "lyricsNeutralColor",
    label: "Neutral lyric colours",
    group: "Lyrics",
    type: "toggle",
    default: false,
  },
  {
    id: "lyricsAlwaysShowBackgroundLines",
    label: "Always show background lines",
    group: "Lyrics",
    type: "toggle",
    default: false,
  },
  {
    id: "lyricsClickToSeek",
    label: "Click a lyric line to seek",
    group: "Lyrics",
    type: "toggle",
    default: true,
  },
  {
    id: "showLyricsOnPlayer",
    label: "Inline lyrics on player",
    group: "Lyrics",
    type: "toggle",
    default: false,
  },
  {
    id: "activeLyricsAboveArtwork",
    label: "Active lyric above artwork",
    group: "Lyrics",
    type: "toggle",
    default: false,
  },
  {
    id: "lyricsActiveByRealTiming",
    label: "Highlight by real timing",
    group: "Lyrics",
    type: "toggle",
    default: false,
  },
  {
    id: "lyricsProgressiveBlur",
    label: "Progressive blur by distance",
    group: "Lyrics",
    type: "toggle",
    default: false,
  },
  {
    id: "lyricsTextPosition",
    label: "Lyrics alignment",
    group: "Lyrics",
    type: "select",
    default: "CENTER",
    options: [
      { value: "LEFT", label: "Left" },
      { value: "CENTER", label: "Center" },
      { value: "RIGHT", label: "Right" },
    ],
  },
  {
    id: "activeLyricsTextPosition",
    label: "Active line alignment",
    group: "Lyrics",
    type: "select",
    default: "CENTER",
    options: [
      { value: "LEFT", label: "Left" },
      { value: "CENTER", label: "Center" },
      { value: "RIGHT", label: "Right" },
    ],
  },
  {
    id: "lyricsAutoScroll",
    label: "Auto-scroll lyrics",
    group: "Lyrics",
    type: "toggle",
    default: true,
  },
  {
    id: "preferWordSyncedLyrics",
    label: "Prefer word-synced lyrics",
    group: "Lyrics",
    type: "toggle",
    default: true,
  },
  {
    id: "lyricsShowTranslations",
    label: "Show translations",
    group: "Lyrics",
    type: "toggle",
    default: false,
  },
  {
    id: "lyricsRomanizationEnabled",
    label: "Show romanization",
    group: "Lyrics",
    type: "toggle",
    default: false,
  },
  {
    id: "globalLyricsOffsetMs",
    label: "Global lyrics offset",
    group: "Lyrics",
    type: "range",
    default: 0,
    min: -10000,
    max: 10000,
    step: 50,
    unit: "ms",
    description: "Positive delays lyrics; negative brings them forward.",
  },
];

export const METROLIST_DEFAULT_CUSTOMIZATIONS = Object.fromEntries(
  METROLIST_CUSTOMIZATIONS.map((option) => [option.id, option.default]),
) as MetrolistCustomizationState;

export const METROLIST_SURFACE: MetrolistSurfaceDef = {
  id: "metrolist",
  name: "Metrolist",
  sourceRepo: "https://github.com/MetrolistGroup/Metrolist",
  sourcePath:
    "shared/.../ui/player + ui/components/lyrics + ui/theme + desktopApp/.../ui/components (FullscreenPlayer, ClassicPlayerControls, LyricsSideSheet)",
  attribution:
    "Metrolist player (MetrolistGroup/Metrolist, GPL-3.0) — layout, Material 3 theming, slider/lyrics animations and controls ported 1:1.",
  license: "GPL-3.0",
  description:
    "Material 3 YouTube Music-style player from Metrolist: Modern/Vintage/Classic control layouts, solid/blurred/gradient/animated-gradient/liquid backdrops, eight seek-slider styles, word-timed lyrics with Apple/Braccato/Expressive/Simple animations and alignment/blur/offset options, queue sheet, desktop fullscreen panes and customisable lyrics drawer.",
  supportedModes: ["portrait", "landscape", "desktop"],
  supportedThemes: [
    "LIGHT",
    "DARK",
    "AUTO",
    "PURE_BLACK",
    "TONAL_SPOT",
    "VIBRANT",
    "EXPRESSIVE",
    "RAINBOW",
    "FRUIT_SALAD",
    "MONOCHROME",
    "NEUTRAL",
    "CONTENT",
    "DYNAMIC",
  ],
  customizations: METROLIST_CUSTOMIZATIONS,
  component: MetrolistPlayer,
};

export { MetrolistPlayer };
export default METROLIST_SURFACE;
