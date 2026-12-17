<script lang="ts">
  import { appState } from "../state.ts";
  import { connectSpotify, connectYouTubeMusic } from "../api.ts";

  let { onLogin = () => {} } = $props();

  let spotifyClientId = $state("");
  let ytCookies = $state("");
  let loading = $state(false);
  let spotifyError = $state("");
  let ytError = $state("");

  const SPOTIFY_AUTH_URL = "https://accounts.spotify.com/authorize";
  const SPOTIFY_CLIENT_ID = ""; // User enters their own
  const SPOTIFY_REDIRECT_URI = "http://localhost:5173/callback";
  const SPOTIFY_SCOPES = [
    "user-read-private",
    "user-read-email",
    "user-library-read",
    "playlist-read-private",
    "playlist-read-collaborative",
    "user-top-read",
    "user-read-recently-played",
  ].join(" ");

  async function handleSpotifyLogin() {
    if (!spotifyClientId.trim()) {
      spotifyError = "Please enter your Spotify Client ID";
      return;
    }
    loading = true;
    spotifyError = "";
    try {
      await connectSpotify(spotifyClientId.trim());
      appState.spotifyConnected = true;
      appState.isAuthenticated = true;
      appState.spotifyClientId = spotifyClientId.trim();
      onLogin();
    } catch (e: any) {
      spotifyError = e.message ?? "Spotify connection failed";
    } finally {
      loading = false;
    }
  }

  async function handleYTMusicLogin() {
    if (!ytCookies.trim()) {
      ytError = "Please paste your YouTube Music cookies";
      return;
    }
    loading = true;
    ytError = "";
    try {
      await connectYouTubeMusic(ytCookies.trim());
      appState.youtubeMusicConnected = true;
      appState.isAuthenticated = true;
      appState.youtubeMusicCookies = ytCookies.trim();
      onLogin();
    } catch (e: any) {
      ytError = e.message ?? "YouTube Music connection failed";
    } finally {
      loading = false;
    }
  }

  function openSpotifyOAuth() {
    const params = new URLSearchParams({
      client_id: spotifyClientId.trim(),
      response_type: "token",
      redirect_uri: SPOTIFY_REDIRECT_URI,
      scope: SPOTIFY_SCOPES,
    });
    const url = `${SPOTIFY_AUTH_URL}?${params}`;
    window.open(url, "spotify-oauth", "width=500,height=600");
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

    {#if spotifyError}
      <div class="error-msg">{spotifyError}</div>
    {/if}
    {#if ytError}
      <div class="error-msg">{ytError}</div>
    {/if}

    <div class="spotify-setup">
      <h3>Spotify Setup</h3>
      <p class="setup-hint">
        Get your Client ID from the <a href="https://developer.spotify.com/dashboard" target="_blank" rel="noopener">Spotify Developer Dashboard</a>.
      </p>
      <input
        type="text"
        placeholder="Spotify Client ID"
        bind:value={spotifyClientId}
        class="client-id-input"
      />
      <button class="oauth-btn" onclick={openSpotifyOAuth} disabled={!spotifyClientId.trim() || loading}>
        Open Spotify OAuth
      </button>
      <p class="setup-hint">
        OAuth flow opens in a popup. After authorizing, your playlists and liked songs will be available in Library.
      </p>
    </div>

    <div class="yt-setup" style="margin-top: 20px;">
      <h3>YouTube Music Setup</h3>
      <p class="setup-hint">
        Export your YouTube Music cookies (use a browser extension like "Get cookies.txt") and paste them below.
      </p>
      <textarea
        placeholder="Paste cookies.txt content here..."
        bind:value={ytCookies}
        class="cookies-input"
      ></textarea>
      <p class="setup-hint">
        Cookie-based auth lets you browse your YouTube Music library without OAuth.
      </p>
    </div>

    <div class="footer-note">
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
    padding: 24px;
  }

  .login-card {
    width: 100%;
    max-width: 420px;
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
    border-radius: var(--radius-lg);
    font-size: 15px;
    font-weight: 600;
    cursor: pointer;
    transition: background var(--dur-hover) var(--ease-hover), transform var(--dur-press) var(--ease-press), opacity var(--dur-hover) var(--ease-hover);
    min-height: var(--touch-target);
  }

  .login-btn.spotify {
    background: #1db954;
    color: #ffffff;
  }

  .login-btn.spotify:focus-visible {
    outline: none;
    box-shadow: var(--focus-ring);
  }

  .login-btn.spotify:active:not(:disabled) {
    transform: scale(0.96);
  }

  .login-btn.spotify:hover:not(:disabled) {
    background: #1ed760;
    transform: translateY(-1px);
  }

  .login-btn.youtube {
    background: #ff0000;
    color: #ffffff;
  }

  .login-btn.youtube:focus-visible {
    outline: none;
    box-shadow: var(--focus-ring);
  }

  .login-btn.youtube:active:not(:disabled) {
    transform: scale(0.96);
  }

  .login-btn.youtube:hover:not(:disabled) {
    background: #ff4444;
    transform: translateY(-1px);
  }

  .login-btn:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }

  @media (hover: none) {
    .login-btn.spotify:hover:not(:disabled) {
      transform: translateY(0);
    }
    .login-btn.youtube:hover:not(:disabled) {
      transform: translateY(0);
    }
  }

  .btn-icon {
    font-size: 20px;
  }

  .error-msg {
    margin-bottom: 16px;
    padding: 10px 14px;
    background: rgba(239, 68, 68, 0.15);
    border: 1px solid rgba(239, 68, 68, 0.3);
    border-radius: 8px;
    color: #fca5a5;
    font-size: 13px;
  }

  .spotify-setup, .yt-setup {
    background: rgba(255, 255, 255, 0.04);
    border: 1px solid var(--theme-border, #334155);
    border-radius: 12px;
    padding: 16px;
    margin-bottom: 20px;
  }

  .spotify-setup h3, .yt-setup h3 {
    margin: 0 0 10px 0;
    font-size: 14px;
    font-weight: 600;
  }

  .setup-hint {
    font-size: 12px;
    color: var(--theme-text-muted, #94a3b8);
    margin: 0 0 10px 0;
    line-height: 1.5;
  }

  .setup-hint a {
    color: var(--theme-accent, #6366f1);
    text-decoration: none;
  }

  .setup-hint a:hover {
    text-decoration: underline;
  }

  .client-id-input {
    width: 100%;
    padding: 10px 12px;
    border-radius: var(--radius-md);
    border: 1px solid var(--theme-border, #334155);
    background: var(--theme-bg, #0f172a);
    color: var(--theme-text, #f8fafc);
    font-size: 14px;
    margin-bottom: 10px;
    outline: none;
    min-height: var(--touch-target);
    transition: border-color var(--dur-hover) var(--ease-hover), box-shadow var(--dur-hover) var(--ease-hover);
  }

  .client-id-input:focus {
    outline: none;
    box-shadow: var(--focus-ring);
    border-color: var(--theme-accent, #6366f1);
  }

  .oauth-btn {
    width: 100%;
    padding: 10px;
    border-radius: var(--radius-md);
    border: 1px solid var(--theme-accent, #6366f1);
    background: transparent;
    color: var(--theme-accent, #6366f1);
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    transition: background var(--dur-hover) var(--ease-hover), color var(--dur-hover) var(--ease-hover), border-color var(--dur-hover) var(--ease-hover), transform var(--dur-press) var(--ease-press);
    min-height: var(--touch-target);
  }

  .oauth-btn:focus-visible {
    outline: none;
    box-shadow: var(--focus-ring);
  }

  .oauth-btn:active:not(:disabled) {
    transform: scale(0.96);
  }

  .oauth-btn:hover:not(:disabled) {
    background: var(--theme-accent, #6366f1);
    color: #ffffff;
  }

  .oauth-btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .cookies-input {
    width: 100%;
    min-height: 80px;
    padding: 10px 12px;
    border-radius: var(--radius-md);
    border: 1px solid var(--theme-border, #334155);
    background: var(--theme-bg, #0f172a);
    color: var(--theme-text, #f8fafc);
    font-size: 13px;
    font-family: inherit;
    resize: vertical;
    margin-bottom: 10px;
    outline: none;
    transition: border-color var(--dur-hover) var(--ease-hover), box-shadow var(--dur-hover) var(--ease-hover);
  }

  .cookies-input:focus {
    outline: none;
    box-shadow: var(--focus-ring);
    border-color: var(--theme-accent, #6366f1);
  }

  .footer-note {
    text-align: center;
    font-size: 12px;
    opacity: 0.6;
    line-height: 1.6;
    margin-top: 8px;
  }
</style>