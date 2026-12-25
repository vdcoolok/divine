<script lang="ts">
  import ReactIsland from "../../components/ReactIsland.svelte";
  import FluidSwitchBridge from "../../components/FluidSwitchBridge.tsx";

  let {
    checked,
    onChange,
    disabled = false,
    label = "",
    labelledBy = "",
    size = "md",
    color = undefined,
    title = undefined,
  }: {
    checked: boolean;
    onChange: (checked: boolean) => void;
    disabled?: boolean;
    label?: string;
    labelledBy?: string;
    size?: "sm" | "md" | "lg";
    color?: string;
    title?: string;
  } = $props();

  let mode = $state<"light" | "dark">("dark");
  let resolvedColor = $state("#ff453a");

  $effect(() => {
    const read = () => {
      const root = document.documentElement;
      mode = root.dataset.themeMode === "light" ? "light" : "dark";
      if (color) {
        resolvedColor = color;
        return;
      }
      const cs = getComputedStyle(root);
      resolvedColor = cs.getPropertyValue("--accent-red").trim() || cs.getPropertyValue("--accent").trim() || "#ff453a";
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
  component={FluidSwitchBridge}
  props={{ checked, onChange, disabled, label, labelledBy, size, color: resolvedColor, title, theme: mode }}
/>
