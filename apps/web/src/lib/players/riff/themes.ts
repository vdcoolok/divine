// Ported from Riff (src/renderer/defaults.json, modules/theme.js, modules/ui.js, index.html).
// MIT licensed, upstream: https://github.com/rootscripts/riff

export type RiffThemeMode = "light" | "dark" | "auto";
export type RiffPaletteStyle = "classic" | "tonal-spot" | "expressive" | "vibrant" | "neutral";
export type RiffLyricsMode = "line" | "word";
export type RiffLyricsWordStyle = "gradient" | "words";
export type RiffLyricsEase = "inout" | "quad" | "sine" | "out" | "outsine" | "expo" | "linear";
export type RiffVizStyle = "bars" | "wave" | "swift";
export type RiffFont = "google" | "sf" | "system" | "inter";

export interface RiffAppIcon {
  id: string;
  label: string;
  src: string;
}

export const RIFF_ACCENTS = [
  { name: "Purple", color: "#B69DF8" },
  { name: "Blue", color: "#7AA7FF" },
  { name: "Teal", color: "#56C5C5" },
  { name: "Green", color: "#6DD58C" },
  { name: "Amber", color: "#F5B83D" },
  { name: "Red", color: "#F28B82" },
  { name: "Pink", color: "#F48FB1" },
] as const;

export const RIFF_PALETTE_STYLES = {
  classic: { label: "Classic", secHueShift: 0, tertHueShift: 0, priSatScale: 1.0, surfSatScale: 1.0, contSatScale: 1.0 },
  "tonal-spot": { label: "Tonal spot", secHueShift: 0, tertHueShift: 60, priSatScale: 1.0, surfSatScale: 0.8, contSatScale: 0.9 },
  expressive: { label: "Expressive", secHueShift: 60, tertHueShift: 120, priSatScale: 1.25, surfSatScale: 1.5, contSatScale: 1.3 },
  vibrant: { label: "Vibrant", secHueShift: 0, tertHueShift: 60, priSatScale: 1.4, surfSatScale: 1.2, contSatScale: 1.4 },
  neutral: { label: "Neutral", secHueShift: 0, tertHueShift: 0, priSatScale: 0.35, surfSatScale: 0.2, contSatScale: 0.25 },
} as const satisfies Record<RiffPaletteStyle, { label: string; secHueShift: number; tertHueShift: number; priSatScale: number; surfSatScale: number; contSatScale: number }>;

