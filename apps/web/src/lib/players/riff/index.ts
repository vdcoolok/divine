// Riff player surface definition for Divine.
// Source: https://github.com/rootscripts/riff (local reference /home/vd/projects/riff)
// Ported: src/renderer/defaults.json, modules/theme.js, modules/ui.js, modules/lyrics.js,
//         modules/visualizer.js, index.html, styles.css, assets/*.svg
// Attribution: Riff by rootscripts (github.com/rootscripts/riff).
// License note: Riff's README badge says MIT while its License section says AGPL 3.0;
//               Nuvo's README credits Riff as MIT. See NOTES.md.

import type { Component } from "svelte";
import RiffPlayer from "./RiffPlayer.svelte";
import RiffLyrics from "./RiffLyrics.svelte";
import RiffVisualizer from "./RiffVisualizer.svelte";
import RiffSettings from "./RiffSettings.svelte";
import {
  RIFF_ACCENTS,
  RIFF_ADVANCED_SETTINGS,
  RIFF_APP_ICONS,
  RIFF_DEFAULTS,
  RIFF_EASINGS,
  RIFF_FONTS,
  RIFF_PALETTE_STYLES,
  loadRiffCustomThemes,
  loadRiffSettings,
  saveRiffCustomThemes,
  saveRiffSettings,
  buildRiffThemeVars,
  riffIconRows,
} from "./themes.ts";
import type {
  RiffCustomThemeEntry,
  RiffFont,
  RiffLyricsEase,
  RiffLyricsMode,
  RiffLyricsWordStyle,
  RiffPaletteStyle,
  RiffSettings,
  RiffThemeMode,
  RiffVizStyle,
} from "./themes.ts";
import type {
  RiffLyricsInput,
  RiffLyricViewProps,
  RiffTrack,
  RiffPlayerProps,
  RiffVisualizerProps,
  RiffWord,
  RiffLyricLine,
} from "./types.ts";

export type RiffCustomizationValue = string | number | boolean;

export interface RiffCustomizationOption {
  id: string;
  label: string;
  group: "Appearance" | "Palette" | "Icon" | "Typography" | "Lyrics" | "Visualizer" | "Advanced" | "Themes";
  type: "toggle" | "select" | "range" | "color" | "text";
  default: RiffCustomizationValue;
  options?: { value: string; label: string }[];
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  description?: string;
}

