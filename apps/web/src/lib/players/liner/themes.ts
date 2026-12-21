// Liner theme, accent and overlay settings helpers.
// Accent math mirrors src/features/settings/lib/accentTone.ts + store/accentStore.ts.
import {
  DEFAULT_LINER_OPTIONS,
  DEFAULT_OVERLAY_SETTINGS,
  type AccentColor,
  type LinerOptions,
  type OverlayPosition,
  type OverlaySettings,
  type ThemeMode,
} from "./types.ts";

export const LINER_ACCENT_KEY = "liner_accent_v1";
export const LINER_OVERLAY_SETTINGS_KEY = "liner_overlay_settings_v1";
export const LINER_OPTIONS_KEY = "divine:liner-options:v1";

export const ACCENT_COLORS = [
  "#FAFF6E",
  "#9FFF57",
  "#DCF4CA",
  "#508BFF",
  "#FBCAFF",
  "#CAFFE9",
  "#FF4545",
  "#8D76FF",
] as const;

export const MONO_ACCENT = "mono";
export const LEGACY_ACCENT = "#DCF4CA";
export const DEFAULT_ACCENT: AccentColor = MONO_ACCENT;
export const DARK_INK = "#10140d";

const PRESET_SET: ReadonlySet<string> = new Set(ACCENT_COLORS);

export function isHexColor(value: unknown): value is string {
  return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value.trim());
}

export function isPresetAccent(value: string): boolean {
  return PRESET_SET.has(value);
}

export function isCustomAccent(value: string): boolean {
  return isHexColor(value) && !isPresetAccent(value);
}

export function isAccentColor(value: unknown): value is AccentColor {
  return value === MONO_ACCENT || isHexColor(value);
}

export interface AccentTones {
  fill: string;
  text: string;
  ink: string;
}

// --- OKLCH deep tone (src/features/settings/lib/accentTone.ts) ---
const DEEP_LIGHTNESS = 0.62;
const BRIGHT_LIGHTNESS = 0.76;
const LIGHT_MIN_CHROMA = 0.16;

function toLinear(channel: number): number {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function fromLinear(channel: number): number {
  const c = Math.min(1, Math.max(0, channel));
  const v = c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
  return Math.round(v * 255);
}

function hexToOklch(hex: string): { c: number; h: number } {
  const value = parseInt(hex.slice(1), 16);
  const r = toLinear((value >> 16) & 255);
  const g = toLinear((value >> 8) & 255);
  const b = toLinear(value & 255);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return { c: Math.hypot(a, bb), h: Math.atan2(bb, a) };
}

function oklchToLinear(lightness: number, chroma: number, hue: number) {
  const a = chroma * Math.cos(hue);
  const b = chroma * Math.sin(hue);
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ] as const;
}

function inGamut(rgb: readonly number[]): boolean {
  return rgb.every((v) => v >= -0.0005 && v <= 1.0005);
}

function isBrightHue(hue: number): boolean {
  const degrees = (((hue * 180) / Math.PI) + 360) % 360;
  return degrees >= 85 && degrees <= 185;
}

export function deepTone(hex: string): { color: string; ink: string } {
  const { c, h } = hexToOklch(hex);
  const bright = isBrightHue(h);
  const lightness = bright ? BRIGHT_LIGHTNESS : DEEP_LIGHTNESS;
  let chroma = Math.max(c, LIGHT_MIN_CHROMA);
  let rgb = oklchToLinear(lightness, chroma, h);
  while (!inGamut(rgb) && chroma > 0.01) {
    chroma -= 0.004;
    rgb = oklchToLinear(lightness, chroma, h);
  }
  return {
    color: `rgb(${rgb.map(fromLinear).join(", ")})`,
    ink: bright ? DARK_INK : "#ffffff",
  };
}

/** accentTones(accent, dark): mono, legacy light mapping and best-contrast ink. */
export function accentTones(accent: AccentColor, dark: boolean): AccentTones {
  if (accent === MONO_ACCENT) {
    return dark
      ? { fill: "#ffffff", text: "#ffffff", ink: "#0a0a0a" }
      : { fill: "#111111", text: "#111111", ink: "#ffffff" };
  }
  if (dark) return { fill: accent, text: accent, ink: DARK_INK };
  if (accent === LEGACY_ACCENT) {
    return { fill: "#c4e8a8", text: "#86b864", ink: DARK_INK };
  }
  const { color, ink } = deepTone(accent);
  return { fill: color, text: color, ink };
}

export function accentCssVars(accent: AccentColor, dark: boolean): string {
  const tones = accentTones(accent, dark);
  return `--liner-accent-fill:${tones.fill};--liner-accent-text:${tones.text};--liner-accent-ink:${tones.ink};`;
}

export function resolveTheme(theme: ThemeMode, prefersDark: boolean): "light" | "dark" {
  if (theme === "system") return prefersDark ? "dark" : "light";
  return theme;
}

/** The fullscreen player is always dark (`data-theme="dark"` in FullscreenPlayer). */
export const FULLSCREEN_DARK = true;

