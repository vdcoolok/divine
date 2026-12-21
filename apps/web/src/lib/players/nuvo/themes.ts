// Nuvo look system: 9 presets x light/dark token tables, persisted look fields,
// highlight/controls modes, visual (Scene) settings, and DOM token application.
// Ported from src/data/look/{presets.ts,presetTokens.json,lookStore.ts,apply.ts},
// src/ui/karaoke/{highlightMode.ts,controlsMode.ts,useRest.ts}, src/ui/visual/settings.ts.

export type PresetId = "nuvo" | "ink" | "frost" | "moss" | "matcha" | "amber" | "dusk" | "blossom" | "velvet";
export type PresetMode = "light" | "dark";
export type ThemeChoice = "light" | "dark" | "system";
export type WallpaperFit = "cover" | "contain";
export type PlayerControls = "centre" | "side";
export type Navigation = "top" | "side";
export type HighlightMode = "line" | "word" | "fill" | "step";
export type ControlsMode = "fade" | "always";
export type Tokens = Record<string, string>;

export interface Preset {
  id: PresetId;
  name: string;
  modes: PresetMode[];
  tokens: Partial<Record<PresetMode, Tokens>>;
}

export const PRESET_IDS: PresetId[] = ["nuvo", "ink", "frost", "moss", "matcha", "amber", "dusk", "blossom", "velvet"];

