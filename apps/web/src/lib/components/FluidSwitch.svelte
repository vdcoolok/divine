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

  $effect(() => {
    const read = () => {
      mode = document.documentElement.dataset.themeMode === "light" ? "light" : "dark";
    };
    read();
    const observer = new MutationObserver(read);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme-mode"] });
    return () => observer.disconnect();
  });
</script>

<ReactIsland
  component={FluidSwitchBridge}
  props={{ checked, onChange, disabled, label, labelledBy, size, color, title, theme: mode }}
/>
