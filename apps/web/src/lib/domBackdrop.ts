// Fast DOM-to-canvas snapshot of the content behind the dock selection pill.
//
// The WebGL lens needs a texture of what sits behind the pill, including the
// dock surface so the moving bubble refracts the real page instead of a flat
// tint. Cloning the whole app with html2canvas is slow (hundreds of ms per
// capture) and drops cross-origin artwork. This walks only the elements that
// intersect the dock rectangle, paints their backgrounds/gradients/images/text
// in DOM order, and caches CORS images so scroll refreshes stay cheap.

import {
  prepareDockBackdrop,
  paintDockSurface,
  resolveGlassBackground,
  type GlassBackdropOptions,
  type GlassRect,
} from "./liquidGlass.ts";

type RGBA = [number, number, number, number];
type Radii = [number, number, number, number];

interface SnapshotCtx {
  ctx: CanvasRenderingContext2D;
  rect: GlassRect;
  scale: number;
  painted: number;
  onImageReady?: () => void;
}

export interface BackdropSnapshot {
  canvas: HTMLCanvasElement;
  painted: number;
}

interface CacheEntry {
  img: HTMLImageElement;
  state: "loading" | "ready" | "failed";
  waiters: Set<() => void>;
}

const IMAGE_CACHE_LIMIT = 96;
const imageCache = new Map<string, CacheEntry>();

function splitTopLevel(input: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === "(") depth++;
    else if (ch === ")") depth = Math.max(0, depth - 1);
    else if (ch === "," && depth === 0) {
      out.push(input.slice(start, i).trim());
      start = i + 1;
    }
  }
  out.push(input.slice(start).trim());
  return out.filter(Boolean);
}

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function parseCssColor(input: string): RGBA | null {
  if (!input) return null;
  const value = input.trim();
  const lower = value.toLowerCase();
  if (lower === "transparent") return [0, 0, 0, 0];
  if (lower === "white") return [255, 255, 255, 1];
  if (lower === "black") return [0, 0, 0, 1];
  if (lower === "currentcolor") return null;

  const short = /^#([0-9a-f]{3,4})$/i.exec(value);
  if (short) {
    const h = short[1];
    return [
      parseInt(h[0] + h[0], 16),
      parseInt(h[1] + h[1], 16),
      parseInt(h[2] + h[2], 16),
      h.length === 4 ? parseInt(h[3] + h[3], 16) / 255 : 1,
    ];
  }
  const full = /^#([0-9a-f]{6}(?:[0-9a-f]{2})?)$/i.exec(value);
  if (full) {
    const h = full[1];
    return [
      parseInt(h.slice(0, 2), 16),
      parseInt(h.slice(2, 4), 16),
      parseInt(h.slice(4, 6), 16),
      h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1,
    ];
  }
  const rgb = /^rgba?\(([^)]+)\)$/i.exec(value);
  if (rgb) {
    const parts = rgb[1].split(/[,\s/]+/).filter(Boolean);
    if (parts.length >= 3) {
      const chan = (p: string) =>
        p.endsWith("%") ? clampByte((parseFloat(p) / 100) * 255) : clampByte(parseFloat(p));
      const nums = parts.slice(0, 3).map(chan);
      if (nums.every(Number.isFinite)) {
        let a = 1;
        if (parts.length >= 4) {
          const ap = parts[3];
          a = ap.endsWith("%") ? parseFloat(ap) / 100 : parseFloat(ap);
          if (!Number.isFinite(a)) a = 1;
        }
        return [nums[0], nums[1], nums[2], Math.max(0, Math.min(1, a))];
      }
    }
  }
  const srgb = /^color\(\s*srgb\s+([^)]+)\)$/i.exec(value);
  if (srgb) {
    const parts = srgb[1].split(/[\s/]+/).filter(Boolean);
    if (parts.length >= 3) {
      const chan = (p: string) =>
        p.endsWith("%") ? clampByte((parseFloat(p) / 100) * 255) : clampByte(parseFloat(p) * 255);
      const nums = parts.slice(0, 3).map(chan);
      let a = 1;
      if (parts.length >= 4) {
        a = parts[3].endsWith("%") ? parseFloat(parts[3]) / 100 : parseFloat(parts[3]);
        if (!Number.isFinite(a)) a = 1;
      }
      if (nums.every(Number.isFinite)) return [nums[0], nums[1], nums[2], Math.max(0, Math.min(1, a))];
    }
  }
  return null;
}

