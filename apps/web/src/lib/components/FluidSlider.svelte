<script lang="ts">
  import ReactIsland from "../../components/ReactIsland.svelte";
  import FluidRangeSliderBridge from "../../components/FluidRangeSliderBridge.tsx";

  let {
    value,
    onChange,
    min = 0,
    max = 100,
    step = 1,
    ariaLabel = "",
    size = "md",
    color = undefined,
    disabled = false,
  }: {
    value: number;
    onChange: (value: number) => void;
    min?: number;
    max?: number;
    step?: number;
    ariaLabel?: string;
    size?: "sm" | "md" | "lg" | "xl";
    color?: string;
    disabled?: boolean;
  } = $props();

  let mode = $state<"light" | "dark">("dark");
  let accent = $state("#ff453a");

  $effect(() => {
    const read = () => {
      const root = document.documentElement;
      mode = root.dataset.themeMode === "light" ? "light" : "dark";
      if (color) {
        accent = color;
        return;
      }
      const cs = getComputedStyle(root);
      accent = cs.getPropertyValue("--accent-red").trim() || cs.getPropertyValue("--accent").trim() || "#ff453a";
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

<ReactIsland
  component={FluidRangeSliderBridge}
  props={{ value, onChange, min, max, step, ariaLabel, size, color: accent, theme: mode, disabled }}
/>
