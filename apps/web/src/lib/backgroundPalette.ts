export interface BackgroundPalette {
  primary: string;
  secondary: string;
  tertiary: string;
  base: string;
  key: string;
}

interface Rgb {
  r: number;
  g: number;
  b: number;
}

interface Hsl {
  h: number;
  s: number;
  l: number;
}

interface Bucket {
  weight: number;
  r: number;
  g: number;
  b: number;
  hue: number | null;
}

type ColorRole = "primary" | "secondary" | "tertiary" | "base";

const ACCENT_RGB: Rgb = { r: 255, g: 69, b: 58 };
const SAMPLE_SIZE = 48;
const MAX_CACHE = 48;

export const FALLBACK_PALETTE: BackgroundPalette = {
  primary: "rgb(58 66 84)",
  secondary: "rgb(42 49 66)",
  tertiary: "rgb(74 84 106)",
  base: "rgb(10 11 15)",
  key: "fallback",
};

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

function wrapHue(value: number): number {
  const h = value % 360;
  return h < 0 ? h + 360 : h;
}

function rgbToHsl({ r, g, b }: Rgb): Hsl {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  let h: number;
  if (max === rn) h = ((gn - bn) / d) % 6;
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return { h: wrapHue(h * 60), s: clamp(s, 0, 1), l };
}

function hslToRgb({ h, s, l }: Hsl): Rgb {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const hp = wrapHue(h) / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  let r = 0;
  let g = 0;
  let b = 0;
  if (hp < 1) [r, g, b] = [c, x, 0];
  else if (hp < 2) [r, g, b] = [x, c, 0];
  else if (hp < 3) [r, g, b] = [0, c, x];
  else if (hp < 4) [r, g, b] = [0, x, c];
  else if (hp < 5) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const m = l - c / 2;
  return {
    r: Math.round(clamp((r + m) * 255, 0, 255)),
    g: Math.round(clamp((g + m) * 255, 0, 255)),
    b: Math.round(clamp((b + m) * 255, 0, 255)),
  };
}

function formatRgb({ r, g, b }: Rgb): string {
  return `rgb(${Math.round(r)} ${Math.round(g)} ${Math.round(b)})`;
}

function keyForRgb(rgb: Rgb): string {
  return `${Math.round(rgb.r)},${Math.round(rgb.g)},${Math.round(rgb.b)}`;
}

function isAccentRed({ r, g, b }: Rgb): boolean {
  const dr = r - ACCENT_RGB.r;
  const dg = g - ACCENT_RGB.g;
  const db = b - ACCENT_RGB.b;
  return dr * dr + dg * dg + db * db < 900;
}

function isBrightRed(hsl: Hsl): boolean {
  const nearRedHue = hsl.h <= 22 || hsl.h >= 338;
  return nearRedHue && hsl.s >= 0.7 && hsl.l >= 0.42;
}

function parseAlpha(value: string | undefined): number {
  if (value === undefined || value === "") return 1;
  const trimmed = value.trim();
  const parsed = trimmed.endsWith("%") ? Number.parseFloat(trimmed) / 100 : Number.parseFloat(trimmed);
  return Number.isFinite(parsed) ? parsed : 0;
}

function parseChannel(token: string): number {
  const trimmed = token.trim();
  if (trimmed.endsWith("%")) return clamp(Number.parseFloat(trimmed), 0, 100) * 2.55;
  return clamp(Number.parseFloat(trimmed), 0, 255);
}

function parseHue(token: string): number {
  const trimmed = token.trim().toLowerCase();
  const value = Number.parseFloat(trimmed);
  if (!Number.isFinite(value)) return 0;
  if (trimmed.endsWith("turn")) return value * 360;
  if (trimmed.endsWith("rad")) return (value * 180) / Math.PI;
  return value;
}

function parseSaturationLightness(token: string): number {
  const trimmed = token.trim();
  const value = Number.parseFloat(trimmed);
  if (!Number.isFinite(value)) return 0;
  return clamp(trimmed.endsWith("%") ? value / 100 : value, 0, 1);
}