/** Exact `presetTokens.json` table from Nuvo. */
export const PRESET_TOKENS: Record<PresetId, { modes: PresetMode[]; tokens: Record<PresetMode, Tokens> }> = {
  nuvo: {
    modes: ["light", "dark"],
    tokens: {
      light: { "n-field": "#f4f7ff", "n-deep": "#e9eefb", "n-raised": "#ffffff", "n-ink": "#101320", "n-ink-2": "rgba(16, 19, 32, 0.7)", "n-ink-3": "#5a6584", "n-hair": "rgba(16, 19, 32, 0.1)", "n-tint": "rgba(16, 19, 32, 0.05)", "n-accent": "#4a69b0", "n-ring": "#4a69b0" },
      dark: { "n-field": "#101320", "n-deep": "#0b0e1a", "n-raised": "#171c31", "n-ink": "#f4f7ff", "n-ink-2": "rgba(244, 247, 255, 0.72)", "n-ink-3": "rgba(244, 247, 255, 0.56)", "n-hair": "rgba(244, 247, 255, 0.1)", "n-tint": "rgba(244, 247, 255, 0.06)", "n-accent": "#afc8f7", "n-ring": "#afc8f7" },
    },
  },
  ink: {
    modes: ["light", "dark"],
    tokens: {
      light: { "n-field": "#ffffff", "n-deep": "#f4f4f5", "n-raised": "#ffffff", "n-ink": "#0a0a0a", "n-ink-2": "rgba(10, 10, 10, 0.74)", "n-ink-3": "#5f5f66", "n-hair": "rgba(10, 10, 10, 0.1)", "n-tint": "rgba(10, 10, 10, 0.05)", "n-accent": "#0a0a0a", "n-ring": "#0a0a0a" },
      dark: { "n-field": "#0a0a0a", "n-deep": "#000000", "n-raised": "#161616", "n-ink": "#f5f5f5", "n-ink-2": "rgba(245, 245, 245, 0.74)", "n-ink-3": "#a3a3a3", "n-hair": "rgba(245, 245, 245, 0.1)", "n-tint": "rgba(245, 245, 245, 0.06)", "n-accent": "#f5f5f5", "n-ring": "#f5f5f5" },
    },
  },
  frost: {
    modes: ["light", "dark"],
    tokens: {
      light: { "n-field": "#daf5fd", "n-deep": "#ceecf6", "n-raised": "#f1fdff", "n-ink": "#08232a", "n-ink-2": "rgba(8, 35, 42, 0.74)", "n-ink-3": "#3f616b", "n-hair": "rgba(8, 35, 42, 0.1)", "n-tint": "rgba(8, 35, 42, 0.05)", "n-accent": "#00718d", "n-ring": "#00718d" },
      dark: { "n-field": "#001e27", "n-deep": "#00161e", "n-raised": "#002a34", "n-ink": "#e5f3f7", "n-ink-2": "rgba(229, 243, 247, 0.74)", "n-ink-3": "#95b0b8", "n-hair": "rgba(229, 243, 247, 0.1)", "n-tint": "rgba(229, 243, 247, 0.06)", "n-accent": "#71d4ef", "n-ring": "#71d4ef" },
    },
  },
  moss: {
    modes: ["light", "dark"],
    tokens: {
      light: { "n-field": "#def6e5", "n-deep": "#d3eedb", "n-raised": "#f3fdf6", "n-ink": "#112418", "n-ink-2": "rgba(17, 36, 24, 0.74)", "n-ink-3": "#486251", "n-hair": "rgba(17, 36, 24, 0.1)", "n-tint": "rgba(17, 36, 24, 0.05)", "n-accent": "#00713e", "n-ring": "#00713e" },
      dark: { "n-field": "#02200f", "n-deep": "#001708", "n-raised": "#0c2d1a", "n-ink": "#e8f3ec", "n-ink-2": "rgba(232, 243, 236, 0.74)", "n-ink-3": "#9cb1a2", "n-hair": "rgba(232, 243, 236, 0.1)", "n-tint": "rgba(232, 243, 236, 0.06)", "n-accent": "#79dd9f", "n-ring": "#79dd9f" },
    },
  },
  matcha: {
    modes: ["light", "dark"],
    tokens: {
      light: { "n-field": "#ecf4d0", "n-deep": "#e2ecc3", "n-raised": "#f8fcec", "n-ink": "#1e220e", "n-ink-2": "rgba(30, 34, 14, 0.74)", "n-ink-3": "#585e43", "n-hair": "rgba(30, 34, 14, 0.1)", "n-tint": "rgba(30, 34, 14, 0.05)", "n-accent": "#5d6c00", "n-ring": "#5d6c00" },
      dark: { "n-field": "#181c01", "n-deep": "#101400", "n-raised": "#232809", "n-ink": "#eff2e6", "n-ink-2": "rgba(239, 242, 230, 0.74)", "n-ink-3": "#a9ae98", "n-hair": "rgba(239, 242, 230, 0.1)", "n-tint": "rgba(239, 242, 230, 0.06)", "n-accent": "#cbe25c", "n-ring": "#cbe25c" },
    },
  },
  amber: {
    modes: ["light", "dark"],
    tokens: {
      light: { "n-field": "#ffedca", "n-deep": "#f8e4bb", "n-raised": "#fff9e9", "n-ink": "#271e0a", "n-ink-2": "rgba(39, 30, 10, 0.74)", "n-ink-3": "#665940", "n-hair": "rgba(39, 30, 10, 0.1)", "n-tint": "rgba(39, 30, 10, 0.05)", "n-accent": "#975800", "n-ring": "#975800" },
      dark: { "n-field": "#231700", "n-deep": "#1b0f00", "n-raised": "#302303", "n-ink": "#f5f0e5", "n-ink-2": "rgba(245, 240, 229, 0.74)", "n-ink-3": "#b4aa95", "n-hair": "rgba(245, 240, 229, 0.1)", "n-tint": "rgba(245, 240, 229, 0.06)", "n-accent": "#ffb84f", "n-ring": "#ffb84f" },
    },
  },
  dusk: {
    modes: ["light", "dark"],
    tokens: {
      light: { "n-field": "#ffe8d7", "n-deep": "#ffdeca", "n-raised": "#fff7ef", "n-ink": "#2d1a10", "n-ink-2": "rgba(45, 26, 16, 0.74)", "n-ink-3": "#6f5446", "n-hair": "rgba(45, 26, 16, 0.1)", "n-tint": "rgba(45, 26, 16, 0.05)", "n-accent": "#b33700", "n-ring": "#b33700" },
      dark: { "n-field": "#2d1001", "n-deep": "#230900", "n-raised": "#3b1c08", "n-ink": "#faede7", "n-ink-2": "rgba(250, 237, 231, 0.74)", "n-ink-3": "#bca69a", "n-hair": "rgba(250, 237, 231, 0.1)", "n-tint": "rgba(250, 237, 231, 0.06)", "n-accent": "#ff9670", "n-ring": "#ff9670" },
    },
  },
  blossom: {
    modes: ["light", "dark"],
    tokens: {
      light: { "n-field": "#ffe5f0", "n-deep": "#ffdae7", "n-raised": "#fff5fa", "n-ink": "#2d1820", "n-ink-2": "rgba(45, 24, 32, 0.74)", "n-ink-3": "#6f515b", "n-hair": "rgba(45, 24, 32, 0.1)", "n-tint": "rgba(45, 24, 32, 0.05)", "n-accent": "#b52e6f", "n-ring": "#b52e6f" },
      dark: { "n-field": "#2b0e1a", "n-deep": "#210712", "n-raised": "#391926", "n-ink": "#faecf0", "n-ink-2": "rgba(250, 236, 240, 0.74)", "n-ink-3": "#bca3ab", "n-hair": "rgba(250, 236, 240, 0.1)", "n-tint": "rgba(250, 236, 240, 0.06)", "n-accent": "#fb9cc0", "n-ring": "#fb9cc0" },
    },
  },
  velvet: {
    modes: ["light", "dark"],
    tokens: {
      light: { "n-field": "#efeaff", "n-deep": "#e6e1ff", "n-raised": "#faf8ff", "n-ink": "#201c2f", "n-ink-2": "rgba(32, 28, 47, 0.74)", "n-ink-3": "#5b5771", "n-hair": "rgba(32, 28, 47, 0.1)", "n-tint": "rgba(32, 28, 47, 0.05)", "n-accent": "#6946bf", "n-ring": "#6946bf" },
      dark: { "n-field": "#1a1430", "n-deep": "#130c26", "n-raised": "#261f3f", "n-ink": "#f0eefa", "n-ink-2": "rgba(240, 238, 250, 0.74)", "n-ink-3": "#aba8be", "n-hair": "rgba(240, 238, 250, 0.1)", "n-tint": "rgba(240, 238, 250, 0.06)", "n-accent": "#bfafff", "n-ring": "#bfafff" },
    },
  },
};

