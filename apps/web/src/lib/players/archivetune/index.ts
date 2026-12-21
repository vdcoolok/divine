// ArchiveTune player surface definition and public types.
// Source: https://github.com/rukamori/ArchiveTune (local reference /home/vd/projects/ArchiveTune)
// Ported look & behaviour from app/src/main/kotlin/moe/rukamori/archivetune/ui/player/*,
// ui/component/Lyrics*.kt and constants/PreferenceKeys.kt.

import type { Component } from "svelte";
import ArchiveTunePlayer from "./ArchiveTunePlayer.svelte";

export type ArchiveTuneThemeMode = "SYSTEM" | "LIGHT" | "DARK";
export type ArchiveTuneDesignStyle = "V1" | "V2" | "V3" | "V4" | "V5" | "V6" | "V7" | "V8" | "V9" | "V10" | "V11";
export type ArchiveTuneBackgroundStyle =
  | "DEFAULT"
  | "GRADIENT"
  | "CUSTOM"
  | "BLUR"
  | "COLORING"
  | "BLUR_GRADIENT"
  | "GLOW"
  | "GLOW_ANIMATED";
export type ArchiveTuneButtonsStyle = "DEFAULT" | "SECONDARY";
export type ArchiveTuneSliderStyle = "Standard" | "Wavy" | "Thick" | "Circular" | "Simple";
export type ArchiveTuneLyricsMode = "V2" | "ENHANCED";
export type ArchiveTuneLyricsAnimationStyle = "NONE" | "FADE" | "GLOW" | "SLIDE" | "KARAOKE" | "APPLE";
export type ArchiveTuneLyricsBackgroundStyle = "DEFAULT" | "FOLLOW_THEME" | "COLORING" | "CUSTOM";
export type ArchiveTuneLyricsControlsVisibility = "HIDE" | "AUTO" | "SHOW";
export type ArchiveTuneLyricsPosition = "LEFT" | "CENTER" | "RIGHT";
export type ArchiveTuneRepeatMode = "OFF" | "ALL" | "ONE";
export type ArchiveTuneLayoutMode = "auto" | "portrait" | "landscape" | "desktop";

export type ArchiveTuneAodThumbnailShape =
  | "ROUNDED" | "SQUARE" | "CIRCLE" | "PILL" | "ARCH" | "SLANTED" | "DIAMOND" | "PENTAGON"
  | "TRIANGLE" | "HEART" | "FLOWER" | "CLOVER_4" | "COOKIE_6" | "COOKIE_9" | "SUNNY"
  | "SOFT_BURST" | "GHOSTISH" | "PIXEL_CIRCLE";
export type ArchiveTuneAodBackgroundStyle =
  | "PURE_BLACK" | "SOFT_RADIAL" | "TONAL_EDGE" | "AMBIENT_GLOW"
  | "ADAPTIVE_ART" | "FROSTED_WALLPAPER" | "ADAPTIVE_FROSTED";
export type ArchiveTuneAodAccentStyle = "MONOCHROME" | "THEME";
export type ArchiveTuneAodContentPosition = "TOP" | "CENTER" | "BOTTOM";
export type ArchiveTuneAodTextAlignment = "START" | "CENTER" | "END";
export type ArchiveTuneAodControlStyle = "FILLED" | "TONAL" | "MINIMAL";
export type ArchiveTuneAodUnlockMethod = "SLIDE" | "HOLD";
export type ArchiveTuneAodClockStyle = "BOLD_DIGITAL" | "MINIMAL" | "ELEGANT_THIN" | "PIXEL_STACKED";

export type ArchiveTuneCustomizationValue = string | number | boolean;

export interface ArchiveTuneCustomizationOption {
  id: string;
  label: string;
  group: "Player" | "Appearance" | "Lyrics" | "AOD" | "Controls";
  type: "toggle" | "select" | "range" | "number" | "text" | "color";
  default: ArchiveTuneCustomizationValue;
  options?: { value: string; label: string }[];
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  description?: string;
}

