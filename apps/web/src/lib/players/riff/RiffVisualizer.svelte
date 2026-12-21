<script lang="ts">
  import type { RiffVisualizerProps } from "./types.ts";

  let {
    style = "wave",
    playing = false,
    positionMs = 0,
    sensitivity = 90,
    smooth = 0,
    connected = true,
    primary = "#b69df8",
    secondary = "#7aa7ff",
  }: RiffVisualizerProps = $props();

  let host: HTMLDivElement | undefined = $state();
  let canvas: HTMLCanvasElement | undefined = $state();
  let width = $state(0);
  let height = $state(0);
  let raf = 0;
  let levels = new Float32Array(128);
  let lastT = 0;

  const BAR_COUNT = 64;

  function spectrumAt(index: number, t: number, amp: number, bars: number): number {
    const x = index / bars;
    // Riff's bars use a rolling low-mid-high envelope; deterministic here without an analyser node.
    const bass = Math.exp(-Math.pow((x - 0.16) / 0.18, 2));
    const mid = Math.exp(-Math.pow((x - 0.42) / 0.22, 2));
    const high = Math.exp(-Math.pow((x - 0.76) / 0.25, 2));
    const wobble =
      Math.sin(t * 2.1 + index * 0.42) * 0.32 +
      Math.sin(t * 3.7 - index * 0.73) * 0.22 +
      Math.sin(t * 1.3 + index * 0.19) * 0.26;
    const shape = 0.35 + 0.4 * bass + 0.28 * mid + 0.2 * high;
    return Math.max(0.03, Math.min(1, (shape + wobble * 0.55) * amp));
  }

  function resize() {
    if (!host || !canvas) return;
    const rect = host.getBoundingClientRect();
    width = Math.max(1, Math.round(rect.width));
    height = Math.max(1, Math.round(rect.height));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
  }

  function draw(t: number, dt: number) {
    const c = canvas;
    if (!c) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const amp = (playing ? 1 : 0.16) * Math.min(2, Math.max(0.1, sensitivity / 90));
    const smoothing = Math.min(0.94, Math.max(0, smooth / 100));
    const count = style === "bars" ? BAR_COUNT : 96;
    if (levels.length < count) levels = new Float32Array(count);

    for (let i = 0; i < count; i += 1) {
      const target = spectrumAt(i, t, amp, count);
      levels[i] = levels[i] * smoothing + target * (1 - smoothing);
    }

    const grad = ctx.createLinearGradient(0, 0, width, 0);
    grad.addColorStop(0, secondary);
    grad.addColorStop(0.5, primary);
    grad.addColorStop(1, secondary);

    if (style === "bars") {
      const gap = Math.max(2, width / count * 0.32);
      const barW = Math.max(1, (width - gap * (count - 1)) / count);
      ctx.fillStyle = grad;
      for (let i = 0; i < count; i += 1) {
        const h = Math.max(2, levels[i] * height * 0.92);
        const x = i * (barW + gap);
        const y = height - h;
        const r = Math.min(barW / 2, 6);
        ctx.beginPath();
        ctx.roundRect(x, y, barW, h, r);
        ctx.fill();
      }
      return;
    }

    if (style === "wave") {
      const points: { x: number; y: number }[] = [];
      for (let i = 0; i < count; i += 1) {
        const x = (i / (count - 1)) * width;
        const centered = levels[i] - 0.35;
        const y = height / 2 + centered * height * 0.55;
        points.push({ x, y });
      }
      ctx.beginPath();
      ctx.moveTo(points[0].x, height);
      if (connected) {
        for (let i = 0; i < points.length - 1; i += 1) {
          const p = points[i], n = points[i + 1];
          const mx = (p.x + n.x) / 2;
          const my = (p.y + n.y) / 2;
          ctx.quadraticCurveTo(p.x, p.y, mx, my);
        }
        ctx.lineTo(points[points.length - 1].x, points[points.length - 1].y);
      } else {
        points.forEach((p) => ctx.lineTo(p.x, p.y));
      }
      ctx.lineTo(width, height);
      ctx.closePath();
      const fillGrad = ctx.createLinearGradient(0, 0, 0, height);
      fillGrad.addColorStop(0, `${primary}aa`);
      fillGrad.addColorStop(1, `${secondary}11`);
      ctx.fillStyle = fillGrad;
      ctx.fill();
      ctx.beginPath();
      points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.strokeStyle = grad;
      ctx.lineWidth = 2;
      ctx.lineJoin = "round";
      ctx.stroke();
      return;
    }

    // swift: Riff's third style — sweeping ribbons that chase across the width
    ctx.lineCap = "round";
    for (let band = 0; band < 3; band += 1) {
      ctx.beginPath();
      const phase = band * 0.9;
      for (let i = 0; i < count; i += 1) {
        const x = (i / (count - 1)) * width;
        const energy = levels[i];
        const baseY = height * (0.32 + band * 0.18);
        const y =
          baseY +
          Math.sin(i * 0.22 + t * (2.4 + band * 0.7) + phase) * height * 0.08 * energy +
          Math.sin(i * 0.07 - t * 1.3) * height * 0.05;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = band === 1 ? primary : secondary;
      ctx.globalAlpha = 0.85 - band * 0.22;
      ctx.lineWidth = 2.5 - band * 0.5;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  $effect(() => {
    if (!host) return;
    resize();
    const ro = new ResizeObserver(() => resize());
    ro.observe(host);
    return () => ro.disconnect();
  });

  $effect(() => {
    // touch reactive inputs so the loop picks them up
    void style;
    void playing;
    void positionMs;
    void sensitivity;
    void smooth;
    void connected;
    void primary;
    void secondary;
    void width;
    void height;

    let stopped = false;
    const frame = (now: number) => {
      if (stopped) return;
      const dt = lastT ? Math.min(0.1, (now - lastT) / 1000) : 0.016;
      lastT = now;
      const t = now / 1000 + positionMs / 1000;
      draw(t, dt);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      lastT = 0;
    };
  });
</script>

<div class="riff-viz" bind:this={host} aria-hidden="true">
  <canvas bind:this={canvas}></canvas>
</div>

<style>
  .riff-viz {
    position: absolute;
    inset: 0;
    opacity: var(--riff-viz-opacity, 1);
    pointer-events: none;
  }
  canvas {
    display: block;
    width: 100%;
    height: 100%;
  }
</style>
