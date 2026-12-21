export interface ThemeTokens {
  bg: string;
  surface: string;
  card: string;
  text: string;
  textSecondary: string;
  accent: string;
  accentText: string;
  onAccent: string;
  onAccentFill: string;
  onAccentSoft: string;
  dangerText: string;
  warnText: string;
  infoText: string;
  okText: string;
  frostTint: string;
  border: string;
  switchOff: string;
  recessed: string;
  float: string;
  knob: string;
  panelDark: string;
  shadowUp: string;
  shadowDn: string;
  shadowFloat: string;
  shadowKnob: string;
  shadowWell: string;
  skeleton: string;
  glassChrome: string;
  glassIdle: string;
  glassPanel: string;
  glassMenu: string;
  glassHover: string;
  glassBorder: string;
  glassBorderSoft: string;
  glassBorderStrong: string;
  glassFill: string;
  glassFillSoft: string;
  glassFillStrong: string;
  glassFillStronger: string;
  glassFillActive: string;
  inkBright: string;
  inkSoft: string;
  inkMuted: string;
  inkFaint: string;
  scrollThumb: string;
  chromeHover: string;
  accentHover: string;
  vinyl1: string;
  vinyl2: string;
  vinyl3: string;
  vinylBg: string;
  vinylRing: string;
  glassShadow: string;
  menuShadow: string;
  toastBg: string;
  toastBorder: string;
  cardGradient: string;
  tileGradient: string;
  popoverGradient: string;
  skeletonGradient: string;
  artBg: string;
  headerFade: string;
  scrolledHeader: string;
  landscapeBg: string;
  chipBg: string;
  placeholderGradient: string;
  scrim: string;
}

export type ThemeMode = "light" | "dark";
export type ThemeModePreference = "system" | ThemeMode;

export interface ThemePalette {
  id: string;
  name: string;
  description: string;
  swatch: {
    bg: string;
    surface: string;
    accent: string;
    accentText: string;
  };
  modes: Record<ThemeMode, ThemeTokens>;
}

const DIVINE_DARK: ThemeTokens = {
  bg: "#0A0A0A",
  surface: "#1A1A1A",
  card: "#1A1A1A",
  text: "#F2F2EE",
  textSecondary: "#8C8C87",
  accent: "#F2F2EE",
  accentText: "#FF453A",
  onAccent: "#0A0A0A",
  onAccentFill: "rgba(10, 10, 10, 0.1)",
  onAccentSoft: "rgba(10, 10, 10, 0.68)",
  dangerText: "#ff9d96",
  warnText: "#fcd68a",
  infoText: "#9bdcff",
  okText: "#86efac",
  frostTint: "rgba(8, 8, 14, 0.32)",
  border: "#262626",
  switchOff: "#030303",
  recessed: "#030303",
  float: "#1C1C1C",
  knob: "#242424",
  panelDark: "#161616",
  shadowUp:
    "inset 0px 1px 0px rgba(255,255,255,0.10), 0px 0px 0px 1px rgba(0,0,0,0.6), 0px 8px 16px rgba(0,0,0,0.7)",
  shadowDn:
    "inset 0px 2px 6px #000000, inset 0px -1px 0px rgba(255,255,255,0.07)",
  shadowFloat:
    "inset 0px 1px 0px rgba(255,255,255,0.10), 0px 0px 0px 1px rgba(0,0,0,0.6), 0px 12px 26px rgba(0,0,0,0.8)",
  shadowKnob:
    "inset 0px 1px 0px rgba(255,255,255,0.12), 0px 3px 8px rgba(0,0,0,0.7)",
  shadowWell:
    "inset 0px 2px 6px #000000, inset 0px -1px 0px rgba(255,255,255,0.07)",
  skeleton: "rgba(242,242,238,0.08)",
  glassChrome: "rgba(28, 28, 28, 0.82)",
  glassIdle: "rgba(32, 32, 32, 0.56)",
  glassPanel: "rgba(22, 22, 22, 0.9)",
  glassMenu: "rgba(28, 28, 28, 0.95)",
  glassHover: "rgba(40, 40, 40, 0.86)",
  glassBorder: "rgba(255, 255, 255, 0.10)",
  glassBorderSoft: "rgba(255, 255, 255, 0.07)",
  glassBorderStrong: "rgba(255, 255, 255, 0.18)",
  glassFill: "rgba(255, 255, 255, 0.055)",
  glassFillSoft: "rgba(255, 255, 255, 0.04)",
  glassFillStrong: "rgba(255, 255, 255, 0.08)",
  glassFillStronger: "rgba(255, 255, 255, 0.13)",
  glassFillActive: "rgba(255, 255, 255, 0.085)",
  inkBright: "rgba(242, 242, 238, 0.82)",
  inkSoft: "rgba(242, 242, 238, 0.56)",
  inkMuted: "rgba(242, 242, 238, 0.42)",
  inkFaint: "rgba(242, 242, 238, 0.38)",
  scrollThumb: "rgba(255, 255, 255, 0.16)",
  chromeHover: "#262626",
  accentHover: "#ffffff",
  vinyl1: "#1b1b1b",
  vinyl2: "#0c0c0c",
  vinyl3: "#050505",
  vinylBg: "#101010",
  vinylRing: "rgba(0, 0, 0, 0.9)",
  glassShadow: "0 24px 60px rgba(0, 0, 0, 0.55)",
  menuShadow: "0 12px 28px rgba(0, 0, 0, 0.55)",
  toastBg: "rgba(28, 28, 28, 0.94)",
  toastBorder: "rgba(255, 255, 255, 0.09)",
  cardGradient: "linear-gradient(160deg, #1d1d1d 0%, #141414 58%, #101010 100%)",
  tileGradient: "linear-gradient(160deg, #1b1b1b 0%, #151515 100%)",
  popoverGradient: "linear-gradient(165deg, rgba(34, 34, 34, 0.96), rgba(20, 20, 20, 0.96))",
  skeletonGradient: "linear-gradient(100deg, #171717 30%, #212121 50%, #171717 70%)",
  artBg: "#151515",
  headerFade:
    "linear-gradient(180deg, rgba(10, 10, 10, 0.94) 0%, rgba(10, 10, 10, 0.78) 70%, rgba(10, 10, 10, 0) 100%)",
  scrolledHeader: "rgba(10, 10, 10, 0.74)",
  landscapeBg: "linear-gradient(180deg, #0b0b0b 0%, #0a0a0a 100%)",
  chipBg: "rgba(34, 34, 34, 0.72)",
  placeholderGradient: "radial-gradient(circle at 38% 30%, #2c2c2c, #111111)",
  scrim: "rgba(10, 10, 10, 0.58)",
};

