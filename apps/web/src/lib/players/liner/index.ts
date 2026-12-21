import type { Component } from "svelte";
import "./styles.css";
import LinerPlayer from "./LinerPlayer.svelte";
import LinerOverlay from "./LinerOverlay.svelte";
import LinerMiniPlayer from "./LinerMiniPlayer.svelte";
import LinerSettings from "./LinerSettings.svelte";
import {
  DEFAULT_LINER_OPTIONS,
  DEFAULT_OVERLAY_SETTINGS,
  LINER_ATTRIBUTION,
  type LinerOptions,
} from "./types.ts";
import { ACCENT_COLORS } from "./themes.ts";

export const LINER_SURFACE = {
  id: "liner",
  name: "LINER",
  description:
    "Desktop LINER fullscreen player ported 1:1: Kawarp backdrop, clipped frame glass, glass notches, canvas lyrics with edge fog, transport and compact overlay tray, plus a stacked mobile layout.",
  sourceRepo: "https://github.com/tryliner/desktop",
  sourcePath: "/home/vd/projects/desktop",
  license: "Source-available (tryliner/desktop)",
  attribution: LINER_ATTRIBUTION,
  supportedModes: ["desktop", "landscape", "portrait", "mobile"],
  supportedThemes: [
    "Fullscreen always-dark",
    "System",
    "Light",
    "Dark",
    ...ACCENT_COLORS.map((color) => `Accent ${color}`),
  ],
  customizations: [
    { id: "theme", label: "Theme", type: "select", default: DEFAULT_LINER_OPTIONS.theme, options: [
      { value: "system", label: "System" },
      { value: "light", label: "Light" },
      { value: "dark", label: "Dark" },
    ]},
    { id: "accent", label: "Accent", type: "color", default: DEFAULT_LINER_OPTIONS.accent },
    { id: "miniPlayerStyle", label: "Mini player style", type: "select", default: DEFAULT_LINER_OPTIONS.miniPlayerStyle, options: [
      { value: "default", label: "Default" },
      { value: "rounded", label: "Rounded" },
    ]},
    { id: "popupMorph", label: "Popup morph", type: "boolean", default: DEFAULT_LINER_OPTIONS.popupMorph },
    { id: "rememberWindowBounds", label: "Remember window bounds", type: "boolean", default: DEFAULT_LINER_OPTIONS.rememberWindowBounds },
    { id: "sidebarShowCached", label: "Show cached in sidebar", type: "boolean", default: DEFAULT_LINER_OPTIONS.sidebarShowCached },
    { id: "sidebarShowLocal", label: "Show local in sidebar", type: "boolean", default: DEFAULT_LINER_OPTIONS.sidebarShowLocal },
    { id: "sidebarPinnedOnly", label: "Pinned sidebar items only", type: "boolean", default: DEFAULT_LINER_OPTIONS.sidebarPinnedOnly },
    { id: "locale", label: "Language", type: "select", default: DEFAULT_LINER_OPTIONS.locale, options: [
      { value: "en", label: "English" },
      { value: "ru", label: "Русский" },
      { value: "uk", label: "Українська" },
    ]},
    { id: "overlay.enabled", label: "Overlay player", type: "boolean", default: DEFAULT_OVERLAY_SETTINGS.enabled },
    { id: "overlay.position", label: "Overlay position", type: "select", default: DEFAULT_OVERLAY_SETTINGS.position, options: [
      { value: "top-left", label: "Top left" },
      { value: "top-center", label: "Top center" },
      { value: "top-right", label: "Top right" },
    ]},
    { id: "overlay.shortcut", label: "Overlay shortcut", type: "string", default: DEFAULT_OVERLAY_SETTINGS.shortcut },
    { id: "overlay.autoShowOnMinimize", label: "Overlay auto show on minimize", type: "boolean", default: DEFAULT_OVERLAY_SETTINGS.autoShowOnMinimize },
    { id: "overlay.alwaysOnTop", label: "Overlay always on top", type: "boolean", default: DEFAULT_OVERLAY_SETTINGS.alwaysOnTop },
    { id: "overlay.autoShowOnBlur", label: "Overlay auto show on blur", type: "boolean", default: DEFAULT_OVERLAY_SETTINGS.autoShowOnBlur },
    { id: "overlay.rememberPosition", label: "Overlay remember position", type: "boolean", default: DEFAULT_OVERLAY_SETTINGS.rememberPosition },
    { id: "overlay.showLyrics", label: "Overlay lyrics tray", type: "boolean", default: DEFAULT_OVERLAY_SETTINGS.showLyrics },
    { id: "overlay.openMainOnDoubleClick", label: "Overlay double click opens main", type: "boolean", default: DEFAULT_OVERLAY_SETTINGS.openMainOnDoubleClick },
    { id: "overlay.mascot", label: "Overlay pixel mascot", type: "boolean", default: DEFAULT_OVERLAY_SETTINGS.mascot },
    { id: "overlay.mascotUnlocked", label: "Unlock pixel mascot", type: "boolean", default: DEFAULT_OVERLAY_SETTINGS.mascotUnlocked },
    { id: "lyricsFog", label: "Lyrics edge fog", type: "boolean", default: DEFAULT_LINER_OPTIONS.lyricsFog },
    { id: "lyricsGlow", label: "Lyrics glow", type: "boolean", default: DEFAULT_LINER_OPTIONS.lyricsGlow },
    { id: "lyricsBackground", label: "Lyrics backdrop", type: "boolean", default: DEFAULT_LINER_OPTIONS.lyricsBackground },
    { id: "lyricsOffsetMs", label: "Lyrics offset (ms)", type: "number", default: DEFAULT_LINER_OPTIONS.lyricsOffsetMs, min: -10000, max: 10000, step: 50, unit: "ms" },
  ],
  defaults: DEFAULT_LINER_OPTIONS,
  component: LinerPlayer as Component<any>,
} as const;

export { LinerPlayer, LinerOverlay, LinerMiniPlayer, LinerSettings };
export * from "./types.ts";
export * from "./lyrics.ts";
export * from "./themes.ts";
