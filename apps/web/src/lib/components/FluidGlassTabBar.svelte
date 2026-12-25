<script lang="ts">
  import ReactIsland from "../../components/ReactIsland.svelte";
  import FluidGlassTabBarBridge from "../../components/FluidGlassTabBarBridge.tsx";
  import type { IconName } from "../../components/liquid-glass/controls/Icon";

  let {
    items,
    value,
    onChange,
    ariaLabel,
  }: {
    items: { value: string; label: string; icon: IconName }[];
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
      accent = cs.getPropertyValue("--accent").trim() || cs.getPropertyValue("--brand").trim() || "#3291FF";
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

<div class="fluid-tab-bar-host" style="--tab-bar-accent:{accent};">
  <ReactIsland
    component={FluidGlassTabBarBridge}
    props={{ items, value, onChange, ariaLabel }}
  />
</div>
