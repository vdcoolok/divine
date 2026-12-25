<script lang="ts">
  import ReactIsland from "../../components/ReactIsland.svelte";
  import FluidGlassSearchBridge, { type FluidGlassSearchBridgeLayer } from "../../components/FluidGlassSearchBridge.tsx";

  let {
    layers,
    label,
    placeholder = "Search",
    onAction,
    onQueryChange,
    defaultLayer = null,
    empty = "No results",
    limit = 50,
    material = "clear",
    tint,
    blur,
    arrive = false,
    className = "",
    plain = false,
  }: {
    layers: FluidGlassSearchBridgeLayer[];
    label: string;
    placeholder?: string;
    onAction?: (item: { value: string; label: string; description?: string }, layer: { value: string; label: string }) => unknown;
    onQueryChange?: (query: string) => void;
    defaultLayer?: string | null;
    empty?: string;
    limit?: number;
    material?: "clear" | "tinted";
    tint?: number;
    blur?: number;
    arrive?: boolean;
    className?: string;
    plain?: boolean;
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
    component={FluidGlassSearchBridge}
    props={{ layers, label, placeholder, onAction, onQueryChange, defaultLayer, empty, limit, material, tint, blur, arrive, className, plain }}
  />
{/key}
