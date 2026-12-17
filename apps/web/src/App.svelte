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

<div class="app" class:landscape={appState.isLandscape} class:sidebar-open={appState.sidebarOpen} data-reduced-motion={appState.reducedMotion ? "on" : undefined}>
  <div class="bg-pattern" class:dots={getTheme().pattern === "dots"} class:grid={getTheme().pattern === "grid"}></div>

  <Sidebar {themeId} {blur} {reducedMotion} onNavigate={navigate} onToggle={() => toggleSidebar()} />

  <main class="main-content">
    <header class="top-bar">
      <button class="sidebar-toggle" onclick={() => toggleSidebar()} onkeydown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggleSidebar(); } }} title="Menu" aria-label="Menu" aria-expanded={appState.sidebarOpen} aria-haspopup="true">
        <span class="hamburger"></span>
        <span class="hamburger"></span>
        <span class="hamburger"></span>
      </button>
      <button class="app-logo" onclick={() => navigate("/home")} onkeydown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); navigate("/home"); } }} title="Home" aria-label="Go to Home">⬡ DIVINE</button>
      <div class="top-spacer"></div>
      {#if appState.isAuthenticated}
        <button class="nav-icon-btn" onclick={() => navigate("/library")} onkeydown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); navigate("/library"); } }} title="Library" aria-label="Library">▣</button>
        <button class="nav-icon-btn" onclick={() => navigate("/player")} onkeydown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); navigate("/player"); } }} title="Player" aria-label="Player">♪</button>
        <button class="nav-icon-btn" onclick={() => navigate("/settings")} onkeydown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); navigate("/settings"); } }} title="Settings" aria-label="Settings">⚙</button>
      {:else}
        <button class="nav-icon-btn" onclick={() => navigate("/login")} onkeydown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); navigate("/login"); } }} title="Login" aria-label="Login">⬡</button>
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

  :global(body) {
    background: var(--theme-bg, #0f172a);
    color: var(--theme-text, #f8fafc);
  }

  :root {
    --dur-press: 100ms;
    --dur-hover: 150ms;
    --dur-enter: 300ms;
    --dur-exit: 200ms;
    --dur-track: 100ms;

    --ease-press: cubic-bezier(0.2, 0, 0, 1);
    --ease-hover: cubic-bezier(0.4, 0, 0.2, 1);
    --ease-enter: cubic-bezier(0.16, 1, 0.3, 1);
    --ease-exit: cubic-bezier(0.4, 0, 1, 1);
    --ease-track: linear;

    --space-1: 4px;
    --space-2: 8px;
    --space-3: 12px;
    --space-4: 16px;
    --space-5: 20px;
    --space-6: 24px;
    --space-8: 32px;

    --radius-sm: 6px;
    --radius-md: 10px;
    --radius-lg: 14px;
    --radius-xl: 16px;
    --radius-full: 9999px;

    --touch-target: 44px;
    --focus-ring: 0 0 0 3px rgba(99, 102, 241, 0.4);
  }

  [data-reduced-motion="on"] {
    --dur-press: 0ms;
    --dur-hover: 0ms;
    --dur-enter: 0ms;
    --dur-exit: 0ms;
    --dur-track: 0ms;
  }

  .app {
    display: flex;
    height: 100vh;
    width: 100vw;
    overflow: hidden;
    background: var(--theme-bg, #0f172a);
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
    border-radius: 8px;
    transition: background var(--dur-hover) var(--ease-hover);
    width: var(--touch-target);
    height: var(--touch-target);
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .app:not(.landscape) .sidebar-toggle {
    display: flex;
  }

  .sidebar-toggle:focus-visible {
    outline: none;
    box-shadow: var(--focus-ring);
  }

  .sidebar-toggle:active {
    background: rgba(255, 255, 255, 0.1);
    transform: scale(0.96);
  }

  @media (hover: none) {
    .sidebar-toggle:hover {
      background: transparent;
    }
  }

  .hamburger {
    display: block;
    width: 20px;
    height: 2px;
    background: var(--theme-text, #f8fafc);
    margin: 4px 0;
    border-radius: 2px;
    transition: transform var(--dur-hover) var(--ease-hover), background var(--dur-hover) var(--ease-hover);
  }

  .app-logo {
    font-size: 16px;
    font-weight: 700;
    color: var(--theme-accent, #6366f1);
    cursor: pointer;
    letter-spacing: -0.5px;
    margin-left: 8px;
    background: none;
    border: none;
    padding: 4px 8px;
    border-radius: 8px;
    transition: background var(--dur-hover) var(--ease-hover);
  }

  .app-logo:focus-visible {
    outline: none;
    box-shadow: var(--focus-ring);
  }

  .app-logo:active {
    background: rgba(99, 102, 241, 0.1);
    transform: scale(0.96);
  }

  @media (hover: none) {
    .app-logo:hover {
      background: transparent;
    }
  }

  .top-spacer {
    flex: 1;
  }

  .nav-icon-btn {
    width: var(--touch-target);
    height: var(--touch-target);
    border-radius: var(--radius-md);
    border: none;
    background: transparent;
    color: var(--theme-text-muted, #94a3b8);
    font-size: 18px;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    transition: background var(--dur-hover) var(--ease-hover), color var(--dur-hover) var(--ease-hover);
    margin-left: 8px;
  }

  .nav-icon-btn:focus-visible {
    outline: none;
    box-shadow: var(--focus-ring);
  }

  .nav-icon-btn:active {
    background: rgba(255, 255, 255, 0.1);
    transform: scale(0.94);
  }

  .nav-icon-btn:hover {
    background: rgba(255, 255, 255, 0.05);
    color: var(--theme-text, #f8fafc);
  }

  @media (hover: none) {
    .nav-icon-btn:hover {
      background: transparent;
      color: var(--theme-text-muted, #94a3b8);
    }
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