export type ArchiveTuneCustomizationState = Record<string, ArchiveTuneCustomizationValue> & {
  themeMode: ArchiveTuneThemeMode;
  designStyle: ArchiveTuneDesignStyle;
  backgroundStyle: ArchiveTuneBackgroundStyle;
  buttonsStyle: ArchiveTuneButtonsStyle;
  sliderStyle: ArchiveTuneSliderStyle;
  reduceAnimation: boolean;
  showVolumeBar: boolean;
  showCodecOnPlayer: boolean;
  blurRadius: number;
  disableBlur: boolean;
  customImageUrl: string;
  customBlur: number;
  customContrast: number;
  customBrightness: number;
  lyricsMode: ArchiveTuneLyricsMode;
  lyricsAnimationStyle: ArchiveTuneLyricsAnimationStyle;
  lyricsBackgroundStyle: ArchiveTuneLyricsBackgroundStyle;
  lyricsControlsVisibility: ArchiveTuneLyricsControlsVisibility;
  lyricsPosition: ArchiveTuneLyricsPosition;
  lyricsTextSize: number;
  lyricsLineSpacing: number;
  lyricsLineBlur: boolean;
  lyricsSyncOffsetMs: number;
  aodThumbnailShape: ArchiveTuneAodThumbnailShape;
  aodThumbnailSize: number;
  aodThumbnailRotation: number;
  aodShowThumbnail: boolean;
  aodShowArtist: boolean;
  aodShowAlbum: boolean;
  aodShowProgress: boolean;
  aodShowTimeLabels: boolean;
  aodShowControls: boolean;
  aodShowClock: boolean;
  aodShowBattery: boolean;
  aodShowLyricTicker: boolean;
  aodShowExitButton: boolean;
  aodBackgroundStyle: ArchiveTuneAodBackgroundStyle;
  aodAccentStyle: ArchiveTuneAodAccentStyle;
  aodContentPosition: ArchiveTuneAodContentPosition;
  aodTextAlignment: ArchiveTuneAodTextAlignment;
  aodControlStyle: ArchiveTuneAodControlStyle;
  aodControlSize: number;
  aodUnlockMethod: ArchiveTuneAodUnlockMethod;
  aodClockStyle: ArchiveTuneAodClockStyle;
  aodVerticalSpacing: number;
  aodHorizontalPadding: number;
  aodAmbientIntensity: number;
  aodTitleMaxLines: number;
  aodArtworkGlow: boolean;
  aodMarqueeTitles: boolean;
  aodTouchLockEnabled: boolean;
};

export interface ArchiveTuneTrack {
  id?: string;
  title: string;
  artist: string;
  artists?: { name: string; id?: string }[];
  album?: string | { title?: string };
  durationMs?: number;
  thumbnail?: string | null;
  artworkUrl?: string | null;
  color?: string | null;
  explicit?: boolean;
  source?: string | null;
  streamUrl?: string | null;
}

export interface ArchiveTuneLyricWord {
  t: number;
  end: number;
  text: string;
}

export interface ArchiveTuneLyricLine {
  /** Start time in ms; null for unsynced lines. */
  t: number | null;
  end?: number | null;
  text: string;
  words?: ArchiveTuneLyricWord[];
}

export interface ArchiveTuneLyrics {
  synced: boolean;
  lines: ArchiveTuneLyricLine[];
  source?: string;
  provider?: string;
  label?: string;
}

export interface ArchiveTunePalette {
  field: string;
  onField: string;
  accent: string;
  onAccent: string;
  ambient: string;
  secondary: string;
  onSurface: string;
  surface: string;
  surfaceVariant: string;
  outline: string;
  gradient: [string, string, string];
}

