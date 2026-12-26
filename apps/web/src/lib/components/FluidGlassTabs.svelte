<script lang="ts">
  import ReactIsland from "../../components/ReactIsland.svelte";
  import FluidGlassTabsBridge from "../../components/FluidGlassTabsBridge.tsx";

  let {
    options,
    value,
    onChange,
    ariaLabel,
    size = "md",
    orientation = "horizontal",
    className = "",
  }: {
    options: { value: string; label: string; icon?: string }[];
    value: string;
    onChange: (value: string) => void;
    ariaLabel: string;
    size?: "sm" | "md" | "lg";
    orientation?: "horizontal" | "vertical";
    className?: string;
  } = $props();

  let accent = $state("#3291FF");
  let mode = $state<"light" | "dark">("dark");

  function wheelScroll(node: HTMLElement) {
    const onWheel = (event: WheelEvent) => {
      const scroller = node.querySelector<HTMLElement>(".fluid-glass-tabs");
      if (!scroller || scroller.scrollWidth <= scroller.clientWidth) return;
      let delta = Math.abs(event.deltaX) >= Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
      if (event.deltaMode === 1) delta *= 16;
      else if (event.deltaMode === 2) delta *= scroller.clientWidth;
      if (delta === 0) return;
      const before = scroller.scrollLeft;
      scroller.scrollLeft += delta;
      if (scroller.scrollLeft !== before) event.preventDefault();
    };
    node.addEventListener("wheel", onWheel, { passive: false });
    return {
      destroy() {
        node.removeEventListener("wheel", onWheel);
      },
    };
  }

  $effect(() => {
    const read = () => {
      const root = document.documentElement;
      mode = root.dataset.themeMode === "light" ? "light" : "dark";
      const cs = getComputedStyle(root);
      accent =
        cs.getPropertyValue("--brand").trim() ||
        cs.getPropertyValue("--accent-red").trim() ||
        cs.getPropertyValue("--ring").trim() ||
        "#3291FF";
    };
    read();
    const observer = new MutationObserver(read);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme-mode", "data-theme", "data-color-palette", "data-material-accent", "data-pop-theme"],
    });
    return () => observer.disconnect();
  });
</script>

<div class="fluid-tabs-host" style="--tab-bar-accent:{accent};" use:wheelScroll>
  {#key mode}
    <ReactIsland
      component={FluidGlassTabsBridge}
      props={{ options, value, onChange, ariaLabel, size, orientation, className }}
    />
  {/key}
</div>

<style>
  .fluid-tabs-host {
    flex-shrink: 0;
    max-width: 100%;
    min-width: 0;
    /* Tiny alpha keeps the kit's surface probe on the theme tone instead of a translucent row. */
    background-color: rgba(255, 255, 255, 0.02);
  }

  :global(:root[data-theme-mode="dark"]) .fluid-tabs-host {
    background-color: rgba(13, 14, 16, 0.02);
  }

  .fluid-tabs-host :global(.fluid-glass-tabs) {
    max-width: 100%;
    min-width: 0;
    overflow-x: auto;
    overflow-y: hidden;
    scrollbar-width: none;
    -webkit-overflow-scrolling: touch;
    overscroll-behavior-x: contain;
    padding: 6px 0 8px;
  }

  .fluid-tabs-host :global(.fluid-glass-tabs::-webkit-scrollbar) {
    display: none;
  }

  .fluid-tabs-host :global([data-glass-host]) {
    max-width: none !important;
    width: max-content;
    touch-action: pan-x pan-y !important;
  }

  .fluid-tabs-host :global([data-glass-host] [data-glass-highlight]) {
    background: rgba(0, 0, 0, 0.08) !important;
    box-shadow:
      inset 0 0 0 1px rgba(0, 0, 0, 0.06),
      inset 0 1px 0 rgba(255, 255, 255, 0.7);
  }

  .fluid-tabs-host :global([data-glass-host] button[aria-checked="true"]),
  .fluid-tabs-host :global([data-glass-host] button[aria-selected="true"]) {
    color: var(--tab-bar-accent) !important;
  }

  :global(:root[data-theme-mode="dark"]) .fluid-tabs-host :global([data-glass-host] [data-glass-highlight]) {
    background: rgba(0, 0, 0, 0.42) !important;
    box-shadow:
      inset 0 0 0 1px rgba(255, 255, 255, 0.09),
      inset 0 1px 0 rgba(255, 255, 255, 0.14);
  }

  :global(:root[data-theme-mode="dark"]) .fluid-tabs-host :global([data-glass-host] button[aria-checked="false"]),
  :global(:root[data-theme-mode="dark"]) .fluid-tabs-host :global([data-glass-host] button[aria-selected="false"]) {
    color: rgba(255, 255, 255, 0.72);
  }
</style>
