<script lang="ts">
  import { appState, setRoute, setLandscape, setPlaying, setCurrentTrack, setPlaybackState } from "./lib/state.ts";
  import { getSettings, setSetting, onPlaybackState } from "./lib/api.ts";
  import { applyTheme, type ThemeId, THEMES } from "./lib/theme.ts";

  import Sidebar from "./lib/components/Sidebar.svelte";
  import HomeView from "./lib/components/HomeView.svelte";
  import LibraryView from "./lib/components/LibraryView.svelte";
  import PlayerView from "./lib/components/PlayerView.svelte";
  import SettingsView from "./lib/components/SettingsView.svelte";
  import LoginView from "./lib/components/LoginView.svelte";
  import MiniPlayer from "./lib/components/MiniPlayer.svelte";

  let themeId = $state(appState.themeId);
  let blur = $state(appState.blur);
  let reducedMotion = $state(appState.reducedMotion);

  $effect(() => {
    const theme = THEMES[themeId];
    if (theme) applyTheme(theme, blur);
  });

  $effect(() => {
    appState.themeId = themeId;
    appState.blur = blur;
    appState.reducedMotion = reducedMotion;
  });

  $effect(() => {
    const handleResize = () => setLandscape(window.innerWidth > window.innerHeight);
    window.addEventListener("resize", handleResize);
    handleResize();
    return () => window.removeEventListener("resize", handleResize);
  });

  $effect(() => {
    window.addEventListener("popstate", () => {
      appState.route = window.location.pathname;
    });
  });

  $effect(() => {
    const unsub = onPlaybackState((state) => {
      setPlaybackState(state);
    });
    return () => unsub.then((u) => u());
  });

  function navigate(path: string) {
    appState.sidebarOpen = false;
    setRoute(path);
  }

  function getTheme() {
    return THEMES[themeId];
  }

  $effect(() => {
    getSettings().then((s: any) => {
      if (s?.themeId) themeId = s.themeId;
      if (s?.blur) blur = s.blur;
      if (s?.reducedMotion !== undefined) reducedMotion = s.reducedMotion;
    });
  });
</script>

