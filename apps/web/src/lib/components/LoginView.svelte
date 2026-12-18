<script lang="ts">
  import { rememberGuest, setLoginError } from "../state.ts";
  import { startProviderSignIn } from "../api.ts";
  import Icon from "./Icon.svelte";

  let { onLogin = () => {}, externalError = "" } = $props();

  let loading = $state(false);
  let error = $state("");

  async function signIn(provider: "google" | "spotify") {
    error = "";
    setLoginError("");
    const native = (window as any).DivineNative;
    if (provider === "google" && typeof native?.loginGoogle === "function") {
      loading = true;
      try {
        native.loginGoogle();
      } catch (e: any) {
        error = typeof e === "string" ? e : e?.message ?? "Could not open Google sign-in";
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
    if (typeof (window as any).__TAURI_INTERNALS__ !== "object") {
      error = "Sign-in requires the Divine app.";
      return;
    }
    loading = true;
    try {
      await startProviderSignIn(provider);
    } catch (e: any) {
      error = typeof e === "string" ? e : e?.message ?? "Could not start sign-in";
    } finally {
      loading = false;
    }
  }

  function continueAsGuest() {
    setLoginError("");
    rememberGuest(true);
    onLogin();
  }
</script>

<div class="login-view">
  <div class="login-backdrop" aria-hidden="true">
    <div class="dot-grid"></div>
    <div class="glow"></div>
  </div>

  <div class="login-inner">
    <section class="hero" style="--i: 1" aria-label="Divine">
      <div class="hero-stage" aria-hidden="true">
        <div class="halo-glow"></div>
        <span class="ring ring-a"></span>
        <span class="ring ring-b"></span>
        <img class="cherub" src="/cherub.png" alt="" draggable="false" />
        <span class="pixel spark-a"></span>
        <span class="pixel spark-b"></span>
        <span class="pixel spark-c"></span>
      </div>
      <div class="hero-copy">
        <p class="eyebrow">Your music, lifted</p>
        <h1 class="dot-display">Welcome to <span>Divine</span></h1>
        <p class="subtitle">Playlists, songs, and streams — all in one place.</p>
      </div>
    </section>

    <section class="auth-panel" style="--i: 2" aria-label="Sign in">
      <div class="auth-actions">
        <button class="provider-btn primary" onclick={() => signIn("google")} disabled={loading}>
          <span class="provider-icon"><Icon name="google" size={20} /></span>
          <span class="provider-label">Continue with Google</span>
          <span class="provider-go" aria-hidden="true"><Icon name="chevron-right" size={18} /></span>
        </button>

        <button class="provider-btn surface" onclick={() => signIn("spotify")} disabled={loading}>
          <span class="provider-icon"><Icon name="spotify" size={20} /></span>
          <span class="provider-label">Continue with Spotify</span>
          <span class="provider-go" aria-hidden="true"><Icon name="chevron-right" size={18} /></span>
        </button>

        {#if error || externalError}
          <div class="error-msg" role="alert">{error || externalError}</div>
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

      <p class="footer-note">
        <span>Spotify</span>
        <i aria-hidden="true"></i>
        <span>YouTube Music</span>
        <i aria-hidden="true"></i>
        <span>Local files</span>
      </p>
    </section>
  </div>
</div>

<style>
  .login-view {
    position: relative;
    height: 100%;
    overflow-y: auto;
    overflow-x: hidden;
    background: var(--bg, #0a0a0a);
    padding: calc(14px + env(safe-area-inset-top, 0px))
      calc(18px + env(safe-area-inset-right, 0px))
      calc(16px + env(safe-area-inset-bottom, 0px))
      calc(18px + env(safe-area-inset-left, 0px));
    scrollbar-width: none;
  }

  .login-view::-webkit-scrollbar {
    display: none;
    width: 0;
    height: 0;
  }

  .login-backdrop {
    position: absolute;
    inset: 0;
    overflow: hidden;
    pointer-events: none;
  }

  .dot-grid {
    position: absolute;
    inset: 0;
    background-image: radial-gradient(rgba(242, 242, 238, 0.07) 1px, transparent 1.3px);
    background-size: 20px 20px;
    mask-image: radial-gradient(ellipse 85% 65% at 50% 32%, #000 25%, transparent 78%);
    -webkit-mask-image: radial-gradient(ellipse 85% 65% at 50% 32%, #000 25%, transparent 78%);
  }

  .glow {
    position: absolute;
    left: 50%;
    top: -22%;
    width: 150%;
    height: 78%;
    transform: translateX(-50%);
    background: radial-gradient(
      ellipse at 50% 42%,
      rgba(255, 69, 58, 0.22),
      rgba(255, 69, 58, 0.07) 42%,
      transparent 70%
    );
  }

  .login-inner {
    position: relative;
    z-index: 1;
    width: 100%;
    max-width: 430px;
    min-height: 100%;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
  }

  .hero {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 16px;
    padding: 14px 0 18px;
    text-align: center;
    animation: rise 520ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
    animation-delay: calc(var(--i) * 55ms);
  }

  .hero-stage {
    position: relative;
    width: min(60vw, 244px);
    aspect-ratio: 1;
    display: grid;
    place-items: center;
    flex: none;
  }

  .halo-glow {
    position: absolute;
    inset: 4%;
    border-radius: 50%;
    background: radial-gradient(
      circle,
      rgba(255, 69, 58, 0.32),
      rgba(255, 69, 58, 0.09) 48%,
      transparent 70%
    );
    animation: halo-pulse 5.5s ease-in-out infinite;
  }

  .ring {
    position: absolute;
    border-radius: 50%;
    pointer-events: none;
  }

  .ring-a {
    inset: 2%;
    border: 1px dashed rgba(242, 242, 238, 0.13);
    animation: spin 36s linear infinite;
  }

  .ring-b {
    inset: 11%;
    border: 1px solid rgba(255, 69, 58, 0.24);
    box-shadow: inset 0 0 22px rgba(255, 69, 58, 0.08);
  }

  .cherub {
    position: relative;
    z-index: 1;
    display: block;
    width: 82%;
    height: auto;
    user-select: none;
    -webkit-user-drag: none;
    filter:
      drop-shadow(0 12px 26px rgba(255, 69, 58, 0.32))
      drop-shadow(0 2px 0 rgba(0, 0, 0, 0.55));
    animation: bob 5.5s ease-in-out infinite;
  }

  .pixel {
    position: absolute;
    width: 5px;
    height: 5px;
    z-index: 2;
    background: var(--text, #f2f2ee);
    box-shadow: 0 0 10px rgba(255, 69, 58, 0.95);
    animation: twinkle 2.8s ease-in-out infinite;
  }

  .spark-a {
    top: 16%;
    right: 9%;
    animation-delay: -0.4s;
  }

  .spark-b {
    bottom: 22%;
    left: 6%;
    width: 4px;
    height: 4px;
    background: var(--accent-red, #ff453a);
    animation-delay: -1.3s;
  }

  .spark-c {
    top: 44%;
    left: 1%;
    width: 3px;
    height: 3px;
    animation-delay: -2.1s;
  }

  .hero-copy {
    display: flex;
    flex-direction: column;
    align-items: center;
  }

  .eyebrow {
    margin: 0 0 6px;
    font-size: 12px;
    font-weight: 700;
    line-height: 1;
    letter-spacing: 2.6px;
    text-transform: uppercase;
    color: var(--accent-red, #ff453a);
  }

  h1 {
    margin: 0;
    font-size: clamp(36px, 9.5vw, 46px);
    font-weight: 800;
    line-height: 0.98;
    letter-spacing: 0.5px;
  }

  h1 span {
    color: var(--accent-red, #ff453a);
    text-shadow: 0 0 22px rgba(255, 69, 58, 0.35);
  }

  .subtitle {
    margin: 8px 0 0;
    max-width: 300px;
    font-size: 15px;
    line-height: 1.3;
    color: var(--text-2, #8c8c87);
  }

  .auth-panel {
    padding: 12px;
    border-radius: 28px;
    background: linear-gradient(180deg, rgba(26, 26, 26, 0.94), rgba(15, 15, 15, 0.94));
    box-shadow:
      inset 0 1px 0 rgba(255, 255, 255, 0.07),
      0 0 0 1px var(--border, #262626),
      0 18px 40px rgba(0, 0, 0, 0.55);
    animation: rise 580ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
    animation-delay: calc(var(--i) * 55ms);
  }

  .auth-actions {
    display: flex;
    flex-direction: column;
    gap: 9px;
  }

  .provider-btn {
    position: relative;
    display: flex;
    align-items: center;
    gap: 12px;
    width: 100%;
    min-height: 56px;
    padding: 6px 8px 6px 10px;
    border: none;
    border-radius: 20px;
    font-size: 18px;
    font-weight: 700;
    text-align: left;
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

  .provider-icon {
    width: 38px;
    height: 38px;
    flex: none;
    display: grid;
    place-items: center;
    border-radius: 12px;
  }

  .primary .provider-icon {
    background: rgba(10, 10, 10, 0.08);
  }

  .surface .provider-icon {
    background: rgba(255, 255, 255, 0.06);
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.09);
  }

  .provider-label {
    flex: 1;
    min-width: 0;
  }

  .provider-go {
    width: 34px;
    height: 34px;
    flex: none;
    display: grid;
    place-items: center;
    border-radius: 50%;
    opacity: 0.7;
    transition: transform 160ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)), opacity 160ms ease;
  }

  .primary .provider-go {
    background: rgba(10, 10, 10, 0.08);
  }

  .surface .provider-go {
    color: var(--text-2, #8c8c87);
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
    .provider-btn:hover:not(:disabled) .provider-go {
      transform: translateX(2px);
      opacity: 1;
    }
    .guest-btn:hover:not(:disabled) {
      color: var(--accent-red, #ff453a);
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
    padding: 1px 6px;
  }

  .or-line {
    flex: 1;
    height: 1px;
    background: var(--border, #262626);
  }

  .or-text {
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 1.8px;
    text-transform: uppercase;
    color: var(--text-2, #8c8c87);
  }

  .guest-btn {
    width: 100%;
    min-height: 48px;
    border: none;
    border-radius: 18px;
    background: var(--recessed, #030303);
    box-shadow: var(--shadow-dn);
    color: var(--text, #f2f2ee);
    font-size: 16px;
    font-weight: 700;
    cursor: pointer;
    transition:
      transform 120ms cubic-bezier(0.2, 0, 0, 1),
      color 160ms ease,
      opacity 140ms ease;
  }

  .guest-btn:active:not(:disabled) {
    transform: scale(0.97);
    color: var(--accent-red, #ff453a);
  }

  .guest-btn:disabled {
    opacity: 0.5;
  }

  .footer-note {
    display: flex;
    align-items: center;
    justify-content: center;
    flex-wrap: wrap;
    gap: 8px;
    margin: 12px 0 2px;
    font-size: 11px;
    font-weight: 700;
    line-height: 1;
    letter-spacing: 1.2px;
    text-transform: uppercase;
    color: var(--text-2, #8c8c87);
  }

  .footer-note i {
    width: 3px;
    height: 3px;
    border-radius: 50%;
    background: var(--accent-red, #ff453a);
    opacity: 0.8;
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

  @keyframes bob {
    0%,
    100% {
      transform: translateY(0);
    }
    50% {
      transform: translateY(-7px);
    }
  }

  @keyframes halo-pulse {
    0%,
    100% {
      opacity: 0.75;
      transform: scale(0.97);
    }
    50% {
      opacity: 1;
      transform: scale(1.03);
    }
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  @keyframes twinkle {
    0%,
    100% {
      opacity: 0.25;
      transform: scale(0.8);
    }
    50% {
      opacity: 1;
      transform: scale(1.15);
    }
  }

  @media (max-height: 740px) {
    .hero {
      gap: 10px;
      padding: 8px 0 12px;
    }

    .hero-stage {
      width: min(46vw, 184px);
    }

    .eyebrow {
      display: none;
    }

    h1 {
      font-size: clamp(30px, 8.4vw, 38px);
    }

    .subtitle {
      margin-top: 6px;
      font-size: 14px;
    }
  }

  @media (orientation: landscape) and (max-height: 540px) {
    .login-view {
      padding-top: calc(10px + env(safe-area-inset-top, 0px));
      padding-bottom: calc(10px + env(safe-area-inset-bottom, 0px));
    }

    .login-inner {
      max-width: 720px;
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 340px);
      grid-template-areas: "hero panel";
      column-gap: 24px;
      align-items: center;
    }

    .hero {
      grid-area: hero;
      gap: 12px;
      padding: 4px 0;
    }

    .hero-stage {
      width: min(42vh, 168px);
    }

    .eyebrow,
    .subtitle {
      display: none;
    }

    h1 {
      font-size: clamp(28px, 8.5vh, 38px);
    }

    .auth-panel {
      grid-area: panel;
      align-self: center;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .hero,
    .auth-panel,
    .cherub,
    .ring-a,
    .halo-glow,
    .pixel {
      animation: none;
    }

    .provider-btn,
    .provider-go,
    .guest-btn {
      transition: none;
    }
  }

  /* Desktop / fullscreen landscape split */
  @media (orientation: landscape) and (min-width: 820px) and (min-height: 540px) {
    .login-view {
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 32px 48px;
    }

    .login-inner {
      width: 100%;
      max-width: 940px;
      min-height: 0;
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 380px);
      column-gap: clamp(36px, 5vw, 80px);
      align-items: center;
    }

    .hero {
      padding: 0;
      gap: 20px;
      align-items: flex-start;
      text-align: left;
      justify-content: center;
    }

    .hero-stage {
      width: clamp(200px, 34vh, 320px);
    }

    .hero-copy {
      align-items: flex-start;
    }

    .eyebrow {
      margin-bottom: 10px;
    }

    h1 {
      font-size: clamp(42px, 4.6vw, 64px);
      line-height: 1;
      letter-spacing: 0.5px;
    }

    .subtitle {
      max-width: 360px;
      margin-top: 12px;
      font-size: 16px;
      line-height: 1.45;
    }

    .auth-panel {
      padding: 14px;
      border-radius: 30px;
    }
  }
</style>