export const RIFF_FONTS: Record<RiffFont, { label: string; stack: string }> = {
  google: { label: "Google Sans", stack: "'Google Sans', 'Google Sans Text', 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" },
  sf: { label: "SF Pro", stack: "-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'SF Pro Text', 'Segoe UI', Roboto, sans-serif" },
  system: { label: "System", stack: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif" },
  inter: { label: "Inter", stack: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" },
};

// src/renderer/modules/ui.js RIFF_APP_ICONS
export const RIFF_APP_ICONS: { id: string; label: string }[] = [
  { id: "01-default.svg", label: "Default" },
  { id: "02-editor.svg", label: "Editor" },
  { id: "03-orbit.svg", label: "Orbit" },
  { id: "04-vinyl.svg", label: "Vinyl" },
  { id: "05-hyperspace.svg", label: "Hyperspace" },
  { id: "06-cosmos.svg", label: "Cosmos" },
  { id: "07-aurora.svg", label: "Aurora" },
  { id: "08-sunset.svg", label: "Sunset" },
  { id: "09-amethyst.svg", label: "Amethyst" },
  { id: "10-y2k-disc.svg", label: "Y2K Disc" },
  { id: "11-cassette.svg", label: "Cassette" },
  { id: "12-invincible.svg", label: "Invincible" },
  { id: "13-blueprint.svg", label: "Blueprint" },
  { id: "14-galaxy.svg", label: "Galaxy" },
  { id: "15-opal.svg", label: "Opal" },
  { id: "16-chrome.svg", label: "Chrome" },
  { id: "17-eclipse.svg", label: "Eclipse" },
  { id: "18-nebula.svg", label: "Nebula" },
  { id: "19-horizon.svg", label: "Horizon" },
  { id: "20-halloween.svg", label: "Halloween 2026" },
  { id: "icon-gta.svg", label: "GTA 6" },
];

const ASSET_URLS: Record<string, string> = import.meta.glob("./assets/*.svg", {
  eager: true,
  query: "?url",
  import: "default",
}) as Record<string, string>;

function normalizeAssetKey(id: string): string {
  const base = id.split("/").pop() ?? id;
  return `./assets/${base}`;
}

export function riffIconRows(): RiffAppIcon[] {
  return RIFF_APP_ICONS.map((icon) => ({
    ...icon,
    src: ASSET_URLS[normalizeAssetKey(icon.id)] ?? "",
  }));
}

export const RIFF_EASINGS: { id: RiffLyricsEase; label: string; css: string }[] = [
  { id: "inout", label: "Ease in-out (Cubic)", css: "cubic-bezier(0.65, 0, 0.35, 1)" },
  { id: "quad", label: "Smooth (Quad)", css: "cubic-bezier(0.45, 0, 0.55, 1)" },
  { id: "sine", label: "Gentle (Sine)", css: "cubic-bezier(0.37, 0, 0.63, 1)" },
  { id: "out", label: "Ease out (Quart)", css: "cubic-bezier(0.25, 1, 0.5, 1)" },
  { id: "outsine", label: "Soft ease out", css: "cubic-bezier(0.39, 0.575, 0.565, 1)" },
  { id: "expo", label: "Snappy (Expo)", css: "cubic-bezier(0.16, 1, 0.3, 1)" },
  { id: "linear", label: "Linear", css: "linear" },
];

export const RIFF_ADVANCED_SETTINGS = {
  karaoke_words: { label: "Karaoke word highlighting", hint: "Highlight individual words in synchronized lyrics", default: true },
  lyrics_autoscroll: { label: "Lyrics autoscroll", hint: "Scroll the lyrics panel to the active line", default: true },
  reduce_motion: { label: "Reduce motion", hint: "Disable animated transitions and motion effects", default: false },
  intensity_bg: { label: "Apply intensity to background", hint: "Tint background and surface panels with the accent color and intensity", default: false },
  mesh_gradient: { label: "Mesh gradient background", hint: "Use a soft animated mesh behind the player", default: false },
  liquid_glass: { label: "Liquid glass", hint: "Use glass surfaces for panels and controls", default: false },
  cover_bg: { label: "Cover background", hint: "Tint the player backdrop from the cover", default: true },
  wavy_progress: { label: "Wavy progress bar", hint: "Render the playback progress as a wave", default: false },
  progress_bg: { label: "Progress track background", hint: "Show the progress track behind the fill", default: true },
  progress_knob: { label: "Progress knob", hint: "Show the progress thumb", default: false },
  play_btn_bg: { label: "Play button accent fill", hint: "Fill the main button of each screen with the accent color", default: false },
  highlight_buttons: { label: "Highlight buttons", hint: "Show hover highlight plates on icon buttons", default: true },
  compact_engine_btns: { label: "Compact player buttons", hint: "Use tighter spacing for transport controls", default: true },
} as const;

export type RiffAdvKey = keyof typeof RIFF_ADVANCED_SETTINGS;

export interface RiffSettings {
  themeMode: RiffThemeMode;
  accent: string;
  intensity: number;
  brightness: number;
  monoBrightness: number;
  paletteStyle: RiffPaletteStyle;
  appIcon: string;
  font: RiffFont;
  fontWeight: number;
  fontScale: number;
  cornerRadius: number;
  lyricsMode: RiffLyricsMode;
  lyricsWordStyle: RiffLyricsWordStyle;
  lyricsEase: RiffLyricsEase;
  lyricsSpeed: number;
  lyricsGradientTightness: number;
  lyricsOffsetMs: number;
  vizStyle: RiffVizStyle;
  vizSensitivity: number;
  vizSmooth: number;
  vizConnected: boolean;
  vizOpacity: number;
  npAlign: "left" | "center";
  uiAlpha: number;
  textAlpha: number;
  adv: Record<RiffAdvKey, boolean>;
  customThemeCss: string | null;
  customThemeName: string | null;
}

export const RIFF_DEFAULTS: RiffSettings = {
  themeMode: "dark",
  accent: "#5142d7",
  intensity: 0,
  brightness: 0,
  monoBrightness: 72,
  paletteStyle: "classic",
  appIcon: "01-default.svg",
  font: "sf",
  fontWeight: 300,
  fontScale: 115,
  cornerRadius: 8,
  lyricsMode: "word",
  lyricsWordStyle: "gradient",
  lyricsEase: "inout",
  lyricsSpeed: 0.5,
  lyricsGradientTightness: 2,
  lyricsOffsetMs: 0,
  vizStyle: "wave",
  vizSensitivity: 90,
  vizSmooth: 0,
  vizConnected: true,
  vizOpacity: 100,
  npAlign: "left",
  uiAlpha: 33,
  textAlpha: 100,
  adv: Object.fromEntries(
    Object.entries(RIFF_ADVANCED_SETTINGS).map(([key, spec]) => [key, spec.default]),
  ) as Record<RiffAdvKey, boolean>,
  customThemeCss: null,
  customThemeName: null,
};

const STORAGE_KEY = "riff_surface_settings_v1";

export function loadRiffSettings(): RiffSettings {
  if (typeof localStorage === "undefined") return structuredClone(RIFF_DEFAULTS);
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(RIFF_DEFAULTS);
    const parsed = JSON.parse(raw) as Partial<RiffSettings>;
    return {
      ...structuredClone(RIFF_DEFAULTS),
      ...parsed,
      adv: { ...RIFF_DEFAULTS.adv, ...(parsed.adv ?? {}) },
    };
  } catch {
    return structuredClone(RIFF_DEFAULTS);
  }
}

export function saveRiffSettings(settings: RiffSettings): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // storage full or blocked; keep the in-memory state
  }
}