const PRESET_NAMES: Record<PresetId, string> = {
  nuvo: "Nuvo", ink: "Ink", frost: "Frost", moss: "Moss", matcha: "Matcha",
  amber: "Amber", dusk: "Dusk", blossom: "Blossom", velvet: "Velvet",
};

export const PRESETS: Preset[] = PRESET_IDS.map((id) => ({
  id,
  name: PRESET_NAMES[id],
  modes: PRESET_TOKENS[id].modes,
  tokens: PRESET_TOKENS[id].tokens,
}));

export function getPreset(id: string): Preset {
  return PRESETS.find((preset) => preset.id === id) ?? PRESETS[0];
}

export function resolvePresetMode(preset: Preset, wanted: PresetMode): PresetMode {
  return preset.modes.includes(wanted) ? wanted : preset.modes[0];
}

export const RETIRED_PRESETS: Record<string, PresetId> = {
  editor: "ink", orbit: "frost", vinyl: "amber", cosmos: "velvet", sunset: "dusk",
  amethyst: "velvet", y2k: "blossom", cassette: "amber", marshmallow: "blossom", indigo: "nuvo",
};

export function migratePresetId(id: unknown): PresetId | null {
  if (PRESET_IDS.includes(id as PresetId)) return id as PresetId;
  return typeof id === "string" && Object.prototype.hasOwnProperty.call(RETIRED_PRESETS, id) ? RETIRED_PRESETS[id] : null;
}

// ---------------------------------------------------------------------------
// Look fields + persistence (localStorage equivalent of useLookStore)

export const LOOK_KEY = "nuvo.look.v1";
export const LEGACY_LOOK_KEY = "nuvo_customization_v1";
export const LOOK_VERSION = 2;
export const MIN_WALLPAPER_BLUR = 0;
export const MAX_WALLPAPER_BLUR = 30;
export const MAX_WALLPAPER_DIM = 80;
export const WALLPAPER_BASE = "nuvo-core://local/wallpaper/";

export interface LookFields {
  preset: PresetId;
  coverGlow: boolean;
  accentFromCover: boolean;
  backgroundImage: string | null;
  backgroundBlur: number;
  backgroundDim: number;
  backgroundFit: WallpaperFit;
  themeBeforePreset: ThemeChoice | null;
  playerControls: PlayerControls;
  navigation: Navigation;
  railOpen: boolean;
}

