<script lang="ts">
  import ReactIsland from "../../components/ReactIsland.svelte";
  import FluidGlassDialogBridge from "../../components/FluidGlassDialogBridge.tsx";

  let {
    open,
    title,
    description = "",
    confirmLabel = "Confirm",
    cancelLabel = "Cancel",
    destructive = false,
    alert = false,
    onResult,
  }: {
    open: boolean;
    title: string;
    description?: string;
    confirmLabel?: string;
    cancelLabel?: string;
    destructive?: boolean;
    alert?: boolean;
    onResult: (confirmed: boolean) => void;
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
    component={FluidGlassDialogBridge}
    props={{ open, title, description, confirmLabel, cancelLabel, destructive, alert, onResult }}
  />
{/key}
