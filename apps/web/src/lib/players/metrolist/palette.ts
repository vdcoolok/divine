import type { MetrolistPaletteStyle, MetrolistThemeMode } from "./index.ts";

export interface RGB {
  r: number;
  g: number;
  b: number;
}

export interface HSV {
  h: number;
  s: number;
  v: number;
}

export interface ArtworkSeed {
  hue: number;
  saturation: number;
  dominant: RGB;
  vibrant: RGB;
}

export interface MetrolistPalette {
  primary: string;
  onPrimary: string;
  primaryContainer: string;
  onPrimaryContainer: string;
  secondary: string;
  onSecondary: string;
  secondaryContainer: string;
  onSecondaryContainer: string;
  tertiary: string;
  surface: string;
  surfaceContainerLow: string;
  surfaceContainer: string;
  surfaceContainerHigh: string;
  surfaceVariant: string;
  onSurface: string;
  onSurfaceVariant: string;
  outline: string;
  outlineVariant: string;
  background: string;
  scrim: string;
  gradient: [string, string, string, string];
  isLightSurface: boolean;
  seedHsv: HSV;
}

export const MATERIAL_DEFAULT_ACCENT = "#6750A4";

export function hexToRgb(input: string): RGB | null {
  const hex = input.trim().replace(/^#/, "");
  const full =
    hex.length === 3
      ? hex
          .split("")
          .map((c) => c + c)
          .join("")
      : hex;
  if (!/^[0-9a-f]{6}$/i.test(full)) return null;
  return {
    r: parseInt(full.slice(0, 2), 16),
    g: parseInt(full.slice(2, 4), 16),
    b: parseInt(full.slice(4, 6), 16),
  };
}

export function rgbToHex({ r, g, b }: RGB): string {
  const part = (value: number) =>
    Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, "0");
  return `#${part(r)}${part(g)}${part(b)}`;
}

export function rgbToHsv({ r, g, b }: RGB): HSV {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  let h = 0;
  if (d !== 0) {
    if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) * 60;
    else if (max === gn) h = ((bn - rn) / d + 2) * 60;
    else h = ((rn - gn) / d + 4) * 60;
  }
  h = ((h % 360) + 360) % 360;
  return { h, s: max === 0 ? 0 : d / max, v: max };
}

export function hsvToRgb({ h, s, v }: HSV): RGB {
  const hue = ((h % 360) + 360) % 360;
  const sat = Math.max(0, Math.min(1, s));
  const val = Math.max(0, Math.min(1, v));
  const c = val * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = val - c;
  let rr = 0;
  let gg = 0;
  let bb = 0;
  if (hue < 60) [rr, gg, bb] = [c, x, 0];
  else if (hue < 120) [rr, gg, bb] = [x, c, 0];
  else if (hue < 180) [rr, gg, bb] = [0, c, x];
  else if (hue < 240) [rr, gg, bb] = [0, x, c];
  else if (hue < 300) [rr, gg, bb] = [x, 0, c];
  else [rr, gg, bb] = [c, 0, x];
  return { r: (rr + m) * 255, g: (gg + m) * 255, b: (bb + m) * 255 };
}

export function hsvToHex(h: number, s: number, v: number): string {
  return rgbToHex(hsvToRgb({ h, s, v }));
}

function linearChannel(channel: number): number {
  const srgb = channel / 255;
  return srgb <= 0.04045 ? srgb / 12.92 : Math.pow((srgb + 0.055) / 1.055, 2.4);
}

export function relativeLuminance(rgb: RGB): number {
  return (
    0.2126 * linearChannel(rgb.r) +
    0.7152 * linearChannel(rgb.g) +
    0.0722 * linearChannel(rgb.b)
  );
}

export function colorLuminance(color: string): number {
  const rgb = hexToRgb(color);
  return rgb ? relativeLuminance(rgb) : 0;
}

