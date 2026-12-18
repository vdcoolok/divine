<script lang="ts">
  import { untrack } from "svelte";
  import Kawarp from "@kawarp/core";
  import { proxyImageUrl } from "../api.ts";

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

  let hostEl: HTMLDivElement | undefined = $state();
  let canvasEl: HTMLCanvasElement | undefined = $state();
  let canvasReady = $state(false);
  let failed = $state(false);
  let engineTick = $state(0);
  let glGeneration = $state(0);
  let pageVisible = $state(typeof document === "undefined" ? true : !document.hidden);

  let kawarp: Kawarp | null = null;
  let appliedSrc = "";
  let loadSeq = 0;
  let playingNow = false;
  let visibleNow = false;
  let settleTimer: ReturnType<typeof setTimeout> | undefined;
  let settleTimer2: ReturnType<typeof setTimeout> | undefined;
  let stillRaf = 0;

  const proxiedImages = new Map<string, string>();

  const KAWARP_OPTIONS = {
    warpIntensity: 1,
    blurPasses: 8,
    animationSpeed: 0.1,
    saturation: 1.5,
    dithering: 0.008,
    transitionDuration: 500,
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

  function clearSettleTimers() {
    if (settleTimer) {
      clearTimeout(settleTimer);
      settleTimer = undefined;
    }
    if (settleTimer2) {
      clearTimeout(settleTimer2);
      settleTimer2 = undefined;
    }
  }

  function cancelStill() {
    if (stillRaf) {
      cancelAnimationFrame(stillRaf);
      stillRaf = 0;
    }
  }

  function forceRender(kw: Kawarp | null = kawarp) {
    if (!kw) return;
    try {
      kw.renderFrame();
    } catch {}
  }

  function renderSettled(kw: Kawarp) {
    if (playingNow || !visibleNow || !pageVisible) return;
    clearSettleTimers();
    forceRender(kw);
    settleTimer = setTimeout(() => {
      if (kawarp === kw && visibleNow && !playingNow) forceRender(kw);
    }, 140);
    settleTimer2 = setTimeout(() => {
      if (kawarp === kw && visibleNow && !playingNow) forceRender(kw);
    }, 580);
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
    if (kawarp && canvasReady && !failed && visibleNow) forceRender(kawarp);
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
    const generation = glGeneration;
    void generation;
    if (!canvas || !host || still) {
      canvasReady = false;
      return;
    }

    sizeCanvas();
    let kw: Kawarp;
    try {
      kw = new Kawarp(canvas, { ...KAWARP_OPTIONS });
    } catch {
      failed = true;
      canvasReady = false;
      return;
    }
    kawarp = kw;
    appliedSrc = "";
    failed = false;
    loadSeq += 1;
    untrack(() => {
      engineTick += 1;
    });

    const onContextLost = (event: Event) => {
      event.preventDefault();
      if (kawarp !== kw) return;
      cancelStill();
      clearSettleTimers();
      canvasReady = false;
      failed = true;
    };
    const onContextRestored = () => {
      if (kawarp !== kw) return;
      untrack(() => {
        glGeneration += 1;
      });
    };
    canvas.addEventListener("webglcontextlost", onContextLost);
    canvas.addEventListener("webglcontextrestored", onContextRestored);

    const observer = new ResizeObserver(() => sizeCanvas());
    observer.observe(host);

    return () => {
      canvas.removeEventListener("webglcontextlost", onContextLost);
      canvas.removeEventListener("webglcontextrestored", onContextRestored);
      observer.disconnect();
      cancelStill();
      clearSettleTimers();
      kw.stop();
      kw.dispose();
      if (kawarp === kw) {
        kawarp = null;
        appliedSrc = "";
        canvasReady = false;
        loadSeq += 1;
        untrack(() => {
          engineTick += 1;
        });
      }
    };
  });

  $effect(() => {
    const image = src;
    const still = reducedMotion;
    const tick = engineTick;
    void tick;
    const kw = kawarp;
    const seq = ++loadSeq;
    if (!image || still || !kw) {
      if (!image) {
        appliedSrc = "";
        canvasReady = false;
        failed = false;
      }
      return;
    }
    if (appliedSrc === image) return;

    const controller = new AbortController();
    loadCurrentImage(image, controller.signal)
      .then((decoded) => {
        if (seq !== loadSeq || controller.signal.aborted || kawarp !== kw) {
          decoded.close();
          return;
        }
        try {
          kw.loadImageElement(decoded.source);
        } catch {
          appliedSrc = "";
          canvasReady = false;
          failed = true;
          return;
        } finally {
          decoded.close();
        }
        appliedSrc = image;
        canvasReady = true;
        failed = false;
        if (playingNow) {
          clearSettleTimers();
        } else {
          renderSettled(kw);
        }
      })
      .catch(() => {
        if (seq !== loadSeq || controller.signal.aborted || kawarp !== kw) return;
        appliedSrc = "";
        canvasReady = false;
        failed = true;
      });

    return () => controller.abort();
  });

  $effect(() => {
    const playing = active;
    const onScreen = visible && pageVisible;
    const ready = canvasReady;
    const still = reducedMotion;
    const tick = engineTick;
    void tick;
    visibleNow = onScreen;
    playingNow = playing && onScreen && ready && !still && !failed;
    const kw = kawarp;
    if (!kw || still) return;
    if (playingNow) {
      cancelStill();
      clearSettleTimers();
      kw.start();
    } else {
      kw.stop();
      if (onScreen && ready && !failed) {
        cancelStill();
        renderSettled(kw);
      } else {
        cancelStill();
        clearSettleTimers();
      }
    }
  });

  $effect(() => {
    const onScreen = visible && pageVisible && !reducedMotion;
    const ready = canvasReady;
    const tick = engineTick;
    void tick;
    if (!onScreen || !ready) return;
    const kw = kawarp;
    if (!kw) return;
    const raf = requestAnimationFrame(() => {
      if (kawarp !== kw) return;
      sizeCanvas();
      forceRender(kw);
    });
    return () => cancelAnimationFrame(raf);
  });