export const RIFF_CUSTOMIZATIONS: RiffCustomizationOption[] = [
  {
    id: "themeMode",
    label: "Theme mode",
    group: "Appearance",
    type: "select",
    default: RIFF_DEFAULTS.themeMode,
    options: [
      { value: "light", label: "Light" },
      { value: "dark", label: "Dark" },
      { value: "auto", label: "Auto (album)" },
    ],
    description: "Auto derives a light/dark mode and accent from the cover artwork.",
  },
  {
    id: "paletteStyle",
    label: "Palette style",
    group: "Palette",
    type: "select",
    default: RIFF_DEFAULTS.paletteStyle,
    options: Object.entries(RIFF_PALETTE_STYLES).map(([value, spec]) => ({ value, label: spec.label })),
  },
  {
    id: "accent",
    label: "Accent colour",
    group: "Palette",
    type: "color",
    default: RIFF_DEFAULTS.accent,
    options: RIFF_ACCENTS.map((a) => ({ value: a.color, label: a.name })),
    description: "Swatches (Purple, Blue, Teal, Green, Amber, Red, Pink) plus custom hex via the colour input.",
  },
  { id: "intensity", label: "Theme intensity", group: "Palette", type: "range", default: RIFF_DEFAULTS.intensity, min: 0, max: 100, step: 1, unit: "%", description: "Below 8% switches to the monochrome palette." },
  { id: "brightness", label: "Theme brightness", group: "Palette", type: "range", default: RIFF_DEFAULTS.brightness, min: 0, max: 100, step: 1, unit: "%" },
  { id: "monoBrightness", label: "Monochrome brightness", group: "Palette", type: "range", default: RIFF_DEFAULTS.monoBrightness, min: 10, max: 100, step: 1, unit: "%" },
  {
    id: "appIcon",
    label: "App icon",
    group: "Icon",
    type: "select",
    default: RIFF_DEFAULTS.appIcon,
    options: RIFF_APP_ICONS.map((i) => ({ value: i.id, label: i.label })),
    description: "21 shipped SVGs: 01 Default … 20 Halloween 2026 plus GTA 6.",
  },
  {
    id: "font",
    label: "Font",
    group: "Typography",
    type: "select",
    default: RIFF_DEFAULTS.font,
    options: Object.entries(RIFF_FONTS).map(([value, spec]) => ({ value, label: spec.label })),
  },
  { id: "fontWeight", label: "Font weight", group: "Typography", type: "range", default: RIFF_DEFAULTS.fontWeight, min: 200, max: 800, step: 100 },
  { id: "fontScale", label: "Font scale", group: "Typography", type: "range", default: RIFF_DEFAULTS.fontScale, min: 80, max: 150, step: 5, unit: "%" },
  { id: "cornerRadius", label: "Corner radius", group: "Typography", type: "range", default: RIFF_DEFAULTS.cornerRadius, min: 0, max: 28, step: 1, unit: "px" },
  {
    id: "lyricsMode",
    label: "Lyrics mode",
    group: "Lyrics",
    type: "select",
    default: RIFF_DEFAULTS.lyricsMode,
    options: [
      { value: "line", label: "Line" },
      { value: "word", label: "Word" },
    ],
  },
  {
    id: "lyricsWordStyle",
    label: "Word mode style",
    group: "Lyrics",
    type: "select",
    default: RIFF_DEFAULTS.lyricsWordStyle,
    options: [
      { value: "gradient", label: "Gradient" },
      { value: "words", label: "Words" },
    ],
  },
  {
    id: "lyricsEase",
    label: "Animation easing",
    group: "Lyrics",
    type: "select",
    default: RIFF_DEFAULTS.lyricsEase,
    options: RIFF_EASINGS.map((e) => ({ value: e.id, label: e.label })),
  },
  { id: "lyricsSpeed", label: "Animation speed", group: "Lyrics", type: "range", default: RIFF_DEFAULTS.lyricsSpeed, min: 0.5, max: 2.5, step: 0.1, unit: "x" },
  { id: "lyricsGradientTightness", label: "Gradient tightness", group: "Lyrics", type: "range", default: RIFF_DEFAULTS.lyricsGradientTightness, min: 2, max: 24, step: 2, unit: "%" },
  { id: "lyricsOffsetMs", label: "Lyrics timing offset", group: "Lyrics", type: "range", default: RIFF_DEFAULTS.lyricsOffsetMs, min: -5000, max: 5000, step: 50, unit: "ms" },
  {
    id: "vizStyle",
    label: "Visualizer style",
    group: "Visualizer",
    type: "select",
    default: RIFF_DEFAULTS.vizStyle,
    options: [
      { value: "bars", label: "Bars (Default)" },
      { value: "wave", label: "Wave" },
      { value: "swift", label: "Swift" },
    ],
  },
  { id: "vizSensitivity", label: "Visualizer sensitivity", group: "Visualizer", type: "range", default: RIFF_DEFAULTS.vizSensitivity, min: 10, max: 200, step: 5, unit: "%" },
  { id: "vizSmooth", label: "Visualizer smoothing", group: "Visualizer", type: "range", default: RIFF_DEFAULTS.vizSmooth, min: 0, max: 95, step: 5, unit: "%" },
  { id: "vizOpacity", label: "Visualizer opacity", group: "Visualizer", type: "range", default: RIFF_DEFAULTS.vizOpacity, min: 0, max: 100, step: 5, unit: "%" },
  { id: "vizConnected", label: "Connected wave", group: "Visualizer", type: "toggle", default: RIFF_DEFAULTS.vizConnected },
  {
    id: "npAlign",
    label: "Now Playing toolbar align",
    group: "Appearance",
    type: "select",
    default: RIFF_DEFAULTS.npAlign,
    options: [
      { value: "left", label: "Left" },
      { value: "center", label: "Center" },
    ],
  },
  { id: "uiAlpha", label: "UI surface alpha", group: "Advanced", type: "range", default: RIFF_DEFAULTS.uiAlpha, min: 0, max: 100, step: 1, unit: "%" },
  { id: "textAlpha", label: "Text alpha", group: "Advanced", type: "range", default: RIFF_DEFAULTS.textAlpha, min: 0, max: 100, step: 1, unit: "%" },
  ...Object.entries(RIFF_ADVANCED_SETTINGS).map(([key, spec]): RiffCustomizationOption => ({
    id: `adv.${key}`,
    label: spec.label,
    group: "Advanced",
    type: "toggle",
    default: spec.default,
    description: spec.hint,
  })),
  {
    id: "customThemeCss",
    label: "Custom CSS themes",
    group: "Themes",
    type: "text",
    default: "",
    description: "Import .css files up to 2 MB, enable/disable/remove; stored locally and scoped to the player.",
  },
];