export const LOOK_DEFAULTS: LookFields = {
  preset: "nuvo",
  coverGlow: true,
  accentFromCover: false,
  backgroundImage: null,
  backgroundBlur: 10,
  backgroundDim: 25,
  backgroundFit: "cover",
  themeBeforePreset: null,
  playerControls: "centre",
  navigation: "top",
  railOpen: false,
};

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
export const clampBlur = (value: number) => clamp(value, MIN_WALLPAPER_BLUR, MAX_WALLPAPER_BLUR);
export const clampDim = (value: number) => clamp(value, 0, MAX_WALLPAPER_DIM);

const isWallpaper = (value: unknown): value is string =>
  typeof value === "string" && (/^nuvo-core:\/\/local\/wallpaper\/[0-9a-f-]{36}\.[a-z0-9]{3,4}$/.test(value) || value.startsWith("data:image/") || /^https?:\/\//.test(value));

export type WallpaperKind = "photo" | "gif" | "video";
export function wallpaperKind(url: string): WallpaperKind {
  if (/\.(mp4|webm)(\?|$)/.test(url)) return "video";
  return url.endsWith(".gif") || url.startsWith("data:image/gif") ? "gif" : "photo";
}

const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

export function sanitizeLook(raw: unknown): LookFields {
  const source = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const look = { ...LOOK_DEFAULTS };
  look.preset = migratePresetId(source.preset) ?? look.preset;
  if (typeof source.coverGlow === "boolean") look.coverGlow = source.coverGlow;
  if (typeof source.accentFromCover === "boolean") look.accentFromCover = source.accentFromCover;
  if (isWallpaper(source.backgroundImage)) look.backgroundImage = source.backgroundImage;
  else look.backgroundImage = null;
  if (isNumber(source.backgroundBlur)) look.backgroundBlur = clampBlur(source.backgroundBlur);
  if (isNumber(source.backgroundDim)) look.backgroundDim = clampDim(source.backgroundDim);
  if (source.backgroundFit === "contain" || source.backgroundFit === "cover") look.backgroundFit = source.backgroundFit;
  if (source.themeBeforePreset === "light" || source.themeBeforePreset === "dark" || source.themeBeforePreset === "system") {
    look.themeBeforePreset = source.themeBeforePreset;
  }
  if (source.playerControls === "side" || source.playerControls === "centre") look.playerControls = source.playerControls;
  if (source.navigation === "side" || source.navigation === "top") look.navigation = source.navigation;
  if (typeof source.railOpen === "boolean") look.railOpen = source.railOpen;
  return look;
}

export function migrateLegacyLook(raw: string | null): LookFields {
  try {
    const parsed = raw ? (JSON.parse(raw) as { state?: Record<string, unknown> } | null) : null;
    return sanitizeLook(parsed?.state ?? {});
  } catch {
    return { ...LOOK_DEFAULTS };
  }
}

export function loadLook(): LookFields {
  try {
    const current = localStorage.getItem(LOOK_KEY);
    if (current !== null) {
      const parsed = JSON.parse(current) as { state?: unknown } | null;
      return sanitizeLook(parsed?.state ?? parsed ?? {});
    }
    const legacy = localStorage.getItem(LEGACY_LOOK_KEY);
    if (legacy !== null) {
      const migrated = migrateLegacyLook(legacy);
      localStorage.setItem(LOOK_KEY, JSON.stringify({ state: migrated, version: LOOK_VERSION }));
      localStorage.removeItem(LEGACY_LOOK_KEY);
      return migrated;
    }
  } catch {
    // storage blocked: defaults for this session
  }
  return { ...LOOK_DEFAULTS };
}

export function saveLook(look: LookFields): void {
  try {
    const next = { ...sanitizeLook(look), backgroundBlur: clampBlur(look.backgroundBlur), backgroundDim: clampDim(look.backgroundDim) };
    localStorage.setItem(LOOK_KEY, JSON.stringify({ state: next, version: LOOK_VERSION }));
  } catch {
    // storage blocked
  }
}

export function resetLookWallpaper(look: LookFields): LookFields {
  return { ...look, backgroundImage: null, backgroundBlur: LOOK_DEFAULTS.backgroundBlur, backgroundDim: LOOK_DEFAULTS.backgroundDim, backgroundFit: LOOK_DEFAULTS.backgroundFit };
}

// ---------------------------------------------------------------------------
// Karaoke mode persistence

export const HIGHLIGHT_MODES: HighlightMode[] = ["line", "word", "fill", "step"];
export const HIGHLIGHT_MODE_TEXT: Record<HighlightMode, { label: string; hint: string }> = {
  line: { label: "Line", hint: "Lights the whole line" },
  word: { label: "Word", hint: "Lights only the word being sung" },
  fill: { label: "Fill", hint: "Fills the words as they are sung, sung words stay lit" },
  step: { label: "Step", hint: "Lights word by word, sung words stay lit" },
};
export const HIGHLIGHT_KEY = "nuvo.karaoke.highlight";
export const OLD_HIGHLIGHT_KEY = "nuvo.karaoke.words";
export const CONTROLS_KEY = "nuvo.karaoke.controls";
export const CONTROLS_MODES: ControlsMode[] = ["fade", "always"];
export const ROMANIZED_KEY = "nuvo.lyricsRomanized";
export const LYRICS_SCALE_KEY = "nuvo.lyricsScale";

export function loadHighlightMode(): HighlightMode {
  try {
    const value = localStorage.getItem(HIGHLIGHT_KEY);
    if (HIGHLIGHT_MODES.includes(value as HighlightMode)) return value as HighlightMode;
    return localStorage.getItem(OLD_HIGHLIGHT_KEY) === "0" ? "line" : "fill";
  } catch {
    return "fill";
  }
}

export function saveHighlightMode(mode: HighlightMode): void {
  try {
    localStorage.setItem(HIGHLIGHT_KEY, mode);
  } catch {
    // session only
  }
}

export function loadControlsMode(): ControlsMode {
  try {
    return localStorage.getItem(CONTROLS_KEY) === "always" ? "always" : "fade";
  } catch {
    return "fade";
  }
}

export function saveControlsMode(mode: ControlsMode): void {
  try {
    localStorage.setItem(CONTROLS_KEY, mode);
  } catch {
    // session only
  }
}

export function loadRomanizedChoice(): boolean {
  try {
    return localStorage.getItem(ROMANIZED_KEY) === "1";
  } catch {
    return false;
  }
}

export function saveRomanizedChoice(on: boolean): void {
  try {
    localStorage.setItem(ROMANIZED_KEY, on ? "1" : "0");
  } catch {
    // session only
  }
}

export function loadLyricsScale(): number {
  try {
    const value = Number(localStorage.getItem(LYRICS_SCALE_KEY));
    return Number.isFinite(value) && value >= 0.7 && value <= 1.6 ? value : 1;
  } catch {
    return 1;
  }
}

export function saveLyricsScale(scale: number): void {
  try {
    localStorage.setItem(LYRICS_SCALE_KEY, String(clamp(scale, 0.7, 1.6)));
  } catch {
    // session only
  }
}

// ---------------------------------------------------------------------------
// Rest timer constants (useRest.ts)

export const REST_AFTER_MS = 3000;
export const FIRST_VIEW_MS = 6000;
export const HELD_CHECK_MS = 500;
export const HOLDS_SELECTOR = "[data-hold]:hover, [data-hold]:active, :focus-visible, [aria-expanded='true']";

// ---------------------------------------------------------------------------
// Visual / Scene settings (src/ui/visual/settings.ts)

export const VISUAL_KEY = "nuvo.visual";
export const VISUAL_DEFAULTS: VisualSettings = {
  enabled: false,
  stage: false,
  template: "random",
  scene: null,
  media: null,
  toured: false,
  chosen: false,
};

export interface VisualSettings {
  enabled: boolean;
  stage: boolean;
  template: string;
  scene: SceneSelection | null;
  media: { url: string; kind?: "image" | "video" } | null;
  toured: boolean;
  chosen: boolean;
}

export interface SceneSelection {
  background: string;
  atmosphere: string[];
  centrepiece: string | null;
  lyrics: string | null;
  colors?: { a?: [number, number, number]; b?: [number, number, number] };
  params?: Record<string, Record<string, number>>;
  text?: Record<string, unknown>;
}

export const VISUAL_TEMPLATES = ["random", "own", "glow", "paper", "columns", "kinetic", "ink", "ridgeline", "orbit"] as const;
export const VISUAL_SCENE_IDS = [
  "kinetic-ice", "poster", "engraving", "emblem", "ascii", "glass", "film",
  "kinetic-lens", "kinetic-glitch", "kinetic-chrome", "kinetic-3d", "kinetic-rain", "snowfall", "rain",
] as const;

export const VISUAL_SCENES: SceneSelection[] = [
  { background: "duo", atmosphere: [], centrepiece: null, lyrics: "kinetic", colors: { a: [0, 0.88, 1], b: [0.04, 0.06, 0.19] } },
  { background: "print", atmosphere: [], centrepiece: null, lyrics: "poster" },
  { background: "engraving", atmosphere: [], centrepiece: null, lyrics: "caption" },
  { background: "dusk", atmosphere: ["dust", "streak"], centrepiece: "emblem", lyrics: null },
  { background: "ascii", atmosphere: [], centrepiece: null, lyrics: "collage" },
  { background: "glass", atmosphere: [], centrepiece: null, lyrics: "wipe" },
  { background: "still", atmosphere: ["film"], centrepiece: null, lyrics: "whisper" },
  { background: "still", atmosphere: [], centrepiece: null, lyrics: "lens", params: { still: { "still.dim": 0.8 } } },
  { background: "still", atmosphere: [], centrepiece: null, lyrics: "glitch", params: { still: { "still.dim": 0.45 } } },
  { background: "night", atmosphere: ["dust"], centrepiece: null, lyrics: "chrome-type" },
  { background: "night", atmosphere: ["dust"], centrepiece: null, lyrics: "extrude", params: { extrude: { "treat.depth": 0.6 } } },
  { background: "still", atmosphere: ["rain"], centrepiece: null, lyrics: "kinetic", params: { still: { "still.dim": 0.55 } } },
  { background: "night", atmosphere: ["snow", "dust"], centrepiece: null, lyrics: "line" },
  { background: "night", atmosphere: ["rain"], centrepiece: null, lyrics: "whisper" },
];

export const VISUAL_PARTS: Record<string, { title: string; description: string; slot: string }> = {
  cover: { title: "Cover glow", description: "The cover, blurred and drifting", slot: "background" },
  night: { title: "Night", description: "A darker, quieter cover glow", slot: "background" },
  still: { title: "Cover", description: "The cover, sharp, slowly moving", slot: "background" },
  white: { title: "White", description: "Clean white page", slot: "background" },
  sheet: { title: "Paper", description: "Paper tinted by the cover", slot: "background" },
  black: { title: "Black", description: "Deep black from the cover", slot: "background" },
  duo: { title: "Two colours", description: "Flips between two colours on the beat", slot: "background" },
  columns: { title: "Columns", description: "The cover cut into colour columns", slot: "background" },
  ascii: { title: "Text video", description: "Your video drawn in characters", slot: "background" },
  print: { title: "Print", description: "The cover in two flat tones, cut on the beat", slot: "background" },
  glass: { title: "Fogged glass", description: "Rain drops on a fogged window", slot: "background" },
  engraving: { title: "Engraving", description: "The cover in engraved lines that swell with the song", slot: "background" },
  snow: { title: "Snow", description: "Soft flakes at three depths", slot: "atmosphere" },
  rain: { title: "Rain", description: "Slanted rain behind everything", slot: "atmosphere" },
  dust: { title: "Dust", description: "Fine dust and soft specks", slot: "atmosphere" },
  streak: { title: "Light streak", description: "A streak of light on accents", slot: "atmosphere" },
  petals: { title: "Petals", description: "Soft shapes drifting past", slot: "atmosphere" },
  film: { title: "Film", description: "Grain, flicker, scratches, black and white", slot: "atmosphere" },
  "dusk-colour": { title: "Dusk in colour", description: "Dark cover with light rays", slot: "centrepiece" },
  dusk: { title: "Dusk", description: "Dark, monochrome, flashes on drops", slot: "centrepiece" },
  emblem: { title: "Chrome emblem", description: "Chrome ring, thorns and a ribbon", slot: "centrepiece" },
  liquid: { title: "Liquid", description: "A ring of liquid that moves on the beat", slot: "centrepiece" },
  disc: { title: "Disc", description: "The cover as a round disc", slot: "centrepiece" },
  orbit: { title: "Orbit", description: "A spectrum ribbon around the cover", slot: "centrepiece" },
  ink: { title: "Ink", description: "The waveform drawn like charcoal", slot: "centrepiece" },
  ridgeline: { title: "Ridges", description: "The spectrum as receding lines", slot: "centrepiece" },
  line: { title: "Line", description: "The current line, clean and large", slot: "lyrics" },
  caption: { title: "Caption", description: "A thin italic line cut into the engraving", slot: "lyrics" },
  whisper: { title: "Whisper", description: "A small italic line below", slot: "lyrics" },
  paper: { title: "Word by word", description: "Words appear as they are sung", slot: "lyrics" },
  kinetic: { title: "Kinetic", description: "Words punch in on the beat", slot: "lyrics" },
  collage: { title: "Collage", description: "Words flicker between typefaces", slot: "lyrics" },
  lens: { title: "Lens", description: "Letters bend what is behind them", slot: "lyrics" },
  "chrome-type": { title: "Chrome type", description: "Letters made of polished chrome", slot: "lyrics" },
  glitch: { title: "Glitch", description: "Letters tear and split on hits", slot: "lyrics" },
  extrude: { title: "Depth", description: "Letters extruded in 3D", slot: "lyrics" },
  wipe: { title: "Wiped glass", description: "The line is wiped clear in the fog", slot: "lyrics" },
  poster: { title: "Poster", description: "Loud words in capitals, soft lines in italics", slot: "lyrics" },
  smoke: { title: "Smoke", description: "Lines dissolve like smoke", slot: "lyrics" },
  media: { title: "Your media", description: "Your photo or video", slot: "background" },
};

export function sanitizeVisualSettings(raw: unknown): VisualSettings {
  const source = (raw && typeof raw === "object" ? raw : {}) as Partial<VisualSettings>;
  const scene = readScene(source.scene);
  return {
    enabled: typeof source.enabled === "boolean" ? source.enabled : VISUAL_DEFAULTS.enabled,
    stage: typeof source.stage === "boolean" ? source.stage : VISUAL_DEFAULTS.stage,
    template: typeof source.template === "string" && (VISUAL_TEMPLATES as readonly string[]).includes(source.template) ? source.template : VISUAL_DEFAULTS.template,
    scene,
    media: source.media && typeof source.media === "object" && typeof source.media.url === "string" ? source.media : null,
    toured: source.toured === true,
    chosen: typeof source.chosen === "boolean" ? source.chosen : VISUAL_DEFAULTS.chosen,
  };
}

export function exampleScene(light: boolean): SceneSelection {
  return {
    background: "duo",
    atmosphere: [],
    centrepiece: null,
    lyrics: "kinetic",
    colors: light
      ? { a: [1, 1, 1], b: [0.02, 0.02, 0.03] }
      : { a: [0.02, 0.02, 0.03], b: [1, 1, 1] },
  };
}

function readScene(value: unknown): SceneSelection | null {
  if (!value || typeof value !== "object") return null;
  const scene = value as Record<string, unknown>;
  const valid =
    typeof scene.background === "string" &&
    Array.isArray(scene.atmosphere) && scene.atmosphere.every((item) => typeof item === "string") &&
    (scene.centrepiece === null || typeof scene.centrepiece === "string") &&
    (scene.lyrics === null || typeof scene.lyrics === "string");
  if (!valid) return null;
  return scene as unknown as SceneSelection;
}

export function loadVisualSettings(): VisualSettings {
  try {
    return sanitizeVisualSettings(JSON.parse(localStorage.getItem(VISUAL_KEY) ?? "{}"));
  } catch {
    return { ...VISUAL_DEFAULTS };
  }
}

export function saveVisualSettings(settings: VisualSettings): void {
  try {
    localStorage.setItem(VISUAL_KEY, JSON.stringify(settings));
  } catch {
    // session only
  }
}

export function visualTemplateFor(template: string, trackId: string, scene: SceneSelection | null, lightLook: boolean): SceneSelection {
  if (scene && template === "own") return scene;
  if (template === "random" || template === "glow" || template === "paper" || template === "columns" || template === "kinetic" || template === "ink" || template === "ridgeline" || template === "orbit") {
    // The seven shipped templates all compose from the same parts; the default glow is the cover glow.
    if (template === "glow") return { background: "cover", atmosphere: [], centrepiece: null, lyrics: "line" };
    if (template === "paper") return { background: "sheet", atmosphere: [], centrepiece: null, lyrics: "paper" };
    if (template === "columns") return { background: "columns", atmosphere: [], centrepiece: null, lyrics: "line" };
    if (template === "kinetic") return { background: "duo", atmosphere: [], centrepiece: null, lyrics: "kinetic" };
    if (template === "ink") return { background: "night", atmosphere: [], centrepiece: "ink", lyrics: "whisper" };
    if (template === "ridgeline") return { background: "night", atmosphere: [], centrepiece: "ridgeline", lyrics: "line" };
    if (template === "orbit") return { background: "night", atmosphere: [], centrepiece: "orbit", lyrics: "line" };
    const seed = [...(trackId || "nuvo")].reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) >>> 0, 7);
    const picked = VISUAL_SCENES[seed % VISUAL_SCENES.length];
    return picked;
  }
  const index = (VISUAL_SCENE_IDS as readonly string[]).indexOf(template);
  return index >= 0 ? VISUAL_SCENES[index] : { ...VISUAL_SCENES[0] };
}

