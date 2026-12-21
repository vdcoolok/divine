// Port of BitChord's ArtworkPalette seed extraction + HSL adaptation
// (sharedUi/.../ui/theme/ArtworkPalette.kt, ui/player/MeshGradient.kt).

import type { ArtworkPalette } from "./index.ts";

export interface RGB {
  r: number;
  g: number;
  b: number;
}

export interface HSL {
  h: number;
  s: number;
  l: number;
}

export interface ArtworkSeed {
  dominant: RGB;
  vibrant: RGB;
  edge: RGB;
  topBandLuminance: number;
}

const CHROMATIC_SATURATION_THRESHOLD = 0.12;
const EDGE_BAND = 0.18;
const TOP_BAND = 0.1;

export const DARK_THEME: ArtworkPalette = {
  primary: "#FFFFFF",
  onPrimary: "#000000",
  background: "#000000",
  surface: "#0D0D0F",
  surfaceVariant: "#1C1C1E",
  onSurface: "#FFFFFF",
  onSurfaceVariant: "#8E8E93",
  outline: "#2C2C2E",
  accent: "#FA2D48",
  mesh: ["#1C1C1E", "#2C2C2E", "#0D0D0F", "#000000"],
};

export const LIGHT_THEME: ArtworkPalette = {
  primary: "#000000",
  onPrimary: "#FFFFFF",
  background: "#FFFFFF",
  surface: "#F7F7F9",
  surfaceVariant: "#F2F2F7",
  onSurface: "#000000",
  onSurfaceVariant: "#6E6E73",
  outline: "#E5E5EA",
  accent: "#FA2D48",
  mesh: ["#F2F2F7", "#FFFFFF", "#E5E5EA", "#FFFFFF"],
};

export function rgbToHsl({ r, g, b }: RGB): HSL {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      default:
        h = (rn - gn) / d + 4;
    }
    h /= 6;
  }
  return { h, s, l };
}

export function hslToRgb({ h, s, l }: HSL): RGB {
  if (s === 0) {
    const v = Math.round(l * 255);
    return { r: v, g: v, b: v };
  }
  const hue2rgb = (p: number, q: number, t: number): number => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return {
    r: Math.round(hue2rgb(p, q, h + 1 / 3) * 255),
    g: Math.round(hue2rgb(p, q, h) * 255),
    b: Math.round(hue2rgb(p, q, h - 1 / 3) * 255),
  };
}

export function rgbToHex({ r, g, b }: RGB): string {
  const hex = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}

export function hexToRgb(hex: string): RGB | null {
  const match = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(hex.trim());
  if (!match) return null;
  return {
    r: parseInt(match[1], 16),
    g: parseInt(match[2], 16),
    b: parseInt(match[3], 16),
  };
}

function relativeLuminanceChannel(channel: number): number {
  const srgb = channel / 255;
  return srgb <= 0.04045 ? srgb / 12.92 : Math.pow((srgb + 0.055) / 1.055, 2.4);
}

export function relativeLuminance({ r, g, b }: RGB): number {
  return 0.2126 * relativeLuminanceChannel(r) + 0.7152 * relativeLuminanceChannel(g) + 0.0722 * relativeLuminanceChannel(b);
}

/** Keeps neutral artwork neutral; boosts only genuinely chromatic swatches. */
export function adaptedArtworkSaturation(source: number, minimum: number, maximum: number): number {
  const saturation = Math.max(0, Math.min(1, source));
  if (saturation < CHROMATIC_SATURATION_THRESHOLD) return saturation;
  return Math.max(minimum, Math.min(maximum, saturation));
}

function withHsl(rgb: RGB, saturation: (s: number) => number, lightness: (l: number) => number): RGB {
  const hsl = rgbToHsl(rgb);
  return hslToRgb({
    h: hsl.h,
    s: Math.max(0, Math.min(1, saturation(hsl.s))),
    l: Math.max(0, Math.min(1, lightness(hsl.l))),
  });
}