function cssColor(c: RGBA): string {
  return `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${c[3]})`;
}

function sameOriginOrInline(url: string): boolean {
  if (/^(data:|blob:)/i.test(url)) return true;
  try {
    const u = new URL(url, location.href);
    return u.origin === location.origin;
  } catch {
    return false;
  }
}

function loadImage(url: string, onReady?: () => void): HTMLImageElement | null {
  let entry = imageCache.get(url);
  if (!entry) {
    const img = new Image();
    if (!sameOriginOrInline(url)) img.crossOrigin = "anonymous";
    img.decoding = "async";
    entry = { img, state: "loading", waiters: new Set() };
    imageCache.set(url, entry);
    if (imageCache.size > IMAGE_CACHE_LIMIT) {
      for (const [k, v] of imageCache) {
        if (v.state !== "loading" && k !== url) imageCache.delete(k);
        if (imageCache.size <= IMAGE_CACHE_LIMIT) break;
      }
    }
    const created = entry;
    img.onload = () => {
      const cur = imageCache.get(url);
      if (!cur || cur !== created) return;
      cur.state = img.naturalWidth > 0 ? "ready" : "failed";
      const waiters = Array.from(cur.waiters);
      cur.waiters.clear();
      for (const fn of waiters) {
        try {
          fn();
        } catch {}
      }
    };
    img.onerror = () => {
      const cur = imageCache.get(url);
      if (!cur || cur !== created) return;
      cur.state = "failed";
      cur.waiters.clear();
    };
    img.src = url;
    entry = imageCache.get(url)!;
  }
  if (entry.state === "ready") return entry.img;
  if (entry.state === "loading" && onReady) entry.waiters.add(onReady);
  return null;
}

function drawableForImageElement(imgEl: HTMLImageElement, onReady?: () => void): HTMLImageElement | null {
  const src = imgEl.currentSrc || imgEl.src;
  if (!src) return null;
  if (imgEl.complete && imgEl.naturalWidth > 0) {
    if (imgEl.crossOrigin !== null || sameOriginOrInline(src)) return imgEl;
  }
  return loadImage(src, onReady);
}

function extractUrl(value: string): string | null {
  const m = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/i.exec(value);
  if (!m) return null;
  const raw = (m[1] ?? m[2] ?? m[3] ?? "").trim();
  if (!raw) return null;
  return raw.replace(/\\(.)/g, "$1");
}

function parseBorderRadii(cs: CSSStyleDeclaration, w: number, h: number): Radii {
  const read = (prop: "borderTopLeftRadius" | "borderTopRightRadius" | "borderBottomRightRadius" | "borderBottomLeftRadius") => {
    const raw = (cs[prop] || "").trim().split(/\s+/)[0] || "0px";
    let v = parseFloat(raw);
    if (!Number.isFinite(v)) return 0;
    if (raw.endsWith("%")) v = (v / 100) * Math.min(w, h);
    return Math.max(0, Math.min(v, Math.min(w, h) / 2));
  };
  return [
    read("borderTopLeftRadius"),
    read("borderTopRightRadius"),
    read("borderBottomRightRadius"),
    read("borderBottomLeftRadius"),
  ];
}

function pathRoundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, radii: Radii): void {
  ctx.beginPath();
  if (typeof ctx.roundRect === "function") {
    try {
      ctx.roundRect(x, y, w, h, radii);
      return;
    } catch {}
  }
  const [tl, tr, br, bl] = radii.map((r) => Math.max(0, Math.min(r, Math.min(w, h) / 2))) as Radii;
  ctx.moveTo(x + tl, y);
  ctx.lineTo(x + w - tr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + tr);
  ctx.lineTo(x + w, y + h - br);
  ctx.quadraticCurveTo(x + w, y + h, x + w - br, y + h);
  ctx.lineTo(x + bl, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - bl);
  ctx.lineTo(x, y + tl);
  ctx.quadraticCurveTo(x, y, x + tl, y);
  ctx.closePath();
}