// ---------------------------------------------------------------------------
// DOM application: exact `--n-*` tokens plus the older legacy aliases.

const ink = (percent: number) => `color-mix(in srgb, var(--n-ink) ${percent}%, transparent)`;

export const LEGACY_TOKEN_ALIASES: Record<string, string> = {
  "bg-canvas": "var(--n-deep)",
  "bg-panel": "var(--n-deep)",
  "bg-surface": "var(--n-raised)",
  "bg-elevated": "var(--n-raised)",
  "bg-primary": "var(--n-field)",
  "bg-overlay": "color-mix(in srgb, var(--n-field) 96%, transparent)",
  "bg-glass": "color-mix(in srgb, var(--n-field) 55%, transparent)",
  "bg-toolbox": ink(4),
  "bg-toolbox-active": ink(8),
  "border-primary": "var(--n-hair)",
  "border-secondary": ink(20),
  "border-tertiary": "var(--n-ink-3)",
  "border-toolbox-divider": "var(--n-hair)",
  "border-white-alpha-14": "var(--n-hair)",
  "border-white-alpha-33": ink(25),
  "text-primary": "var(--n-ink)",
  "text-secondary": "var(--n-ink-2)",
  "text-tertiary": "var(--n-ink-3)",
  "accent-primary": "var(--n-accent)",
  "accent-secondary": "var(--n-accent)",
  "accent-tertiary": "var(--n-accent)",
  "btn-primary-bg": "var(--n-ink)",
  "btn-primary-text": "var(--n-field)",
};