const DIVINE_LIGHT: ThemeTokens = {
  bg: "#F4F3EE",
  surface: "#FFFFFF",
  card: "#FFFFFF",
  text: "#141412",
  textSecondary: "#6D6C67",
  accent: "#141412",
  accentText: "#E5342A",
  onAccent: "#FFFFFF",
  onAccentFill: "rgba(255, 255, 255, 0.16)",
  onAccentSoft: "rgba(255, 255, 255, 0.76)",
  dangerText: "#c72c25",
  warnText: "#b45309",
  infoText: "#0369a1",
  okText: "#15803d",
  frostTint: "rgba(250, 249, 244, 0.55)",
  border: "#D9D7CF",
  switchOff: "#D7D5CD",
  recessed: "#E8E6DF",
  float: "#FFFFFF",
  knob: "#F7F6F2",
  panelDark: "#EFEEE8",
  shadowUp:
    "inset 0px 1px 0px rgba(255,255,255,0.9), 0px 0px 0px 1px rgba(20,20,18,0.10), 0px 8px 16px rgba(20,20,18,0.10)",
  shadowDn:
    "inset 0px 2px 5px rgba(20,20,18,0.13), inset 0px -1px 0px rgba(255,255,255,0.8)",
  shadowFloat:
    "inset 0px 1px 0px rgba(255,255,255,0.9), 0px 0px 0px 1px rgba(20,20,18,0.10), 0px 12px 26px rgba(20,20,18,0.16)",
  shadowKnob:
    "inset 0px 1px 0px rgba(255,255,255,0.9), 0px 3px 8px rgba(20,20,18,0.18)",
  shadowWell:
    "inset 0px 2px 5px rgba(20,20,18,0.16), inset 0px -1px 0px rgba(255,255,255,0.7)",
  skeleton: "rgba(20,20,18,0.08)",
  glassChrome: "rgba(255, 255, 255, 0.86)",
  glassIdle: "rgba(255, 255, 255, 0.72)",
  glassPanel: "rgba(255, 255, 255, 0.96)",
  glassMenu: "rgba(255, 255, 255, 0.97)",
  glassHover: "rgba(255, 255, 255, 0.98)",
  glassBorder: "rgba(20, 20, 18, 0.12)",
  glassBorderSoft: "rgba(20, 20, 18, 0.08)",
  glassBorderStrong: "rgba(20, 20, 18, 0.22)",
  glassFill: "rgba(20, 20, 18, 0.055)",
  glassFillSoft: "rgba(20, 20, 18, 0.04)",
  glassFillStrong: "rgba(20, 20, 18, 0.08)",
  glassFillStronger: "rgba(20, 20, 18, 0.12)",
  glassFillActive: "rgba(20, 20, 18, 0.085)",
  inkBright: "rgba(20, 20, 18, 0.82)",
  inkSoft: "rgba(20, 20, 18, 0.58)",
  inkMuted: "rgba(20, 20, 18, 0.46)",
  inkFaint: "rgba(20, 20, 18, 0.42)",
  scrollThumb: "rgba(20, 20, 18, 0.20)",
  chromeHover: "#eceae4",
  accentHover: "#2b2b27",
  vinyl1: "#f6f5f0",
  vinyl2: "#dedcd4",
  vinyl3: "#c7c4ba",
  vinylBg: "#e8e6df",
  vinylRing: "rgba(20, 20, 18, 0.14)",
  glassShadow: "0 24px 60px rgba(20, 20, 18, 0.16)",
  menuShadow: "0 12px 28px rgba(20, 20, 18, 0.16)",
  toastBg: "rgba(255, 255, 255, 0.96)",
  toastBorder: "rgba(20, 20, 18, 0.10)",
  cardGradient: "linear-gradient(160deg, #ffffff 0%, #f4f3ee 58%, #eceae4 100%)",
  tileGradient: "linear-gradient(160deg, #ffffff 0%, #f0eee8 100%)",
  popoverGradient: "linear-gradient(165deg, rgba(255, 255, 255, 0.98), rgba(244, 243, 238, 0.98))",
  skeletonGradient: "linear-gradient(100deg, #e7e5de 30%, #f2f0ea 50%, #e7e5de 70%)",
  artBg: "#e8e6df",
  headerFade:
    "linear-gradient(180deg, rgba(244, 243, 238, 0.96) 0%, rgba(244, 243, 238, 0.82) 70%, rgba(244, 243, 238, 0) 100%)",
  scrolledHeader: "rgba(244, 243, 238, 0.86)",
  landscapeBg: "linear-gradient(180deg, #f4f3ee 0%, #eceae4 100%)",
  chipBg: "rgba(232, 230, 223, 0.86)",
  placeholderGradient: "radial-gradient(circle at 38% 30%, #f7f6f2, #dedcd4)",
  scrim: "rgba(20, 20, 18, 0.32)",
};

