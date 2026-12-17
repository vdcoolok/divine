<script lang="ts">
  import { $state, $effect } from "svelte";
  import { applyTheme, type ThemeId, THEMES } from "./lib/theme.ts";
  import LoginView from "./lib/components/LoginView.svelte";
  import HomeView from "./lib/components/HomeView.svelte";
  import LibraryView from "./lib/components/LibraryView.svelte";
  import PlayerView from "./lib/components/PlayerView.svelte";
  import SettingsView from "./lib/components/SettingsView.svelte";

  let route: string = "/home";
  let themeId: ThemeId = "dot";
  let blur: "none" | "light" | "medium" | "heavy" = "medium";
  let reducedMotion: boolean = false;
  let isAuthenticated: boolean = false;

  $effect(() => {
    const theme = THEMES[themeId];
    if (theme) applyTheme(theme, blur);
    document.documentElement.style.setProperty("--reduced-motion", reducedMotion ? "on" : "off");
  });

  function navigate(path: string) {
    route = path;
    window.history.pushState({}, "", path);
  }

  $effect(() => {
    window.addEventListener("popstate", () => {
      route = window.location.pathname;
    });
  });

  function getTheme() {
    return THEMES[themeId];
  }
</script>

<div class="app" class:dark={getTheme().id === "dark" || getTheme().id === "dot"}>
  <!-- Dotted theme background -->
  <div class="bg-pattern" class:dots={getTheme().pattern === "dots"} class:grid={getTheme().pattern === "grid"}></div>

  <!-- Top bar -->
  <header class="top-bar">
    <button class="nav-btn" onclick={() => navigate("/home")} class:active={route === "/home"}>
      <span class="icon">◆</span>
      <span class="label">Home</span>
    </button>
    <button class="nav-btn" onclick={() => navigate("/library")} class:active={route === "/library"}>
      <span class="icon">▣</span>
      <span class="label">Library</span>
    </button>
    <div class="spacer"></div>
    <button class="nav-btn" onclick={() => navigate("/settings")} class:active={route === "/settings"}>
      <span class="icon">⚙</span>
      <span class="label">Settings</span>
    </button>
  </header>

  {#if route === "/login"}
    <LoginView {isAuthenticated} onLogin={() => { isAuthenticated = true; navigate("/home"); }} />
  {:else if route === "/home"}
    <HomeView theme={getTheme()} />
  {:else if route === "/library"}
    <LibraryView theme={getTheme()} />
  {:else if route === "/player"}
    <PlayerView theme={getTheme()} {blur} {reducedMotion} />
  {:else if route === "/settings"}
    <SettingsView 
      themeId={themeId} 
      blur={blur} 
      reducedMotion={reducedMotion}
      onThemeChange={(id: ThemeId) => { themeId = id; }}
      onBlurChange={(b: "none" | "light" | "medium" | "heavy") => { blur = b; }}
      onReducedMotionChange={(v: boolean) => { reducedMotion = v; }}
    />
  {/if}

  <!-- Player mini-bar -->
  {#if route !== "/player" && route !== "/login"}
    <div class="mini-player">
      <div class="mini-info">
        <div class="mini-title">Divine</div>
        <div class="mini-subtitle">Ready to play</div>
      </div>
      <button class="mini-open" onclick={() => navigate("/player")}>Open Player</button>
    </div>
  {/if}
</div>

<style>
  :global(html) {
    font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, sans-serif;
    -webkit-font-smoothing: antialiased;
  }

  * {
    box-sizing: border-box;
  }

  body {
    margin: 0;
    padding: 0;
    background: var(--theme-bg, #0f172a);
    color: var(--theme-text, #f8fafc);
    height: 100vh;
    overflow: hidden;
  }

  .app {
    display: flex;
    flex-direction: column;
    height: 100vh;
    width: 100vw;
  }

  .bg-pattern {
    position: fixed;
    top: 0;
    left: 0;
    width: 100vw;
    height: 100vh;
    z-index: -1;
    opacity: 0.6;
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

  .top-bar {
    display: flex;
    align-items: center;
    height: 56px;
    padding: 0 16px;
    background: rgba(0, 0, 0, 0.3);
    border-bottom: 1px solid var(--theme-border, #334155);
    backdrop-filter: blur(var(--theme-blur-radius, 60px));
  }

  .nav-btn {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 16px;
    background: transparent;
    border: none;
    color: var(--theme-text, #f8fafc);
    cursor: pointer;
    font-size: 14px;
    border-radius: 8px;
    transition: background 0.2s;
  }

  .nav-btn:hover {
    background: rgba(255, 255, 255, 0.05);
  }

  .nav-btn.active {
    background: var(--theme-accent, #6366f1);
    color: #ffffff;
  }

  .nav-btn .icon {
    font-size: 18px;
  }

  .nav-btn .label {
    font-size: 14px;
    font-weight: 500;
  }

  .spacer {
    flex: 1;
  }

  .mini-player {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 12px 16px;
    background: var(--theme-surface, #1e293b);
    border-top: 1px solid var(--theme-border, #334155);
  }

  .mini-info {
    flex: 1;
  }

  .mini-title {
    font-weight: 600;
    font-size: 14px;
  }

  .mini-subtitle {
    font-size: 12px;
    color: var(--theme-text-muted, #94a3b8);
  }

  .mini-open {
    padding: 8px 16px;
    background: var(--theme-accent, #6366f1);
    color: #ffffff;
    border: none;
    border-radius: 8px;
    cursor: pointer;
    font-size: 13px;
    font-weight: 500;
  }

  .mini-open:hover {
    opacity: 0.9;
  }

  /* Reduced motion */
  [data-reduced-motion="on"] *,
  .app[data-reduced-motion="on"] * {
    transition: none !important;
    animation: none !important;
  }
</style>