/**
 * Direct port of CommonTheme.kt getGradientColors(accentColor):
 *   c1 = HSV(h, max(s, 0.7), 0.4)
 *   c2 = HSV(h + 30, s in [0.4, 0.6], 0.2)
 *   c3 = HSV(h - 30, s in [0.3, 0.5], 0.1)
 *   + Color.Black
 */
export function getGradientColors(accentColor: string): [string, string, string, string] {
  const rgb = hexToRgb(accentColor) ?? hexToRgb(MATERIAL_DEFAULT_ACCENT)!;
  const hsv = rgbToHsv(rgb);
  const clamp = (value: number, min: number, max: number) =>
    Math.max(min, Math.min(max, value));
  const c1 = hsvToHex(hsv.h, Math.max(hsv.s, 0.7), 0.4);
  const c2 = hsvToHex((hsv.h + 30) % 360, clamp(hsv.s, 0.4, 0.6), 0.2);
  const c3 = hsvToHex((hsv.h - 30 + 360) % 360, clamp(hsv.s, 0.3, 0.5), 0.1);
  return [c1, c2, c3, "#000000"];
}

function resolveSeed(accent: string, style: MetrolistPaletteStyle, artwork: ArtworkSeed | null): HSV {
  const baseRgb = hexToRgb(accent) ?? hexToRgb(MATERIAL_DEFAULT_ACCENT)!;
  const base = rgbToHsv(baseRgb);
  const useArtwork = style === "DYNAMIC" || style === "CONTENT";
  const hue = useArtwork && artwork ? artwork.hue : base.h;
  const rawSat = useArtwork && artwork ? artwork.saturation : base.s;
  // Neutral artwork must not force a grey UI under DYNAMIC/CONTENT.
  const sat = useArtwork ? Math.max(rawSat, style === "DYNAMIC" ? 0.45 : 0.3) : base.s;
  switch (style) {
    case "MONOCHROME":
      return { h: hue, s: 0, v: base.v };
    case "NEUTRAL":
      return { h: hue, s: 0.1, v: base.v };
    case "TONAL_SPOT":
      return { h: hue, s: 0.36, v: base.v };
    case "VIBRANT":
      return { h: hue, s: 0.85, v: base.v };
    case "EXPRESSIVE":
      return { h: hue, s: 0.74, v: base.v };
    case "RAINBOW":
      return { h: hue, s: 0.8, v: base.v };
    case "FRUIT_SALAD":
      return { h: hue, s: 0.72, v: base.v };
    case "CONTENT":
    case "DYNAMIC":
    default:
      return { h: hue, s: Math.max(0.45, Math.min(0.9, sat)), v: base.v };
  }
}