export function parseTintColor(input: string | null | undefined): Rgb | null {
  if (!input) return null;
  const value = input.trim();
  if (!value) return null;
  let rgb: Rgb | null = null;
  const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(value);
  if (hex) {
    const digits = hex[1];
    if (digits.length === 3 || digits.length === 4) {
      const r = Number.parseInt(digits[0] + digits[0], 16);
      const g = Number.parseInt(digits[1] + digits[1], 16);
      const b = Number.parseInt(digits[2] + digits[2], 16);
      const a = digits.length === 4 ? Number.parseInt(digits[3] + digits[3], 16) / 255 : 1;
      if (a >= 0.05) rgb = { r, g, b };
    } else {
      const r = Number.parseInt(digits.slice(0, 2), 16);
      const g = Number.parseInt(digits.slice(2, 4), 16);
      const b = Number.parseInt(digits.slice(4, 6), 16);
      const a = digits.length === 8 ? Number.parseInt(digits.slice(6, 8), 16) / 255 : 1;
      if (a >= 0.05) rgb = { r, g, b };
    }
  } else {
    const fn = /^(rgba?|hsla?)\(([^)]+)\)$/i.exec(value);
    if (fn) {
      const name = fn[1].toLowerCase();
      const args = fn[2].includes(",")
        ? fn[2].split(",").map((part) => part.trim()).filter((part) => part.length > 0)
        : fn[2].replace("/", " ").split(/\s+/).filter((part) => part.length > 0);
      if (name.startsWith("rgb") && args.length >= 3) {
        const alpha = args.length >= 4 ? parseAlpha(args[3]) : 1;
        if (alpha >= 0.05) {
          const r = parseChannel(args[0]);
          const g = parseChannel(args[1]);
          const b = parseChannel(args[2]);
          if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) rgb = { r, g, b };
        }
      } else if (name.startsWith("hsl") && args.length >= 3) {
        const alpha = args.length >= 4 ? parseAlpha(args[3]) : 1;
        if (alpha >= 0.05) {
          const h = parseHue(args[0]);
          const s = parseSaturationLightness(args[1]);
          const l = parseSaturationLightness(args[2]);
          rgb = hslToRgb({ h, s, l });
        }
      }
    }
  }
  if (!rgb) return null;
  if (isAccentRed(rgb)) return null;
  if (isBrightRed(rgbToHsl(rgb))) return null;
  return rgb;
}

function tameHsl(hsl: Hsl, role: ColorRole): Rgb {
  let { h, s, l } = hsl;
  h = wrapHue(h);
  if (role === "base") {
    return hslToRgb({ h, s: clamp(s, 0, 0.26), l: 0.06 });
  }
  const limits =
    role === "primary"
      ? { maxS: 0.58, minL: 0.28, maxL: 0.38 }
      : role === "secondary"
        ? { maxS: 0.5, minL: 0.19, maxL: 0.29 }
        : { maxS: 0.44, minL: 0.3, maxL: 0.42 };
  s = clamp(s, 0, limits.maxS);
  l = clamp(l, limits.minL, limits.maxL);
  if (h <= 22 || h >= 338) {
    s = Math.min(s, role === "primary" ? 0.26 : 0.22);
    l = Math.min(l, role === "primary" ? 0.3 : 0.26);
  }
  return hslToRgb({ h, s, l });
}

function paletteFromRgb(primary: Rgb, secondary: Rgb, tertiary: Rgb, base: Rgb): BackgroundPalette {
  const primaryStr = formatRgb(primary);
  const secondaryStr = formatRgb(secondary);
  const tertiaryStr = formatRgb(tertiary);
  const baseStr = formatRgb(base);
  return {
    primary: primaryStr,
    secondary: secondaryStr,
    tertiary: tertiaryStr,
    base: baseStr,
    key: `${keyForRgb(primary)}|${keyForRgb(secondary)}|${keyForRgb(tertiary)}|${keyForRgb(base)}`,
  };
}

function rotateHsl(hsl: Hsl, delta: number, satScale: number, lightScale: number): Hsl {
  return { h: wrapHue(hsl.h + delta), s: hsl.s * satScale, l: hsl.l * lightScale };
}

