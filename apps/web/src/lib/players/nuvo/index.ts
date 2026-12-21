// Nuvo player surface definition for Divine.
// Source: https://github.com/Ziuziuk-Denys/Nuvo (local read-only reference /home/vd/projects/Nuvo)
// Ported: src/ui/karaoke/{Karaoke.tsx,Karaoke.module.css,LyricsPane.tsx,LyricsPane.module.css,
//         layout.ts,look.json,lyricsTheme.ts,highlightMode.ts,controlsMode.ts,nowMark.ts,useRest.ts,
//         MadeLyrics.tsx}, src/data/look/{presets.ts,presetTokens.json,lookStore.ts,apply.ts},
//         src/lyrics/{types.ts,parse.ts,tapSync.ts}, src/ui/visual/{settings.ts,choice/LookChoice.tsx,
//         choice/LookChoice.module.css}, src/ui/screens/lyrics/{TimingStage.tsx,TimingStage.module.css},
//         src/data/profiles/profilesStore.ts, src/ui/shell/profiles/{ProfilePicker.tsx,Mosaic.tsx},
//         src/visual/template/templates/index.ts, src/i18n/locales/en.json, README.md
// Attribution: Nuvo by Denys Ziuziuk (https://github.com/Ziuziuk-Denys/Nuvo, https://nuvo.quest).
// License: AGPL-3.0-or-later, including Nuvo's NOTICE author-credit term.
// Scene exports ("Songs you can watch") must keep the "Made with Nuvo" credit.

import type { Component } from "svelte";
import NuvoPlayer from "./NuvoPlayer.svelte";
import NuvoSettings from "./NuvoSettings.svelte";
import NuvoBackdrop from "./NuvoBackdrop.svelte";
import NuvoBar from "./NuvoBar.svelte";
import NuvoIcon from "./NuvoIcon.svelte";
import {
  PRESET_IDS,
  PRESET_TOKENS,
  PRESETS,
  LOOK_DEFAULTS,
  LOOK_KEY,
  LEGACY_LOOK_KEY,
  LOOK_VERSION,
  MAX_WALLPAPER_BLUR,
  MAX_WALLPAPER_DIM,
  HIGHLIGHT_MODES,
  HIGHLIGHT_MODE_TEXT,
  CONTROLS_MODES,
  VISUAL_KEY,
  VISUAL_DEFAULTS,
  VISUAL_TEMPLATES,
  VISUAL_SCENE_IDS,
  VISUAL_SCENES,
  VISUAL_PARTS,
  REST_AFTER_MS,
  FIRST_VIEW_MS,
  HELD_CHECK_MS,
  HOLDS_SELECTOR,
} from "./themes.ts";
import type {
  PresetId,
  PresetMode,
  ThemeChoice,
  WallpaperFit,
  PlayerControls,
  Navigation,
  HighlightMode,
  ControlsMode,
  LookFields,
  VisualSettings,
  SceneSelection,
} from "./themes.ts";
import {
  LAST_LINE_MS,
  MAX_LINES,
  MAX_LINE_CHARS,
  NUVO_NARROW,
  NUVO_WIDE,
  NUVO_LAYOUT_METRICS,
  COVER_GROWTH,
  SEEK_STEP_MS,
  VOLUME_STEP,
  DEFAULT_VOLUME_LEVEL,
  COVER_LEVEL_PER_PIXEL,
  COVER_PIXELS_PER_LINE,
  along,
  lyricsVarsFor,
  lyricsTheme,
  parseLrc,
  parseTtml,
  parseLyricsText,
  detectFormat,
  normalizeLines,
  resolveLyrics,
  highlightAt,
  markSingingLines,
  formatStamp,
  formatTime,
  toLrcFromLines,
  toTtmlFromLines,
} from "./lyrics.ts";
import type { NuvoLayoutMetrics, ParsedLyrics, ResolvedLyrics, HighlightMode as LyricsHighlightMode, WordHighlight, ActiveHighlight } from "./lyrics.ts";
import type {
  NuvoRepeatMode,
  NuvoTrack,
  NuvoWord,
  NuvoLyricLine,
  NuvoLyricsInput,
  NuvoPlayerProps,
  NuvoLayoutBox,
  NuvoLyricsLayout,
  NuvoLayout,
  NuvoSettingsProps,
  NuvoProfileSettings,
  NuvoProfileEntry,
  NuvoProfilesSettings,
  NuvoWatchTrack,
} from "./types.ts";
import {
  NUVO_EXTRAS_METADATA,
  NUVO_EXTRA_ATTRIBUTION,
  SwitchableProfiles,
  LyricsMaker,
  SongsYouCanWatch,
  helpers as nuvoExtraHelpers,
} from "./extras/index.ts";
import type { NuvoExtraId } from "./extras/index.ts";

