<script lang="ts">
  import { appState } from "../state.ts";
  import Icon from "./Icon.svelte";

  let { onLogin = () => {} } = $props();

  let loading = $state(false);
  let error = $state("");

  async function signIn(provider: "google" | "spotify") {
    error = "";
    const native = (window as any).DivineNative;
    if (provider === "google" && typeof native?.loginGoogle === "function") {
      loading = true;
      try {
        native.loginGoogle();
      } catch (e: any) {
        error = e?.message ?? "Could not open Google sign-in";
      } finally {
        loading = false;
      }
      return;
    }
    if (provider === "spotify" && typeof native?.loginSpotify === "function") {
      loading = true;
      try {
        native.loginSpotify();
      } catch (e: any) {
        error = e?.message ?? "Could not open Spotify sign-in";
      } finally {
        loading = false;
      }
      return;
    }
    error = "Sign-in is available in the Divine Android app.";
  }

  function continueAsGuest() {
    appState.isAuthenticated = true;
    onLogin();
  }
</script>

<div class="login-view">
  <div class="login-inner">
    <header class="welcome-head" style="--i: 0">
      <h1>Welcome to Divine</h1>
      <p class="subtitle">Your music, playlists, and songs in one place.</p>
    </header>

    <div class="auth-actions" style="--i: 1">
      <button class="provider-btn primary" onclick={() => signIn("google")} disabled={loading}>
        <Icon name="google" size={20} />
        <span>Continue with Google</span>
      </button>

      <button class="provider-btn surface" onclick={() => signIn("spotify")} disabled={loading}>
        <Icon name="spotify" size={20} />
        <span>Continue with Spotify</span>
      </button>

      {#if error}
        <div class="error-msg" role="alert">{error}</div>
      {/if}

      <div class="or-row" aria-hidden="true">
        <span class="or-line"></span>
        <span class="or-text">or</span>
        <span class="or-line"></span>
      </div>

      <button class="guest-btn" onclick={continueAsGuest} disabled={loading}>
        Continue as guest
      </button>
    </div>

    <p class="footer-note" style="--i: 2">Spotify, YouTube Music, and local songs.</p>
  </div>
</div>

<style>
  .login-view {
    height: 100%;
    overflow-y: auto;
    background: var(--bg, #0a0a0a);
    padding: calc(28px + env(safe-area-inset-top, 0px)) 18px calc(40px + env(safe-area-inset-bottom, 0px));
    scrollbar-width: none;
  }

  .login-view::-webkit-scrollbar {
    display: none;
    width: 0;
    height: 0;
  }

  .login-inner {
    width: 100%;
    max-width: 430px;
    margin: 0 auto;
    padding-bottom: 16px;
  }

  .welcome-head {
    margin: 4px 0 22px;
    animation: rise 460ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
    animation-delay: calc(var(--i) * 55ms);
  }

  .welcome-head h1 {
    margin: 0 0 8px;
    font-size: clamp(34px, 9vw, 44px);
    font-weight: 700;
    line-height: 1.02;
    letter-spacing: 0.4px;
  }

  .subtitle {
    margin: 0;
    font-size: 16px;
    line-height: 1.3;
    color: var(--text-2, #8c8c87);
  }

  .auth-actions {
    display: flex;
    flex-direction: column;
    gap: 10px;
    animation: rise 540ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
    animation-delay: calc(var(--i) * 55ms);
  }

  .provider-btn {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: flex-start;
    gap: 10px;
    width: 100%;
    min-height: 54px;
    padding: 0 18px;
    border: none;
    border-radius: 27px;
    font-size: 18px;
    font-weight: 700;
    cursor: pointer;
    transition:
      transform 120ms cubic-bezier(0.2, 0, 0, 1),
      background-color 180ms ease,
      box-shadow 180ms ease,
      opacity 160ms ease;
  }

  .provider-btn.primary {
    background: var(--accent, #f2f2ee);
    color: var(--on-accent, #0a0a0a);
    box-shadow: var(--shadow-knob);
  }

  .provider-btn.surface {
    background: var(--surface, #1a1a1a);
    color: var(--text, #f2f2ee);
    box-shadow: var(--shadow-up);
  }

  .provider-btn:active:not(:disabled) {
    transform: scale(0.97);
  }

  .provider-btn:disabled {
    opacity: 0.5;
    cursor: default;
  }

  @media (hover: hover) and (pointer: fine) {
    .provider-btn.primary:hover:not(:disabled) {
      background: #ffffff;
    }
    .provider-btn.surface:hover:not(:disabled) {
      background: #212121;
    }
  }

  .error-msg {
    padding: 10px 14px;
    border-radius: 12px;
    background: var(--recessed, #030303);
    box-shadow: var(--shadow-dn);
    color: var(--accent-red, #ff453a);
    font-size: 14px;
    font-weight: 700;
  }

  .or-row {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 4px 2px;
  }

  .or-line {
    flex: 1;
    height: 1px;
    background: var(--border, #262626);
  }

  .or-text {
    font-size: 13px;
    font-weight: 700;
    letter-spacing: 1.4px;
    text-transform: uppercase;
    color: var(--text-2, #8c8c87);
  }

  .guest-btn {
    min-height: 48px;
    border: none;
    border-radius: 24px;
    background: transparent;
    color: var(--text, #f2f2ee);
    font-size: 16px;
    font-weight: 700;
    cursor: pointer;
    transition: transform 120ms cubic-bezier(0.2, 0, 0, 1), color 160ms ease, opacity 140ms ease;
  }

  .guest-btn:active:not(:disabled) {
    transform: scale(0.97);
    color: var(--accent-red, #ff453a);
  }

  .guest-btn:disabled {
    opacity: 0.5;
  }

  @media (hover: hover) and (pointer: fine) {
    .guest-btn:hover:not(:disabled) {
      color: var(--accent-red, #ff453a);
    }
  }

  .footer-note {
    margin: 22px 0 0;
    text-align: center;
    font-size: 13px;
    color: var(--text-2, #8c8c87);
    animation: rise 560ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
    animation-delay: calc(var(--i) * 55ms);
  }

  @keyframes rise {
    from {
      opacity: 0;
      transform: translateY(14px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }
</style>