export interface RiffCustomThemeEntry {
  id: string;
  name: string;
  css: string;
  enabled: boolean;
  createdAt: number;
}

const THEMES_KEY = "riff_surface_custom_themes_v1";
export const RIFF_CUSTOM_THEME_MAX_BYTES = 2 * 1024 * 1024; // mirrors themes/index.json 2 MB cap

export function loadRiffCustomThemes(): RiffCustomThemeEntry[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(THEMES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as RiffCustomThemeEntry[]) : [];
  } catch {
    return [];
  }
}

export function saveRiffCustomThemes(list: RiffCustomThemeEntry[]): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(THEMES_KEY, JSON.stringify(list));
  } catch {
    // ignore quota failure
  }
}

// --- colour math (ported faithfully from modules/theme.js) ---

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  let h = (hex || "#5142d7").replace("#", "").trim();
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  const n = parseInt(h.slice(0, 6), 16);
  if (!Number.isFinite(n)) return { r: 81, g: 66, b: 215 };
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

export function rgbToHsl(r: number, g: number, b: number): { h: number; s: number; l: number } {
  const rn = r / 255, gn = g / 255, bn = b / 255;
  const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn);
  const d = max - min;
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (d > 0) {
    s = d / (1 - Math.abs(2 * l - 1));
    if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) * 60;
    else if (max === gn) h = ((bn - rn) / d + 2) * 60;
    else h = ((rn - gn) / d + 4) * 60;
  }
  return { h: Math.round(h), s: Math.round(s * 100), l: Math.round(l * 100) };
}

export function hslToHex(h: number, s: number, l: number): string {
  const sn = clamp(s, 0, 100) / 100;
  const ln = clamp(l, 0, 100) / 100;
  const c = (1 - Math.abs(2 * ln - 1)) * sn;
  const hp = (((h % 360) + 360) % 360) / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  let r1 = 0, g1 = 0, b1 = 0;
  if (hp < 1) [r1, g1] = [c, x];
  else if (hp < 2) [r1, g1] = [x, c];
  else if (hp < 3) [g1, b1] = [c, x];
  else if (hp < 4) [g1, b1] = [x, c];
  else if (hp < 5) [r1, b1] = [x, c];
  else [r1, b1] = [c, x];
  const m = ln - c / 2;
  const to = (v: number) => Math.round(clamp(v + m, 0, 1) * 255).toString(16).padStart(2, "0");
  return `#${to(r1)}${to(g1)}${to(b1)}`;
}

function relLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  const f = (v: number) => {
    const n = v / 255;
    return n <= 0.03928 ? n / 12.92 : Math.pow((n + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

function contrastRatio(a: number, b: number): number {
  const hi = Math.max(a, b), lo = Math.min(a, b);
  return (hi + 0.05) / (lo + 0.05);
}

const SURFACE_TOKENS = new Set([
  "background", "surface", "surface-dim", "surface-bright",
  "surface-container-lowest", "surface-container-low", "surface-container",
  "surface-container-high", "surface-container-highest",
]);
const TEXT_TOKENS = new Set(["on-surface", "on-surface-variant"]);

const tint = (color: string, alphaVar: string) =>
  `color-mix(in srgb, ${color} var(${alphaVar}), transparent)`;

/**
 * Exact port of Riff's generateM3Palette + applyTheme (src/renderer/modules/theme.js).
 * Returns the CSS custom properties Riff writes to :root, scoped to the player element.
 */
export function buildRiffThemeVars(settings: RiffSettings, effectiveMode: "light" | "dark"): Record<string, string> {
  const styleKey = settings.paletteStyle || "classic";
  const style = RIFF_PALETTE_STYLES[styleKey] ?? RIFF_PALETTE_STYLES.classic;
  const { r, g, b } = hexToRgb(settings.accent || "#5247d1");
  const hsl = rgbToHsl(r, g, b);
  const h = hsl.h;
  const s = hsl.s || 60;
  const intensityFactor = clamp(settings.intensity, 0, 100) / 100;
  const applyBgIntensity = Boolean(settings.adv.intensity_bg);
  const surfSat = applyBgIntensity
    ? Math.min(28, Math.round(s * intensityFactor * (style.surfSatScale * 0.65)))
    : 0;
  const hSec = (h + style.secHueShift) % 360;
  const hTert = (h + style.tertHueShift) % 360;
  const isMonochrome =
    intensityFactor < 0.08 || (styleKey === "neutral" && intensityFactor < 0.05);
  const br = clamp(settings.brightness, 0, 100) / 100;
  const monoBr = clamp(settings.monoBrightness, 0, 100) / 100;

  const tokens: Record<string, string> = {};
  const surfaceTinted = new Set<string>();
  const setToken = (key: string, value: string) => {
    tokens[key] = value;
  };
  const setSurfaceToken = (key: string, value: string) => {
    tokens[key] = value;
    surfaceTinted.add(key);
  };

  if (effectiveMode === "light") {
    const LB = (v: number) =>
      Math.max(0, Math.min(100, Math.round(v + (br - 0.5) * 18 + (monoBr - 0.5) * 14)));
    if (isMonochrome) {
      const ML = (v: number) =>
        Math.max(68, Math.min(100, Math.round(v - 18 + monoBr * 20 + (br - 0.2) * 10)));
      const monoPriL = Math.max(0, Math.min(68, Math.round(56 - monoBr * 46)));
      const monoPriHex = hslToHex(0, 0, monoPriL);
      setToken("primary", monoPriHex);
      setToken("on-primary", "#FFFFFF");
      setSurfaceToken("primary-container", hslToHex(0, 0, ML(90)));
      setToken("on-primary-container", "#111111");
      setToken("secondary", hslToHex(0, 0, Math.min(72, monoPriL + 16)));
      setSurfaceToken("secondary-container", hslToHex(0, 0, ML(90)));
      setToken("on-secondary-container", "#111111");
      setToken("tertiary", hslToHex(0, 0, Math.min(72, monoPriL + 16)));
      setSurfaceToken("tertiary-container", hslToHex(0, 0, ML(90)));
      setToken("background", hslToHex(0, 0, ML(100)));
      setToken("surface", hslToHex(0, 0, ML(99)));
      setToken("surface-dim", hslToHex(0, 0, ML(89)));
      setToken("surface-bright", hslToHex(0, 0, ML(100)));
      setToken("surface-container-lowest", hslToHex(0, 0, Math.min(100, ML(100) + 1)));
      setToken("surface-container-low", hslToHex(0, 0, ML(97)));
      setToken("surface-container", hslToHex(0, 0, ML(95)));
      setToken("surface-container-high", hslToHex(0, 0, ML(92)));
      setToken("surface-container-highest", hslToHex(0, 0, ML(89)));
      setToken("on-surface", "#111111");
      setToken("on-surface-variant", "#444444");
      setToken("outline", "#777777");
      setSurfaceToken("outline-variant", hslToHex(0, 0, ML(84)));
      setToken("error", "#777777");
      setToken("on-error", "#FFFFFF");
    } else {
      const sat = Math.min(100, Math.round(48 * intensityFactor * style.priSatScale));
      const satHi = Math.min(100, Math.round(80 * intensityFactor * style.contSatScale));
      const satMed = Math.min(100, Math.round(55 * intensityFactor * style.priSatScale));
      const satLow = Math.min(100, Math.round(30 * intensityFactor * style.contSatScale));
      const satLow2 = Math.min(100, Math.round(20 * intensityFactor * style.contSatScale));

      setToken("primary", hslToHex(h, sat, 40));
      setToken("on-primary", "#FEFBFF");
      setToken("primary-container", hslToHex(h, satHi, LB(90)));
      setToken("on-primary-container", hslToHex(h, satMed, 18));
      setToken("secondary", hslToHex(hSec, satLow, 45));
      setToken("secondary-container", hslToHex(hSec, satLow, LB(90)));
      setToken("on-secondary-container", hslToHex(hSec, satLow2, 15));
      setToken("tertiary", hslToHex(hTert, satLow, 45));
      setToken("tertiary-container", hslToHex(hTert, satLow, LB(90)));
      setToken("background", hslToHex(h, surfSat, LB(99)));
      setToken("surface", hslToHex(h, surfSat, LB(98)));
      setToken("surface-dim", hslToHex(h, surfSat, LB(87)));
      setToken("surface-bright", hslToHex(h, surfSat, LB(98)));
      setToken("surface-container-lowest", hslToHex(h, surfSat, LB(100)));
      setToken("surface-container-low", hslToHex(h, surfSat, LB(96)));
      setToken("surface-container", hslToHex(h, surfSat, LB(94)));
      setToken("surface-container-high", hslToHex(h, surfSat, LB(92)));
      setToken("surface-container-highest", hslToHex(h, surfSat, LB(90)));
      setToken("on-surface", "#1C1B1F");
      setToken("on-surface-variant", "#49454F");
      setToken("outline", "#79747E");
      setToken("outline-variant", "#CAC4D0");
    }
  } else {
    const B = (v: number) => Math.max(0, Math.min(24, Math.round(v * (0.35 + br * 0.95))));
    if (isMonochrome) {
      const monoPriL = Math.min(100, Math.round(50 + monoBr * 50));
      const monoPriHex = hslToHex(0, 0, monoPriL);
      setToken("primary", monoPriHex);
      setToken("on-primary", "#121212");
      setSurfaceToken("primary-container", hslToHex(0, 0, B(24)));
      setToken("on-primary-container", monoPriHex);
      setToken("secondary", hslToHex(0, 0, Math.max(40, monoPriL - 12)));
      setSurfaceToken("secondary-container", hslToHex(0, 0, B(24)));
      setToken("on-secondary-container", monoPriHex);
      setToken("tertiary", hslToHex(0, 0, Math.max(40, monoPriL - 12)));
      setSurfaceToken("tertiary-container", hslToHex(0, 0, B(24)));
      setToken("background", hslToHex(0, 0, B(7)));
      setToken("surface", hslToHex(0, 0, B(7)));
      setToken("surface-dim", hslToHex(0, 0, B(7)));
      setToken("surface-bright", hslToHex(0, 0, B(19)));
      setToken("surface-container-lowest", hslToHex(0, 0, B(5)));
      setToken("surface-container-low", hslToHex(0, 0, B(10)));
      setToken("surface-container", hslToHex(0, 0, B(13)));
      setToken("surface-container-high", hslToHex(0, 0, B(16)));
      setToken("surface-container-highest", hslToHex(0, 0, B(20)));
      setToken("on-surface", "#FFFFFF");
      setToken("on-surface-variant", "#CFCFCF");
      setToken("outline", "#8A8A8A");
      setSurfaceToken("outline-variant", "#3A3A3A");
      setToken("error", "#8A8A8A");
      setToken("on-error", "#121212");
    } else {
      const sat = Math.min(100, Math.round(60 * intensityFactor * style.priSatScale));
      const satMed = Math.min(100, Math.round(50 * intensityFactor * style.priSatScale));
      const satLow = Math.min(100, Math.round(15 * intensityFactor * style.contSatScale));
      const satLow2 = Math.min(100, Math.round(30 * intensityFactor * style.contSatScale));
      const priHex = hslToHex(h, sat, 75);
      const priRgb = hexToRgb(priHex);
      const SB = (v: number) => (applyBgIntensity ? Math.max(Math.round(intensityFactor * 4), B(v)) : B(v));

      setToken("primary", priHex);
      setToken("on-primary", hslToHex(h, satMed, 20));
      setToken("primary-container", `rgba(${priRgb.r}, ${priRgb.g}, ${priRgb.b}, 0.18)`);
      setToken("on-primary-container", priHex);
      setToken("secondary", hslToHex(hSec, satLow2, 75));
      setToken("secondary-container", hslToHex(hSec, satLow, 22));
      setToken("on-secondary-container", hslToHex(hSec, satLow2, 85));
      setToken("tertiary", hslToHex(hTert, satLow2, 75));
      setToken("tertiary-container", hslToHex(hTert, satLow, 22));
      setToken("background", hslToHex(h, surfSat, SB(7)));
      setToken("surface", hslToHex(h, surfSat, SB(8)));
      setToken("surface-dim", hslToHex(h, surfSat, SB(7)));
      setToken("surface-bright", hslToHex(h, surfSat, SB(24)));
      setToken("surface-container-lowest", hslToHex(h, surfSat, SB(5)));
      setToken("surface-container-low", hslToHex(h, surfSat, SB(10)));
      setToken("surface-container", hslToHex(h, surfSat, SB(13)));
      setToken("surface-container-high", hslToHex(h, surfSat, SB(16)));
      setToken("surface-container-highest", hslToHex(h, surfSat, SB(20)));
      setToken("on-surface", "#e2e2e9");
      setToken("on-surface-variant", "#c4c6d0");
      setToken("outline", "#8e9099");
      setToken("outline-variant", "#282a33");
    }
  }

  const uiAlpha = clamp(settings.uiAlpha, 0, 100);
  const textAlpha = clamp(settings.textAlpha, 0, 100);

  const vars: Record<string, string> = {
    "--riff-font-family": RIFF_FONTS[settings.font].stack,
    "--riff-font-weight": String(settings.fontWeight),
    "--riff-font-scale": String(settings.fontScale / 100),
    "--riff-radius": `${settings.cornerRadius}px`,
    "--riff-ui-pct": `${uiAlpha}%`,
    "--riff-text-pct": `${textAlpha}%`,
    "--riff-ui-alpha": String(uiAlpha / 100),
    "--riff-text-alpha": String(textAlpha / 100),
    "--riff-viz-opacity": String(clamp(settings.vizOpacity, 0, 100) / 100),
    "--riff-accent": settings.accent,
    "--riff-primary": tokens.primary,
    "--riff-on-primary": tokens["on-primary"],
    "--riff-bg": tokens.background,
    "--riff-surface": tokens.surface,
    "--riff-surface-high": tokens["surface-container-high"],
    "--riff-surface-highest": tokens["surface-container-highest"],
    "--riff-on-surface": tokens["on-surface"],
    "--riff-on-surface-variant": tokens["on-surface-variant"],
    "--riff-outline": tokens.outline,
    "--riff-outline-variant": tokens["outline-variant"],
    "--riff-primary-container": tokens["primary-container"],
    "--riff-secondary": tokens.secondary,
    "--riff-tertiary": tokens.tertiary,
    "--riff-error": tokens.error,
  };

  for (const [key, value] of Object.entries(tokens)) {
    const cssName = `--md-sys-color-${key}`;
    if (SURFACE_TOKENS.has(key) || surfaceTinted.has(key)) {
      vars[cssName] = tint(value, "--riff-ui-pct");
      vars[`${cssName}-solid`] = value;
    } else if (TEXT_TOKENS.has(key)) {
      vars[cssName] = tint(value, "--riff-text-pct");
      vars[`${cssName}-solid`] = value;
    } else {
      vars[cssName] = value;
    }
  }

  // Riff's older names used by the layout stylesheet
  vars["--bg"] = vars["--md-sys-color-surface"];
  vars["--surface"] = vars["--md-sys-color-surface-container"];
  vars["--text"] = vars["--md-sys-color-on-surface"];
  vars["--text-2"] = vars["--md-sys-color-on-surface-variant"];
  vars["--border"] = vars["--md-sys-color-outline-variant"];
  vars["--accent"] = tokens.primary;

  return vars;
}

export function cssVarsToString(vars: Record<string, string>): string {
  return Object.entries(vars)
    .map(([key, value]) => `${key}:${value}`)
    .join(";");
}

export function formatRiffTime(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) ms = 0;
  const total = Math.floor(ms / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}
