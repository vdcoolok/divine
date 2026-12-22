import { proxyImageUrl } from "./api.ts";

export interface ColorBucket {
  id: string;
  label: string;
  hue: number;
  sample: string;
}

export const COLOR_BUCKETS: ColorBucket[] = [
  { id: "red", label: "Red", hue: 0, sample: "#ff4d4d" },
  { id: "orange", label: "Orange", hue: 28, sample: "#ff9838" },
  { id: "yellow", label: "Yellow", hue: 52, sample: "#ffd84d" },
  { id: "green", label: "Green", hue: 120, sample: "#4dd67a" },
  { id: "teal", label: "Teal", hue: 172, sample: "#3ad6c8" },
  { id: "blue", label: "Blue", hue: 215, sample: "#4d9bff" },
  { id: "purple", label: "Purple", hue: 275, sample: "#a45cff" },
  { id: "pink", label: "Pink", hue: 330, sample: "#ff5c9a" },
];

const SAMPLE = 24;
const HUE_BINS = 24;
const CACHE_LIMIT = 900;
const IMAGE_TIMEOUT_MS = 6000;
const CONCURRENCY = 6;

const hueCache = new Map<string, number | null>();

function wrapHue(value: number): number {
  const h = value % 360;
  return h < 0 ? h + 360 : h;
}

export function hueDistance(a: number, b: number): number {
  const d = Math.abs(wrapHue(a) - wrapHue(b));
  return d > 180 ? 360 - d : d;
}

export function bucketForHue(hue: number | null): ColorBucket | null {
  if (hue === null || !Number.isFinite(hue)) return null;
  let best: ColorBucket | null = null;
  let bestDistance = 360;
  for (const bucket of COLOR_BUCKETS) {
    const distance = hueDistance(hue, bucket.hue);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = bucket;
    }
  }
  return best;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.decoding = "async";
    let done = false;
    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      reject(new Error("image timeout"));
    }, IMAGE_TIMEOUT_MS);
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(img);
    };
    img.onload = finish;
    img.onerror = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      reject(new Error("image error"));
    };
    img.src = url;
  });
}

function dominantHueFromImage(img: HTMLImageElement): number | null {
  if (typeof document === "undefined") return null;
  try {
    const canvas = document.createElement("canvas");
    canvas.width = SAMPLE;
    canvas.height = SAMPLE;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, SAMPLE, SAMPLE);
    const data = ctx.getImageData(0, 0, SAMPLE, SAMPLE).data;
    const weights = new Float64Array(HUE_BINS);
    const hues = new Float64Array(HUE_BINS);
    let colourful = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 96) continue;
      const r = data[i] / 255;
      const g = data[i + 1] / 255;
      const b = data[i + 2] / 255;
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const l = (max + min) / 2;
      if (l < 0.08 || l > 0.92) continue;
      const d = max - min;
      if (d < 0.06) continue;
      const s = d / (1 - Math.abs(2 * l - 1));
      if (s < 0.16) continue;
      let h = 0;
      if (max === r) h = ((g - b) / d) % 6;
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h = wrapHue(h * 60);
      const bin = Math.floor(h / (360 / HUE_BINS)) % HUE_BINS;
      const weight = s * s * (1 - Math.abs(l - 0.5) * 0.9);
      weights[bin] += weight;
      hues[bin] += h * weight;
      colourful += weight;
    }
    if (colourful < 1.2) return null;
    const smoothed = new Float64Array(HUE_BINS);
    for (let i = 0; i < HUE_BINS; i += 1) {
      smoothed[i] = weights[(i + HUE_BINS - 1) % HUE_BINS] * 0.5 + weights[i] + weights[(i + 1) % HUE_BINS] * 0.5;
    }
    let bestBin = 0;
    for (let i = 1; i < HUE_BINS; i += 1) {
      if (smoothed[i] > smoothed[bestBin]) bestBin = i;
    }
    if (smoothed[bestBin] <= 0) return null;
    return wrapHue(hues[bestBin] / weights[bestBin]);
  } catch {
    return null;
  }
}

export async function thumbnailHue(thumbnail: string | null | undefined): Promise<number | null> {
  const url = (thumbnail ?? "").trim();
  if (!url) return null;
  if (hueCache.has(url)) return hueCache.get(url) ?? null;
  let hue: number | null = null;
  try {
    const source = url.startsWith("data:") || url.startsWith("blob:") ? url : await proxyImageUrl(url);
    const img = await loadImage(source);
    hue = dominantHueFromImage(img);
  } catch {
    hue = null;
  }
  if (hueCache.size >= CACHE_LIMIT) {
    const first = hueCache.keys().next().value;
    if (first !== undefined) hueCache.delete(first);
  }
  hueCache.set(url, hue);
  return hue;
}

export async function mapThumbnailHues(
  tracks: { id: string; thumbnail: string | null }[],
  onProgress?: (done: number, total: number) => void,
): Promise<Map<string, number | null>> {
  const out = new Map<string, number | null>();
  const unique = new Set<string>();
  for (const track of tracks) {
    const url = (track.thumbnail ?? "").trim();
    if (url) unique.add(url);
  }
  const urls = [...unique];
  let cursor = 0;
  let done = 0;
  const worker = async () => {
    while (true) {
      const index = cursor;
      cursor += 1;
      if (index >= urls.length) return;
      await thumbnailHue(urls[index] ?? null);
      done += 1;
      onProgress?.(done, urls.length);
    }
  };
  if (urls.length > 0) {
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, urls.length) }, () => worker()));
  }
  for (const track of tracks) {
    const url = (track.thumbnail ?? "").trim();
    out.set(track.id, url ? (hueCache.get(url) ?? null) : null);
  }
  return out;
}