interface PaletteSeed {
  bg: string;
  surface: string;
  text: string;
  textSecondary: string;
  accent: string;
  accentText: string;
  border: string;
  recessed: string;
  float: string;
  knob: string;
  panelDark: string;
  switchOff: string;
  artBg: string;
  onAccent?: string;
  accentHover?: string;
  dangerText?: string;
  warnText?: string;
  infoText?: string;
  okText?: string;
}

type RGB = [number, number, number];

function parseHex(hex: string): RGB {
  const clean = hex.replace("#", "");
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((char) => char + char)
          .join("")
      : clean;
  return [
    parseInt(full.slice(0, 2), 16),
    parseInt(full.slice(2, 4), 16),
    parseInt(full.slice(4, 6), 16),
  ];
}

function toHex([r, g, b]: RGB): string {
  const part = (value: number) =>
    Math.max(0, Math.min(255, Math.round(value)))
      .toString(16)
      .padStart(2, "0");
  return `#${part(r)}${part(g)}${part(b)}`;
}

function mix(a: string, b: string, amount: number): string {
  const [ar, ag, ab] = parseHex(a);
  const [br, bg, bb] = parseHex(b);
  return toHex([
    ar + (br - ar) * amount,
    ag + (bg - ag) * amount,
    ab + (bb - ab) * amount,
  ]);
}

function alpha(hex: string, opacity: number): string {
  const [r, g, b] = parseHex(hex);
  return `rgba(${r}, ${g}, ${b}, ${opacity})`;
}

