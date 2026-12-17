<script lang="ts">
  import type { ThemeId } from "../../theme.ts";
  import { appState } from "../state.ts";
  import { setSetting, getSettings } from "../api.ts";

  let { themeId = appState.themeId, blur = appState.blur, reducedMotion = appState.reducedMotion, onThemeChange = () => {}, onBlurChange = () => {}, onReducedMotionChange = () => {} } = $props();

  const themes: { id: ThemeId; name: string }[] = [
    { id: "dot", name: "Dotted" },
    { id: "pop", name: "Pop" },
    { id: "material", name: "Material" },
    { id: "dark", name: "Dark" },
    { id: "light", name: "Light" },
  ];

  const blurLevels: { id: "none" | "light" | "medium" | "heavy"; name: string }[] = [
    { id: "none", name: "None" },
    { id: "light", name: "Light" },
    { id: "medium", name: "Medium" },
    { id: "heavy", name: "Heavy" },
  ];

  let themeIdLocal = $state(themeId);
  let blurLocal = $state(blur);
  let reducedMotionLocal = $state(reducedMotion);
  let showLyrics = $state(true);
  let showMiniPlayer = $state(true);
  let compactMode = $state(false);

  $effect(() => {
    themeIdLocal = themeId;
    blurLocal = blur;
    reducedMotionLocal = reducedMotion;
    showMiniPlayer = appState.showMiniPlayer;
  });

  let crossfade = $state(0);
  let gapless = $state(true);
  let normalizeVolume = $state(true);
  let defaultVolume = $state(80);

  let spotifyConnected = $state(appState.spotifyConnected);
  let youtubeMusicConnected = $state(appState.youtubeMusicConnected);
  let autoSync = $state(true);
  let importPlaylists = $state(true);

  let cacheSize = $state("0 MB");
  let downloadQuality = $state("High (320kbps)");
  let autoDownload = $state(false);

  let appVersion = "1.0.0";

  function saveAppearance() {
    onThemeChange(themeIdLocal);
    onBlurChange(blurLocal);
    onReducedMotionChange(reducedMotionLocal);
    setSetting("themeId", themeIdLocal);
    setSetting("blur", blurLocal);
    setSetting("reducedMotion", reducedMotionLocal);
    setSetting("showLyrics", showLyrics);
    setSetting("showMiniPlayer", showMiniPlayer);
    setSetting("compactMode", compactMode);
  }

  function savePlayback() {
    setSetting("crossfade", crossfade);
    setSetting("gapless", gapless);
    setSetting("normalizeVolume", normalizeVolume);
    setSetting("defaultVolume", defaultVolume);
  }

  function saveProviders() {
    setSetting("autoSync", autoSync);
    setSetting("importPlaylists", importPlaylists);
  }

  function saveStorage() {
    setSetting("downloadQuality", downloadQuality);
    setSetting("autoDownload", autoDownload);
  }

  function clearCache() {
    cacheSize = "0 MB";
  }

  function resetSettings() {
    themeIdLocal = "dot";
    blurLocal = "medium";
    reducedMotionLocal = false;
    showLyrics = true;
    showMiniPlayer = true;
    compactMode = false;
    crossfade = 0;
    gapless = true;
    normalizeVolume = true;
    defaultVolume = 80;
    autoSync = true;
    importPlaylists = true;
    downloadQuality = "High (320kbps)";
    autoDownload = false;
    saveAppearance();
    savePlayback();
    saveProviders();
    saveStorage();
  }
</script>