export interface ArchiveTunePlayerProps {
  track: ArchiveTuneTrack | null;
  queue?: ArchiveTuneTrack[];
  queueIndex?: number;
  isPlaying?: boolean;
  isLoading?: boolean;
  playbackState?: "idle" | "buffering" | "ready" | "ended";
  positionMs?: number;
  durationMs?: number;
  volume?: number;
  lyrics?: ArchiveTuneLyrics | null;
  lyricsLoading?: boolean;
  lyricsUnavailable?: boolean;
  isLiked?: boolean;
  shuffleEnabled?: boolean;
  repeatMode?: ArchiveTuneRepeatMode;
  sleepTimerEnabled?: boolean;
  sleepTimerTimeLeftMs?: number;
  layout?: ArchiveTuneLayoutMode;
  themeMode?: ArchiveTuneThemeMode | null;
  /** Raw LRC string accepted when the host has not parsed lyrics into lines yet. */
  lyricsLrc?: string | null;
  settings?: Partial<ArchiveTuneCustomizationState>;
  palette?: Partial<ArchiveTunePalette> | null;
  showCustomizationPanel?: boolean;
  /** Override the computed V11 HCT-ish palette seeds. */
  designPaletteSeeds?: [string, string] | null;
  onPlay?: () => void;
  onPause?: () => void;
  onNext?: () => void;
  onPrev?: () => void;
  onPrevious?: () => void;
  onSeek?: (positionMs: number) => void;
  onSeekFinished?: (positionMs: number) => void;
  onSliderValueChange?: (positionMs: number) => void;
  onSliderValueChangeFinished?: () => void;
  onVolumeChange?: (volume: number) => void;
  onSelectTrack?: (index: number, track: ArchiveTuneTrack) => void;
  onToggleShuffle?: () => void;
  onCycleRepeat?: () => void;
  onToggleLike?: (liked: boolean) => void;
  onOpenLyrics?: () => void;
  onOpenQueue?: () => void;
  onOpenMenu?: () => void;
  onOpenAod?: () => void;
  onCollapse?: () => void;
  onClose?: () => void;
  onShare?: () => void;
  onAddToPlaylist?: () => void;
  onThemeChange?: (theme: ArchiveTuneThemeMode) => void;
  onCustomizationChange?: (settings: ArchiveTuneCustomizationState) => void;
  /** Unified emit hook: play/pause/next/prev/seek/volume/like/queue/lyrics/... */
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
  customizations: ArchiveTuneCustomizationOption[];
  defaultCustomizations: ArchiveTuneCustomizationState;
  component: Component<any>;
}