export type NuvoCustomizationValue = string | number | boolean | null;

export interface NuvoCustomizationOption {
  id: string;
  label: string;
  group: "Appearance" | "Look" | "Background" | "Lyrics" | "Scene" | "Extras";
  type: "toggle" | "select" | "range" | "color" | "image" | "action";
  default: NuvoCustomizationValue;
  options?: { value: string; label: string }[];
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  description?: string;
}

const PRESET_OPTIONS = PRESET_IDS.map((id) => ({
  value: id,
  label: PRESETS.find((preset) => preset.id === id)?.name ?? id,
}));

export const NUVO_ATTRIBUTION =
  "Nuvo by Denys Ziuziuk · https://github.com/Ziuziuk-Denys/Nuvo · AGPL-3.0-or-later. Scene clips keep the “Made with Nuvo” credit.";

export const NUVO_CUSTOMIZATIONS: NuvoCustomizationOption[] = [
  {
    id: "preset",
    label: "Look preset",
    group: "Appearance",
    type: "select",
    default: LOOK_DEFAULTS.preset,
    options: PRESET_OPTIONS,
    description: "9 looks: Nuvo, Ink, Frost, Moss, Matcha, Amber, Dusk, Blossom, Velvet (each light and dark).",
  },
  {
    id: "mode",
    label: "Light or dark",
    group: "Appearance",
    type: "select",
    default: "dark",
    options: [
      { value: "light", label: "Light" },
      { value: "dark", label: "Dark" },
    ],
    description: "Each preset ships light and dark token tables (presetTokens.json).",
  },
  { id: "coverGlow", label: "Cover glow", group: "Look", type: "toggle", default: LOOK_DEFAULTS.coverGlow, description: "Blurred cover art glows and drifts behind the player." },
  { id: "accentFromCover", label: "Accent from cover", group: "Look", type: "toggle", default: LOOK_DEFAULTS.accentFromCover, description: "Tints the accent from the current cover artwork." },
  { id: "backgroundImage", label: "Background image or video", group: "Background", type: "image", default: LOOK_DEFAULTS.backgroundImage, description: "Stored locally as a data URL or an https URL; plays behind the scene." },
  { id: "backgroundBlur", label: "Background blur", group: "Background", type: "range", default: LOOK_DEFAULTS.backgroundBlur, min: 0, max: MAX_WALLPAPER_BLUR, step: 1, unit: "px" },
  { id: "backgroundDim", label: "Background dim", group: "Background", type: "range", default: LOOK_DEFAULTS.backgroundDim, min: 0, max: MAX_WALLPAPER_DIM, step: 1, unit: "%" },
  {
    id: "backgroundFit",
    label: "Background fit",
    group: "Background",
    type: "select",
    default: LOOK_DEFAULTS.backgroundFit,
    options: [
      { value: "cover", label: "Cover" },
      { value: "contain", label: "Contain" },
    ],
  },
  {
    id: "highlightMode",
    label: "Highlight",
    group: "Lyrics",
    type: "select",
    default: "fill",
    options: HIGHLIGHT_MODES.map((mode) => ({ value: mode, label: HIGHLIGHT_MODE_TEXT[mode].label })),
    description: HIGHLIGHT_MODES.map((mode) => `${HIGHLIGHT_MODE_TEXT[mode].label}: ${HIGHLIGHT_MODE_TEXT[mode].hint}`).join(" · "),
  },
  {
    id: "controlsMode",
    label: "Controls",
    group: "Lyrics",
    type: "select",
    default: "fade",
    options: [
      { value: "fade", label: "Fade when idle (3s rest, 6s first view)" },
      { value: "always", label: "Always visible" },
    ],
  },
  { id: "lyricsScale", label: "Lyrics size", group: "Lyrics", type: "range", default: 1, min: 0.75, max: 1.5, step: 0.05, unit: "×" },
  {
    id: "scene",
    label: "Show the scene",
    group: "Scene",
    type: "toggle",
    default: VISUAL_DEFAULTS.stage,
    description: "Switches karaoke lines for the visual Scene stage; the gallery button toggles it any time.",
  },
  {
    id: "visualTemplate",
    label: "Scene template",
    group: "Scene",
    type: "select",
    default: VISUAL_DEFAULTS.template,
    options: VISUAL_TEMPLATES.map((template) => ({
      value: template,
      label: template === "random" ? "Random per song" : template[0].toUpperCase() + template.slice(1),
    })),
  },
  {
    id: "sceneList",
    label: "Ready scenes",
    group: "Scene",
    type: "select",
    default: VISUAL_SCENE_IDS[0],
    options: VISUAL_SCENE_IDS.map((id) => ({ value: id, label: id })),
    description: "14 ready scenes from src/visual/template/templates/index.ts; also pickable in Songs You Can Watch.",
  },
  { id: "profiles", label: "Switch profile", group: "Extras", type: "action", default: false, description: "Up to 8 profiles with cover mosaics and per-profile settings (SwitchableProfiles.svelte)." },
  { id: "lyricsMaker", label: "Lyrics maker", group: "Extras", type: "action", default: false, description: "Write/paste/import lyrics and tap word-by-word or line timing; export LRC/TTML (LyricsMaker.svelte)." },
  { id: "songsYouCanWatch", label: "Songs you can watch", group: "Extras", type: "action", default: false, description: "Choose one of 14 scenes, 9:16/1:1/16:9 and 1080p/4K, then watch with the mini player (SongsYouCanWatch.svelte)." },
];