function parseStopPart(part: string, lengthPx: number): { color: RGBA; pos: number | null } | null {
  const trimmed = part.trim();
  const m = /^(color\([^)]*\)|rgba?\([^)]*\)|#[0-9a-fA-F]{3,8}|[a-zA-Z]+)\s*(.*)$/.exec(trimmed);
  if (!m) return null;
  const color = parseCssColor(m[1]);
  if (!color) return null;
  const rest = m[2] ?? "";
  const posMatch = /(-?[\d.]+)(%|px)?/.exec(rest);
  let pos: number | null = null;
  if (posMatch) {
    const n = parseFloat(posMatch[1]);
    if (Number.isFinite(n)) {
      if (posMatch[2] === "%") pos = n / 100;
      else if (lengthPx > 0) pos = n / lengthPx;
      else pos = n / 100;
    }
  }
  return { color, pos };
}

function normalizeStops(stops: { color: RGBA; pos: number | null }[]): { color: RGBA; pos: number }[] {
  if (stops.length === 0) return [];
  if (stops.length === 1) {
    return [
      { color: stops[0].color, pos: 0 },
      { color: stops[0].color, pos: 1 },
    ];
  }
  const out = stops.map((s) => ({ color: s.color, pos: s.pos }));
  if (out[0].pos == null) out[0].pos = 0;
  if (out[out.length - 1].pos == null) out[out.length - 1].pos = 1;
  let i = 0;
  while (i < out.length) {
    if (out[i].pos == null) {
      let j = i;
      while (j < out.length && out[j].pos == null) j++;
      const prev = out[i - 1].pos ?? 0;
      const next = out[j]?.pos ?? 1;
      const span = j - i + 1;
      for (let k = i; k < j; k++) out[k].pos = prev + ((next - prev) * (k - i + 1)) / span;
      i = j;
    } else {
      i++;
    }
  }
  let last = 0;
  for (const s of out) {
    let p = Math.max(0, Math.min(1, s.pos ?? 0));
    if (p < last) p = last;
    s.pos = p;
    last = p;
  }
  return out as { color: RGBA; pos: number }[];
}

function paintLinearGradient(
  ctx: CanvasRenderingContext2D,
  r: DOMRect,
  args: string,
): boolean {
  const parts = splitTopLevel(args);
  if (parts.length === 0) return false;
  let dx = 0;
  let dy = 1;
  let idx = 0;
  const first = parts[0].trim();
  const angle = /^(-?[\d.]+)(deg|rad|grad|turn)$/i.exec(first);
  if (angle) {
    const n = parseFloat(angle[1]);
    const unit = angle[2].toLowerCase();
    const deg = unit === "deg" ? n : unit === "rad" ? (n * 180) / Math.PI : unit === "grad" ? n * 0.9 : n * 360;
    const rad = (deg * Math.PI) / 180;
    dx = Math.sin(rad);
    dy = -Math.cos(rad);
    idx = 1;
  } else if (/^to\s+/i.test(first)) {
    const words = first.toLowerCase().split(/\s+/).slice(1);
    dx = 0;
    dy = 0;
    for (const w of words) {
      if (w === "left") dx = -1;
      else if (w === "right") dx = 1;
      else if (w === "top") dy = -1;
      else if (w === "bottom") dy = 1;
    }
    if (dx === 0 && dy === 0) dy = 1;
    const len = Math.hypot(dx, dy) || 1;
    dx /= len;
    dy /= len;
    idx = 1;
  }
  const stopsRaw: { color: RGBA; pos: number | null }[] = [];
  for (let i = idx; i < parts.length; i++) {
    const stop = parseStopPart(parts[i], Math.max(r.width, r.height));
    if (stop) stopsRaw.push(stop);
  }
  if (stopsRaw.length === 0) return false;
  const cx = r.left + r.width / 2;
  const cy = r.top + r.height / 2;
  const len = Math.abs(r.width * dx) + Math.abs(r.height * dy);
  const grad = ctx.createLinearGradient(cx - (dx * len) / 2, cy - (dy * len) / 2, cx + (dx * len) / 2, cy + (dy * len) / 2);
  for (const stop of normalizeStops(stopsRaw)) {
    grad.addColorStop(stop.pos, cssColor(stop.color));
  }
  ctx.fillStyle = grad;
  ctx.fillRect(r.left, r.top, r.width, r.height);
  return true;
}