function buildTokens(seed: PaletteSeed, mode: ThemeMode): ThemeTokens {
  const dark = mode === "dark";
  const onAccent = seed.onAccent ?? (dark ? seed.bg : "#FFFFFF");
  const accentHover =
    seed.accentHover ?? (dark ? mix(seed.accent, "#FFFFFF", 0.14) : mix(seed.accent, "#000000", 0.12));
  const bg = seed.bg;
  const surface = seed.surface;
  const text = seed.text;

  return {
    bg,
    surface,
    card: surface,
    text,
    textSecondary: seed.textSecondary,
    accent: seed.accent,
    accentText: seed.accentText,
    onAccent,
    onAccentFill: alpha(onAccent, dark ? 0.1 : 0.16),
    onAccentSoft: alpha(onAccent, dark ? 0.68 : 0.76),
    dangerText: seed.dangerText ?? (dark ? "#ff9d96" : "#c72c25"),
    warnText: seed.warnText ?? (dark ? "#fcd68a" : "#b45309"),
    infoText: seed.infoText ?? (dark ? "#9bdcff" : "#0369a1"),
    okText: seed.okText ?? (dark ? "#86efac" : "#15803d"),
    frostTint: dark ? alpha(mix(bg, "#000000", 0.25), 0.34) : alpha(mix(surface, bg, 0.2), 0.55),
    border: seed.border,
    switchOff: seed.switchOff,
    recessed: seed.recessed,
    float: seed.float,
    knob: seed.knob,
    panelDark: seed.panelDark,
    shadowUp: dark
      ? "inset 0px 1px 0px rgba(255,255,255,0.10), 0px 0px 0px 1px rgba(0,0,0,0.6), 0px 8px 16px rgba(0,0,0,0.7)"
      : `inset 0px 1px 0px rgba(255,255,255,0.9), 0px 0px 0px 1px ${alpha(text, 0.1)}, 0px 8px 16px ${alpha(text, 0.1)}`,
    shadowDn: dark
      ? "inset 0px 2px 6px #000000, inset 0px -1px 0px rgba(255,255,255,0.07)"
      : `inset 0px 2px 5px ${alpha(text, 0.13)}, inset 0px -1px 0px rgba(255,255,255,0.8)`,
    shadowFloat: dark
      ? "inset 0px 1px 0px rgba(255,255,255,0.10), 0px 0px 0px 1px rgba(0,0,0,0.6), 0px 12px 26px rgba(0,0,0,0.8)"
      : `inset 0px 1px 0px rgba(255,255,255,0.9), 0px 0px 0px 1px ${alpha(text, 0.1)}, 0px 12px 26px ${alpha(text, 0.16)}`,
    shadowKnob: dark
      ? "inset 0px 1px 0px rgba(255,255,255,0.12), 0px 3px 8px rgba(0,0,0,0.7)"
      : `inset 0px 1px 0px rgba(255,255,255,0.9), 0px 3px 8px ${alpha(text, 0.18)}`,
    shadowWell: dark
      ? "inset 0px 2px 6px #000000, inset 0px -1px 0px rgba(255,255,255,0.07)"
      : `inset 0px 2px 5px ${alpha(text, 0.16)}, inset 0px -1px 0px rgba(255,255,255,0.7)`,
    skeleton: alpha(text, 0.08),
    glassChrome: alpha(surface, dark ? 0.82 : 0.86),
    glassIdle: dark ? alpha(mix(surface, bg, 0.2), 0.6) : alpha(surface, 0.72),
    glassPanel: alpha(mix(surface, bg, 0.1), dark ? 0.9 : 0.96),
    glassMenu: alpha(mix(surface, bg, 0.04), dark ? 0.95 : 0.97),
    glassHover: dark ? alpha(mix(surface, text, 0.08), 0.86) : alpha(surface, 0.98),
    glassBorder: alpha(text, dark ? 0.1 : 0.12),
    glassBorderSoft: alpha(text, dark ? 0.07 : 0.08),
    glassBorderStrong: alpha(text, dark ? 0.18 : 0.22),
    glassFill: alpha(text, 0.055),
    glassFillSoft: alpha(text, 0.04),
    glassFillStrong: alpha(text, 0.08),
    glassFillStronger: alpha(text, dark ? 0.13 : 0.12),
    glassFillActive: alpha(text, 0.085),
    inkBright: alpha(text, 0.82),
    inkSoft: alpha(text, dark ? 0.56 : 0.58),
    inkMuted: alpha(text, dark ? 0.42 : 0.46),
    inkFaint: alpha(text, dark ? 0.38 : 0.42),
    scrollThumb: alpha(text, dark ? 0.16 : 0.2),
    chromeHover: dark ? mix(bg, text, 0.12) : mix(bg, text, 0.04),
    accentHover,
    vinyl1: dark ? mix(bg, text, 0.07) : mix(surface, bg, 0.35),
    vinyl2: dark ? mix(bg, "#000000", 0.2) : mix(bg, text, 0.07),
    vinyl3: dark ? mix(bg, "#000000", 0.55) : mix(bg, text, 0.14),
    vinylBg: dark ? mix(bg, surface, 0.35) : mix(bg, surface, 0.3),
    vinylRing: dark ? "rgba(0, 0, 0, 0.9)" : alpha(text, 0.14),
    glassShadow: dark ? "0 24px 60px rgba(0, 0, 0, 0.55)" : `0 24px 60px ${alpha(text, 0.16)}`,
    menuShadow: dark ? "0 12px 28px rgba(0, 0, 0, 0.55)" : `0 12px 28px ${alpha(text, 0.16)}`,
    toastBg: alpha(surface, dark ? 0.94 : 0.96),
    toastBorder: alpha(text, dark ? 0.09 : 0.1),
    cardGradient: `linear-gradient(160deg, ${mix(surface, text, dark ? 0.03 : 0)} 0%, ${mix(surface, bg, 0.5)} 58%, ${mix(bg, surface, 0.18)} 100%)`,
    tileGradient: `linear-gradient(160deg, ${mix(surface, text, dark ? 0.02 : 0)} 0%, ${mix(surface, bg, 0.3)} 100%)`,
    popoverGradient: `linear-gradient(165deg, ${alpha(mix(surface, text, dark ? 0.05 : 0), 0.96)}, ${alpha(mix(surface, bg, isDarkAmount(dark)), 0.96)})`,
    skeletonGradient: `linear-gradient(100deg, ${mix(bg, surface, 0.35)} 30%, ${mix(bg, text, 0.06)} 50%, ${mix(bg, surface, 0.35)} 70%)`,
    artBg: seed.artBg,
    headerFade: `linear-gradient(180deg, ${alpha(bg, dark ? 0.94 : 0.96)} 0%, ${alpha(bg, dark ? 0.78 : 0.82)} 70%, ${alpha(bg, 0)} 100%)`,
    scrolledHeader: alpha(bg, dark ? 0.74 : 0.86),
    landscapeBg: `linear-gradient(180deg, ${dark ? mix(bg, surface, 0.04) : bg} 0%, ${bg} 100%)`,
    chipBg: alpha(mix(surface, bg, dark ? 0.2 : 0.12), dark ? 0.72 : 0.86),
    placeholderGradient: `radial-gradient(circle at 38% 30%, ${mix(bg, text, dark ? 0.14 : 0.1)}, ${mix(bg, surface, dark ? 0.2 : 0.5)})`,
    scrim: alpha(dark ? mix(bg, "#000000", 0.3) : bg, dark ? 0.58 : 0.32),
  };
}

