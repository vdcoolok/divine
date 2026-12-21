<script lang="ts">
  import SonoraIcon from './SonoraIcon.svelte';
  import { SONORA_BUNDLED_THEMES, SONORA_ROUNDING_RADII, resolveSonoraTheme } from './themes';
  import {
    SONORA_CUSTOMIZATION_OPTIONS,
    SONORA_DEFAULT_OPTIONS,
    type SonoraOptions,
    type SonoraThemeOverrides,
  } from './types';

  let {
    options,
    overrides = {},
    onchange,
    onoverrideschange,
    onclose,
    dark = true,
  }: {
    options: SonoraOptions;
    overrides?: SonoraThemeOverrides;
    onchange: (next: SonoraOptions) => void;
    onoverrideschange?: (next: SonoraThemeOverrides) => void;
    onclose: () => void;
    dark?: boolean;
  } = $props();

  const groups = $derived.by(() => {
    const map = new Map<string, typeof SONORA_CUSTOMIZATION_OPTIONS>();
    for (const option of SONORA_CUSTOMIZATION_OPTIONS) {
      const list = map.get(option.group) ?? [];
      list.push(option);
      map.set(option.group, list);
    }
    return Array.from(map.entries());
  });

  const activeTheme = $derived(resolveSonoraTheme(options.theme, dark, options.rounding, options.fontSize));

  function getValue(id: string): unknown {
    const parts = id.split('.');
    let cursor: unknown = options;
    for (const part of parts) {
      if (cursor && typeof cursor === 'object' && part in (cursor as Record<string, unknown>)) {
        cursor = (cursor as Record<string, unknown>)[part];
      } else {
        return undefined;
      }
    }
    return cursor;
  }

  function setValue(id: string, value: unknown) {
    const parts = id.split('.');
    if (parts.length === 1) {
      onchange({ ...options, [id]: value } as SonoraOptions);
      return;
    }
    const [group, key] = parts;
    const currentGroup = (options as unknown as Record<string, Record<string, unknown>>)[group] ?? {};
    onchange({
      ...options,
      [group]: { ...currentGroup, [key]: value },
    } as SonoraOptions);
  }

  function setOverride(key: 'radius' | 'fontSize', value: number) {
    onoverrideschange?.({ ...overrides, [key]: value });
  }

  function resetAll() {
    onchange({ ...SONORA_DEFAULT_OPTIONS });
    onoverrideschange?.({});
  }

  const themeChoices = $derived([
    { id: 'dark', name: 'Dark', author: 'Sonora', swatch: '#0b0b0b' },
    { id: 'light', name: 'Light', author: 'Sonora', swatch: '#fafafa' },
    ...SONORA_BUNDLED_THEMES.map((theme) => ({
      id: theme.id,
      name: theme.name,
      author: theme.author,
      swatch: theme.palette.background,
    })),
  ]);
</script>

