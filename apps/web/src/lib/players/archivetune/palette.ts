// Colour maths backing the ArchiveTune player palettes: HCT-like tone shifts
// for V11 (V11PlayerContent.kt `v11PaletteFrom`) plus gradient stops for the
// PlayerBackground / LyricsScreen backdrops (PlayerComponents.kt `PlayerBackgroundColorUtils`).

import type { ArchiveTunePalette, ArchiveTuneTrack } from "./index.ts";

export interface RGB { r: number; g: number; b: number }
export interface HSL { h: number; s: number; l: number }

const HEX_RE = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;

export function parseHex(input: string | null | undefined): RGB | null {
  if (!input) return null;
  const match = HEX_RE.exec(input.trim());
  if (!match) return null;
  let hex = match[1];
  if (hex.length === 3) hex = hex.split("").map((c) => c + c).join("");
  const value = Number.parseInt(hex, 16);
  return { r: (value >> 16) & 255, g: (value >> 8) & 255, b: value & 255 };
}

export function rgbToHex({ r, g, b }: RGB): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return `#${[clamp(r), clamp(g), clamp(b)].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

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

export function hslToHex(h: number, s: number, l: number): string {
  return rgbToHex(hslToRgb({ h: ((h % 1) + 1) % 1, s: Math.max(0, Math.min(1, s)), l: Math.max(0, Math.min(1, l)) }));
}

/** Shift a colour to an HCT-like tone: lightness = tone/100, saturation held. */
export function tone(hex: string, toneValue: number, satScale = 1): string {
  const rgb = parseHex(hex);
  if (!rgb) return hex;
  const hsl = rgbToHsl(rgb);
  const l = Math.max(0, Math.min(1, toneValue / 100));
  let s = Math.max(0, Math.min(1, hsl.s * satScale));
  // Very light/dark tones desaturate slightly, as HCT does near the extremes.
  if (l > 0.9) s *= 1 - (l - 0.9) * 4;
  if (l < 0.12) s *= 0.75 + l * 2;
  return hslToHex(hsl.h, s, l);
}

export function mixHex(a: string, b: string, amount: number): string {
  const ca = parseHex(a) ?? { r: 0, g: 0, b: 0 };
  const cb = parseHex(b) ?? { r: 0, g: 0, b: 0 };
  const t = Math.max(0, Math.min(1, amount));
  return rgbToHex({
    r: ca.r + (cb.r - ca.r) * t,
    g: ca.g + (cb.g - ca.g) * t,
    b: ca.b + (cb.b - ca.b) * t,
  });
}

export function withAlpha(hex: string, alpha: number): string {
  const rgb = parseHex(hex);
  if (!rgb) return `rgba(255,255,255,${alpha})`;
  return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha})`;
}