export function buildPalette(
  accent: string,
  style: MetrolistPaletteStyle,
  mode: MetrolistThemeMode,
  artwork: ArtworkSeed | null,
  isSystemDark: boolean,
): MetrolistPalette {
  const effectiveMode =
    mode === "AUTO" ? (isSystemDark ? "DARK" : "LIGHT") : mode;
  const dark = effectiveMode !== "LIGHT";
  const pureBlack = effectiveMode === "PURE_BLACK";
  const seed = resolveSeed(accent, style, artwork);
  const h = seed.h;
  const s = Math.max(0, Math.min(1, seed.s));

  const tertiaryShift =
    style === "EXPRESSIVE"
      ? 60
      : style === "FRUIT_SALAD"
        ? 150
        : style === "RAINBOW"
          ? 120
          : style === "VIBRANT"
            ? 45
            : 60;
  const secondaryShift = style === "FRUIT_SALAD" ? -40 : style === "RAINBOW" ? 60 : 12;

  const primary = dark
    ? hsvToHex(h, Math.max(0.35, Math.min(0.82, s)), 0.88)
    : hsvToHex(h, Math.max(0.42, Math.min(0.92, s)), 0.46);
  const onPrimary = dark
    ? hsvToHex(h, Math.min(0.6, s * 0.7), 0.12)
    : "#FFFFFF";
  const primaryContainer = dark
    ? hsvToHex(h, Math.max(0.25, s * 0.72), 0.34)
    : hsvToHex(h, Math.min(0.45, s * 0.42), 0.9);
  const onPrimaryContainer = dark
    ? hsvToHex(h, Math.min(0.3, s * 0.3), 0.94)
    : hsvToHex(h, Math.min(0.75, s * 0.85), 0.18);

  const secondary = dark
    ? hsvToHex((h + secondaryShift) % 360, Math.max(0.2, s * 0.32), 0.74)
    : hsvToHex((h + secondaryShift) % 360, Math.max(0.24, s * 0.4), 0.42);
  const onSecondary = dark
    ? hsvToHex((h + secondaryShift) % 360, Math.min(0.55, s * 0.6), 0.12)
    : "#FFFFFF";
  const secondaryContainer = dark
    ? hsvToHex((h + secondaryShift) % 360, Math.max(0.24, s * 0.42), 0.28)
    : hsvToHex((h + secondaryShift) % 360, Math.min(0.34, s * 0.34), 0.9);
  const onSecondaryContainer = dark
    ? hsvToHex((h + secondaryShift) % 360, Math.min(0.3, s * 0.3), 0.92)
    : hsvToHex((h + secondaryShift) % 360, Math.min(0.6, s * 0.6), 0.2);
  const tertiary = dark
    ? hsvToHex((h + tertiaryShift) % 360, Math.max(0.32, Math.min(0.82, s)), 0.84)
    : hsvToHex((h + tertiaryShift) % 360, Math.max(0.4, Math.min(0.9, s)), 0.42);

  const surface = pureBlack
    ? "#000000"
    : dark
      ? hsvToHex(h, Math.min(0.18, s * 0.24), 0.075)
      : hsvToHex(h, Math.min(0.35, s * 0.22), 0.985);
  const surfaceContainerLow = pureBlack
    ? "#070709"
    : dark
      ? hsvToHex(h, Math.min(0.17, s * 0.23), 0.098)
      : hsvToHex(h, Math.min(0.35, s * 0.22), 0.97);
  const surfaceContainer = pureBlack
    ? "#0B0B0D"
    : dark
      ? hsvToHex(h, Math.min(0.16, s * 0.22), 0.12)
      : hsvToHex(h, Math.min(0.35, s * 0.22), 0.95);
  const surfaceContainerHigh = pureBlack
    ? "#151518"
    : dark
      ? hsvToHex(h, Math.min(0.16, s * 0.22), 0.165)
      : hsvToHex(h, Math.min(0.35, s * 0.22), 0.915);
  const surfaceVariant = pureBlack
    ? "#1C1C20"
    : dark
      ? hsvToHex(h, Math.min(0.16, s * 0.24), 0.21)
      : hsvToHex(h, Math.min(0.38, s * 0.24), 0.885);
  const onSurface = dark
    ? hsvToHex(h, Math.min(0.06, s * 0.1), 0.95)
    : hsvToHex(h, Math.min(0.18, s * 0.22), 0.11);
  const onSurfaceVariant = dark
    ? hsvToHex(h, Math.min(0.1, s * 0.14), 0.78)
    : hsvToHex(h, Math.min(0.14, s * 0.18), 0.34);
  const outline = dark
    ? hsvToHex(h, Math.min(0.09, s * 0.12), 0.56)
    : hsvToHex(h, Math.min(0.1, s * 0.12), 0.46);
  const outlineVariant = dark
    ? hsvToHex(h, Math.min(0.1, s * 0.14), 0.28)
    : hsvToHex(h, Math.min(0.12, s * 0.16), 0.8);

  const gradientAccent =
    style === "RAINBOW"
      ? hsvToHex(h, 0.82, 0.62)
      : style === "MONOCHROME"
        ? hsvToHex(h, 0.06, 0.5)
        : style === "NEUTRAL"
          ? hsvToHex(h, 0.18, 0.52)
          : hsvToHex(h, Math.max(0.5, Math.min(0.9, s)), 0.5);
  const gradient = getGradientColors(gradientAccent);
  if (style === "RAINBOW") {
    gradient[0] = hsvToHex(h, 0.8, 0.42);
    gradient[1] = hsvToHex((h + 120) % 360, 0.6, 0.24);
    gradient[2] = hsvToHex((h + 240) % 360, 0.5, 0.14);
    gradient[3] = "#000000";
  }

  return {
    primary,
    onPrimary,
    primaryContainer,
    onPrimaryContainer,
    secondary,
    onSecondary,
    secondaryContainer,
    onSecondaryContainer,
    tertiary,
    surface,
    surfaceContainerLow,
    surfaceContainer,
    surfaceContainerHigh,
    surfaceVariant,
    onSurface,
    onSurfaceVariant,
    outline,
    outlineVariant,
    background: surface,
    scrim: "#000000",
    gradient,
    isLightSurface: relativeLuminance(hexToRgb(surface) ?? { r: 0, g: 0, b: 0 }) >= 0.5,
    seedHsv: seed,
  };
}