<div class="app" class:landscape={appState.isLandscape} class:sidebar-open={appState.sidebarOpen}>
  <div class="bg-pattern" class:dots={getTheme().pattern === "dots"} class:grid={getTheme().pattern === "grid"}></div>

  <Sidebar {themeId} {blur} {reducedMotion} onNavigate={navigate} onToggle={() => toggleSidebar()} />

  <main class="main-content">
    <header class="top-bar">
      <button class="sidebar-toggle" onclick={() => toggleSidebar()} title="Menu">
        <span class="hamburger"></span>
        <span class="hamburger"></span>
        <span class="hamburger"></span>
      </button>
      <div class="app-logo" onclick={() => navigate("/home")}>⬡ DIVINE</div>
      <div class="top-spacer"></div>
      {#if appState.isAuthenticated}
        <button class="nav-icon-btn" onclick={() => navigate("/library")} title="Library">▣</button>
        <button class="nav-icon-btn" onclick={() => navigate("/player")} title="Player">♪</button>
        <button class="nav-icon-btn" onclick={() => navigate("/settings")} title="Settings">⚙</button>
      {:else}
        <button class="nav-icon-btn" onclick={() => navigate("/login")} title="Login">⬡</button>
      {/if}
    </header>

    {#if appState.route === "/login"}
      <LoginView onLogin={() => { appState.isAuthenticated = true; navigate("/home"); }} />
    {:else if appState.route === "/home"}
      <HomeView />
    {:else if appState.route === "/library"}
      <LibraryView />
    {:else if appState.route === "/player"}
      <PlayerView {blur} {reducedMotion} />
    {:else if appState.route === "/settings"}
      <SettingsView
        themeId={themeId}
        blur={blur}
        reducedMotion={reducedMotion}
        onThemeChange={(id: ThemeId) => { themeId = id; }}
        onBlurChange={(b: "none" | "light" | "medium" | "heavy") => { blur = b; }}
        onReducedMotionChange={(v: boolean) => { reducedMotion = v; }}
      />
    {/if}

    {#if appState.showMiniPlayer && appState.route !== "/player" && appState.route !== "/login"}
      <MiniPlayer onOpen={() => navigate("/player")} />
    {/if}
  </main>
</div>

<style>
  :global(html) {
    font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, sans-serif;
    -webkit-font-smoothing: antialiased;
    touch-callout: none;
    -webkit-user-select: none;
    -khtml-user-select: none;
    -moz-user-select: none;
    -ms-user-select: none;
    user-select: none;
  }

  * {
    box-sizing: border-box;
    -webkit-tap-highlight-color: transparent;
  }

  body {
    margin: 0;
    padding: 0;
    background: var(--theme-bg, #0f172a);
    color: var(--theme-text, #f8fafc);
    height: 100vh;
    width: 100vw;
    overflow: hidden;
  }

  .app {
    display: flex;
    height: 100vh;
    width: 100vw;
    overflow: hidden;
  }

  .app.landscape {
    flex-direction: row;
  }

  .app:not(.landscape) {
    flex-direction: column;
  }

  .bg-pattern {
    position: fixed;
    top: 0;
    left: 0;
    width: 100vw;
    height: 100vh;
    z-index: -2;
    opacity: 0.5;
    pointer-events: none;
  }

  .bg-pattern.dots {
    background-image: radial-gradient(var(--theme-border, #334155) 1px, transparent 1px);
    background-size: 20px 20px;
  }

  .bg-pattern.grid {
    background-image:
      linear-gradient(var(--theme-border, #334155) 1px, transparent 1px),
      linear-gradient(90deg, var(--theme-border, #334155) 1px, transparent 1px);
    background-size: 40px 40px;
  }

  .sidebar {
    position: fixed;
    top: 0;
    left: 0;
    width: 280px;
    height: 100vh;
    background: var(--theme-surface, #1e293b);
    border-right: 1px solid var(--theme-border, #334155);
    z-index: 100;
    display: none;
    flex-direction: column;
    backdrop-filter: blur(var(--theme-blur-radius, 60px));
  }

  .app.landscape .sidebar {
    display: flex;
  }

  .sidebar-header {
    padding: 24px;
    border-bottom: 1px solid var(--theme-border, #334155);
  }

  .sidebar-logo {
    font-size: 20px;
    font-weight: 700;
    letter-spacing: -0.5px;
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .sidebar-nav {
    flex: 1;
    padding: 24px;
    overflow-y: auto;
  }

  .sidebar-nav-item {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 12px 16px;
    border-radius: 10px;
    color: var(--theme-text-muted, #94a3b8);
    cursor: pointer;
    transition: all 0.2s;
    font-size: 14px;
    font-weight: 500;
    border: none;
    background: transparent;
    width: 100%;
    text-align: left;
  }

  .sidebar-nav-item:hover {
    background: rgba(255, 255, 255, 0.05);
    color: var(--theme-text, #f8fafc);
  }

  .sidebar-nav-item.active {
    background: var(--theme-accent, #6366f1);
    color: #ffffff;
  }

  .sidebar-footer {
    padding: 24px;
    border-top: 1px solid var(--theme-border, #334155);
  }

  .main-content {
    flex: 1;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    position: relative;
  }

  .app:not(.landscape) .main-content {
  }

  .top-bar {
    display: flex;
    align-items: center;
    height: 56px;
    padding: 0 16px;
    background: rgba(0, 0, 0, 0.25);
    border-bottom: 1px solid var(--theme-border, #334155);
    backdrop-filter: blur(var(--theme-blur-radius, 60px));
    z-index: 50;
    flex-shrink: 0;
  }

  .app.landscape .top-bar {
    height: 56px;
  }

  .sidebar-toggle {
    display: none;
    background: none;
    border: none;
    padding: 8px;
    cursor: pointer;
    color: var(--theme-text, #f8fafc);
  }

  .app:not(.landscape) .sidebar-toggle {
    display: block;
  }

  .hamburger {
    display: block;
    width: 20px;
    height: 2px;
    background: var(--theme-text, #f8fafc);
    margin: 4px 0;
    border-radius: 2px;
    transition: all 0.3s;
  }

  .app-logo {
    font-size: 16px;
    font-weight: 700;
    color: var(--theme-accent, #6366f1);
    cursor: pointer;
    letter-spacing: -0.5px;
    margin-left: 8px;
  }

  .top-spacer {
    flex: 1;
  }

  .nav-icon-btn {
    width: 40px;
    height: 40px;
    border-radius: 10px;
    border: none;
    background: transparent;
    color: var(--theme-text-muted, #94a3b8);
    font-size: 18px;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    transition: all 0.2s;
    margin-left: 8px;
  }

  .nav-icon-btn:hover {
    background: rgba(255, 255, 255, 0.05);
    color: var(--theme-text, #f8fafc);
  }

  .route-content {
    flex: 1;
    overflow-y: auto;
    padding: 0;
  }

  [data-reduced-motion="on"] *,
  .app[data-reduced-motion="on"] * {
    transition: none !important;
    animation: none !important;
  }
</style>