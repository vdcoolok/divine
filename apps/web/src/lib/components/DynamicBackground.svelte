<script lang="ts">
  import { untrack } from "svelte";
  import Kawarp from "@kawarp/core";
  import { proxyImageUrl } from "../api.ts";
  import { releaseWebglContext } from "../liquidGlass.ts";
  import {
    FALLBACK_PALETTE,
    buildPalette,
    extractPaletteFromImage,
    parseTintColor,
    rememberImagePalette,
    type BackgroundPalette,
  } from "../backgroundPalette.ts";

  let {
    src = null,
    tint = null,
    active = true,
    visible = true,
    reducedMotion = false,
  }: {
    src?: string | null;
    tint?: string | null;
    active?: boolean;
    visible?: boolean;
    reducedMotion?: boolean;
  } = $props();

  const TRANSITION_MS = 900;
  const IMAGE_LOAD_TIMEOUT_MS = 6000;

  let hostEl: HTMLDivElement | undefined = $state();
  let canvasEl: HTMLCanvasElement | undefined = $state();
  let canvasReady = $state(false);
  let glFailed = $state(false);
  let engineTick = $state(0);
  let canvasKey = $state(0);
  let glRetries = 0;
  let pageVisible = $state(typeof document === "undefined" ? true : !document.hidden);

  let paletteA = $state<BackgroundPalette>(FALLBACK_PALETTE);
  let paletteB = $state<BackgroundPalette>(FALLBACK_PALETTE);
  let activePaletteLayer = $state<0 | 1>(0);

  let imgLayers = $state<{ src: string | null; visible: boolean }[]>([
    { src: null, visible: false },
    { src: null, visible: false },
  ]);
  let activeImgLayer = 0;
  let currentImgSrc: string | null = null;

  let kawarp: Kawarp | null = null;
  let appliedSrc = "";
  let loadSeq = 0;
  let pausedRaf = 0;
  let pausedUntil = 0;
  let activePaletteKey = FALLBACK_PALETTE.key;

  const proxiedImages = new Map<string, string>();
  const paletteCache = new Map<string, BackgroundPalette | null>();

  const KAWARP_OPTIONS = {
    warpIntensity: 1,
    blurPasses: 8,
    animationSpeed: 0.1,
    saturation: 1.25,
    dithering: 0.008,
    transitionDuration: TRANSITION_MS,
    tintIntensity: 0,
    scale: 1,
  };

  function rememberProxy(image: string, url: string) {
    proxiedImages.set(image, url);
    if (proxiedImages.size > 48) {
      const oldest = proxiedImages.keys().next().value as string | undefined;
      if (oldest) proxiedImages.delete(oldest);
    }
  }

  interface DecodedImage {
    source: TexImageSource;
    close: () => void;
  }

  function abortError() {
    return new DOMException("Image load aborted", "AbortError");
  }

  function loadHtmlImage(url: string, signal: AbortSignal): Promise<DecodedImage> {
    return new Promise((resolve, reject) => {
      if (signal.aborted) {
        reject(abortError());
        return;
      }
      const img = new Image();
      if (/^https?:\/\//i.test(url)) img.crossOrigin = "anonymous";
      img.decoding = "async";
      const cleanup = () => {
        img.onload = null;
        img.onerror = null;
        signal.removeEventListener("abort", onAbort);
      };
      const onAbort = () => {
        cleanup();
        img.src = "";
        reject(abortError());
      };
      img.onload = () => {
        cleanup();
        if (signal.aborted) {
          reject(abortError());
          return;
        }
        resolve({ source: img, close: () => {} });
      };
      img.onerror = () => {
        cleanup();
        reject(new Error(`Failed to load image: ${url}`));
      };
      signal.addEventListener("abort", onAbort, { once: true });
      img.src = url;
    });
  }

  async function decodeImage(url: string, signal: AbortSignal): Promise<DecodedImage> {
    try {
      const res = await fetch(url, { signal, mode: "cors" });
      if (!res.ok) throw new Error(`Image HTTP ${res.status}`);
      const blob = await res.blob();
      if (signal.aborted) throw abortError();
      if (typeof createImageBitmap === "function") {
        const bitmap = await createImageBitmap(blob);
        if (signal.aborted) {
          bitmap.close();
          throw abortError();
        }
        return { source: bitmap, close: () => bitmap.close() };
      }
    } catch (err) {
      if (signal.aborted) throw err;
    }
    return loadHtmlImage(url, signal);
  }

  async function loadCurrentImage(image: string, signal: AbortSignal): Promise<DecodedImage> {
    const cached = proxiedImages.get(image);
    if (cached) {
      try {
        return await decodeImage(cached, signal);
      } catch (err) {
        if (signal.aborted) throw err;
        proxiedImages.delete(image);
      }
    }
    if (/^https?:\/\//i.test(image)) {
      try {
        const proxied = await proxyImageUrl(image);
        if (signal.aborted) throw abortError();
        if (proxied) {
          rememberProxy(image, proxied);
          try {
            return await decodeImage(proxied, signal);
          } catch (err) {
            if (signal.aborted) throw err;
            proxiedImages.delete(image);
          }
        }
      } catch (err) {
        if (signal.aborted) throw err;
      }
    }
    return decodeImage(image, signal);
  }

  function imageSize(source: TexImageSource): { width: number; height: number } {
    const candidate = source as {
      naturalWidth?: number;
      naturalHeight?: number;
      width?: number;
      height?: number;
    };
    const width = candidate.naturalWidth || candidate.width || 0;
    const height = candidate.naturalHeight || candidate.height || 0;
    return { width, height };
  }

  function paletteStyle(palette: BackgroundPalette): string {
    return `--c1:${palette.primary};--c2:${palette.secondary};--c3:${palette.tertiary};--base:${palette.base};`;
  }

  function applyPalette(next: BackgroundPalette) {
    untrack(() => {
      if (next.key === activePaletteKey) return;
      activePaletteKey = next.key;
      const nextLayer: 0 | 1 = activePaletteLayer === 0 ? 1 : 0;
      if (nextLayer === 0) paletteA = next;
      else paletteB = next;
      activePaletteLayer = nextLayer;
    });
  }

  function setFallbackImage(next: string | null) {
    if (next === currentImgSrc) return;
    currentImgSrc = next;
    untrack(() => {
      const oldLayer = activeImgLayer;
      if (imgLayers[oldLayer]?.src) imgLayers[oldLayer].visible = false;
      if (!next) {
        for (const layer of imgLayers) layer.visible = false;
        return;
      }
      const nextLayer = oldLayer === 0 ? 1 : 0;
      imgLayers[nextLayer].src = next;
      imgLayers[nextLayer].visible = false;
    });
  }

  function onFallbackLoad(index: number) {
    const layer = imgLayers[index];
    if (!layer || !layer.src || layer.src !== currentImgSrc) return;
    layer.visible = true;
    const other = index === 0 ? 1 : 0;
    if (imgLayers[other]) imgLayers[other].visible = false;
    activeImgLayer = index;
  }

  function onFallbackError(index: number) {
    const layer = imgLayers[index];
    if (!layer || layer.src !== currentImgSrc) return;
    layer.visible = false;
    layer.src = null;
  }

  function stopPausedRaf() {
    if (pausedRaf) {
      cancelAnimationFrame(pausedRaf);
      pausedRaf = 0;
    }
  }

  function renderPausedFrame(kw: Kawarp | null = kawarp) {
    if (!kw) return;
    try {
      kw.renderFrame((performance.now() / 1000) * 0.1);
    } catch {}
  }

  function kickPaused(kw: Kawarp) {
    if (kawarp !== kw) return;
    const onScreen = visible && pageVisible && !reducedMotion;
    if (!onScreen || !canvasReady || glFailed) {
      stopPausedRaf();
      return;
    }
    if (active) {
      stopPausedRaf();
      return;
    }
    renderPausedFrame(kw);
    if (performance.now() >= pausedUntil) {
      stopPausedRaf();
      return;
    }
    stopPausedRaf();
    const step = () => {
      pausedRaf = 0;
      if (kawarp !== kw) return;
      const stillOnScreen = visible && pageVisible && !reducedMotion;
      if (!stillOnScreen || !canvasReady || glFailed) return;
      if (active) return;
      renderPausedFrame(kw);
      if (performance.now() < pausedUntil) {
        pausedRaf = requestAnimationFrame(step);
      }
    };
    pausedRaf = requestAnimationFrame(step);
  }

  function clearKawarpImage(kw: Kawarp) {
    try {
      kw.loadGradient([FALLBACK_PALETTE.base, FALLBACK_PALETTE.secondary]);
    } catch {}
  }

  function sizeCanvas() {
    if (!canvasEl || !hostEl) return;
    const rect = hostEl.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return;
    const dpr = Math.min(typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1, 1.5);
    const scale = 0.75 * dpr;
    const width = Math.max(1, Math.round(rect.width * scale));
    const height = Math.max(1, Math.round(rect.height * scale));
    if (canvasEl.width !== width || canvasEl.height !== height) {
      canvasEl.width = width;
      canvasEl.height = height;
      kawarp?.resize();
    }
    if (kawarp && canvasReady && !glFailed && visible && pageVisible && !reducedMotion && !active) {
      renderPausedFrame(kawarp);
    }
  }

  $effect(() => {
    const onVisibility = () => {
      pageVisible = !document.hidden;
    };
    onVisibility();
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  });

  $effect(() => {
    const canvas = canvasEl;
    const host = hostEl;
    const still = reducedMotion;
    if (!canvas || !host || still) {
      canvasReady = false;
      return;
    }
    sizeCanvas();
    let kw: Kawarp;
    try {
      kw = new Kawarp(canvas, { ...KAWARP_OPTIONS });
    } catch {
      releaseWebglContext(canvas);
      glFailed = true;
      canvasReady = false;
      return;
    }
    kawarp = kw;
    appliedSrc = "";
    glFailed = false;
    stopPausedRaf();
    untrack(() => {
      engineTick += 1;
    });

    let recreateTimer: ReturnType<typeof setTimeout> | null = null;
    const clearRecreate = () => {
      if (recreateTimer !== null) {
        clearTimeout(recreateTimer);
        recreateTimer = null;
      }
    };
    const recreateCanvas = (delay: number) => {
      if (recreateTimer !== null) return;
      recreateTimer = setTimeout(() => {
        recreateTimer = null;
        if (kawarp !== kw) return;
        // A lost context cannot be reused; mount a fresh canvas instead.
        untrack(() => {
          canvasKey += 1;
        });
      }, delay);
    };

    const onContextLost = (event: Event) => {
      event.preventDefault();
      if (kawarp !== kw) return;
      stopPausedRaf();
      try {
        kw.stop();
      } catch {}
      canvasReady = false;
      glFailed = true;
      glRetries += 1;
      if (glRetries <= 3) recreateCanvas(350 * glRetries);
    };
    const onContextRestored = () => {
      if (kawarp !== kw) return;
      clearRecreate();
      untrack(() => {
        canvasKey += 1;
      });
    };
    canvas.addEventListener("webglcontextlost", onContextLost);
    canvas.addEventListener("webglcontextrestored", onContextRestored);

    const observer = new ResizeObserver(() => sizeCanvas());
    observer.observe(host);

    return () => {
      clearRecreate();
      canvas.removeEventListener("webglcontextlost", onContextLost);
      canvas.removeEventListener("webglcontextrestored", onContextRestored);
      observer.disconnect();
      stopPausedRaf();
      try {
        kw.stop();
      } catch {}
      try {
        kw.dispose();
      } catch {}
      releaseWebglContext(canvas);
      if (kawarp === kw) {
        kawarp = null;
        appliedSrc = "";
        canvasReady = false;
        untrack(() => {
          engineTick += 1;
        });
      }
    };
  });

  $effect(() => {
    const image = src;
    const tintValue = tint;
    const still = reducedMotion;
    const tick = engineTick;
    void tick;
    const kw = kawarp;
    const seq = ++loadSeq;
    let alive = true;

    setFallbackImage(image);

    if (!image) {
      appliedSrc = "";
      canvasReady = false;
      stopPausedRaf();
      if (kw && !still) clearKawarpImage(kw);
      applyPalette(buildPalette(null, tintValue));
      return () => {
        alive = false;
      };
    }

    const hasCache = paletteCache.has(image);
    const cached = hasCache ? (paletteCache.get(image) ?? null) : null;
    if (hasCache) {
      applyPalette(buildPalette(cached, tintValue));
    } else if (parseTintColor(tintValue)) {
      applyPalette(buildPalette(null, tintValue));
    }

    const needKawarpLoad = !!kw && !still && !glFailed && appliedSrc !== image;
    if (!needKawarpLoad && hasCache) {
      return () => {
        alive = false;
      };
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => {
      if (!alive || seq !== loadSeq) return;
      controller.abort();
    }, IMAGE_LOAD_TIMEOUT_MS);

    loadCurrentImage(image, controller.signal)
      .then((decoded) => {
        if (!alive || seq !== loadSeq) {
          decoded.close();
          return;
        }
        clearTimeout(timeoutId);
        let extracted: BackgroundPalette | null;
        if (paletteCache.has(image)) {
          extracted = paletteCache.get(image) ?? null;
        } else {
          const { width, height } = imageSize(decoded.source);
          extracted = extractPaletteFromImage(decoded.source as CanvasImageSource, width, height);
          rememberImagePalette(paletteCache, image, extracted);
        }
        applyPalette(buildPalette(extracted, tintValue));
        if (kw && kawarp === kw && !still && !glFailed) {
          try {
            kw.loadImageElement(decoded.source);
          } catch {
            decoded.close();
            appliedSrc = "";
            canvasReady = false;
            if (kawarp === kw) clearKawarpImage(kw);
            return;
          }
          decoded.close();
          if (kawarp === kw) {
            appliedSrc = image;
            canvasReady = true;
            pausedUntil = performance.now() + TRANSITION_MS + 120;
            kickPaused(kw);
            // Reset the recovery budget only after the context stays healthy.
            setTimeout(() => {
              if (kawarp === kw && canvasReady && !glFailed) glRetries = 0;
            }, 5000);
          }
        } else {
          decoded.close();
        }
      })
      .catch(() => {
        clearTimeout(timeoutId);
        if (!alive || seq !== loadSeq) return;
        if (kw && kawarp === kw && !still) {
          appliedSrc = "";
          canvasReady = false;
          stopPausedRaf();
          if (!glFailed) clearKawarpImage(kw);
        }
        applyPalette(buildPalette(null, tintValue));
      });

    return () => {
      alive = false;
      clearTimeout(timeoutId);
      controller.abort();
    };
  });

  $effect(() => {
    const playing = active;
    const onScreen = visible && pageVisible;
    const ready = canvasReady;
    const still = reducedMotion;
    const broken = glFailed;
    const tick = engineTick;
    void tick;
    const kw = kawarp;
    if (!kw || still || broken) {
      stopPausedRaf();
      return;
    }
    try {
      if (playing && onScreen && ready) {
        stopPausedRaf();
        kw.start();
      } else {
        kw.stop();
        if (onScreen && ready) kickPaused(kw);
        else stopPausedRaf();
      }
    } catch {
      canvasReady = false;
      glFailed = true;
    }
    return () => {
      stopPausedRaf();
    };
  });
</script>

<div
  class="dyn-bg"
  class:reduced={reducedMotion}
  class:ready={canvasReady && !glFailed}
  bind:this={hostEl}
  aria-hidden="true"
>
  <div
    class="dyn-palette"
    class:visible={activePaletteLayer === 0}
    style={paletteStyle(paletteA)}
  ></div>
  <div
    class="dyn-palette"
    class:visible={activePaletteLayer === 1}
    style={paletteStyle(paletteB)}
  ></div>
  {#each imgLayers as layer, index}
    {#if layer.src}
      <img
        class="dyn-fallback"
        class:visible={layer.visible}
        src={layer.src}
        alt=""
        draggable="false"
        onload={() => onFallbackLoad(index)}
        onerror={() => onFallbackError(index)}
      />
    {/if}
  {/each}
  {#if !reducedMotion}
    {#key canvasKey}
      <canvas
        class="dyn-canvas"
        class:ready={canvasReady && !glFailed}
        bind:this={canvasEl}
      ></canvas>
    {/key}
  {/if}
  <div class="dyn-veil"></div>
</div>

<style>
  .dyn-bg {
    position: absolute;
    inset: 0;
    z-index: 0;
    overflow: hidden;
    pointer-events: none;
    background: var(--bg, #0a0a0a);
  }

  .dyn-palette {
    position: absolute;
    inset: -10%;
    opacity: 0;
    background:
      radial-gradient(
        circle at 28% 22%,
        color-mix(in srgb, var(--c1) 76%, transparent) 0%,
        transparent 58%
      ),
      radial-gradient(
        circle at 76% 74%,
        color-mix(in srgb, var(--c2) 66%, transparent) 0%,
        transparent 62%
      ),
      radial-gradient(
        circle at 54% 48%,
        color-mix(in srgb, var(--c3) 42%, transparent) 0%,
        transparent 70%
      ),
      var(--base);
    transition: opacity 900ms cubic-bezier(0.22, 1, 0.36, 1);
    animation: dyn-drift 26s ease-in-out infinite alternate;
    animation-play-state: paused;
    will-change: opacity, transform;
  }

  .dyn-palette.visible {
    opacity: 1;
    animation-play-state: running;
  }

  @keyframes dyn-drift {
    0% {
      transform: scale(1.03) translate3d(-1%, -0.6%, 0);
    }
    100% {
      transform: scale(1.1) translate3d(1%, 0.8%, 0);
    }
  }

  .dyn-fallback {
    position: absolute;
    left: -12%;
    top: -12%;
    width: 124%;
    height: 124%;
    object-fit: cover;
    filter: blur(64px) saturate(1.25) brightness(0.64);
    transform: scale(1.1);
    opacity: 0;
    transition: opacity 700ms ease;
  }

  .dyn-fallback.visible {
    opacity: 0.92;
  }

  .dyn-bg.ready .dyn-fallback.visible {
    opacity: 0.08;
  }

  .dyn-canvas {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    display: block;
    opacity: 0;
    filter: saturate(1.12) brightness(0.68);
    transition: opacity 650ms cubic-bezier(0.23, 1, 0.32, 1);
  }

  .dyn-canvas.ready {
    opacity: 1;
  }

  .dyn-veil {
    position: absolute;
    inset: 0;
    background:
      radial-gradient(
        ellipse at 50% 42%,
        rgba(10, 10, 10, 0) 0%,
        rgba(10, 10, 10, 0.02) 58%,
        rgba(10, 10, 10, 0.2) 100%
      ),
      linear-gradient(
        to bottom,
        rgba(10, 10, 10, 0.06) 0%,
        rgba(10, 10, 10, 0) 26%,
        rgba(10, 10, 10, 0) 68%,
        rgba(10, 10, 10, 0.28) 100%
      );
  }

  .dyn-bg.reduced .dyn-palette {
    transition: none;
    animation: none;
    transform: none;
  }

  .dyn-bg.reduced .dyn-fallback {
    filter: blur(54px) saturate(1.2) brightness(0.64);
    transform: scale(1.06);
    transition: none;
  }

  .dyn-bg.reduced .dyn-veil {
    background:
      radial-gradient(
        ellipse at 50% 42%,
        rgba(10, 10, 10, 0) 0%,
        rgba(10, 10, 10, 0.03) 58%,
        rgba(10, 10, 10, 0.22) 100%
      ),
      linear-gradient(
        to bottom,
        rgba(10, 10, 10, 0.07) 0%,
        rgba(10, 10, 10, 0) 30%,
        rgba(10, 10, 10, 0.3) 100%
      );
  }
</style>
