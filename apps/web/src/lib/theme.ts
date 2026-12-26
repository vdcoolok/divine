import {
  argbFromHex,
  hexFromArgb,
  Hct,
  MaterialDynamicColors as M,
  SchemeTonalSpot,
} from "@material/material-color-utilities";

const DOT_DARK = {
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
  headerFade: "linear-gradient(180deg, rgba(10, 10, 10, 0.94) 0%, rgba(10, 10, 10, 0.78) 70%, rgba(10, 10, 10, 0) 100%)",
  scrolledHeader: "rgba(10, 10, 10, 0.74)",
  landscapeBg: "linear-gradient(180deg, #0b0b0b 0%, #0a0a0a 100%)",
  chipBg: "rgba(34, 34, 34, 0.72)",
  placeholderGradient: "radial-gradient(circle at 38% 30%, #2c2c2c, #111111)",
  scrim: "rgba(10, 10, 10, 0.58)",
};

const DOT_LIGHT = {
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
  headerFade: "linear-gradient(180deg, rgba(244, 243, 238, 0.96) 0%, rgba(244, 243, 238, 0.82) 70%, rgba(244, 243, 238, 0) 100%)",
  scrolledHeader: "rgba(244, 243, 238, 0.86)",
  landscapeBg: "linear-gradient(180deg, #f4f3ee 0%, #eceae4 100%)",
  chipBg: "rgba(232, 230, 223, 0.86)",
  placeholderGradient: "radial-gradient(circle at 38% 30%, #f7f6f2, #dedcd4)",
  scrim: "rgba(20, 20, 18, 0.32)",
};

export const COLOR_PALETTES = [
  { id: "divine", label: "Divine", color: "#F2F2EE" },
  { id: "soft-pink", label: "Soft Pink", color: "#F8C8DC" },
  { id: "soft-lavender", label: "Soft Lavender", color: "#E6D6F8" },
  { id: "soft-mint", label: "Soft Mint", color: "#CDEFE0" },
  { id: "soft-peach", label: "Soft Peach", color: "#FDE0CF" },
  { id: "soft-sky", label: "Soft Sky", color: "#D4EAF8" },
  { id: "rose", label: "Rose", color: "#FF8FA3" },
  { id: "coral", label: "Coral", color: "#FF7F6E" },
  { id: "red", label: "Red", color: "#EF4444" },
  { id: "crimson", label: "Crimson", color: "#DC143C" },
  { id: "rust", label: "Rust", color: "#C65D3B" },
  { id: "orange", label: "Orange", color: "#FF9F43" },
  { id: "amber", label: "Amber", color: "#FFB020" },
  { id: "gold", label: "Gold", color: "#E6B422" },
  { id: "yellow", label: "Yellow", color: "#FDE047" },
  { id: "lemon", label: "Lemon", color: "#FFF3A3" },
  { id: "lime", label: "Lime", color: "#A3E635" },
  { id: "green", label: "Green", color: "#22C55E" },
  { id: "emerald", label: "Emerald", color: "#10B981" },
  { id: "forest", label: "Forest", color: "#4F7942" },
  { id: "sage", label: "Sage", color: "#A3B18A" },
  { id: "olive", label: "Olive", color: "#9CA65A" },
  { id: "mint", label: "Mint", color: "#B8F2D8" },
  { id: "teal", label: "Teal", color: "#14B8A6" },
  { id: "turquoise", label: "Turquoise", color: "#2DD4BF" },
  { id: "cyan", label: "Cyan", color: "#22D3EE" },
  { id: "ice", label: "Ice", color: "#CFFAFE" },
  { id: "sky", label: "Sky", color: "#38BDF8" },
  { id: "azure", label: "Azure", color: "#3B82F6" },
  { id: "blue", label: "Blue", color: "#2563EB" },
  { id: "ocean", label: "Ocean", color: "#3A7CA5" },
  { id: "indigo", label: "Indigo", color: "#6366F1" },
  { id: "periwinkle", label: "Periwinkle", color: "#C3D0FF" },
  { id: "violet", label: "Violet", color: "#8B5CF6" },
  { id: "purple", label: "Purple", color: "#A855F7" },
  { id: "orchid", label: "Orchid", color: "#E5B8F4" },
  { id: "magenta", label: "Magenta", color: "#D946EF" },
  { id: "fuchsia", label: "Fuchsia", color: "#E879F9" },
  { id: "plum", label: "Plum", color: "#B05C9E" },
  { id: "peach", label: "Peach", color: "#FFCBA4" },
  { id: "apricot", label: "Apricot", color: "#FBCEB1" },
  { id: "rose-gold", label: "Rose Gold", color: "#E8B4A0" },
  { id: "sand", label: "Sand", color: "#E7D7B8" },
  { id: "latte", label: "Latte", color: "#D9B99B" },
  { id: "cocoa", label: "Cocoa", color: "#A67C52" },
  { id: "tan", label: "Tan", color: "#D2B48C" },
  { id: "slate", label: "Slate", color: "#708090" },
  { id: "graphite", label: "Graphite", color: "#6B7280" },
  { id: "steel", label: "Steel", color: "#9CA3AF" },
] as const;

export type ColorPaletteId = (typeof COLOR_PALETTES)[number]["id"];
export type ThemePalette = typeof DOT_DARK;

function parseHex(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  const value = clean.length === 3
    ? clean.split("").map((c) => c + c).join("")
    : clean;
  return [
    parseInt(value.slice(0, 2), 16),
    parseInt(value.slice(2, 4), 16),
    parseInt(value.slice(4, 6), 16),
  ];
}

function toHex(rgb: [number, number, number]): string {
  const clampByte = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return `#${rgb.map((n) => clampByte(n).toString(16).padStart(2, "0")).join("")}`;
}

function rgbToHsl([r, g, b]: [number, number, number]): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l * 100];
  const d = max - min;
  const sat = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) / 6;
  else if (max === gn) h = ((bn - rn) / d + 2) / 6;
  else h = ((rn - gn) / d + 4) / 6;
  return [h * 360, sat * 100, l * 100];
}

