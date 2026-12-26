// WebGL2 liquid-glass lens for the dock selection pill.
//
// Ported from Muggleee/liquid-glass (Vue + WebGL2). The fragment shader keeps
// the reference coordinate field, distortion, per-channel chromatic
// dispersion, highlight/exposure blend and warm tint, with the signed-distance
// shape generalised from the reference circle to a rounded pill. The texture
// is a blurred snapshot of the page behind the dock so the pill refracts and
// frosts real content.

import { getGlassEngine } from "../components/liquid-glass/engine.ts";

export interface LiquidGlassParams {
  radius: number;
  distort: number;
  dispersion: number;
  rotSpeed: number;
  shadowIntensity: number;
  shadowOffsetX: number;
  shadowOffsetY: number;
  shadowBlur: number;
  highlightIntensity: number;
  highlightSize: number;
  highlightOffsetX: number;
  highlightOffsetY: number;
}

export const LIQUID_GLASS_DEFAULTS: LiquidGlassParams = {
  radius: 0.3,
  distort: 2.3,
  dispersion: 0.7,
  rotSpeed: 1.0,
  shadowIntensity: 0.3,
  shadowOffsetX: 0.01,
  shadowOffsetY: 0.08,
  shadowBlur: 0.4,
  highlightIntensity: 0.4,
  highlightSize: 1.25,
  highlightOffsetX: 0.01,
  highlightOffsetY: 0.03,
};

export const LENS_SCALE = 1 / (0.492 + 0.2);

export interface GlassRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface GlassGeometry {
  layerWidth: number;
  layerHeight: number;
  pillCenterX: number;
  pillCenterY: number;
  pillWidth: number;
  pillHeight: number;
}

export interface GlassBackdropOptions {
  themeMode: string;
  accent?: string;
  background?: string | null;
  blurCss?: number;
  lowQuality?: boolean;
  dockSurface?: boolean;
}

const VERTEX_SHADER = `#version 300 es
precision mediump float;
in vec3 aVertexPosition;
in vec2 aTextureCoord;
out vec2 vTextureCoord;
void main() {
  gl_Position = vec4(aVertexPosition, 1.0);
  vTextureCoord = aTextureCoord;
}`;

const FRAGMENT_SHADER = `#version 300 es
precision highp float;

in vec2 vTextureCoord;
out vec4 fragColor;

uniform sampler2D uTexture;
uniform vec2 uLayerSize;
uniform vec2 uPillCenter;
uniform vec2 uPillSize;
uniform float uRadius;
uniform float uDistort;
uniform float uDispersion;
uniform float uRotSpeed;
uniform float uShadowIntensity;
uniform float uShadowOffsetX;
uniform float uShadowOffsetY;
uniform float uShadowBlur;
uniform float uHighlightIntensity;
uniform float uHighlightSize;
uniform float uHighlightOffsetX;
uniform float uHighlightOffsetY;
uniform float uLowQuality;

const float PI = 3.14159265359;
const float LENS_SCALE = 1.0 / 0.692;

mat2 rot(float a) {
  float c = cos(a), s = sin(a);
  return mat2(c, -s, s, c);
}

float sdRoundBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

vec2 sdGradient(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  vec2 n;
  if (q.x > 0.0 && q.y > 0.0) {
    n = normalize(q) * sign(p);
  } else if (q.x > q.y) {
    n = vec2(sign(p.x), 0.0);
  } else {
    n = vec2(0.0, sign(p.y));
  }
  return n;
}

vec3 sampleCss(vec2 cssPos) {
  vec2 uv = clamp(cssPos / uLayerSize, vec2(0.0), vec2(1.0));
  return texture(uTexture, uv).rgb;
}

void main() {
  vec2 localCss = vec2(
    vTextureCoord.x * uLayerSize.x,
    (1.0 - vTextureCoord.y) * uLayerSize.y
  );
  vec2 rel = localCss - uPillCenter;
  vec2 halfCss = max(uPillSize * 0.5, vec2(1.0));
  float minHalf = min(halfCss.x, halfCss.y);

  float refR = max(uRadius, 0.05);
  float stScale = minHalf / refR;

  vec2 st = rel / stScale;
  vec2 halfSt = halfCss / stScale;
  float sd = sdRoundBox(st, halfSt, refR);
  float depth = clamp(-sd, 0.0, refR);

  float aa = max(fwidth(sd) * 0.5, 1e-4);
  float cov = 1.0 - smoothstep(-aa, aa, sd);

  vec2 nOut = sdGradient(st, halfSt, refR);
  vec2 nIn = -rot(-uRotSpeed * 2.0 * PI) * nOut;

  // Rim-weighted lens pull: zero at the center, strongest near the rim.
  // Reference-scale displacement; channel split kept small so white edges
  // stay white instead of splitting into RGB ghosts.
  float depthSafe = max(depth, refR * 0.08);
  float ratio = clamp((refR - depth) / depthSafe, 0.0, 8.0);
  float distortScale = 0.55 + 0.45 * clamp(uDistort / 2.3, 0.0, 2.0);
  float disp = uDispersion * 0.01;
  vec2 shiftCss = nIn * ratio * disp * distortScale * stScale * 0.8;
  vec2 redShift = localCss + shiftCss * 1.03;
  vec2 greenShift = localCss + shiftCss;
  vec2 blueShift = localCss + shiftCss * 0.97;

  vec3 refr;
  if (uLowQuality > 0.5) {
    refr = sampleCss(greenShift);
  } else {
    const float E = 0.6;
    refr = 0.2 * (
      vec3(sampleCss(redShift).r, sampleCss(greenShift).g, sampleCss(blueShift).b) +
      vec3(sampleCss(redShift + vec2(E, 0.0)).r, sampleCss(greenShift + vec2(E, 0.0)).g, sampleCss(blueShift + vec2(E, 0.0)).b) +
      vec3(sampleCss(redShift - vec2(E, 0.0)).r, sampleCss(greenShift - vec2(E, 0.0)).g, sampleCss(blueShift - vec2(E, 0.0)).b) +
      vec3(sampleCss(redShift + vec2(0.0, E)).r, sampleCss(greenShift + vec2(0.0, E)).g, sampleCss(blueShift + vec2(0.0, E)).b) +
      vec3(sampleCss(redShift - vec2(0.0, E)).r, sampleCss(greenShift - vec2(0.0, E)).g, sampleCss(blueShift - vec2(0.0, E)).b)
    );
  }

  // Reference light falloff across the lens.
  float centerMetric = clamp(refR + sd, 0.0, refR);
  float lightAtten = 1.0 - smoothstep(0.0, 1.0, centerMetric / LENS_SCALE);

  // Reference highlight: expanded copy of the lens shape with center falloff.
  vec2 hlSt = st + vec2(uHighlightOffsetX, uHighlightOffsetY) * LENS_SCALE;
  float hlSize = max(uHighlightSize, 0.05);
  float hlR = refR * hlSize;
  float hlDist = sdRoundBox(hlSt, halfSt, refR) + refR * (hlSize - 1.0);
  float hl = 1.0 - smoothstep(-0.02, 0.02, hlDist);
  hl *= 1.0 - smoothstep(0.0, hlR * 0.8, centerMetric);
  float highlight = hl * uHighlightIntensity * lightAtten;

  // Reference highlight transfer, expressed as a pure lift so the
  // unhighlighted lens preserves the captured backdrop color instead of
  // compressing it through 1 - exp(-color) and reading dark.
  vec3 col = refr;
  vec3 baseExposure = 1.0 - exp(-col);
  vec3 exposed = 1.0 - exp(-col * (1.0 + highlight * 2.5));
  vec3 exposureLift = max(exposed - baseExposure, vec3(0.0));
  vec3 brightLift = col * (highlight * 1.8);
  col += mix(exposureLift, brightLift, 0.3);
  col *= mix(vec3(1.0), vec3(1.02, 1.01, 0.98), highlight * 0.3);
  float rim = (1.0 - smoothstep(0.0, 1.3, depth * stScale)) * uHighlightIntensity * 0.5;
  col += vec3(0.9, 0.95, 1.0) * rim;
  col = clamp(col, 0.0, 1.0);

  float alpha = cov;
  vec3 outColor = col * cov;
  fragColor = vec4(outColor, alpha);
}
`;