function isDarkAmount(dark: boolean): number {
  return dark ? 0.35 : 0.15;
}

function definePalette(
  id: string,
  name: string,
  description: string,
  lightSeed: PaletteSeed,
  darkSeed: PaletteSeed,
): ThemePalette {
  const light = buildTokens(lightSeed, "light");
  const dark = buildTokens(darkSeed, "dark");
  return {
    id,
    name,
    description,
    swatch: {
      bg: light.bg,
      surface: dark.surface,
      accent: dark.accent,
      accentText: dark.accentText,
    },
    modes: { light, dark },
  };
}

export const DEFAULT_THEME_PALETTE = "divine";

export const THEME_PALETTES: ThemePalette[] = [
  {
    id: "divine",
    name: "Divine",
    description: "Charcoal and cream with a vermilion accent",
    swatch: {
      bg: DIVINE_DARK.bg,
      surface: DIVINE_DARK.surface,
      accent: DIVINE_DARK.accent,
      accentText: DIVINE_DARK.accentText,
    },
    modes: { dark: DIVINE_DARK, light: DIVINE_LIGHT },
  },
  definePalette(
    "light-pink",
    "Light Pink",
    "Soft blush surfaces with rose accents",
    {
      bg: "#FFF1F6",
      surface: "#FFFFFF",
      text: "#2A1420",
      textSecondary: "#8A6477",
      accent: "#E8507E",
      accentText: "#E8507E",
      border: "#F3CEDD",
      recessed: "#FBE1EB",
      float: "#FFFFFF",
      knob: "#FFF7FA",
      panelDark: "#F9E3ED",
      switchOff: "#EBC5D5",
      artBg: "#F9E3ED",
    },
    {
      bg: "#1C0F16",
      surface: "#2A1622",
      text: "#FDEEF4",
      textSecondary: "#C49AAD",
      accent: "#F58AB0",
      accentText: "#FF8CB4",
      border: "#432635",
      recessed: "#120810",
      float: "#321B29",
      knob: "#3A2030",
      panelDark: "#24121D",
      switchOff: "#0E060B",
      artBg: "#24121D",
    },
  ),
  definePalette(
    "halloween",
    "Halloween Orange",
    "Pumpkin orange with smoky amber surfaces",
    {
      bg: "#FFF4EA",
      surface: "#FFFFFF",
      text: "#2B1B0E",
      textSecondary: "#8A6B4F",
      accent: "#E8590C",
      accentText: "#D9480F",
      border: "#F2D8C0",
      recessed: "#FBE7D2",
      float: "#FFFFFF",
      knob: "#FFF8F0",
      panelDark: "#FAE9D6",
      switchOff: "#EBCFB4",
      artBg: "#FAE9D6",
    },
    {
      bg: "#160F08",
      surface: "#24170D",
      text: "#FFF1E0",
      textSecondary: "#C7A688",
      accent: "#FF8A3D",
      accentText: "#FF9A4D",
      border: "#46301D",
      recessed: "#0D0703",
      float: "#2C1C10",
      knob: "#362214",
      panelDark: "#1F130A",
      switchOff: "#090401",
      artBg: "#1F130A",
    },
  ),
  definePalette(
    "light-green",
    "Light Green",
    "Fresh leaf green light surfaces",
    {
      bg: "#F2FBEE",
      surface: "#FFFFFF",
      text: "#142512",
      textSecondary: "#5F7A5B",
      accent: "#4E9F3D",
      accentText: "#3E8E2F",
      border: "#D3E8CC",
      recessed: "#E4F4DF",
      float: "#FFFFFF",
      knob: "#F7FDF5",
      panelDark: "#E8F5E4",
      switchOff: "#CBE3C3",
      artBg: "#E8F5E4",
    },
    {
      bg: "#0A140A",
      surface: "#132214",
      text: "#EDFAEA",
      textSecondary: "#9DBE99",
      accent: "#7BD86A",
      accentText: "#7EE06A",
      border: "#254027",
      recessed: "#050B05",
      float: "#192B1A",
      knob: "#203622",
      panelDark: "#0F1B10",
      switchOff: "#040804",
      artBg: "#0F1B10",
    },
  ),
  definePalette(
    "lavender",
    "Lavender",
    "Soft violet with deep plum shadows",
    {
      bg: "#F7F2FF",
      surface: "#FFFFFF",
      text: "#221733",
      textSecondary: "#776892",
      accent: "#7C4DF2",
      accentText: "#7C4DF2",
      border: "#E2D6FA",
      recessed: "#EEE6FF",
      float: "#FFFFFF",
      knob: "#FBF9FF",
      panelDark: "#EFE8FC",
      switchOff: "#D9CBF5",
      artBg: "#EFE8FC",
    },
    {
      bg: "#130E1F",
      surface: "#1F1730",
      text: "#F3EDFF",
      textSecondary: "#B3A2D1",
      accent: "#B794FF",
      accentText: "#B794FF",
      border: "#382C52",
      recessed: "#0A0712",
      float: "#261C3B",
      knob: "#2E2247",
      panelDark: "#1A1229",
      switchOff: "#07040D",
      artBg: "#1A1229",
    },
  ),
  definePalette(
    "sky-blue",
    "Sky Blue",
    "Clear sky light blues with bright azure accents",
    {
      bg: "#F0F8FF",
      surface: "#FFFFFF",
      text: "#102132",
      textSecondary: "#5B748B",
      accent: "#1F7AD9",
      accentText: "#1F7AD9",
      border: "#CFE4F7",
      recessed: "#E2F1FF",
      float: "#FFFFFF",
      knob: "#F5FAFF",
      panelDark: "#E6F3FF",
      switchOff: "#C5DFF5",
      artBg: "#E6F3FF",
    },
    {
      bg: "#081420",
      surface: "#0F2133",
      text: "#ECF7FF",
      textSecondary: "#9AB9D2",
      accent: "#5CB8FF",
      accentText: "#5CB8FF",
      border: "#1F3D56",
      recessed: "#040B12",
      float: "#132A40",
      knob: "#1A354E",
      panelDark: "#0B1A29",
      switchOff: "#03080E",
      artBg: "#0B1A29",
    },
  ),
  definePalette(
    "mint",
    "Mint",
    "Cool mint surfaces with seafoam accents",
    {
      bg: "#F0FCF7",
      surface: "#FFFFFF",
      text: "#0F2922",
      textSecondary: "#5A7F75",
      accent: "#1FAF86",
      accentText: "#1FAF86",
      border: "#C9EFE2",
      recessed: "#DDF8EE",
      float: "#FFFFFF",
      knob: "#F4FEFA",
      panelDark: "#E3F9F1",
      switchOff: "#C1EADC",
      artBg: "#E3F9F1",
    },
    {
      bg: "#071510",
      surface: "#0E241D",
      text: "#EAFFF7",
      textSecondary: "#93BDB0",
      accent: "#5CE6BE",
      accentText: "#5CE6BE",
      border: "#1D4438",
      recessed: "#030A07",
      float: "#123028",
      knob: "#193E34",
      panelDark: "#0A1C16",
      switchOff: "#020705",
      artBg: "#0A1C16",
    },
  ),
  definePalette(
    "sunset",
    "Peach Sunset",
    "Warm peach light with coral dusk tones",
    {
      bg: "#FFF4EE",
      surface: "#FFFFFF",
      text: "#2E1A12",
      textSecondary: "#936F60",
      accent: "#F0623F",
      accentText: "#F0623F",
      border: "#F7D5C4",
      recessed: "#FFE6D9",
      float: "#FFFFFF",
      knob: "#FFF8F4",
      panelDark: "#FBE4D8",
      switchOff: "#F1CBB8",
      artBg: "#FBE4D8",
    },
    {
      bg: "#1A0E10",
      surface: "#2A1718",
      text: "#FFF0EA",
      textSecondary: "#CFA79C",
      accent: "#FF9677",
      accentText: "#FF8F6B",
      border: "#4A2C2B",
      recessed: "#0F0607",
      float: "#331D1D",
      knob: "#3D2423",
      panelDark: "#231314",
      switchOff: "#0B0404",
      artBg: "#231314",
    },
  ),
  definePalette(
    "cream",
    "Cream Sepia",
    "Warm paper and sepia ink",
    {
      bg: "#F7F0DF",
      surface: "#FFFDF6",
      text: "#3A2E1F",
      textSecondary: "#83735B",
      accent: "#9A6A36",
      accentText: "#9A6A36",
      border: "#E3D5B9",
      recessed: "#EFE4CC",
      float: "#FFFDF6",
      knob: "#FCF7EA",
      panelDark: "#EFE4CC",
      switchOff: "#DAC9A9",
      artBg: "#EFE4CC",
    },
    {
      bg: "#19140E",
      surface: "#251E15",
      text: "#F7EDDA",
      textSecondary: "#BCAA8D",
      accent: "#D9B17E",
      accentText: "#D9B17E",
      border: "#403424",
      recessed: "#0D0A06",
      float: "#2D2419",
      knob: "#372C1F",
      panelDark: "#201910",
      switchOff: "#0A0704",
      artBg: "#201910",
    },
  ),
  definePalette(
    "midnight-blue",
    "Midnight Blue",
    "Deep navy surfaces with periwinkle highlights",
    {
      bg: "#EEF2FA",
      surface: "#FFFFFF",
      text: "#101A33",
      textSecondary: "#5D6B8A",
      accent: "#2B4892",
      accentText: "#2B4892",
      border: "#CDD7EE",
      recessed: "#DFE6F7",
      float: "#FFFFFF",
      knob: "#F4F7FD",
      panelDark: "#E2E8F6",
      switchOff: "#C4D0EB",
      artBg: "#E2E8F6",
    },
    {
      bg: "#070B18",
      surface: "#0E1630",
      text: "#EAF0FF",
      textSecondary: "#98A8CF",
      accent: "#7C99FF",
      accentText: "#7C99FF",
      border: "#1E2D55",
      recessed: "#03060F",
      float: "#131E42",
      knob: "#192754",
      panelDark: "#0B1228",
      switchOff: "#02040A",
      artBg: "#0B1228",
    },
  ),
  definePalette(
    "forest",
    "Forest",
    "Deep evergreen surfaces and moss accents",
    {
      bg: "#F3F7F0",
      surface: "#FFFFFF",
      text: "#16241A",
      textSecondary: "#5D705F",
      accent: "#27623D",
      accentText: "#27623D",
      border: "#CFDFCF",
      recessed: "#E2EDE1",
      float: "#FFFFFF",
      knob: "#F7FAF6",
      panelDark: "#E6EFE5",
      switchOff: "#C5D8C6",
      artBg: "#E6EFE5",
    },
    {
      bg: "#08120C",
      surface: "#0E1F16",
      text: "#ECF8EF",
      textSecondary: "#99B5A1",
      accent: "#63B981",
      accentText: "#63B981",
      border: "#20402F",
      recessed: "#030905",
      float: "#122A1D",
      knob: "#193827",
      panelDark: "#0B1A12",
      switchOff: "#020603",
      artBg: "#0B1A12",
    },
  ),
  definePalette(
    "rose-dark",
    "Rose Dark",
    "Wine-black surfaces with vivid rose accents",
    {
      bg: "#FBF0F2",
      surface: "#FFFFFF",
      text: "#2B161D",
      textSecondary: "#87626C",
      accent: "#A83C59",
      accentText: "#A83C59",
      border: "#F0D2D9",
      recessed: "#F7E1E6",
      float: "#FFFFFF",
      knob: "#FDF6F7",
      panelDark: "#F5DEE3",
      switchOff: "#EAC5CD",
      artBg: "#F5DEE3",
    },
    {
      bg: "#16090D",
      surface: "#241016",
      text: "#FFEFF2",
      textSecondary: "#CD9CA7",
      accent: "#FF7A96",
      accentText: "#FF7A96",
      border: "#48212B",
      recessed: "#0C0407",
      float: "#30151E",
      knob: "#3A1A25",
      panelDark: "#1E0C12",
      switchOff: "#080204",
      artBg: "#1E0C12",
    },
  ),
  definePalette(
    "slate",
    "Slate",
    "Cool neutral stone with steel blue accents",
    {
      bg: "#F1F3F5",
      surface: "#FFFFFF",
      text: "#1D232B",
      textSecondary: "#66717E",
      accent: "#405268",
      accentText: "#405268",
      border: "#D5DBE1",
      recessed: "#E4E8EC",
      float: "#FFFFFF",
      knob: "#F6F8F9",
      panelDark: "#E7EBEF",
      switchOff: "#CBD2D9",
      artBg: "#E7EBEF",
    },
    {
      bg: "#0C1015",
      surface: "#161C24",
      text: "#EDF1F5",
      textSecondary: "#9AA6B3",
      accent: "#97ADC4",
      accentText: "#97ADC4",
      border: "#2A3440",
      recessed: "#06090C",
      float: "#1D252F",
      knob: "#242E3A",
      panelDark: "#12181F",
      switchOff: "#05070A",
      artBg: "#12181F",
    },
  ),
  definePalette(
    "ocean",
    "Ocean",
    "Deep teal water with bright turquoise accents",
    {
      bg: "#EEF9FA",
      surface: "#FFFFFF",
      text: "#0D2930",
      textSecondary: "#557C84",
      accent: "#117D8D",
      accentText: "#117D8D",
      border: "#C9E8EC",
      recessed: "#DDF3F5",
      float: "#FFFFFF",
      knob: "#F3FBFC",
      panelDark: "#E1F4F6",
      switchOff: "#C0E3E8",
      artBg: "#E1F4F6",
    },
    {
      bg: "#061317",
      surface: "#0C2229",
      text: "#E9FAFD",
      textSecondary: "#8FB8C1",
      accent: "#45C9DB",
      accentText: "#45C9DB",
      border: "#1B444F",
      recessed: "#02090B",
      float: "#102E37",
      knob: "#163C47",
      panelDark: "#091B20",
      switchOff: "#010506",
      artBg: "#091B20",
    },
  ),
];

