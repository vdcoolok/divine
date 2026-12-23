// WebGL2 liquid-glass lens for the dock selection pill.
//
// Ported from Muggleee/liquid-glass (Vue + WebGL2). The fragment shader keeps
// the reference coordinate field, distortion, per-channel chromatic
// dispersion, SDF shadow, highlight/exposure blend and warm tint, with the
// signed-distance shape generalised from the reference circle to a rounded
// pill. The texture is a blurred snapshot of the page behind the dock so the
// pill refracts and frosts real content.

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
  blurCss?: number;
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

const float PI = 3.14159265359;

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

  // Reference displacement magnitude |st|/|sd| generalised to the capsule.
  float depthSafe = max(depth, 0.004);
  float ratio = clamp((refR - depth) / depthSafe, 0.0, 10.0);
  float distortScale = 0.55 + 0.45 * clamp(uDistort / 2.3, 0.0, 2.0);
  float disp = uDispersion * 0.01;
  vec2 shiftCss = nIn * ratio * disp * distortScale * (minHalf * 7.0);

  vec3 refr = vec3(
    sampleCss(localCss + shiftCss * 1.2).r,
    sampleCss(localCss + shiftCss * 1.0).g,
    sampleCss(localCss + shiftCss * 0.8).b
  );

  // Subtle edge-biased interior shadow (reference getShadow, toned for a
  // clear dock pill so the glass stays transparent over flat backgrounds).
  float interior = smoothstep(0.0, refR * 0.55, depth);
  float shadowTint = clamp(uShadowIntensity * mix(0.16, 0.02, interior), 0.0, 0.2);
  vec3 col = mix(refr, vec3(0.0), shadowTint);
  // Faint glass veil keeps the pill reading as raised glass over flat page
  // backgrounds without washing out refracted content.
  col = mix(col, vec3(1.0), 0.03);

  // Reference highlight lobe, applied as a light-reflection blend: lifts dark
  // areas toward the highlight and leaves bright areas nearly untouched.
  vec2 hlSt = st + vec2(uHighlightOffsetX, uHighlightOffsetY) * 5.0;
  float hlR = refR * max(uHighlightSize, 0.05);
  float centerDist = length(hlSt * vec2(1.0, 1.15));
  float hlMask = 1.0 - smoothstep(hlR * 0.12, hlR * 0.85, centerDist);
  hlMask *= hlMask;
  float hl = hlMask * uHighlightIntensity;
  col = mix(col, vec3(1.0), clamp(hl * 0.5, 0.0, 0.45));
  col *= mix(vec3(1.0), vec3(1.02, 1.01, 0.98), hl * 0.4);

  // Thin specular edge only; the reference's thick 0.8 out-of-bounds ring is
  // omitted because the captured page texture already covers the bleed.
  float rim = 1.0 - smoothstep(0.0, 0.018, depth);
  float topness = clamp(0.5 - 0.5 * nOut.y, 0.0, 1.0);
  vec3 edgeLight = vec3(0.92, 0.96, 1.0);
  col = mix(col, max(col, edgeLight * 0.95), rim * 0.42 * topness);
  col = mix(col, col * 0.88, rim * 0.24 * (1.0 - topness));
  col = clamp(col, 0.0, 1.0);

  // Soft outer drop shadow, confined within the capture bleed.
  vec2 shRel = rel - vec2(uShadowOffsetX * 2.5, uShadowOffsetY * 2.5) * minHalf;
  float sdSh = sdRoundBox(shRel / stScale, halfSt, refR) * stScale;
  float blurCss = clamp(uShadowBlur * minHalf * 0.9, 4.0, 22.0);
  float sh = 1.0 - smoothstep(-blurCss * 0.25, blurCss, sdSh);
  float edgeFade = min(
    min(localCss.x, uLayerSize.x - localCss.x),
    min(localCss.y, uLayerSize.y - localCss.y)
  );
  float fade = smoothstep(0.0, 14.0, edgeFade);
  float outerA = sh * uShadowIntensity * 0.55 * (1.0 - cov) * fade;

  float alpha = clamp(cov + outerA, 0.0, 1.0);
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

export class LiquidGlassRenderer {
  private canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext;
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

  constructor(canvas: HTMLCanvasElement, params: Partial<LiquidGlassParams> = {}) {
    this.canvas = canvas;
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
    this.initResources();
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
  };

  private onContextRestored = () => {
    this.contextLost = false;
    try {
      this.initResources();
      if (this.cssW > 0 && this.cssH > 0) this.resize(this.cssW, this.cssH, true);
      this.render();
    } catch {}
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
    const dpr = typeof window !== "undefined" ? Math.max(1, window.devicePixelRatio || 1) : 1;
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
      return [clampByte(parts[0]), clampByte(parts[1]), clampByte(parts[2])];
    }
  }
  return null;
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

export async function captureDockBackdrop(
  rect: GlassRect,
  background: string | null,
): Promise<HTMLCanvasElement | null> {
  if (typeof document === "undefined") return null;
  const app = document.querySelector<HTMLElement>(".app") ?? document.body;
  if (!app) return null;
  if (rect.width < 2 || rect.height < 2) return null;
  const html2canvas = await loadHtml2Canvas();
  const dpr = typeof window !== "undefined" ? Math.max(1, window.devicePixelRatio || 1) : 1;
  const scale = Math.max(1, Math.min(2, dpr));
  const bg = background && parseColor(background) ? background : null;
  const canvas = await html2canvas(app, {
    backgroundColor: bg,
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
    ignoreElements: (el: Element) =>
      el.classList?.contains("apple-dock") ||
      el.classList?.contains("dock-ghost") ||
      el.classList?.contains("pill-glass-layer"),
  });
  return canvas || null;
}

export function prepareDockBackdrop(
  snapshot: HTMLCanvasElement,
  opts: GlassBackdropOptions,
): HTMLCanvasElement {
  const w = Math.max(2, snapshot.width);
  const h = Math.max(2, snapshot.height);
  const out = document.createElement("canvas");
  out.width = w;
  out.height = h;
  const ctx = out.getContext("2d");
  if (!ctx) return out;

  const dark = opts.themeMode !== "light";
  ctx.fillStyle = dark ? "#0b0c0f" : "#f3f2ef";
  ctx.fillRect(0, 0, w, h);

  // Two-step downsample/upsample blur works in every WebView, including ones
  // without CanvasRenderingContext2D.filter.
  const dpr = typeof window !== "undefined" ? Math.max(1, window.devicePixelRatio || 1) : 1;
  const blurCss = opts.blurCss ?? 9;
  const factor = Math.max(2, Math.round((blurCss * dpr) / 2));
  const smallW = Math.max(2, Math.round(w / factor));
  const smallH = Math.max(2, Math.round(h / factor));
  const small = downsample(snapshot, smallW, smallH);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(small, 0, 0, w, h);

  // Subtle lift only; refraction and highlight live in the shader.
  ctx.fillStyle = dark ? "rgba(255,255,255,0.025)" : "rgba(255,255,255,0.04)";
  ctx.fillRect(0, 0, w, h);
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
    ctx.fillStyle = dark ? "#0f0f12" : "#f2f1ee";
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

export function supportsWebglGlass(): boolean {
  if (typeof document === "undefined") return false;
  try {
    const canvas = document.createElement("canvas");
    return !!canvas.getContext("webgl2");
  } catch {
    return false;
  }
}
