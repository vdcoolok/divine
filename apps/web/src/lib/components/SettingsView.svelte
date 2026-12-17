<script lang="ts">
  import { $state } from "svelte";
  import type { ThemeId } from "../../theme.ts";

  export let themeId: ThemeId = "dot";
  export let blur: "none" | "light" | "medium" | "heavy" = "medium";
  export let reducedMotion: boolean = false;
  export let onThemeChange: (id: ThemeId) => void = () => {};
  export let onBlurChange: (b: "none" | "light" | "medium" | "heavy") => void = () => {};
  export let onReducedMotionChange: (v: boolean) => void = () => {};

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
</script>

<div class="settings-view">
  <div class="settings-header">
    <h1>Settings</h1>
    <p>Configure Divine</p>
  </div>

  <div class="settings-section">
    <h3 class="section-title">Appearance</h3>
    
    <div class="setting-row">
      <span class="setting-label">Theme</span>
      <div class="theme-picker">
        {#each themes as t}
          <button 
            class="theme-option" 
            class:active={themeId === t.id}
            onclick={() => { themeId = t.id; onThemeChange(t.id); }}
            style="--t-accent: {t.id === 'dot' ? '#6366f1' : t.id === 'pop' ? '#ef4444' : t.id === 'material' ? '#3b82f6' : t.id === 'dark' ? '#8b5cf6' : '#2563eb'};"
          >
            <span class="theme-dot"></span>
            <span class="theme-name">{t.name}</span>
          </button>
        {/each}
      </div>
    </div>

    <div class="setting-row">
      <span class="setting-label">Background Blur</span>
      <div class="blur-picker">
        {#each blurLevels as b}
          <button 
            class="blur-option" 
            class:active={blur === b.id}
            onclick={() => { blur = b.id; onBlurChange(b.id); }}
          >
            {b.name}
          </button>
        {/each}
      </div>
    </div>

    <div class="setting-row toggle-row">
      <span class="setting-label">Reduced Motion</span>
      <label class="toggle">
        <input type="checkbox" bind:checked={reducedMotion} onchange={() => onReducedMotionChange(reducedMotion)} />
        <span class="toggle-slider"></span>
      </label>
      <span class="setting-hint">Disable animations for better performance</span>
    </div>
  </div>

  <div class="settings-section">
    <h3 class="section-title">Music Services</h3>
    
    <div class="setting-row service-row">
      <span class="setting-label">Spotify</span>
      <div class="service-status">
        <span class="status-dot" style="background: #1db954;"></span>
        <span class="status-text">Not connected</span>
      </div>
      <button class="connect-btn">Connect</button>
      <p class="service-hint">Import your liked songs and playlists</p>
    </div>

    <div class="setting-row service-row">
      <span class="setting-label">YouTube Music</span>
      <div class="service-status">
        <span class="status-dot" style="background: #ff0000;"></span>
        <span class="status-text">Not connected</span>
      </div>
      <button class="connect-btn">Connect</button>
      <p class="service-hint">Import your library on first launch</p>
    </div>

    <div class="setting-row">
      <span class="setting-label">Sync</span>
      <div class="sync-controls">
        <button class="sync-btn">Refresh Now</button>
        <span class="sync-info">Auto-sync every 30 minutes</span>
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

  .settings-section {
    margin-bottom: 32px;
  }

  .section-title {
    font-size: 16px;
    font-weight: 600;
    margin: 0 0 16px 0;
    opacity: 0.8;
  }

  .setting-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 16px;
    background: var(--theme-surface, #1e293b);
    border-radius: 12px;
    border: 1px solid var(--theme-border, #334155);
    margin-bottom: 12px;
  }

  .setting-label {
    font-size: 15px;
    font-weight: 500;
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
    border-radius: 10px;
    background: var(--theme-bg, #0f172a);
    color: var(--theme-text, #f8fafc);
    cursor: pointer;
    transition: all 0.2s;
    font-size: 14px;
  }

  .theme-option:hover {
    border-color: var(--theme-accent, #6366f1);
  }

  .theme-option.active {
    border-color: var(--theme-accent, #6366f1);
    background: rgba(99, 102, 241, 0.15);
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
    border-radius: 8px;
    background: var(--theme-bg, #0f172a);
    color: var(--theme-text, #f8fafc);
    cursor: pointer;
    font-size: 13px;
    transition: all 0.2s;
  }

  .blur-option:hover {
    border-color: var(--theme-accent, #6366f1);
  }

  .blur-option.active {
    background: var(--theme-accent, #6366f1);
    border-color: var(--theme-accent, #6366f1);
    color: #ffffff;
  }

  .toggle-row {
    flex-direction: row;
    align-items: center;
    gap: 16px;
  }

  .setting-hint {
    font-size: 12px;
    color: var(--theme-text-muted, #94a3b8);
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

  .toggle-slider {
    position: absolute;
    cursor: pointer;
    top: 0;
    left: 0;
    right: 0;
    bottom: 0;
    background-color: var(--theme-border, #334155);
    transition: 0.2s;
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
    transition: 0.2s;
    border-radius: 50%;
  }

  .toggle input:checked + .toggle-slider:before {
    transform: translateX(20px);
  }

  .service-row {
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
  }

  .service-status {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 6px;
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
    padding: 8px 16px;
    background: var(--theme-accent, #6366f1);
    color: #ffffff;
    border: none;
    border-radius: 8px;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
  }

  .connect-btn:hover {
    opacity: 0.9;
  }

  .service-hint {
    font-size: 12px;
    color: var(--theme-text-muted, #94a3b8);
  }

  .sync-controls {
    display: flex;
    gap: 12px;
  }

  .sync-btn {
    padding: 8px 16px;
    background: var(--theme-surface, #1e293b);
    border: 1px solid var(--theme-border, #334155);
    color: var(--theme-text, #f8fafc);
    border-radius: 8px;
    font-size: 13px;
    cursor: pointer;
  }

  .sync-btn:hover {
    background: rgba(255, 255, 255, 0.05);
  }

  .sync-info {
    font-size: 12px;
    color: var(--theme-text-muted, #94a3b8);
  }
</style>