<script lang="ts">
  import { appState, onStateChange, setAuthStatus, setLoginError, setShowMiniPlayer } from "../state.ts";
  import {
    getSettings, setSetting, resetSettings, getAuthStatus, logout,
    syncProviders, getSyncState, getStorageInfo, clearCache, startProviderSignIn,
  } from "../api.ts";
  import type { DivineSettings, SyncState, StorageInfo } from "../api.ts";
  import { getVersion } from "@tauri-apps/api/app";

  let { reducedMotion = appState.reducedMotion, onReducedMotionChange = (_v: boolean) => {} } = $props();

  type TabId = "appearance" | "playback" | "services" | "storage" | "about";
  const tabs: { id: TabId; label: string }[] = [
    { id: "appearance", label: "Appearance" },
    { id: "playback", label: "Playback" },
    { id: "services", label: "Services" },
    { id: "storage", label: "Storage" },
    { id: "about", label: "About" },
  ];
  let activeTab = $state<TabId>("appearance");
  let tabEls: HTMLButtonElement[] = [];

  function handleTabKey(e: KeyboardEvent) {
    const idx = tabs.findIndex((t) => t.id === activeTab);
    let next = idx;
    if (e.key === "ArrowRight") next = (idx + 1) % tabs.length;
    else if (e.key === "ArrowLeft") next = (idx - 1 + tabs.length) % tabs.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = tabs.length - 1;
    else return;
    e.preventDefault();
    activeTab = tabs[next].id;
    tabEls[next]?.focus();
  }

  let theme = $state("dot");
  let bgBlur = $state("medium");
  let reducedMotionLocal = $state(false);
  let showLyrics = $state(true);
  let showMiniPlayer = $state(true);
  let compactMode = $state(false);
  let crossfade = $state(0);
  let gapless = $state(true);
  let normalizeVolume = $state(true);
  let defaultVolume = $state(80);
  let autoSync = $state(true);
  let importPlaylists = $state(true);
  let downloadQuality = $state("High (320kbps)");
  let autoDownload = $state(false);
  let lastSync = $state("");

  let spotifyConnected = $state(appState.spotifyConnected);
  let youtubeMusicConnected = $state(appState.youtubeMusicConnected);
  let youtubeAccountName = $state(appState.youtubeAccountName);
  let spotifyAccountName = $state(appState.spotifyAccountName);
  let authBusy = $state("");
  let authError = $state("");
  let loginError = $state(appState.loginError);

  let syncState = $state<SyncState | null>(null);
  let syncing = $state(false);
  let syncMessage = $state("");
  let syncError = $state(false);

  let storage = $state<StorageInfo | null>(null);
  let clearing = $state(false);
  let storageError = $state("");

  let appVersion = $state("0.1.0");
  let resetting = $state(false);
  let settingsError = $state("");
  let statusNote = $state("");

  function applySettings(s: DivineSettings | null | undefined) {
    if (!s) return;
    theme = s.theme || "dot";
    bgBlur = s.bg_blur || "medium";
    reducedMotionLocal = !!s.reduced_motion;
    showLyrics = !!s.show_lyrics;
    showMiniPlayer = !!s.show_mini_player;
    compactMode = !!s.compact_mode;
    crossfade = Number.isFinite(s.crossfade) ? s.crossfade : 0;
    gapless = !!s.gapless;
    normalizeVolume = !!s.normalize_volume;
    defaultVolume = Number.isFinite(s.default_volume) ? s.default_volume : 80;
    autoSync = !!s.auto_sync;
    importPlaylists = !!s.import_playlists;
    downloadQuality = s.download_quality || "High (320kbps)";
    autoDownload = !!s.auto_download;
    lastSync = s.last_sync ?? "";
    onReducedMotionChange(reducedMotionLocal);
    setShowMiniPlayer(showMiniPlayer);
  }

  $effect(() => {
    reducedMotionLocal = reducedMotion;
  });

  $effect(() => {
    let alive = true;
    const syncAuth = () => {
      spotifyConnected = appState.spotifyConnected;
      youtubeMusicConnected = appState.youtubeMusicConnected;
      youtubeAccountName = appState.youtubeAccountName;
      spotifyAccountName = appState.spotifyAccountName;
      loginError = appState.loginError;
    };
    syncAuth();
    const off = onStateChange(syncAuth);

    getSettings()
      .then((s) => { if (alive && s) applySettings(s); })
      .catch((e) => { if (alive) settingsError = typeof e === "string" ? e : "Could not load settings."; });
    getAuthStatus()
      .then((s) => { if (alive) setAuthStatus(s); })
      .catch(() => {});
    getSyncState()
      .then((s) => { if (alive) syncState = s; })
      .catch(() => {});
    getStorageInfo()
      .then((s) => { if (alive) storage = s; })
      .catch(() => {});
    getVersion()
      .then((v) => { if (alive && v) appVersion = v; })
      .catch(() => {});

    return () => {
      alive = false;
      off();
    };
  });

  async function save(key: string, value: unknown) {
    settingsError = "";
    try {
      const next = await setSetting(key, value);
      if (next) applySettings(next);
    } catch (e) {
      settingsError = typeof e === "string" ? e : e?.message ?? "Could not save setting.";
    }
  }

  function setReducedMotion(next: boolean) {
    reducedMotionLocal = next;
    onReducedMotionChange(next);
    save("reducedMotion", next);
  }

  function setLyricsSetting(next: boolean) {
    showLyrics = next;
    save("showLyrics", next);
  }

  function setMiniSetting(next: boolean) {
    showMiniPlayer = next;
    setShowMiniPlayer(next);
    save("showMiniPlayer", next);
  }

  function formatBytes(bytes: number): string {
    const n = Number(bytes) || 0;
    if (n < 1024) return `${n} B`;
    const units = ["KB", "MB", "GB", "TB"];
    let value = n;
    let i = -1;
    do {
      value /= 1024;
      i += 1;
    } while (value >= 1024 && i < units.length - 1);
    return `${value >= 10 ? value.toFixed(0) : value.toFixed(1)} ${units[i]}`;
  }

  function formatTimestamp(raw: string): string {
    if (!raw) return "Never";
    const date = new Date(raw);
    if (Number.isNaN(date.getTime())) return raw;
    return date.toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  }

  async function connect(provider: "google" | "spotify") {
    authError = "";
    setLoginError("");
    const native = (window as any).DivineNative;
    const fn = provider === "google" ? native?.loginGoogle : native?.loginSpotify;
    if (typeof fn === "function") {
      authBusy = provider;
      try {
        if (provider === "google") {
          native.loginGoogle();
        } else {
          native.loginSpotify();
        }
      } catch (e: any) {
        authError = typeof e === "string" ? e : e?.message ?? "Could not start sign-in.";
      } finally {
        authBusy = "";
      }
      return;
    }
    if (typeof (window as any).__TAURI_INTERNALS__ !== "object") {
      authError = "Sign-in requires the Divine app.";
      return;
    }
    authBusy = provider;
    try {
      await startProviderSignIn(provider);
    } catch (e: any) {
      authError = typeof e === "string" ? e : e?.message ?? "Could not start sign-in.";
    } finally {
      authBusy = "";
    }
  }

  async function disconnect(provider: "google" | "spotify") {
    authError = "";
    authBusy = `${provider}-out`;
    try {
      const status = await logout(provider);
      setAuthStatus(status);
    } catch (e: any) {
      authError = typeof e === "string" ? e : e?.message ?? "Could not disconnect service.";
    } finally {
      authBusy = "";
    }
  }

  async function runSync() {
    syncing = true;
    syncMessage = "";
    syncError = false;
    try {
      const report = await syncProviders();
      if (report.success) {
        syncMessage = `Synced ${report.spotify_tracks} Spotify · ${report.youtube_music_tracks} YouTube Music tracks`;
      } else {
        syncError = true;
        syncMessage = report.error || "Sync failed.";
      }
      const state = await getSyncState();
      syncState = state;
      lastSync = state.last_sync ?? lastSync;
      const info = await getStorageInfo();
      storage = info;
    } catch (e: any) {
      syncError = true;
      syncMessage = typeof e === "string" ? e : e?.message ?? "Sync failed.";
    } finally {
      syncing = false;
    }
  }

  async function clearCacheNow() {
    clearing = true;
    storageError = "";
    try {
      const info = await clearCache();
      storage = info;
    } catch (e: any) {
      storageError = typeof e === "string" ? e : e?.message ?? "Could not clear cache.";
    } finally {
      clearing = false;
    }
  }

  async function resetAll() {
    resetting = true;
    settingsError = "";
    statusNote = "";
    try {
      const next = await resetSettings();
      applySettings(next);
      statusNote = "Settings reset to defaults.";
      const [sync, info] = await Promise.all([
        getSyncState().catch(() => null),
        getStorageInfo().catch(() => null),
      ]);
      if (sync) syncState = sync;
      if (info) storage = info;
    } catch (e: any) {
      settingsError = typeof e === "string" ? e : e?.message ?? "Could not reset settings.";
    } finally {
      resetting = false;
    }
  }

  const themeLabel = $derived(theme === "dot" ? "Dot Dark" : theme);
  const lastSyncLabel = $derived(
    lastSync || syncState?.last_sync || "",
  );