const seedCache = new Map<string, ArtworkSeed | null>();

function seedFromPixels(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  includeBottomBand: boolean,
): ArtworkSeed | null {
  if (!width || !height || data.length < width * height * 4) return null;
  const buckets = new Map<number, { r: number; g: number; b: number; n: number }>();
  const step = Math.max(1, Math.floor(Math.sqrt((width * height) / 4096)));
  const rowLimit = includeBottomBand ? height : Math.max(1, Math.floor(height * 0.72));
  for (let y = 0; y < rowLimit; y += step) {
    for (let x = 0; x < width; x += step) {
      const idx = (y * width + x) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
      const bucket = buckets.get(key);
      if (bucket) {
        bucket.r += r;
        bucket.g += g;
        bucket.b += b;
        bucket.n += 1;
      } else {
        buckets.set(key, { r, g, b, n: 1 });
      }
    }
  }
  if (!buckets.size) return null;
  const swatches = [...buckets.values()].map(({ r, g, b, n }) => ({
    rgb: { r: r / n, g: g / n, b: b / n },
    population: n,
  }));
  const dominant = swatches.reduce((a, b) => (b.population > a.population ? b : a));
  const chromatic = swatches.filter((swatch) => {
    const hsv = rgbToHsv(swatch.rgb);
    return hsv.s > 0.15 && hsv.v > 0.1 && hsv.v < 0.95;
  });
  const pool = chromatic.length ? chromatic : swatches;
  const vibrant = pool.reduce((best, swatch) => {
    const score = rgbToHsv(swatch.rgb).s * Math.sqrt(swatch.population);
    const bestScore = rgbToHsv(best.rgb).s * Math.sqrt(best.population);
    return score > bestScore ? swatch : best;
  });
  const chosen = chromatic.length ? vibrant : dominant;
  const hsv = rgbToHsv(chromatic.length ? chosen.rgb : dominant.rgb);
  return {
    hue: hsv.h,
    saturation: hsv.s,
    dominant: dominant.rgb,
    vibrant: vibrant.rgb,
  };
}

export function rememberArtworkSeed(
  url: string | null | undefined,
  onSeed: (seed: ArtworkSeed | null) => void,
): () => void {
  if (!url || typeof window === "undefined" || typeof Image === "undefined") {
    onSeed(null);
    return () => {};
  }
  if (seedCache.has(url)) {
    onSeed(seedCache.get(url) ?? null);
    return () => {};
  }
  let cancelled = false;
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.decoding = "async";
  img.onload = () => {
    if (cancelled) return;
    try {
      const size = 64;
      const canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) {
        onSeed(null);
        return;
      }
      ctx.drawImage(img, 0, 0, size, size);
      const seed = seedFromPixels(
        ctx.getImageData(0, 0, size, size).data,
        size,
        size,
        true,
      );
      seedCache.set(url, seed);
      onSeed(seed);
    } catch {
      seedCache.set(url, null);
      onSeed(null);
    }
  };
  img.onerror = () => {
    if (cancelled) return;
    seedCache.set(url, null);
    onSeed(null);
  };
  img.src = url;
  return () => {
    cancelled = true;
  };
}
