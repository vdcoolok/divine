<script lang="ts">
  import { $state } from "svelte";

  export let isAuthenticated: boolean = false;
  export let onLogin: () => void;

  let spotifyClientId = "";
  let ytCookies = "";
  let loading = false;

  async function handleSpotifyLogin() {
    loading = true;
    // In production, this opens the Spotify OAuth URL in a browser
    // For now, simulate authentication
    await new Promise((r) => setTimeout(r, 1000));
    isAuthenticated = true;
    onLogin();
    loading = false;
  }

  async function handleYTMusicLogin() {
    loading = true;
    await new Promise((r) => setTimeout(r, 1000));
    isAuthenticated = true;
    onLogin();
    loading = false;
  }
</script>

<div class="login-view">
  <div class="login-card">
    <div class="login-header">
      <div class="logo">⬡</div>
      <h1>Divine</h1>
      <p class="subtitle">Connect your music to get started</p>
    </div>

    <div class="login-options">
      <button class="login-btn spotify" onclick={handleSpotifyLogin} disabled={loading}>
        <span class="btn-icon">◆</span>
        {#if loading}Connecting...{:else}Connect Spotify{/if}
      </button>

      <button class="login-btn youtube" onclick={handleYTMusicLogin} disabled={loading}>
        <span class="btn-icon">▶</span>
        {#if loading}Connecting...{:else}Connect YouTube Music{/if}
      </button>
    </div>

    <div class="spotify-setup" style="margin-top: 24px; padding: 16px; background: rgba(255,255,255,0.05); border-radius: 12px;">
      <h3 style="margin: 0 0 12px 0; font-size: 14px;">Spotify Setup</h3>
      <p style="font-size: 12px; opacity: 0.7; margin: 0 0 12px 0;">
        Enter your Spotify Client ID from the Developer Dashboard.
      </p>
      <input 
        type="text" 
        placeholder="Client ID" 
        bind:value={spotifyClientId}
        style="width: 100%; padding: 8px; border-radius: 6px; border: 1px solid #334155; background: #0f172a; color: #f8fafc;"
      />
      <p style="font-size: 11px; opacity: 0.5; margin-top: 8px;">
        Once logged in, you can choose which playlists to import.
      </p>
    </div>

    <div class="footer-note" style="margin-top: 24px; font-size: 12px; opacity: 0.6;">
      Divine supports Spotify, YouTube Music, and local files.<br/>
      Create your own music universe.
    </div>
  </div>
</div>

<style>
  .login-view {
    display: flex;
    align-items: center;
    justify-content: center;
    height: 100vh;
    background: var(--theme-bg, #0f172a);
  }

  .login-card {
    width: 100%;
    max-width: 400px;
    padding: 40px 24px;
  }

  .login-header {
    text-align: center;
    margin-bottom: 40px;
  }

  .logo {
    font-size: 48px;
    margin-bottom: 12px;
  }

  .login-header h1 {
    font-size: 32px;
    font-weight: 700;
    margin: 0 0 8px 0;
    letter-spacing: -0.5px;
  }

  .subtitle {
    font-size: 16px;
    color: var(--theme-text-muted, #94a3b8);
    margin: 0;
  }

  .login-options {
    display: flex;
    flex-direction: column;
    gap: 12px;
    margin-bottom: 32px;
  }

  .login-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 10px;
    padding: 14px 20px;
    border: none;
    border-radius: 12px;
    font-size: 15px;
    font-weight: 600;
    cursor: pointer;
    transition: all 0.2s;
  }

  .login-btn.spotify {
    background: #1db954;
    color: #ffffff;
  }

  .login-btn.spotify:hover:not(:disabled) {
    background: #1ed760;
    transform: translateY(-1px);
  }

  .login-btn.youtube {
    background: #ff0000;
    color: #ffffff;
  }

  .login-btn.youtube:hover:not(:disabled) {
    background: #ff4444;
    transform: translateY(-1px);
  }

  .login-btn:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }

  .btn-icon {
    font-size: 20px;
  }

  .footer-note {
    text-align: center;
    line-height: 1.6;
  }
</style>