</script>

<div class="settings-view">
  <header class="settings-header">
    <h1>Settings</h1>
    <p>Sound, services, and storage.</p>
  </header>

  <div class="settings-tabs" role="tablist" tabindex="-1" aria-label="Settings categories" onkeydown={handleTabKey}>
    {#each tabs as tab, i (tab.id)}
      <button
        bind:this={tabEls[i]}
        class="settings-tab"
        class:active={activeTab === tab.id}
        id="tab-{tab.id}"
        role="tab"
        aria-selected={activeTab === tab.id}
        aria-controls="panel-{tab.id}"
        tabindex={activeTab === tab.id ? 0 : -1}
        onclick={() => { activeTab = tab.id; }}
      >
        {tab.label}
      </button>
    {/each}
  </div>

  {#if settingsError}
    <div class="banner error" role="alert">{settingsError}</div>
  {/if}
  {#if statusNote}
    <div class="banner" role="status">{statusNote}</div>
  {/if}

  {#key activeTab}
    <div class="settings-panel" id="panel-{activeTab}" role="tabpanel" aria-labelledby="tab-{activeTab}" tabindex="0">
      {#if activeTab === "appearance"}
        <h3 class="group-title">Look</h3>
        <div class="group">
          <div class="row">
            <div class="body">
              <span class="label">Theme</span>
              <span class="hint">Dark surface palette</span>
            </div>
            <span class="value-chip">{themeLabel}</span>
          </div>

          <div class="row">
            <div class="body">
              <span class="label">Backdrop Blur</span>
              <span class="hint">Intensity of blurred surfaces</span>
            </div>
            <select
              aria-label="Backdrop blur"
              bind:value={bgBlur}
              onchange={() => save("bgBlur", bgBlur)}
              class="select-input"
            >
              <option value="off">Off</option>
              <option value="light">Light</option>
              <option value="medium">Medium</option>
              <option value="heavy">Heavy</option>
            </select>
          </div>
        </div>

        <h3 class="group-title">Interface</h3>
        <div class="group">
          <div class="row">
            <div class="body">
              <span class="label" id="lbl-reduced">Reduced Motion</span>
              <span class="hint">Disable animations for better performance</span>
            </div>
            <button
              class="switch"
              class:on={reducedMotionLocal}
              role="switch"
              aria-checked={reducedMotionLocal}
              aria-labelledby="lbl-reduced"
              onclick={() => setReducedMotion(!reducedMotionLocal)}
            >
              <span class="knob"></span>
            </button>
          </div>

          <div class="row">
            <div class="body">
              <span class="label" id="lbl-lyrics">Show Lyrics Panel</span>
              <span class="hint">Display lyrics in the player</span>
            </div>
            <button
              class="switch"
              class:on={showLyrics}
              role="switch"
              aria-checked={showLyrics}
              aria-labelledby="lbl-lyrics"
              onclick={() => setLyricsSetting(!showLyrics)}
            >
              <span class="knob"></span>
            </button>
          </div>

          <div class="row">
            <div class="body">
              <span class="label" id="lbl-mini">Mini Player</span>
              <span class="hint">Show compact player pill</span>
            </div>
            <button
              class="switch"
              class:on={showMiniPlayer}
              role="switch"
              aria-checked={showMiniPlayer}
              aria-labelledby="lbl-mini"
              onclick={() => setMiniSetting(!showMiniPlayer)}
            >
              <span class="knob"></span>
            </button>
          </div>

          <div class="row">
            <div class="body">
              <span class="label" id="lbl-compact">Compact Mode</span>
              <span class="hint">Denser list layouts</span>
            </div>
            <button
              class="switch"
              class:on={compactMode}
              role="switch"
              aria-checked={compactMode}
              aria-labelledby="lbl-compact"
              onclick={() => { compactMode = !compactMode; save("compactMode", compactMode); }}
            >
              <span class="knob"></span>
            </button>
          </div>
        </div>
      {:else if activeTab === "playback"}
        <h3 class="group-title">Playback</h3>
        <div class="group">
          <div class="row slider-row">
            <div class="body row">
              <div>
                <span class="label">Crossfade</span>
                <span class="hint">Crossfade duration between tracks (seconds)</span>
              </div>
              <span class="value-chip">{crossfade}s</span>
            </div>
            <input
              type="range" min="0" max="12" step="1"
              aria-label="Crossfade seconds"
              bind:value={crossfade}
              onchange={() => save("crossfade", Number(crossfade))}
              class="range-input"
              style="--fill:{(crossfade / 12) * 100}%"
            />
          </div>

          <div class="row">
            <div class="body">
              <span class="label" id="lbl-gapless">Gapless Playback</span>
              <span class="hint">Play tracks without gaps</span>
            </div>
            <button
              class="switch"
              class:on={gapless}
              role="switch"
              aria-checked={gapless}
              aria-labelledby="lbl-gapless"
              onclick={() => { gapless = !gapless; save("gapless", gapless); }}
            >
              <span class="knob"></span>
            </button>
          </div>

          <div class="row">
            <div class="body">
              <span class="label" id="lbl-norm">Volume Normalization</span>
              <span class="hint">Normalize volume across tracks</span>
            </div>
            <button
              class="switch"
              class:on={normalizeVolume}
              role="switch"
              aria-checked={normalizeVolume}
              aria-labelledby="lbl-norm"
              onclick={() => { normalizeVolume = !normalizeVolume; save("normalizeVolume", normalizeVolume); }}
            >
              <span class="knob"></span>
            </button>
          </div>

          <div class="row slider-row">
            <div class="body row">
              <div>
                <span class="label">Default Volume</span>
                <span class="hint">Volume on app start</span>
              </div>
              <span class="value-chip">{defaultVolume}%</span>
            </div>
            <input
              type="range" min="0" max="100" step="5"
              aria-label="Default volume percent"
              bind:value={defaultVolume}
              onchange={() => save("defaultVolume", Number(defaultVolume))}
              class="range-input"
              style="--fill:{defaultVolume}%"
            />
          </div>
        </div>
      {:else if activeTab === "services"}
        <h3 class="group-title">Music Services</h3>
        <div class="group">
          <div class="row">
            <div class="body">
              <div class="service-head">
                <span class="label">Spotify</span>
                <span class="status">
                  <span class="status-dot" class:on={spotifyConnected}></span>
                  <span class="hint">{spotifyConnected ? "Connected" : "Not connected"}</span>
                </span>
              </div>
              <span class="hint">
                {spotifyConnected && spotifyAccountName
                  ? spotifyAccountName
                  : "Import your liked songs and playlists"}
              </span>
            </div>
            {#if spotifyConnected}
              <button
                class="pill-btn danger"
                disabled={authBusy === "spotify-out"}
                onclick={() => disconnect("spotify")}
              >
                {authBusy === "spotify-out" ? "Working…" : "Disconnect"}
              </button>
            {:else}
              <button
                class="pill-btn accent"
                disabled={authBusy === "spotify"}
                onclick={() => connect("spotify")}
              >
                Connect
              </button>
            {/if}
          </div>

          <div class="row">
            <div class="body">
              <div class="service-head">
                <span class="label">YouTube Music</span>
                <span class="status">
                  <span class="status-dot" class:on={youtubeMusicConnected}></span>
                  <span class="hint">{youtubeMusicConnected ? "Connected" : "Not connected"}</span>
                </span>
              </div>
              <span class="hint">
                {youtubeMusicConnected && youtubeAccountName
                  ? youtubeAccountName
                  : "Import your library and playlists"}
              </span>
            </div>
            {#if youtubeMusicConnected}
              <button
                class="pill-btn danger"
                disabled={authBusy === "google-out"}
                onclick={() => disconnect("google")}
              >
                {authBusy === "google-out" ? "Working…" : "Disconnect"}
              </button>
            {:else}
              <button
                class="pill-btn accent"
                disabled={authBusy === "google"}
                onclick={() => connect("google")}
              >
                Connect
              </button>
            {/if}
          </div>
        </div>

        {#if authError || loginError}
          <div class="banner error" role="alert">{authError || loginError}</div>
        {/if}

        <h3 class="group-title">Sync</h3>
        <div class="group">
          <div class="row">
            <div class="body">
              <span class="label" id="lbl-sync">Auto Sync</span>
              <span class="hint">Auto-sync providers every 30 minutes</span>
            </div>
            <button
              class="switch"
              class:on={autoSync}
              role="switch"
              aria-checked={autoSync}
              aria-labelledby="lbl-sync"
              onclick={() => { autoSync = !autoSync; save("autoSync", autoSync); }}
            >
              <span class="knob"></span>
            </button>
          </div>

          <div class="row">
            <div class="body">
              <span class="label" id="lbl-import">Import Playlists</span>
              <span class="hint">Import provider playlists into library</span>
            </div>
            <button
              class="switch"
              class:on={importPlaylists}
              role="switch"
              aria-checked={importPlaylists}
              aria-labelledby="lbl-import"
              onclick={() => { importPlaylists = !importPlaylists; save("importPlaylists", importPlaylists); }}
            >
              <span class="knob"></span>
            </button>
          </div>

          <div class="row">
            <div class="body">
              <span class="label">Last Sync</span>
              <span class="hint">
                {lastSyncLabel ? formatTimestamp(lastSyncLabel) : "Never synced"}
                {#if syncState && syncState.spotify_tracks + syncState.youtube_music_tracks > 0}
                  · {syncState.spotify_tracks + syncState.youtube_music_tracks} tracks
                {/if}
              </span>
            </div>
            <button class="pill-btn accent" disabled={syncing} onclick={runSync}>
              {syncing ? "Syncing…" : "Sync Now"}
            </button>
          </div>
        </div>
        {#if syncMessage}
          <div class="banner" class:error={syncError} role={syncError ? "alert" : "status"}>{syncMessage}</div>
        {/if}
      {:else if activeTab === "storage"}
        <h3 class="group-title">Storage</h3>
        <div class="group">
          <div class="row">
            <div class="body">
              <span class="label">Download Quality</span>
              <span class="hint">Quality for downloaded tracks</span>
            </div>
            <select
              aria-label="Download quality"
              bind:value={downloadQuality}
              onchange={() => save("downloadQuality", downloadQuality)}
              class="select-input"
            >
              <option value="High (320kbps)">High (320kbps)</option>
              <option value="Medium (160kbps)">Medium (160kbps)</option>
              <option value="Low (96kbps)">Low (96kbps)</option>
            </select>
          </div>

          <div class="row">
            <div class="body">
              <span class="label">Cache Size</span>
              <span class="hint">
                {storage
                  ? `${storage.track_count} ${storage.track_count === 1 ? "track" : "tracks"} cached`
                  : "Offline cache storage"}
              </span>
            </div>
            <span class="value-chip">{storage ? formatBytes(storage.bytes) : "—"}</span>
            <button class="pill-btn" disabled={clearing} onclick={clearCacheNow}>
              {clearing ? "Clearing…" : "Clear Cache"}
            </button>
          </div>

          <div class="row">
            <div class="body">
              <span class="label" id="lbl-dl">Auto Download</span>
              <span class="hint">Download tracks for offline listening</span>
            </div>
            <button
              class="switch"
              class:on={autoDownload}
              role="switch"
              aria-checked={autoDownload}
              aria-labelledby="lbl-dl"
              onclick={() => { autoDownload = !autoDownload; save("autoDownload", autoDownload); }}
            >
              <span class="knob"></span>
            </button>
          </div>
        </div>
        {#if storageError}
          <div class="banner error" role="alert">{storageError}</div>
        {/if}
      {:else if activeTab === "about"}
        <h3 class="group-title">About</h3>
        <div class="group">
          <div class="row">
            <div class="body">
              <span class="label">Version</span>
              <span class="hint">Divine music player</span>
            </div>
            <span class="value-chip">{appVersion}</span>
          </div>

          <div class="row">
            <div class="body">
              <span class="label">Reset Settings</span>
              <span class="hint">Restore all settings to defaults</span>
            </div>
            <button class="pill-btn danger" disabled={resetting} onclick={resetAll}>
              {resetting ? "Resetting…" : "Reset All"}
            </button>
          </div>
        </div>
      {/if}
    </div>
  {/key}
</div>

<style>
  .settings-view {
    padding: 4px 16px 220px;
    max-width: 760px;
    margin: 0 auto;
  }

  .settings-header {
    margin-bottom: 12px;
    padding: 0 2px;
  }

  .settings-header h1 {
    font-size: 34px;
    font-weight: 700;
    margin: 0;
    line-height: 1.1;
  }

  .settings-header p {
    font-size: 16px;
    color: var(--text-2, #8c8c87);
    margin: 3px 0 0;
  }

  .settings-tabs {
    display: flex;
    align-items: center;
    gap: 2px;
    padding: 5px;
    margin-bottom: 18px;
    border-radius: 24px;
    background: var(--surface, #1a1a1a);
    box-shadow: var(--shadow-up);
    overflow-x: auto;
    scrollbar-width: none;
    animation: rise 360ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
  }

  .settings-tabs::-webkit-scrollbar {
    display: none;
  }

  .settings-tab {
    flex: 1 0 auto;
    min-height: 44px;
    padding: 0 8px;
    border: none;
    border-radius: 19px;
    background: transparent;
    color: var(--text-2, #8c8c87);
    font-size: 14px;
    font-weight: 700;
    white-space: nowrap;
    cursor: pointer;
    transition:
      background-color 200ms ease,
      color 200ms ease,
      box-shadow 200ms ease,
      transform 120ms cubic-bezier(0.2, 0, 0, 1);
  }

  .settings-tab:active {
    transform: scale(0.96);
  }

  .settings-tab.active {
    background: var(--accent, #f2f2ee);
    color: var(--on-accent, #0a0a0a);
    box-shadow: var(--shadow-knob);
  }

  @media (hover: hover) and (pointer: fine) {
    .settings-tab:not(.active):hover {
      color: var(--text, #f2f2ee);
      background: rgba(255, 255, 255, 0.05);
    }
  }

  .settings-panel {
    display: flex;
    flex-direction: column;
    gap: 8px;
    animation: rise 280ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
    outline: none;
  }

  .banner {
    padding: 11px 14px;
    border-radius: 14px;
    background: var(--surface, #1a1a1a);
    box-shadow: var(--shadow-up);
    color: var(--text, #f2f2ee);
    font-size: 14px;
    line-height: 1.3;
    margin-bottom: 10px;
    animation: rise 220ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
  }

  .banner.error {
    color: var(--accent-red, #ff453a);
  }

  .group-title {
    font-size: 12px;
    font-weight: 700;
    letter-spacing: 1.6px;
    text-transform: uppercase;
    color: var(--text-2, #8c8c87);
    margin: 10px 4px 0;
  }

  .group-title:first-child {
    margin-top: 0;
  }

  .group {
    border-radius: 18px;
    background: var(--surface, #1a1a1a);
    box-shadow: var(--shadow-up);
    padding: 2px 0;
    overflow: hidden;
    margin-bottom: 6px;
  }

  .row {
    position: relative;
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 12px 14px;
    min-height: 64px;
    flex-wrap: wrap;
  }

  .row + .row::before {
    content: "";
    position: absolute;
    top: 0;
    left: 14px;
    right: 14px;
    height: 1px;
    background: rgba(255, 255, 255, 0.06);
  }

  .slider-row {
    flex-direction: column;
    align-items: stretch;
    gap: 8px;
    padding-bottom: 16px;
  }

  .body {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .body.row {
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }

  .body.row > div {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .service-head {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
  }

  .status {
    display: inline-flex;
    align-items: center;
    gap: 5px;
  }

  .status-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--text-2, #8c8c87);
    box-shadow: 0 0 0 2px rgba(0, 0, 0, 0.4);
  }

  .status-dot.on {
    background: var(--accent-red, #ff453a);
  }

  .label {
    font-size: 18px;
    font-weight: 700;
    line-height: 1.15;
  }

  .hint {
    font-size: 13px;
    color: var(--text-2, #8c8c87);
    line-height: 1.25;
  }

  .value-chip {
    flex-shrink: 0;
    font-size: 14px;
    font-weight: 700;
    padding: 5px 10px;
    border-radius: 10px;
    background: var(--recessed, #030303);
    box-shadow: var(--shadow-dn);
    color: var(--text, #f2f2ee);
    font-variant-numeric: tabular-nums;
  }

  .switch {
    position: relative;
    width: 58px;
    height: 32px;
    flex-shrink: 0;
    padding: 0;
    border: none;
    border-radius: 16px;
    background: var(--recessed, #030303);
    box-shadow: var(--shadow-dn);
    cursor: pointer;
    transition:
      background-color 200ms cubic-bezier(0.23, 1, 0.32, 1),
      box-shadow 200ms ease;
  }

  .switch .knob {
    position: absolute;
    top: 3px;
    left: 3px;
    width: 26px;
    height: 26px;
    border-radius: 13px;
    background: var(--knob, #242424);
    box-shadow: var(--shadow-knob);
    transition:
      transform 260ms var(--ease-spring, cubic-bezier(0.22, 1, 0.36, 1)),
      background-color 200ms ease,
      box-shadow 200ms ease;
  }

  .switch.on {
    background: var(--accent-red, #ff453a);
    box-shadow:
      inset 0px 1px 0px rgba(255, 255, 255, 0.35),
      0px 3px 10px rgba(0, 0, 0, 0.55);
  }

  .switch.on .knob {
    transform: translateX(26px);
    background: #0a0a0a;
    box-shadow: 0 2px 5px rgba(0, 0, 0, 0.4);
  }

  .switch:active .knob {
    transform: scale(0.92);
  }

  .switch.on:active .knob {
    transform: translateX(26px) scale(0.92);
  }

  .pill-btn {
    flex-shrink: 0;
    min-height: 44px;
    padding: 0 16px;
    border: none;
    border-radius: 22px;
    background: var(--recessed, #030303);
    box-shadow: var(--shadow-dn);
    color: var(--text, #f2f2ee);
    font-size: 15px;
    font-weight: 700;
    cursor: pointer;
    transition:
      transform 120ms cubic-bezier(0.2, 0, 0, 1),
      opacity 140ms ease,
      background-color 160ms ease,
      color 160ms ease;
  }

  .pill-btn.accent {
    background: var(--accent-red, #ff453a);
    color: #ffffff;
    box-shadow: var(--shadow-knob);
  }

  .pill-btn.danger {
    color: var(--accent-red, #ff453a);
  }

  .pill-btn:active {
    transform: scale(0.95);
  }

  .pill-btn:disabled {
    opacity: 0.55;
    pointer-events: none;
  }

  @media (hover: hover) and (pointer: fine) {
    .pill-btn.accent:hover {
      background: #ff5c52;
    }
    .pill-btn:not(.accent):not(.danger):hover {
      color: var(--accent-red, #ff453a);
    }
  }

  .range-input {
    -webkit-appearance: none;
    appearance: none;
    width: 100%;
    height: 14px;
    border-radius: 7px;
    background: linear-gradient(
      to right,
      var(--accent-red, #ff453a) 0 var(--fill, 0%),
      var(--recessed, #030303) var(--fill, 0%) 100%
    );
    box-shadow: var(--shadow-dn);
    outline: none;
    cursor: pointer;
    margin: 12px 0 10px;
  }

  .range-input::-webkit-slider-thumb {
    -webkit-appearance: none;
    appearance: none;
    width: 26px;
    height: 26px;
    border-radius: 13px;
    background: var(--knob, #242424);
    box-shadow: var(--shadow-knob);
    border: 1px solid rgba(255, 255, 255, 0.12);
    cursor: pointer;
  }

  .range-input::-moz-range-thumb {
    width: 26px;
    height: 26px;
    border-radius: 13px;
    background: var(--knob, #242424);
    box-shadow: var(--shadow-knob);
    border: 1px solid rgba(255, 255, 255, 0.12);
    cursor: pointer;
  }

  .select-input {
    flex-shrink: 0;
    min-height: 44px;
    padding: 0 12px;
    border: none;
    border-radius: 12px;
    background: var(--recessed, #030303);
    box-shadow: var(--shadow-dn);
    color: var(--text, #f2f2ee);
    font-size: 15px;
    font-weight: 700;
    outline: none;
    cursor: pointer;
  }

  @keyframes rise {
    from {
      opacity: 0;
      transform: translateY(10px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  @media (min-width: 720px) {
    .settings-view {
      padding: 10px 28px 220px;
    }
    .settings-tab {
      padding: 0 18px;
    }
  }
</style>
