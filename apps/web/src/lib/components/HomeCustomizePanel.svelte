<script module lang="ts">
  import type { HomePrefs, HomeRowLayout, HomeSectionId } from "../preferences.ts";

  export type HomeLayoutPresetId = "stacked" | "bento" | "focus";

  export interface HomeLayoutPreset {
    id: HomeLayoutPresetId;
    name: string;
    description: string;
    hidden: HomeSectionId[];
    rows: Array<Array<{ id: HomeSectionId; span: number }>>;
  }

  export const HOME_LAYOUT_PRESETS: HomeLayoutPreset[] = [
    {
      id: "stacked",
      name: "Stacked",
      description: "One full-width section per row.",
      hidden: [],
      rows: [
        [{ id: "hero", span: 12 }],
        [{ id: "playlists", span: 12 }],
        [{ id: "recent", span: 12 }],
        [{ id: "featured", span: 12 }],
        [{ id: "offline", span: 12 }],
      ],
    },
    {
      id: "bento",
      name: "Bento",
      description: "Hero on top, playlists beside recent, featured beside offline.",
      hidden: [],
      rows: [
        [{ id: "hero", span: 12 }],
        [
          { id: "playlists", span: 7 },
          { id: "recent", span: 5 },
        ],
        [
          { id: "featured", span: 5 },
          { id: "offline", span: 7 },
        ],
      ],
    },
    {
      id: "focus",
      name: "Focus",
      description: "Just hero, recently played and your playlists.",
      hidden: ["featured", "offline"],
      rows: [
        [{ id: "hero", span: 12 }],
        [{ id: "recent", span: 12 }],
        [{ id: "playlists", span: 12 }],
      ],
    },
  ];

  export function applyLayoutPreset(
    home: HomePrefs,
    presetId: HomeLayoutPresetId,
    nextRowId: (rows: HomeRowLayout[]) => string,
  ): HomePrefs {
    const preset = HOME_LAYOUT_PRESETS.find((entry) => entry.id === presetId);
    if (!preset) return home;
    const rows: HomeRowLayout[] = [];
    for (const defs of preset.rows) {
      rows.push({
        id: nextRowId(rows),
        sections: defs.map((section) => ({ id: section.id, span: section.span })),
      });
    }
    return {
      ...home,
      rows,
      sectionOrder: rows.flatMap((row) => row.sections.map((section) => section.id)),
      hiddenSections: [...preset.hidden],
    };
  }

  export function matchesLayoutPreset(home: HomePrefs, preset: HomeLayoutPreset): boolean {
    if (home.rows.length !== preset.rows.length) return false;
    for (let rowIndex = 0; rowIndex < preset.rows.length; rowIndex++) {
      const actual = home.rows[rowIndex].sections;
      const expected = preset.rows[rowIndex];
      if (actual.length !== expected.length) return false;
      for (let cellIndex = 0; cellIndex < expected.length; cellIndex++) {
        if (actual[cellIndex].id !== expected[cellIndex].id || actual[cellIndex].span !== expected[cellIndex].span) {
          return false;
        }
      }
    }
    const hidden = new Set(home.hiddenSections);
    if (hidden.size !== preset.hidden.length) return false;
    return preset.hidden.every((id) => hidden.has(id));
  }

  export function activeLayoutPreset(home: HomePrefs): HomeLayoutPresetId | null {
    return HOME_LAYOUT_PRESETS.find((preset) => matchesLayoutPreset(home, preset))?.id ?? null;
  }
</script>

