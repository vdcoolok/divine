<script lang="ts">
  import ReactIsland from "../../components/ReactIsland.svelte";
  import FluidGlassTabBarBridge from "../../components/FluidGlassTabBarBridge.tsx";

  let {
    items,
    value,
    onChange,
    ariaLabel,
  }: {
    items: { value: string; label: string; icon: string }[];
    value: string;
    onChange: (value: string) => void;
    ariaLabel: string;
  } = $props();

  let mode = $state<"light" | "dark">("dark");
  let accent = $state("#3291FF");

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

<div class="fluid-tab-bar-host" class:dark-mode={mode === "dark"} style="--tab-bar-accent:{accent};">
  {#key mode}
    <ReactIsland
      component={FluidGlassTabBarBridge}
      props={{ items, value, onChange, ariaLabel }}
    />
  {/key}
</div>

<style>
  .fluid-tab-bar-host {
    flex-shrink: 0;
    max-width: 100%;
    /* Tiny alpha keeps the kit's surface probe on the theme tone instead of a translucent row. */
    background-color: rgba(255, 255, 255, 0.02);
  }

  :global(:root[data-theme-mode="dark"]) .fluid-tab-bar-host {
    background-color: rgba(13, 14, 16, 0.02);
  }

  .fluid-tab-bar-host :global(.fluid-glass-tab-bar) {
    max-width: 100%;
  }

  .fluid-tab-bar-host :global([data-glass-host] [data-glass-highlight]) {
    background: rgba(0, 0, 0, 0.08) !important;
    box-shadow:
      inset 0 0 0 1px rgba(0, 0, 0, 0.06),
      inset 0 1px 0 rgba(255, 255, 255, 0.7);
  }

  .fluid-tab-bar-host :global([data-glass-host] [role="tab"][aria-selected="true"]) {
    color: var(--tab-bar-accent) !important;
  }

  :global(:root[data-theme-mode="dark"]) .fluid-tab-bar-host :global([data-glass-host] [data-glass-highlight]),
  .fluid-tab-bar-host.dark-mode :global([data-glass-host] [data-glass-highlight]) {
    background: rgba(0, 0, 0, 0.42) !important;
    box-shadow:
      inset 0 0 0 1px rgba(255, 255, 255, 0.09),
      inset 0 1px 0 rgba(255, 255, 255, 0.14);
  }

  :global(:root[data-theme-mode="dark"]) .fluid-tab-bar-host :global([data-glass-host] [role="tab"][aria-selected="false"]),
  .fluid-tab-bar-host.dark-mode :global([data-glass-host] [role="tab"][aria-selected="false"]) {
    color: rgba(255, 255, 255, 0.72);
  }
</style>
