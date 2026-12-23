// WebGL2 liquid-glass lens, ported from the reference implementation
// (Muggleee/liquid-glass-vue): the same fragment shader algorithm — SDF shape,
// radial edge refraction, per-channel chromatic dispersion, SDF shadow,
// highlight/exposure blend, warm tint and mask alpha — with the circular lens
// SDF replaced by the rounded-pill SDF so it matches the dock selection pill.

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

uniform sampler2D uTexture;
uniform sampler2D uMaskTexture;
uniform vec2 uMousePos;
uniform vec2 uTMousePos;
uniform vec2 uResolution;
uniform vec2 uTextureResolution;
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

out vec4 fragColor;

const float PI = 3.14159265359;
const float LENS = 1.0 / (0.4920 + 0.2);

mat2 rot(float a) {
  float c = cos(a), s = sin(a);
  return mat2(c, -s, s, c);
}

vec2 getAspectCorrectedUV(vec2 uv, out bool isOutOfBounds) {
  float textureAspect = uTextureResolution.x / uTextureResolution.y;
  float screenAspect = uResolution.x / uResolution.y;
  vec2 scale = vec2(1.0);
  if (textureAspect > screenAspect) {
    scale.y = textureAspect / screenAspect;
  } else {
    scale.x = screenAspect / textureAspect;
  }
  vec2 correctedUV = (uv - 0.5) * scale + 0.5;
  isOutOfBounds = correctedUV.x < 0.0 || correctedUV.x > 1.0 || correctedUV.y < 0.0 || correctedUV.y > 1.0;
  return correctedUV;
}

float sdRoundBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

// Lens-space half extents of the pill, using the reference viewport scale.
vec2 pillExtents() {
  float aspect = uResolution.x / uResolution.y;
  return vec2(aspect, 1.0) * 0.5 * LENS;
}

float shapeDist(vec2 p, float inflate) {
  vec2 b = pillExtents();
  float r = min(b.x, b.y);
  return sdRoundBox(p, b + inflate, r + inflate);
}

float getDist(vec2 uv) {
  float sd = shapeDist(uv, 0.0);
  vec2 asp = vec2(uResolution.x / uResolution.y, 1.0);
  vec2 mp = uTMousePos * asp;
  float md = length(vTextureCoord * asp - mp);
  float fall = smoothstep(0.0, 0.8, md);
  float tweak = mix(0.02 / fall, 0.1 / fall, uDistort * sd);
  tweak = min(-tweak, 0.0);
  return sd - tweak;
}

float getShadow(vec2 uv, vec2 lightPos) {
  vec2 shadowOffset = vec2(uShadowOffsetX, uShadowOffsetY);
  vec2 shadowPos = uv - lightPos + shadowOffset;
  vec2 asp = vec2(uResolution.x / uResolution.y, 1.0);
  vec2 st = shadowPos * asp;
  st *= 1.0 / (0.4920 + 0.2);
  st = rot(-uRotSpeed * 2.0 * PI) * st;
  float shadowDist = getDist(st);
  float shadow = 1.0 - smoothstep(-uShadowBlur, uShadowBlur, shadowDist);
  float distanceFromLight = length(uv - lightPos);
  float attenuation = 1.0 - smoothstep(0.0, 1.0, distanceFromLight);
  return shadow * uShadowIntensity * attenuation;
}

float getHighlight(vec2 uv, vec2 lightPos) {
  vec2 highlightOffset = vec2(uHighlightOffsetX, uHighlightOffsetY);
  vec2 highlightPos = uv - lightPos + highlightOffset;
  vec2 asp = vec2(uResolution.x / uResolution.y, 1.0);
  vec2 st = highlightPos * asp;
  st *= 1.0 / (0.4920 + 0.2);
  st = rot(-uRotSpeed * 2.0 * PI) * st;
  float inflate = uRadius * (uHighlightSize - 1.0);
  float highlightDist = shapeDist(st, inflate);
  float highlight = 1.0 - smoothstep(-0.02, 0.02, highlightDist);
  float centerDist = length(st);
  float centerFalloff = 1.0 - smoothstep(0.0, uRadius * uHighlightSize * 0.8, centerDist);
  highlight *= centerFalloff;
  float distanceFromLight = length(uv - lightPos);
  float attenuation = 1.0 - smoothstep(0.0, 1.0, distanceFromLight);
  return highlight * uHighlightIntensity * attenuation;
}

