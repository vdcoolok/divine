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
    subtitle = undefined,
    badge = undefined,
    id = undefined,
    role = undefined,
    tabIndex = undefined,
    ariaSelected = undefined,
    ariaControls = undefined,
    ariaCurrent = undefined,
    ariaPressed = undefined,
    title = undefined,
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
    subtitle?: string;
    badge?: string;
    id?: string;
    role?: string;
    tabIndex?: number;
    ariaSelected?: boolean;
    ariaControls?: string;
    ariaCurrent?: "page" | "step" | "location" | "date" | "time" | "true" | "false" | boolean;
    ariaPressed?: boolean;
    title?: string;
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
    props={{ label, onClick, icon, iconPosition, material, surface, size, pull, tint, disabled, type, className, ariaLabel, subtitle, badge, id, role, tabIndex, ariaSelected, ariaControls, ariaCurrent, ariaPressed, title }}
  />
{/key}

<style>
  :global(.fluid-glass-button-copy) {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }

  :global(.fluid-glass-button-text) {
    display: inline-flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 2px;
    min-width: 0;
    text-align: left;
  }

  :global(.fluid-glass-button-label) {
    line-height: 1.15;
  }

  :global(.fluid-glass-button-subtitle) {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 11px;
    font-weight: 600;
    line-height: 1.25;
    opacity: 0.68;
  }

  :global(.fluid-glass-button-badge) {
    flex: none;
    display: inline-flex;
    align-items: center;
    height: 24px;
    padding: 0 9px;
    border-radius: 999px;
    background: rgba(128, 128, 128, 0.16);
    font-size: 11px;
    font-weight: 700;
    line-height: 1;
    white-space: nowrap;
  }
</style>