export const ARCHIVETUNE_CUSTOMIZATIONS: ArchiveTuneCustomizationOption[] = [
  {
    id: "themeMode",
    label: "Theme mode",
    group: "Appearance",
    type: "select",
    default: "DARK",
    options: [
      { value: "SYSTEM", label: "Follow system" },
      { value: "DARK", label: "Dark" },
      { value: "LIGHT", label: "Light" },
    ],
  },
  {
    id: "designStyle",
    label: "Player design",
    group: "Player",
    type: "select",
    default: "V4",
    options: [
      { value: "V1", label: "V1 — Classic circles" },
      { value: "V2", label: "V2 — Split pills" },
      { value: "V3", label: "V3 — Compact rounded" },
      { value: "V4", label: "V4 — Cinematic glass (default)" },
      { value: "V5", label: "V5 — Little player" },
      { value: "V6", label: "V6 — Glass dock" },
      { value: "V7", label: "V7 — Immersive" },
      { value: "V8", label: "V8 — Centered media" },
      { value: "V9", label: "V9 — Squircle showcase" },
      { value: "V10", label: "V10 — Editorial die-cut" },
      { value: "V11", label: "V11 — Palette stage" },
    ],
  },
  {
    id: "backgroundStyle",
    label: "Player background",
    group: "Appearance",
    type: "select",
    default: "DEFAULT",
    options: [
      { value: "DEFAULT", label: "Theme default" },
      { value: "BLUR", label: "Blurred artwork" },
      { value: "GRADIENT", label: "Artwork gradient" },
      { value: "COLORING", label: "Colorising" },
      { value: "BLUR_GRADIENT", label: "Blur + gradient" },
      { value: "GLOW", label: "Ambient glow" },
      { value: "GLOW_ANIMATED", label: "Animated glow" },
      { value: "CUSTOM", label: "Custom image" },
    ],
    description: "V7–V11 use their own fixed backdrops; V5 uses the little-player surface.",
  },
  {
    id: "buttonsStyle",
    label: "Player buttons",
    group: "Controls",
    type: "select",
    default: "DEFAULT",
    options: [
      { value: "DEFAULT", label: "Default" },
      { value: "SECONDARY", label: "Secondary" },
    ],
  },
  {
    id: "sliderStyle",
    label: "Playback slider",
    group: "Controls",
    type: "select",
    default: "Standard",
    options: [
      { value: "Standard", label: "Standard" },
      { value: "Wavy", label: "Wavy" },
      { value: "Thick", label: "Thick" },
      { value: "Circular", label: "Circular thumb" },
      { value: "Simple", label: "Simple hairline" },
    ],
  },
  { id: "showVolumeBar", label: "Show volume slider", group: "Controls", type: "toggle", default: true },
  { id: "showCodecOnPlayer", label: "Show codec chip on player", group: "Controls", type: "toggle", default: false },
  { id: "reduceAnimation", label: "Reduce motion", group: "Appearance", type: "toggle", default: false },
  { id: "disableBlur", label: "Disable background blur", group: "Appearance", type: "toggle", default: false },
  {
    id: "blurRadius", label: "Background blur radius", group: "Appearance", type: "range",
    default: 48, min: 0, max: 120, step: 1, unit: "px",
  },
  {
    id: "customImageUrl", label: "Custom background image URL", group: "Appearance", type: "text",
    default: "", description: "Used by PLAYER background 'Custom image' and LYRICS 'Custom'.",
  },
  { id: "customBlur", label: "Custom image blur", group: "Appearance", type: "range", default: 0, min: 0, max: 60, step: 1, unit: "px" },
  { id: "customContrast", label: "Custom image contrast", group: "Appearance", type: "range", default: 1, min: 0.5, max: 1.8, step: 0.05 },
  { id: "customBrightness", label: "Custom image brightness", group: "Appearance", type: "range", default: 1, min: 0.4, max: 1.6, step: 0.05 },
  {
    id: "lyricsMode", label: "Lyrics renderer", group: "Lyrics", type: "select", default: "ENHANCED",
    options: [
      { value: "ENHANCED", label: "Enhanced (word/syllable karaoke)" },
      { value: "V2", label: "V2 (classic line sync)" },
    ],
  },
  {
    id: "lyricsAnimationStyle", label: "Lyrics animation", group: "Lyrics", type: "select", default: "APPLE",
    options: [
      { value: "APPLE", label: "Apple (rise + bloom, default)" },
      { value: "NONE", label: "None" },
      { value: "FADE", label: "Fade" },
      { value: "GLOW", label: "Glow" },
      { value: "SLIDE", label: "Slide" },
      { value: "KARAOKE", label: "Karaoke" },
    ],
  },
  {
    id: "lyricsBackgroundStyle", label: "Lyrics backdrop", group: "Lyrics", type: "select", default: "DEFAULT",
    options: [
      { value: "DEFAULT", label: "Default artwork backdrop" },
      { value: "FOLLOW_THEME", label: "Follow theme surface" },
      { value: "COLORING", label: "Colourising" },
      { value: "CUSTOM", label: "Custom image" },
    ],
  },
  {
    id: "lyricsControlsVisibility", label: "Lyrics controls", group: "Lyrics", type: "select", default: "SHOW",
    options: [
      { value: "SHOW", label: "Always shown" },
      { value: "AUTO", label: "Auto-hide when idle" },
      { value: "HIDE", label: "Hidden" },
    ],
  },
  {
    id: "lyricsPosition", label: "Lyrics alignment", group: "Lyrics", type: "select", default: "LEFT",
    options: [
      { value: "LEFT", label: "Left" },
      { value: "CENTER", label: "Center" },
      { value: "RIGHT", label: "Right" },
    ],
  },
  { id: "lyricsTextSize", label: "Lyrics text size", group: "Lyrics", type: "range", default: 26, min: 16, max: 44, step: 1, unit: "px" },
  { id: "lyricsLineSpacing", label: "Lyrics line spacing", group: "Lyrics", type: "range", default: 1.3, min: 1, max: 2.2, step: 0.05, unit: "×" },
  { id: "lyricsLineBlur", label: "Blur inactive lyrics", group: "Lyrics", type: "toggle", default: true },
  { id: "lyricsSyncOffsetMs", label: "Lyrics sync offset", group: "Lyrics", type: "range", default: 0, min: -5000, max: 5000, step: 50, unit: "ms" },
  {
    id: "aodThumbnailShape", label: "AOD artwork shape", group: "AOD", type: "select", default: "ROUNDED",
    options: [
      "ROUNDED", "SQUARE", "CIRCLE", "PILL", "ARCH", "SLANTED", "DIAMOND", "PENTAGON",
      "TRIANGLE", "HEART", "FLOWER", "CLOVER_4", "COOKIE_6", "COOKIE_9", "SUNNY", "SOFT_BURST",
      "GHOSTISH", "PIXEL_CIRCLE",
    ].map((value) => ({ value, label: value.replace(/_/g, " ") })),
  },
  { id: "aodThumbnailSize", label: "AOD artwork size", group: "AOD", type: "range", default: 260, min: 120, max: 380, step: 4, unit: "px" },
  { id: "aodThumbnailRotation", label: "AOD artwork shape rotation", group: "AOD", type: "range", default: 0, min: 0, max: 360, step: 5, unit: "°" },
  { id: "aodShowThumbnail", label: "AOD show artwork", group: "AOD", type: "toggle", default: true },
  { id: "aodShowArtist", label: "AOD show artist", group: "AOD", type: "toggle", default: true },
  { id: "aodShowAlbum", label: "AOD show album", group: "AOD", type: "toggle", default: false },
  { id: "aodShowLyricTicker", label: "AOD lyric ticker", group: "AOD", type: "toggle", default: true },
  { id: "aodShowProgress", label: "AOD progress slider", group: "AOD", type: "toggle", default: true },
  { id: "aodShowTimeLabels", label: "AOD time labels", group: "AOD", type: "toggle", default: true },
  { id: "aodShowControls", label: "AOD transport controls", group: "AOD", type: "toggle", default: true },
  { id: "aodShowClock", label: "AOD clock", group: "AOD", type: "toggle", default: true },
  { id: "aodShowBattery", label: "AOD battery", group: "AOD", type: "toggle", default: true },
  { id: "aodShowExitButton", label: "AOD exit button", group: "AOD", type: "toggle", default: true },
  { id: "aodArtworkGlow", label: "AOD artwork glow", group: "AOD", type: "toggle", default: true },
  { id: "aodMarqueeTitles", label: "AOD marquee titles", group: "AOD", type: "toggle", default: false },
  { id: "aodTouchLockEnabled", label: "AOD start touch-locked", group: "AOD", type: "toggle", default: false },
  {
    id: "aodBackgroundStyle", label: "AOD background", group: "AOD", type: "select", default: "PURE_BLACK",
    options: [
      { value: "PURE_BLACK", label: "Pure black" },
      { value: "SOFT_RADIAL", label: "Soft radial" },
      { value: "TONAL_EDGE", label: "Tonal edge" },
      { value: "AMBIENT_GLOW", label: "Ambient glow" },
      { value: "ADAPTIVE_ART", label: "Adaptive artwork" },
      { value: "FROSTED_WALLPAPER", label: "Frosted wallpaper" },
      { value: "ADAPTIVE_FROSTED", label: "Adaptive frosted" },
    ],
  },
  {
    id: "aodAccentStyle", label: "AOD accent", group: "AOD", type: "select", default: "MONOCHROME",
    options: [
      { value: "MONOCHROME", label: "Monochrome white" },
      { value: "THEME", label: "Dominant artwork colour" },
    ],
  },
  {
    id: "aodContentPosition", label: "AOD content position", group: "AOD", type: "select", default: "CENTER",
    options: [
      { value: "TOP", label: "Top" },
      { value: "CENTER", label: "Center" },
      { value: "BOTTOM", label: "Bottom" },
    ],
  },
  {
    id: "aodTextAlignment", label: "AOD text alignment", group: "AOD", type: "select", default: "CENTER",
    options: [
      { value: "START", label: "Start" },
      { value: "CENTER", label: "Center" },
      { value: "END", label: "End" },
    ],
  },
  {
    id: "aodControlStyle", label: "AOD control style", group: "AOD", type: "select", default: "FILLED",
    options: [
      { value: "FILLED", label: "Filled" },
      { value: "TONAL", label: "Tonal" },
      { value: "MINIMAL", label: "Minimal" },
    ],
  },
  {
    id: "aodClockStyle", label: "AOD clock style", group: "AOD", type: "select", default: "BOLD_DIGITAL",
    options: [
      { value: "BOLD_DIGITAL", label: "Bold digital" },
      { value: "MINIMAL", label: "Minimal" },
      { value: "ELEGANT_THIN", label: "Elegant thin" },
      { value: "PIXEL_STACKED", label: "Pixel stacked" },
    ],
  },
  { id: "aodControlSize", label: "AOD control size", group: "AOD", type: "range", default: 64, min: 52, max: 84, step: 1, unit: "px" },
  {
    id: "aodUnlockMethod", label: "AOD unlock method", group: "AOD", type: "select", default: "SLIDE",
    options: [
      { value: "SLIDE", label: "Slide up" },
      { value: "HOLD", label: "Hold" },
    ],
  },
  { id: "aodVerticalSpacing", label: "AOD vertical spacing", group: "AOD", type: "range", default: 20, min: 8, max: 36, step: 1, unit: "px" },
  { id: "aodHorizontalPadding", label: "AOD horizontal padding", group: "AOD", type: "range", default: 40, min: 16, max: 72, step: 1, unit: "px" },
  { id: "aodAmbientIntensity", label: "AOD ambient intensity", group: "AOD", type: "range", default: 0.18, min: 0, max: 1, step: 0.02 },
  { id: "aodTitleMaxLines", label: "AOD title max lines", group: "AOD", type: "range", default: 1, min: 1, max: 3, step: 1 },
];