function hslToHex(h: number, s: number, l: number): string {
  const hue = ((h % 360) + 360) % 360;
  const sn = Math.max(0, Math.min(100, s)) / 100;
  const ln = Math.max(0, Math.min(100, l)) / 100;
  const c = (1 - Math.abs(2 * ln - 1)) * sn;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = ln - c / 2;
  let r = 0, g = 0, b = 0;
  if (hue < 60) [r, g, b] = [c, x, 0];
  else if (hue < 120) [r, g, b] = [x, c, 0];
  else if (hue < 180) [r, g, b] = [0, c, x];
  else if (hue < 240) [r, g, b] = [0, x, c];
  else if (hue < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return toHex([(r + m) * 255, (g + m) * 255, (b + m) * 255]);
}

function alpha(hex: string, opacity: number): string {
  const [r, g, b] = parseHex(hex);
  return `rgba(${r}, ${g}, ${b}, ${opacity})`;
}

function buildSoftPinkPalette(): ThemePalette {
  const soft = COLOR_PALETTES[0].color;
  return {
    ...DOT_LIGHT,
    bg: soft,
    surface: "#FBD9E7",
    card: "#FBD9E7",
    text: "#2B1A22",
    textSecondary: "#72505F",
    accent: "#FFFCFE",
    accentText: "#FFF7FB",
    onAccent: "#3A1E2B",
    onAccentFill: "rgba(58, 30, 43, 0.10)",
    onAccentSoft: "rgba(58, 30, 43, 0.68)",
    dangerText: "#B42332",
    warnText: "#9A6500",
    infoText: "#2B6CB0",
    okText: "#237A4B",
    frostTint: "rgba(255, 245, 250, 0.45)",
    border: "#E7ADC4",
    recessed: "#F2BDD1",
    float: "#FCDDE9",
    knob: "#FAD2E2",
    panelDark: "#F5C1D6",
    shadowUp: "inset 0px 1px 0px rgba(255,255,255,0.85), 0px 0px 0px 1px rgba(122,60,84,0.10), 0px 8px 16px rgba(122,60,84,0.12)",
    shadowDn: "inset 0px 2px 5px rgba(122,60,84,0.14), inset 0px -1px 0px rgba(255,255,255,0.8)",
    shadowFloat: "inset 0px 1px 0px rgba(255,255,255,0.85), 0px 0px 0px 1px rgba(122,60,84,0.10), 0px 12px 26px rgba(122,60,84,0.18)",
    shadowKnob: "inset 0px 1px 0px rgba(255,255,255,0.85), 0px 3px 8px rgba(122,60,84,0.18)",
    shadowWell: "inset 0px 2px 5px rgba(122,60,84,0.14), inset 0px -1px 0px rgba(255,255,255,0.7)",
    skeleton: "rgba(255, 252, 254, 0.38)",
    glassChrome: "rgba(250, 213, 228, 0.86)",
    glassIdle: "rgba(251, 220, 233, 0.72)",
    glassPanel: "rgba(252, 226, 237, 0.94)",
    glassMenu: "rgba(253, 232, 241, 0.96)",
    glassHover: "rgba(255, 244, 249, 0.92)",
    glassBorder: "rgba(122, 60, 84, 0.16)",
    glassBorderSoft: "rgba(122, 60, 84, 0.10)",
    glassBorderStrong: "rgba(122, 60, 84, 0.26)",
    glassFill: "rgba(255, 252, 254, 0.32)",
    glassFillSoft: "rgba(255, 252, 254, 0.22)",
    glassFillStrong: "rgba(255, 252, 254, 0.45)",
    glassFillStronger: "rgba(255, 252, 254, 0.60)",
    glassFillActive: "rgba(255, 252, 254, 0.50)",
    inkBright: "rgba(43, 26, 34, 0.86)",
    inkSoft: "rgba(43, 26, 34, 0.62)",
    inkMuted: "rgba(43, 26, 34, 0.46)",
    inkFaint: "rgba(43, 26, 34, 0.38)",
    scrollThumb: "rgba(122, 60, 84, 0.22)",
    chromeHover: "#F9D2E2",
    accentHover: "#FFFFFF",
    vinyl1: "#FBE0EB",
    vinyl2: "#F5C7D9",
    vinyl3: "#EAB0C8",
    vinylBg: "#F7CEDF",
    vinylRing: "rgba(122, 60, 84, 0.16)",
    glassShadow: "0 24px 60px rgba(122, 60, 84, 0.20)",
    menuShadow: "0 12px 28px rgba(122, 60, 84, 0.18)",
    toastBg: "rgba(253, 238, 245, 0.97)",
    toastBorder: "rgba(122, 60, 84, 0.12)",
    cardGradient: "linear-gradient(160deg, #FDEAF2 0%, #FBD9E7 58%, #F8CCDF 100%)",
    tileGradient: "linear-gradient(160deg, #FDE8F1 0%, #FAD5E5 100%)",
    popoverGradient: "linear-gradient(165deg, rgba(253, 238, 246, 0.98), rgba(250, 219, 232, 0.98))",
    skeletonGradient: "linear-gradient(100deg, #F7C9DB 30%, #FBE0EB 50%, #F7C9DB 70%)",
    artBg: "#F7CCDE",
    headerFade: "linear-gradient(180deg, rgba(248, 200, 220, 0.94) 0%, rgba(248, 200, 220, 0.78) 70%, rgba(248, 200, 220, 0) 100%)",
    scrolledHeader: "rgba(248, 200, 220, 0.86)",
    landscapeBg: "linear-gradient(180deg, #F8CCDF 0%, #F8C8DC 100%)",
    chipBg: "rgba(255, 250, 252, 0.42)",
    placeholderGradient: "radial-gradient(circle at 38% 30%, #FDE8F1, #F4BBD2)",
    scrim: "rgba(70, 32, 48, 0.30)",
  };
}

function buildPalette(base: ThemePalette, palette: (typeof COLOR_PALETTES)[number], mode: "dark" | "light"): ThemePalette {
  if (palette.id === "soft-pink") return buildSoftPinkPalette();
  if (palette.id === "divine") return base;
  const dark = mode === "dark";
  const [h, rawSat] = rgbToHsl(parseHex(palette.color));
  const sat = Math.max(32, Math.min(82, rawSat));
  const tint = (satScale: number, light: number) => hslToHex(h, sat * satScale, light);
  const bg = dark ? tint(0.34, 7) : tint(0.72, 95);
  const surface = dark ? tint(0.30, 11) : tint(0.45, 99);
  const surfaceSoft = dark ? tint(0.32, 14) : tint(0.45, 97);
  const border = dark ? tint(0.30, 21) : tint(0.42, 86);
  const recessed = dark ? tint(0.28, 5) : tint(0.45, 91);
  const float = dark ? tint(0.28, 13) : tint(0.35, 100);
  const knob = dark ? tint(0.28, 16) : tint(0.40, 97);
  const panelDark = dark ? tint(0.28, 9) : tint(0.42, 92);
  const accent = palette.color;
  const accentText = dark ? tint(0.88, 78) : tint(0.78, 47);
  const onAccent = dark ? tint(0.42, 9) : tint(0.46, 15);
  return {
    ...base,
    bg,
    surface,
    card: surface,
    text: dark ? tint(0.16, 95) : tint(0.26, 11),
    textSecondary: dark ? tint(0.14, 62) : tint(0.14, 39),
    accent,
    accentText,
    onAccent,
    onAccentFill: alpha(onAccent, 0.10),
    onAccentSoft: alpha(onAccent, 0.68),
    border,
    recessed,
    float,
    knob,
    panelDark,
    skeleton: alpha(palette.color, dark ? 0.10 : 0.24),
    glassChrome: alpha(surface, dark ? 0.82 : 0.86),
    glassIdle: alpha(surfaceSoft, dark ? 0.56 : 0.72),
    glassPanel: alpha(surface, dark ? 0.90 : 0.96),
    glassMenu: alpha(tint(0.26, dark ? 13 : 100), dark ? 0.95 : 0.97),
    glassHover: alpha(tint(0.32, dark ? 17 : 97), dark ? 0.86 : 0.98),
    chromeHover: dark ? tint(0.32, 17) : tint(0.45, 95),
    accentHover: dark ? tint(0.95, 88) : tint(0.92, 86),
    vinyl1: dark ? tint(0.18, 13) : tint(0.35, 96),
    vinyl2: dark ? tint(0.18, 8) : tint(0.35, 90),
    vinyl3: dark ? tint(0.16, 5) : tint(0.35, 84),
    vinylBg: dark ? tint(0.18, 10) : tint(0.35, 93),
    toastBg: alpha(tint(0.28, dark ? 13 : 100), dark ? 0.94 : 0.96),
    cardGradient: dark
      ? `linear-gradient(160deg, ${tint(0.34, 14)} 0%, ${tint(0.28, 10)} 58%, ${tint(0.24, 8)} 100%)`
      : `linear-gradient(160deg, ${tint(0.30, 100)} 0%, ${tint(0.45, 98)} 58%, ${tint(0.52, 95)} 100%)`,
    tileGradient: dark
      ? `linear-gradient(160deg, ${tint(0.32, 13)} 0%, ${tint(0.26, 9)} 100%)`
      : `linear-gradient(160deg, ${tint(0.30, 100)} 0%, ${tint(0.48, 96)} 100%)`,
    popoverGradient: dark
      ? `linear-gradient(165deg, ${alpha(tint(0.32, 14), 0.96)}, ${alpha(tint(0.26, 10), 0.96)})`
      : `linear-gradient(165deg, ${alpha(tint(0.35, 100), 0.98)}, ${alpha(tint(0.50, 96), 0.98)})`,
    skeletonGradient: dark
      ? `linear-gradient(100deg, ${tint(0.26, 13)} 30%, ${tint(0.32, 18)} 50%, ${tint(0.26, 13)} 70%)`
      : `linear-gradient(100deg, ${tint(0.42, 95)} 30%, ${tint(0.45, 92)} 50%, ${tint(0.42, 95)} 70%)`,
    artBg: dark ? tint(0.30, 11) : tint(0.45, 96),
    headerFade: `linear-gradient(180deg, ${alpha(bg, 0.94)} 0%, ${alpha(bg, 0.78)} 70%, ${alpha(bg, 0)} 100%)`,
    scrolledHeader: alpha(bg, dark ? 0.74 : 0.86),
    landscapeBg: `linear-gradient(180deg, ${tint(0.36, dark ? 8 : 96)} 0%, ${bg} 100%)`,
    chipBg: alpha(tint(0.38, dark ? 16 : 96), dark ? 0.72 : 0.86),
    placeholderGradient: `radial-gradient(circle at 38% 30%, ${tint(0.48, dark ? 17 : 97)}, ${tint(0.38, dark ? 10 : 93)})`,
  };
}

export interface ThemeSettings {
  theme?: string;
  theme_mode?: string;
  player_theme?: string;
  color_palette?: string;
  bg_blur?: string;
  compact_mode?: boolean;
  material_dark?: boolean;
  material_accent?: string;
  pop_theme?: string;
  pop_follow_system?: boolean;
  pop_line?: string;
  pop_shadow?: string;
  pop_shadow_color?: string;
  pop_pattern?: string;
}

export type SurfaceTheme = "dot" | "material" | "pop" | "fluid";

export interface AccentShade {
  accent: string;
  onAccent: string;
}

export const ACCENTS: Record<string, { dark: AccentShade; light: AccentShade }> = {
  green: { dark: { accent: "#1DB954", onAccent: "#000000" }, light: { accent: "#12833A", onAccent: "#FFFFFF" } },
  blue: { dark: { accent: "#4C8DFF", onAccent: "#FFFFFF" }, light: { accent: "#1D63D8", onAccent: "#FFFFFF" } },
  purple: { dark: { accent: "#A98BFF", onAccent: "#000000" }, light: { accent: "#7339E6", onAccent: "#FFFFFF" } },
  pink: { dark: { accent: "#F472B6", onAccent: "#000000" }, light: { accent: "#C2337A", onAccent: "#FFFFFF" } },
  red: { dark: { accent: "#F2545B", onAccent: "#000000" }, light: { accent: "#CF2E36", onAccent: "#FFFFFF" } },
  orange: { dark: { accent: "#FB923C", onAccent: "#000000" }, light: { accent: "#C2560C", onAccent: "#FFFFFF" } },
  yellow: { dark: { accent: "#FACC15", onAccent: "#000000" }, light: { accent: "#A16207", onAccent: "#FFFFFF" } },
  teal: { dark: { accent: "#2DD4BF", onAccent: "#000000" }, light: { accent: "#0F8A7E", onAccent: "#FFFFFF" } },
  mono: { dark: { accent: "#F2F2F2", onAccent: "#000000" }, light: { accent: "#161616", onAccent: "#FFFFFF" } },
  lime: { dark: { accent: "#A3E635", onAccent: "#000000" }, light: { accent: "#4D7C0F", onAccent: "#FFFFFF" } },
  emerald: { dark: { accent: "#34D399", onAccent: "#000000" }, light: { accent: "#047857", onAccent: "#FFFFFF" } },
  cyan: { dark: { accent: "#22D3EE", onAccent: "#000000" }, light: { accent: "#0E7490", onAccent: "#FFFFFF" } },
  sky: { dark: { accent: "#38BDF8", onAccent: "#000000" }, light: { accent: "#0369A1", onAccent: "#FFFFFF" } },
  indigo: { dark: { accent: "#818CF8", onAccent: "#000000" }, light: { accent: "#4338CA", onAccent: "#FFFFFF" } },
  violet: { dark: { accent: "#C4B5FD", onAccent: "#000000" }, light: { accent: "#6D28D9", onAccent: "#FFFFFF" } },
  magenta: { dark: { accent: "#F0ABFC", onAccent: "#000000" }, light: { accent: "#A21CAF", onAccent: "#FFFFFF" } },
  rose: { dark: { accent: "#FDA4AF", onAccent: "#000000" }, light: { accent: "#BE123C", onAccent: "#FFFFFF" } },
  coral: { dark: { accent: "#FF8A7A", onAccent: "#000000" }, light: { accent: "#C2412D", onAccent: "#FFFFFF" } },
  amber: { dark: { accent: "#FBBF24", onAccent: "#000000" }, light: { accent: "#B45309", onAccent: "#FFFFFF" } },
  gold: { dark: { accent: "#EAB308", onAccent: "#000000" }, light: { accent: "#854D0E", onAccent: "#FFFFFF" } },
  limegreen: { dark: { accent: "#84CC16", onAccent: "#000000" }, light: { accent: "#3F6212", onAccent: "#FFFFFF" } },
  turquoise: { dark: { accent: "#5EEAD4", onAccent: "#000000" }, light: { accent: "#0F766E", onAccent: "#FFFFFF" } },
  azure: { dark: { accent: "#60A5FA", onAccent: "#000000" }, light: { accent: "#1D4ED8", onAccent: "#FFFFFF" } },
  plum: { dark: { accent: "#D8B4FE", onAccent: "#000000" }, light: { accent: "#7E22CE", onAccent: "#FFFFFF" } },
  rust: { dark: { accent: "#FB923C", onAccent: "#000000" }, light: { accent: "#9A3412", onAccent: "#FFFFFF" } },
  cocoa: { dark: { accent: "#D6B48C", onAccent: "#000000" }, light: { accent: "#78350F", onAccent: "#FFFFFF" } },
};

export const MATERIAL_ACCENT_ORDER = [
  "green", "blue", "purple", "pink", "red", "orange", "yellow", "teal", "mono",
  "lime", "emerald", "cyan", "sky", "indigo", "violet", "magenta", "rose", "coral",
  "amber", "gold", "limegreen", "turquoise", "azure", "plum", "rust", "cocoa",
] as const;
export type MaterialAccentId = (typeof MATERIAL_ACCENT_ORDER)[number];

export const POP_ACCENTS = {
  lime: "#D4F25A",
  lilac: "#A98BF5",
  yellow: "#FFD23F",
  coral: "#FF7A59",
  pink: "#FF9BD0",
  sky: "#7CC8F8",
  mint: "#6FE3A5",
} as const;

export type PopThemeId =
  | "paper" | "lilac" | "lemon" | "bubblegum" | "sky" | "mint" | "night" | "grape"
  | "rose" | "coral" | "peach" | "butter" | "lavender" | "ocean" | "forest" | "teal"
  | "sand" | "coffee" | "midnight" | "plum" | "ember";
export const POP_THEME_ORDER: PopThemeId[] = [
  "paper", "lilac", "lemon", "bubblegum", "sky", "mint", "night", "grape",
  "rose", "coral", "peach", "butter", "lavender", "ocean", "forest", "teal",
  "sand", "coffee", "midnight", "plum", "ember",
];
export const POP_THEME_NAMES: Record<PopThemeId, string> = {
  paper: "Paper",
  lilac: "Lilac",
  lemon: "Lemon",
  bubblegum: "Bubblegum",
  sky: "Sky",
  mint: "Mint",
  night: "Night",
  grape: "Grape",
  rose: "Rose",
  coral: "Coral",
  peach: "Peach",
  butter: "Butter",
  lavender: "Lavender",
  ocean: "Ocean",
  forest: "Forest",
  teal: "Teal",
  sand: "Sand",
  coffee: "Coffee",
  midnight: "Midnight",
  plum: "Plum",
  ember: "Ember",
};
export type PopLine = "thin" | "bold" | "chunky";
export type PopShadow = "none" | "short" | "long";
export type PopShadowColor = "ink" | "accent";
export type PopPattern = "plain" | "dots" | "grid";
export const POP_LINES: PopLine[] = ["thin", "bold", "chunky"];
export const POP_SHADOWS: PopShadow[] = ["none", "short", "long"];
export const POP_SHADOW_COLORS: PopShadowColor[] = ["ink", "accent"];
export const POP_PATTERNS: PopPattern[] = ["plain", "dots", "grid"];
export const POP_LINE_WIDTH: Record<PopLine, number> = { thin: 1.5, bold: 2.5, chunky: 3.5 };
export const POP_SHADOW_OFFSET: Record<PopShadow, number> = { none: 0, short: 4, long: 7 };

interface SkinColors {
  bg: string;
  surface: string;
  card: string;
  text: string;
  textSecondary: string;
  accent: string;
  accentText: string;
  onAccent: string;
  border: string;
  skeleton: string;
  glass: string;
  glassRgb: string;
  glassTint: string;
  switchOff: string;
}

const popLight = (bg: string, textSecondary: string, accent: string, accentText: string): SkinColors => ({
  bg,
  surface: "#FFFFFF",
  card: "#FFFFFF",
  text: "#111111",
  textSecondary,
  accent,
  accentText,
  onAccent: "#111111",
  border: "#111111",
  skeleton: "rgba(17,17,17,0.10)",
  glass: "#FFFFFF",
  glassRgb: "255,255,255",
  glassTint: "light",
  switchOff: "#E4E2DA",
});

const popDark = (bg: string, surface: string, text: string, textSecondary: string, accent: string): SkinColors => ({
  bg,
  surface,
  card: surface,
  text,
  textSecondary,
  accent,
  accentText: accent,
  onAccent: "#111111",
  border: text,
  skeleton: "rgba(244,244,240,0.08)",
  glass: surface,
  glassRgb: "34,34,38",
  glassTint: "dark",
  switchOff: "#3A3A40",
});

export const POP_THEMES: Record<PopThemeId, SkinColors> = {
  paper: popLight("#FBFAF5", "#5A5A5A", POP_ACCENTS.lime, "#4D6600"),
  lilac: popLight("#A98BF5", "#33265A", POP_ACCENTS.lime, "#111111"),
  lemon: popLight("#FFD23F", "#5A4A10", POP_ACCENTS.coral, "#A8320F"),
  bubblegum: popLight("#FF9BD0", "#5E2445", POP_ACCENTS.yellow, "#111111"),
  sky: popLight("#7CC8F8", "#173F5C", POP_ACCENTS.yellow, "#111111"),
  mint: popLight("#6FE3A5", "#174D31", POP_ACCENTS.lilac, "#4B2BA8"),
  night: popDark("#161618", "#222226", "#F4F4F0", "#A4A4A0", POP_ACCENTS.lime),
  grape: popDark("#1E1530", "#2C2145", "#F4F0FF", "#B2A6D6", POP_ACCENTS.pink),
  rose: popLight("#FFB3C6", "#5C2033", POP_ACCENTS.coral, "#A8320F"),
  coral: popLight("#FF8F80", "#5A1F18", POP_ACCENTS.yellow, "#111111"),
  peach: popLight("#FFD1A9", "#5A3410", POP_ACCENTS.lilac, "#4B2BA8"),
  butter: popLight("#FFF1A8", "#5A4A10", POP_ACCENTS.coral, "#A8320F"),
  lavender: popLight("#D6C4FF", "#3A2A66", POP_ACCENTS.lime, "#4D6600"),
  ocean: popLight("#8FD3F4", "#0B3A5C", POP_ACCENTS.yellow, "#111111"),
  forest: popLight("#9ED9B4", "#14402A", POP_ACCENTS.yellow, "#111111"),
  teal: popLight("#7FE3DC", "#0E4744", POP_ACCENTS.coral, "#A8320F"),
  sand: popLight("#F0DFC0", "#57452A", POP_ACCENTS.coral, "#A8320F"),
  coffee: popDark("#2A211C", "#3A2D26", "#F7EFE8", "#B8A79A", POP_ACCENTS.yellow),
  midnight: popDark("#111827", "#1F2937", "#F0F4FF", "#A8B3CF", POP_ACCENTS.pink),
  plum: popDark("#2B1530", "#3D2145", "#FAF0FF", "#C4A9CE", POP_ACCENTS.yellow),
  ember: popDark("#2A1512", "#3D211C", "#FFF1EC", "#C9A69D", POP_ACCENTS.lime),
};

export const POP_DARK = POP_THEMES.night;

interface SkinLook {
  up: string;
  upShadow?: string;
  dn: string;
  dnShadow?: string;
  float: string;
  floatShadow: string;
  onImage: string;
  well: string;
  wellShadow?: string;
  panelDark: string;
  tint: string;
  tonal: string;
  knob: string;
  knobShadow?: string;
}

function isLightBg(hex: string) {
  const n = parseInt(hex.slice(1, 7), 16);
  return (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255 > 0.55;
}

function materialRgb(hex: string) {
  const [r, g, b] = parseHex(hex);
  return `${r},${g},${b}`;
}

const materialCache = new Map<string, { colors: SkinColors; look: SkinLook }>();
function materialSkin(seed: string, dark: boolean): { colors: SkinColors; look: SkinLook } {
  const key = `${seed}${dark ? "d" : "l"}`;
  const hit = materialCache.get(key);
  if (hit) return hit;
  const s = new SchemeTonalSpot(Hct.fromInt(argbFromHex(seed)), dark, 0);
  const c = (role: { getArgb: (scheme: SchemeTonalSpot) => number }) =>
    hexFromArgb(role.getArgb(s));
  const container = c(M.surfaceContainer);
  const high = c(M.surfaceContainerHigh);
  const highest = c(M.surfaceContainerHighest);
  const colors: SkinColors = {
    bg: c(M.surface),
    surface: container,
    card: container,
    text: c(M.onSurface),
    textSecondary: c(M.onSurfaceVariant),
    accent: c(M.primary),
    accentText: c(M.primary),
    onAccent: c(M.onPrimary),
    border: c(M.outlineVariant),
    skeleton: dark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.08)",
    glass: high,
    glassRgb: materialRgb(high),
    glassTint: dark ? "dark" : "light",
    switchOff: highest,
  };
  const look: SkinLook = {
    up: container,
    dn: high,
    float: highest,
    floatShadow: dark
      ? "0px 2px 6px rgba(0,0,0,0.5), 0px 8px 20px rgba(0,0,0,0.4)"
      : "0px 2px 6px rgba(0,0,0,0.16), 0px 8px 20px rgba(0,0,0,0.12)",
    onImage: "rgba(0,0,0,0.4)",
    well: c(M.primary),
    knob: c(M.secondaryContainer),
    tint: c(M.primaryContainer),
    panelDark: dark ? container : hexFromArgb(M.surfaceContainer.getArgb(new SchemeTonalSpot(Hct.fromInt(argbFromHex(seed)), true, 0))),
    tonal: c(M.secondaryContainer),
  };
  const out = { colors, look };
  materialCache.set(key, out);
  return out;
}

function popSystemTheme(scheme: "light" | "dark"): PopThemeId {
  return scheme === "dark" ? "night" : "paper";
}

function buildFlatPalette(
  base: ThemePalette,
  colors: SkinColors,
  look: SkinLook,
  dark: boolean,
): ThemePalette {
  const bg = colors.bg;
  const surface = colors.surface;
  const text = colors.text;
  const border = colors.border;
  const accent = colors.accent;
  const accentText = colors.accentText;
  const onAccent = colors.onAccent;
  return {
    ...base,
    bg,
    surface,
    card: colors.card,
    text,
    textSecondary: colors.textSecondary,
    accent,
    accentText,
    onAccent,
    onAccentFill: alpha(onAccent, 0.10),
    onAccentSoft: alpha(onAccent, 0.68),
    border,
    switchOff: colors.switchOff,
    recessed: look.dn,
    float: look.float,
    knob: look.knob,
    panelDark: look.panelDark,
    shadowUp: look.upShadow ?? "none",
    shadowDn: look.dnShadow ?? "none",
    shadowFloat: look.floatShadow,
    shadowKnob: look.knobShadow ?? "none",
    shadowWell: look.wellShadow ?? "none",
    skeleton: colors.skeleton,
    glassChrome: look.up,
    glassIdle: look.up,
    glassPanel: look.up,
    glassMenu: look.float,
    glassHover: look.tonal,
    glassBorder: border,
    glassBorderSoft: border,
    glassBorderStrong: border,
    glassFill: look.tonal,
    glassFillSoft: look.up,
    glassFillStrong: look.dn,
    glassFillStronger: look.dn,
    glassFillActive: look.well,
    inkBright: alpha(text, 0.82),
    inkSoft: alpha(text, 0.58),
    inkMuted: alpha(text, 0.46),
    inkFaint: alpha(text, 0.42),
    scrollThumb: alpha(text, 0.20),
    chromeHover: look.tonal,
    accentHover: accent,
    vinyl1: dark ? alpha(text, 0.12) : lighten(surface, 0.05),
    vinyl2: dark ? alpha(text, 0.05) : darken(surface, 0.08),
    vinyl3: dark ? alpha(text, 0.02) : darken(surface, 0.16),
    vinylBg: dark ? look.dn : look.dn,
    vinylRing: border,
    glassShadow: look.floatShadow,
    menuShadow: look.floatShadow,
    toastBg: look.float,
    toastBorder: border,
    cardGradient: `linear-gradient(160deg, ${look.up} 0%, ${look.up} 100%)`,
    tileGradient: `linear-gradient(160deg, ${look.up} 0%, ${look.up} 100%)`,
    popoverGradient: `linear-gradient(165deg, ${look.float}, ${look.float})`,
    skeletonGradient: dark
      ? `linear-gradient(100deg, ${look.up} 30%, ${look.dn} 50%, ${look.up} 70%)`
      : `linear-gradient(100deg, ${look.up} 30%, ${look.dn} 50%, ${look.up} 70%)`,
    artBg: look.up,
    headerFade: `linear-gradient(180deg, ${alpha(bg, 0.94)} 0%, ${alpha(bg, 0.78)} 70%, ${alpha(bg, 0)} 100%)`,
    scrolledHeader: alpha(bg, 0.86),
    landscapeBg: bg,
    chipBg: look.tonal,
    placeholderGradient: `linear-gradient(160deg, ${look.up} 0%, ${look.dn} 100%)`,
    scrim: "rgba(0,0,0,0.42)",
  };
}

function lighten(hex: string, amount: number): string {
  const [r, g, b] = parseHex(hex);
  return toHex([r + (255 - r) * amount, g + (255 - g) * amount, b + (255 - b) * amount]);
}

function darken(hex: string, amount: number): string {
  const [r, g, b] = parseHex(hex);
  return toHex([r * (1 - amount), g * (1 - amount), b * (1 - amount)]);
}

function normalizeSurfaceTheme(value: string | undefined): SurfaceTheme {
  return value === "material" || value === "pop" || value === "fluid" ? value : "dot";
}

function normalizePopTheme(value: string | undefined): PopThemeId {
  return POP_THEME_ORDER.includes(value as PopThemeId) ? (value as PopThemeId) : "paper";
}

export function resolveThemeMode(mode: string | undefined, _theme?: string): "dark" | "light" {
  if (mode === "light") return "light";
  if (mode === "dark") return "dark";
  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
  }
  return "dark";
}

