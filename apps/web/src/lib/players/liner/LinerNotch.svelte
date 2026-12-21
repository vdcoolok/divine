<script lang="ts">
  import type { Snippet } from "svelte";

  // Port of Liner's Notch: measured SVG-masked tab shape with glass blur.
  const R = 8;
  const H = 30;
  const B = 15;
  const PAD_BOTTOM = 4;
  const MASK_BLEED = 4;

  let {
    align = "center",
    tone = "canvas",
    blur = true,
    className = "",
    contentClassName = "",
    children,
  }: {
    align: "start" | "center" | "end";
    tone?: "canvas" | "glass";
    blur?: boolean;
    className?: string;
    contentClassName?: string;
    children: Snippet;
  } = $props();

  let contentEl = $state<HTMLDivElement | null>(null);
  let contentWidth = $state(0);

  $effect(() => {
    if (!contentEl) return;
    const update = () => {
      contentWidth = Math.ceil((contentEl?.offsetWidth ?? 0) / 2) * 2;
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(contentEl);
    return () => observer.disconnect();
  });

  const shape = $derived.by(() => {
    const r = R;
    const b = B;
    if (align === "center") {
      const w = contentWidth + 2 * r;
      return {
        w,
        h: H,
        left: r,
        d: `M0 0H${w}A${r} ${r} 0 0 0 ${w - r} ${r}V${H - b}A${b} ${b} 0 0 1 ${w - r - b} ${H}H${r + b}A${b} ${b} 0 0 1 ${r} ${H - b}V${r}A${r} ${r} 0 0 0 0 0Z`,
      };
    }
    const w = contentWidth + r;
    if (align === "end") {
      return {
        w,
        h: H + r,
        left: r,
        d: `M0 0H${w}V${H + r}A${r} ${r} 0 0 0 ${w - r} ${H}H${r + b}A${b} ${b} 0 0 1 ${r} ${H - b}V${r}A${r} ${r} 0 0 0 0 0Z`,
      };
    }
    return {
      w,
      h: H + r,
      left: 0,
      d: `M${w} 0H0V${H + r}A${r} ${r} 0 0 1 ${r} ${H}H${w - r - b}A${b} ${b} 0 0 0 ${w - r} ${H - b}V${r}A${r} ${r} 0 0 1 ${w} 0Z`,
    };
  });

  const maskStyle = $derived.by(() => {
    const { w, h, d } = shape;
    const maskW = w + 2 * MASK_BLEED;
    const maskH = h + 2 * MASK_BLEED;
    const flushBands = [
      `<rect width="${maskW}" height="${MASK_BLEED}"/>`,
      align === "end"
        ? `<rect x="${MASK_BLEED + w}" width="${MASK_BLEED}" height="${maskH}"/>`
        : "",
      align === "start"
        ? `<rect width="${MASK_BLEED}" height="${maskH}"/>`
        : "",
    ]
      .filter(Boolean)
      .join("");
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${maskW}" height="${maskH}">${flushBands}<path transform="translate(${MASK_BLEED} ${MASK_BLEED})" d="${d}"/></svg>`;
    const mask = `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
    return [
      `width:${w}px`,
      `height:${h}px`,
      `mask-image:${mask}`,
      `-webkit-mask-image:${mask}`,
      `mask-size:${maskW}px ${maskH}px`,
      `-webkit-mask-size:${maskW}px ${maskH}px`,
      `mask-position:-${MASK_BLEED}px -${MASK_BLEED}px`,
      `-webkit-mask-position:-${MASK_BLEED}px -${MASK_BLEED}px`,
      `mask-repeat:no-repeat`,
      `-webkit-mask-repeat:no-repeat`,
    ].join(";");
  });

  const contentStyle = $derived(
    `height:${H - PAD_BOTTOM}px;left:${shape.left}px`,
  );
</script>

<div class="liner-notch {className}" style={`width:${shape.w}px;height:${H}px`}>
  {#if tone === "glass" && blur}
    <div aria-hidden="true" class="liner-notch-fill liner-notch-blur" style={maskStyle}></div>
  {/if}
  <div
    aria-hidden="true"
    class="liner-notch-fill {tone === 'canvas' ? 'liner-notch-canvas' : 'liner-notch-glass'}"
    style={maskStyle}
  ></div>
  <div
    bind:this={contentEl}
    class="liner-notch-content liner-notch-content--{align} {contentClassName}"
    style={contentStyle}
  >
    {@render children()}
  </div>
</div>