export const RIFF_DEFAULT_CUSTOMIZATIONS: Record<string, RiffCustomizationValue> = Object.fromEntries(
  RIFF_CUSTOMIZATIONS.map((o) => [o.id, o.default]),
);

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
  customizations: RiffCustomizationOption[];
  component: Component<any>;
}

export const RIFF_SURFACE: PlayerSurfaceDef = {
  id: "riff",
  name: "Riff",
  sourceRepo: "https://github.com/rootscripts/riff",
  sourcePath:
    "src/renderer/{defaults.json,index.html,styles.css,modules/theme.js,modules/lyrics.js,modules/visualizer.js,modules/ui.js} + assets/*.svg",
  attribution:
    "Riff — ported 1:1 from rootscripts/riff (https://github.com/rootscripts/riff). Upstream license: README badge says MIT, License section says AGPL 3.0; Nuvo credits Riff as MIT. See NOTES.md.",
  license: "MIT / AGPL-3.0 (upstream README conflict — see NOTES.md)",
  description:
    "Riff music player surface: Material-3 album-art theme engine (light/dark/auto, 5 palette styles, 7 accents + custom, intensity, brightness, mono brightness, glass/mesh/cover backgrounds), 21 app icons, 4 fonts with weight/scale/radius, full lyrics panel (line/word modes, gradient/words styling, 7 easings, speed, gradient tightness, offset, autoscroll), 3 visualizers (bars/wave/swift) with sensitivity/smoothing/opacity/connected wave, seek scrubber with wavy progress/knob, queue drawer, compact bottom playbar, and fullscreen TV karaoke with its own customization drawer. Desktop two-pane layout and mobile portrait sheet.",
  supportedModes: ["portrait", "landscape", "desktop", "tv-karaoke"],
  supportedThemes: [
    "themeMode:light",
    "themeMode:dark",
    "themeMode:auto",
    "paletteStyle:classic",
    "paletteStyle:tonal-spot",
    "paletteStyle:expressive",
    "paletteStyle:vibrant",
    "paletteStyle:neutral",
    "monochrome (intensity < 8)",
    "accent:#B69DF8",
    "accent:#7AA7FF",
    "accent:#56C5C5",
    "accent:#6DD58C",
    "accent:#F5B83D",
    "accent:#F28B82",
    "accent:#F48FB1",
    "accent:custom",
    "font:google",
    "font:sf",
    "font:system",
    "font:inter",
    "vizStyle:bars",
    "vizStyle:wave",
    "vizStyle:swift",
    "custom CSS themes (up to 2 MB)",
  ],
  customizations: RIFF_CUSTOMIZATIONS,
  component: RiffPlayer,
};

export {
  RiffPlayer,
  RiffLyrics,
  RiffVisualizer,
  RiffSettings,
  RIFF_ACCENTS,
  RIFF_ADVANCED_SETTINGS,
  RIFF_APP_ICONS,
  RIFF_DEFAULTS,
  RIFF_EASINGS,
  RIFF_FONTS,
  RIFF_PALETTE_STYLES,
  buildRiffThemeVars,
  loadRiffCustomThemes,
  loadRiffSettings,
  riffIconRows,
  saveRiffCustomThemes,
  saveRiffSettings,
};
export type {
  RiffCustomThemeEntry,
  RiffFont,
  RiffLyricsEase,
  RiffLyricsMode,
  RiffLyricsWordStyle,
  RiffPaletteStyle,
  RiffSettings,
  RiffThemeMode,
  RiffVizStyle,
  RiffLyricsInput,
  RiffLyricViewProps,
  RiffTrack,
  RiffPlayerProps,
  RiffVisualizerProps,
  RiffWord,
  RiffLyricLine,
};
export default RIFF_SURFACE;