export function extractPaletteFromImage(
  source: CanvasImageSource,
  width: number,
  height: number,
): BackgroundPalette | null {
  if (typeof document === "undefined" || width < 1 || height < 1) return null;
  try {
    const canvas = document.createElement("canvas");
    canvas.width = SAMPLE_SIZE;
    canvas.height = SAMPLE_SIZE;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(source, 0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
    const data = ctx.getImageData(0, 0, SAMPLE_SIZE, SAMPLE_SIZE).data;
    const buckets = new Map<number, Bucket>();
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 32) continue;
      const rgb: Rgb = { r: data[i], g: data[i + 1], b: data[i + 2] };
      const hsl = rgbToHsl(rgb);
      if (hsl.l < 0.03 || hsl.l > 0.96) continue;
      if (hsl.s < 0.07 && hsl.l > 0.88) continue;
      let bucketId: number;
      let weight: number;
      if (hsl.s < 0.09) {
        bucketId = 24 + (hsl.l > 0.45 ? 1 : 0);
        weight = 0.35;
      } else {
        bucketId = Math.floor(hsl.h / 15) % 24;
        weight = 1 + hsl.s * 2.2;
        if (hsl.l < 0.1) weight *= 0.55;
      }
      const bucket = buckets.get(bucketId);
      const pr = rgb.r * weight;
      const pg = rgb.g * weight;
      const pb = rgb.b * weight;
      if (bucket) {
        bucket.weight += weight;
        bucket.r += pr;
        bucket.g += pg;
        bucket.b += pb;
      } else {
        buckets.set(bucketId, {
          weight,
          r: pr,
          g: pg,
          b: pb,
          hue: bucketId < 24 ? bucketId * 15 + 7.5 : null,
        });
      }
    }
    if (buckets.size === 0) return null;
    const sorted = [...buckets.entries()].sort((a, b) => b[1].weight - a[1].weight || a[0] - b[0]);
    const toRgb = (bucket: Bucket): Rgb => ({
      r: bucket.r / bucket.weight,
      g: bucket.g / bucket.weight,
      b: bucket.b / bucket.weight,
    });
    const primaryBucket = sorted[0][1];
    const secondaryEntry =
      sorted.slice(1).find(([, bucket]) => {
        if (primaryBucket.hue === null || bucket.hue === null) return true;
        const diff = Math.abs(primaryBucket.hue - bucket.hue);
        return Math.min(diff, 360 - diff) >= 45;
      })?.[1] ?? null;
    const tertiaryEntry =
      sorted.find(([, bucket]) => bucket !== primaryBucket && bucket !== secondaryEntry)?.[1] ?? null;
    const primaryRgb = tameHsl(rgbToHsl(toRgb(primaryBucket)), "primary");
    const primaryHsl = rgbToHsl(toRgb(primaryBucket));
    const secondaryBase = secondaryEntry ? rgbToHsl(toRgb(secondaryEntry)) : rotateHsl(primaryHsl, 34, 0.9, 0.8);
    const secondaryRgb = tameHsl(secondaryBase, "secondary");
    const tertiaryBase = tertiaryEntry
      ? rgbToHsl(toRgb(tertiaryEntry))
      : rotateHsl(primaryHsl, -30, 0.78, 1.05);
    const tertiaryRgb = tameHsl(tertiaryBase, "tertiary");
    const baseRgb = tameHsl(primaryHsl, "base");
    return paletteFromRgb(primaryRgb, secondaryRgb, tertiaryRgb, baseRgb);
  } catch {
    return null;
  }
}

export function buildPalette(
  imagePalette: BackgroundPalette | null,
  tint: string | null | undefined,
): BackgroundPalette {
  const tintRgb = parseTintColor(tint);
  if (!tintRgb) return imagePalette ?? FALLBACK_PALETTE;
  const tintHsl = rgbToHsl(tintRgb);
  const primaryRgb = tameHsl(tintHsl, "primary");
  const secondaryHsl = imagePalette ? null : rotateHsl(tintHsl, 32, 0.85, 0.78);
  const tertiaryHsl = imagePalette ? null : rotateHsl(tintHsl, -28, 0.75, 1.02);
  const secondary = imagePalette ? imagePalette.secondary : formatRgb(tameHsl(secondaryHsl!, "secondary"));
  const tertiary = imagePalette ? imagePalette.tertiary : formatRgb(tameHsl(tertiaryHsl!, "tertiary"));
  const baseRgb = tameHsl(tintHsl, "base");
  const primary = formatRgb(primaryRgb);
  const base = formatRgb(baseRgb);
  const key = `${keyForRgb(primaryRgb)}|${secondary}|${tertiary}|${keyForRgb(baseRgb)}`;
  if (key === imagePalette?.key) return imagePalette;
  return { primary, secondary, tertiary, base, key };
}

export function rememberImagePalette(
  cache: Map<string, BackgroundPalette | null>,
  image: string,
  palette: BackgroundPalette | null,
): void {
  if (cache.has(image)) cache.delete(image);
  cache.set(image, palette);
  while (cache.size > MAX_CACHE) {
    const oldest = cache.keys().next().value as string | undefined;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
}
