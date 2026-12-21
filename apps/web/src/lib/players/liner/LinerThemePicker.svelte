<script lang="ts">
  import type { ThemeMode } from "./types.ts";

  // Port of ThemePicker.tsx: 3-column fixed-palette previews (dark/light idle
  // vs picked values), sidebar + panel + cards + miniplayer window mockup,
  // whole-pixel 50% split system preview, selected frame bg-text-primary/11
  // vs idle /05 hover /08, 13px label 600 primary picked vs 500 tertiary.
  const PALETTES = {
    dark: {
      idle: {
        window: "#0f0f10",
        panel: "#171718",
        item: "#252527",
        dot: "#2c2c2f",
        lead: "#5a5a5e",
      },
      picked: {
        window: "#0b0b0c",
        panel: "#1a1a1b",
        item: "#36363a",
        dot: "#404044",
        lead: "#ededef",
      },
    },
    light: {
      idle: {
        window: "#f4f4f5",
        panel: "#ffffff",
        item: "#ececee",
        dot: "#e0e0e3",
        lead: "#c2c2c7",
      },
      picked: {
        window: "#eeeef0",
        panel: "#ffffff",
        item: "#dcdce0",
        dot: "#cfcfd4",
        lead: "#3f3f46",
      },
    },
  } as const;

  let {
    value = "system",
    options = [],
    label = "Theme",
    onChange,
  }: {
    value?: ThemeMode;
    options: readonly { value: ThemeMode; label: string }[];
    label?: string;
    onChange?: (mode: ThemeMode) => void;
  } = $props();

  let previewEls = $state<Record<string, HTMLSpanElement | null>>({});
  let widths = $state<Record<string, number>>({});

  function measure(key: string, el: HTMLSpanElement | null) {
    if (!el) return;
    const width = el.getBoundingClientRect().width;
    if (widths[key] !== width) widths = { ...widths, [key]: width };
  }

  $effect(() => {
    const observer = new ResizeObserver((entries) => {
      const next = { ...widths };
      let changed = false;
      for (const entry of entries) {
        const key = (entry.target as HTMLElement).dataset.themeKey ?? "";
        if (!key) continue;
        const width = entry.contentRect.width;
        if (next[key] !== width) {
          next[key] = width;
          changed = true;
        }
      }
      if (changed) widths = next;
    });
    for (const el of Object.values(previewEls)) {
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  });

  function palette(dark: boolean, picked: boolean) {
    return PALETTES[dark ? "dark" : "light"][picked ? "picked" : "idle"];
  }
</script>

{#snippet mockup(dark: boolean, picked: boolean)}
  {@const c = palette(dark, picked)}
  <span class="liner-theme-mockup" style={`background:${c.window}`}>
    <span class="liner-theme-mockup__sidebar">
      {#each [0, 1, 2] as i (i)}
        <span
          class="liner-theme-mockup__dot"
          style={`background:${i === 0 ? c.lead : c.dot}`}
        ></span>
      {/each}
      <span
        class="liner-theme-mockup__dot liner-theme-mockup__dot--bottom"
        style={`background:${c.dot}`}
      ></span>
    </span>
    <span class="liner-theme-mockup__main">
      <span class="liner-theme-mockup__panel" style={`background:${c.panel}`}>
        <span
          class="liner-theme-mockup__head"
          style={`background:${picked ? c.lead : c.dot}`}
        ></span>
        <span class="liner-theme-mockup__cards">
          {#each [0, 1, 2] as i (i)}
            <span
              class="liner-theme-mockup__card"
              style={`background:${c.item}`}
            ></span>
          {/each}
        </span>
      </span>
      <span
        class="liner-theme-mockup__mini"
        style={`background:${c.panel}`}
      >
        <span
          class="liner-theme-mockup__mini-art"
          style={`background:${c.item}`}
        ></span>
        <span
          class="liner-theme-mockup__mini-bar"
          style={`background:${c.dot}`}
        ></span>
      </span>
    </span>
  </span>
{/snippet}

{#snippet themePreview(mode: ThemeMode, picked: boolean, key: string)}
  {#if mode === "system"}
    {@const width = widths[key] ?? 0}
    {@const cut = Math.round(width / 2)}
    <span
      class="liner-system-preview"
      data-theme-key={key}
      bind:this={previewEls[key]}
    >
      <span
        class="liner-system-preview__half liner-system-preview__half--left"
        style={`width:${cut}px`}
      >
        <span class="liner-system-preview__inner" style={`width:${width}px`}>
          {@render mockup(false, picked)}
        </span>
      </span>
      <span
        class="liner-system-preview__half liner-system-preview__half--right"
        style={`left:${cut}px`}
      >
        <span
          class="liner-system-preview__inner"
          style={`left:${-cut}px;width:${width}px`}
        >
          {@render mockup(true, picked)}
        </span>
      </span>
    </span>
  {:else}
    {@render mockup(mode === "dark", picked)}
  {/if}
{/snippet}

<div role="radiogroup" aria-label={label} class="liner-theme-picker">
  {#each options as option (option.value)}
    {@const picked = option.value === value}
    <button
      type="button"
      role="radio"
      aria-checked={picked}
      class="liner-theme-option"
      onclick={() => onChange?.(option.value)}
    >
      <span
        class="liner-theme-option__frame"
        class:liner-theme-option__frame--picked={picked}
      >
        <span class="liner-theme-option__preview">
          {@render themePreview(option.value, picked, option.value)}
        </span>
      </span>
      <span
        class="liner-theme-option__label"
        class:liner-theme-option__label--picked={picked}
      >
        {option.label}
      </span>
    </button>
  {/each}
</div>
