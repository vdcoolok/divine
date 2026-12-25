<script lang="ts">
  import ReactIsland from "../../components/ReactIsland.svelte";
  import FluidGlassActionButtonBridge from "../../components/FluidGlassActionButtonBridge.tsx";

  let {
    label,
    onAction,
    onError,
    pendingLabel,
    successLabel,
    errorLabel,
    resetAfter = 1600,
    resetKey = undefined,
    size = "md",
    material = "clear",
    surface = undefined,
    icon = undefined,
    tint = undefined,
    className = "",
    disabled = false,
  }: {
    label: string;
    onAction: () => unknown;
    onError?: (error: unknown) => void;
    pendingLabel?: string;
    successLabel?: string;
    errorLabel?: string;
    resetAfter?: number;
    resetKey?: unknown;
    size?: "sm" | "md" | "lg";
    material?: "clear" | "tinted";
    surface?: "liquid" | "frosted" | "hybrid";
    icon?: string;
    tint?: number;
    className?: string;
    disabled?: boolean;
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
    component={FluidGlassActionButtonBridge}
    props={{ label, onAction, onError, pendingLabel, successLabel, errorLabel, resetAfter, resetKey, size, material, surface, icon, tint, className, disabled }}
  />
{/key}