</script>

<div
  class="dyn-bg"
  class:reduced={reducedMotion}
  class:ready={canvasReady && !failed}
  bind:this={hostEl}
  style={`--dyn-tint:${tint || "#0a0a0a"};`}
  aria-hidden="true"
>
  {#if src}
    <img class="dyn-fallback" src={src} alt="" draggable="false" />
  {/if}
  {#if !reducedMotion}
    <canvas
      class="dyn-canvas"
      class:ready={canvasReady && !failed}
      bind:this={canvasEl}
    ></canvas>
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
    background:
      radial-gradient(circle at 30% 20%, color-mix(in srgb, var(--dyn-tint) 55%, transparent), transparent 62%),
      radial-gradient(circle at 75% 75%, color-mix(in srgb, var(--dyn-tint) 40%, transparent), transparent 60%),
      var(--bg, #0a0a0a);
  }

  .dyn-fallback {
    position: absolute;
    left: -12%;
    top: -12%;
    width: 124%;
    height: 124%;
    object-fit: cover;
    filter: blur(64px) saturate(2.5) brightness(0.65);
    transform: scale(1.12);
    opacity: 0.94;
    transition: opacity 500ms ease;
  }

  .dyn-bg.ready .dyn-fallback {
    opacity: 0.12;
  }

  .dyn-canvas {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    display: block;
    opacity: 0;
    filter: saturate(2.5) brightness(0.65);
    transition: opacity 600ms cubic-bezier(0.23, 1, 0.32, 1);
  }

  .dyn-canvas.ready {
    opacity: 1;
  }

  .dyn-veil {
    position: absolute;
    inset: 0;
    background:
      radial-gradient(ellipse at 50% 42%, rgba(10, 10, 10, 0) 0%, rgba(10, 10, 10, 0.02) 58%, rgba(10, 10, 10, 0.2) 100%),
      linear-gradient(to bottom, rgba(10, 10, 10, 0.06) 0%, rgba(10, 10, 10, 0) 26%, rgba(10, 10, 10, 0) 68%, rgba(10, 10, 10, 0.28) 100%);
  }

  .dyn-bg.reduced .dyn-fallback {
    filter: blur(54px) saturate(2.5) brightness(0.65);
    transform: scale(1.06);
  }

  .dyn-bg.reduced .dyn-veil {
    background:
      radial-gradient(ellipse at 50% 42%, rgba(10, 10, 10, 0) 0%, rgba(10, 10, 10, 0.03) 58%, rgba(10, 10, 10, 0.22) 100%),
      linear-gradient(to bottom, rgba(10, 10, 10, 0.07) 0%, rgba(10, 10, 10, 0) 30%, rgba(10, 10, 10, 0.3) 100%);
  }
</style>
