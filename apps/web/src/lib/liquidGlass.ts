// WebGL2 liquid-glass lens for the dock selection pill.
//
// Ported from Muggleee/liquid-glass (Vue + WebGL2). The fragment shader keeps
// the reference coordinate field, distortion, per-channel chromatic
// dispersion, highlight/exposure blend and warm tint, with the signed-distance
// shape generalised from the reference circle to a rounded pill. The texture
// is a blurred snapshot of the page behind the dock so the pill refracts and
// frosts real content.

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

function rgba(color: string, alpha: number): string {
  const parsed = parseColor(color);
  if (!parsed) return `rgba(255, 255, 255, ${alpha})`;
  return `rgba(${parsed[0]}, ${parsed[1]}, ${parsed[2]}, ${alpha})`;
}

function paintGlassTint(ctx: CanvasRenderingContext2D, w: number, h: number, opts: GlassBackdropOptions): void {
  const dark = opts.themeMode !== "light";
  const accent = opts.accent || (dark ? "#e8e8e2" : "#141414");

  ctx.fillStyle = dark ? "rgba(14, 15, 19, 0.18)" : "rgba(255, 255, 255, 0.22)";
  ctx.fillRect(0, 0, w, h);

  const accentGlow = ctx.createRadialGradient(w * 0.16, h * 0.02, 0, w * 0.16, h * 0.02, w * 0.78);
  accentGlow.addColorStop(0, rgba(accent, dark ? 0.16 : 0.1));
  accentGlow.addColorStop(0.5, rgba(accent, dark ? 0.05 : 0.03));
  accentGlow.addColorStop(1, rgba(accent, 0));
  ctx.fillStyle = accentGlow;
  ctx.fillRect(0, 0, w, h);

  const sheen = ctx.createLinearGradient(0, 0, 0, h);
  sheen.addColorStop(0, dark ? "rgba(255, 255, 255, 0.12)" : "rgba(255, 255, 255, 0.24)");
  sheen.addColorStop(0.34, dark ? "rgba(255, 255, 255, 0.035)" : "rgba(255, 255, 255, 0.08)");
  sheen.addColorStop(0.62, dark ? "rgba(255, 255, 255, 0.008)" : "rgba(255, 255, 255, 0.025)");
  sheen.addColorStop(1, dark ? "rgba(255, 255, 255, 0.05)" : "rgba(255, 255, 255, 0.09)");
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, w, h);
}

function downsample(src: HTMLCanvasElement, width: number, height: number): HTMLCanvasElement {
  const out = document.createElement("canvas");
  out.width = Math.max(2, Math.round(width));
  out.height = Math.max(2, Math.round(height));
  const ctx = out.getContext("2d");
  if (!ctx) return out;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(src, 0, 0, out.width, out.height);
  return out;
}

