// Liquid-glass lens maps for SVG-backdrop refraction.
//
// Builds two PNG data URLs for a pill-shaped rounded rectangle:
//   - displacement: RG-normalized refraction vectors (128 = neutral)
//   - specular: white-alpha rim highlight
// Surface height uses the convex squircle from
// https://kube.io/blog/liquid-glass-css-svg/; the gradient of the rounded-rect
// SDF supplies the surface normal. Maps are sized to the CSS border box so the
// filter's feImage sits at 1:1 pixels with the element.

export interface LiquidGlassMaps {
  displacement: string;
  specular: string;
  scale: number;
  bezel: number;
  width: number;
  height: number;
}

const SAMPLES = 128;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function squircle(t: number): number {
  const x = clamp(t, 0, 1);
  return Math.pow(1 - Math.pow(1 - x, 4), 0.25);
}

function buildMagnitudeTable(): Float32Array {
  const raw = new Float32Array(SAMPLES + 1);
  const delta = 0.001;
  let max = 0;
  for (let i = 0; i <= SAMPLES; i++) {
    const t = i / SAMPLES;
    const a = Math.max(0, t - delta);
    const b = Math.min(1, t + delta);
    const d = (squircle(b) - squircle(a)) / Math.max(1e-6, b - a);
    raw[i] = Math.max(0, d);
    if (raw[i] > max) max = raw[i];
  }
  if (max <= 0) max = 1;
  for (let i = 0; i <= SAMPLES; i++) raw[i] /= max;
  return raw;
}

const MAG_TABLE = buildMagnitudeTable();

function magAt(t: number): number {
  const p = clamp(t, 0, 1) * SAMPLES;
  const i = Math.floor(p);
  const f = p - i;
  const a = MAG_TABLE[i] ?? 0;
  const b = MAG_TABLE[Math.min(SAMPLES, i + 1)] ?? a;
  return a + (b - a) * f;
}

function sdfRoundedRect(
  x: number,
  y: number,
  cx: number,
  cy: number,
  hw: number,
  hh: number,
  r: number,
): number {
  const qx = Math.abs(x - cx) - (hw - r);
  const qy = Math.abs(y - cy) - (hh - r);
  const ax = Math.max(qx, 0);
  const ay = Math.max(qy, 0);
  return Math.hypot(ax, ay) + Math.min(Math.max(qx, qy), 0) - r;
}

export function buildLiquidGlassMaps(
  width: number,
  height: number,
  opts: { bezel?: number; strength?: number; light?: [number, number] } = {},
): LiquidGlassMaps | null {
  if (typeof document === "undefined") return null;
  const w = clamp(Math.round(width), 8, 1024);
  const h = clamp(Math.round(height), 8, 256);
  const bezel = clamp(opts.bezel ?? h * 0.5, 2, Math.min(w, h) / 2);
  const strength = Math.max(0, opts.strength ?? clamp(h * 0.34, 4, 18));
  const light = opts.light ?? [-0.5, -0.866];
  const ll = Math.hypot(light[0], light[1]) || 1;
  const lx = light[0] / ll;
  const ly = light[1] / ll;

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const dImg = ctx.createImageData(w, h);
  const dData = dImg.data;
  const sImg = ctx.createImageData(w, h);
  const sData = sImg.data;

  const cx = w / 2;
  const cy = h / 2;
  const hw = w / 2;
  const hh = h / 2;
  const r = Math.min(hw, hh);
  const eps = 0.5;

  for (let py = 0; py < h; py++) {
    for (let px = 0; px < w; px++) {
      const idx = (py * w + px) * 4;
      const x = px + 0.5;
      const y = py + 0.5;
      const sd = sdfRoundedRect(x, y, cx, cy, hw, hh, r);
      const inside = -sd;
      let dr = 128;
      let dg = 128;
      let sa = 0;

      if (inside > 0 && inside < bezel) {
        const gxRaw = sdfRoundedRect(x + eps, y, cx, cy, hw, hh, r) - sdfRoundedRect(x - eps, y, cx, cy, hw, hh, r);
        const gyRaw = sdfRoundedRect(x, y + eps, cx, cy, hw, hh, r) - sdfRoundedRect(x, y - eps, cx, cy, hw, hh, r);
        const gl = Math.hypot(gxRaw, gyRaw);
        if (gl > 1e-6) {
          const gx = gxRaw / gl;
          const gy = gyRaw / gl;
          const t = inside / bezel;
          const mag = magAt(t);
          // Convex lens: bend the sample inward toward the centre.
          const vx = -gx * mag;
          const vy = -gy * mag;
          dr = Math.round(clamp(128 + vx * 127, 0, 255));
          dg = Math.round(clamp(128 + vy * 127, 0, 255));

          const facing = Math.max(0, gx * lx + gy * ly);
          const edge = Math.pow(1 - t, 4);
          const broad = Math.pow(facing, 2) * Math.pow(1 - t, 1.2);
          const alpha = clamp(edge * facing * 0.9 + broad * 0.16, 0, 1);
          sa = Math.round(alpha * 255);
        }
      }
      dData[idx] = dr;
      dData[idx + 1] = dg;
      dData[idx + 2] = 128;
      dData[idx + 3] = 255;
      sData[idx] = 255;
      sData[idx + 1] = 255;
      sData[idx + 2] = 255;
      sData[idx + 3] = sa;
    }
  }

  ctx.putImageData(dImg, 0, 0);
  const displacement = canvas.toDataURL("image/png");
  ctx.putImageData(sImg, 0, 0);
  const specular = canvas.toDataURL("image/png");

  return { displacement, specular, scale: strength, bezel, width: w, height: h };
}

// `backdrop-filter: url()` is valid syntax everywhere, so CSS.supports() reports
// true even in Firefox (non-GPU SVG filters are skipped) and WebKit (SVG
// backdrop filters are unsupported). Gate refraction on the Chromium engine,
// which is the only renderer that actually draws feImage + feDisplacementMap
// through the backdrop path.
export function isChromiumBrowser(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  // Every iOS browser is WebKit, including CriOS/FxiOS.
  if (/iPhone|iPad|iPod/i.test(ua)) return false;
  const uaData = (navigator as any).userAgentData;
  if (uaData && Array.isArray(uaData.brands) && uaData.brands.length > 0) {
    return uaData.brands.some((brand: { brand?: string }) =>
      /Chromium|Google Chrome|Microsoft Edge|Opera|Brave/i.test(brand.brand || ""),
    );
  }
  if (/(Firefox|FxiOS)\//i.test(ua)) return false;
  return /(HeadlessChrome|Chrome|Chromium|Edg|OPR)\//i.test(ua);
}

export function supportsSvgBackdropFilter(): boolean {
  return isChromiumBrowser();
}
