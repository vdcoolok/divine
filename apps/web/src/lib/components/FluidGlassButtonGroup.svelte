<script lang="ts">
  import ReactIsland from "../../components/ReactIsland.svelte";
  import FluidGlassButtonGroupBridge, { type FluidGlassButtonGroupItem } from "../../components/FluidGlassButtonGroupBridge.tsx";

  let {
    items,
    onSelect,
    ariaLabel,
    orientation = "horizontal",
    size = "md",
    material = "clear",
    className = "",
  }: {
    items: FluidGlassButtonGroupItem[];
    onSelect: (id: string) => void;
    ariaLabel: string;
    orientation?: "horizontal" | "vertical";
    size?: "sm" | "md" | "lg";
    material?: "clear" | "tinted";
    className?: string;
  } = $props();

  let mode = $state<"light" | "dark">("dark");
  $effect(() => {
    const read = () => {
      mode = document.documentElement.dataset.themeMode === "light" ? "light" : "dark";
    };
    read();
    const observer = new MutationObserver(read);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme-mode", "data-theme"],
    });
    return () => observer.disconnect();
  });
</script>

{#key mode}
  <ReactIsland
    component={FluidGlassButtonGroupBridge}
    props={{ items, onSelect, ariaLabel, orientation, size, material, className }}
  />
{/key}