function paintDockSurface(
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

export interface DockSceneCapture {
  snapshot: HTMLCanvasElement;
  scene: HTMLCanvasElement;
  rect: GlassRect;
  scale: number;
}

export async function captureDockScene(
  rect: GlassRect,
  themeMode = "dark",
  lowQuality = false,
): Promise<DockSceneCapture | null> {
  if (typeof document === "undefined") return null;
  const app = document.querySelector<HTMLElement>(".app") ?? document.body;
  if (!app) return null;
  if (rect.width < 2 || rect.height < 2) return null;
  const html2canvas = await loadHtml2Canvas();
  const dpr = typeof window !== "undefined" ? Math.max(1, window.devicePixelRatio || 1) : 1;
  const scale = lowQuality ? 1 : Math.max(1, Math.min(2, dpr));
  const background = resolveGlassBackground(themeMode);
  const appRect = app.getBoundingClientRect();
  const scene = await html2canvas(app, {
    backgroundColor: background,
    scale,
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
      // Material/Pop set .app transparent; the capture root still needs the
      // theme background so an empty region does not become transparent alpha.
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
  if (!scene || scene.width < 2 || scene.height < 2) return null;
  // Reject a fully transparent capture so the caller can use the DOM-sampled
  // fallback instead of uploading an empty (black) texture.
  try {
    const ctx = scene.getContext("2d");
    if (ctx) {
      const data = ctx.getImageData(0, 0, scene.width, scene.height).data;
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
  const sceneCssW = Math.max(2, appRect.width || window.innerWidth);
  const sceneCssH = Math.max(2, appRect.height || window.innerHeight);
  const rx = (scene.width / sceneCssW) * (rect.x - appRect.left);
  const ry = (scene.height / sceneCssH) * (rect.y - appRect.top);
  const rw = (scene.width / sceneCssW) * rect.width;
  const rh = (scene.height / sceneCssH) * rect.height;
  const snapW = Math.max(2, Math.round(rw));
  const snapH = Math.max(2, Math.round(rh));
  const snapshot = document.createElement("canvas");
  snapshot.width = snapW;
  snapshot.height = snapH;
  const snapCtx = snapshot.getContext("2d");
  if (!snapCtx) return null;
  snapCtx.drawImage(scene, rx, ry, rw, rh, 0, 0, snapW, snapH);
  return { snapshot, scene, rect, scale };
}

export async function captureDockBackdrop(
  rect: GlassRect,
  themeMode = "dark",
  lowQuality = false,
): Promise<HTMLCanvasElement | null> {
  const capture = await captureDockScene(rect, themeMode, lowQuality);
  if (!capture) return null;
  paintDockSurface(capture.snapshot, rect, capture.scale, themeMode);
  return capture.snapshot;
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

export function captureDockForeground(rect: GlassRect, lowQuality = false): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  if (rect.width < 2 || rect.height < 2) return null;
  const dpr = typeof window !== "undefined" ? Math.max(1, window.devicePixelRatio || 1) : 1;
  const scale = lowQuality ? 1 : Math.max(1, Math.min(2, dpr));
  const out = document.createElement("canvas");
  out.width = Math.max(2, Math.round(rect.width * scale));
  out.height = Math.max(2, Math.round(rect.height * scale));
  const ctx = out.getContext("2d");
  if (!ctx) return out;
  const buttons = document.querySelectorAll<HTMLElement>(".tab-bar .tab-btn");
  for (const btn of buttons) {
    const color = getComputedStyle(btn).color;
    for (const svg of btn.querySelectorAll<SVGSVGElement>("svg.bc-icon")) {
      const svgRect = svg.getBoundingClientRect();
      if (svgRect.width < 1 || svgRect.height < 1) continue;
      const vb = (svg.getAttribute("viewBox") ?? "").trim().split(/[,\s]+/).map(Number);
      if (vb.length !== 4 || !vb.every(Number.isFinite) || vb[2] <= 0 || vb[3] <= 0) continue;
      ctx.save();
      ctx.translate((svgRect.left - rect.x) * scale, (svgRect.top - rect.y) * scale);
      ctx.scale((svgRect.width * scale) / vb[2], (svgRect.height * scale) / vb[3]);
      ctx.translate(-vb[0], -vb[1]);
      for (const path of svg.querySelectorAll<SVGPathElement>("path")) {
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
    if (label) {
      const lr = label.getBoundingClientRect();
      const text = label.textContent ?? "";
      if (lr.width >= 1 && lr.height >= 1 && text) {
        const cs = getComputedStyle(label);
        const fontSize = parseFloat(cs.fontSize) || 10;
        const left = (lr.left - rect.x) * scale;
        const top = (lr.top - rect.y) * scale;
        const width = lr.width * scale;
        const height = lr.height * scale;
        ctx.save();
        ctx.beginPath();
        ctx.rect(left, top, width, height);
        ctx.clip();
        ctx.font = `${cs.fontWeight} ${fontSize * scale}px ${cs.fontFamily}`;
        ctx.fillStyle = cs.color;
        ctx.textAlign = "center";
        ctx.textBaseline = "alphabetic";
        const spacing = cs.letterSpacing;
        if (spacing && spacing !== "normal") {
          (ctx as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = `${parseFloat(spacing) * scale}px`;
        }
        const metrics = ctx.measureText(text);
        const ascent = metrics.actualBoundingBoxAscent || fontSize * scale * 0.8;
        const descent = metrics.actualBoundingBoxDescent || fontSize * scale * 0.2;
        ctx.fillText(text, left + width / 2, top + height / 2 + (ascent - descent) / 2);
        ctx.restore();
      }
    }
  }
  return out;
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

interface BackdropStats {
  luma: number;
  lumaStd: number;
  sat: number;
}

function canvasBackdropStats(canvas: HTMLCanvasElement): BackdropStats | null {
  const w = Math.max(2, Math.min(48, canvas.width));
  const h = Math.max(2, Math.min(24, canvas.height));
  const tmp = document.createElement("canvas");
  tmp.width = w;
  tmp.height = h;
  const ctx = tmp.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(canvas, 0, 0, w, h);
  let data: Uint8ClampedArray;
  try {
    data = ctx.getImageData(0, 0, w, h).data;
  } catch {
    return null;
  }
  let sum = 0;
  let sumSq = 0;
  let sat = 0;
  const n = w * h;
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const lum = r * 0.2126 + g * 0.7152 + b * 0.0722;
    sum += lum;
    sumSq += lum * lum;
    sat += Math.max(r, g, b) - Math.min(r, g, b);
  }
  const mean = sum / n;
  return {
    luma: mean,
    lumaStd: Math.sqrt(Math.max(0, sumSq / n - mean * mean)),
    sat: sat / n,
  };
}

export function backdropIsFlat(canvas: HTMLCanvasElement): boolean {
  const stats = canvasBackdropStats(canvas);
  if (!stats) return true;
  if (stats.luma < 38 && stats.sat < 12) return true;
  return stats.sat < 8 && stats.lumaStd < 9;
}

type RgbTuple = [number, number, number];

function boostAmbientColor(rgb: RgbTuple, saturation: number, targetLuma: number): RgbTuple {
  const [r, g, b] = rgb;
  const lum = r * 0.2126 + g * 0.7152 + b * 0.0722;
  const chroma = Math.max(r, g, b) - Math.min(r, g, b);
  const boost = Math.max(
    saturation,
    chroma > 2 ? Math.min(3.6, 136 / chroma) : saturation,
  );
  const scale = Math.min(2.6, Math.max(1, targetLuma / Math.max(38, lum)));
  const clampByte = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return [
    clampByte((lum + (r - lum) * boost) * scale),
    clampByte((lum + (g - lum) * boost) * scale),
    clampByte((lum + (b - lum) * boost) * scale),
  ];
}

function extractVividColors(
  source: HTMLCanvasElement,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
): RgbTuple[] {
  if (sw < 1 || sh < 1) return [];
  try {
    const sampleW = 64;
    const sampleH = 36;
    const sample = document.createElement("canvas");
    sample.width = sampleW;
    sample.height = sampleH;
    const ctx = sample.getContext("2d", { willReadFrequently: true });
    if (!ctx) return [];
    ctx.drawImage(source, sx, sy, sw, sh, 0, 0, sampleW, sampleH);
    const data = ctx.getImageData(0, 0, sampleW, sampleH).data;
    const buckets = new Map<number, { weight: number; r: number; g: number; b: number }>();
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const chroma = max - min;
      if (max < 44 || chroma < 18 || min > 238) continue;
      let hue = 0;
      if (max === r) hue = ((g - b) / chroma) % 6;
      else if (max === g) hue = (b - r) / chroma + 2;
      else hue = (r - g) / chroma + 4;
      if (hue < 0) hue += 6;
      const bucketId = Math.floor((hue / 6) * 12) % 12;
      const weight = (chroma / 255) * (max / 255) * 1.5;
      const bucket = buckets.get(bucketId);
      if (bucket) {
        bucket.weight += weight;
        bucket.r += r * weight;
        bucket.g += g * weight;
        bucket.b += b * weight;
      } else {
        buckets.set(bucketId, { weight, r: r * weight, g: g * weight, b: b * weight });
      }
    }
    return [...buckets.values()]
      .sort((a, b) => b.weight - a.weight)
      .slice(0, 3)
      .map((bucket) => [
        bucket.r / bucket.weight,
        bucket.g / bucket.weight,
        bucket.b / bucket.weight,
      ] as RgbTuple);
  } catch {
    return [];
  }
}

function paintAmbientBackdrop(
  scene: HTMLCanvasElement,
  width: number,
  height: number,
  dockRect: GlassRect,
  opts: GlassBackdropOptions,
): HTMLCanvasElement {
  const out = document.createElement("canvas");
  out.width = Math.max(2, width);
  out.height = Math.max(2, height);
  const ctx = out.getContext("2d");
  if (!ctx) return out;
  const dark = opts.themeMode !== "light";
  const bgColor = opts.background ?? "";
  ctx.fillStyle =
    parseColor(bgColor) && parseAlpha(bgColor) > 0.01
      ? bgColor
      : dark
        ? "#0f0f12"
        : "#f2f1ee";
  ctx.fillRect(0, 0, out.width, out.height);

  const cssW =
    typeof window !== "undefined" && window.innerWidth > 0
      ? window.innerWidth
      : Math.max(2, dockRect.x + dockRect.width);
  const cssH =
    typeof window !== "undefined" && window.innerHeight > 0
      ? window.innerHeight
      : Math.max(2, dockRect.y + dockRect.height);
  const scaleX = scene.width / Math.max(1, cssW);
  const scaleY = scene.height / Math.max(1, cssH);
  const bandHeightCss = Math.max(dockRect.height * 2.4, 280);
  const bandTopCss = Math.max(0, dockRect.y - bandHeightCss);
  const bandBottomCss = Math.min(cssH, dockRect.y + dockRect.height);
  const bandH = Math.max(1, bandBottomCss - bandTopCss);

  // Reflection pass: the content just above/behind the dock (covers, cards,
  // hero art) blurred down to a colour wash so the glass picks up the same
  // hues the page shows instead of only the flat region directly behind it.
  try {
    const reflW = 40;
    const reflH = Math.max(8, Math.round(reflW * out.height / Math.max(2, out.width)));
    const refl = document.createElement("canvas");
    refl.width = reflW;
    refl.height = reflH;
    const rctx = refl.getContext("2d");
    if (rctx) {
      rctx.imageSmoothingEnabled = true;
      rctx.imageSmoothingQuality = "high";
      rctx.drawImage(
        scene,
        0,
        bandTopCss * scaleY,
        scene.width,
        Math.max(1, bandH * scaleY),
        0,
        0,
        reflW,
        reflH,
      );
      ctx.save();
      ctx.globalCompositeOperation = dark ? "screen" : "source-over";
      ctx.globalAlpha = dark ? 0.62 : 0.28;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      try {
        ctx.filter = dark ? "saturate(1.7) brightness(1.1)" : "saturate(1.5) brightness(1.04)";
      } catch {}
      ctx.drawImage(refl, 0, 0, out.width, out.height);
      ctx.filter = "none";
      ctx.restore();
    }
  } catch {}

  let colors = extractVividColors(
    scene,
    0,
    bandTopCss * scaleY,
    scene.width,
    Math.max(1, bandH * scaleY),
  );
  if (colors.length === 0) {
    colors = extractVividColors(scene, 0, 0, scene.width, scene.height);
  }

  const accentRgb = parseColor(opts.accent ?? "") ?? [242, 242, 238];
  const accentChroma = Math.max(...accentRgb) - Math.min(...accentRgb);
  const defaults: RgbTuple[] = [
    accentChroma > 24 ? accentRgb : [88, 128, 206],
    [214, 128, 72],
    accentChroma > 24 ? [214, 128, 72] : [64, 156, 168],
  ];
  const palette: RgbTuple[] = [0, 1, 2].map((i) =>
    boostAmbientColor(colors[i] ?? defaults[i], dark ? 1.55 : 1.5, dark ? 158 : 150),
  );
  const blobs = [
    { color: palette[0], x: 0.16, y: 0.34, r: 0.58, a: dark ? 0.95 : 0.58 },
    { color: palette[1], x: 0.84, y: 0.66, r: 0.54, a: dark ? 0.9 : 0.54 },
    { color: palette[2], x: 0.52, y: 0.24, r: 0.44, a: dark ? 0.72 : 0.44 },
  ];
  ctx.save();
  ctx.globalCompositeOperation = dark ? "screen" : "source-over";
  for (const blob of blobs) {
    const cx = blob.x * out.width;
    const cy = blob.y * out.height;
    const radius = Math.max(out.width, out.height) * blob.r;
    const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
    const [r, g, b] = blob.color;
    grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${blob.a})`);
    grad.addColorStop(0.48, `rgba(${r}, ${g}, ${b}, ${blob.a * 0.55})`);
    grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, out.width, out.height);
  }
  ctx.restore();
  return out;
}

export interface DockBackdropScene {
  scene: HTMLCanvasElement;
  rect: GlassRect;
  scale: number;
}

function composeDockBackdrop(
  snapshot: HTMLCanvasElement,
  ambient: HTMLCanvasElement,
  dark: boolean,
): HTMLCanvasElement {
  const out = document.createElement("canvas");
  out.width = snapshot.width;
  out.height = snapshot.height;
  const ctx = out.getContext("2d");
  if (!ctx) return snapshot;
  const stats = canvasBackdropStats(snapshot);
  const rich = !!stats && stats.sat > 10 && stats.luma > 28;
  // Flat/dark regions behind the dock let the ambient wash carry the glass;
  // screen (dark) and multiply (light) keep captured text/edges on top.
  if (dark) {
    if (rich) {
      ctx.drawImage(snapshot, 0, 0);
      ctx.globalCompositeOperation = "screen";
      ctx.globalAlpha = 0.34;
      ctx.drawImage(ambient, 0, 0);
    } else {
      ctx.drawImage(ambient, 0, 0);
      ctx.globalCompositeOperation = "screen";
      ctx.globalAlpha = 0.95;
      ctx.drawImage(snapshot, 0, 0);
    }
  } else if (rich) {
    ctx.drawImage(snapshot, 0, 0);
    ctx.globalAlpha = 0.22;
    ctx.drawImage(ambient, 0, 0);
  } else {
    ctx.drawImage(ambient, 0, 0);
    ctx.globalCompositeOperation = "multiply";
    ctx.globalAlpha = 0.92;
    ctx.drawImage(snapshot, 0, 0);
  }
  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = 1;
  return out;
}

export function prepareDockBackdrop(
  snapshot: HTMLCanvasElement,
  opts: GlassBackdropOptions,
  sceneInfo?: DockBackdropScene | null,
): HTMLCanvasElement {
  const w = Math.max(2, snapshot.width);
  const h = Math.max(2, snapshot.height);
  const out = document.createElement("canvas");
  out.width = w;
  out.height = h;
  const ctx = out.getContext("2d");
  if (!ctx) return out;

  const dark = opts.themeMode !== "light";
  const base = parseColor(opts.background ?? "") ?? (dark ? [10, 10, 10] : [244, 243, 238]);
  ctx.fillStyle = `rgb(${base[0]}, ${base[1]}, ${base[2]})`;
  ctx.fillRect(0, 0, w, h);

  let source = snapshot;
  if (sceneInfo) {
    const ambient = paintAmbientBackdrop(
      sceneInfo.scene,
      w,
      h,
      sceneInfo.rect,
      opts,
    );
    source = composeDockBackdrop(snapshot, ambient, dark);
    paintDockSurface(source, sceneInfo.rect, sceneInfo.scale, opts.themeMode);
  }

  // Downsample/upsample blur works in every WebView. The blur radius follows
  // the dock's CSS backdrop blur (16px dark / 8px light) so the pill reads as
  // the same frosted surface.
  const dpr = opts.lowQuality
    ? 1
    : typeof window !== "undefined"
      ? Math.max(1, Math.min(2, window.devicePixelRatio || 1))
      : 1;
  const blurCss = opts.blurCss ?? (dark ? 16 : 8);
  const factor = Math.max(2, Math.round(blurCss * dpr * (opts.lowQuality ? 0.75 : 0.5)));
  const smallW = Math.max(2, Math.round(w / factor));
  const smallH = Math.max(2, Math.round(h / factor));
  const small = downsample(source, smallW, smallH);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = opts.lowQuality ? "medium" : "high";
  const filterSupported = "filter" in ctx;
  if (filterSupported) {
    ctx.filter = dark ? "saturate(1.5) brightness(1.03)" : "saturate(1.55) brightness(1.02)";
  }
  ctx.drawImage(small, 0, 0, w, h);
  if (filterSupported) {
    ctx.filter = "none";
  } else {
    saturateCanvas(out, dark ? 1.5 : 1.55, dark ? 1.03 : 1.02);
  }
  return out;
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
    const cool = ctx.createRadialGradient(w * 0.08, h * 1.12, 0, w * 0.08, h * 1.12, w * 0.56);
    cool.addColorStop(0, dark ? "rgba(88, 128, 206, 0.22)" : "rgba(120, 160, 220, 0.14)");
    cool.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = cool;
    ctx.fillRect(0, 0, w, h);
    const warm = ctx.createRadialGradient(w * 0.94, h * 1.08, 0, w * 0.94, h * 1.08, w * 0.5);
    warm.addColorStop(0, dark ? "rgba(214, 128, 72, 0.18)" : "rgba(236, 170, 110, 0.14)");
    warm.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = warm;
    ctx.fillRect(0, 0, w, h);
    paintGlassTint(ctx, w, h, opts);
  }
  return base;
}

let cachedWebglSupport: boolean | null = null;

export function supportsWebglGlass(): boolean {
  if (cachedWebglSupport !== null) return cachedWebglSupport;
  if (typeof document === "undefined") return false;
  try {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2");
    if (!gl) {
      cachedWebglSupport = false;
      return false;
    }
    try {
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    } catch {}
    cachedWebglSupport = true;
    return true;
  } catch {
    cachedWebglSupport = false;
    return false;
  }
}