export function applyTheme(settings?: ThemeSettings | null) {
  if (typeof document === "undefined") return;
  const rootEl = document.documentElement;
  const root = rootEl.style;
  const surfaceTheme = normalizeSurfaceTheme(settings?.theme);
  const previousLook = `${rootEl.dataset.themeMode}|${rootEl.dataset.theme}|${rootEl.dataset.colorPalette}|${rootEl.dataset.materialAccent}|${rootEl.dataset.popTheme}`;

  let resolved = resolveThemeMode(settings?.theme_mode, settings?.theme);
  let palette: ThemePalette;
  let effectiveMode: "dark" | "light";
  let extras = {
    surfaceUp: "",
    surfaceDn: "",
    surfaceFloat: "",
    surfaceTonal: "",
    surfaceWell: "",
    surfaceTint: "",
    onImage: "",
    popInk: "",
    popLine: "0px",
    popOffset: "0px",
    popShadow: "transparent",
    popFill: "",
    popOn: "0",
    popPattern: "plain",
  };

  const selectedPalette = COLOR_PALETTES.find((entry) => entry.id === settings?.color_palette)
    ?? COLOR_PALETTES.find((entry) => entry.id === "divine")
    ?? COLOR_PALETTES[0];
  let paletteId = selectedPalette.id;
  let materialAccent = "green";
  let popTheme: PopThemeId = "paper";

  if (surfaceTheme === "material") {
    materialAccent = MATERIAL_ACCENT_ORDER.includes(settings?.material_accent as MaterialAccentId)
      ? (settings!.material_accent as string)
      : "green";
    resolved = settings?.material_dark ? "dark" : "light";
    const dark = resolved === "dark";
    const seed = ACCENTS[materialAccent]?.dark.accent ?? ACCENTS.green.dark.accent;
    const skin = materialSkin(seed, dark);
    palette = buildFlatPalette(dark ? DOT_DARK : DOT_LIGHT, skin.colors, skin.look, dark);
    effectiveMode = dark ? "dark" : "light";
    extras = {
      surfaceUp: skin.look.up,
      surfaceDn: skin.look.dn,
      surfaceFloat: skin.look.float,
      surfaceTonal: skin.look.tonal,
      surfaceWell: skin.look.well,
      surfaceTint: skin.look.tint,
      onImage: skin.look.onImage,
      popInk: skin.colors.border,
      popLine: "0px",
      popOffset: "0px",
      popShadow: "transparent",
      popFill: skin.colors.surface,
      popOn: "0",
      popPattern: "plain",
    };
    paletteId = materialAccent;
  } else if (surfaceTheme === "pop") {
    const followSystem = !!settings?.pop_follow_system;
    const requested = normalizePopTheme(settings?.pop_theme);
    const systemScheme = resolveThemeMode("system");
    popTheme = followSystem ? popSystemTheme(systemScheme) : requested;
    const colors = POP_THEMES[popTheme];
    const dark = !isLightBg(colors.bg);
    effectiveMode = dark ? "dark" : "light";
    resolved = effectiveMode;
    const line = POP_LINES.includes(settings?.pop_line as PopLine)
      ? (settings!.pop_line as PopLine)
      : "bold";
    const shadow = POP_SHADOWS.includes(settings?.pop_shadow as PopShadow)
      ? (settings!.pop_shadow as PopShadow)
      : "short";
    const shadowColor = settings?.pop_shadow_color === "accent" ? "accent" : "ink";
    const pattern = POP_PATTERNS.includes(settings?.pop_pattern as PopPattern)
      ? (settings!.pop_pattern as PopPattern)
      : "plain";
    const linePx = POP_LINE_WIDTH[line];
    const offset = POP_SHADOW_OFFSET[shadow];
    const shadowCol = shadowColor === "accent" ? colors.accent : colors.border;
    const raisedOffset = offset ? Math.max(3, Math.round(offset * 0.75)) : 0;
    const shadowStyle = raisedOffset
      ? `${raisedOffset}px ${raisedOffset}px 0px ${shadowCol}`
      : "none";
    const look: SkinLook = {
      up: colors.surface,
      upShadow: shadowStyle,
      dn: colors.surface,
      dnShadow: "none",
      float: colors.surface,
      floatShadow: offset ? `${offset}px ${offset}px 0px ${shadowCol}` : "none",
      onImage: "rgba(0,0,0,0.4)",
      well: colors.accent,
      wellShadow: "none",
      panelDark: popTheme === "night" || popTheme === "grape" ? colors.surface : POP_DARK.surface,
      tint: colors.surface,
      tonal: colors.surface,
      knob: colors.surface,
    };
    palette = buildFlatPalette(dark ? DOT_DARK : DOT_LIGHT, colors, look, dark);
    palette.glassShadow = "none";
    palette.menuShadow = shadowStyle === "none" ? "none" : `${offset}px ${offset}px 0px ${shadowCol}`;
    palette.cardGradient = `linear-gradient(160deg, ${colors.surface} 0%, ${colors.surface} 100%)`;
    palette.tileGradient = `linear-gradient(160deg, ${colors.surface} 0%, ${colors.surface} 100%)`;
    palette.popoverGradient = `linear-gradient(165deg, ${colors.surface}, ${colors.surface})`;
    palette.headerFade = `linear-gradient(180deg, ${alpha(colors.bg, 0.94)} 0%, ${alpha(colors.bg, 0.78)} 70%, ${alpha(colors.bg, 0)} 100%)`;
    extras = {
      surfaceUp: colors.surface,
      surfaceDn: colors.surface,
      surfaceFloat: colors.surface,
      surfaceTonal: colors.surface,
      surfaceWell: colors.accent,
      surfaceTint: colors.surface,
      onImage: "rgba(0,0,0,0.4)",
      popInk: colors.border,
      popLine: `${linePx}px`,
      popOffset: `${offset}px`,
      popShadow: shadowCol,
      popFill: colors.surface,
      popOn: "1",
      popPattern: pattern,
    };
    paletteId = popTheme;
  } else {
    const basePalette = resolved === "light" ? DOT_LIGHT : DOT_DARK;
    palette = buildPalette(basePalette, selectedPalette, resolved);
    effectiveMode = selectedPalette.id === "soft-pink" ? "light" : resolved;
    extras = {
      surfaceUp: palette.surface,
      surfaceDn: palette.recessed,
      surfaceFloat: palette.float,
      surfaceTonal: palette.surface,
      surfaceWell: palette.recessed,
      surfaceTint: palette.surface,
      onImage: effectiveMode === "dark" ? "rgba(0,0,0,0.5)" : "rgba(0,0,0,0.4)",
      popInk: palette.border,
      popLine: "0px",
      popOffset: "0px",
      popShadow: "transparent",
      popFill: palette.surface,
      popOn: "0",
      popPattern: "plain",
    };
  }
  root.setProperty("--bg", palette.bg);
  root.setProperty("--surface", palette.surface);
  root.setProperty("--text", palette.text);
  root.setProperty("--text-2", palette.textSecondary);
  root.setProperty("--accent", palette.accent);
  root.setProperty("--accent-red", palette.accentText);
  root.setProperty("--on-accent", palette.onAccent);
  root.setProperty("--on-accent-fill", palette.onAccentFill);
  root.setProperty("--on-accent-soft", palette.onAccentSoft);
  root.setProperty("--danger-text", palette.dangerText);
  root.setProperty("--warn-text", palette.warnText);
  root.setProperty("--info-text", palette.infoText);
  root.setProperty("--ok-text", palette.okText);
  root.setProperty("--frost-tint", palette.frostTint);
  root.setProperty("--border", palette.border);
  root.setProperty("--recessed", palette.recessed);
  root.setProperty("--float", palette.float);
  root.setProperty("--knob", palette.knob);
  root.setProperty("--panel-dark", palette.panelDark);
  root.setProperty("--shadow-up", palette.shadowUp);
  root.setProperty("--shadow-dn", palette.shadowDn);
  root.setProperty("--shadow-float", palette.shadowFloat);
  root.setProperty("--shadow-knob", palette.shadowKnob);
  root.setProperty("--shadow-well", palette.shadowWell);
  root.setProperty("--skeleton", palette.skeleton);
  root.setProperty("--glass-chrome", palette.glassChrome);
  root.setProperty("--glass-idle", palette.glassIdle);
  root.setProperty("--glass-panel", palette.glassPanel);
  root.setProperty("--glass-menu", palette.glassMenu);
  root.setProperty("--glass-hover", palette.glassHover);
  root.setProperty("--chrome-border", palette.glassBorder);
  root.setProperty("--chrome-border-soft", palette.glassBorderSoft);
  root.setProperty("--chrome-border-strong", palette.glassBorderStrong);
  root.setProperty("--chrome-fill", palette.glassFill);
  root.setProperty("--chrome-fill-soft", palette.glassFillSoft);
  root.setProperty("--chrome-fill-strong", palette.glassFillStrong);
  root.setProperty("--chrome-fill-stronger", palette.glassFillStronger);
  root.setProperty("--chrome-fill-active", palette.glassFillActive);
  root.setProperty("--ink-bright", palette.inkBright);
  root.setProperty("--ink-soft", palette.inkSoft);
  root.setProperty("--ink-muted", palette.inkMuted);
  root.setProperty("--ink-faint", palette.inkFaint);
  root.setProperty("--scroll-thumb", palette.scrollThumb);
  root.setProperty("--chrome-hover", palette.chromeHover);
  root.setProperty("--accent-hover", palette.accentHover);
  root.setProperty("--vinyl-1", palette.vinyl1);
  root.setProperty("--vinyl-2", palette.vinyl2);
  root.setProperty("--vinyl-3", palette.vinyl3);
  root.setProperty("--vinyl-bg", palette.vinylBg);
  root.setProperty("--vinyl-ring", palette.vinylRing);
  root.setProperty("--glass-shadow", palette.glassShadow);
  root.setProperty("--menu-shadow", palette.menuShadow);
  root.setProperty("--toast-bg", palette.toastBg);
  root.setProperty("--toast-border", palette.toastBorder);
  root.setProperty("--card-gradient", palette.cardGradient);
  root.setProperty("--tile-gradient", palette.tileGradient);
  root.setProperty("--popover-gradient", palette.popoverGradient);
  root.setProperty("--skeleton-gradient", palette.skeletonGradient);
  root.setProperty("--art-bg", palette.artBg);
  root.setProperty("--header-fade", palette.headerFade);
  root.setProperty("--scrolled-header", palette.scrolledHeader);
  root.setProperty("--landscape-bg", palette.landscapeBg);
  root.setProperty("--chip-bg", palette.chipBg);
  root.setProperty("--placeholder-gradient", palette.placeholderGradient);
  root.setProperty("--scrim", palette.scrim);
  root.setProperty("--background", palette.bg);
  root.setProperty("--foreground", palette.text);
  root.setProperty("--muted", palette.recessed);
  root.setProperty("--muted-foreground", palette.textSecondary);
  root.setProperty("--faint", palette.textSecondary);
  root.setProperty("--stage", palette.recessed);
  root.setProperty("--code", palette.surface);
  root.setProperty("--brand", palette.accentText);
  root.setProperty("--ring", palette.accentText);
  root.setProperty("--border-strong", palette.border);
  root.setProperty("--surface-up", extras.surfaceUp);
  root.setProperty("--surface-dn", extras.surfaceDn);
  root.setProperty("--surface-float", extras.surfaceFloat);
  root.setProperty("--surface-tonal", extras.surfaceTonal);
  root.setProperty("--surface-well", extras.surfaceWell);
  root.setProperty("--surface-tint", extras.surfaceTint);
  root.setProperty("--on-image", extras.onImage);
  root.setProperty("--pop-ink", extras.popInk);
  root.setProperty("--pop-line", extras.popLine);
  root.setProperty("--pop-offset", extras.popOffset);
  root.setProperty("--pop-shadow", extras.popShadow);
  root.setProperty("--pop-fill", extras.popFill);
  root.setProperty("--pop-pattern", extras.popPattern);
  root.setProperty("--material-glass-rgb", surfaceTheme === "material" ? materialRgb(palette.surface) : "26,26,26");
  const nextLook = `${effectiveMode}|${surfaceTheme}|${paletteId}|${materialAccent}|${popTheme}`;
  const switchingLook = previousLook !== nextLook;
  if (switchingLook) rootEl.dataset.themeSwitching = "on";
  rootEl.dataset.themeMode = effectiveMode;
  rootEl.dataset.theme = surfaceTheme;
  rootEl.dataset.playerTheme = "default";
  rootEl.dataset.colorPalette = paletteId;
  rootEl.dataset.materialAccent = materialAccent;
  rootEl.dataset.popTheme = popTheme;
  rootEl.dataset.popLine = String(settings?.pop_line ?? "bold");
  rootEl.dataset.popShadow = String(settings?.pop_shadow ?? "short");
  rootEl.dataset.popShadowColor = settings?.pop_shadow_color === "accent" ? "accent" : "ink";
  rootEl.dataset.popPattern = extras.popPattern;
  rootEl.dataset.bgBlur = settings?.bg_blur || "medium";
  rootEl.dataset.compact = settings?.compact_mode ? "on" : "off";
  rootEl.style.colorScheme = effectiveMode;
  if (switchingLook) {
    // Commit the new palette in one style pass so glass surface probes never sample a mid-transition colour.
    void rootEl.offsetWidth;
    delete rootEl.dataset.themeSwitching;
  }
  if (settings && typeof localStorage !== "undefined") {
    try {
      localStorage.setItem(
        "divine.theme.cache",
        JSON.stringify({
          theme: surfaceTheme,
          theme_mode: settings.theme_mode,
          color_palette: paletteId,
          material_dark: settings.material_dark,
          material_accent: materialAccent,
          pop_theme: settings.pop_theme,
          pop_follow_system: settings.pop_follow_system,
          pop_line: settings.pop_line,
          pop_shadow: settings.pop_shadow,
          pop_shadow_color: settings.pop_shadow_color,
          pop_pattern: settings.pop_pattern,
          bg_blur: settings.bg_blur,
          compact_mode: settings.compact_mode,
          bootBg: palette.bg,
          bootFg: palette.text,
          bootGlassFill: palette.glassFill,
          bootGlassFillStronger: palette.glassFillStronger,
          bootGlassBorderStrong: palette.glassBorderStrong,
        }),
      );
    } catch {}
  }
}
