// Artwork colour extraction + mesh/palette adaptation for ReChord.
// Mirrors ReChord's ArtworkMeshBackdrop / MeshGradient / PlayerInk / PlayerFrost maths.

import type { ReChordPalette } from "./index.ts";

export interface RGB { r: number; g: number; b: number; }
export interface HSL { h: number; s: number; l: number; }

export interface ArtworkSeed {
  dominant: RGB;
  vibrant: RGB;
  edge: RGB;
  topBandLuminance: number;
}

const CHROMATIC_SATURATION_THRESHOLD = 0.12;

export const DARK_THEME: ReChordPalette = {
  primary: "#FFFFFF",
  onPrimary: "#000000",
  background: "#000000",
  surface: "#0E0E10",
  surfaceVariant: "#1C1C1E",
  onSurface: "#FFFFFF",
  onSurfaceVariant: "#A1A1A6",
  outline: "rgba(255,255,255,0.12)",
  accent: "#FFFFFF",
  mesh: ["#1C1C1E", "#2A2A2E", "#0E0E10", "#000000"],
};

export const LIGHT_THEME: ReChordPalette = {
  primary: "#000000",
  onPrimary: "#FFFFFF",
  background: "#F5F5F7",
  surface: "#FFFFFF",
  surfaceVariant: "#ECECEF",
  onSurface: "#0A0A0B",
  onSurfaceVariant: "#5E5E63",
  outline: "rgba(0,0,0,0.10)",
  accent: "#1C1C1E",
  mesh: ["#ECECEF", "#FFFFFF", "#E2E2E6", "#F5F5F7"],
};

export function rgbToHsl({ r, g, b }: RGB): HSL {
  const rn = r / 255, gn = g / 255, bn = b / 255;
  const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let h = 0, s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn: h = (gn - bn) / d + (gn < bn ? 6 : 0); break;
      case gn: h = (bn - rn) / d + 2; break;
      default: h = (rn - gn) / d + 4;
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
  const h2 = (p: number, q: number, t: number): number => {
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
    r: Math.round(h2(p, q, h + 1 / 3) * 255),
    g: Math.round(h2(p, q, h) * 255),
    b: Math.round(h2(p, q, h - 1 / 3) * 255),
  };
}

export function rgbToHex({ r, g, b }: RGB): string {
  const hex = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}

export function hexToRgb(hex: string): RGB | null {
  const match = /^#?([\da-f]{6})$/i.exec(hex.trim());
  if (!match) return null;
  return {
    r: parseInt(match[1].slice(0, 2), 16),
    g: parseInt(match[1].slice(2, 4), 16),
    b: parseInt(match[1].slice(4, 6), 16),
  };
}

function relativeLuminanceChannel(c: number): number {
  const srgb = c / 255;
  return srgb <= 0.04045 ? srgb / 12.92 : Math.pow((srgb + 0.055) / 1.055, 2.4);
}

export function relativeLuminance({ r, g, b }: RGB): number {
  return 0.2126 * relativeLuminanceChannel(r) + 0.7152 * relativeLuminanceChannel(g) + 0.0722 * relativeLuminanceChannel(b);
}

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

