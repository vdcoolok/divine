import { appState } from "./state.ts";

export interface MiniLandingOptions {
  sourceEl?: Element | null;
  thumbnail?: string | null;
  color?: string | null;
}

interface SourceInfo {
  rect: DOMRect;
  image: HTMLImageElement | null;
}

interface Particle {
  x0: number;
  y0: number;
  cx: number;
  cy: number;
  x1: number;
  y1: number;
  u: number;
  v: number;
  delay: number;
  duration: number;
  size0: number;
  size1: number;
  alpha: number;
  color: string;
}

interface Bolt {
  sx: number;
  sy: number;
  ex: number;
  ey: number;
  vertical: boolean;
  seed: number;
}

const TAU = Math.PI * 2;
const LAND_AT = 520;
const BOLT_MS = 340;
const TOTAL_MS = LAND_AT + BOLT_MS + 60;
const MAX_DPR = 2;
const PARTICLE_COUNT = 24;
const PENDING_CLASS = "mini-landing-pending";
const REVEAL_CLASS = "mini-landing-reveal";
const COVER_SELECTOR =
  ".pl-cover, .hero-art, .hero-avatar, .detail-cover, .result-cover, .track-art, .featured-cover, .recent-cover";

let activeCleanup: (() => void) | null = null;

function prefersReducedMotion(): boolean {
  if (appState.reducedMotion) return true;
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

function findImage(el: Element | null): HTMLImageElement | null {
  if (!el) return null;
  if (el instanceof HTMLImageElement) return el;
  const img = el.querySelector("img");
  return img instanceof HTMLImageElement ? img : null;
}

function captureSource(opts: MiniLandingOptions): SourceInfo {
  const el = opts.sourceEl ?? null;
  let img = findImage(el);
  let anchor: Element | null = img ? el : null;

  if (!img) {
    let coverFallback: Element | null = null;
    for (const cover of document.querySelectorAll(COVER_SELECTOR)) {
      const r = cover.getBoundingClientRect();
      if (r.width <= 2 || r.height <= 2) continue;
      const coverImg = findImage(cover);
      if (coverImg) {
        const ir = coverImg.getBoundingClientRect();
        if (ir.width > 2 && ir.height > 2) {
          img = coverImg;
          anchor = coverImg;
          break;
        }
      }
      if (!coverFallback) coverFallback = cover;
    }
    if (!img) {
      if (!anchor && coverFallback) anchor = coverFallback;
      if (!img) {
        const cover = document.querySelector(COVER_SELECTOR);
        const coverImg = findImage(cover);
        if (coverImg) img = coverImg;
        else if (!anchor && cover) anchor = cover;
      }
    }
  }

  let rect: DOMRect | null = null;
  if (anchor) {
    const r = anchor.getBoundingClientRect();
    if (r.width > 2 && r.height > 2) rect = r;
  }
  if (!rect && img) {
    const r = img.getBoundingClientRect();
    if (r.width > 2 && r.height > 2) rect = r;
  }
  if (!rect && el) {
    const r = el.getBoundingClientRect();
    if (r.width > 2 && r.height > 2) rect = r;
  }
  if (!rect) {
    const size = Math.min(160, window.innerWidth * 0.35);
    rect = new DOMRect(
      window.innerWidth / 2 - size / 2,
      window.innerHeight / 2 - size / 2,
      size,
      size,
    );
  }

  let image = img;
  if (!image && opts.thumbnail) {
    image = new Image();
    image.decoding = "async";
    image.src = opts.thumbnail;
  }
  return { rect, image };
}

function findTargets(): { art: HTMLElement; frame: HTMLElement } | null {
  const art = document.querySelector<HTMLElement>("[data-mini-target]");
  if (!art) return null;
  const frame =
    art.closest<HTMLElement>("[data-mini-player]") ??
    art.closest<HTMLElement>("[data-player-frame]") ??
    art;
  return { art, frame };
}

function clearLandingClasses(root: ParentNode = document) {
  root
    .querySelectorAll<HTMLElement>(`.${PENDING_CLASS}, .${REVEAL_CLASS}`)
    .forEach((el) => el.classList.remove(PENDING_CLASS, REVEAL_CLASS));
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

export function playMiniLanding(opts: MiniLandingOptions = {}): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  if (activeCleanup) {
    activeCleanup();
    activeCleanup = null;
  }
  if (prefersReducedMotion()) return;

  const source = captureSource(opts);

  let raf = 0;
  let watchdog = 0;
  let canvas: HTMLCanvasElement | null = null;
  let ctx: CanvasRenderingContext2D | null = null;
  let viewW = 0;
  let viewH = 0;
  let started = false;
  let startTime = 0;
  let initAttempts = 0;
  let particles: Particle[] = [];
  let bolts: Bolt[] = [];
  let targets: { art: HTMLElement; frame: HTMLElement } | null = null;
  let destCx = 0;
  let destCy = 0;
  let destSize = 0;
  let destFrame = new DOMRect();
  let phase: "pending" | "reveal" = "pending";
  let appliedFrame: HTMLElement | null = null;
  let appliedPhase: "pending" | "reveal" | null = null;

  function cleanup() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    if (watchdog) window.clearTimeout(watchdog);
    watchdog = 0;
    if (canvas) {
      canvas.remove();
      canvas = null;
    }
    ctx = null;
    clearLandingClasses();
    if (activeCleanup === cleanup) activeCleanup = null;
  }
  activeCleanup = cleanup;

  watchdog = window.setTimeout(() => {
    if (activeCleanup === cleanup) cleanup();
  }, TOTAL_MS + 900);

  const existing = findTargets();
  if (existing) {
    existing.frame.classList.remove(REVEAL_CLASS);
    existing.frame.classList.add(PENDING_CLASS);
    appliedFrame = existing.frame;
    appliedPhase = "pending";
  }

  function buildBolts(frame: DOMRect, cx: number, cy: number) {
    const vertical = frame.height > frame.width * 1.35;
    bolts = [];
    if (vertical) {
      bolts.push({ sx: cx, sy: frame.top - 6, ex: cx, ey: cy, vertical: true, seed: Math.random() * 1000 });
      bolts.push({ sx: cx, sy: frame.bottom + 6, ex: cx, ey: cy, vertical: true, seed: Math.random() * 1000 });
    } else {
      bolts.push({ sx: frame.left - 6, sy: cy, ex: cx, ey: cy, vertical: false, seed: Math.random() * 1000 });
      bolts.push({ sx: frame.right + 6, sy: cy, ex: cx, ey: cy, vertical: false, seed: Math.random() * 1000 });
    }
  }

  function init(): boolean {
    const found = findTargets();
    if (!found) return false;
    const artRect = found.art.getBoundingClientRect();
    if (artRect.width < 2 || artRect.height < 2) return false;
    targets = found;
    const frameRect = found.frame.getBoundingClientRect();
    destCx = artRect.left + artRect.width / 2;
    destCy = artRect.top + artRect.height / 2;
    destSize = Math.max(8, Math.min(artRect.width, artRect.height) * 0.38);
    destFrame = frameRect;

    canvas = document.createElement("canvas");
    canvas.setAttribute("aria-hidden", "true");
    viewW = window.innerWidth;
    viewH = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    canvas.width = Math.max(1, Math.round(viewW * dpr));
    canvas.height = Math.max(1, Math.round(viewH * dpr));
    canvas.style.cssText = `position:fixed;left:0;top:0;width:${viewW}px;height:${viewH}px;pointer-events:none;z-index:150;`;
    document.body.appendChild(canvas);
    ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) {
      cleanup();
      return false;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const accent =
      opts.color && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(opts.color) ? opts.color : "#ff453a";
    const palette = [accent, "#f2f2ee", "#ff453a"];
    const src = source.rect;
    const baseSize = Math.max(6, Math.min(22, Math.min(src.width, src.height) * 0.24));
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const gx = i % 5;
      const gy = Math.floor(i / 5);
      const u = Math.min(1, Math.max(0, (gx + 0.5 + (Math.random() - 0.5) * 0.7) / 5));
      const v = Math.min(1, Math.max(0, (gy + 0.5 + (Math.random() - 0.5) * 0.7) / 5));
      const x0 = src.left + src.width * u;
      const y0 = src.top + src.height * v;
      const x1 = destCx + (Math.random() - 0.5) * destSize * 1.4;
      const y1 = destCy + (Math.random() - 0.5) * destSize * 1.4;
      const dist = Math.hypot(x1 - x0, y1 - y0);
      const swirl = (0.12 + Math.random() * 0.16) * (i % 2 === 0 ? 1 : -1);
      const dx = x1 - x0;
      const dy = y1 - y0;
      particles.push({
        x0,
        y0,
        cx: (x0 + x1) / 2 - dy * swirl,
        cy: (y0 + y1) / 2 + dx * swirl,
        x1,
        y1,
        u,
        v,
        delay: Math.random() * 50,
        duration: 320 + Math.random() * 90 + Math.min(60, dist * 0.035),
        size0: baseSize * (0.75 + Math.random() * 0.55),
        size1: Math.max(2, destSize * (0.18 + Math.random() * 0.22)),
        alpha: 0.92 + Math.random() * 0.08,
        color: palette[i % palette.length],
      });
    }
    buildBolts(frameRect, destCx, destCy);
    return true;
  }

  function draw(now: number) {
    try {
      frame(now);
    } catch {
      cleanup();
    }
  }

  function frame(now: number) {
    if (!started) {
      if (!init()) {
        initAttempts += 1;
        if (initAttempts > 40) {
          cleanup();
          return;
        }
        raf = requestAnimationFrame(draw);
        return;
      }
      started = true;
      startTime = now;
    }

    if (!ctx) {
      cleanup();
      return;
    }

    const elapsed = now - startTime;
    ctx.clearRect(0, 0, viewW, viewH);

    if (!targets || !targets.art.isConnected) {
      const next = findTargets();
      if (next) {
        const artRect = next.art.getBoundingClientRect();
        if (artRect.width >= 2 && artRect.height >= 2) {
          const oldCx = destCx;
          const oldCy = destCy;
          const oldSize = destSize;
          const oldFrame = destFrame;
          targets = next;
          destCx = artRect.left + artRect.width / 2;
          destCy = artRect.top + artRect.height / 2;
          destSize = Math.max(8, Math.min(artRect.width, artRect.height) * 0.38);
          destFrame = next.frame.getBoundingClientRect();
          const dx = destCx - oldCx;
          const dy = destCy - oldCy;
          const sizeScale = oldSize > 0 ? destSize / oldSize : 1;
          if (dx !== 0 || dy !== 0 || sizeScale !== 1) {
            for (const p of particles) {
              p.x1 = destCx + (p.x1 - oldCx) * sizeScale;
              p.y1 = destCy + (p.y1 - oldCy) * sizeScale;
              p.cx += dx * 0.5;
              p.cy += dy * 0.5;
            }
            if (
              destFrame.top !== oldFrame.top ||
              destFrame.left !== oldFrame.left ||
              destFrame.width !== oldFrame.width ||
              destFrame.height !== oldFrame.height
            ) {
              buildBolts(destFrame, destCx, destCy);
            }
          }
        }
      }
    }

    if (elapsed >= TOTAL_MS) {
      cleanup();
      return;
    }
    if (phase === "pending" && elapsed >= LAND_AT) phase = "reveal";

    if (targets) {
      if (appliedFrame !== targets.frame || appliedPhase !== phase) {
        if (appliedFrame && appliedFrame !== targets.frame) {
          appliedFrame.classList.remove(PENDING_CLASS, REVEAL_CLASS);
        }
        targets.frame.classList.toggle(PENDING_CLASS, phase === "pending");
        targets.frame.classList.toggle(REVEAL_CLASS, phase === "reveal");
        appliedFrame = targets.frame;
        appliedPhase = phase;
      }
    }

    const img = source.image;
    const imgReady = !!img && img.complete && img.naturalWidth > 0;
    if (elapsed < LAND_AT + 50) {
      for (const p of particles) {
        const local = elapsed - p.delay;
        if (local <= 0) continue;
        const t = Math.min(1, local / p.duration);
        const e = easeInOutCubic(t);
        const inv = 1 - e;
        const x = inv * inv * p.x0 + 2 * inv * e * p.cx + e * e * p.x1;
        const y = inv * inv * p.y0 + 2 * inv * e * p.cy + e * e * p.y1;
        const size = p.size0 + (p.size1 - p.size0) * Math.pow(e, 1.35);
        const r = size / 2;
        const fade = t > 0.88 ? Math.max(0, (1 - t) / 0.12) : 1;
        const landingFade = elapsed > LAND_AT ? Math.max(0, 1 - (elapsed - LAND_AT) / 50) : 1;
        const alpha = p.alpha * fade * landingFade;
        if (alpha <= 0.01) continue;

        const te = easeInOutCubic(Math.max(0, t - 0.1));
        const tinv = 1 - te;
        const px = tinv * tinv * p.x0 + 2 * tinv * te * p.cx + te * te * p.x1;
        const py = tinv * tinv * p.y0 + 2 * tinv * te * p.cy + te * te * p.y1;
        ctx.globalAlpha = alpha * 0.28;
        ctx.strokeStyle = p.color;
        ctx.lineWidth = Math.max(1, r * 0.7);
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(x, y);
        ctx.stroke();

        ctx.globalAlpha = alpha;
        if (imgReady && img) {
          ctx.save();
          ctx.beginPath();
          ctx.arc(x, y, Math.max(1, r), 0, TAU);
          ctx.clip();
          const iw = img.naturalWidth;
          const ih = img.naturalHeight;
          const side = Math.min(iw, ih) * 0.44;
          const sx = Math.max(0, Math.min(iw - side, p.u * iw - side / 2));
          const sy = Math.max(0, Math.min(ih - side, p.v * ih - side / 2));
          ctx.drawImage(img, sx, sy, side, side, x - r, y - r, size, size);
          ctx.restore();
        } else {
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(x, y, Math.max(1, r), 0, TAU);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
    }

    const lt = elapsed - LAND_AT;
    if (lt >= 0 && targets) {
      const u = Math.min(1, lt / BOLT_MS);
      const tipProgress = easeOutCubic(Math.min(1, u / 0.72));
      const fade = u > 0.72 ? Math.max(0, 1 - (u - 0.72) / 0.28) : 1;
      if (fade > 0.01) {
        ctx.globalCompositeOperation = "lighter";
        ctx.lineJoin = "round";
        ctx.lineCap = "round";
        const tick = Math.floor(lt / 55);
        for (const bolt of bolts) {
          const tipX = bolt.sx + (bolt.ex - bolt.sx) * tipProgress;
          const tipY = bolt.sy + (bolt.ey - bolt.sy) * tipProgress;
          const len = Math.hypot(tipX - bolt.sx, tipY - bolt.sy);
          if (len < 1) continue;
          const amp = Math.min(12, 4 + len * 0.07);
          const steps = 8;
          const pts: Array<[number, number]> = [];
          for (let i = 0; i <= steps; i++) {
            const k = i / steps;
            let x = bolt.sx + (tipX - bolt.sx) * k;
            let y = bolt.sy + (tipY - bolt.sy) * k;
            if (i > 0 && i < steps) {
              const envelope = Math.sin(Math.PI * k);
              const j =
                (Math.sin(bolt.seed + i * 17.31 + tick * 9.73 + (bolt.vertical ? 1 : 0)) * 43758.5453) % 1;
              const offset = j * amp * envelope;
              if (bolt.vertical) x += offset;
              else y += offset;
            }
            pts.push([x, y]);
          }
          const passes: Array<[number, string, number]> = [
            [7, "rgba(255,69,58,0.22)", 0.55],
            [3.2, "rgba(255,190,176,0.82)", 0.78],
            [1.3, "rgba(255,255,255,0.98)", 1],
          ];
          for (const [width, color, passFade] of passes) {
            ctx.globalAlpha = fade * passFade;
            ctx.strokeStyle = color;
            ctx.lineWidth = width;
            ctx.beginPath();
            ctx.moveTo(pts[0][0], pts[0][1]);
            for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
            ctx.stroke();
          }
        }
        const pulse = Math.max(0, 1 - lt / 180);
        if (pulse > 0) {
          ctx.globalAlpha = fade * pulse * 0.9;
          ctx.fillStyle = "rgba(255,240,236,0.95)";
          ctx.beginPath();
          ctx.arc(destCx, destCy, 4 + 9 * pulse, 0, TAU);
          ctx.fill();
        }
        ctx.globalCompositeOperation = "source-over";
        ctx.globalAlpha = 1;
      }
    }

    raf = requestAnimationFrame(draw);
  }

  raf = requestAnimationFrame(draw);
}
