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
const float LENS = 1.0 / (0.4920 + 0.2);

mat2 rot(float a) {
  float c = cos(a), s = sin(a);
  return mat2(c, -s, s, c);
}

float sdRoundBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

// Reduces to sdCircle when halfExt == vec2(radius); capsule for a pill.
float sdPill(vec2 p, vec2 halfExt, float radius) {
  return sdRoundBox(p, halfExt, radius);
}

// Reference getDist(): pushes the refraction boundary inward by the distortion
// tweak. Returned distance is positive in the rim band, negative inside.
float getDistAt(vec2 p, vec2 halfExt, float radius, float fall) {
  float sd = sdPill(p, halfExt, radius);
  float f = max(fall, 1e-4);
  float tweak = mix(0.02 / f, 0.1 / f, uDistort * sd);
  return sd + max(tweak, 0.0);
}

float sampleChannel(vec2 cssPos, int channel) {
  if (
    cssPos.x < 0.0 || cssPos.x > uLayerSize.x ||
    cssPos.y < 0.0 || cssPos.y > uLayerSize.y
  ) {
    return 0.8;
  }
  vec4 c = texture(uTexture, cssPos / uLayerSize);
  if (channel == 0) return c.r;
  if (channel == 1) return c.g;
  return c.b;
}

vec4 sampleBackdrop(vec2 cssPos) {
  vec2 uv = clamp(cssPos / uLayerSize, vec2(0.0), vec2(1.0));
  return texture(uTexture, uv);
}

float shadowAt(vec2 q, vec2 halfExt, float radius, float fall, mat2 rm) {
  vec2 shadowOffset = rm * (vec2(uShadowOffsetX, uShadowOffsetY) * LENS);
  vec2 shadowP = q + shadowOffset;
  float shadowDist = getDistAt(shadowP, halfExt, radius, fall);
  float shadow = 1.0 - smoothstep(-uShadowBlur, uShadowBlur, shadowDist);
  float attenuation = 1.0 - smoothstep(0.0, 1.0, length(q) / LENS);
  return clamp(shadow * uShadowIntensity * attenuation, 0.0, 1.0);
}

vec4 refrakt(
  float sdDist,
  vec2 q,
  vec4 bg,
  vec2 localCss,
  vec2 halfExt,
  float radius,
  float fall,
  float stPx,
  mat2 rm,
  float opWidth
) {
  float safeSd = abs(sdDist) < 1e-4 ? (sdDist < 0.0 ? -1e-4 : 1e-4) : sdDist;
  vec2 offset = q / safeSd;
  // Clamp the extreme blow-up at the zero crossing so the shader stays finite.
  float offLen = length(offset);
  if (offLen > 120.0) offset *= 120.0 / offLen;

  float disp = uDispersion * 0.01;
  vec2 offsetCss = transpose(rm) * offset;
  vec2 shiftCss = vec2(offsetCss.x, -offsetCss.y) * disp * LENS * stPx;

  float r = sampleChannel(localCss + shiftCss * 1.2, 0);
  float g = sampleChannel(localCss + shiftCss * 1.0, 1);
  float b = sampleChannel(localCss + shiftCss * 0.8, 2);

  vec2 avgP = q + offset * disp * LENS;
  float shadow = shadowAt(avgP, halfExt, radius, fall, rm);

  vec3 refr = vec3(r, g, b);
  refr = mix(refr, vec3(0.0), shadow);

  float op = smoothstep(0.0, opWidth, -sdDist);
  return vec4(mix(bg.rgb, refr, op), 1.0);
}

vec4 getEffect(
  vec2 p,
  vec4 bg,
  vec2 localCss,
  vec2 halfExt,
  float radius,
  float fall,
  float stPx,
  mat2 rm,
  float eps,
  float opWidth
) {
  vec2 sx = vec2(eps, 0.0);
  vec2 sy = vec2(0.0, eps);
  vec4 sum = vec4(0.0);
  sum += refrakt(getDistAt(p, halfExt, radius, fall), p, bg, localCss, halfExt, radius, fall, stPx, rm, opWidth);
  sum += refrakt(getDistAt(p + sx, halfExt, radius, fall), p + sx, bg, localCss, halfExt, radius, fall, stPx, rm, opWidth);
  sum += refrakt(getDistAt(p - sx, halfExt, radius, fall), p - sx, bg, localCss, halfExt, radius, fall, stPx, rm, opWidth);
  sum += refrakt(getDistAt(p + sy, halfExt, radius, fall), p + sy, bg, localCss, halfExt, radius, fall, stPx, rm, opWidth);
  sum += refrakt(getDistAt(p - sy, halfExt, radius, fall), p - sy, bg, localCss, halfExt, radius, fall, stPx, rm, opWidth);
  return sum * 0.2;
}