export const NUVO_DEFAULT_CUSTOMIZATIONS: Record<string, NuvoCustomizationValue> = Object.fromEntries(
  NUVO_CUSTOMIZATIONS.map((option) => [option.id, option.default]),
);

export interface NuvoExtraSurfaceRef {
  id: NuvoExtraId;
  name: string;
  component: Component<any>;
  sourcePaths: string[];
  description: string;
  props: string[];
}

export const NUVO_EXTRA_COMPONENTS: NuvoExtraSurfaceRef[] = [
  {
    id: "profiles",
    name: "Switchable Profiles",
    component: SwitchableProfiles,
    sourcePaths: NUVO_EXTRAS_METADATA[0].sourcePaths as unknown as string[],
    description: NUVO_EXTRAS_METADATA[0].description,
    props: NUVO_EXTRAS_METADATA[0].props as unknown as string[],
  },
  {
    id: "lyrics-maker",
    name: "Lyrics Maker",
    component: LyricsMaker,
    sourcePaths: NUVO_EXTRAS_METADATA[1].sourcePaths as unknown as string[],
    description: NUVO_EXTRAS_METADATA[1].description,
    props: NUVO_EXTRAS_METADATA[1].props as unknown as string[],
  },
  {
    id: "songs-you-can-watch",
    name: "Songs You Can Watch",
    component: SongsYouCanWatch,
    sourcePaths: NUVO_EXTRAS_METADATA[2].sourcePaths as unknown as string[],
    description: NUVO_EXTRAS_METADATA[2].description,
    props: NUVO_EXTRAS_METADATA[2].props as unknown as string[],
  },
];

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
  customizations: NuvoCustomizationOption[];
  defaultCustomizations: Record<string, NuvoCustomizationValue>;
  component: Component<any>;
  extras?: NuvoExtraSurfaceRef[];
}