<div class="settings-view">
  <div class="settings-header">
    <h1>Settings</h1>
    <p>Configure Divine</p>
  </div>

  <div class="settings-content">
    <div class="settings-section">
      <h3 class="section-title">Appearance</h3>
      <div class="setting-card">
        <div class="card-body">
          <span class="setting-label">Theme</span>
          <span class="setting-hint">Choose the visual theme of the app</span>
        </div>
        <div class="theme-picker">
          {#each themes as t}
            <button
              class="theme-option"
              class:active={themeIdLocal === t.id}
              onclick={() => { themeIdLocal = t.id; saveAppearance(); }}
              style="--t-accent: {t.id === 'dot' ? '#6366f1' : t.id === 'pop' ? '#ef4444' : t.id === 'material' ? '#3b82f6' : t.id === 'dark' ? '#8b5cf6' : '#2563eb'};"
            >
              <span class="theme-dot"></span>
              <span class="theme-name">{t.name}</span>
            </button>
          {/each}
        </div>
      </div>

      <div class="setting-card">
        <div class="card-body">
          <span class="setting-label">Background Blur</span>
          <span class="setting-hint">Blur intensity behind panels</span>
        </div>
        <div class="blur-picker">
          {#each blurLevels as b}
            <button
              class="blur-option"
              class:active={blurLocal === b.id}
              onclick={() => { blurLocal = b.id; saveAppearance(); }}
            >
              {b.name}
            </button>
          {/each}
        </div>
      </div>

      <div class="setting-card toggle-card">
        <div class="card-body">
          <span class="setting-label">Reduced Motion</span>
          <span class="setting-hint">Disable animations for better performance</span>
        </div>
        <label class="toggle">
          <input type="checkbox" bind:checked={reducedMotionLocal} onchange={saveAppearance} />
          <span class="toggle-slider"></span>
        </label>
      </div>

      <div class="setting-card toggle-card">
        <div class="card-body">
          <span class="setting-label">Show Lyrics Panel</span>
          <span class="setting-hint">Display lyrics in the player</span>
        </div>
        <label class="toggle">
          <input type="checkbox" bind:checked={showLyrics} onchange={saveAppearance} />
          <span class="toggle-slider"></span>
        </label>
      </div>

      <div class="setting-card toggle-card">
        <div class="card-body">
          <span class="setting-label">Mini Player</span>
          <span class="setting-hint">Show compact player overlay</span>
        </div>
        <label class="toggle">
          <input type="checkbox" bind:checked={showMiniPlayer} onchange={saveAppearance} />
          <span class="toggle-slider"></span>
        </label>
      </div>

      <div class="setting-card toggle-card">
        <div class="card-body">
          <span class="setting-label">Compact Mode</span>
          <span class="setting-hint">Denser list layouts</span>
        </div>
        <label class="toggle">
          <input type="checkbox" bind:checked={compactMode} onchange={saveAppearance} />
          <span class="toggle-slider"></span>
        </label>
      </div>
    </div>

    <div class="settings-section">
      <h3 class="section-title">Playback</h3>
      <div class="setting-card slider-card">
        <div class="card-body">
          <span class="setting-label">Crossfade</span>
          <span class="setting-hint">Crossfade duration between tracks (seconds)</span>
          <span class="slider-value">{crossfade}s</span>
        </div>
        <input type="range" min="0" max="12" step="1" bind:value={crossfade} oninput={savePlayback} class="range-slider" />
      </div>
      <div class="setting-card toggle-card">
        <div class="card-body">
          <span class="setting-label">Gapless Playback</span>
          <span class="setting-hint">Play tracks without gaps</span>
        </div>
        <label class="toggle">
          <input type="checkbox" bind:checked={gapless} onchange={savePlayback} />
          <span class="toggle-slider"></span>
        </label>
      </div>
      <div class="setting-card toggle-card">
        <div class="card-body">
          <span class="setting-label">Volume Normalization</span>
          <span class="setting-hint">Normalize volume across tracks</span>
        </div>
        <label class="toggle">
          <input type="checkbox" bind:checked={normalizeVolume} onchange={savePlayback} />
          <span class="toggle-slider"></span>
        </label>
      </div>
      <div class="setting-card slider-card">
        <div class="card-body">
          <span class="setting-label">Default Volume</span>
          <span class="setting-hint">Volume on app start</span>
          <span class="slider-value">{defaultVolume}%</span>
        </div>
        <input type="range" min="0" max="100" step="5" bind:value={defaultVolume} oninput={savePlayback} class="range-slider" />
      </div>
    </div>

    <div class="settings-section">
      <h3 class="section-title">Music Services</h3>
      <div class="setting-card service-card">
        <div class="card-body">
          <div class="service-header">
            <span class="setting-label">Spotify</span>
            <div class="service-status">
              <span class="status-dot" style="background: {spotifyConnected ? '#1db954' : '#ef4444'};"></span>
              <span class="status-text">{spotifyConnected ? 'Connected' : 'Not connected'}</span>
            </div>
          </div>
          <span class="setting-hint">Import your liked songs and playlists</span>
        </div>
        <button
          class="connect-btn"
          onclick={() => { appState.route = "/login"; }}
          class:connected={spotifyConnected}
        >
          {spotifyConnected ? "Connected" : "Connect"}
        </button>
      </div>

      <div class="setting-card service-card">
        <div class="card-body">
          <div class="service-header">
            <span class="setting-label">YouTube Music</span>
            <div class="service-status">
              <span class="status-dot" style="background: {youtubeMusicConnected ? '#ff0000' : '#ef4444'};"></span>
              <span class="status-text">{youtubeMusicConnected ? 'Connected' : 'Not connected'}</span>
            </div>
          </div>
          <span class="setting-hint">Import your library on first launch</span>
        </div>
        <button
          class="connect-btn"
          onclick={() => { appState.route = "/login"; }}
          class:connected={youtubeMusicConnected}
        >
          {youtubeMusicConnected ? "Connected" : "Connect"}
        </button>
      </div>

      <div class="setting-card toggle-card">
        <div class="card-body">
          <span class="setting-label">Auto Sync</span>
          <span class="setting-hint">Auto-sync providers every 30 minutes</span>
        </div>
        <label class="toggle">
          <input type="checkbox" bind:checked={autoSync} onchange={saveProviders} />
          <span class="toggle-slider"></span>
        </label>
      </div>

      <div class="setting-card toggle-card">
        <div class="card-body">
          <span class="setting-label">Import Playlists</span>
          <span class="setting-hint">Import provider playlists into library</span>
        </div>
        <label class="toggle">
          <input type="checkbox" bind:checked={importPlaylists} onchange={saveProviders} />
          <span class="toggle-slider"></span>
        </label>
      </div>
    </div>

    <div class="settings-section">
      <h3 class="section-title">Storage</h3>
      <div class="setting-card slider-card">
        <div class="card-body">
          <span class="setting-label">Download Quality</span>
          <span class="setting-hint">Quality for downloaded tracks</span>
        </div>
        <select bind:value={downloadQuality} onchange={saveStorage} class="quality-select">
          <option value="High (320kbps)">High (320kbps)</option>
          <option value="Medium (160kbps)">Medium (160kbps)</option>
          <option value="Low (96kbps)">Low (96kbps)</option>
        </select>
      </div>
      <div class="setting-card info-card">
        <div class="card-body">
          <span class="setting-label">Cache Size</span>
          <span class="setting-hint">Offline cache storage</span>
          <span class="cache-value">{cacheSize}</span>
        </div>
        <button class="clear-btn" onclick={clearCache}>Clear Cache</button>
      </div>
      <div class="setting-card toggle-card">
        <div class="card-body">
          <span class="setting-label">Auto Download</span>
          <span class="setting-hint">Download tracks for offline listening</span>
        </div>
        <label class="toggle">
          <input type="checkbox" bind:checked={autoDownload} onchange={saveStorage} />
          <span class="toggle-slider"></span>
        </label>
      </div>
    </div>

    <div class="settings-section">
      <h3 class="section-title">About</h3>
      <div class="setting-card info-card">
        <div class="card-body">
          <span class="setting-label">Version</span>
          <span class="setting-hint">Divine music player</span>
          <span class="version-value">{appVersion}</span>
        </div>
      </div>
      <div class="setting-card info-card">
        <div class="card-body">
          <span class="setting-label">Reset Settings</span>
          <span class="setting-hint">Restore all settings to defaults</span>
        </div>
        <button class="reset-btn" onclick={resetSettings}>Reset All</button>
      </div>
    </div>
  </div>
</div>

<style>
  .settings-view {
    padding: 24px;
    overflow-y: auto;
    height: calc(100vh - 56px - 72px);
  }

  @media (orientation: landscape) and (min-width: 768px) {
    .settings-view {
      height: calc(100vh - 56px);
      padding: 32px 40px;
    }
  }

  .settings-header {
    margin-bottom: 24px;
  }

  .settings-header h1 {
    font-size: 28px;
    font-weight: 700;
    margin: 0 0 4px 0;
  }

  .settings-header p {
    font-size: 15px;
    color: var(--theme-text-muted, #94a3b8);
    margin: 0;
  }

  .settings-content {
    display: flex;
    flex-direction: column;
    gap: 24px;
  }

  .settings-section {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .section-title {
    font-size: 16px;
    font-weight: 600;
    margin: 0;
    opacity: 0.8;
  }

  .setting-card {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 16px;
    background: var(--theme-surface, #1e293b);
    border-radius: var(--radius-lg);
    border: 1px solid var(--theme-border, #334155);
    transition: border-color var(--dur-hover) var(--ease-hover), background var(--dur-hover) var(--ease-hover), transform var(--dur-press) var(--ease-press);
  }

  .setting-card:focus-within {
    outline: none;
    box-shadow: var(--focus-ring);
    border-color: var(--theme-accent, #6366f1);
  }

  .setting-card:active {
    transform: scale(0.98);
  }

  .card-body {
    display: flex;
    flex-direction: column;
    gap: 2px;
    flex: 1;
    min-width: 0;
  }

  .setting-label {
    font-size: 15px;
    font-weight: 500;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .setting-hint {
    font-size: 12px;
    color: var(--theme-text-muted, #94a3b8);
  }

  .slider-value, .cache-value, .version-value {
    font-size: 13px;
    color: var(--theme-accent, #6366f1);
    font-variant-numeric: tabular-nums;
  }

  .theme-picker {
    display: flex;
    gap: 10px;
    flex-wrap: wrap;
  }

  .theme-option {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 10px 16px;
    border: 2px solid var(--theme-border, #334155);
    border-radius: var(--radius-md);
    background: var(--theme-bg, #0f172a);
    color: var(--theme-text, #f8fafc);
    cursor: pointer;
    transition: border-color var(--dur-hover) var(--ease-hover), background var(--dur-hover) var(--ease-hover), transform var(--dur-press) var(--ease-press);
    font-size: 14px;
    min-height: var(--touch-target);
  }

  .theme-option:focus-visible {
    outline: none;
    box-shadow: var(--focus-ring);
    border-color: var(--theme-accent, #6366f1);
  }

  .theme-option:active {
    transform: scale(0.96);
  }

  .theme-option:hover {
    border-color: var(--theme-accent, #6366f1);
  }

  .theme-option.active {
    border-color: var(--theme-accent, #6366f1);
    background: rgba(99, 102, 241, 0.15);
  }

  @media (hover: none) {
    .theme-option:hover {
      border-color: var(--theme-border, #334155);
    }
    .theme-option:active {
      transform: scale(0.96);
    }
  }

  .theme-dot {
    width: 14px;
    height: 14px;
    border-radius: 50%;
    background: var(--t-accent, #6366f1);
  }

  .theme-name {
    font-size: 14px;
    font-weight: 500;
  }

  .blur-picker {
    display: flex;
    gap: 8px;
  }

  .blur-option {
    padding: 8px 16px;
    border: 1px solid var(--theme-border, #334155);
    border-radius: var(--radius-md);
    background: var(--theme-bg, #0f172a);
    color: var(--theme-text, #f8fafc);
    cursor: pointer;
    font-size: 13px;
    transition: border-color var(--dur-hover) var(--ease-hover), background var(--dur-hover) var(--ease-hover), transform var(--dur-press) var(--ease-press);
    min-height: var(--touch-target);
  }

  .blur-option:focus-visible {
    outline: none;
    box-shadow: var(--focus-ring);
    border-color: var(--theme-accent, #6366f1);
  }

  .blur-option:active {
    transform: scale(0.96);
  }

  .blur-option:hover {
    border-color: var(--theme-accent, #6366f1);
  }

  .blur-option.active {
    background: var(--theme-accent, #6366f1);
    border-color: var(--theme-accent, #6366f1);
    color: #ffffff;
  }

  @media (hover: none) {
    .blur-option:hover {
      border-color: var(--theme-border, #334155);
    }
    .blur-option:active {
      transform: scale(0.96);
    }
  }

  .toggle-card {
    padding-left: 4px;
    padding-right: 4px;
  }

  .toggle {
    position: relative;
    display: inline-block;
    width: 44px;
    height: 24px;
  }

  .toggle input {
    opacity: 0;
    width: 0;
    height: 0;
  }

  .toggle input:focus-visible + .toggle-slider {
    box-shadow: var(--focus-ring);
  }

  .toggle-slider {
    position: absolute;
    cursor: pointer;
    top: 0;
    left: 0;
    right: 0;
    bottom: 0;
    background-color: var(--theme-border, #334155);
    transition: background-color var(--dur-hover) var(--ease-hover);
    border-radius: 24px;
  }

  .toggle input:checked + .toggle-slider {
    background-color: var(--theme-accent, #6366f1);
  }

  .toggle-slider:before {
    position: absolute;
    content: "";
    height: 18px;
    width: 18px;
    left: 3px;
    bottom: 3px;
    background-color: white;
    transition: transform var(--dur-hover) var(--ease-hover);
    border-radius: 50%;
  }

  .toggle input:checked + .toggle-slider:before {
    transform: translateX(20px);
  }

  .toggle-slider:active {
    transform: scale(0.95);
  }

  .range-slider {
    width: 160px;
    height: 4px;
    background: rgba(255, 255, 255, 0.1);
    border-radius: 2px;
    outline: none;
    -webkit-appearance: none;
    accent-color: var(--theme-accent, #6366f1);
  }

  .range-slider::-webkit-slider-thumb {
    -webkit-appearance: none;
    width: 14px;
    height: 14px;
    background: var(--theme-accent, #6366f1);
    border-radius: 50%;
    cursor: pointer;
  }

  .quality-select {
    padding: 8px 12px;
    border-radius: var(--radius-md);
    border: 1px solid var(--theme-border, #334155);
    background: var(--theme-bg, #0f172a);
    color: var(--theme-text, #f8fafc);
    font-size: 13px;
    outline: none;
    transition: border-color var(--dur-hover) var(--ease-hover), box-shadow var(--dur-hover) var(--ease-hover);
  }

  .quality-select:focus {
    outline: none;
    box-shadow: var(--focus-ring);
    border-color: var(--theme-accent, #6366f1);
  }

  .service-card {
    flex-direction: column;
    align-items: flex-start;
    gap: 10px;
  }

  .service-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    width: 100%;
    margin-bottom: 4px;
  }

  .service-status {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .status-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
  }

  .status-text {
    font-size: 13px;
    color: var(--theme-text-muted, #94a3b8);
  }

  .connect-btn {
    width: 100%;
    padding: 10px 16px;
    background: var(--theme-accent, #6366f1);
    color: #ffffff;
    border: none;
    border-radius: var(--radius-md);
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    transition: opacity var(--dur-hover) var(--ease-hover), transform var(--dur-press) var(--ease-press);
  }

  .connect-btn:focus-visible {
    outline: none;
    box-shadow: var(--focus-ring);
  }

  .connect-btn:active {
    transform: scale(0.96);
  }

  .connect-btn:hover {
    opacity: 0.9;
  }

  .connect-btn.connected {
    background: #1db954;
  }

  .clear-btn {
    padding: 8px 16px;
    border-radius: var(--radius-md);
    border: 1px solid rgba(239, 68, 68, 0.3);
    background: transparent;
    color: #fca5a5;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    transition: border-color var(--dur-hover) var(--ease-hover), background var(--dur-hover) var(--ease-hover), transform var(--dur-press) var(--ease-press);
  }

  .clear-btn:focus-visible {
    outline: none;
    box-shadow: var(--focus-ring);
  }

  .clear-btn:active {
    transform: scale(0.96);
  }

  .clear-btn:hover {
    background: rgba(239, 68, 68, 0.1);
  }

  .reset-btn {
    padding: 10px 16px;
    border-radius: var(--radius-md);
    border: 1px solid rgba(239, 68, 68, 0.3);
    background: transparent;
    color: #fca5a5;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    transition: border-color var(--dur-hover) var(--ease-hover), background var(--dur-hover) var(--ease-hover), transform var(--dur-press) var(--ease-press);
  }

  .reset-btn:focus-visible {
    outline: none;
    box-shadow: var(--focus-ring);
  }

  .reset-btn:active {
    transform: scale(0.96);
  }

  .reset-btn:hover {
    background: rgba(239, 68, 68, 0.1);
  }

  .info-card {
    align-items: center;
  }
</style>