const UNIFORM_NAMES = [
  "uTexture",
  "uLayerSize",
  "uPillCenter",
  "uPillSize",
  "uRadius",
  "uDistort",
  "uDispersion",
  "uRotSpeed",
  "uShadowIntensity",
  "uShadowOffsetX",
  "uShadowOffsetY",
  "uShadowBlur",
  "uHighlightIntensity",
  "uHighlightSize",
  "uHighlightOffsetX",
  "uHighlightOffsetY",
  "uLowQuality",
] as const;

type UniformName = (typeof UNIFORM_NAMES)[number];

function compileShader(gl: WebGL2RenderingContext, source: string, type: number): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    console.error("[liquidGlass] shader compile failed:", gl.getShaderInfoLog(shader));
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function createProgram(gl: WebGL2RenderingContext, vsSource: string, fsSource: string): WebGLProgram | null {
  const vs = compileShader(gl, vsSource, gl.VERTEX_SHADER);
  const fs = compileShader(gl, fsSource, gl.FRAGMENT_SHADER);
  if (!vs || !fs) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    return null;
  }
  const program = gl.createProgram();
  if (!program) return null;
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.error("[liquidGlass] program link failed:", gl.getProgramInfoLog(program));
    gl.deleteProgram(program);
    return null;
  }
  return program;
}

function configureTexture(gl: WebGL2RenderingContext): void {
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.BROWSER_DEFAULT_WEBGL);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
}

export function releaseWebglContext(canvas: HTMLCanvasElement | null | undefined): void {
  if (!canvas) return;
  try {
    const gl =
      canvas.getContext("webgl2") ??
      canvas.getContext("webgl");
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
  } catch {}
}

export class LiquidGlassRenderer {
  private canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext;
  private callbacks: { onContextLost?: () => void; onContextRestored?: () => void };
  private program: WebGLProgram | null = null;
  private vao: WebGLVertexArrayObject | null = null;
  private buffer: WebGLBuffer | null = null;
  private uniforms: Partial<Record<UniformName, WebGLUniformLocation | null>> = {};
  private texture: WebGLTexture | null = null;
  private params: LiquidGlassParams;
  private cssW = 0;
  private cssH = 0;
  private destroyed = false;
  private contextLost = false;
  private geometry: GlassGeometry = {
    layerWidth: 1,
    layerHeight: 1,
    pillCenterX: 0.5,
    pillCenterY: 0.5,
    pillWidth: 1,
    pillHeight: 1,
  };
  private backdropSource: TexImageSource | null = null;
  private lowQuality = false;

  constructor(
    canvas: HTMLCanvasElement,
    params: Partial<LiquidGlassParams> = {},
    callbacks: { onContextLost?: () => void; onContextRestored?: () => void } = {},
  ) {
    this.canvas = canvas;
    this.callbacks = callbacks;
    this.params = { ...LIQUID_GLASS_DEFAULTS, ...params };
    const gl = canvas.getContext("webgl2", {
      alpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: true,
      preserveDrawingBuffer: true,
    });
    if (!gl) throw new Error("WebGL2 unavailable");
    this.gl = gl;
    try {
      this.initResources();
    } catch (error) {
      try {
        gl.getExtension("WEBGL_lose_context")?.loseContext();
      } catch {}
      throw error;
    }
    canvas.addEventListener("webglcontextlost", this.onContextLost);
    canvas.addEventListener("webglcontextrestored", this.onContextRestored);
  }