vec4 refrakt(float sd, vec2 st, vec4 bg, vec2 originalUV) {
  vec2 offset = mix(vec2(0), normalize(st) / sd, length(st));
  float disp = uDispersion * 0.01;
  vec2 redOffset = offset * disp * 1.2;
  vec2 greenOffset = offset * disp * 1.0;
  vec2 blueOffset = offset * disp * 0.8;
  bool isOutOfBoundsR, isOutOfBoundsG, isOutOfBoundsB;
  vec2 redUV = originalUV + redOffset;
  vec2 greenUV = originalUV + greenOffset;
  vec2 blueUV = originalUV + blueOffset;
  vec2 aspectCorrectedRedUV = getAspectCorrectedUV(redUV, isOutOfBoundsR);
  vec2 aspectCorrectedGreenUV = getAspectCorrectedUV(greenUV, isOutOfBoundsG);
  vec2 aspectCorrectedBlueUV = getAspectCorrectedUV(blueUV, isOutOfBoundsB);
  float r, g, b;
  if (isOutOfBoundsR) { r = 0.8; } else { r = texture(uTexture, aspectCorrectedRedUV).r; }
  if (isOutOfBoundsG) { g = 0.8; } else { g = texture(uTexture, aspectCorrectedGreenUV).g; }
  if (isOutOfBoundsB) { b = 0.8; } else { b = texture(uTexture, aspectCorrectedBlueUV).b; }
  vec2 avgUV = originalUV + offset * disp;
  float shadow = getShadow(avgUV, uMousePos);
  vec4 refractedColor = vec4(r, g, b, 1.0);
  refractedColor.rgb = mix(refractedColor.rgb, vec3(0.0), shadow);
  float op = smoothstep(0.0, 0.0025, -sd);
  return mix(bg, refractedColor, op);
}

vec4 getEffect(vec2 st, vec4 bg, vec2 originalUV) {
  float eps = 0.0005;
  vec4 sum = vec4(0.0);
  sum += refrakt(getDist(st), st, bg, originalUV);
  sum += refrakt(getDist(st + vec2(eps, 0.0)), st + vec2(eps, 0.0), bg, originalUV);
  sum += refrakt(getDist(st - vec2(eps, 0.0)), st - vec2(eps, 0.0), bg, originalUV);
  sum += refrakt(getDist(st + vec2(0.0, eps)), st + vec2(0.0, eps), bg, originalUV);
  sum += refrakt(getDist(st - vec2(0.0, eps)), st - vec2(0.0, eps), bg, originalUV);
  return sum * 0.2;
}