const PALETTE_BY_ID = new Map(THEME_PALETTES.map((palette) => [palette.id, palette]));
const LEGACY_PALETTE_IDS = new Set(["dot", "dot-light"]);

const TOKEN_BINDINGS: Array<[string, keyof ThemeTokens]> = [
  ["--bg", "bg"],
  ["--surface", "surface"],
  ["--card", "card"],
  ["--text", "text"],
  ["--text-2", "textSecondary"],
  ["--accent", "accent"],
  ["--accent-red", "accentText"],
  ["--on-accent", "onAccent"],
  ["--on-accent-fill", "onAccentFill"],
  ["--on-accent-soft", "onAccentSoft"],
  ["--danger-text", "dangerText"],
  ["--warn-text", "warnText"],
  ["--info-text", "infoText"],
  ["--ok-text", "okText"],
  ["--frost-tint", "frostTint"],
  ["--border", "border"],
  ["--switch-off", "switchOff"],
  ["--recessed", "recessed"],
  ["--float", "float"],
  ["--knob", "knob"],
  ["--panel-dark", "panelDark"],
  ["--shadow-up", "shadowUp"],
  ["--shadow-dn", "shadowDn"],
  ["--shadow-float", "shadowFloat"],
  ["--shadow-knob", "shadowKnob"],
  ["--shadow-well", "shadowWell"],
  ["--skeleton", "skeleton"],
  ["--glass-chrome", "glassChrome"],
  ["--glass-idle", "glassIdle"],
  ["--glass-panel", "glassPanel"],
  ["--glass-menu", "glassMenu"],
  ["--glass-hover", "glassHover"],
  ["--chrome-border", "glassBorder"],
  ["--chrome-border-soft", "glassBorderSoft"],
  ["--chrome-border-strong", "glassBorderStrong"],
  ["--chrome-fill", "glassFill"],
  ["--chrome-fill-soft", "glassFillSoft"],
  ["--chrome-fill-strong", "glassFillStrong"],
  ["--chrome-fill-stronger", "glassFillStronger"],
  ["--chrome-fill-active", "glassFillActive"],
  ["--ink-bright", "inkBright"],
  ["--ink-soft", "inkSoft"],
  ["--ink-muted", "inkMuted"],
  ["--ink-faint", "inkFaint"],
  ["--scroll-thumb", "scrollThumb"],
  ["--chrome-hover", "chromeHover"],
  ["--accent-hover", "accentHover"],
  ["--vinyl-1", "vinyl1"],
  ["--vinyl-2", "vinyl2"],
  ["--vinyl-3", "vinyl3"],
  ["--vinyl-bg", "vinylBg"],
  ["--vinyl-ring", "vinylRing"],
  ["--glass-shadow", "glassShadow"],
  ["--menu-shadow", "menuShadow"],
  ["--toast-bg", "toastBg"],
  ["--toast-border", "toastBorder"],
  ["--card-gradient", "cardGradient"],
  ["--tile-gradient", "tileGradient"],
  ["--popover-gradient", "popoverGradient"],
  ["--skeleton-gradient", "skeletonGradient"],
  ["--art-bg", "artBg"],
  ["--header-fade", "headerFade"],
  ["--scrolled-header", "scrolledHeader"],
  ["--landscape-bg", "landscapeBg"],
  ["--chip-bg", "chipBg"],
  ["--placeholder-gradient", "placeholderGradient"],
  ["--scrim", "scrim"],
];