  private initResources(): void {
    const gl = this.gl;
    const program = createProgram(gl, VERTEX_SHADER, FRAGMENT_SHADER);
    if (!program) throw new Error("Liquid glass shader failed to link");
    this.program = program;
    gl.useProgram(program);

    const uniforms: Partial<Record<UniformName, WebGLUniformLocation | null>> = {};
    for (const name of UNIFORM_NAMES) {
      uniforms[name] = gl.getUniformLocation(program, name);
    }
    this.uniforms = uniforms;

    const quad = new Float32Array([
      -1, -1, 0, 0, 0,
       1, -1, 0, 1, 0,
      -1,  1, 0, 0, 1,
       1,  1, 0, 1, 1,
    ]);
    const vao = gl.createVertexArray();
    this.vao = vao;
    gl.bindVertexArray(vao);
    const buffer = gl.createBuffer();
    this.buffer = buffer;
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, quad, gl.STATIC_DRAW);
    const posLoc = gl.getAttribLocation(program, "aVertexPosition");
    const uvLoc = gl.getAttribLocation(program, "aTextureCoord");
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 3, gl.FLOAT, false, 5 * 4, 0);
    gl.enableVertexAttribArray(uvLoc);
    gl.vertexAttribPointer(uvLoc, 2, gl.FLOAT, false, 5 * 4, 3 * 4);
    gl.bindVertexArray(null);

    gl.uniform1i(uniforms.uTexture ?? null, 0);
    this.texture = null;
    this.applyParams();
    if (this.backdropSource) this.uploadBackdrop();
  }

  private onContextLost = (event: Event) => {
    event.preventDefault();
    this.contextLost = true;
    this.callbacks.onContextLost?.();
  };

  private onContextRestored = () => {
    this.contextLost = false;
    try {
      this.initResources();
      if (this.cssW > 0 && this.cssH > 0) this.resize(this.cssW, this.cssH, true);
      this.render();
      this.callbacks.onContextRestored?.();
    } catch {
      this.contextLost = true;
      this.callbacks.onContextLost?.();
    }
  };

  private applyParams(): void {
    const gl = this.gl;
    const u = this.uniforms;
    const p = this.params;
    if (!this.program) return;
    gl.useProgram(this.program);
    gl.uniform1f(u.uRadius ?? null, p.radius);
    gl.uniform1f(u.uRotSpeed ?? null, p.rotSpeed);
    gl.uniform1f(u.uDistort ?? null, p.distort);
    gl.uniform1f(u.uDispersion ?? null, p.dispersion);
    gl.uniform1f(u.uShadowIntensity ?? null, p.shadowIntensity);
    gl.uniform1f(u.uShadowOffsetX ?? null, p.shadowOffsetX);
    gl.uniform1f(u.uShadowOffsetY ?? null, p.shadowOffsetY);
    gl.uniform1f(u.uShadowBlur ?? null, p.shadowBlur);
    gl.uniform1f(u.uHighlightIntensity ?? null, p.highlightIntensity);
    gl.uniform1f(u.uHighlightSize ?? null, p.highlightSize);
    gl.uniform1f(u.uHighlightOffsetX ?? null, p.highlightOffsetX);
    gl.uniform1f(u.uHighlightOffsetY ?? null, p.highlightOffsetY);
    gl.uniform1f(u.uLowQuality ?? null, this.lowQuality ? 1 : 0);
  }

  setLowQuality(low: boolean): void {
    if (low === this.lowQuality) return;
    this.lowQuality = low;
    this.applyParams();
    if (this.cssW > 0 && this.cssH > 0) this.resize(this.cssW, this.cssH, true);
  }

  setParams(params: Partial<LiquidGlassParams>): void {
    this.params = { ...this.params, ...params };
    this.applyParams();
    this.render();
  }

  resize(cssW: number, cssH: number, force = false): void {
    if (this.destroyed || this.contextLost) return;
    const w = Math.max(2, Math.round(cssW));
    const h = Math.max(2, Math.round(cssH));
    if (!force && w === this.cssW && h === this.cssH) return;
    this.cssW = w;
    this.cssH = h;
    const rawDpr = typeof window !== "undefined" ? Math.max(1, window.devicePixelRatio || 1) : 1;
    const dpr = this.lowQuality ? 1 : Math.min(2, rawDpr);
    const pw = Math.max(2, Math.round(w * dpr));
    const ph = Math.max(2, Math.round(h * dpr));
    if (this.canvas.width !== pw) this.canvas.width = pw;
    if (this.canvas.height !== ph) this.canvas.height = ph;
    this.gl.viewport(0, 0, pw, ph);
    this.render();
  }

  private uploadBackdrop(): void {
    if (!this.backdropSource) return;
    const gl = this.gl;
    if (!this.texture) {
      this.texture = gl.createTexture();
    }
    if (!this.texture) return;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    configureTexture(gl);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.backdropSource);
  }

  setBackdrop(source: TexImageSource): void {
    if (this.destroyed || this.contextLost) return;
    this.backdropSource = source;
    this.uploadBackdrop();
    this.render();
  }

  setGeometry(geometry: GlassGeometry): void {
    if (this.destroyed) return;
    this.geometry = geometry;
    this.render();
  }

  render(): void {
    if (this.destroyed || this.contextLost) return;
    const gl = this.gl;
    const program = this.program;
    if (!program || !this.texture || !this.vao) return;
    const pw = this.canvas.width;
    const ph = this.canvas.height;
    if (pw < 2 || ph < 2) return;
    gl.useProgram(program);
    gl.bindVertexArray(this.vao);
    gl.viewport(0, 0, pw, ph);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    this.applyParams();
    const u = this.uniforms;
    const g = this.geometry;
    gl.uniform2fv(u.uLayerSize ?? null, [Math.max(1, g.layerWidth), Math.max(1, g.layerHeight)]);
    gl.uniform2fv(u.uPillCenter ?? null, [g.pillCenterX, g.pillCenterY]);
    gl.uniform2fv(u.uPillSize ?? null, [Math.max(1, g.pillWidth), Math.max(1, g.pillHeight)]);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindVertexArray(null);
  }

  get hasBackdrop(): boolean {
    return this.texture !== null;
  }

  get isDestroyed(): boolean {
    return this.destroyed;
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.canvas.removeEventListener("webglcontextlost", this.onContextLost);
    this.canvas.removeEventListener("webglcontextrestored", this.onContextRestored);
    const gl = this.gl;
    if (this.texture) gl.deleteTexture(this.texture);
    if (this.buffer) gl.deleteBuffer(this.buffer);
    if (this.vao) gl.deleteVertexArray(this.vao);
    if (this.program) gl.deleteProgram(this.program);
    this.texture = null;
    this.buffer = null;
    this.vao = null;
    this.program = null;
    try {
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    } catch {}
  }
}

// ---------------------------------------------------------------------------
// Backdrop capture: snapshot the page behind the dock, then frost it with a
// downsample/upsample blur and a light glass tint.
// ---------------------------------------------------------------------------

type Html2CanvasFn = (element: HTMLElement, options: Record<string, unknown>) => Promise<HTMLCanvasElement>;
let html2canvasPromise: Promise<Html2CanvasFn> | null = null;

