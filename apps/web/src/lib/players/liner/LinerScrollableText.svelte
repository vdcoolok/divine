<script lang="ts">
  // Port of Liner's ScrollableText: truncates with a fade mask and marquee-scrolls
  // on hover/parent hover when the text overflows.
  let {
    text,
    class: className = "",
    isParentHovered = false,
    fadeL = 14,
    fadeR = 14,
  }: {
    text: string;
    class?: string;
    isParentHovered?: boolean;
    fadeL?: number;
    fadeR?: number;
  } = $props();

  let outerEl = $state<HTMLSpanElement | null>(null);
  let innerEl = $state<HTMLSpanElement | null>(null);
  let delta = $state(0);
  let selfHovered = $state(false);
  let atEnd = $state(false);

  const hovered = $derived(isParentHovered || selfHovered);

  function measure() {
    if (!outerEl || !innerEl) return;
    delta = Math.max(0, innerEl.scrollWidth - outerEl.clientWidth);
  }

  $effect(() => {
    // re-measure when the text changes or the element mounts
    text;
    outerEl;
    innerEl;
    measure();
  });

  $effect(() => {
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  });

  $effect(() => {
    if (!hovered) atEnd = false;
  });

  const duration = $derived(Math.max(1000, delta * 18));
  const maskStyle = $derived.by(() => {
    if (delta <= 0) return "";
    const l = hovered ? `${fadeL}px` : "0px";
    const r = hovered && atEnd ? "0px" : `${fadeR}px`;
    return `--fade-l:${l};--fade-r:${r};mask-image:linear-gradient(to right, transparent 0px, black var(--fade-l), black calc(100% - var(--fade-r)), transparent 100%);-webkit-mask-image:linear-gradient(to right, transparent 0px, black var(--fade-l), black calc(100% - var(--fade-r)), transparent 100%);`;
  });
</script>

<span
  bind:this={outerEl}
  class="liner-scroll-text {className}"
  style={maskStyle}
  onmouseenter={() => {
    measure();
    selfHovered = true;
  }}
  onmouseleave={() => (selfHovered = false)}
>
  <span
    bind:this={innerEl}
    class="liner-scroll-text-inner"
    style={`transform:${hovered && delta > 0 ? `translateX(-${delta + 4}px)` : "translateX(0)"};transition:${hovered ? `transform ${duration}ms linear` : "transform 300ms ease"}`}
    ontransitionend={(event) => {
      if (event.target !== event.currentTarget) return;
      if ((event as TransitionEvent).propertyName === "transform") {
        atEnd = hovered && delta > 0;
      }
    }}
  >
    {text}
  </span>
</span>