export function applyTokens(root: HTMLElement, key: string, tokens: Tokens): void {
  const stale: string[] = [];
  for (let i = 0; i < root.style.length; i += 1) {
    const name = root.style.item(i);
    if (name.startsWith("--n-") && !(name.slice(2) in tokens)) stale.push(name);
  }
  for (const name of stale) root.style.removeProperty(name);
  for (const [name, value] of Object.entries(tokens)) root.style.setProperty(`--${name}`, value);
  for (const [name, value] of Object.entries(LEGACY_TOKEN_ALIASES)) root.style.setProperty(`--${name}`, value);
  root.dataset.look = key;
}

export function applyPresetTokens(root: HTMLElement, preset: Preset, mode: PresetMode): void {
  const tokens = preset.tokens[mode] ?? preset.tokens[preset.modes[0]] ?? {};
  applyTokens(root, `${preset.id}:${mode}`, tokens);
}

export function tokensForPreset(id: string, mode: PresetMode): Tokens {
  const preset = getPreset(id);
  return preset.tokens[resolvePresetMode(preset, mode)] ?? {};
}

/** CSS custom-property object for inline style binding on a Svelte root. */
export function presetCssVars(id: string, mode: PresetMode): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, value] of Object.entries(tokensForPreset(id, mode))) out[`--${name}`] = value;
  return out;
}