function loadHtml2Canvas(): Promise<Html2CanvasFn> {
  if (!html2canvasPromise) {
    html2canvasPromise = import("html2canvas-pro").then((mod) => {
      const anyMod = mod as unknown as { default?: Html2CanvasFn } & Html2CanvasFn;
      return (anyMod.default ?? anyMod) as Html2CanvasFn;
    });
  }
  return html2canvasPromise;
}

function parseColor(color: string): [number, number, number] | null {
  const value = color.trim();
  const short = /^#([0-9a-f]{3})$/i.exec(value);
  const full = /^#([0-9a-f]{6})$/i.exec(value);
  const rgb = /^rgba?\(([^)]+)\)$/i.exec(value);
  const srgb = /^color\(\s*srgb\s+([^)]+)\)$/i.exec(value);
  const clampByte = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  if (short) {
    return [
      parseInt(short[1][0] + short[1][0], 16),
      parseInt(short[1][1] + short[1][1], 16),
      parseInt(short[1][2] + short[1][2], 16),
    ];
  }
  if (full) {
    return [
      parseInt(full[1].slice(0, 2), 16),
      parseInt(full[1].slice(2, 4), 16),
      parseInt(full[1].slice(4, 6), 16),
    ];
  }
  if (rgb) {
    const parts = rgb[1].split(/[,\s/]+/).map((p) => parseFloat(p));
    if (parts.length >= 3 && parts.slice(0, 3).every((n) => Number.isFinite(n))) {
      if (parts.length >= 4 && parts[3] <= 0.01) return null;
      return [clampByte(parts[0]), clampByte(parts[1]), clampByte(parts[2])];
    }
  }
  if (srgb) {
    const parts = srgb[1].split(/[\s/]+/).map((p) => parseFloat(p));
    if (parts.length >= 3 && parts.slice(0, 3).every((n) => Number.isFinite(n))) {
      if (parts.length >= 4 && parts[3] <= 0.01) return null;
      const scale = Math.max(...parts.slice(0, 3)) <= 1 ? 255 : 1;
      return [clampByte(parts[0] * scale), clampByte(parts[1] * scale), clampByte(parts[2] * scale)];
    }
  }
  return null;
}

function parseAlpha(color: string): number {
  const value = color.trim();
  const hex4 = /^#([0-9a-f]{4})$/i.exec(value);
  if (hex4) return parseInt(hex4[1].slice(3, 4), 16) / 15;
  const hex8 = /^#([0-9a-f]{8})$/i.exec(value);
  if (hex8) return parseInt(hex8[1].slice(6, 8), 16) / 255;
  const rgb = /^rgba?\(([^)]+)\)$/i.exec(value);
  if (rgb) {
    const parts = rgb[1].split(/[,\s/]+/).map((p) => parseFloat(p));
    if (parts.length >= 4 && Number.isFinite(parts[3])) return parts[3];
  }
  const srgb = /^color\([^)]*\)$/i.exec(value);
  if (srgb) {
    const slash = value.split("/");
    if (slash.length > 1) {
      const a = parseFloat(slash[slash.length - 1]);
      if (Number.isFinite(a)) return a;
    }
  }
  return 1;
}

export function resolveGlassBackground(themeMode = "dark"): string {
  if (typeof document !== "undefined") {
    try {
      const rootStyle = getComputedStyle(document.documentElement);
      const candidates = [
        rootStyle.getPropertyValue("--bg").trim(),
        getComputedStyle(document.body).backgroundColor,
        rootStyle.backgroundColor,
      ];
      for (const candidate of candidates) {
        if (!candidate) continue;
        if (parseColor(candidate) && parseAlpha(candidate) > 0.01) return candidate;
      }
    } catch {}
  }
  return themeMode === "light" ? "rgb(244, 243, 238)" : "rgb(10, 10, 10)";
}

function paintGlassTint(ctx: CanvasRenderingContext2D, w: number, h: number, opts: GlassBackdropOptions): void {
  const dark = opts.themeMode !== "light";

  ctx.fillStyle = dark ? "rgba(14, 15, 19, 0.18)" : "rgba(255, 255, 255, 0.22)";
  ctx.fillRect(0, 0, w, h);

  const sheen = ctx.createLinearGradient(0, 0, 0, h);
  sheen.addColorStop(0, dark ? "rgba(255, 255, 255, 0.12)" : "rgba(255, 255, 255, 0.24)");
  sheen.addColorStop(0.34, dark ? "rgba(255, 255, 255, 0.035)" : "rgba(255, 255, 255, 0.08)");
  sheen.addColorStop(0.62, dark ? "rgba(255, 255, 255, 0.008)" : "rgba(255, 255, 255, 0.025)");
  sheen.addColorStop(1, dark ? "rgba(255, 255, 255, 0.05)" : "rgba(255, 255, 255, 0.09)");
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, w, h);
}

let downsampleScratch: HTMLCanvasElement | null = null;

function downsample(src: HTMLCanvasElement, width: number, height: number): HTMLCanvasElement {
  const out = downsampleScratch ?? (downsampleScratch = document.createElement("canvas"));
  const w = Math.max(2, Math.round(width));
  const h = Math.max(2, Math.round(height));
  if (out.width !== w) out.width = w;
  if (out.height !== h) out.height = h;
  const ctx = out.getContext("2d", { willReadFrequently: true });
  if (!ctx) return out;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  ctx.filter = "none";
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(src, 0, 0, w, h);
  ctx.restore();
  return out;
}