<script lang="ts">
  import Icon from "./Icon.svelte";
  import FluidSwitch from "./FluidSwitch.svelte";
  import type { HomePrefs, HomeSectionId, HomeWallpaperPrefs } from "../preferences.ts";

  let {
    tab,
    layoutAvailable,
    compact,
    homePrefs,
    fluidTheme,
    wallpaperUrl,
    wallpaperBusy,
    wallpaperError,
    sections,
    hasTrackArt,
    onTab,
    onClose,
    onPatchHome,
    onToggleSection,
    onShowAllSections,
    onApplyPreset,
    onAddRow,
    onPickWallpaper,
    onRemoveWallpaper,
    onResetWallpaper,
    onPatchWallpaper,
  }: {
    tab: "layout" | "wallpaper";
    layoutAvailable: boolean;
    compact: boolean;
    homePrefs: HomePrefs;
    fluidTheme: boolean;
    wallpaperUrl: string | null;
    wallpaperBusy: boolean;
    wallpaperError: string;
    sections: Array<{ id: HomeSectionId; label: string; hidden: boolean }>;
    hasTrackArt: boolean;
    onTab: (tab: "layout" | "wallpaper") => void;
    onClose: () => void;
    onPatchHome: (patch: Partial<HomePrefs>) => void;
    onToggleSection: (id: HomeSectionId) => void;
    onShowAllSections: () => void;
    onApplyPreset: (id: HomeLayoutPresetId) => void;
    onAddRow: () => void;
    onPickWallpaper: () => void;
    onRemoveWallpaper: () => void;
    onResetWallpaper: () => void;
    onPatchWallpaper: (patch: Partial<HomeWallpaperPrefs>) => void;
  } = $props();

  const heroSizeOptions: Array<{ value: HomePrefs["heroSize"]; label: string }> = [
    { value: "compact", label: "Compact" },
    { value: "default", label: "Default" },
    { value: "large", label: "Large" },
  ];
  const cardSizeOptions: Array<{ value: HomePrefs["cardSize"]; label: string }> = [
    { value: "compact", label: "Compact" },
    { value: "cozy", label: "Cozy" },
    { value: "spacious", label: "Spacious" },
  ];
  const columnOptions = [1, 2, 3, 4];

  const activePreset = $derived(activeLayoutPreset(homePrefs));
  const hiddenCount = $derived(sections.filter((section) => section.hidden).length);
  const wallpaper = $derived(homePrefs.wallpaper);

  function pct(value: number) {
    return `${Math.round(value * 100)}%`;
  }
</script>