export const ARCHIVETUNE_DEFAULT_CUSTOMIZATIONS = Object.fromEntries(
  ARCHIVETUNE_CUSTOMIZATIONS.map((option) => [option.id, option.default]),
) as ArchiveTuneCustomizationState;

export const ARCHIVETUNE_SURFACE: PlayerSurfaceDef = {
  id: "archivetune",
  name: "ArchiveTune",
  sourceRepo: "https://github.com/rukamori/ArchiveTune",
  sourcePath:
    "app/src/main/kotlin/moe/rukamori/archivetune/ui/player (Player.kt, PlayerComponents.kt, V11PlayerContent.kt, AodPlayerScreen.kt, LyricsScreen.kt, LandscapePlayerLayout.kt, immersive/ImmersivePlayerScreen.kt) + ui/component/Lyrics.kt, LyricsV2.kt, LyricsEnhanced.kt + constants/PreferenceKeys.kt",
  attribution: "ArchiveTune player (rukamori/ArchiveTune, GPL-3.0) — designs V1–V11, AOD and lyrics surfaces ported 1:1.",
  license: "GPL-3.0",
  description:
    "Eleven ArchiveTune player designs (V1–V6 classic cards, V7 immersive, V8 centered media, V9 squircle showcase, V10 editorial die-cut, V11 HCT palette stage), eight background styles, five slider styles, full-screen V2/Enhanced lyrics with six animation styles, always-on display and a queue drawer; portrait, landscape and desktop layouts.",
  supportedModes: ["portrait", "landscape", "desktop", "aod"],
  supportedThemes: [
    "DARK", "LIGHT", "SYSTEM",
    "designStyle:V1", "designStyle:V2", "designStyle:V3", "designStyle:V4", "designStyle:V5",
    "designStyle:V6", "designStyle:V7", "designStyle:V8", "designStyle:V9", "designStyle:V10", "designStyle:V11",
    "backgroundStyle:DEFAULT", "backgroundStyle:BLUR", "backgroundStyle:GRADIENT", "backgroundStyle:COLORING",
    "backgroundStyle:BLUR_GRADIENT", "backgroundStyle:GLOW", "backgroundStyle:GLOW_ANIMATED", "backgroundStyle:CUSTOM",
    "buttonsStyle:DEFAULT", "buttonsStyle:SECONDARY",
    "sliderStyle:Standard", "sliderStyle:Wavy", "sliderStyle:Thick", "sliderStyle:Circular", "sliderStyle:Simple",
    "lyricsMode:V2", "lyricsMode:ENHANCED",
    "lyricsAnimationStyle:NONE", "lyricsAnimationStyle:FADE", "lyricsAnimationStyle:GLOW", "lyricsAnimationStyle:SLIDE",
    "lyricsAnimationStyle:KARAOKE", "lyricsAnimationStyle:APPLE",
    "lyricsBackgroundStyle:DEFAULT", "lyricsBackgroundStyle:FOLLOW_THEME", "lyricsBackgroundStyle:COLORING", "lyricsBackgroundStyle:CUSTOM",
    "aodBackgroundStyle:PURE_BLACK", "aodBackgroundStyle:SOFT_RADIAL", "aodBackgroundStyle:TONAL_EDGE",
    "aodBackgroundStyle:AMBIENT_GLOW", "aodBackgroundStyle:ADAPTIVE_ART", "aodBackgroundStyle:FROSTED_WALLPAPER",
    "aodBackgroundStyle:ADAPTIVE_FROSTED",
    "aodClockStyle:BOLD_DIGITAL", "aodClockStyle:MINIMAL", "aodClockStyle:ELEGANT_THIN", "aodClockStyle:PIXEL_STACKED",
  ],
  customizations: ARCHIVETUNE_CUSTOMIZATIONS,
  defaultCustomizations: ARCHIVETUNE_DEFAULT_CUSTOMIZATIONS,
  component: ArchiveTunePlayer,
};

export { ArchiveTunePlayer };
export default ARCHIVETUNE_SURFACE;