void main() {
  vec2 uv = vTextureCoord;
  bool isOutOfBounds;
  vec2 aspectCorrectedUV = getAspectCorrectedUV(uv, isOutOfBounds);
  vec4 bg;
  if (isOutOfBounds) {
    bg = vec4(0.8, 0.8, 0.8, 1.0);
  } else {
    bg = texture(uTexture, aspectCorrectedUV);
  }

  float shadow = getShadow(uv, uMousePos);
  bg.rgb = mix(bg.rgb, vec3(0.0), shadow);

  vec2 asp = vec2(uResolution.x / uResolution.y, 1.0);
  vec2 st = uv - uMousePos;
  st *= asp;
  st *= 1.0 / (0.4920 + 0.2);
  st = rot(-uRotSpeed * 2.0 * PI) * st;

  vec4 color = getEffect(st, bg, uv);
  float highlight = getHighlight(uv, uMousePos);

  float exposure = 1.0 + highlight * 2.5;
  vec3 exposedColor = 1.0 - exp(-color.rgb * exposure);
  vec3 brightenedColor = color.rgb * (1.0 + highlight * 1.8);
  color.rgb = mix(exposedColor, brightenedColor, 0.3);

  vec3 warmTint = vec3(1.02, 1.01, 0.98);
  color.rgb *= mix(vec3(1.0), warmTint, highlight * 0.3);

  vec4 m = texture(uMaskTexture, uv);
  fragColor = color * (m.a * m.a);
}`;

const UNIFORM_NAMES = [
  "uTexture",
  "uMaskTexture",
  "uMousePos",
  "uTMousePos",
  "uResolution",
  "uTextureResolution",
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
    gl.deleteProgram(program);
    return null;
  }
  return program;
}

function createTexture(gl: WebGL2RenderingContext, unit: number, source: TexImageSource): WebGLTexture | null {
  const texture = gl.createTexture();
  if (!texture) return null;
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  return texture;
}

function updateTexture(gl: WebGL2RenderingContext, texture: WebGLTexture, unit: number, source: TexImageSource): void {
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
}

export class LiquidGlassRenderer {
  private canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext;
  private program: WebGLProgram;
  private vao: WebGLVertexArrayObject | null;
  private buffer: WebGLBuffer | null;
  private uniforms: Record<UniformName, WebGLUniformLocation | null>;
  private texture: WebGLTexture | null = null;
  private maskTexture: WebGLTexture | null = null;
  private maskCanvas: HTMLCanvasElement | null = null;
  private params: LiquidGlassParams;
  private cssW = 0;
  private cssH = 0;
  private dpr = 1;
  private destroyed = false;
  private pointerTarget = { x: 0.5, y: 0.5 };
  private pointer = { x: 0.5, y: 0.5 };
  private pointerRaf = 0;
  private backdropDirty = false;
  private backdropSource: TexImageSource | null = null;
  private backdropW = 0;
  private backdropH = 0;

  constructor(canvas: HTMLCanvasElement, params: Partial<LiquidGlassParams> = {}) {
    this.canvas = canvas;
    this.params = { ...LIQUID_GLASS_DEFAULTS, ...params };
    const gl = canvas.getContext("webgl2", {
      alpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: true,
      preserveDrawingBuffer: false,
    });
    if (!gl) throw new Error("WebGL2 unavailable");
    this.gl = gl;
    const program = createProgram(gl, VERTEX_SHADER, FRAGMENT_SHADER);
    if (!program) throw new Error("Liquid glass shader failed to link");
    this.program = program;
    gl.useProgram(program);

    const uniforms = {} as Record<UniformName, WebGLUniformLocation | null>;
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
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    this.buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, quad, gl.STATIC_DRAW);
    const posLoc = gl.getAttribLocation(program, "aVertexPosition");
    const uvLoc = gl.getAttribLocation(program, "aTextureCoord");
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 3, gl.FLOAT, false, 5 * 4, 0);
    gl.enableVertexAttribArray(uvLoc);
    gl.vertexAttribPointer(uvLoc, 2, gl.FLOAT, false, 5 * 4, 3 * 4);
    gl.bindVertexArray(null);

    gl.uniform1i(uniforms.uTexture, 0);
    gl.uniform1i(uniforms.uMaskTexture, 1);
    gl.uniform2fv(uniforms.uMousePos, [0.5, 0.5]);
    gl.uniform2fv(uniforms.uTMousePos, [0.5, 0.5]);
    gl.uniform1f(uniforms.uRadius, this.params.radius);
    gl.uniform1f(uniforms.uRotSpeed, this.params.rotSpeed);
    this.applyParams();
    canvas.addEventListener("webglcontextlost", this.onContextLost);
    canvas.addEventListener("webglcontextrestored", this.onContextRestored);
  }

  private onContextLost = (event: Event) => {
    event.preventDefault();
  };

  private onContextRestored = () => {
    this.backdropDirty = true;
  };

  private applyParams(): void {
    const gl = this.gl;
    const u = this.uniforms;
    const p = this.params;
    gl.uniform1f(u.uRadius, p.radius);
    gl.uniform1f(u.uRotSpeed, p.rotSpeed);
    gl.uniform1f(u.uDistort, p.distort);
    gl.uniform1f(u.uDispersion, p.dispersion);
    gl.uniform1f(u.uShadowIntensity, p.shadowIntensity);
    gl.uniform1f(u.uShadowOffsetX, p.shadowOffsetX);
    gl.uniform1f(u.uShadowOffsetY, p.shadowOffsetY);
    gl.uniform1f(u.uShadowBlur, p.shadowBlur);
    gl.uniform1f(u.uHighlightIntensity, p.highlightIntensity);
    gl.uniform1f(u.uHighlightSize, p.highlightSize);
    gl.uniform1f(u.uHighlightOffsetX, p.highlightOffsetX);
    gl.uniform1f(u.uHighlightOffsetY, p.highlightOffsetY);
  }

  setParams(params: Partial<LiquidGlassParams>): void {
    this.params = { ...this.params, ...params };
    this.gl.useProgram(this.program);
    this.applyParams();
    this.render();
  }

  resize(cssW: number, cssH: number): void {
    if (this.destroyed) return;
    const w = Math.max(2, Math.round(cssW));
    const h = Math.max(2, Math.round(cssH));
    if (w === this.cssW && h === this.cssH) return;
    this.cssW = w;
    this.cssH = h;
    this.dpr = Math.min(typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1, 2);
    const pw = Math.max(2, Math.round(w * this.dpr));
    const ph = Math.max(2, Math.round(h * this.dpr));
    this.canvas.width = pw;
    this.canvas.height = ph;
    const gl = this.gl;
    gl.viewport(0, 0, pw, ph);

    const mask = document.createElement("canvas");
    mask.width = pw;
    mask.height = ph;
    const ctx = mask.getContext("2d");
    if (ctx) {
      ctx.clearRect(0, 0, pw, ph);
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.roundRect(0, 0, pw, ph, ph / 2);
      ctx.fill();
      if (this.maskTexture) gl.deleteTexture(this.maskTexture);
      this.maskCanvas = mask;
      this.maskTexture = createTexture(gl, 1, mask);
    }
    // The texture is regenerated at the new aspect by the caller; keep a
    // neutral placeholder so the shader never samples an unbound texture.
    if (!this.backdropSource) {
      const fallback = document.createElement("canvas");
      fallback.width = pw;
      fallback.height = ph;
      const fctx = fallback.getContext("2d");
      if (fctx) {
        fctx.fillStyle = "#0a0a0a";
        fctx.fillRect(0, 0, pw, ph);
      }
      this.setBackdrop(fallback);
      return;
    }
    this.render();
  }

  setBackdrop(source: TexImageSource): void {
    if (this.destroyed) return;
    const gl = this.gl;
    const w = (source as { width?: number }).width || this.canvas.width;
    const h = (source as { height?: number }).height || this.canvas.height;
    this.backdropW = w;
    this.backdropH = h;
    this.backdropSource = source;
    if (!this.texture) {
      this.texture = createTexture(gl, 0, source);
    } else {
      updateTexture(gl, this.texture, 0, source);
    }
    this.backdropDirty = true;
    this.render();
  }

  setPointerClient(clientX: number, clientY: number): void {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const x = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    const y = Math.min(1, Math.max(0, 1 - (clientY - rect.top) / rect.height));
    this.pointerTarget.x = x;
    this.pointerTarget.y = y;
    if (!this.pointerRaf) {
      this.pointerRaf = requestAnimationFrame(this.stepPointer);
    }
  }

  private stepPointer = () => {
    this.pointerRaf = 0;
    if (this.destroyed) return;
    const smooth = 0.05;
    this.pointer.x += (this.pointerTarget.x - this.pointer.x) * smooth;
    this.pointer.y += (this.pointerTarget.y - this.pointer.y) * smooth;
    this.render();
    const dx = Math.abs(this.pointerTarget.x - this.pointer.x);
    const dy = Math.abs(this.pointerTarget.y - this.pointer.y);
    if (dx > 0.0005 || dy > 0.0005) {
      this.pointerRaf = requestAnimationFrame(this.stepPointer);
    }
  };

  render(): void {
    if (this.destroyed) return;
    const gl = this.gl;
    if (!this.texture || !this.maskTexture) return;
    if (!this.cssW || !this.cssH) return;
    const pw = this.canvas.width;
    const ph = this.canvas.height;
    if (pw < 2 || ph < 2) return;
    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);
    gl.viewport(0, 0, pw, ph);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform2fv(this.uniforms.uResolution, [pw, ph]);
    gl.uniform2fv(this.uniforms.uTextureResolution, [this.backdropW || pw, this.backdropH || ph]);
    gl.uniform2fv(this.uniforms.uMousePos, [0.5, 0.5]);
    gl.uniform2fv(this.uniforms.uTMousePos, [this.pointer.x, this.pointer.y]);
    gl.uniform1f(this.uniforms.uRadius, this.params.radius);
    gl.uniform1f(this.uniforms.uRotSpeed, this.params.rotSpeed);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.maskTexture);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindVertexArray(null);
    this.backdropDirty = false;
  }

  get isDestroyed(): boolean {
    return this.destroyed;
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.pointerRaf) cancelAnimationFrame(this.pointerRaf);
    this.canvas.removeEventListener("webglcontextlost", this.onContextLost);
    this.canvas.removeEventListener("webglcontextrestored", this.onContextRestored);
    const gl = this.gl;
    if (this.texture) gl.deleteTexture(this.texture);
    if (this.maskTexture) gl.deleteTexture(this.maskTexture);
    if (this.buffer) gl.deleteBuffer(this.buffer);
    if (this.vao) gl.deleteVertexArray(this.vao);
    gl.deleteProgram(this.program);
  }
}

export interface DockBackdropOptions {
  width: number;
  height: number;
  theme: string;
  themeMode: string;
  accent?: string;
  artwork?: string | null;
  onUpdate?: () => void;
}

function drawCover(
  ctx: CanvasRenderingContext2D,
  image: CanvasImageSource,
  iw: number,
  ih: number,
  w: number,
  h: number,
): void {
  if (iw <= 0 || ih <= 0) return;
  const scale = Math.max(w / iw, h / ih);
  const dw = iw * scale;
  const dh = ih * scale;
  ctx.drawImage(image, (w - dw) / 2, (h - dh) / 2, dw, dh);
}

// Build the backdrop texture sampled by the shader: the app's surface colour
// and accent glow behind the pill, plus the current artwork ambient if there
// is one, blurred and dimmed the way the app paints its own backgrounds.
export function buildDockBackdrop(options: DockBackdropOptions): HTMLCanvasElement {
  const w = Math.max(2, Math.round(options.width));
  const h = Math.max(2, Math.round(options.height));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  const dark = options.themeMode === "dark";
  ctx.fillStyle = dark ? "#141418" : "#eeedea";
  ctx.fillRect(0, 0, w, h);

  const accent = options.accent || (dark ? "#e8e8e2" : "#141414");
  const glow = ctx.createRadialGradient(w * 0.2, h * 0.05, 0, w * 0.2, h * 0.05, w * 0.8);
  glow.addColorStop(0, hexToRgba(accent, dark ? 0.42 : 0.26));
  glow.addColorStop(0.5, hexToRgba(accent, dark ? 0.13 : 0.07));
  glow.addColorStop(1, hexToRgba(accent, 0));
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);

  const cool = ctx.createRadialGradient(w * 0.08, h * 1.15, 0, w * 0.08, h * 1.15, w * 0.55);
  cool.addColorStop(0, dark ? "rgba(88, 128, 206, 0.42)" : "rgba(120, 160, 220, 0.3)");
  cool.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = cool;
  ctx.fillRect(0, 0, w, h);

  const warm = ctx.createRadialGradient(w * 0.92, h * 1.1, 0, w * 0.92, h * 1.1, w * 0.5);
  warm.addColorStop(0, dark ? "rgba(214, 128, 72, 0.34)" : "rgba(236, 170, 110, 0.3)");
  warm.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = warm;
  ctx.fillRect(0, 0, w, h);

  const sheen = ctx.createLinearGradient(0, 0, 0, h);
  sheen.addColorStop(0, dark ? "rgba(255, 255, 255, 0.1)" : "rgba(255, 255, 255, 0.32)");
  sheen.addColorStop(0.45, "rgba(255, 255, 255, 0)");
  sheen.addColorStop(1, dark ? "rgba(0, 0, 0, 0.2)" : "rgba(80, 70, 60, 0.12)");
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, w, h);

  canvas.dataset.ready = "base";
  if (options.artwork) {
    const src = options.artwork;
    const img = new Image();
    if (/^https?:\/\//i.test(src)) img.crossOrigin = "anonymous";
    img.decoding = "async";
    img.onload = () => {
      try {
        // Blur by down/upsampling into a scratch canvas; ctx.filter is not
        // available in every WebView, this works everywhere.
        const small = document.createElement("canvas");
        const sw = 24;
        const sh = Math.max(2, Math.round((sw * h) / w));
        small.width = sw;
        small.height = sh;
        const sctx = small.getContext("2d");
        if (!sctx) return;
        drawCover(sctx, img, img.naturalWidth, img.naturalHeight, sw, sh);
        ctx.save();
        ctx.globalAlpha = dark ? 0.62 : 0.5;
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(small, -w * 0.06, -h * 0.06, w * 1.12, h * 1.12);
        ctx.restore();
        const tint = ctx.createLinearGradient(0, 0, 0, h);
        tint.addColorStop(0, dark ? "rgba(8, 8, 10, 0.28)" : "rgba(250, 250, 248, 0.34)");
        tint.addColorStop(1, dark ? "rgba(8, 8, 10, 0.58)" : "rgba(250, 250, 248, 0.6)");
        ctx.fillStyle = tint;
        ctx.fillRect(0, 0, w, h);
        canvas.dataset.ready = "art";
        options.onUpdate?.();
      } catch {
        // Keep the base gradient when the artwork cannot be decoded.
      }
    };
    img.src = src;
  }
  return canvas;
}

function hexToRgba(color: string, alpha: number): string {
  const value = color.trim();
  const short = /^#([0-9a-f]{3})$/i.exec(value);
  const full = /^#([0-9a-f]{6})$/i.exec(value);
  let r = 255;
  let g = 255;
  let b = 255;
  if (short) {
    r = parseInt(short[1][0] + short[1][0], 16);
    g = parseInt(short[1][1] + short[1][1], 16);
    b = parseInt(short[1][2] + short[1][2], 16);
  } else if (full) {
    r = parseInt(full[1].slice(0, 2), 16);
    g = parseInt(full[1].slice(2, 4), 16);
    b = parseInt(full[1].slice(4, 6), 16);
  } else if (/^rgba?\(/i.test(value)) {
    const parts = value.slice(value.indexOf("(") + 1, value.lastIndexOf(")")).split(/[,\s/]+/).map((p) => parseFloat(p));
    if (parts.length >= 3) {
      r = parts[0] || 0;
      g = parts[1] || 0;
      b = parts[2] || 0;
    }
  }
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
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
