<script lang="ts">
  import { onMount } from "svelte";

  let {
    cover = "",
    template = "glow",
    stage = false,
    reducedMotion = false,
  }: {
    cover?: string;
    template?: string;
    stage?: boolean;
    reducedMotion?: boolean;
  } = $props();

  const VERTEX = `#version 300 es
in vec2 position;
out vec2 uv;
void main() {
  uv = position * 0.5 + 0.5;
  gl_Position = vec4(position, 0.0, 1.0);
}`;

  const FRAGMENT = `#version 300 es
precision highp float;
in vec2 uv;
out vec4 color;
uniform sampler2D current;
uniform sampler2D previous;
uniform float blend;
uniform float time;
uniform vec2 aspect;

const float ZOOM = 1.35;

vec2 flow(vec2 p, float t) {
  vec2 wide = vec2(sin(p.y * 2.3 + t * 0.23), cos(p.x * 2.9 - t * 0.19));
  vec2 fine = vec2(sin((p.y + wide.x * 0.4) * 4.7 - t * 0.13), cos((p.x + wide.y * 0.4) * 4.1 + t * 0.16));
  return p + wide * 0.18 + fine * 0.06;
}

vec3 soft(sampler2D image, vec2 p) {
  const float r = 0.02;
  vec3 sum = texture(image, p).rgb * 0.36;
  sum += texture(image, p + vec2(r, r)).rgb * 0.16;
  sum += texture(image, p + vec2(-r, r)).rgb * 0.16;
  sum += texture(image, p + vec2(r, -r)).rgb * 0.16;
  sum += texture(image, p + vec2(-r, -r)).rgb * 0.16;
  return sum;
}

void main() {
  float angle = sin(time * 0.053) * 0.6;
  mat2 turn = mat2(cos(angle), -sin(angle), sin(angle), cos(angle));
  vec2 p = flow(turn * ((uv - 0.5) * aspect / ZOOM) + 0.5, time);
  vec3 c = mix(soft(previous, p), soft(current, p), blend);
  c = mix(vec3(dot(c, vec3(0.299, 0.587, 0.114))), c, 1.15);
  c *= min(1.0, 0.72 / max(dot(c, vec3(0.2126, 0.7152, 0.0722)), 0.001));
  float corner = smoothstep(0.3, 1.4, length((uv - 0.5) * 2.0));
  color = vec4(c * mix(1.0, 0.94, corner), 1.0);
}`;

  const TEXTURE_PX = 64;
  const FRAME_MS = 1000 / 15;
  const RENDER_SCALE = 0.5;
  const COVER_FADE_MS = 800;

  interface FlowRenderer {
    setCover(image: CanvasImageSource, fadeMs?: number): boolean;
    draw(timeMs: number): void;
    resize(width: number, height: number): void;
    dispose(): void;
  }

  function compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader | null {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    return gl.getShaderParameter(shader, gl.COMPILE_STATUS) ? shader : null;
  }

  function createTexture(gl: WebGL2RenderingContext): WebGLTexture | null {
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT);
    return texture;
  }

  function createFlowRenderer(canvas: HTMLCanvasElement): FlowRenderer | null {
    const gl = canvas.getContext("webgl2", { antialias: false, alpha: false, depth: false, powerPreference: "low-power" });
    if (!gl) return null;
    const vertex = compile(gl, gl.VERTEX_SHADER, VERTEX);
    const fragment = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT);
    const program = gl.createProgram();
    if (!vertex || !fragment || !program) return null;
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
    gl.useProgram(program);

    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const position = gl.getAttribLocation(program, "position");
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

    let current = createTexture(gl);
    let previous = createTexture(gl);
    gl.uniform1i(gl.getUniformLocation(program, "current"), 0);
    gl.uniform1i(gl.getUniformLocation(program, "previous"), 1);
    const timeAt = gl.getUniformLocation(program, "time");
    const aspectAt = gl.getUniformLocation(program, "aspect");
    const blendAt = gl.getUniformLocation(program, "blend");
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);

    const small = document.createElement("canvas");
    small.width = TEXTURE_PX;
    small.height = TEXTURE_PX;
    const smallContext = small.getContext("2d");
    const origin = performance.now();
    let hasCover = false;
    let fadeFrom = 0;
    let fadeMs = 0;

    return {
      setCover(image, fade = 0) {
        if (!smallContext) return false;
        [current, previous] = [previous, current];
        try {
          const bleed = TEXTURE_PX / 8;
          smallContext.filter = `blur(${TEXTURE_PX / 32}px)`;
          smallContext.drawImage(image, -bleed, -bleed, TEXTURE_PX + bleed * 2, TEXTURE_PX + bleed * 2);
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, current);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, small);
          gl.activeTexture(gl.TEXTURE1);
          gl.bindTexture(gl.TEXTURE_2D, previous);
          if (!hasCover) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, small);
        } catch {
          [current, previous] = [previous, current];
          return false;
        }
        fadeMs = hasCover ? fade : 0;
        fadeFrom = performance.now();
        hasCover = true;
        return true;
      },
      draw(timeMs) {
        const progress = fadeMs > 0 ? Math.min(1, Math.max(0, (timeMs - fadeFrom) / fadeMs)) : 1;
        gl.uniform1f(blendAt, progress * progress * (3 - 2 * progress));
        gl.uniform1f(timeAt, (timeMs - origin) / 1000);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      },
      resize(width, height) {
        canvas.width = Math.max(1, Math.round(width));
        canvas.height = Math.max(1, Math.round(height));
        gl.viewport(0, 0, canvas.width, canvas.height);
        const long = Math.max(canvas.width, canvas.height);
        gl.uniform2f(aspectAt, canvas.width / long, canvas.height / long);
      },
      dispose() {
        gl.deleteTexture(current);
        gl.deleteTexture(previous);
        gl.deleteBuffer(buffer);
        gl.deleteProgram(program);
        gl.deleteShader(vertex);
        gl.deleteShader(fragment);
      },
    };
  }

  let rootEl: HTMLDivElement | undefined = $state();
  let canvasEl: HTMLCanvasElement | undefined = $state();
  let renderer: FlowRenderer | null = null;
  let ready = $state(false);
  let canvasActive = $state(false);

  const paper = $derived(template === "paper" || template === "ink");
  const columns = $derived(template === "columns");
  const night = $derived(template === "ink" || template === "ridgeline" || template === "orbit");

  onMount(() => {
    if (stage) return;
    const canvas = canvasEl;
    if (!canvas) return;
    renderer = createFlowRenderer(canvas);
    if (!renderer) return;
    const size = () => {
      if (!renderer || !canvas) return;
      const scale = (globalThis.devicePixelRatio || 1) * RENDER_SCALE;
      renderer.resize(canvas.clientWidth * scale, canvas.clientHeight * scale);
      renderer.draw(performance.now());
    };
    size();
    ready = true;
    const observer = new ResizeObserver(size);
    observer.observe(canvas);
    let frame = 0;
    let last = -Infinity;
    const tick = (now: number) => {
      if (canvasActive && !reducedMotion && document.visibilityState === "visible" && now - last >= FRAME_MS - 2) {
        last = now;
        renderer?.draw(now);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      renderer?.dispose();
      renderer = null;
      ready = false;
    };
  });

  $effect(() => {
    void ready;
    const src = cover;
    const isStage = stage;
    if (!ready || !renderer || !src || isStage) {
      canvasActive = false;
      return;
    }
    let live = true;
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.src = src;
    image.decode().then(
      () => {
        if (!live || !renderer) return;
        canvasActive = renderer.setCover(image, COVER_FADE_MS);
        renderer.draw(performance.now());
      },
      () => {
        if (live) canvasActive = false;
      },
    );
    return () => {
      live = false;
    };
  });
</script>

<div
  bind:this={rootEl}
  class="nvb-root"
  data-stage={stage ? "" : undefined}
  data-template={template}
  data-paper={paper ? "" : undefined}
  data-night={night ? "" : undefined}
  data-webgl={canvasActive ? "" : undefined}
  aria-hidden="true"
>
  {#if !stage}
    <canvas bind:this={canvasEl} class="nvb-canvas" data-hidden={canvasActive ? undefined : ""}></canvas>
  {/if}
  <div class="nvb-fallback" data-hidden={canvasActive ? "" : undefined}>
    {#if cover}
      <div class="nvb-cover" style="background-image: url('{cover}')"></div>
    {/if}
    <div class="nvb-still"></div>
    {#if columns}
      <div class="nvb-columns" style="background-image: url('{cover}')"></div>
    {/if}
    {#if paper}
      <div class="nvb-paper"></div>
    {/if}
    {#if !reducedMotion}
      <div class="nvb-drift nvb-driftA"></div>
      <div class="nvb-drift nvb-driftB"></div>
    {/if}
  </div>
  <div class="nvb-shade"></div>
</div>

<style>
  .nvb-root {
    position: absolute;
    inset: 0;
    overflow: hidden;
    background: rgb(16, 19, 32);
    isolation: isolate;
  }

  .nvb-canvas,
  .nvb-fallback,
  .nvb-cover,
  .nvb-still,
  .nvb-columns,
  .nvb-paper,
  .nvb-shade,
  .nvb-drift {
    position: absolute;
    inset: 0;
  }

  .nvb-canvas {
    width: 100%;
    height: 100%;
  }

  .nvb-canvas[data-hidden],
  .nvb-fallback[data-hidden] {
    visibility: hidden;
  }

  .nvb-cover {
    inset: -12%;
    background-size: cover;
    background-position: center;
    filter: blur(64px) saturate(1.45);
    opacity: 0.75;
    transform: scale(1.08);
  }

  .nvb-still {
    background:
      radial-gradient(120% 90% at 20% 15%, rgba(90, 120, 200, 0.5) 0%, transparent 60%),
      radial-gradient(100% 80% at 85% 90%, rgba(30, 60, 130, 0.55) 0%, transparent 65%),
      rgb(16, 19, 32);
    opacity: 0.7;
  }

  .nvb-columns {
    background-size: cover;
    background-position: center;
    filter: blur(28px) saturate(1.6);
    opacity: 0.55;
    mask-image: repeating-linear-gradient(90deg, #000 0 12%, transparent 12% 18%);
    -webkit-mask-image: repeating-linear-gradient(90deg, #000 0 12%, transparent 12% 18%);
  }

  .nvb-paper {
    background:
      radial-gradient(120% 90% at 20% 15%, rgba(255, 252, 244, 0.9) 0%, transparent 60%),
      #f2ede1;
    opacity: 0.94;
  }

  .nvb-shade {
    background: rgba(0, 0, 0, 0.4);
  }

  .nvb-drift {
    width: 70%;
    height: 70%;
    inset: auto;
    border-radius: 50%;
    filter: blur(80px);
    opacity: 0.35;
    animation: nvb-drift-a 38s ease-in-out infinite alternate;
  }

  .nvb-driftA {
    top: -18%;
    left: -12%;
    background: radial-gradient(circle, rgba(120, 150, 230, 0.55), transparent 65%);
  }

  .nvb-driftB {
    right: -16%;
    bottom: -22%;
    background: radial-gradient(circle, rgba(60, 90, 170, 0.5), transparent 65%);
    animation-duration: 52s;
    animation-direction: alternate-reverse;
  }

  @keyframes nvb-drift-a {
    from {
      transform: translate3d(0, 0, 0) scale(1);
    }
    to {
      transform: translate3d(6%, 8%, 0) scale(1.12);
    }
  }

  .nvb-root[data-stage] .nvb-shade {
    background: rgba(0, 0, 0, 0.34);
  }

  .nvb-root[data-night] .nvb-cover {
    filter: blur(80px) saturate(0.6) brightness(0.5);
    opacity: 0.5;
  }

  .nvb-root[data-night] .nvb-still {
    opacity: 0.9;
    background:
      radial-gradient(120% 90% at 30% 20%, rgba(50, 60, 90, 0.35) 0%, transparent 60%),
      rgb(6, 8, 14);
  }

  .nvb-root[data-paper] .nvb-shade {
    background: rgba(255, 255, 255, 0.08);
  }

  @media (prefers-reduced-motion: reduce) {
    .nvb-drift {
      animation: none;
    }
  }
</style>