export function paintDockSurface(
  canvas: HTMLCanvasElement,
  rect: GlassRect,
  scale: number,
  themeMode: string,
): void {
  const bar = document.querySelector<HTMLElement>(".tab-bar");
  if (!bar) return;
  const br = bar.getBoundingClientRect();
  if (br.width < 2 || br.height < 2) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const x = (br.left - rect.x) * scale;
  const y = (br.top - rect.y) * scale;
  const w = br.width * scale;
  const h = br.height * scale;
  const radius = Math.min(w, h) / 2;
  const dark = themeMode !== "light";
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = 1;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, radius);
  ctx.clip();
  // Match the dock's backdrop-filter brightness(1.04): adding 4% of the
  // captured backdrop is a per-pixel multiply by 1.04 without ctx.filter.
  ctx.globalCompositeOperation = "lighter";
  ctx.globalAlpha = 0.04;
  ctx.drawImage(canvas, 0, 0);
  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = 1;
  ctx.fillStyle = dark ? "rgba(20, 20, 22, 0.34)" : "rgba(250, 250, 250, 0.22)";
  ctx.fillRect(x, y, w, h);
  const sheen = ctx.createLinearGradient(0, y, 0, y + h);
  if (dark) {
    sheen.addColorStop(0, "rgba(255, 255, 255, 0.16)");
    sheen.addColorStop(0.32, "rgba(255, 255, 255, 0.05)");
    sheen.addColorStop(0.58, "rgba(255, 255, 255, 0.015)");
    sheen.addColorStop(1, "rgba(255, 255, 255, 0.07)");
  } else {
    sheen.addColorStop(0, "rgba(255, 255, 255, 0.36)");
    sheen.addColorStop(0.32, "rgba(255, 255, 255, 0.1)");
    sheen.addColorStop(0.58, "rgba(255, 255, 255, 0.03)");
    sheen.addColorStop(1, "rgba(255, 255, 255, 0.12)");
  }
  ctx.fillStyle = sheen;
  ctx.fillRect(x, y, w, h);
  ctx.restore();
}

// html2canvas-pro parses every computed style token and rejects a few
// multi-value properties (notably `contain: layout paint` on the player stage,
// which stays mounted after playback). Neutralise them on the cloned copy.
function sanitizeCaptureClone(doc: Document): void {
  doc.querySelectorAll<HTMLElement>("*").forEach((el) => {
    el.style.setProperty("contain", "none", "important");
  });
}

export async function captureDockBackdrop(
  rect: GlassRect,
  themeMode = "dark",
  lowQuality = false,
): Promise<HTMLCanvasElement | null> {
  if (typeof document === "undefined") return null;
  const app = document.querySelector<HTMLElement>(".app") ?? document.body;
  if (!app) return null;
  if (rect.width < 2 || rect.height < 2) return null;
  const html2canvas = await loadHtml2Canvas();
  const dpr = typeof window !== "undefined" ? Math.max(1, window.devicePixelRatio || 1) : 1;
  const scale = lowQuality ? 1 : Math.max(1, Math.min(2, dpr));
  const background = resolveGlassBackground(themeMode);
  const canvas = await html2canvas(app, {
    backgroundColor: background,
    scale,
    x: rect.x,
    y: rect.y,
    width: rect.width,
    height: rect.height,
    windowWidth: window.innerWidth,
    windowHeight: window.innerHeight,
    scrollX: 0,
    scrollY: 0,
    imageTimeout: 1500,
    logging: false,
    useCORS: true,
    allowTaint: false,
    removeContainer: true,
    ignoreElements: (el: Element) => {
      const cls = el.classList;
      return (
        !!cls &&
        (cls.contains("apple-dock") ||
          cls.contains("dock-ghost") ||
          cls.contains("pill-glass-layer") ||
          cls.contains("pill-flat") ||
          cls.contains("app-pattern"))
      );
    },
    onclone: (doc: Document) => {
      sanitizeCaptureClone(doc);
      doc.querySelectorAll<HTMLElement>(".app-pattern").forEach((el) => {
        el.style.setProperty("display", "none", "important");
      });
      const clonedBody = doc.body;
      if (clonedBody) clonedBody.style.setProperty("background", background, "important");
      const clonedApp = doc.querySelector<HTMLElement>(".app");
      if (clonedApp) clonedApp.style.setProperty("background", background, "important");
      try {
        const style = doc.createElement("style");
        style.textContent =
          "*, *::before, *::after { transition: none !important; animation: none !important; caret-color: transparent !important; }";
        (doc.head ?? doc.documentElement).appendChild(style);
      } catch {}
    },
  });
  if (!canvas || canvas.width < 2 || canvas.height < 2) return null;
  try {
    const ctx = canvas.getContext("2d");
    if (ctx) {
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      let opaque = 0;
      for (let i = 3; i < data.length; i += 16) {
        if (data[i] > 8) {
          opaque++;
          break;
        }
      }
      if (opaque === 0) return null;
    }
  } catch {}
  paintDockSurface(canvas, rect, scale, themeMode);
  return canvas;
}

function isSafeImage(el: HTMLImageElement): boolean {
  try {
    const src = el.currentSrc || el.src || "";
    if (!src) return false;
    if (src.startsWith("data:") || src.startsWith("blob:")) return true;
    if (el.crossOrigin) return true;
    const url = new URL(src, location.href);
    return url.origin === location.origin;
  } catch {
    return false;
  }
}

function firstGradientColor(value: string): string | null {
  if (!value || value === "none") return null;
  const match = /(?:rgba?\([^)]+\)|#[0-9a-f]{3,8}|color\([^)]+\))/i.exec(value);
  return match ? match[0] : null;
}

