<script lang="ts">
  import ReactIsland from "../../components/ReactIsland.svelte";
  import FluidGlassSelectBridge from "../../components/FluidGlassSelectBridge.tsx";

  let {
    label,
    value,
    options,
    onChange,
    placeholder = "Select…",
    search = "Search…",
    empty = "No matches",
    disabled = false,
    width = "200px",
  }: {
    label: string;
    value: string;
    options: { value: string; label: string; swatch?: string; disabled?: boolean; group?: string }[];
    onChange: (value: string) => void;
    placeholder?: string;
    search?: string;
    empty?: string;
    disabled?: boolean;
    width?: string;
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

<div class="fluid-select-host" style="--fluid-select-width:{width};">
  {#key mode}
    <ReactIsland
      component={FluidGlassSelectBridge}
      props={{
        label,
        value,
        options,
        onChange: (next: string) => {
          if (next !== value) onChange(next);
        },
        placeholder,
        search,
        empty,
        disabled,
      }}
    />
  {/key}
</div>

<style>
  .fluid-select-host {
    flex-shrink: 0;
    max-width: 100%;
    /* Tiny alpha keeps the kit's surface probe on the theme tone instead of a translucent row. */
    background-color: rgba(255, 255, 255, 0.02);
  }

  :global(:root[data-theme-mode="dark"]) .fluid-select-host {
    background-color: rgba(13, 14, 16, 0.02);
  }

  .fluid-select-host :global(div.flex.w-64) {
    width: var(--fluid-select-width, 200px) !important;
    max-width: 100%;
    flex-direction: row;
    align-items: center;
    gap: 0 !important;
  }

  .fluid-select-host :global(div.flex.w-64 > :first-child) {
    display: none !important;
  }

  .fluid-select-host :global(button[data-glass-host]) {
    height: 38px !important;
    padding: 0 12px 0 15px !important;
    border-radius: 999px !important;
    font-size: 13px !important;
    font-weight: 600 !important;
    line-height: 1 !important;
  }

  .fluid-select-host :global(input[data-slot="select-input"]:focus-visible) {
    outline: none !important;
    box-shadow: none !important;
  }

  .fluid-select-host :global(button[data-glass-host] [data-slot="select-value"]),
  .fluid-select-host :global(button[data-glass-host] > span:first-child) {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    min-width: 0;
  }
</style>