{#snippet toggle(checked: boolean, label: string, onChange: (next: boolean) => void)}
  {#if fluidTheme}
    <FluidSwitch {checked} {label} onChange={onChange} />
  {:else}
    <button
      type="button"
      class="c-switch"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onclick={() => onChange(!checked)}
    ></button>
  {/if}
{/snippet}

{#snippet slider(label: string, value: number, min: number, max: number, step: number, display: string, onInput: (next: number) => void)}
  <label class="c-slider">
    <span class="c-slider-head"><span>{label}</span><output>{display}</output></span>
    <input
      type="range"
      {min}
      {max}
      {step}
      {value}
      aria-label={label}
      oninput={(event) => onInput(Number(event.currentTarget.value))}
    />
  </label>
{/snippet}

{#if compact}
  <button type="button" class="c-scrim" aria-label="Close customize panel" onclick={onClose}></button>
{/if}

<div
  class="c-panel"
  class:sheet={compact}
  role="dialog"
  aria-modal={compact ? "true" : undefined}
  aria-label="Customize Home"
  data-home-customize
  tabindex="-1"
>
  <div class="c-grab" aria-hidden="true"></div>
  <header class="c-head">
    <div class="c-tabs" role="tablist" aria-label="Customize Home">
      {#if layoutAvailable}
        <button
          type="button"
          role="tab"
          class="c-tab"
          class:active={tab === "layout"}
          aria-selected={tab === "layout"}
          onclick={() => onTab("layout")}
        >
          <Icon name="grid" size={15} />
          <span>Layout</span>
        </button>
      {/if}
      <button
        type="button"
        role="tab"
        class="c-tab"
        class:active={tab === "wallpaper" || !layoutAvailable}
        aria-selected={tab === "wallpaper" || !layoutAvailable}
        onclick={() => onTab("wallpaper")}
      >
        <Icon name="image" size={15} />
        <span>Wallpaper</span>
      </button>
    </div>
    <button type="button" class="c-close" aria-label="Close customize panel" onclick={onClose}>
      <Icon name="close" size={16} />
    </button>
  </header>

  <div class="c-body">
    {#if tab === "layout" && layoutAvailable}
      <section class="c-section">
        <div class="c-section-head">
          <h3>Sections</h3>
          {#if hiddenCount > 0}
            <button type="button" class="c-link" onclick={onShowAllSections}>Show all</button>
          {/if}
        </div>
        <p class="c-desc">Switch sections on or off. Hidden ones keep their spot and can return anytime.</p>
        <div class="c-list">
          {#each sections as section (section.id)}
            <div class="c-row" class:is-off={section.hidden}>
              <span class="c-row-copy">
                <span class="c-row-title">{section.label}</span>
                <span class="c-row-sub">{section.hidden ? "Hidden from Home" : "Visible on Home"}</span>
              </span>
              {@render toggle(!section.hidden, `Show ${section.label}`, () => onToggleSection(section.id))}
            </div>
          {/each}
        </div>
      </section>

      <section class="c-section">
        <h3>Quick layouts</h3>
        <p class="c-desc">Pick a starting point, then drag or customize any section.</p>
        <div class="c-presets">
          {#each HOME_LAYOUT_PRESETS as preset (preset.id)}
            <button
              type="button"
              class="c-preset"
              class:selected={activePreset === preset.id}
              aria-pressed={activePreset === preset.id}
              onclick={() => onApplyPreset(preset.id)}
            >
              <span class="c-preset-art" aria-hidden="true">
                {#each preset.rows as row}
                  <span class="c-preset-row">
                    {#each row as cell (cell.id)}
                      <span class="c-preset-cell" style="flex:{cell.span}"></span>
                    {/each}
                  </span>
                {/each}
              </span>
              <span class="c-preset-copy">
                <span class="c-preset-name">{preset.name}</span>
                <span class="c-preset-desc">{preset.description}</span>
              </span>
            </button>
          {/each}
        </div>
        <button type="button" class="c-btn ghost full" onclick={onAddRow}>
          <Icon name="plus" size={15} />
          <span>Add empty row</span>
        </button>
      </section>

      <section class="c-section">
        <h3>Style</h3>
        <div class="c-field">
          <span class="c-label">Hero size</span>
          <div class="c-seg" role="group" aria-label="Hero size">
            {#each heroSizeOptions as option (option.value)}
              <button
                type="button"
                class="c-seg-btn"
                class:selected={homePrefs.heroSize === option.value}
                aria-pressed={homePrefs.heroSize === option.value}
                onclick={() => onPatchHome({ heroSize: option.value })}
              >
                {option.label}
              </button>
            {/each}
          </div>
        </div>
        <div class="c-field">
          <span class="c-label">Card size</span>
          <div class="c-seg" role="group" aria-label="Card size">
            {#each cardSizeOptions as option (option.value)}
              <button
                type="button"
                class="c-seg-btn"
                class:selected={homePrefs.cardSize === option.value}
                aria-pressed={homePrefs.cardSize === option.value}
                onclick={() => onPatchHome({ cardSize: option.value })}
              >
                {option.label}
              </button>
            {/each}
          </div>
        </div>
        <div class="c-field">
          <span class="c-label">Playlist layout</span>
          <div class="c-seg" role="group" aria-label="Playlist layout">
            <button
              type="button"
              class="c-seg-btn"
              class:selected={homePrefs.playlistStyle === "grid"}
              aria-pressed={homePrefs.playlistStyle === "grid"}
              onclick={() => onPatchHome({ playlistStyle: "grid" })}
            >
              <Icon name="grid" size={13} />
              <span>Grid</span>
            </button>
            <button
              type="button"
              class="c-seg-btn"
              class:selected={homePrefs.playlistStyle === "list"}
              aria-pressed={homePrefs.playlistStyle === "list"}
              onclick={() => onPatchHome({ playlistStyle: "list" })}
            >
              <Icon name="list" size={13} />
              <span>List</span>
            </button>
          </div>
        </div>
        {#if homePrefs.playlistStyle === "grid"}
          <div class="c-field">
            <span class="c-label">Playlist columns</span>
            <div class="c-seg" role="group" aria-label="Playlist columns">
              {#each columnOptions as count (count)}
                <button
                  type="button"
                  class="c-seg-btn"
                  class:selected={homePrefs.columns === count}
                  aria-pressed={homePrefs.columns === count}
                  aria-label={`${count} column${count === 1 ? "" : "s"}`}
                  onclick={() => onPatchHome({ columns: count })}
                >
                  {count}
                </button>
              {/each}
            </div>
          </div>
        {/if}
        <div class="c-row">
          <span class="c-row-copy">
            <span class="c-row-title">Round album art</span>
            <span class="c-row-sub">Circular covers in Recently played and Featured</span>
          </span>
          {@render toggle(homePrefs.roundArt, "Round album art", (next) => onPatchHome({ roundArt: next }))}
        </div>
        <div class="c-row">
          <span class="c-row-copy">
            <span class="c-row-title">Quick actions</span>
            <span class="c-row-sub">Shuffle and search buttons under the Hero</span>
          </span>
          {@render toggle(homePrefs.showQuickActions, "Quick actions", (next) => onPatchHome({ showQuickActions: next }))}
        </div>
      </section>

      <p class="c-note">
        <Icon name="info" size={14} />
        <span>Large landscape screens use an adaptive grid for Home. Row and width edits show here and apply on portrait and tablet widths.</span>
      </p>
    {:else}
      <section class="c-section">
        <div class="c-row top">
          <span class="c-row-copy">
            <span class="c-row-title">Home wallpaper</span>
            <span class="c-row-sub">A background just for Home, never on other screens</span>
          </span>
          {@render toggle(wallpaper.enabled, "Enable Home wallpaper", (next) => onPatchWallpaper({ enabled: next }))}
        </div>
        {#if !wallpaper.enabled}
          <p class="c-desc">Turn it on to use your own image, a liquid image, or both together.</p>
          <div class="c-image-actions">
            <button
              type="button"
              class="c-btn small primary"
              disabled={wallpaperBusy}
              onclick={() => {
                onPatchWallpaper({ enabled: true });
                onPickWallpaper();
              }}
            >
              <Icon name="image" size={14} />
              <span>Choose image</span>
            </button>
          </div>
        {:else if !wallpaper.dynamic && !wallpaperUrl && !wallpaperBusy}
          <p class="c-warn" role="status">
            <Icon name="info" size={14} />
            <span>{wallpaper.imageId ? "Loading your saved image…" : "Choose an image below or turn on Liquid image."}</span>
          </p>
        {/if}
      </section>

      {#if wallpaper.enabled}
        <section class="c-section">
          <h3>Your image</h3>
          <div class="c-image-card">
            <div class="c-image-preview" class:has-image={!!wallpaperUrl}>
              {#if wallpaperUrl}
                <img src={wallpaperUrl} alt="" draggable="false" />
              {:else}
                <Icon name="image" size={22} />
              {/if}
            </div>
            <div class="c-image-copy">
              <span class="c-row-title">{wallpaperUrl ? "Custom wallpaper" : "No image yet"}</span>
              <span class="c-row-sub">
                {wallpaperBusy ? "Optimizing image…" : wallpaperUrl ? "Saved on this device" : "PNG, JPG or WebP"}
              </span>
              <div class="c-image-actions">
                <button type="button" class="c-btn small primary" disabled={wallpaperBusy} onclick={onPickWallpaper}>
                  <Icon name="image" size={14} />
                  <span>{wallpaperUrl ? "Replace" : "Choose image"}</span>
                </button>
                {#if wallpaperUrl}
                  <button type="button" class="c-btn small danger" disabled={wallpaperBusy} onclick={onRemoveWallpaper}>
                    <Icon name="trash" size={14} />
                    <span>Remove</span>
                  </button>
                {/if}
              </div>
            </div>
          </div>
          {#if wallpaperError}
            <p class="c-error" role="alert">{wallpaperError}</p>
          {/if}
        </section>

        <section class="c-section">
          <h3>Image adjustments</h3>
          {#if wallpaperUrl}
            <div class="c-sliders">
              {@render slider(
                "Blur",
                wallpaper.blur,
                0,
                30,
                1,
                `${Math.round(wallpaper.blur)}px`,
                (next) => onPatchWallpaper({ blur: next }),
              )}
              {@render slider(
                "Opacity",
                wallpaper.opacity,
                0.1,
                1,
                0.05,
                pct(wallpaper.opacity),
                (next) => onPatchWallpaper({ opacity: next }),
              )}
              {@render slider(
                "Dim",
                wallpaper.dim,
                0,
                0.9,
                0.05,
                pct(wallpaper.dim),
                (next) => onPatchWallpaper({ dim: next }),
              )}
              {@render slider(
                "Zoom",
                wallpaper.scale,
                1,
                1.6,
                0.02,
                pct(wallpaper.scale),
                (next) => onPatchWallpaper({ scale: next }),
              )}
            </div>
            <div class="c-field">
              <span class="c-label">Fit</span>
              <div class="c-seg" role="group" aria-label="Wallpaper fit">
                <button
                  type="button"
                  class="c-seg-btn"
                  class:selected={wallpaper.fit === "cover"}
                  aria-pressed={wallpaper.fit === "cover"}
                  onclick={() => onPatchWallpaper({ fit: "cover" })}
                >
                  Cover
                </button>
                <button
                  type="button"
                  class="c-seg-btn"
                  class:selected={wallpaper.fit === "contain"}
                  aria-pressed={wallpaper.fit === "contain"}
                  onclick={() => onPatchWallpaper({ fit: "contain" })}
                >
                  Contain
                </button>
              </div>
            </div>
          {:else}
            <p class="c-desc">Choose an image to unlock blur, opacity, dimming, zoom and fit.</p>
          {/if}
        </section>

        <section class="c-section">
          <h3>Liquid image</h3>
          <div class="c-row top">
            <span class="c-row-copy">
              <span class="c-row-title">Liquid image</span>
              <span class="c-row-sub">Turns the Home picture into a smoky, flowing background like the player</span>
            </span>
            {@render toggle(wallpaper.dynamic, "Liquid image", (next) => onPatchWallpaper({ dynamic: next }))}
          </div>
          {#if wallpaper.dynamic}
            {@render slider(
              "Liquid strength",
              wallpaper.dynamicOpacity,
              0.1,
              1,
              0.05,
              pct(wallpaper.dynamicOpacity),
              (next) => onPatchWallpaper({ dynamicOpacity: next }),
            )}
            <p class="c-desc">
              {wallpaperUrl
                ? "Your Home image flows like the player background. Playing a song brings its artwork to the screen."
                : hasTrackArt
                  ? "Following the song on Home. Play another track to watch the colors shift."
                  : "Play a song to bring its artwork to life. A soft gradient shows until then."}
            </p>
          {/if}
        </section>

        <div class="c-footer">
          <button type="button" class="c-btn ghost full" onclick={onResetWallpaper}>
            <Icon name="back" size={15} />
            <span>Reset wallpaper adjustments</span>
          </button>
        </div>
      {/if}
    {/if}
  </div>

  {#if compact}
    <footer class="c-foot">
      <button type="button" class="c-btn primary full" onclick={onClose}>Done</button>
    </footer>
  {/if}
</div>

<style>
  .c-scrim {
    position: fixed;
    inset: 0;
    z-index: 190;
    border: none;
    padding: 0;
    background: rgba(0, 0, 0, 0.46);
    backdrop-filter: blur(calc(4px * var(--bg-blur-scale, 1)));
    -webkit-backdrop-filter: blur(calc(4px * var(--bg-blur-scale, 1)));
    animation: c-fade 180ms ease both;
  }

  .c-panel {
    position: fixed;
    top: calc(72px + env(safe-area-inset-top, 0px));
    right: max(16px, env(safe-area-inset-right, 0px));
    bottom: 16px;
    z-index: 200;
    width: min(372px, calc(100vw - 32px));
    display: flex;
    flex-direction: column;
    min-height: 0;
    border-radius: 24px;
    border: 1px solid var(--chrome-fill-stronger);
    background: var(--popover-gradient);
    box-shadow: 0 26px 64px rgba(0, 0, 0, 0.55), inset 0 1px 0 var(--chrome-fill-strong);
    backdrop-filter: blur(calc(24px * var(--bg-blur-scale, 1)));
    -webkit-backdrop-filter: blur(calc(24px * var(--bg-blur-scale, 1)));
    overflow: hidden;
    animation: c-panel-in 280ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
  }

  .c-grab {
    display: none;
  }

  .c-panel:focus {
    outline: none;
  }

  .c-head {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 12px 12px 10px 14px;
    border-bottom: 1px solid var(--chrome-fill);
    flex-shrink: 0;
  }

  .c-tabs {
    display: flex;
    gap: 4px;
    padding: 4px;
    border-radius: 14px;
    background: var(--chrome-fill-soft);
    border: 1px solid var(--chrome-fill);
    flex: 1;
    min-width: 0;
  }

  .c-tab {
    flex: 1;
    min-height: 36px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    padding: 0 10px;
    border: none;
    border-radius: 10px;
    background: transparent;
    color: var(--text-2, #a4a49e);
    font: inherit;
    font-size: 13px;
    font-weight: 800;
    cursor: pointer;
    transition: background-color 160ms ease, color 160ms ease;
  }

  .c-tab.active {
    background: var(--chrome-fill-stronger);
    color: var(--text, #f2f2ee);
    box-shadow: inset 0 1px 0 var(--chrome-fill-strong);
  }

  .c-close {
    width: 36px;
    height: 36px;
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border: 1px solid var(--chrome-fill);
    border-radius: 50%;
    background: var(--chrome-fill);
    color: var(--text, #f2f2ee);
    cursor: pointer;
    transition: background-color 140ms ease, transform 120ms ease;
  }

  .c-close:active {
    transform: scale(0.92);
  }

  .c-body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 14px;
    display: flex;
    flex-direction: column;
    gap: 14px;
    scrollbar-width: thin;
    scrollbar-color: var(--chrome-fill-stronger) transparent;
  }

  .c-section {
    display: flex;
    flex-direction: column;
    gap: 9px;
    padding: 12px;
    border-radius: 18px;
    border: 1px solid var(--chrome-fill);
    background: var(--chrome-fill-soft);
  }

  .c-section h3 {
    margin: 0;
    font-size: 13px;
    font-weight: 800;
    letter-spacing: 0.01em;
    color: var(--text, #f2f2ee);
  }

  .c-section-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .c-link {
    border: none;
    background: transparent;
    padding: 4px 6px;
    border-radius: 8px;
    color: var(--text, #f2f2ee);
    font: inherit;
    font-size: 12px;
    font-weight: 800;
    text-decoration: underline;
    text-underline-offset: 3px;
    cursor: pointer;
  }

  .c-desc {
    margin: 0;
    font-size: 12px;
    line-height: 1.4;
    color: var(--text-2, #8c8c87);
  }

  .c-warn {
    display: flex;
    align-items: flex-start;
    gap: 7px;
    margin: 2px 0 0;
    padding: 8px 10px;
    border-radius: 11px;
    border: 1px solid var(--chrome-fill-strong);
    background: var(--chrome-fill);
    color: var(--text-2, #a4a49e);
    font-size: 12px;
    line-height: 1.35;
  }

  .c-warn :global(svg) {
    flex-shrink: 0;
    margin-top: 1px;
  }

  .c-error {
    margin: 0;
    padding: 8px 10px;
    border-radius: 11px;
    border: 1px solid rgba(255, 120, 110, 0.28);
    background: rgba(255, 80, 70, 0.08);
    color: var(--danger-text, #ff9d96);
    font-size: 12px;
    line-height: 1.35;
  }

  .c-list {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .c-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    min-height: 44px;
    padding: 8px 10px;
    border-radius: 13px;
    border: 1px solid var(--chrome-fill);
    background: var(--chrome-fill-soft);
  }

  .c-row.top {
    align-items: flex-start;
  }

  .c-row.is-off .c-row-title {
    color: var(--text-2, #a4a49e);
  }

  .c-row-copy {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .c-row-title {
    font-size: 13px;
    font-weight: 800;
    color: var(--text, #f2f2ee);
  }

  .c-row-sub {
    font-size: 11.5px;
    line-height: 1.3;
    color: var(--text-2, #8c8c87);
  }

  .c-presets {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .c-preset {
    display: flex;
    align-items: center;
    gap: 11px;
    width: 100%;
    padding: 9px 10px;
    border-radius: 13px;
    border: 1px solid var(--chrome-fill);
    background: var(--chrome-fill-soft);
    color: inherit;
    text-align: left;
    font: inherit;
    cursor: pointer;
    transition: border-color 150ms ease, background-color 150ms ease, transform 120ms ease;
  }

  .c-preset:active {
    transform: scale(0.985);
  }

  .c-preset.selected {
    border-color: var(--text, #f2f2ee);
    background: var(--chrome-fill-strong);
  }

  .c-preset-art {
    width: 46px;
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    gap: 3px;
    padding: 6px;
    border-radius: 8px;
    background: var(--chrome-fill-soft);
    border: 1px solid var(--chrome-fill);
  }

  .c-preset-row {
    display: flex;
    gap: 3px;
    height: 5px;
  }

  .c-preset-cell {
    border-radius: 2px;
    background: var(--text-2, #a4a49e);
    opacity: 0.75;
  }

  .c-preset.selected .c-preset-cell {
    background: var(--text, #f2f2ee);
    opacity: 1;
  }

  .c-preset-copy {
    display: flex;
    flex-direction: column;
    gap: 1px;
    min-width: 0;
  }

  .c-preset-name {
    font-size: 13px;
    font-weight: 800;
    color: var(--text, #f2f2ee);
  }

  .c-preset-desc {
    font-size: 11.5px;
    line-height: 1.3;
    color: var(--text-2, #8c8c87);
  }

  .c-field {
    display: flex;
    flex-direction: column;
    gap: 5px;
    min-width: 0;
  }

  .c-label {
    font-size: 10px;
    font-weight: 800;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--text-2, #8c8c87);
  }

  .c-seg {
    display: flex;
    flex-wrap: wrap;
    gap: 3px;
    padding: 3px;
    border-radius: 12px;
    background: var(--chrome-fill-soft);
    border: 1px solid var(--chrome-fill);
  }

  .c-seg-btn {
    flex: 1;
    min-width: 0;
    min-height: 32px;
    padding: 0 8px;
    border: none;
    border-radius: 9px;
    background: transparent;
    color: var(--text-2, #a4a49e);
    font: inherit;
    font-size: 12px;
    font-weight: 700;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    white-space: nowrap;
    cursor: pointer;
    transition: background-color 140ms ease, color 140ms ease;
  }

  .c-seg-btn.selected {
    background: var(--chrome-fill-stronger);
    color: var(--text, #f2f2ee);
    box-shadow: inset 0 1px 0 var(--chrome-fill-strong);
  }

  .c-switch {
    position: relative;
    width: 44px;
    height: 26px;
    padding: 0;
    flex-shrink: 0;
    border: none;
    border-radius: 13px;
    background: var(--chrome-fill-stronger);
    cursor: pointer;
    transition: background-color 160ms ease;
  }

  .c-switch::after {
    content: "";
    position: absolute;
    top: 3px;
    left: 3px;
    width: 20px;
    height: 20px;
    border-radius: 50%;
    background: var(--accent, #f2f2ee);
    transition: transform 160ms cubic-bezier(0.2, 0, 0, 1), background-color 160ms ease;
  }

  .c-switch[aria-checked="true"] {
    background: var(--accent, #f2f2ee);
  }

  .c-switch[aria-checked="true"]::after {
    transform: translateX(18px);
    background: var(--on-accent, #0a0a0a);
  }

  .c-image-card {
    display: flex;
    align-items: center;
    gap: 11px;
  }

  .c-image-preview {
    width: 76px;
    height: 76px;
    flex-shrink: 0;
    display: grid;
    place-items: center;
    border-radius: 14px;
    border: 1px dashed var(--chrome-fill-stronger);
    background: var(--chrome-fill-soft);
    color: var(--text-2, #8c8c87);
    overflow: hidden;
  }

  .c-image-preview.has-image {
    border-style: solid;
    border-color: var(--chrome-fill-strong);
  }

  .c-image-preview img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .c-image-copy {
    display: flex;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
    flex: 1;
  }

  .c-image-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 5px;
  }

  .c-sliders {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .c-slider {
    display: flex;
    flex-direction: column;
    gap: 1px;
    cursor: pointer;
  }

  .c-slider-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    font-size: 12px;
    font-weight: 700;
    color: var(--text, #f2f2ee);
  }

  .c-slider-head output {
    font-size: 11.5px;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
    color: var(--text-2, #a4a49e);
  }

  .c-slider input[type="range"] {
    -webkit-appearance: none;
    appearance: none;
    width: 100%;
    height: 30px;
    margin: 0;
    background: transparent;
    cursor: pointer;
  }

  .c-slider input[type="range"]::-webkit-slider-runnable-track {
    height: 6px;
    border-radius: 6px;
    background: var(--chrome-fill-stronger);
    border: 1px solid var(--chrome-fill);
  }

  .c-slider input[type="range"]::-webkit-slider-thumb {
    -webkit-appearance: none;
    appearance: none;
    width: 22px;
    height: 22px;
    margin-top: -9px;
    border-radius: 50%;
    border: none;
    background: var(--accent, #f2f2ee);
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.35), inset 0 1px 0 rgba(255, 255, 255, 0.45);
  }

  .c-slider input[type="range"]::-moz-range-track {
    height: 6px;
    border-radius: 6px;
    background: var(--chrome-fill-stronger);
  }

  .c-slider input[type="range"]::-moz-range-thumb {
    width: 22px;
    height: 22px;
    border-radius: 50%;
    border: none;
    background: var(--accent, #f2f2ee);
  }

  .c-slider input[type="range"]:focus-visible {
    outline: 2px solid var(--accent, #f2f2ee);
    outline-offset: 2px;
    border-radius: 8px;
  }

  .c-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    min-height: 40px;
    padding: 0 14px;
    border-radius: 12px;
    border: 1px solid var(--chrome-fill-strong);
    background: var(--chrome-fill);
    color: var(--text, #f2f2ee);
    font: inherit;
    font-size: 13px;
    font-weight: 800;
    cursor: pointer;
    transition: background-color 150ms ease, transform 120ms ease, opacity 140ms ease;
  }

  .c-btn:active:not(:disabled) {
    transform: scale(0.97);
  }

  .c-btn:disabled {
    opacity: 0.45;
    cursor: default;
  }

  .c-btn.small {
    min-height: 34px;
    padding: 0 10px;
    font-size: 12px;
    border-radius: 10px;
  }

  .c-btn.full {
    width: 100%;
  }

  .c-btn.primary {
    background: var(--accent, #f2f2ee);
    color: var(--on-accent, #0a0a0a);
    border-color: transparent;
  }

  .c-btn.ghost {
    background: var(--chrome-fill-soft);
  }

  .c-btn.danger {
    color: var(--danger-text, #ff9d96);
    border-color: rgba(255, 120, 110, 0.26);
  }

  .c-footer {
    padding-top: 2px;
  }

  .c-note {
    display: flex;
    align-items: flex-start;
    gap: 7px;
    margin: 0;
    padding: 0 4px 4px;
    font-size: 11.5px;
    line-height: 1.4;
    color: var(--text-2, #8c8c87);
  }

  .c-note :global(svg) {
    flex-shrink: 0;
    margin-top: 1px;
  }

  .c-foot {
    flex-shrink: 0;
    padding: 10px 14px calc(12px + env(safe-area-inset-bottom, 0px));
    border-top: 1px solid var(--chrome-fill);
    background: var(--chrome-fill-soft);
  }

  .c-panel.sheet {
    top: auto;
    left: 0;
    right: 0;
    bottom: 0;
    width: auto;
    max-height: min(86dvh, 760px);
    border-radius: 26px 26px 0 0;
    border-bottom: none;
    animation: c-sheet-in 320ms cubic-bezier(0.22, 1, 0.36, 1) both;
  }

  .c-panel.sheet .c-grab {
    display: block;
    width: 40px;
    height: 4px;
    margin: 9px auto 1px;
    border-radius: 4px;
    background: var(--chrome-fill-stronger);
    flex-shrink: 0;
  }

  .c-panel.sheet .c-head {
    padding-top: 8px;
  }

  .c-panel.sheet .c-body {
    padding-bottom: 16px;
  }

  @media (hover: hover) and (pointer: fine) {
    .c-btn:hover:not(:disabled),
    .c-close:hover {
      background: var(--chrome-fill-stronger);
    }

    .c-btn.primary:hover:not(:disabled) {
      background: var(--accent, #f2f2ee);
    }

    .c-preset:hover {
      background: var(--chrome-fill);
      border-color: var(--chrome-fill-strong);
    }

    .c-tab:hover {
      color: var(--text, #f2f2ee);
    }
  }

  @media (pointer: coarse) {
    .c-seg-btn {
      min-height: 40px;
    }

    .c-slider input[type="range"] {
      height: 38px;
    }

    .c-tab {
      min-height: 42px;
    }
  }

  @keyframes c-panel-in {
    from {
      opacity: 0;
      transform: translate3d(18px, 0, 0) scale(0.98);
    }
    to {
      opacity: 1;
      transform: none;
    }
  }

  @keyframes c-sheet-in {
    from {
      transform: translate3d(0, 100%, 0);
    }
    to {
      transform: none;
    }
  }

  @keyframes c-fade {
    from {
      opacity: 0;
    }
    to {
      opacity: 1;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .c-panel,
    .c-scrim {
      animation: none;
    }

    .c-btn,
    .c-preset,
    .c-close,
    .c-tab,
    .c-seg-btn,
    .c-switch,
    .c-switch::after {
      transition: none;
    }
  }
</style>