// Synchronous approximation of what sits behind the dock. Used immediately
// while the html2canvas capture runs, and kept whenever that capture fails.
export function sampleDockBackdrop(
  rect: GlassRect,
  opts: GlassBackdropOptions,
): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  if (rect.width < 2 || rect.height < 2) return null;
  const dpr = typeof window !== "undefined" ? Math.max(1, window.devicePixelRatio || 1) : 1;
  const scale = opts.lowQuality ? 1 : Math.max(1, Math.min(2, dpr));
  const w = Math.max(2, Math.round(rect.width * scale));
  const h = Math.max(2, Math.round(rect.height * scale));
  const raw = document.createElement("canvas");
  raw.width = w;
  raw.height = h;
  const ctx = raw.getContext("2d");
  if (!ctx) return null;
  const background = parseColor(opts.background ?? "")
    ? (opts.background as string)
    : resolveGlassBackground(opts.themeMode);
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, w, h);

  if (typeof document.elementsFromPoint === "function") {
    const cell = 12;
    for (let cy = 0; cy < rect.height; cy += cell) {
      for (let cx = 0; cx < rect.width; cx += cell) {
        const px = rect.x + Math.min(rect.width - 1, cx + cell * 0.5);
        const py = rect.y + Math.min(rect.height - 1, cy + cell * 0.5);
        const x0 = rect.x + cx;
        const y0 = rect.y + cy;
        const x1 = Math.min(rect.x + rect.width, x0 + cell);
        const y1 = Math.min(rect.y + rect.height, y0 + cell);
        const dx = (x0 - rect.x) * scale;
        const dy = (y0 - rect.y) * scale;
        const dw = Math.max(1, (x1 - x0) * scale);
        const dh = Math.max(1, (y1 - y0) * scale);
        const stack = document.elementsFromPoint(px, py);
        for (const node of stack) {
          if (!(node instanceof HTMLElement)) continue;
          if (node.closest(".apple-dock")) continue;
          const r = node.getBoundingClientRect();
          if (r.width < 1 || r.height < 1) continue;
          const cs = getComputedStyle(node);
          if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity) <= 0.01) {
            continue;
          }
          if (node instanceof HTMLImageElement) {
            if (node.complete && node.naturalWidth > 0 && isSafeImage(node)) {
              try {
                ctx.save();
                ctx.beginPath();
                ctx.rect(dx, dy, dw, dh);
                ctx.clip();
                const sx = ((x0 - r.left) / r.width) * node.naturalWidth;
                const sy = ((y0 - r.top) / r.height) * node.naturalHeight;
                const sw = ((x1 - x0) / r.width) * node.naturalWidth;
                const sh = ((y1 - y0) / r.height) * node.naturalHeight;
                ctx.drawImage(node, sx, sy, sw, sh, dx, dy, dw, dh);
                ctx.restore();
                stack.length = 0;
                break;
              } catch {
                ctx.restore();
              }
            }
          }
          let fill = cs.backgroundColor;
          let alpha = parseAlpha(fill);
          if ((!fill || fill === "transparent" || alpha <= 0.01) && cs.backgroundImage !== "none") {
            const grad = firstGradientColor(cs.backgroundImage);
            if (grad) {
              fill = grad;
              alpha = parseAlpha(grad);
            }
          }
          if (fill && fill !== "transparent" && alpha > 0.01 && parseColor(fill)) {
            ctx.save();
            ctx.globalAlpha = Math.min(1, Math.max(0, alpha));
            ctx.fillStyle = fill;
            ctx.fillRect(dx, dy, dw, dh);
            ctx.restore();
            break;
          }
        }
      }
    }
  }

  paintDockSurface(raw, rect, scale, opts.themeMode);
  return prepareDockBackdrop(raw, opts);
}

function saturateCanvas(canvas: HTMLCanvasElement, sat: number, brightness: number): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  try {
    const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const data = image.data;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const lum = r * 0.2126 + g * 0.7152 + b * 0.0722;
      data[i] = Math.max(0, Math.min(255, Math.round((lum + (r - lum) * sat) * brightness)));
      data[i + 1] = Math.max(0, Math.min(255, Math.round((lum + (g - lum) * sat) * brightness)));
      data[i + 2] = Math.max(0, Math.min(255, Math.round((lum + (b - lum) * sat) * brightness)));
    }
    ctx.putImageData(image, 0, 0);
  } catch {
    if ("filter" in ctx) {
      try {
        const copy = document.createElement("canvas");
        copy.width = canvas.width;
        copy.height = canvas.height;
        const c2 = copy.getContext("2d");
        if (c2) {
          c2.drawImage(canvas, 0, 0);
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          ctx.filter = `saturate(${sat}) brightness(${brightness})`;
          ctx.drawImage(copy, 0, 0);
          ctx.filter = "none";
        }
      } catch {}
    }
  }
}

const SRGB_LUT = (() => {
  const lut = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    const s = i / 255;
    lut[i] = s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  }
  return lut;
})();

function pixelLuminance(r: number, g: number, b: number): number {
  return 0.2126 * SRGB_LUT[r] + 0.7152 * SRGB_LUT[g] + 0.0722 * SRGB_LUT[b];
}

export interface LuminanceGrid {
  cols: number;
  rows: number;
  lum: Float32Array;
  cssWidth: number;
  cssHeight: number;
}

export function buildLuminanceGrid(
  canvas: HTMLCanvasElement,
  cssWidth: number,
  cssHeight: number,
): LuminanceGrid | null {
  if (canvas.width < 2 || canvas.height < 2 || cssWidth < 2 || cssHeight < 2) return null;
  try {
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    const w = canvas.width;
    const h = canvas.height;
    const data = ctx.getImageData(0, 0, w, h).data;
    const cols = 24;
    const rows = 12;
    const lum = new Float32Array(cols * rows);
    const counts = new Uint32Array(cols * rows);
    const step = Math.max(1, Math.round(Math.min(w, h) / 96));
    for (let y = 0; y < h; y += step) {
      const ry = Math.min(rows - 1, Math.floor((y * rows) / h));
      for (let x = 0; x < w; x += step) {
        const rx = Math.min(cols - 1, Math.floor((x * cols) / w));
        const i = (y * w + x) * 4;
        const cell = ry * cols + rx;
        lum[cell] += pixelLuminance(data[i], data[i + 1], data[i + 2]);
        counts[cell]++;
      }
    }
    for (let i = 0; i < lum.length; i++) {
      if (counts[i] > 0) lum[i] /= counts[i];
    }
    return { cols, rows, lum, cssWidth, cssHeight };
  } catch {
    return null;
  }
}

export function sampleLuminanceGrid(
  grid: LuminanceGrid,
  x: number,
  y: number,
  w: number,
  h: number,
): number {
  if (!(grid.cssWidth > 0 && grid.cssHeight > 0)) return 0;
  const c0 = Math.max(0, Math.min(grid.cols - 1, Math.floor((x / grid.cssWidth) * grid.cols)));
  const c1 = Math.max(c0, Math.min(grid.cols - 1, Math.floor(((x + w) / grid.cssWidth) * grid.cols)));
  const r0 = Math.max(0, Math.min(grid.rows - 1, Math.floor((y / grid.cssHeight) * grid.rows)));
  const r1 = Math.max(r0, Math.min(grid.rows - 1, Math.floor(((y + h) / grid.cssHeight) * grid.rows)));
  let sum = 0;
  let n = 0;
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      sum += grid.lum[r * grid.cols + c];
      n++;
    }
  }
  return n > 0 ? sum / n : 0;
}