export function normalizePaletteId(id: string | undefined | null): string {
  if (!id) return DEFAULT_THEME_PALETTE;
  const key = id.trim().toLowerCase();
  if (LEGACY_PALETTE_IDS.has(key)) return DEFAULT_THEME_PALETTE;
  return PALETTE_BY_ID.has(key) ? key : DEFAULT_THEME_PALETTE;
}

export function normalizeThemeMode(
  mode: string | undefined | null,
  theme: string | undefined | null,
): ThemeModePreference {
  const rawMode = (mode ?? "").trim().toLowerCase();
  const legacyTheme = (theme ?? "").trim().toLowerCase();
  if (rawMode === "light" || rawMode === "dark") return rawMode;
  if (rawMode === "system") {
    return legacyTheme === "dot-light" ? "light" : "system";
  }
  return legacyTheme === "dot-light" ? "light" : "system";
}

export function resolveThemePalette(id: string | undefined | null): ThemePalette {
  return PALETTE_BY_ID.get(normalizePaletteId(id)) ?? THEME_PALETTES[0];
}

export function resolveThemeMode(
  mode: string | undefined | null,
  theme: string | undefined | null,
): ThemeMode {
  const normalized = normalizeThemeMode(mode, theme);
  if (normalized !== "system") return normalized;
  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
  }
  return "dark";
}

