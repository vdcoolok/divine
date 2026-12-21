<script lang="ts">
  import { onDestroy } from "svelte";
  import Kawarp from "@kawarp/core";

  // Port of Liner's KawarpWrapper + KawarpEngine options.
  export const KAWARP_RENDER_SCALE = 0.5;
  export const KAWARP_RESIZE_SETTLE_MS = 300;

  let {
    src = null,
    onLoad,
    onError,
  }: {
    src?: string | null;
    onLoad?: () => void;
    onError?: (error: Error) => void;
  } = $props();

  let containerEl = $state<HTMLDivElement | null>(null);
  let canvasEl = $state<HTMLCanvasElement | null>(null);
  let loaded = $state(false);

  let engine: Kawarp | null = null;
  let settleTimer: number | null = null;
  let loadToken = 0;

  $effect(() => {
    const canvas = canvasEl;
    if (!canvas) return;
    let instance: Kawarp | null = null;
    try {
      instance = new Kawarp(canvas, {
        warpIntensity: 1.1,
        blurPasses: 8,
        transitionDuration: 1000,
        animationSpeed: 1.0,
        saturation: 1.3,
        scale: 1.18,
        dithering: 0.008,
      });
      engine = instance;
      instance.start();
    } catch (error) {
      engine = null;
      onError?.(error instanceof Error ? error : new Error(String(error)));
      return;
    }
    return () => {
      if (engine === instance) engine = null;
      try {
        instance?.dispose();
      } catch {
        /* WebGL context may already be lost */
      }
    };
  });

  $effect(() => {
    const container = containerEl;
    const canvas = canvasEl;
    if (!container || !canvas) return;

    const applySize = () => {
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const width = Math.max(1, Math.round(rect.width * KAWARP_RENDER_SCALE));
      const height = Math.max(1, Math.round(rect.height * KAWARP_RENDER_SCALE));
      if (canvas.width === width && canvas.height === height) return;
      canvas.width = width;
      canvas.height = height;
      try {
        engine?.resize();
      } catch {
        /* engine disposed */
      }
    };

    const scheduleSize = () => {
      if (settleTimer !== null) window.clearTimeout(settleTimer);
      settleTimer = window.setTimeout(() => {
        settleTimer = null;
        applySize();
      }, KAWARP_RESIZE_SETTLE_MS);
    };

    const observer = new ResizeObserver(scheduleSize);
    observer.observe(container);
    window.addEventListener("resize", scheduleSize, { passive: true });
    applySize();

    return () => {
      if (settleTimer !== null) window.clearTimeout(settleTimer);
      observer.disconnect();
      window.removeEventListener("resize", scheduleSize);
    };
  });

  $effect(() => {
    const srcUrl = src;
    const instance = engine;
    if (!instance || !srcUrl) {
      if (!srcUrl) loaded = false;
      return;
    }
    const token = ++loadToken;
    let cancelled = false;
    loaded = false;
    instance
      .loadImage(srcUrl)
      .then(() => {
        if (cancelled || token !== loadToken) return;
        loaded = true;
        onLoad?.();
      })
      .catch((error) => {
        if (cancelled || token !== loadToken) return;
        onError?.(error instanceof Error ? error : new Error(String(error)));
      });
    return () => {
      cancelled = true;
    };
  });

  onDestroy(() => {
    if (settleTimer !== null) window.clearTimeout(settleTimer);
    try {
      engine?.dispose();
    } catch {
      /* already disposed */
    }
    engine = null;
  });
</script>

<div class="liner-kawarp" bind:this={containerEl}>
  <canvas
    bind:this={canvasEl}
    class="liner-kawarp-canvas"
    class:liner-kawarp-canvas--shown={loaded}
  ></canvas>
</div>