export function formatPlaybackTime(ms: number): string {
  if (!ms || ms < 0) return "0:00";
  const totalSec = Math.floor(ms / 1000);
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${min}:${sec.toString().padStart(2, "0")}`;
}

// --- volume curve (src/features/player/engine/volume.ts) ---
const VOLUME_CURVE = 2;

function clamp(value: number): number {
  return Math.min(1, Math.max(0, value));
}

/** linear web audio gain -> perceptual slider level (0..1) */
export function toVolumeLevel(gain: number): number {
  return Math.pow(clamp(gain), 1 / VOLUME_CURVE);
}

/** perceptual slider level (0..1) -> linear gain */
export function toVolumeGain(level: number): number {
  return Math.pow(clamp(level), VOLUME_CURVE);
}

// --- overlay & options persistence ---
const OVERLAY_POSITIONS: OverlayPosition[] = ["top-left", "top-center", "top-right"];

export function normalizeOverlayPosition(value: unknown): OverlayPosition {
  return typeof value === "string" && (OVERLAY_POSITIONS as string[]).includes(value)
    ? (value as OverlayPosition)
    : DEFAULT_OVERLAY_SETTINGS.position;
}

export function normalizeOverlaySettings(raw: unknown): OverlaySettings {
  const input = raw && typeof raw === "object" ? (raw as Partial<OverlaySettings>) : {};
  return {
    enabled: typeof input.enabled === "boolean" ? input.enabled : DEFAULT_OVERLAY_SETTINGS.enabled,
    position: normalizeOverlayPosition(input.position),
    shortcut:
      typeof input.shortcut === "string" && input.shortcut.trim()
        ? input.shortcut.trim()
        : DEFAULT_OVERLAY_SETTINGS.shortcut,
    autoShowOnMinimize:
      typeof input.autoShowOnMinimize === "boolean"
        ? input.autoShowOnMinimize
        : DEFAULT_OVERLAY_SETTINGS.autoShowOnMinimize,
    alwaysOnTop:
      typeof input.alwaysOnTop === "boolean"
        ? input.alwaysOnTop
        : DEFAULT_OVERLAY_SETTINGS.alwaysOnTop,
    autoShowOnBlur:
      typeof input.autoShowOnBlur === "boolean"
        ? input.autoShowOnBlur
        : DEFAULT_OVERLAY_SETTINGS.autoShowOnBlur,
    rememberPosition:
      typeof input.rememberPosition === "boolean"
        ? input.rememberPosition
        : DEFAULT_OVERLAY_SETTINGS.rememberPosition,
    showLyrics:
      typeof input.showLyrics === "boolean"
        ? input.showLyrics
        : DEFAULT_OVERLAY_SETTINGS.showLyrics,
    openMainOnDoubleClick:
      typeof input.openMainOnDoubleClick === "boolean"
        ? input.openMainOnDoubleClick
        : DEFAULT_OVERLAY_SETTINGS.openMainOnDoubleClick,
    mascot: typeof input.mascot === "boolean" ? input.mascot : DEFAULT_OVERLAY_SETTINGS.mascot,
    mascotUnlocked:
      typeof input.mascotUnlocked === "boolean"
        ? input.mascotUnlocked
        : DEFAULT_OVERLAY_SETTINGS.mascotUnlocked,
  };
}

export function normalizeLinerOptions(raw: unknown): Partial<LinerOptions> {
  if (!raw || typeof raw !== "object") return {};
  const input = raw as Partial<LinerOptions>;
  const out: Partial<LinerOptions> = {};
  if (input.theme === "system" || input.theme === "light" || input.theme === "dark") {
    out.theme = input.theme;
  }
  if (isAccentColor(input.accent)) out.accent = input.accent;
  if (input.miniPlayerStyle === "default" || input.miniPlayerStyle === "rounded") {
    out.miniPlayerStyle = input.miniPlayerStyle;
  }
  if (typeof input.popupMorph === "boolean") out.popupMorph = input.popupMorph;
  if (typeof input.rememberWindowBounds === "boolean") {
    out.rememberWindowBounds = input.rememberWindowBounds;
  }
  if (typeof input.sidebarShowCached === "boolean") out.sidebarShowCached = input.sidebarShowCached;
  if (typeof input.sidebarShowLocal === "boolean") out.sidebarShowLocal = input.sidebarShowLocal;
  if (typeof input.sidebarPinnedOnly === "boolean") out.sidebarPinnedOnly = input.sidebarPinnedOnly;
  if (input.locale === "en" || input.locale === "ru" || input.locale === "uk") {
    out.locale = input.locale;
  }
  if (input.overlay && typeof input.overlay === "object") {
    out.overlay = normalizeOverlaySettings(input.overlay);
  }
  if (typeof input.lyricsFog === "boolean") out.lyricsFog = input.lyricsFog;
  if (typeof input.lyricsGlow === "boolean") out.lyricsGlow = input.lyricsGlow;
  if (typeof input.lyricsBackground === "boolean") out.lyricsBackground = input.lyricsBackground;
  if (typeof input.lyricsOffsetMs === "number" && Number.isFinite(input.lyricsOffsetMs)) {
    out.lyricsOffsetMs = Math.max(-10000, Math.min(10000, Math.round(input.lyricsOffsetMs)));
  }
  return out;
}

function readStorage(key: string): unknown {
  try {
    if (typeof localStorage === "undefined") return null;
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    // zustand persist stores wrap state in { state, version }
    if (parsed && typeof parsed === "object" && "state" in parsed) {
      return (parsed as { state?: unknown }).state;
    }
    return parsed;
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: unknown): void {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage unavailable: in-memory state still drives the player */
  }
}

export function loadAccent(): AccentColor {
  const raw = readStorage(LINER_ACCENT_KEY);
  const value = raw && typeof raw === "object" ? (raw as { accent?: unknown }).accent : raw;
  return isAccentColor(value) ? value : DEFAULT_ACCENT;
}

export function saveAccent(accent: AccentColor): void {
  writeStorage(LINER_ACCENT_KEY, { state: { accent }, version: 0 });
}

export function loadOverlaySettings(): OverlaySettings {
  return normalizeOverlaySettings(readStorage(LINER_OVERLAY_SETTINGS_KEY));
}

export function saveOverlaySettings(settings: OverlaySettings): void {
  writeStorage(LINER_OVERLAY_SETTINGS_KEY, { state: settings, version: 0 });
}

export function loadLinerOptions(): Partial<LinerOptions> {
  const stored = normalizeLinerOptions(readStorage(LINER_OPTIONS_KEY));
  // legacy dedicated keys fill gaps when the combined key has not been written yet
  return {
    ...stored,
    accent: stored.accent ?? loadAccent(),
    overlay: stored.overlay ?? loadOverlaySettings(),
  };
}

export function saveLinerOptions(options: LinerOptions): void {
  writeStorage(LINER_OPTIONS_KEY, options);
}

export function mergeLinerOptions(
  stored: Partial<LinerOptions>,
  initial?: Partial<LinerOptions>,
): LinerOptions {
  return {
    ...DEFAULT_LINER_OPTIONS,
    ...stored,
    ...(initial ?? {}),
    overlay: normalizeOverlaySettings({
      ...DEFAULT_OVERLAY_SETTINGS,
      ...(stored.overlay ?? {}),
      ...(initial?.overlay ?? {}),
    }),
  };
}

/** Keyboard-event to accelerator text, matching overlay/lib/shortcutUtils. */
export function shortcutFromEvent(event: KeyboardEvent): string | null {
  const key = event.key;
  const lower = key.toLowerCase();
  if (["control", "shift", "alt", "meta", "altgraph"].includes(lower)) return null;
  const parts: string[] = [];
  if (event.ctrlKey) parts.push("Ctrl");
  if (event.altKey) parts.push("Alt");
  if (event.shiftKey) parts.push("Shift");
  if (event.metaKey) parts.push("Meta");
  if (parts.length === 0) return null;
  let name = key.length === 1 ? key.toUpperCase() : key;
  if (key === " ") name = "Space";
  parts.push(name);
  return parts.join("+");
}

export function formatShortcut(accelerator: string): string {
  return (accelerator || "None").replace(/\+/g, " + ");
}

export function matchesOverlayShortcut(event: KeyboardEvent, accelerator: string): boolean {
  if (!accelerator) return false;
  const bits = accelerator.split("+").filter(Boolean);
  if (bits.length === 0) return false;
  const keyName = bits[bits.length - 1]!.toLowerCase();
  const wantsCtrl = bits.some((b) => /^ctrl$/i.test(b));
  const wantsAlt = bits.some((b) => /^alt$/i.test(b));
  const wantsShift = bits.some((b) => /^shift$/i.test(b));
  const wantsMeta = bits.some((b) => /^(meta|cmd|command)$/i.test(b));
  if (event.ctrlKey !== wantsCtrl || event.altKey !== wantsAlt) return false;
  if (event.shiftKey !== wantsShift || event.metaKey !== wantsMeta) return false;
  const key = event.key.toLowerCase();
  const code = event.code.toLowerCase();
  if (key === keyName) return true;
  if (keyName === "space" && code === "space") return true;
  if (/^[a-z]$/.test(keyName) && (code === `key${keyName}` || key === keyName)) return true;
  if (/^[0-9]$/.test(keyName) && (code === `digit${keyName}` || key === keyName)) return true;
  return false;
}

export const MINI_SHORTCUTS = {
  playPause: "Space",
  nextTrack: "Ctrl+ArrowRight",
  prevTrack: "Ctrl+ArrowLeft",
  seekForward: "ArrowRight",
  seekBackward: "ArrowLeft",
  volumeUp: "ArrowUp",
  volumeDown: "ArrowDown",
  likeTrack: "Ctrl+L",
} as const;

export function nextRepeatMode(current: RepeatMode, radio = false): RepeatMode {
  if (radio) return current === "off" ? "one" : "off";
  if (current === "off") return "all";
  if (current === "all") return "one";
  return "off";
}