export const NUVO_SURFACE: PlayerSurfaceDef = {
  id: "nuvo",
  name: "Nuvo",
  sourceRepo: "https://github.com/Ziuziuk-Denys/Nuvo",
  sourcePath:
    "src/ui/karaoke/{Karaoke.tsx,Karaoke.module.css,LyricsPane.tsx,LyricsPane.module.css,layout.ts,look.json,lyricsTheme.ts,highlightMode.ts,controlsMode.ts,nowMark.ts,useRest.ts,MadeLyrics.tsx} + src/data/look/* + src/lyrics/* + src/ui/visual/* + src/ui/shell/profiles/* + src/ui/screens/lyrics/*",
  attribution: NUVO_ATTRIBUTION,
  license: "AGPL-3.0-or-later (with NOTICE author-credit term; keep “Made with Nuvo” on Scene exports)",
  description:
    "Nuvo karaoke player surface: 9 light/dark presets with exact --n-* token tables, measured 1100/1200 px two-column layout with cover/title/artist/seek/transport/volume, line/word/fill/step lyric highlights (NowMark-equivalent), LRC/plain/enhanced-LRC/TTML parsing, offset pill, versions, romanized lines, controls auto-rest (3s/6s), first-run Scene vs Karaoke choice, Scene stage with cover-glow backdrop, and three bundled extras — Switchable Profiles, Lyrics Maker (tap-sync + LRC/TTML export) and Songs You Can Watch (14 scene looks, 9:16/1:1/16:9, 1080p/4K previews, mini player/queue). Desktop/landscape two-column and mobile portrait stacked layouts.",
  supportedModes: ["portrait", "landscape", "desktop", "karaoke", "scene", "stage", "9:16", "1:1", "16:9"],
  supportedThemes: [
    ...PRESET_IDS.flatMap((id: PresetId) => [`preset:${id}:light`, `preset:${id}:dark`]).filter((key) => {
      const [, id, mode] = key.split(":") as [string, PresetId, PresetMode];
      return PRESET_TOKENS[id].modes.includes(mode);
    }),
    "mode:light",
    "mode:dark",
    "highlight:line",
    "highlight:word",
    "highlight:fill",
    "highlight:step",
    "controls:fade",
    "controls:always",
    ...VISUAL_SCENES.map((_, index) => `scene:${VISUAL_SCENE_IDS[index]}`),
  ],
  customizations: NUVO_CUSTOMIZATIONS,
  defaultCustomizations: NUVO_DEFAULT_CUSTOMIZATIONS,
  component: NuvoPlayer,
  extras: NUVO_EXTRA_COMPONENTS,
};

export {
  NuvoPlayer,
  NuvoSettings,
  NuvoBackdrop,
  NuvoBar,
  NuvoIcon,
  SwitchableProfiles,
  LyricsMaker,
  SongsYouCanWatch,
  nuvoExtraHelpers,
  PRESET_IDS,
  PRESET_TOKENS,
  PRESETS,
  LOOK_DEFAULTS,
  LOOK_KEY,
  LEGACY_LOOK_KEY,
  LOOK_VERSION,
  MAX_WALLPAPER_BLUR,
  MAX_WALLPAPER_DIM,
  HIGHLIGHT_MODES,
  HIGHLIGHT_MODE_TEXT,
  CONTROLS_MODES,
  VISUAL_KEY,
  VISUAL_DEFAULTS,
  VISUAL_TEMPLATES,
  VISUAL_SCENE_IDS,
  VISUAL_SCENES,
  VISUAL_PARTS,
  REST_AFTER_MS,
  FIRST_VIEW_MS,
  HELD_CHECK_MS,
  HOLDS_SELECTOR,
  LAST_LINE_MS,
  MAX_LINES,
  MAX_LINE_CHARS,
  NUVO_NARROW,
  NUVO_WIDE,
  NUVO_LAYOUT_METRICS,
  COVER_GROWTH,
  SEEK_STEP_MS,
  VOLUME_STEP,
  DEFAULT_VOLUME_LEVEL,
  COVER_LEVEL_PER_PIXEL,
  COVER_PIXELS_PER_LINE,
  along,
  lyricsVarsFor,
  lyricsTheme,
  parseLrc,
  parseTtml,
  parseLyricsText,
  detectFormat,
  normalizeLines,
  resolveLyrics,
  highlightAt,
  markSingingLines,
  formatStamp,
  formatTime,
  toLrcFromLines,
  toTtmlFromLines,
  NUVO_EXTRA_ATTRIBUTION,
  NUVO_EXTRAS_METADATA,
};

export type {
  PresetId,
  PresetMode,
  ThemeChoice,
  WallpaperFit,
  PlayerControls,
  Navigation,
  HighlightMode,
  ControlsMode,
  LookFields,
  VisualSettings,
  SceneSelection,
  NuvoLayoutMetrics,
  ParsedLyrics,
  ResolvedLyrics,
  LyricsHighlightMode,
  WordHighlight,
  ActiveHighlight,
  NuvoRepeatMode,
  NuvoTrack,
  NuvoWord,
  NuvoLyricLine,
  NuvoLyricsInput,
  NuvoPlayerProps,
  NuvoLayoutBox,
  NuvoLyricsLayout,
  NuvoLayout,
  NuvoSettingsProps,
  NuvoProfileSettings,
  NuvoProfileEntry,
  NuvoProfilesSettings,
  NuvoWatchTrack,
  NuvoExtraId,
};

export default NUVO_SURFACE;