<div class="sonora-settings" data-testid="sonora-settings" role="dialog" aria-label="Sonora settings">
  <button type="button" class="sonora-settings-backdrop" aria-label="Close settings" onclick={onclose}></button>
  <div class="sonora-settings-panel">
    <header class="sonora-settings-header">
      <div>
        <h2>Settings</h2>
        <p class="sonora-settings-sub">Sonora player · appearance, bar, lyrics, playback</p>
      </div>
      <div class="sonora-settings-header-actions">
        <button type="button" class="sonora-settings-reset" onclick={resetAll}>Reset</button>
        <button type="button" class="sonora-iconbtn" aria-label="Close settings" title="Close" onclick={onclose}>
          <SonoraIcon name="x" size={18} />
        </button>
      </div>
    </header>

    <div class="sonora-settings-scroll">
      <section class="sonora-settings-section">
        <h3>Theme</h3>
        <div class="sonora-theme-grid">
          {#each themeChoices as theme (`${theme.id}`)}
            <button
              type="button"
              class="sonora-theme-swatch"
              data-active={options.theme === theme.id}
              aria-pressed={options.theme === theme.id}
              title={`${theme.name} — ${theme.author}`}
              onclick={() => setValue('theme', theme.id)}
            >
              <span class="sonora-theme-chip" style={`background: ${theme.swatch};`}></span>
              <span class="sonora-theme-name">{theme.name}</span>
              <span class="sonora-theme-author">{theme.author}</span>
            </button>
          {/each}
        </div>
        <div class="sonora-settings-inline">
          <span class="sonora-settings-inline-label">Preview</span>
          <span class="sonora-theme-preview" style={`--preview-bg: ${activeTheme.palette.background}; --preview-fg: ${activeTheme.palette.foreground}; --preview-primary: ${activeTheme.palette.primary}; --preview-border: ${activeTheme.palette.border};`}>
            <span class="sonora-theme-preview-bar"></span>
            <span class="sonora-theme-preview-bar sonora-theme-preview-bar--accent"></span>
            <span class="sonora-theme-preview-dot"></span>
          </span>
        </div>
        <div class="sonora-settings-override-row">
          <label>
            <span>Corner radius</span>
            <input
              type="range"
              min="0"
              max="24"
              step="1"
              value={overrides.radius ?? SONORA_ROUNDING_RADII[options.rounding] ?? 6}
              oninput={(event) => setOverride('radius', Number((event.currentTarget as HTMLInputElement).value))}
            />
            <span class="sonora-settings-value">{overrides.radius ?? SONORA_ROUNDING_RADII[options.rounding] ?? 6}px</span>
          </label>
          <label>
            <span>Font size</span>
            <input
              type="range"
              min="10"
              max="24"
              step="1"
              value={overrides.fontSize ?? options.fontSize}
              oninput={(event) => setOverride('fontSize', Number((event.currentTarget as HTMLInputElement).value))}
            />
            <span class="sonora-settings-value">{overrides.fontSize ?? options.fontSize}px</span>
          </label>
        </div>
      </section>

      {#each groups as [group, entries] (group)}
        <section class="sonora-settings-section">
          <h3>{group}</h3>
          {#each entries as option (option.id)}
            <div class="sonora-settings-row" data-type={option.type}>
              <div class="sonora-settings-label">
                <span>{option.label}</span>
                {#if option.description}
                  <span class="sonora-settings-hint">{option.description}</span>
                {/if}
              </div>
              {#if option.type === 'select'}
                <select
                  class="sonora-select"
                  value={String(getValue(option.id) ?? option.default ?? '')}
                  onchange={(event) => setValue(option.id, (event.currentTarget as HTMLSelectElement).value)}
                >
                  {#each option.options ?? [] as opt (opt.value)}
                    <option value={opt.value}>{opt.label}</option>
                  {/each}
                </select>
              {:else if option.type === 'toggle'}
                <button
                  type="button"
                  class="sonora-toggle"
                  class:sonora-toggle--on={Boolean(getValue(option.id))}
                  role="switch"
                  aria-checked={Boolean(getValue(option.id))}
                  aria-label={option.label}
                  onclick={() => setValue(option.id, !Boolean(getValue(option.id)))}
                >
                  <span class="sonora-toggle-knob"></span>
                </button>
              {:else if option.type === 'range'}
                <div class="sonora-settings-range">
                  <input
                    type="range"
                    min={option.min ?? 0}
                    max={option.max ?? 100}
                    step={option.step ?? 1}
                    value={Number(getValue(option.id) ?? option.default ?? 0)}
                    oninput={(event) => setValue(option.id, Number((event.currentTarget as HTMLInputElement).value))}
                  />
                  <span class="sonora-settings-value">
                    {Number(getValue(option.id) ?? option.default ?? 0).toFixed(
                      (option.step ?? 1) < 1 ? String(option.step).split('.')[1]?.length ?? 2 : 0,
                    )}
                  </span>
                </div>
              {:else if option.type === 'number'}
                <input
                  class="sonora-number"
                  type="number"
                  min={option.min ?? 0}
                  max={option.max ?? 999}
                  step={option.step ?? 1}
                  value={Number(getValue(option.id) ?? option.default ?? 0)}
                  oninput={(event) => setValue(option.id, Number((event.currentTarget as HTMLInputElement).value))}
                />
              {:else}
                <span class="sonora-settings-value">{String(getValue(option.id) ?? '')}</span>
              {/if}
            </div>
          {/each}
        </section>
      {/each}
    </div>
  </div>
</div>