export function captureDockForeground(
  rect: GlassRect,
  width: number,
  height: number,
  darkInk = false,
): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  if (rect.width < 2 || rect.height < 2) return null;
  const out = document.createElement("canvas");
  out.width = Math.max(2, Math.round(width));
  out.height = Math.max(2, Math.round(height));
  const ctx = out.getContext("2d");
  if (!ctx) return null;
  const sx = out.width / rect.width;
  const sy = out.height / rect.height;

  function ink(cssColor: string): string {
    const alpha = parseAlpha(cssColor);
    return darkInk
      ? `rgba(8, 8, 10, ${Math.max(alpha, 0.84)})`
      : `rgba(255, 255, 255, ${Math.max(alpha, 0.8)})`;
  }

  for (const btn of Array.from(document.querySelectorAll<HTMLElement>(".tab-bar .tab-btn"))) {
    const cs = getComputedStyle(btn);
    if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity) <= 0.01) continue;
    const color = ink(cs.color);
    for (const svg of Array.from(btn.querySelectorAll<SVGSVGElement>("svg.bc-icon"))) {
      const sr = svg.getBoundingClientRect();
      if (sr.width < 1 || sr.height < 1) continue;
      if (
        sr.right < rect.x ||
        sr.left > rect.x + rect.width ||
        sr.bottom < rect.y ||
        sr.top > rect.y + rect.height
      ) {
        continue;
      }
      const vb = (svg.getAttribute("viewBox") ?? "").trim().split(/[,\s]+/).map(Number);
      if (vb.length !== 4 || !vb.every(Number.isFinite) || vb[2] <= 0 || vb[3] <= 0) continue;
      ctx.save();
      ctx.translate((sr.left - rect.x) * sx, (sr.top - rect.y) * sy);
      ctx.scale((sr.width * sx) / vb[2], (sr.height * sy) / vb[3]);
      ctx.translate(-vb[0], -vb[1]);
      for (const path of Array.from(svg.querySelectorAll<SVGPathElement>("path"))) {
        const d = path.getAttribute("d");
        if (!d) continue;
        const shape = new Path2D(d);
        const fillAttr = path.getAttribute("fill");
        if (fillAttr !== "none") {
          ctx.fillStyle = !fillAttr || fillAttr === "currentColor" ? color : fillAttr;
          ctx.fill(shape);
        }
        const strokeAttr = path.getAttribute("stroke");
        if (strokeAttr && strokeAttr !== "none") {
          ctx.strokeStyle = strokeAttr === "currentColor" ? color : strokeAttr;
          ctx.lineWidth = parseFloat(path.getAttribute("stroke-width") || "1");
          ctx.lineCap = (path.getAttribute("stroke-linecap") || "butt") as CanvasLineCap;
          ctx.lineJoin = (path.getAttribute("stroke-linejoin") || "miter") as CanvasLineJoin;
          ctx.stroke(shape);
        }
      }
      ctx.restore();
    }
    const label = btn.querySelector<HTMLElement>(".tab-label");
    if (!label) continue;
    const lr = label.getBoundingClientRect();
    const text = label.textContent ?? "";
    if (lr.width < 1 || lr.height < 1 || !text) continue;
    if (lr.top > rect.y + rect.height || lr.bottom < rect.y) continue;
    const lcs = getComputedStyle(label);
    const fontSize = parseFloat(lcs.fontSize) || 10;
    const left = (lr.left - rect.x) * sx;
    const top = (lr.top - rect.y) * sy;
    const w = lr.width * sx;
    const h = lr.height * sy;
    ctx.save();
    ctx.beginPath();
    ctx.rect(left, top, w, h);
    ctx.clip();
    ctx.font = `${lcs.fontStyle} ${lcs.fontWeight} ${fontSize * sy}px ${lcs.fontFamily}`;
    ctx.fillStyle = ink(lcs.color);
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    const spacing = lcs.letterSpacing;
    if (spacing && spacing !== "normal") {
      (ctx as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing =
        `${parseFloat(spacing) * sx}px`;
    }
    const metrics = ctx.measureText(text);
    const ascent = metrics.actualBoundingBoxAscent || fontSize * sy * 0.8;
    const descent = metrics.actualBoundingBoxDescent || fontSize * sy * 0.2;
    ctx.fillText(text, left + w / 2, top + h / 2 + (ascent - descent) / 2);
    ctx.restore();
  }
  return out;
}

export function compositeDockForeground(
  base: HTMLCanvasElement,
  foreground: HTMLCanvasElement,
  alpha = 0.95,
): void {
  const ctx = base.getContext("2d");
  if (!ctx) return;
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  ctx.drawImage(foreground, 0, 0, base.width, base.height);
  ctx.restore();
}

export function prepareDockBackdrop(
  snapshot: HTMLCanvasElement,
  opts: GlassBackdropOptions,
  into?: HTMLCanvasElement | null,
): HTMLCanvasElement {
  const w = Math.max(2, snapshot.width);
  const h = Math.max(2, snapshot.height);
  const out = into ?? document.createElement("canvas");
  if (out.width !== w) out.width = w;
  if (out.height !== h) out.height = h;
  const ctx = out.getContext("2d");
  if (!ctx) return out;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  ctx.filter = "none";
  ctx.clearRect(0, 0, w, h);
  ctx.restore();

  const dark = opts.themeMode !== "light";
  const parsedBg = parseColor(opts.background ?? "");
  const bgAlpha = opts.background ? parseAlpha(opts.background) : 0;
  const base = parsedBg && bgAlpha > 0.01 ? parsedBg : dark ? [10, 10, 10] : [244, 243, 238];
  ctx.save();
  ctx.fillStyle = `rgb(${base[0]}, ${base[1]}, ${base[2]})`;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();

  const dpr = opts.lowQuality
    ? 1
    : typeof window !== "undefined"
      ? Math.max(1, Math.min(2, window.devicePixelRatio || 1))
      : 1;
  const blurCss = opts.blurCss ?? 3;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = opts.lowQuality ? "medium" : "high";
  const sigma = opts.lowQuality
    ? Math.max(0.9, blurCss)
    : Math.max(0.75, Math.min(8, blurCss * dpr));
  if (canvasFilterBlurSupported()) {
    ctx.save();
    ctx.filter = `blur(${sigma.toFixed(1)}px) saturate(1.5) brightness(1.04)`;
    ctx.drawImage(snapshot, 0, 0, w, h);
    ctx.restore();
  } else {
    // WebKitGTK lacks canvas filters; blur and colour-grade at reduced resolution,
    // then upscale so the CPU cost stays a fraction of a full-size pass.
    const factor = opts.lowQuality ? 2 : Math.max(2, Math.ceil(sigma / 2));
    const smallW = Math.max(2, Math.round(w / factor));
    const smallH = Math.max(2, Math.round(h / factor));
    const small = downsample(snapshot, smallW, smallH);
    boxBlurCanvas(small, Math.max(0.5, sigma / factor));
    saturateCanvas(small, 1.5, 1.04);
    ctx.drawImage(small, 0, 0, w, h);
  }
  return out;
}

