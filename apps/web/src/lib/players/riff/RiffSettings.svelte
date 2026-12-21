<script lang="ts">
  import {
    RIFF_ACCENTS,
    RIFF_ADVANCED_SETTINGS,
    RIFF_APP_ICONS,
    RIFF_CUSTOM_THEME_MAX_BYTES,
    RIFF_EASINGS,
    RIFF_FONTS,
    RIFF_PALETTE_STYLES,
    riffIconRows,
    type RiffCustomThemeEntry,
    type RiffSettings,
  } from "./themes.ts";
  import type { RiffAdvKey, RiffFont, RiffLyricsEase, RiffLyricsMode, RiffLyricsWordStyle, RiffPaletteStyle, RiffThemeMode, RiffVizStyle } from "./themes.ts";

  let {
    settings = $bindable(),
    customThemes = $bindable([] as RiffCustomThemeEntry[]),
    activeTab = $bindable("appearance"),
    onClose,
  }: {
    settings: RiffSettings;
    customThemes: RiffCustomThemeEntry[];
    activeTab?: string;
    onClose?: () => void;
  } = $props();

  const icons = riffIconRows();
  const tabs = [
    { id: "appearance", label: "Appearance" },
    { id: "lyrics", label: "Lyrics" },
    { id: "visualizer", label: "Visualizer" },
    { id: "themes", label: "CSS Themes" },
    { id: "advanced", label: "Advanced" },
  ];

  let themeError = $state("");
  let fileInput: HTMLInputElement | undefined = $state();

  function updateAdv(key: RiffAdvKey, value: boolean) {
    settings.adv = { ...settings.adv, [key]: value };
  }

  function setAdv(key: RiffAdvKey) {
    updateAdv(key, !settings.adv[key]);
  }

  async function importThemeFile(event: Event) {
    themeError = "";
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    if (file.size > RIFF_CUSTOM_THEME_MAX_BYTES) {
      themeError = "CSS theme is larger than the 2 MB Riff limit.";
      return;
    }
    const css = await file.text();
    const entry: RiffCustomThemeEntry = {
      id: `ct_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      name: file.name.replace(/\.css$/i, "").slice(0, 48) || "Custom theme",
      css,
      enabled: customThemes.length === 0,
      createdAt: Date.now(),
    };
    customThemes = [...customThemes, entry];
  }

  function toggleTheme(id: string) {
    customThemes = customThemes.map((entry) => (entry.id === id ? { ...entry, enabled: !entry.enabled } : entry));
  }

  function removeTheme(id: string) {
    customThemes = customThemes.filter((entry) => entry.id !== id);
  }
</script>

<aside class="riff-settings" aria-label="Riff settings">
  <header class="settings-head">
    <div>
      <h2>Settings</h2>
      <p class="settings-sub">Riff customizer · ported from Riff</p>
    </div>
    <button class="icon-btn" type="button" aria-label="Close settings" onclick={() => onClose?.()}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6 6 18M6 6l12 12" /></svg>
    </button>
  </header>

  <nav class="settings-tabs" role="tablist">
    {#each tabs as tab (tab.id)}
      <button
        type="button"
        role="tab"
        aria-selected={activeTab === tab.id}
        class="settings-tab"
        class:active={activeTab === tab.id}
        onclick={() => (activeTab = tab.id)}>{tab.label}</button
      >
    {/each}
  </nav>

  <div class="settings-body">
    {#if activeTab === "appearance"}
      <section class="setting-block">
        <span class="setting-name">Theme mode</span>
        <div class="segmented">
          {#each [["light", "Light"], ["dark", "Dark"], ["auto", "Auto (album)"]] as [value, label] (value)}
            <button
              type="button"
              class="seg-btn"
              class:active={settings.themeMode === value}
              onclick={() => (settings.themeMode = value as RiffThemeMode)}>{label}</button
            >
          {/each}
        </div>
      </section>

      <section class="setting-block">
        <div class="setting-top">
          <span class="setting-name">Palette style</span>
        </div>
        <select class="pill-select" value={settings.paletteStyle} onchange={(e) => (settings.paletteStyle = (e.currentTarget as HTMLSelectElement).value as RiffPaletteStyle)}>
          {#each Object.entries(RIFF_PALETTE_STYLES) as [id, spec] (id)}
            <option value={id}>{spec.label}</option>
          {/each}
        </select>
      </section>

      <section class="setting-block">
        <div class="setting-top">
          <span class="setting-name">Accent color</span>
          <span class="setting-value">{settings.accent.toUpperCase()}</span>
        </div>
        <div class="swatches">
          {#each RIFF_ACCENTS as swatch (swatch.color)}
            <button
              type="button"
              class="swatch"
              class:active={settings.accent.toLowerCase() === swatch.color.toLowerCase()}
              style="background:{swatch.color}"
              title={swatch.name}
              aria-label={swatch.name}
              onclick={() => (settings.accent = swatch.color)}
            ></button>
          {/each}
          <label class="swatch custom-swatch" title="Choose custom color">
            <input type="color" value={settings.accent} oninput={(e) => (settings.accent = (e.currentTarget as HTMLInputElement).value)} />
            <span>+</span>
          </label>
        </div>
      </section>

      <section class="setting-block">
        <div class="setting-top">
          <span class="setting-name">Theme intensity</span>
          <span class="setting-value">{settings.intensity}%</span>
        </div>
        <input type="range" class="pill-range" min="0" max="100" step="1" bind:value={settings.intensity} />
        <div class="setting-hints"><span>Monochrome</span><span>Colored</span></div>
      </section>

      <section class="setting-block">
        <div class="setting-top">
          <span class="setting-name">Theme brightness</span>
          <span class="setting-value">{settings.brightness}%</span>
        </div>
        <input type="range" class="pill-range" min="0" max="100" step="1" bind:value={settings.brightness} />
        <div class="setting-hints"><span>Dark</span><span>Default</span><span>Bright</span></div>
      </section>

      <section class="setting-block">
        <div class="setting-top">
          <span class="setting-name">Monochrome brightness</span>
          <span class="setting-value">{settings.monoBrightness}%</span>
        </div>
        <input type="range" class="pill-range" min="10" max="100" step="1" bind:value={settings.monoBrightness} />
      </section>

      <section class="setting-block">
        <span class="setting-name">App icon</span>
        <div class="icon-grid">
          {#each icons as icon (icon.id)}
            <button
              type="button"
              class="icon-tile"
              class:active={settings.appIcon === icon.id}
              title={icon.label}
              aria-label={icon.label}
              onclick={() => (settings.appIcon = icon.id)}
            >
              {#if icon.src}
                <img src={icon.src} alt={icon.label} draggable="false" />
              {:else}
                <span class="icon-missing">{icon.label.slice(0, 2)}</span>
              {/if}
              <span>{icon.label}</span>
            </button>
          {/each}
        </div>
      </section>

      <section class="setting-block">
        <span class="setting-name">Font</span>
        <div class="segmented">
          {#each Object.entries(RIFF_FONTS) as [id, spec] (id)}
            <button type="button" class="seg-btn" class:active={settings.font === id} onclick={() => (settings.font = id as RiffFont)}
              >{spec.label}</button
            >
          {/each}
        </div>
      </section>

      <section class="setting-block">
        <div class="setting-top">
          <span class="setting-name">Font weight</span>
          <span class="setting-value">{settings.fontWeight}</span>
        </div>
        <input type="range" class="pill-range" min="200" max="800" step="100" bind:value={settings.fontWeight} />
      </section>

      <section class="setting-block">
        <div class="setting-top">
          <span class="setting-name">Font scale</span>
          <span class="setting-value">{settings.fontScale}%</span>
        </div>
        <input type="range" class="pill-range" min="80" max="150" step="5" bind:value={settings.fontScale} />
      </section>

      <section class="setting-block">
        <div class="setting-top">
          <span class="setting-name">Corner radius</span>
          <span class="setting-value">{settings.cornerRadius}px</span>
        </div>
        <input type="range" class="pill-range" min="0" max="28" step="1" bind:value={settings.cornerRadius} />
      </section>

      <section class="setting-block">
        <span class="setting-name">Now Playing toolbar align</span>
        <div class="segmented">
          <button type="button" class="seg-btn" class:active={settings.npAlign === "left"} onclick={() => (settings.npAlign = "left")}>Left</button>
          <button type="button" class="seg-btn" class:active={settings.npAlign === "center"} onclick={() => (settings.npAlign = "center")}>Center</button>
        </div>
      </section>
    {:else if activeTab === "lyrics"}
      <section class="setting-block">
        <span class="setting-name">Lyrics mode</span>
        <div class="segmented">
          <button type="button" class="seg-btn" class:active={settings.lyricsMode === "line"} onclick={() => (settings.lyricsMode = "line" as RiffLyricsMode)}>Line</button>
          <button type="button" class="seg-btn" class:active={settings.lyricsMode === "word"} onclick={() => (settings.lyricsMode = "word" as RiffLyricsMode)}>Word</button>
        </div>
      </section>

      <section class="setting-block">
        <span class="setting-name">Word mode style</span>
        <div class="segmented">
          <button type="button" class="seg-btn" class:active={settings.lyricsWordStyle === "gradient"} onclick={() => (settings.lyricsWordStyle = "gradient" as RiffLyricsWordStyle)}>Gradient</button>
          <button type="button" class="seg-btn" class:active={settings.lyricsWordStyle === "words"} onclick={() => (settings.lyricsWordStyle = "words" as RiffLyricsWordStyle)}>Words</button>
        </div>
        <p class="setting-hint">How the active line is highlighted in Word mode.</p>
      </section>

      <section class="setting-block">
        <span class="setting-name">Animation easing</span>
        <select class="pill-select" value={settings.lyricsEase} onchange={(e) => (settings.lyricsEase = (e.currentTarget as HTMLSelectElement).value as RiffLyricsEase)}>
          {#each RIFF_EASINGS as item (item.id)}
            <option value={item.id}>{item.label}</option>
          {/each}
        </select>
      </section>

      <section class="setting-block">
        <div class="setting-top">
          <span class="setting-name">Lyrics animation speed</span>
          <span class="setting-value">{settings.lyricsSpeed.toFixed(1)}x</span>
        </div>
        <input type="range" class="pill-range" min="0.5" max="2.5" step="0.1" bind:value={settings.lyricsSpeed} />
        <div class="setting-hints"><span>0.5x (Slow)</span><span>1.0x (Normal)</span><span>2.5x (Fast)</span></div>
      </section>

      <section class="setting-block">
        <div class="setting-top">
          <span class="setting-name">Gradient tightness</span>
          <span class="setting-value">{settings.lyricsGradientTightness}%</span>
        </div>
        <input type="range" class="pill-range" min="2" max="24" step="2" bind:value={settings.lyricsGradientTightness} />
        <div class="setting-hints"><span>2% (Sharp)</span><span>Default</span><span>24% (Soft)</span></div>
      </section>

      <section class="setting-block">
        <div class="setting-top">
          <span class="setting-name">Lyrics timing offset</span>
          <span class="setting-value">{settings.lyricsOffsetMs > 0 ? "+" : ""}{settings.lyricsOffsetMs} ms</span>
        </div>
        <input type="range" class="pill-range" min="-5000" max="5000" step="50" bind:value={settings.lyricsOffsetMs} />
      </section>

      <section class="setting-block">
        <span class="setting-name">Lyrics provider preferences</span>
        <div class="setting-row">
          <span class="setting-hint">Preferred source</span>
          <select class="pill-select" disabled value="auto">
            <option value="auto">Auto (host-provided)</option>
            <option value="lrclib">LRCLIB</option>
            <option value="musixmatch">Musixmatch</option>
            <option value="kugou">Kugou LRC</option>
            <option value="netease">NetEase</option>
            <option value="genius">Genius</option>
          </select>
        </div>
        <p class="setting-hint">Riff resolves providers natively; Divine supplies the parsed lyrics lines.</p>
      </section>
    {:else if activeTab === "visualizer"}
      <section class="setting-block">
        <span class="setting-name">Visualizer style</span>
        <div class="segmented">
          <button type="button" class="seg-btn" class:active={settings.vizStyle === "bars"} onclick={() => (settings.vizStyle = "bars" as RiffVizStyle)}>Bars</button>
          <button type="button" class="seg-btn" class:active={settings.vizStyle === "wave"} onclick={() => (settings.vizStyle = "wave" as RiffVizStyle)}>Wave</button>
          <button type="button" class="seg-btn" class:active={settings.vizStyle === "swift"} onclick={() => (settings.vizStyle = "swift" as RiffVizStyle)}>Swift</button>
        </div>
        <p class="setting-hint">Choose between equalizer bars, connected liquid wave, or Swift.</p>
      </section>

      <section class="setting-block">
        <div class="setting-top">
          <span class="setting-name">Sensitivity</span>
          <span class="setting-value">{settings.vizSensitivity}%</span>
        </div>
        <input type="range" class="pill-range" min="10" max="200" step="5" bind:value={settings.vizSensitivity} />
      </section>

      <section class="setting-block">
        <div class="setting-top">
          <span class="setting-name">Smoothing</span>
          <span class="setting-value">{settings.vizSmooth}%</span>
        </div>
        <input type="range" class="pill-range" min="0" max="95" step="5" bind:value={settings.vizSmooth} />
      </section>

      <section class="setting-block">
        <div class="setting-top">
          <span class="setting-name">Visualizer opacity</span>
          <span class="setting-value">{settings.vizOpacity}%</span>
        </div>
        <input type="range" class="pill-range" min="0" max="100" step="5" bind:value={settings.vizOpacity} />
      </section>

      <section class="setting-block">
        <div class="setting-row">
          <div>
            <span class="setting-name">Connected wave</span>
            <p class="setting-hint">Join wave points into a smooth liquid surface.</p>
          </div>
          <button type="button" class="switch" class:on={settings.vizConnected} aria-pressed={settings.vizConnected} onclick={() => (settings.vizConnected = !settings.vizConnected)}><span></span></button>
        </div>
      </section>
    {:else if activeTab === "themes"}
      <section class="setting-block">
        <span class="setting-name">Custom CSS themes</span>
        <p class="setting-hint">Riff imports stylesheets up to 2 MB, lists them, and toggles them on or off. Files are stored locally in the browser.</p>
        <button type="button" class="pill-btn primary" onclick={() => fileInput?.click()}>Import CSS theme</button>
        <input bind:this={fileInput} type="file" accept=".css,text/css" hidden onchange={importThemeFile} />
        {#if themeError}<p class="setting-error">{themeError}</p>{/if}
      </section>
      {#if customThemes.length === 0}
        <p class="setting-empty">No custom themes yet.</p>
      {:else}
        <ul class="theme-list">
          {#each customThemes as entry (entry.id)}
            <li class="theme-entry" class:enabled={entry.enabled}>
              <div class="theme-meta">
                <strong>{entry.name}</strong>
                <span>{(new Blob([entry.css]).size / 1024).toFixed(1)} KB</span>
              </div>
              <div class="theme-actions">
                <button type="button" class="pill-btn small" onclick={() => toggleTheme(entry.id)}>{entry.enabled ? "Disable" : "Enable"}</button>
                <button type="button" class="pill-btn small danger" onclick={() => removeTheme(entry.id)}>Remove</button>
              </div>
            </li>
          {/each}
        </ul>
      {/if}
      <section class="setting-block">
        <span class="setting-name">Active custom theme CSS preview</span>
        <pre class="css-preview">{customThemes.find((t) => t.enabled)?.css.slice(0, 1200) || "/* none enabled */"}</pre>
      </section>
    {:else}
      {#each Object.entries(RIFF_ADVANCED_SETTINGS) as [key, spec] (key)}
        <section class="setting-block adv-row">
          <div>
            <span class="setting-name">{spec.label}</span>
            <p class="setting-hint">{spec.hint}</p>
          </div>
          <button
            type="button"
            class="switch"
            class:on={settings.adv[key as RiffAdvKey]}
            aria-pressed={settings.adv[key as RiffAdvKey]}
            onclick={() => setAdv(key as RiffAdvKey)}
          ><span></span></button>
        </section>
      {/each}
      <section class="setting-block">
        <div class="setting-top">
          <span class="setting-name">UI surface alpha</span>
          <span class="setting-value">{settings.uiAlpha}%</span>
        </div>
        <input type="range" class="pill-range" min="0" max="100" step="1" bind:value={settings.uiAlpha} />
      </section>
      <section class="setting-block">
        <div class="setting-top">
          <span class="setting-name">Text alpha</span>
          <span class="setting-value">{settings.textAlpha}%</span>
        </div>
        <input type="range" class="pill-range" min="0" max="100" step="1" bind:value={settings.textAlpha} />
      </section>
    {/if}
  </div>
</aside>

<style>
  .riff-settings {
    display: flex;
    flex-direction: column;
    width: min(380px, 100%);
    height: 100%;
    background: var(--md-sys-color-surface-container-high, #1c1b20);
    color: var(--md-sys-color-on-surface, #f2f2ee);
    border-left: 1px solid var(--md-sys-color-outline-variant, rgba(255, 255, 255, 0.12));
    font-family: var(--riff-font-family, system-ui, sans-serif);
    box-sizing: border-box;
  }
  .settings-head {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    padding: 18px 18px 10px;
  }
  .settings-head h2 {
    margin: 0;
    font-size: 20px;
    font-weight: 600;
    letter-spacing: -0.01em;
  }
  .settings-sub {
    margin: 3px 0 0;
    font-size: 12px;
    color: var(--md-sys-color-on-surface-variant, #a8a4b8);
  }
  .settings-tabs {
    display: flex;
    gap: 4px;
    padding: 0 12px 10px;
    overflow-x: auto;
    scrollbar-width: none;
    border-bottom: 1px solid var(--md-sys-color-outline-variant, rgba(255, 255, 255, 0.1));
  }
  .settings-tabs::-webkit-scrollbar {
    display: none;
  }
  .settings-tab {
    border: 0;
    background: transparent;
    color: var(--md-sys-color-on-surface-variant, #a8a4b8);
    padding: 7px 12px;
    border-radius: 999px;
    font: inherit;
    font-size: 12.5px;
    font-weight: 500;
    white-space: nowrap;
    cursor: pointer;
  }
  .settings-tab.active {
    background: var(--md-sys-color-secondary-container, #332f43);
    color: var(--md-sys-color-on-secondary-container, #ece4ff);
  }
  .settings-body {
    flex: 1;
    overflow-y: auto;
    padding: 14px 18px 40px;
    display: flex;
    flex-direction: column;
    gap: 16px;
  }
  .setting-block {
    display: flex;
    flex-direction: column;
    gap: 7px;
  }
  .setting-top {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
  }
  .setting-name {
    font-size: 13.5px;
    font-weight: 500;
  }
  .setting-value {
    font-size: 12px;
    color: var(--md-sys-color-on-surface-variant, #a8a4b8);
    font-variant-numeric: tabular-nums;
  }
  .setting-hint {
    margin: 0;
    font-size: 11.5px;
    line-height: 1.4;
    color: var(--md-sys-color-on-surface-variant, #a8a4b8);
  }
  .setting-hints {
    display: flex;
    justify-content: space-between;
    font-size: 10.5px;
    color: var(--md-sys-color-outline, #8b879b);
  }
  .setting-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }
  .segmented {
    display: flex;
    gap: 2px;
    padding: 3px;
    border-radius: 999px;
    background: var(--md-sys-color-surface-container, #242229);
    overflow-x: auto;
    scrollbar-width: none;
  }
  .seg-btn {
    flex: 1;
    border: 0;
    background: transparent;
    color: var(--md-sys-color-on-surface-variant, #b3aec3);
    font: inherit;
    font-size: 12px;
    font-weight: 500;
    padding: 7px 8px;
    border-radius: 999px;
    cursor: pointer;
    white-space: nowrap;
  }
  .seg-btn.active {
    background: var(--md-sys-color-primary, #b69df8);
    color: var(--md-sys-color-on-primary, #1b1b1f);
  }
  .pill-select {
    width: 100%;
    border: 1px solid var(--md-sys-color-outline-variant, rgba(255, 255, 255, 0.14));
    background: var(--md-sys-color-surface-container, #242229);
    color: inherit;
    font: inherit;
    font-size: 13px;
    padding: 8px 10px;
    border-radius: 10px;
    outline: none;
  }
  .setting-row .pill-select {
    width: auto;
    min-width: 150px;
  }
  .pill-range {
    width: 100%;
    accent-color: var(--md-sys-color-primary, #b69df8);
    height: 4px;
    cursor: pointer;
  }
  .swatches {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 9px;
  }
  .swatch {
    width: 26px;
    height: 26px;
    border-radius: 50%;
    border: 2px solid transparent;
    box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.18);
    cursor: pointer;
    padding: 0;
  }
  .swatch.active {
    border-color: var(--md-sys-color-on-surface, #fff);
    box-shadow: 0 0 0 2px var(--md-sys-color-surface-container-high, #1c1b20);
  }
  .custom-swatch {
    position: relative;
    display: grid;
    place-items: center;
    background: conic-gradient(#f28b82, #f5b83d, #6dd58c, #56c5c5, #7aa7ff, #b69df8, #f48fb1, #f28b82);
    color: #fff;
    font-weight: 700;
    overflow: hidden;
  }
  .custom-swatch input {
    position: absolute;
    inset: 0;
    opacity: 0;
    cursor: pointer;
  }
  .icon-grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 6px;
  }
  .icon-tile {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    padding: 6px 3px;
    border: 1px solid transparent;
    border-radius: 10px;
    background: var(--md-sys-color-surface-container, #242229);
    color: var(--md-sys-color-on-surface-variant, #b3aec3);
    cursor: pointer;
    font: inherit;
    font-size: 9px;
    overflow: hidden;
  }
  .icon-tile.active {
    border-color: var(--md-sys-color-primary, #b69df8);
    color: var(--md-sys-color-on-surface, #fff);
  }
  .icon-tile img {
    width: 34px;
    height: 34px;
    object-fit: contain;
    border-radius: 8px;
  }
  .icon-tile span {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .icon-missing {
    display: grid;
    place-items: center;
    width: 34px;
    height: 34px;
    border-radius: 8px;
    background: rgba(255, 255, 255, 0.1);
    font-size: 12px;
  }
  .pill-btn {
    border: 1px solid var(--md-sys-color-outline-variant, rgba(255, 255, 255, 0.16));
    background: var(--md-sys-color-surface-container, #242229);
    color: inherit;
    border-radius: 999px;
    padding: 8px 14px;
    font: inherit;
    font-size: 12.5px;
    font-weight: 500;
    cursor: pointer;
  }
  .pill-btn.primary {
    background: var(--md-sys-color-primary, #b69df8);
    color: var(--md-sys-color-on-primary, #1b1b1f);
    border-color: transparent;
  }
  .pill-btn.small {
    padding: 5px 10px;
    font-size: 11px;
  }
  .pill-btn.danger {
    color: var(--md-sys-color-error, #ffb4ab);
  }
  .setting-error {
    margin: 0;
    font-size: 11.5px;
    color: var(--md-sys-color-error, #ffb4ab);
  }
  .setting-empty {
    margin: 0;
    font-size: 12px;
    color: var(--md-sys-color-on-surface-variant, #a8a4b8);
  }
  .theme-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .theme-entry {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 10px;
    padding: 10px;
    border-radius: 12px;
    background: var(--md-sys-color-surface-container, #242229);
    border: 1px solid transparent;
  }
  .theme-entry.enabled {
    border-color: var(--md-sys-color-primary, #b69df8);
  }
  .theme-meta {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    font-size: 12.5px;
  }
  .theme-meta strong {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .theme-meta span {
    font-size: 11px;
    color: var(--md-sys-color-on-surface-variant, #a8a4b8);
  }
  .theme-actions {
    display: flex;
    gap: 4px;
    flex-shrink: 0;
  }
  .css-preview {
    margin: 0;
    max-height: 180px;
    overflow: auto;
    padding: 10px;
    border-radius: 10px;
    background: rgba(0, 0, 0, 0.25);
    font-size: 10.5px;
    line-height: 1.45;
    white-space: pre-wrap;
    word-break: break-word;
    color: var(--md-sys-color-on-surface-variant, #b3aec3);
  }
  .adv-row {
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
  }
  .switch {
    flex: none;
    width: 40px;
    height: 22px;
    border-radius: 999px;
    border: 1px solid var(--md-sys-color-outline, #7d7990);
    background: transparent;
    padding: 2px;
    cursor: pointer;
    display: flex;
    align-items: center;
    transition: background 150ms ease, border-color 150ms ease;
  }
  .switch span {
    width: 16px;
    height: 16px;
    border-radius: 50%;
    background: var(--md-sys-color-outline, #7d7990);
    transition: transform 160ms cubic-bezier(0.2, 0, 0, 1), background 160ms ease;
  }
  .switch.on {
    background: var(--md-sys-color-primary, #b69df8);
    border-color: var(--md-sys-color-primary, #b69df8);
  }
  .switch.on span {
    transform: translateX(18px);
    background: var(--md-sys-color-on-primary, #1b1b1f);
  }
  .icon-btn {
    display: grid;
    place-items: center;
    width: 34px;
    height: 34px;
    border: 0;
    border-radius: 50%;
    background: transparent;
    color: inherit;
    cursor: pointer;
  }
  .icon-btn:hover {
    background: rgba(255, 255, 255, 0.08);
  }
  @media (max-width: 720px) {
    .riff-settings {
      width: 100%;
      border-left: 0;
      border-top: 1px solid var(--md-sys-color-outline-variant, rgba(255, 255, 255, 0.12));
      border-radius: 22px 22px 0 0;
    }
  }
</style>