export function paletteFromSeed(seed: ArtworkSeed, dark: boolean): ReChordPalette {
  const { dominant, vibrant, edge } = seed;
  if (dark) {
    const background = withHsl(dominant, (s) => adaptedArtworkSaturation(s, 0.22, 0.64), () => 0.09);
    const wash = withHsl(edge, (s) => adaptedArtworkSaturation(s, 0.2, 0.6), (l) => Math.max(0.16, Math.min(0.28, l)));
    const elevated = withHsl(dominant, (s) => adaptedArtworkSaturation(s, 0.22, 0.64), () => 0.22);
    const accent = withHsl(vibrant, (s) => adaptedArtworkSaturation(s, 0.5, 1), (l) => Math.max(0.66, Math.min(0.84, l)));
    const onVariant = withHsl(dominant, (s) => adaptedArtworkSaturation(s, 0.2, 0.5), () => 0.82);
    return {
      primary: "#FFFFFF",
      onPrimary: "#000000",
      background: rgbToHex(background),
      surface: rgbToHex(elevated),
      surfaceVariant: rgbToHex(wash),
      onSurface: "#FFFFFF",
      onSurfaceVariant: rgbToHex(onVariant),
      outline: "rgba(255,255,255,0.14)",
      accent: rgbToHex(accent),
      mesh: [rgbToHex(wash), rgbToHex(elevated), rgbToHex(accent), rgbToHex(background)],
    };
  }
  const background = withHsl(dominant, (s) => adaptedArtworkSaturation(s, 0.14, 0.5), () => 0.93);
  const wash = withHsl(edge, (s) => adaptedArtworkSaturation(s, 0.12, 0.48), (l) => Math.max(0.8, Math.min(0.92, l)));
  const elevated = withHsl(dominant, (s) => adaptedArtworkSaturation(s, 0.14, 0.5), () => 0.86);
  const accent = withHsl(vibrant, (s) => adaptedArtworkSaturation(s, 0.55, 1), (l) => Math.max(0.28, Math.min(0.42, l)));
  const onVariant = withHsl(dominant, (s) => adaptedArtworkSaturation(s, 0.22, 0.55), () => 0.32);
  return {
    primary: "#000000",
    onPrimary: "#FFFFFF",
    background: rgbToHex(background),
    surface: rgbToHex(elevated),
    surfaceVariant: rgbToHex(wash),
    onSurface: "#000000",
    onSurfaceVariant: rgbToHex(onVariant),
    outline: "rgba(0,0,0,0.12)",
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
      const r = data[idx], g = data[idx + 1], b = data[idx + 2];
      const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
      const bucket = buckets.get(key);
      if (bucket) { bucket.r += r; bucket.g += g; bucket.b += b; bucket.n += 1; }
      else buckets.set(key, { r, g, b, n: 1 });
    }
  }
  if (buckets.size === 0) return null;
  const swatches = [...buckets.values()].map((b) => ({
    rgb: { r: b.r / b.n, g: b.g / b.n, b: b.b / b.n },
    population: b.n,
  }));
  const dominant = swatches.reduce((a, b) => (b.population > a.population ? b : a)).rgb;
  const accentCandidates = swatches.filter((s) => {
    const hsl = rgbToHsl(s.rgb);
    return hsl.l > 0.08 && hsl.l < 0.94 && hsl.s > 0.12;
  });
  const candidates = accentCandidates.length ? accentCandidates : swatches;
  const vibrant = candidates.reduce((best, swatch) => {
    const score = rgbToHsl(swatch.rgb).s * Math.sqrt(swatch.population);
    const bestScore = rgbToHsl(best.rgb).s * Math.sqrt(best.population);
    return score > bestScore ? swatch : best;
  }).rgb;

  // Edge swatch: average the outer band of the sampled canvas.
  let er = 0, eg = 0, eb = 0, en = 0;
  const band = Math.max(1, Math.floor(Math.min(width, height) * 0.18));
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      const onEdge = x < band || x >= width - band || y < band || y >= height - band;
      if (!onEdge) continue;
      const idx = (y * width + x) * 4;
      er += data[idx]; eg += data[idx + 1]; eb += data[idx + 2]; en += 1;
    }
  }
  const edge = en ? { r: er / en, g: eg / en, b: eb / en } : dominant;

  // Top-band luminance drives status-bar ink selection.
  let lr = 0, lg = 0, lb = 0, ln = 0;
  const topBand = Math.max(1, Math.floor(height * 0.12));
  for (let y = 0; y < topBand; y += step) {
    for (let x = 0; x < width; x += step) {
      const idx = (y * width + x) * 4;
      lr += data[idx]; lg += data[idx + 1]; lb += data[idx + 2]; ln += 1;
    }
  }
  const topBandLuminance = ln ? relativeLuminance({ r: lr / ln, g: lg / ln, b: lb / ln }) : 0;

  return { dominant, vibrant, edge, topBandLuminance };
}

// Seed cache so re-mounts and palette re-renders reuse the last sample per artwork URL.
const seedCache = new Map<string, ArtworkSeed>();
const seedPending = new Map<string, Promise<ArtworkSeed | null>>();

export function rememberSeed(url: string | null | undefined, seed: ArtworkSeed | null): void {
  if (!url || !seed) return;
  if (seedCache.size > 32) seedCache.delete(seedCache.keys().next().value as string);
  seedCache.set(url, seed);
}

export function getRememberedSeed(url: string | null | undefined): ArtworkSeed | null {
  if (!url) return null;
  return seedCache.get(url) ?? null;
}

export function loadArtworkSeed(url: string | null | undefined): Promise<ArtworkSeed | null> {
  if (!url || typeof window === "undefined") return Promise.resolve(null);
  const cached = seedCache.get(url);
  if (cached) return Promise.resolve(cached);
  const pending = seedPending.get(url);
  if (pending) return pending;
  const promise = new Promise<ArtworkSeed | null>((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.decoding = "async";
    img.onload = () => {
      try {
        const maxSide = 64;
        const scale = Math.min(1, maxSide / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
        const w = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
        const h = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) { resolve(null); return; }
        ctx.drawImage(img, 0, 0, w, h);
        const seed = seedFromPixels(ctx.getImageData(0, 0, w, h).data, w, h);
        if (seed) rememberSeed(url, seed);
        resolve(seed);
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  }).finally(() => {
    seedPending.delete(url);
  });
  seedPending.set(url, promise);
  return promise;
}

/** Converts a hex colour into an {r,g,b} pair with fallbacks for 3/8-digit inputs. */
export function safeHexToRgb(hex: string | null | undefined, fallback: RGB): RGB {
  if (!hex) return fallback;
  let value = hex.trim();
  if (value.startsWith("0x") || value.startsWith("0X")) value = `#${value.slice(2)}`;
  if (/^#[\da-f]{8}$/i.test(value)) value = value.slice(0, 7);
  if (/^#[\da-f]{3}$/i.test(value)) {
    value = `#${value[1]}${value[1]}${value[2]}${value[2]}${value[3]}${value[3]}`;
  }
  return hexToRgb(value) ?? fallback;
}