export function tintBubbleGlass(canvas: HTMLCanvasElement, dark: boolean): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const h = Math.max(1, canvas.height);
  const g = ctx.createLinearGradient(0, 0, 0, h);
  if (dark) {
    g.addColorStop(0, "rgba(14, 14, 22, 0.52)");
    g.addColorStop(0.46, "rgba(10, 10, 16, 0.44)");
    g.addColorStop(1, "rgba(6, 6, 10, 0.54)");
  } else {
    g.addColorStop(0, "rgba(255, 255, 255, 0.44)");
    g.addColorStop(0.46, "rgba(253, 251, 249, 0.34)");
    g.addColorStop(1, "rgba(251, 251, 253, 0.42)");
  }
  ctx.save();
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, canvas.width, h);
  ctx.restore();
}

let cachedFilterBlur: boolean | null = null;

function canvasFilterBlurSupported(): boolean {
  if (cachedFilterBlur !== null) return cachedFilterBlur;
  try {
    const src = document.createElement("canvas");
    src.width = 16;
    src.height = 8;
    const sx = src.getContext("2d", { willReadFrequently: true });
    if (!sx) {
      cachedFilterBlur = false;
      return false;
    }
    sx.fillStyle = "#000";
    sx.fillRect(0, 0, 16, 8);
    sx.fillStyle = "#fff";
    sx.fillRect(7, 0, 2, 8);
    const dst = document.createElement("canvas");
    dst.width = 16;
    dst.height = 8;
    const dx = dst.getContext("2d", { willReadFrequently: true });
    if (!dx) {
      cachedFilterBlur = false;
      return false;
    }
    dx.filter = "blur(2px)";
    dx.drawImage(src, 0, 0);
    dx.filter = "none";
    const edge = dx.getImageData(4, 4, 1, 1).data[0];
    cachedFilterBlur = edge > 4;
  } catch {
    cachedFilterBlur = false;
  }
  return cachedFilterBlur;
}

function boxBlurPass(
  src: Uint8ClampedArray,
  dst: Uint8ClampedArray,
  w: number,
  h: number,
  radius: number,
  horizontal: boolean,
): void {
  const r = Math.max(1, radius);
  const win = r * 2 + 1;
  const inv = 1 / win;
  const outer = horizontal ? h : w;
  const inner = horizontal ? w : h;
  for (let o = 0; o < outer; o++) {
    let sr = 0;
    let sg = 0;
    let sb = 0;
    let sa = 0;
    for (let k = -r; k <= r; k++) {
      const i = Math.max(0, Math.min(inner - 1, k));
      const idx = (horizontal ? o * w + i : i * w + o) * 4;
      sr += src[idx];
      sg += src[idx + 1];
      sb += src[idx + 2];
      sa += src[idx + 3];
    }
    for (let i = 0; i < inner; i++) {
      const idx = (horizontal ? o * w + i : i * w + o) * 4;
      dst[idx] = Math.round(sr * inv);
      dst[idx + 1] = Math.round(sg * inv);
      dst[idx + 2] = Math.round(sb * inv);
      dst[idx + 3] = Math.round(sa * inv);
      const left = Math.max(0, Math.min(inner - 1, i - r));
      const right = Math.max(0, Math.min(inner - 1, i + r + 1));
      const li = (horizontal ? o * w + left : left * w + o) * 4;
      const ri = (horizontal ? o * w + right : right * w + o) * 4;
      sr += src[ri] - src[li];
      sg += src[ri + 1] - src[li + 1];
      sb += src[ri + 2] - src[li + 2];
      sa += src[ri + 3] - src[li + 3];
    }
  }
}

function boxBlurCanvas(canvas: HTMLCanvasElement, sigma: number): boolean {
  if (!(sigma > 0.3) || canvas.width < 2 || canvas.height < 2) return true;
  try {
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return false;
    const w = canvas.width;
    const h = canvas.height;
    const img = ctx.getImageData(0, 0, w, h);
    const a = new Uint8ClampedArray(img.data);
    const b = new Uint8ClampedArray(a.length);
    const ideal = Math.sqrt((12 * sigma * sigma) / 3 + 1);
    const wl = Math.max(1, Math.floor(ideal) | 1);
    const wu = wl + 2;
    const m = Math.round((12 * sigma * sigma - 3 * wl * wl - 12 * wl - 12) / (-4 * wl - 4));
    const sizes = [0, 0, 0];
    for (let i = 0; i < 3; i++) sizes[i] = i < m ? wl : wu;
    let src = a;
    let dst = b;
    for (let pass = 0; pass < 3; pass++) {
      const radius = Math.max(1, Math.round((sizes[pass] - 1) / 2));
      boxBlurPass(src, dst, w, h, radius, true);
      boxBlurPass(dst, src, w, h, radius, false);
    }
    img.data.set(src);
    ctx.putImageData(img, 0, 0);
    return true;
  } catch {
    return false;
  }
}

export function buildDockBackdrop(
  widthPx: number,
  heightPx: number,
  opts: GlassBackdropOptions,
): HTMLCanvasElement {
  const w = Math.max(2, Math.round(widthPx));
  const h = Math.max(2, Math.round(heightPx));
  const base = document.createElement("canvas");
  base.width = w;
  base.height = h;
  const ctx = base.getContext("2d");
  if (ctx) {
    const dark = opts.themeMode !== "light";
    const bgColor = opts.background ?? "";
    ctx.fillStyle =
      parseColor(bgColor) && parseAlpha(bgColor) > 0.01
        ? bgColor
        : dark
          ? "#0f0f12"
          : "#f2f1ee";
    ctx.fillRect(0, 0, w, h);
    paintGlassTint(ctx, w, h, opts);
  }
  return base;
}

let cachedWebglSupport: boolean | null = null;

export function supportsWebglGlass(): boolean {
  if (cachedWebglSupport !== null) return cachedWebglSupport;
  if (typeof document === "undefined") return false;
  cachedWebglSupport = getGlassEngine() !== null;
  return cachedWebglSupport;
}