float highlightAt(vec2 p, vec2 halfExt, float radius, mat2 rm) {
  vec2 hp = p + rm * (vec2(uHighlightOffsetX, uHighlightOffsetY) * LENS);
  float sdBase = sdPill(hp, halfExt, radius);
  float inflate = radius * (uHighlightSize - 1.0);
  float highlightDist = sdBase - inflate;
  float highlight = 1.0 - smoothstep(-0.02, 0.02, highlightDist);

  // Reference center falloff (radial from the light center), stretched to the
  // pill's aspect so the glow fades at the capsule boundary in every direction.
  vec2 normalized = hp / halfExt;
  float centerDist = length(normalized) * radius;
  float centerFalloff = 1.0 - smoothstep(0.0, radius * uHighlightSize * 0.8, centerDist);
  highlight *= centerFalloff;

  float attenuation = 1.0 - smoothstep(0.0, 1.0, length(p) / LENS);
  return highlight * uHighlightIntensity * attenuation;
}

void main() {
  vec2 localCss = vec2(
    vTextureCoord.x * uLayerSize.x,
    (1.0 - vTextureCoord.y) * uLayerSize.y
  );
  vec2 rel = localCss - uPillCenter;
  // Reference st space is y-up; localCss is y-down.
  vec2 relUp = vec2(rel.x, -rel.y);

  vec2 halfCss = vec2(max(uPillSize.x * 0.5, 1.0), max(uPillSize.y * 0.5, 1.0));
  float radius = max(uRadius, 0.05);
  float minHalf = min(halfCss.x, halfCss.y);
  float stPx = max(minHalf / radius, 1.0);
  float cssPerNorm = 1.0 / stPx;
  mat2 rm = rot(-uRotSpeed * 2.0 * PI);

  vec2 p = rm * (relUp / stPx);
  vec2 halfExt = halfCss / stPx;
  float sdBase = sdPill(p, halfExt, radius);
  float fall = smoothstep(0.0, 0.8, max(radius + sdBase, 0.0) / LENS);

  vec4 bg = sampleBackdrop(localCss);
  float mainShadow = shadowAt(p, halfExt, radius, fall, rm);
  bg.rgb = mix(bg.rgb, vec3(0.0), mainShadow);

  // Scale the five-tap radius and opacity ramp to CSS pixels so the shader has
  // the same relative smoothness as the full-viewport reference at pill size.
  float eps = max(0.0005, 0.25 * cssPerNorm);
  float opWidth = max(0.0025, 1.0 * cssPerNorm);

  vec4 color = getEffect(p, bg, localCss, halfExt, radius, fall, stPx, rm, eps, opWidth);
  float highlight = highlightAt(p, halfExt, radius, rm);

  float exposure = 1.0 + highlight * 2.5;
  vec3 exposedColor = 1.0 - exp(-color.rgb * exposure);
  vec3 brightenedColor = color.rgb * (1.0 + highlight * 1.8);
  color.rgb = mix(exposedColor, brightenedColor, 0.3);

  vec3 warmTint = vec3(1.02, 1.01, 0.98);
  color.rgb *= mix(vec3(1.0), warmTint, highlight * 0.3);
  color.rgb = clamp(color.rgb, 0.0, 1.0);

  float aa = max(fwidth(sdBase), 1e-5);
  float lensCov = 1.0 - smoothstep(-aa, aa, sdBase);

  float outerShadow = shadowAt(p, halfExt, radius, fall, rm);
  float edgeDist = min(
    min(localCss.x, uLayerSize.x - localCss.x),
    min(localCss.y, uLayerSize.y - localCss.y)
  );
  float borderFade = smoothstep(0.0, 12.0, edgeDist);
  float shadowAlpha = clamp(outerShadow, 0.0, 1.0) * borderFade;

  float alpha = clamp(lensCov + shadowAlpha * (1.0 - lensCov), 0.0, 1.0);
  fragColor = vec4(color.rgb * lensCov, alpha);
}`;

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

  // Saturation/brightness lift on the frosted layer.
  ctx.fillStyle = dark ? "rgba(255,255,255,0.03)" : "rgba(255,255,255,0.05)";
  ctx.fillRect(0, 0, w, h);

  paintGlassTint(ctx, w, h, opts);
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
