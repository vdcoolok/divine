<script lang="ts">
  import ReactIsland from "../../components/ReactIsland.svelte";
  import FluidGlassInputBridge from "../../components/FluidGlassInputBridge.tsx";

  let {
    value,
    onValueChange,
    label,
    placeholder = "Search",
    icon = "search",
    size = "md",
    className = "",
    clearLabel = "Clear search",
    type = "search",
    inputMode = "search",
    enterKeyHint,
  }: {
    value: string;
    onValueChange?: (value: string) => void;
    label: string;
    placeholder?: string;
    icon?: string;
    size?: "sm" | "md" | "lg";
    className?: string;
    clearLabel?: string;
    type?: "search" | "text";
    inputMode?: "search" | "text" | "none" | "numeric" | "tel" | "url" | "email" | "decimal";
    enterKeyHint?: "search" | "done" | "go" | "next" | "send";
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
    component={FluidGlassInputBridge}
    props={{ value, onValueChange, label, placeholder, icon, size, className, clearLabel, type, inputMode, enterKeyHint }}
  />
{/key}

<style>
  :global(.divine-glass-input) {
    display: block;
    width: 100%;
    min-width: 0;
  }

  :global(.divine-glass-input [data-glass-host]) {
    width: 100%;
  }

  :global(.divine-glass-input input::-webkit-search-cancel-button),
  :global(.divine-glass-input input::-webkit-search-decoration) {
    display: none;
  }

  :global(.divine-glass-input input:focus),
  :global(.divine-glass-input input:focus-visible) {
    outline: none !important;
    box-shadow: none !important;
  }
</style>
