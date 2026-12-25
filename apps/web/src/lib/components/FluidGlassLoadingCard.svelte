<script lang="ts">
  import ReactIsland from "../../components/ReactIsland.svelte";
  import FluidGlassLoadingCardBridge from "../../components/FluidGlassLoadingCardBridge.tsx";

  let { label = "Loading...", done = false }: { label?: string; done?: boolean } = $props();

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
  <ReactIsland component={FluidGlassLoadingCardBridge} props={{ label, done }} />
{/key}
