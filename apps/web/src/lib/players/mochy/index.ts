// Mochy player surface definition for Divine.
// Source: https://github.com/realidkroo/Mochy-Music
// Ported: Android/Compose player styles, options, lyrics, iPod/Bedside/Video
//         modes and the Module skin studio into self-contained Svelte 5.
// Attribution: Mochy Music · github.com/realidkroo/Mochy-Music · GPL-3.0

import type { Component } from "svelte";
import type { PlayerSurfaceDefinition } from "../../playerSurfaces.ts";
import MochyPlayer from "./MochyPlayer.svelte";
import {
  DEFAULT_MOCHY_OPTIONS,
  DEFAULT_MOCHY_SKIN,
  MOCHY_ATTRIBUTION,
  PLAYER_STYLES,
  PLAYER_STYLE_META,
  normalizePlayerStyle,
} from "./types.ts";
import type {
  MochyOptions,
  MochyPlayerProps,
  MochyTrack,
  MochyLyricsInput,
  MochyLyricLine,
  MochyWord,
  PlayerStyle,
  PlayerCoverStyle,
  PlayerBackgroundStyle,
  PlayerBottomBarStyle,
  FlagshipTransportLayout,
  PlayerButtonsStyle,
  PlayerEndTimestamp,
  PlayerTextContent,
  DiscLabelContent,
  IpodTheme,
  IpodWheelColor,
  BedsideClockFace,
  BedsideNightTint,
  LockScreenStyle,
  LyricsMotionStyle,
  LyricsAnimationStyle,
  LyricsTextPosition,
  LyricsReadingScript,
  VideoModeReturnStyle,
  MochyModuleFlag,
  MochySkinBlockKind,
  MochySkinBlock,
  MochyModuleSkin,
  MochyModuleContext,
} from "./types.ts";
import {
  INK,
  INK_SOFT,
  CHIP,
  bedsideInk,
  ipodLook,
  loadMochyOptions,
  normalizeLyrics,
  rememberStyleTones,
  saveMochyOptions,
  stringHue,
  styleFrameTone,
} from "./themes.ts";
import type { BedsideInk, IpodLook, StyleTones } from "./themes.ts";

export const MOCHY_SURFACE: PlayerSurfaceDefinition = {
  id: "mochy",
  name: "Mochy",
  description:
    "Port of Mochy Music's Android player: 10 interchangeable player styles (Flagship, Turntable, Video, iPod, Poster, Timeline, Lyrics, Bedside, Bedside Tiles, Module), cover-gradient/solid/dark/Apple Music/ambient backgrounds, 8 cover/disc treatments, full lyrics engine (word/line sync, karaoke, romanization, translation, 10 animation styles, floating lyrics), iPod click wheel + Cover Flow, bedside clock/tiles, sideways video mode with panes, and the user-authored Module skin studio.",
  source: "https://github.com/realidkroo/Mochy-Music",
  sourceRepo: "https://github.com/realidkroo/Mochy-Music",
  sourcePath: "/home/vd/projects/Mochy-Music",
  license: "GPL-3.0",
  attribution: MOCHY_ATTRIBUTION,
  supportedModes: ["portrait", "landscape", "desktop", "mobile", "ipod", "bedside", "video", "module"],
  supportedThemes: [
    "FLAGSHIP",
    "TURNTABLE",
    "VIDEO",
    "IPOD",
    "POSTER",
    "TIMELINE",
    "LYRICS",
    "BEDSIDE",
    "BEDSIDE_TILES",
    "MODULE",
  ],
  customizations: [
    ...Object.entries(DEFAULT_MOCHY_OPTIONS)
      .filter(([id]) => id !== "moduleSkins" && id !== "romanize")
      .map(([id, value]) => ({
        id,
        label: id
          .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
          .replace(/^./, (char) => char.toUpperCase()),
        type:
          typeof value === "boolean"
            ? "toggle"
            : typeof value === "number"
              ? "range"
              : id === "playerStyle" ||
                  id === "activeModuleSkinId" ||
                  id === "lyricsReadingScript"
                ? "select"
                : "select",
        default: value,
      })),
    ...Object.keys(DEFAULT_MOCHY_OPTIONS.romanize).map((script) => ({
      id: `romanize.${script}`,
      label: `Romanize ${script[0].toUpperCase()}${script.slice(1)}`,
      group: "Lyrics",
      type: "toggle",
      default: false,
    })),
  ],
  defaults: DEFAULT_MOCHY_OPTIONS as unknown as Record<string, unknown>,
  component: MochyPlayer as Component<any>,
};

export default MOCHY_SURFACE;

export {
  MochyPlayer,
  DEFAULT_MOCHY_OPTIONS,
  DEFAULT_MOCHY_SKIN,
  MOCHY_ATTRIBUTION,
  PLAYER_STYLES,
  PLAYER_STYLE_META,
  normalizePlayerStyle,
  INK,
  INK_SOFT,
  CHIP,
  bedsideInk,
  ipodLook,
  loadMochyOptions,
  normalizeLyrics,
  rememberStyleTones,
  saveMochyOptions,
  stringHue,
  styleFrameTone,
};
export type {
  BedsideInk,
  IpodLook,
  StyleTones,
  MochyOptions,
  MochyPlayerProps,
  MochyTrack,
  MochyLyricsInput,
  MochyLyricLine,
  MochyWord,
  PlayerStyle,
  PlayerCoverStyle,
  PlayerBackgroundStyle,
  PlayerBottomBarStyle,
  FlagshipTransportLayout,
  PlayerButtonsStyle,
  PlayerEndTimestamp,
  PlayerTextContent,
  DiscLabelContent,
  IpodTheme,
  IpodWheelColor,
  BedsideClockFace,
  BedsideNightTint,
  LockScreenStyle,
  LyricsMotionStyle,
  LyricsAnimationStyle,
  LyricsTextPosition,
  LyricsReadingScript,
  VideoModeReturnStyle,
  MochyModuleFlag,
  MochySkinBlockKind,
  MochySkinBlock,
  MochyModuleSkin,
  MochyModuleContext,
};