export function normalizePlayerTheme(id: string | undefined | null): string {
  const key = (id ?? "").trim().toLowerCase();
  if (!key || key === "default" || key === "legacy" || key === "simple") return "divine";
  return key;
}

export function getThemeTokens(id: string | undefined | null, mode: ThemeMode): ThemeTokens {
  return resolveThemePalette(id).modes[mode];
}

export interface ThemeSettings {
  theme?: string;
  theme_mode?: string;
  player_theme?: string;
  bg_blur?: string;
  compact_mode?: boolean;
}

export function applyTheme(settings?: ThemeSettings | null) {
  if (typeof document === "undefined") return;
  const rootEl = document.documentElement;
  const root = rootEl.style;
  const resolved = resolveThemeMode(settings?.theme_mode, settings?.theme);
  const palette = resolveThemePalette(settings?.theme);
  const tokens = palette.modes[resolved];
  for (const [cssVar, key] of TOKEN_BINDINGS) {
    root.setProperty(cssVar, tokens[key]);
  }
  rootEl.dataset.themeMode = resolved;
  rootEl.dataset.theme = palette.id;
  rootEl.dataset.playerTheme = normalizePlayerTheme(settings?.player_theme);
  rootEl.dataset.bgBlur = settings?.bg_blur || "medium";
  rootEl.dataset.compact = settings?.compact_mode ? "on" : "off";
  rootEl.style.colorScheme = resolved;
}