export function paletteFromSeed(seed: ArtworkSeed, dark: boolean): ArtworkPalette {
  const { dominant, vibrant, edge } = seed;
  if (dark) {
    const background = withHsl(dominant, (s) => adaptedArtworkSaturation(s, 0.2, 0.62), () => 0.13);
    const wash = withHsl(edge, (s) => adaptedArtworkSaturation(s, 0.18, 0.58), (l) => Math.max(0.14, Math.min(0.24, l)));
    const elevated = withHsl(dominant, (s) => adaptedArtworkSaturation(s, 0.2, 0.62), () => 0.22);
    const accent = withHsl(vibrant, (s) => adaptedArtworkSaturation(s, 0.55, 1), (l) => Math.max(0.62, Math.min(0.78, l)));
    const onVariant = withHsl(dominant, (s) => adaptedArtworkSaturation(s, 0.22, 0.5), () => 0.8);
    return {
      primary: "#FFFFFF",
      onPrimary: "#000000",
      background: rgbToHex(background),
      surface: rgbToHex(elevated),
      surfaceVariant: rgbToHex(wash),
      onSurface: "#FFFFFF",
      onSurfaceVariant: rgbToHex(onVariant),
      outline: "rgba(255,255,255,0.12)",
      accent: rgbToHex(accent),
      mesh: [rgbToHex(wash), rgbToHex(elevated), rgbToHex(accent), rgbToHex(background)],
    };
  }
  const background = withHsl(dominant, (s) => adaptedArtworkSaturation(s, 0.14, 0.5), () => 0.91);
  const wash = withHsl(edge, (s) => adaptedArtworkSaturation(s, 0.12, 0.46), (l) => Math.max(0.78, Math.min(0.9, l)));
  const elevated = withHsl(dominant, (s) => adaptedArtworkSaturation(s, 0.14, 0.5), () => 0.83);
  const accent = withHsl(vibrant, (s) => adaptedArtworkSaturation(s, 0.55, 1), (l) => Math.max(0.3, Math.min(0.44, l)));
  const onVariant = withHsl(dominant, (s) => adaptedArtworkSaturation(s, 0.22, 0.55), () => 0.34);
  return {
    primary: "#000000",
    onPrimary: "#FFFFFF",
    background: rgbToHex(background),
    surface: rgbToHex(elevated),
    surfaceVariant: rgbToHex(wash),
    onSurface: "#000000",
    onSurfaceVariant: rgbToHex(onVariant),
    outline: "rgba(0,0,0,0.10)",
    accent: rgbToHex(accent),
    mesh: [rgbToHex(wash), rgbToHex(elevated), rgbToHex(accent), rgbToHex(background)],
  };
}

export function seedFromPixels(data: Uint8ClampedArray, width: number, height: number): ArtworkSeed | null {
  if (!width || !height || data.length < width * height * 4) return null;
  const buckets = new Map<number, { r: number; g: number; b: number; n: number }>();
  const step = Math.max(1, Math.floor(Math.sqrt((width * height) / 4096)));
  for (let y = 0; y < height; y += step) {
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
  if (buckets.size === 0) return null;
  const swatches = [...buckets.values()].map((b) => ({
    rgb: { r: b.r / b.n, g: b.g / b.n, b: b.b / b.n },
    population: b.n,
  }));
  const dominant = swatches.reduce((a, b) => (b.population > a.population ? b : a));
  const accentCandidates = swatches.filter((s) => {
    const hsl = rgbToHsl(s.rgb);
    return hsl.l > 0.08 && hsl.l < 0.94 && hsl.s > 0.12;
  });
  const candidates = accentCandidates.length ? accentCandidates : swatches;
  const vibrant = candidates.reduce((best, swatch) => {
    const score = rgbToHsl(swatch.rgb).s * Math.sqrt(swatch.population);
    const bestScore = rgbToHsl(best.rgb).s * Math.sqrt(best.population);
    return score > bestScore ? swatch : best;
  });

  const bandStart = Math.max(0, height - Math.floor(height * EDGE_BAND));
  let er = 0;
  let eg = 0;
  let eb = 0;
  let en = 0;
  for (let y = bandStart; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const idx = (y * width + x) * 4;
      er += data[idx];
      eg += data[idx + 1];
      eb += data[idx + 2];
      en += 1;
    }
  }
  const edge = en ? { r: er / en, g: eg / en, b: eb / en } : dominant.rgb;

  const topEnd = Math.max(1, Math.floor(height * TOP_BAND));
  let lumSum = 0;
  let lumCount = 0;
  for (let y = 0; y < topEnd; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const idx = (y * width + x) * 4;
      lumSum += relativeLuminance({ r: data[idx], g: data[idx + 1], b: data[idx + 2] });
      lumCount += 1;
    }
  }
  return {
    dominant: dominant.rgb,
    vibrant: vibrant.rgb,
    edge,
    topBandLuminance: lumCount ? lumSum / lumCount : 0,
  };
}

export function paletteFromCssColor(color: string, dark: boolean): ArtworkPalette | null {
  const rgb = hexToRgb(color);
  if (!rgb) return null;
  return paletteFromSeed(
    {
      dominant: rgb,
      vibrant: rgb,
      edge: rgb,
      topBandLuminance: relativeLuminance(rgb),
    },
    dark,
  );
}

const paletteCache = new Map<string, ArtworkSeed | null>();

export function rememberSeed(url: string | null | undefined, onSeed: (seed: ArtworkSeed) => void): () => void {
  if (!url || typeof window === "undefined" || typeof Image === "undefined") return () => {};
  if (paletteCache.has(url)) {
    const cached = paletteCache.get(url);
    if (cached) onSeed(cached);
    return () => {};
  }
  let cancelled = false;
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.decoding = "async";
  img.onload = () => {
    if (cancelled) return;
    try {
      const canvas = document.createElement("canvas");
      const size = 64;
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return;
      ctx.drawImage(img, 0, 0, size, size);
      const pixels = ctx.getImageData(0, 0, size, size).data;
      const seed = seedFromPixels(pixels, size, size);
      paletteCache.set(url, seed);
      if (seed) onSeed(seed);
    } catch {
      paletteCache.set(url, null);
    }
  };
  img.onerror = () => {
    if (!cancelled) paletteCache.set(url, null);
  };
  img.src = url;
  return () => {
    cancelled = true;
  };
}
