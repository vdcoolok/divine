<script lang="ts">
  import ReactIsland from "../../components/ReactIsland.svelte";
  import FluidGlassButtonBridge from "../../components/FluidGlassButtonBridge.tsx";

  let {
    label,
    onClick,
    icon,
    iconPosition = "end",
    material = "clear",
    surface = undefined,
    size = "md",
    pull = true,
    tint,
    disabled = false,
    type = "button",
    className = "",
    ariaLabel,
  }: {
    label: string;
    onClick?: (event: MouseEvent) => void;
    icon?: string;
    iconPosition?: "start" | "end";
    material?: "clear" | "tinted";
    surface?: "liquid" | "frosted" | "hybrid";
    size?: "sm" | "md" | "lg" | "xl";
    pull?: boolean;
    tint?: number;
    disabled?: boolean;
    type?: "button" | "submit" | "reset";
    className?: string;
    ariaLabel?: string;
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
    component={FluidGlassButtonBridge}
    props={{ label, onClick, icon, iconPosition, material, surface, size, pull, tint, disabled, type, className, ariaLabel }}
  />
{/key}