function paintRadialGradient(
  ctx: CanvasRenderingContext2D,
  r: DOMRect,
  args: string,
): boolean {
  const parts = splitTopLevel(args);
  if (parts.length === 0) return false;
  let stopIdx = parts.findIndex((p) => {
    const t = p.trim();
    return /^(color\(|rgba?\(|#|[a-zA-Z]+\s+[\d.-]+%)/i.test(t) && !/^(circle|ellipse|closest|farthest|at)\b/i.test(t);
  });
  if (stopIdx < 0) stopIdx = 0;
  let cx = r.left + r.width / 2;
  let cy = r.top + r.height / 2;
  const geom = parts.slice(0, stopIdx).join(" ");
  const atMatch = /\bat\s+([^\s]+)\s+([^\s]+)/i.exec(geom);
  if (atMatch) {
    const parsePos = (token: string, base: number) => {
      const t = token.trim().toLowerCase();
      if (t === "left" || t === "top") return 0;
      if (t === "right" || t === "bottom") return base;
      if (t === "center") return base / 2;
      const v = parseFloat(t);
      if (!Number.isFinite(v)) return base / 2;
      return t.endsWith("%") ? (v / 100) * base : v;
    };
    cx = r.left + parsePos(atMatch[1], r.width);
    cy = r.top + parsePos(atMatch[2], r.height);
  }
  const stopsRaw: { color: RGBA; pos: number | null }[] = [];
  for (let i = stopIdx; i < parts.length; i++) {
    const stop = parseStopPart(parts[i], Math.max(r.width, r.height));
    if (stop) stopsRaw.push(stop);
  }
  if (stopsRaw.length === 0) return false;
  const radius = Math.max(r.width, r.height) * 0.72;
  const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
  for (const stop of normalizeStops(stopsRaw)) {
    grad.addColorStop(stop.pos, cssColor(stop.color));
  }
  ctx.fillStyle = grad;
  ctx.fillRect(r.left, r.top, r.width, r.height);
  return true;
}

function drawImageBox(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  r: DOMRect,
  fit: string,
  position: string,
): void {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  if (iw <= 0 || ih <= 0) return;
  let dw = r.width;
  let dh = r.height;
  const mode = (fit || "fill").toLowerCase();
  if (mode === "cover") {
    const scale = Math.max(r.width / iw, r.height / ih);
    dw = iw * scale;
    dh = ih * scale;
  } else if (mode === "contain") {
    const scale = Math.min(r.width / iw, r.height / ih);
    dw = iw * scale;
    dh = ih * scale;
  } else if (mode === "none") {
    dw = iw;
    dh = ih;
  } else if (mode === "scale-down") {
    const scale = Math.min(1, r.width / iw, r.height / ih);
    dw = iw * scale;
    dh = ih * scale;
  }
  let px = 0.5;
  let py = 0.5;
  const pos = (position || "50% 50%").trim().split(/\s+/);
  const parsePos = (token: string | undefined, fallback: number) => {
    if (!token) return fallback;
    const t = token.toLowerCase();
    if (t === "left" || t === "top") return 0;
    if (t === "right" || t === "bottom") return 1;
    if (t === "center") return 0.5;
    const v = parseFloat(t);
    if (!Number.isFinite(v)) return fallback;
    return t.endsWith("%") ? v / 100 : 0.5;
  };
  if (pos.length === 1) {
    const t = pos[0].toLowerCase();
    if (t === "top" || t === "bottom") {
      py = parsePos(t, 0.5);
      px = 0.5;
    } else {
      px = parsePos(t, 0.5);
      py = 0.5;
    }
  } else {
    px = parsePos(pos[0], 0.5);
    py = parsePos(pos[1], 0.5);
  }
  const dx = r.left + (r.width - dw) * px;
  const dy = r.top + (r.height - dh) * py;
  ctx.drawImage(img, dx, dy, dw, dh);
}

function paintBackgroundLayer(
  layer: string,
  cs: CSSStyleDeclaration,
  r: DOMRect,
  s: SnapshotCtx,
): boolean {
  const value = layer.trim();
  if (!value || value === "none") return false;
  if (/^linear-gradient\(/i.test(value)) {
    const start = value.indexOf("(");
    const end = value.lastIndexOf(")");
    return paintLinearGradient(s.ctx, r, value.slice(start + 1, end));
  }
  if (/^radial-gradient\(/i.test(value)) {
    const start = value.indexOf("(");
    const end = value.lastIndexOf(")");
    return paintRadialGradient(s.ctx, r, value.slice(start + 1, end));
  }
  if (/^conic-gradient\(/i.test(value)) {
    return false;
  }
  if (/^url\(/i.test(value)) {
    const url = extractUrl(value);
    if (!url) return false;
    const img = loadImage(url, s.onImageReady);
    if (!img) return false;
    const ctx = s.ctx;
    ctx.save();
    const radii = parseBorderRadii(cs, r.width, r.height);
    if (radii.some((v) => v > 0.25)) {
      pathRoundRect(ctx, r.left, r.top, r.width, r.height, radii);
      ctx.clip();
    }
    const size = (cs.backgroundSize || "auto").split(",")[0].trim();
    if (size === "cover" || size === "contain") {
      drawImageBox(ctx, img, r, size, cs.backgroundPosition || "50% 50%");
    } else {
      drawImageBox(ctx, img, r, "fill", "50% 50%");
    }
    ctx.restore();
    return true;
  }
  return false;
}

function paintOwnBackground(
  el: Element,
  cs: CSSStyleDeclaration,
  r: DOMRect,
  s: SnapshotCtx,
  count = true,
): void {
  const ctx = s.ctx;
  const color = parseCssColor(cs.backgroundColor);
  const hasImage = cs.backgroundImage && cs.backgroundImage !== "none";
  if ((!color || color[3] <= 0.002) && !hasImage) return;
  const radii = parseBorderRadii(cs, r.width, r.height);
  const rounded = radii.some((v) => v > 0.25);
  let drew = false;
  ctx.save();
  if (rounded) {
    pathRoundRect(ctx, r.left, r.top, r.width, r.height, radii);
    ctx.clip();
  }
  if (color && color[3] > 0.002) {
    ctx.fillStyle = cssColor(color);
    ctx.fillRect(r.left, r.top, r.width, r.height);
    drew = true;
  }
  if (hasImage) {
    const layers = splitTopLevel(cs.backgroundImage);
    for (let i = layers.length - 1; i >= 0; i--) {
      if (paintBackgroundLayer(layers[i], cs, r, s)) drew = true;
    }
  }
  ctx.restore();
  if (drew && count) s.painted++;
}

function paintBorder(cs: CSSStyleDeclaration, r: DOMRect, s: SnapshotCtx): void {
  const width = parseFloat(cs.borderTopWidth) || 0;
  if (width <= 0.1) return;
  const style = cs.borderTopStyle;
  if (!style || style === "none" || style === "hidden") return;
  const color = parseCssColor(cs.borderTopColor);
  if (!color || color[3] <= 0.01) return;
  const radii = parseBorderRadii(cs, r.width, r.height);
  const ctx = s.ctx;
  ctx.save();
  pathRoundRect(
    ctx,
    r.left + width / 2,
    r.top + width / 2,
    Math.max(0, r.width - width),
    Math.max(0, r.height - width),
    radii.map((v) => Math.max(0, v - width / 2)) as Radii,
  );
  ctx.strokeStyle = cssColor(color);
  ctx.lineWidth = width;
  ctx.stroke();
  ctx.restore();
  s.painted++;
}

function intersects(r: DOMRect, rect: GlassRect): boolean {
  return (
    r.right > rect.x - 1 &&
    r.left < rect.x + rect.width + 1 &&
    r.bottom > rect.y - 1 &&
    r.top < rect.y + rect.height + 1
  );
}

function createCanvasFont(cs: CSSStyleDeclaration): string {
  const style = cs.fontStyle && cs.fontStyle !== "normal" ? `${cs.fontStyle} ` : "";
  const variant = cs.fontVariant && cs.fontVariant !== "normal" ? `${cs.fontVariant} ` : "";
  const weight = cs.fontWeight || "400";
  const size = cs.fontSize || "14px";
  const family = cs.fontFamily || "sans-serif";
  return `${style}${variant}${weight} ${size} ${family}`;
}

function applyTextTransform(text: string, transform: string): string {
  if (transform === "uppercase") return text.toUpperCase();
  if (transform === "lowercase") return text.toLowerCase();
  if (transform === "capitalize") return text.replace(/\b\w/g, (c) => c.toUpperCase());
  return text;
}

function paintTextNode(node: Text, cs: CSSStyleDeclaration, s: SnapshotCtx): void {
  const ctx = s.ctx;
  const raw = node.nodeValue ?? "";
  if (!raw || !raw.trim()) return;
  const color = parseCssColor(cs.color);
  if (!color || color[3] <= 0.01) return;
  const fontSize = parseFloat(cs.fontSize) || 14;
  if (fontSize <= 0) return;

  const range = document.createRange();
  range.selectNodeContents(node);
  const rects = Array.from(range.getClientRects()).filter(
    (r) => r.width > 0.2 && r.height > 0.2 && intersects(r, s.rect),
  );
  if (rects.length === 0) return;

  ctx.save();
  ctx.font = createCanvasFont(cs);
  ctx.fillStyle = cssColor(color);
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  const spacing = (cs as CSSStyleDeclaration & { letterSpacing?: string }).letterSpacing;
  if (spacing && spacing !== "normal" && "letterSpacing" in ctx) {
    (ctx as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = spacing;
  }
  const overflowHidden = cs.overflow !== "visible" || cs.overflowX !== "visible";

  if (rects.length === 1) {
    const text = applyTextTransform(raw.replace(/\s+/g, " "), cs.textTransform);
    if (!text.trim()) {
      ctx.restore();
      return;
    }
    const r = rects[0];
    if (overflowHidden) {
      ctx.beginPath();
      ctx.rect(r.left - 1, r.top - 1, r.width + 2, r.height + 2);
      ctx.clip();
    }
    ctx.fillText(text, r.left, r.top + r.height / 2);
    ctx.restore();
    s.painted++;
    return;
  }

  // Wrapped text: group characters by line box from per-character ranges.
  const len = raw.length;
  let groupTop = Number.NaN;
  let groupText = "";
  let groupLeft = 0;
  let groupRight = 0;
  let groupTopV = 0;
  let groupBottom = 0;
  const flush = () => {
    if (!groupText || !groupText.trim()) return;
    const text = applyTextTransform(groupText, cs.textTransform);
    ctx.save();
    ctx.beginPath();
    ctx.rect(groupLeft - 1, groupTopV - 1, groupRight - groupLeft + 4, groupBottom - groupTopV + 2);
    ctx.clip();
    ctx.fillText(text, groupLeft, (groupTopV + groupBottom) / 2);
    ctx.restore();
    s.painted++;
  };
  const charRange = document.createRange();
  for (let i = 0; i < len; i++) {
    charRange.setStart(node, i);
    charRange.setEnd(node, i + 1);
    const cr = charRange.getBoundingClientRect();
    const ch = raw[i];
    if (cr.width <= 0.05 || cr.height <= 0.05) {
      if (groupText && /\s/.test(ch)) groupText += " ";
      continue;
    }
    if (Number.isNaN(groupTop) || Math.abs(cr.top - groupTop) > cr.height * 0.5) {
      flush();
      groupTop = cr.top;
      groupTopV = cr.top;
      groupBottom = cr.bottom;
      groupLeft = cr.left;
      groupRight = cr.right;
      groupText = ch;
    } else {
      groupRight = Math.max(groupRight, cr.right);
      groupBottom = Math.max(groupBottom, cr.bottom);
      groupText += ch;
    }
  }
  flush();
  ctx.restore();
}

function paintElement(el: Element, s: SnapshotCtx, depth: number): void {
  if (depth > 40) return;
  if (el.classList.contains("apple-dock") || el.closest(".apple-dock")) return;
  if (el.classList.contains("player-stage") || el.closest(".player-stage")) return;
  if (el.closest(".dock-ghost")) return;
  if (el.classList.contains("app-pattern")) return;
  const tag = el.tagName;
  if (
    tag === "SCRIPT" ||
    tag === "STYLE" ||
    tag === "NOSCRIPT" ||
    tag === "LINK" ||
    tag === "META" ||
    tag === "TEMPLATE" ||
    tag === "HEAD"
  ) {
    return;
  }
  const r = el.getBoundingClientRect();
  if (r.width <= 0.5 || r.height <= 0.5) {
    for (const child of Array.from(el.children)) paintElement(child, s, depth + 1);
    return;
  }
  let cs: CSSStyleDeclaration | null = null;
  if (!intersects(r, s.rect)) {
    cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden" || cs.visibility === "collapse") return;
    if (parseFloat(cs.opacity) <= 0.01) return;
    const clips =
      cs.overflow !== "visible" ||
      cs.overflowX !== "visible" ||
      cs.overflowY !== "visible" ||
      cs.contain.includes("paint");
    if (!clips) {
      for (const child of Array.from(el.children)) paintElement(child, s, depth + 1);
    }
    return;
  }
  if (tag === "svg") return;
  if (!cs) cs = getComputedStyle(el);
  if (cs.display === "none" || cs.visibility === "hidden" || cs.visibility === "collapse") return;
  if (parseFloat(cs.opacity) <= 0.01) return;

  paintOwnBackground(el, cs, r, s);
  paintBorder(cs, r, s);

  if (tag === "IMG") {
    const img = drawableForImageElement(el as HTMLImageElement, s.onImageReady);
    if (!img) return;
    const ctx = s.ctx;
    const radii = parseBorderRadii(cs, r.width, r.height);
    ctx.save();
    if (radii.some((v) => v > 0.25)) {
      pathRoundRect(ctx, r.left, r.top, r.width, r.height, radii);
      ctx.clip();
    } else {
      ctx.beginPath();
      ctx.rect(r.left, r.top, r.width, r.height);
      ctx.clip();
    }
    drawImageBox(ctx, img, r, cs.objectFit, cs.objectPosition);
    ctx.restore();
    s.painted++;
    return;
  }

  const overflowHidden =
    cs.overflow !== "visible" ||
    cs.overflowX !== "visible" ||
    cs.overflowY !== "visible" ||
    cs.contain.includes("paint");
  const ctx = s.ctx;
  let clipped = false;
  if (overflowHidden) {
    const radii = parseBorderRadii(cs, r.width, r.height);
    ctx.save();
    pathRoundRect(ctx, r.left, r.top, r.width, r.height, radii);
    ctx.clip();
    clipped = true;
  }
  for (const node of Array.from(el.childNodes)) {
    if (node.nodeType === Node.ELEMENT_NODE) {
      paintElement(node as Element, s, depth + 1);
    } else if (node.nodeType === Node.TEXT_NODE) {
      paintTextNode(node as Text, cs, s);
    }
  }
  if (clipped) ctx.restore();
}

export interface RawBackdropSnapshot {
  canvas: HTMLCanvasElement;
  painted: number;
  scale: number;
  rect: GlassRect;
}

export function renderDockRawSnapshot(
  rect: GlassRect,
  opts: GlassBackdropOptions,
  onImageReady?: () => void,
  into?: HTMLCanvasElement | null,
): RawBackdropSnapshot | null {
  if (typeof document === "undefined") return null;
  if (rect.width < 2 || rect.height < 2) return null;
  const dpr = typeof window !== "undefined" ? Math.max(1, window.devicePixelRatio || 1) : 1;
  const scale = opts.lowQuality ? 1 : Math.max(1, Math.min(2, dpr));
  const w = Math.max(2, Math.round(rect.width * scale));
  const h = Math.max(2, Math.round(rect.height * scale));
  // Reuse the canvas (and its context) across captures: creating a fresh 2D context is
  // the slowest single step of a scroll refresh on WebKitGTK.
  const raw = into ?? document.createElement("canvas");
  if (raw.width !== w) raw.width = w;
  if (raw.height !== h) raw.height = h;
  const ctx = raw.getContext("2d");
  if (!ctx) return null;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  ctx.filter = "none";
  ctx.clearRect(0, 0, w, h);
  ctx.restore();
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.setTransform(scale, 0, 0, scale, -rect.x * scale, -rect.y * scale);
  ctx.beginPath();
  ctx.rect(rect.x, rect.y, rect.width, rect.height);
  ctx.clip();

  const parsedBg = parseCssColor(opts.background ?? "");
  const background = parsedBg && parsedBg[3] > 0.01 ? (opts.background as string) : resolveGlassBackground(opts.themeMode);
  ctx.fillStyle = background;
  ctx.fillRect(rect.x, rect.y, rect.width, rect.height);

  const app = document.querySelector<HTMLElement>(".app") ?? document.body;
  if (!app) return null;
  const s: SnapshotCtx = { ctx, rect, scale, painted: 0, onImageReady };
  const appStyle = getComputedStyle(app);
  paintOwnBackground(app, appStyle, app.getBoundingClientRect(), s, false);
  for (const child of Array.from(app.children)) {
    paintElement(child, s, 0);
  }

  ctx.restore();
  if (opts.dockSurface !== false) {
    paintDockSurface(raw, rect, scale, opts.themeMode);
  }
  return { canvas: raw, painted: s.painted, scale, rect: { ...rect } };
}

export function renderDockBackdropSnapshot(
  rect: GlassRect,
  opts: GlassBackdropOptions,
  onImageReady?: () => void,
): BackdropSnapshot | null {
  const raw = renderDockRawSnapshot(rect, opts, onImageReady);
  if (!raw) return null;
  return { canvas: prepareDockBackdrop(raw.canvas, opts), painted: raw.painted };
}