export function luminance(hex: string): number {
  const rgb = parseHex(hex);
  if (!rgb) return 0;
  const c = [rgb.r, rgb.g, rgb.b].map((v) => {
    const n = v / 255;
    return n <= 0.03928 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

/** Darken a colour until it can carry white text comfortably. */
export function ensureComfortable(hex: string): string {
  const hsl = rgbToHsl(parseHex(hex) ?? { r: 30, g: 30, b: 40 });
  if (hsl.l <= 0.36) return rgbToHex(hslToRgb(hsl));
  return hslToHex(hsl.h, Math.min(0.85, hsl.s), 0.32);
}

const FALLBACK_DARK = "#7c6cf0";
const FALLBACK_LIGHT = "#5140c8";

export function trackArtwork(track: ArchiveTuneTrack | null | undefined): string | null {
  return track?.artworkUrl ?? track?.thumbnail ?? null;
}

export function trackColorSeed(track: ArchiveTuneTrack | null | undefined, dark: boolean): string {
  const parsed = parseHex(track?.color);
  if (parsed) {
    const hsl = rgbToHsl(parsed);
    if (hsl.s > 0.08 && hsl.l > 0.08 && hsl.l < 0.92) return rgbToHex(parsed);
    if (hsl.l > 0.08 && hsl.l < 0.92) return hslToHex(hsl.h, 0.45, dark ? 0.5 : 0.42);
  }
  return dark ? FALLBACK_DARK : FALLBACK_LIGHT;
}

/** V11's palette contract: field / onField / accent / onAccent / ambient. */
export function v11Palette(
  seeds: [string, string] | null | undefined,
  dark: boolean,
  track: ArchiveTuneTrack | null | undefined,
  fallbackAccent?: string | null,
): Pick<ArchiveTunePalette, "field" | "onField" | "accent" | "onAccent" | "ambient"> {
  if (!seeds) {
    const primary = trackColorSeed(track, dark);
    const p = parseHex(primary) ?? { r: 124, g: 108, b: 240 };
    const ph = rgbToHsl(p);
    const base = fallbackAccent && parseHex(fallbackAccent)
      ? rgbToHsl(parseHex(fallbackAccent)!)
      : ph;
    const acc = hslToHex(base.h, Math.max(0.35, base.s), dark ? 0.68 : 0.42);
    return {
      field: dark ? "#0c0d12" : "#f7f5fb",
      onField: dark ? "#f3f1f8" : "#141218",
      accent: acc,
      onAccent: dark ? "#15121f" : "#ffffff",
      ambient: dark ? tone(primary, 28, 0.8) : tone(primary, 88, 0.8),
    };
  }
  const primary = seeds[0];
  const secondary = seeds[1];
  if (dark) {
    return {
      field: tone(primary, 10),
      onField: tone(primary, 92),
      accent: tone(primary, 80),
      onAccent: tone(primary, 20),
      ambient: tone(secondary, 28),
    };
  }
  return {
    field: tone(primary, 96),
    onField: tone(primary, 10),
    accent: tone(primary, 40),
    onAccent: "#ffffff",
    ambient: tone(secondary, 88),
  };
}

export function buildPalette(
  track: ArchiveTuneTrack | null | undefined,
  dark: boolean,
  seeds?: [string, string] | null,
  accentOverride?: string | null,
): ArchiveTunePalette {
  const primary = trackColorSeed(track, dark);
  const base = v11Palette(seeds, dark, track, accentOverride);
  const accent = accentOverride ?? (dark ? tone(primary, 78, 0.9) : tone(primary, 40, 0.95));
  const field = base.field;
  const onField = base.onField;
  const ambient = base.ambient;
  const surface = dark ? mixHex(field, "#ffffff", 0.06) : mixHex(field, "#000000", 0.03);
  const surfaceVariant = dark ? mixHex(field, "#ffffff", 0.12) : mixHex(field, "#000000", 0.06);
  const outline = dark ? withAlpha(onField, 0.18) : withAlpha(onField, 0.14);
  const secondary = mixHex(onField, field, 0.38);
  const g1 = dark ? tone(primary, 26, 0.95) : tone(primary, 80, 0.9);
  const g2 = dark ? ensureComfortable(mixHex(primary, "#000000", 0.45)) : tone(primary, 60, 0.85);
  const g3 = dark ? "#050507" : tone(primary, 94, 0.8);
  return {
    field,
    onField,
    accent,
    onAccent: base.onAccent,
    ambient,
    secondary,
    onSurface: dark ? "#f4f2f7" : "#141218",
    surface,
    surfaceVariant,
    outline,
    gradient: [g1, g2, g3],
  };
}

/** Palette for the V9/V10 fixed-background designs: near-black field (dark) or paper (light). */
export function fixedStagePalette(
  track: ArchiveTuneTrack | null | undefined,
  dark: boolean,
  design: "V9" | "V10",
): ArchiveTunePalette {
  const primary = trackColorSeed(track, dark);
  const p = rgbToHsl(parseHex(primary) ?? { r: 124, g: 108, b: 240 });
  if (design === "V10") {
    // Two-tone editorial contract: field + accent, serif italic headline.
    if (dark) {
      return {
        ...buildPalette(track, true, null),
        field: "#0a0b0e",
        onField: "#f5f3ef",
        accent: hslToHex(p.h, Math.max(0.5, p.s), 0.72),
        onAccent: "#0b0b0e",
        ambient: mixHex("#0a0b0e", hslToHex(p.h, p.s, 0.5), 0.5),
        surface: "#111216",
        surfaceVariant: "#181a20",
        gradient: ["#111216", "#0a0b0e", "#050506"],
      };
    }
    return {
      ...buildPalette(track, false, null),
      field: "#f6f3ec",
      onField: "#15130f",
      accent: hslToHex(p.h, Math.max(0.5, p.s), 0.34),
      onAccent: "#ffffff",
      ambient: tone(primary, 88, 0.9),
      surface: "#efebe2",
      surfaceVariant: "#e7e2d8",
      gradient: ["#fbf9f4", "#f1ede5", "#e6e1d7"],
    };
  }
  // V9: dynamic background from artwork colour, white foreground.
  if (dark) {
    const top = mixHex("#07080c", hslToHex(p.h, p.s, 0.34), 0.72);
    const mid = mixHex("#07080c", hslToHex(p.h, p.s, 0.2), 0.5);
    return {
      ...buildPalette(track, true, null),
      field: "#08090d",
      onField: "#ffffff",
      accent: hslToHex(p.h, Math.max(0.45, p.s), 0.7),
      onAccent: "#0a0a0c",
      gradient: [top, mid, "#07080c"],
      surface: "#12141b",
      surfaceVariant: "#191c25",
    };
  }
  const top = mixHex("#f7f8fb", hslToHex(p.h, Math.max(0.35, p.s), 0.82), 0.8);
  const mid = mixHex("#f7f8fb", hslToHex(p.h, Math.max(0.35, p.s), 0.9), 0.7);
  return {
    ...buildPalette(track, false, null),
    field: "#f7f8fb",
    onField: "#0b0c10",
    accent: hslToHex(p.h, Math.max(0.45, p.s), 0.4),
    onAccent: "#ffffff",
    gradient: [top, mid, "#f7f8fb"],
    surface: "#ffffff",
    surfaceVariant: "#eef0f5",
  };
}

/**
 * Try to pull a representative colour out of the artwork in the browser.
 * Resolves null for cross-origin pixels, missing art, or SSR.
 */
export function extractArtworkColor(url: string | null | undefined): Promise<string | null> {
  if (!url || typeof window === "undefined" || typeof Image === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.decoding = "async";
      img.onload = () => {
        try {
          const size = 36;
          const canvas = document.createElement("canvas");
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext("2d", { willReadFrequently: true });
          if (!ctx) return resolve(null);
          ctx.drawImage(img, 0, 0, size, size);
          const data = ctx.getImageData(0, 0, size, size).data;
          let r = 0, g = 0, b = 0, weight = 0;
          for (let i = 0; i < data.length; i += 4) {
            const a = data[i + 3] / 255;
            if (a < 0.5) continue;
            const max = Math.max(data[i], data[i + 1], data[i + 2]);
            const min = Math.min(data[i], data[i + 1], data[i + 2]);
            const sat = max === 0 ? 0 : (max - min) / max;
            // Prefer saturated, mid-luminance pixels; they carry the cover's ink.
            const lum = (max + min) / 510;
            const w = a * (0.4 + sat) * (1 - Math.abs(lum - 0.5) * 1.2);
            r += data[i] * w;
            g += data[i + 1] * w;
            b += data[i + 2] * w;
            weight += w;
          }
          if (weight <= 0) return resolve(null);
          const rgb = { r: r / weight, g: g / weight, b: b / weight };
          const hsl = rgbToHsl(rgb);
          if (hsl.s < 0.06) {
            resolve(hslToHex(hsl.h, 0.42, hsl.l > 0.5 ? 0.55 : 0.42));
            return;
          }
          resolve(hslToHex(hsl.h, Math.max(0.38, Math.min(0.88, hsl.s)), Math.max(0.34, Math.min(0.68, hsl.l))));
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = url;
    } catch {
      resolve(null);
    }
  });
}
