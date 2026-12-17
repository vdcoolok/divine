<script lang="ts">
  import { appState, setRoute, setPlaying, setCurrentTrack } from "../state.ts";
  import { getPlaybackState } from "../api.ts";

  let { themeId = "dot", blur = "medium", reducedMotion = false, onNavigate = () => {}, onToggle = () => {} } = $props();

  $effect(() => {
    getPlaybackState().then((s: any) => {
      setPlaying(s.state === "playing");
      if (s.track) setCurrentTrack(s.track);
    });
  });

  const navItems = [
    { path: "/home", icon: "◆", label: "Home" },
    { path: "/library", icon: "▣", label: "Library" },
    { path: "/player", icon: "♪", label: "Player" },
    { path: "/settings", icon: "⚙", label: "Settings" },
  ];
</script>

<aside class="sidebar">
  <div class="sidebar-header">
    <div class="sidebar-logo">⬡ Divine</div>
    <p class="sidebar-subtitle" style="font-size: 11px; opacity: 0.6; margin-top: 4px;">
      Your music, your way
    </p>
  </div>

  <nav class="sidebar-nav">
    {#each navItems as item}
      <button
        class="sidebar-nav-item"
        class:active={appState.route === item.path}
        onclick={() => { onNavigate(item.path); }}
        onkeydown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onNavigate(item.path); } }}
        aria-label={item.label}
        aria-current={appState.route === item.path ? "page" : undefined}
        type="button"
      >
        <span class="nav-icon">{item.icon}</span>
        <span class="nav-label">{item.label}</span>
      </button>
    {/each}
  </nav>

  <div class="sidebar-footer">
    <div class="sidebar-section" style="margin-bottom: 16px;">
      <div class="section-title" style="font-size: 11px; text-transform: uppercase; letter-spacing: 1px; opacity: 0.7; margin-bottom: 12px;">
        Account
      </div>
      {#if appState.isAuthenticated}
        <button class="sidebar-nav-item" aria-label="Profile" type="button">
          <span class="nav-icon">👤</span>
          <span class="nav-label">Profile</span>
        </button>
        <button class="sidebar-nav-item" aria-label="Connected Services" type="button">
          <span class="nav-icon">🔗</span>
          <span class="nav-label">Connected Services</span>
        </button>
      {:else}
        <button class="sidebar-nav-item" onclick={() => onNavigate("/login")} onkeydown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onNavigate("/login"); } }} style="background: var(--theme-accent, #6366f1); color: #ffffff;" aria-label="Log In" type="button">
          <span class="nav-icon">⬡</span>
          <span class="nav-label">Log In</span>
        </button>
      {/if}
    </div>

    <div class="sidebar-section">
      <div class="section-title" style="font-size: 11px; text-transform: uppercase; letter-spacing: 1px; opacity: 0.7; margin-bottom: 12px;">
        Appearance
      </div>
      <button class="sidebar-nav-item" onclick={() => onNavigate("/settings")} onkeydown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onNavigate("/settings"); } }} style="color: var(--theme-text-muted, #94a3b8);" aria-label="Themes" type="button">
        <span class="nav-icon">🎨</span>
        <span class="nav-label">Themes</span>
      </button>
    </div>
  </div>
</aside>

<style>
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
    box-shadow: 4px 0 20px rgba(0, 0, 0, 0.3);
  }

  @media (min-width: 768px) and (orientation: landscape) {
    .sidebar {
      display: flex;
    }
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
    color: var(--theme-accent, #6366f1);
  }

  .sidebar-subtitle {
    font-size: 12px;
    opacity: 0.6;
    margin-top: 4px;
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
    border-radius: var(--radius-md);
    color: var(--theme-text-muted, #94a3b8);
    cursor: pointer;
    transition: background var(--dur-hover) var(--ease-hover), color var(--dur-hover) var(--ease-hover);
    font-size: 14px;
    font-weight: 500;
    border: none;
    background: transparent;
    width: 100%;
    text-align: left;
    min-height: var(--touch-target);
  }

  .sidebar-nav-item:focus-visible {
    outline: none;
    box-shadow: var(--focus-ring);
  }

  .sidebar-nav-item:active {
    background: rgba(255, 255, 255, 0.08);
    transform: scale(0.98);
  }

  .sidebar-nav-item:hover {
    background: rgba(255, 255, 255, 0.05);
    color: var(--theme-text, #f8fafc);
  }

  .sidebar-nav-item.active {
    background: var(--theme-accent, #6366f1);
    color: #ffffff;
  }

  @media (hover: none) {
    .sidebar-nav-item:hover {
      background: transparent;
      color: var(--theme-text-muted, #94a3b8);
    }
    .sidebar-nav-item:active {
      background: rgba(255, 255, 255, 0.08);
      transform: scale(0.98);
    }
  }

  .sidebar-footer {
    padding: 24px;
    border-top: 1px solid var(--theme-border, #334155);
  }

  .sidebar-section {
    margin-bottom: 20px;
  }

  .section-title {
    font-size: 10px;
    text-transform: uppercase;
    letter-spacing: 1px;
    opacity: 0.6;
    margin-bottom: 8px;
  }

  .nav-icon {
    font-size: 18px;
    width: 24px;
    text-align: center;
  }
</style>