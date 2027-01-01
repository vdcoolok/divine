<script lang="ts">
  import { tick } from "svelte";
  import ReactIsland from "../../components/ReactIsland.svelte";
  import FluidSignInWaitCardBridge from "../../components/FluidSignInWaitCardBridge.tsx";
  import {
    browserSignIn,
    cancelBrowserSignIn,
    confirmBrowserSignIn,
    reopenBrowserSignIn,
  } from "../providerSignIn.svelte.ts";

  let dialogEl: HTMLDivElement | undefined = $state();
  let previousFocus: HTMLElement | null = null;

  function onConfirm() {
    void confirmBrowserSignIn();
  }

  function onReopen() {
    void reopenBrowserSignIn();
  }

  function onCancel() {
    cancelBrowserSignIn();
  }

  $effect(() => {
    if (!browserSignIn.active) return;
    previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const onKeydown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        cancelBrowserSignIn();
        return;
      }
      if (event.key !== "Tab" || !dialogEl) return;
      const focusable = Array.from(
        dialogEl.querySelectorAll<HTMLElement>(
          'button:not(:disabled), [href], input, [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => el.offsetParent !== null);
      if (focusable.length === 0) {
        event.preventDefault();
        dialogEl.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || document.activeElement === dialogEl)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKeydown, true);
    void tick().then(() => dialogEl?.focus({ preventScroll: true }));
    return () => {
      window.removeEventListener("keydown", onKeydown, true);
      const restore = previousFocus;
      previousFocus = null;
      if (restore && restore.isConnected) restore.focus({ preventScroll: true });
    };
  });
</script>

{#if browserSignIn.active}
  <div class="signin-wait" role="presentation">
    <div class="signin-wait-backdrop" aria-hidden="true">
      <span class="signin-wait-lobe lobe-a"></span>
      <span class="signin-wait-lobe lobe-b"></span>
      <span class="signin-wait-lobe lobe-c"></span>
      <span class="signin-wait-lobe lobe-d"></span>
    </div>
    <div
      class="signin-wait-shell"
      class:provider-google={(browserSignIn.provider ?? "google") === "google"}
      class:provider-spotify={browserSignIn.provider === "spotify"}
      bind:this={dialogEl}
      role="dialog"
      aria-modal="true"
      aria-labelledby="signin-wait-title"
      aria-describedby="signin-wait-desc"
      tabindex="-1"
    >
      <div class="signin-wait-aura" aria-hidden="true">
        <i class="aura-a"></i>
        <i class="aura-b"></i>
        <i class="aura-c"></i>
      </div>
      <ReactIsland
        component={FluidSignInWaitCardBridge}
        props={{
          provider: browserSignIn.provider ?? "google",
          reopening: browserSignIn.reopening,
          confirming: browserSignIn.confirming,
          error: browserSignIn.error,
          account: browserSignIn.account,
          onConfirm,
          onReopen,
          onCancel,
        }}
      />
    </div>
  </div>
{/if}

<style>
  .signin-wait {
    position: fixed;
    inset: 0;
    z-index: 1950;
    display: grid;
    place-items: center;
    padding: calc(22px + env(safe-area-inset-top, 0px)) calc(18px + env(safe-area-inset-right, 0px))
      calc(22px + env(safe-area-inset-bottom, 0px)) calc(18px + env(safe-area-inset-left, 0px));
    overflow: hidden;
  }

  .signin-wait-backdrop {
    position: absolute;
    inset: 0;
    overflow: hidden;
    background: color-mix(in srgb, var(--bg, #0a0a0a) 68%, transparent);
    animation: signin-wait-scrim 260ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
  }

  .signin-wait-lobe {
    position: absolute;
    border-radius: 50%;
    filter: blur(70px);
    opacity: 0.35;
    pointer-events: none;
  }

  .lobe-a {
    width: 52vw;
    height: 52vw;
    max-width: 620px;
    max-height: 620px;
    left: -14vw;
    top: -18vw;
    background: #4285f4;
  }

  .lobe-b {
    width: 44vw;
    height: 44vw;
    max-width: 540px;
    max-height: 540px;
    right: -12vw;
    bottom: -16vw;
    background: #ea4335;
    opacity: 0.28;
  }

  .lobe-c {
    width: 36vw;
    height: 36vw;
    max-width: 440px;
    max-height: 440px;
    right: 4vw;
    top: -12vw;
    background: #fbbc05;
    opacity: 0.22;
  }

  .lobe-d {
    width: 34vw;
    height: 34vw;
    max-width: 420px;
    max-height: 420px;
    left: 12vw;
    bottom: -16vw;
    background: #34a853;
    opacity: 0.24;
  }

  .signin-wait:has(.provider-spotify) .lobe-a {
    background: #1db954;
    opacity: 0.42;
  }

  .signin-wait:has(.provider-spotify) .lobe-b {
    background: #0ea5a0;
    opacity: 0.32;
  }

  .signin-wait:has(.provider-spotify) .lobe-c {
    background: #38bdf8;
    opacity: 0.24;
  }

  .signin-wait:has(.provider-spotify) .lobe-d {
    background: #84cc16;
    opacity: 0.24;
  }

  .signin-wait-shell {
    --sw-a: #4285f4;
    --sw-b: #ea4335;
    --sw-c: #fbbc05;
    --sw-d: #34a853;
    position: relative;
    isolation: isolate;
    width: min(430px, 100%);
    max-height: 100%;
    outline: none;
    display: grid;
    place-items: center;
  }

  .signin-wait-shell.provider-spotify {
    --sw-a: #1ed760;
    --sw-b: #0ea5a0;
    --sw-c: #38bdf8;
    --sw-d: #84cc16;
  }

  .signin-wait-aura {
    position: absolute;
    inset: -76px -54px;
    z-index: -1;
    pointer-events: none;
    filter: blur(34px);
    opacity: 0.9;
  }

  .signin-wait-aura i {
    position: absolute;
    display: block;
    border-radius: 50%;
  }

  .aura-a {
    width: 58%;
    height: 62%;
    left: -4%;
    top: 2%;
    background: color-mix(in srgb, var(--sw-a) 78%, transparent);
    animation: signin-wait-drift 7s ease-in-out infinite alternate;
  }

  .aura-b {
    width: 52%;
    height: 58%;
    right: -2%;
    bottom: 4%;
    background: color-mix(in srgb, var(--sw-b) 70%, transparent);
    animation: signin-wait-drift 8.5s ease-in-out -2s infinite alternate-reverse;
  }

  .aura-c {
    width: 44%;
    height: 46%;
    right: 14%;
    top: 0;
    background: color-mix(in srgb, var(--sw-c) 64%, transparent);
    animation: signin-wait-drift 6.5s ease-in-out -1s infinite alternate;
  }

  @keyframes signin-wait-scrim {
    from {
      opacity: 0;
    }
    to {
      opacity: 1;
    }
  }

  @keyframes signin-wait-drift {
    from {
      transform: translate3d(-6px, -4px, 0) scale(0.96);
    }
    to {
      transform: translate3d(8px, 6px, 0) scale(1.06);
    }
  }

  :global(.signin-wait .signin-wait-card) {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    width: 100%;
    padding: 28px 30px 24px;
    color: var(--text, #f2f2ee);
    font-family: "DivineRounded", "Nunito", -apple-system, BlinkMacSystemFont, sans-serif;
    text-align: center;
    animation: signin-wait-rise 380ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
  }

  :global(.signin-wait .signin-wait-card:not([data-glass-ready])) {
    background: linear-gradient(
      160deg,
      color-mix(in srgb, var(--text, #f2f2ee) 15%, transparent),
      color-mix(in srgb, var(--text, #f2f2ee) 5%, transparent) 62%,
      color-mix(in srgb, var(--text, #f2f2ee) 8%, transparent)
    ) !important;
    border: 1px solid color-mix(in srgb, var(--text, #f2f2ee) 16%, transparent) !important;
    box-shadow:
      inset 0 1px 0 color-mix(in srgb, var(--text, #f2f2ee) 20%, transparent),
      0 30px 74px rgba(0, 0, 0, 0.42) !important;
  }

  @keyframes signin-wait-rise {
    from {
      opacity: 0;
      transform: translateY(14px) scale(0.97);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }

  :global(.signin-wait-top) {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    min-height: 40px;
  }

  :global(.signin-wait-provider) {
    position: relative;
    display: grid;
    place-items: center;
    width: 42px;
    height: 42px;
    flex-shrink: 0;
    border-radius: 999px;
    background: #ffffff;
    color: #0b0b0c;
    box-shadow:
      inset 0 1px 0 rgba(255, 255, 255, 0.9),
      0 8px 22px rgba(0, 0, 0, 0.28);
  }

  :global(.signin-wait-provider::after) {
    content: "";
    position: absolute;
    inset: -6px;
    border-radius: 50%;
    border: 1.5px solid color-mix(in srgb, var(--sw-a, #4285f4) 42%, transparent);
    animation: signin-wait-ping 1.9s cubic-bezier(0.2, 0.7, 0.3, 1) infinite;
  }

  :global(.signin-wait-provider.spotify) {
    background: radial-gradient(circle at 34% 24%, #38e37f, #1db954 58%, #129045);
    color: #04150c;
    box-shadow:
      inset 0 1px 0 rgba(255, 255, 255, 0.38),
      0 8px 24px rgba(29, 185, 84, 0.38);
  }

  :global(.signin-wait-provider svg) {
    display: block;
  }

  @keyframes signin-wait-ping {
    0% {
      opacity: 0.7;
      transform: scale(0.94);
    }
    72%,
    100% {
      opacity: 0;
      transform: scale(1.3);
    }
  }

  :global(.signin-wait-kicker) {
    font-size: 10.5px;
    font-weight: 800;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    color: color-mix(in srgb, var(--text, #f2f2ee) 62%, transparent);
  }

  :global(.signin-wait-dots) {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    margin-left: 2px;
  }

  :global(.signin-wait-dots i) {
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: var(--sw-a, #4285f4);
    animation: signin-wait-dot 1.25s ease-in-out infinite;
  }

  :global(.signin-wait-dots i:nth-child(2)) {
    background: var(--sw-b, #ea4335);
    animation-delay: 140ms;
  }

  :global(.signin-wait-dots i:nth-child(3)) {
    background: var(--sw-d, #34a853);
    animation-delay: 280ms;
  }

  @keyframes signin-wait-dot {
    0%,
    100% {
      opacity: 0.32;
      transform: translateY(0) scale(0.86);
    }
    50% {
      opacity: 1;
      transform: translateY(-3px) scale(1.08);
    }
  }

  :global(.signin-wait-title) {
    margin: 18px 0 0;
    font-size: clamp(22px, 4.6vw, 27px);
    font-weight: 780;
    letter-spacing: -0.015em;
    line-height: 1.15;
    color: var(--text, #f2f2ee);
    text-wrap: balance;
  }

  :global(.signin-wait-desc) {
    margin: 9px 0 0;
    max-width: 310px;
    font-size: 14px;
    font-weight: 600;
    line-height: 1.45;
    color: color-mix(in srgb, var(--text, #f2f2ee) 74%, transparent);
    text-wrap: balance;
  }

  :global(.signin-wait-progress) {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 10px;
    width: 100%;
    margin-top: 22px;
  }

  :global(.signin-wait-browser) {
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    flex-shrink: 0;
    border-radius: 9px;
    background: color-mix(in srgb, var(--sw-a, #4285f4) 22%, transparent);
    color: var(--text, #f2f2ee);
    box-shadow: inset 0 1px 0 color-mix(in srgb, var(--text, #f2f2ee) 16%, transparent);
  }

  :global(.signin-wait-bar) {
    position: relative;
    display: block;
    width: min(190px, 46vw);
    height: 5px;
    flex-shrink: 0;
    border-radius: 999px;
    overflow: hidden;
    background: color-mix(in srgb, var(--text, #f2f2ee) 12%, transparent);
  }

  :global(.signin-wait-bar i) {
    position: absolute;
    inset: 0 auto 0 0;
    display: block;
    width: 44%;
    border-radius: inherit;
    background: linear-gradient(90deg, var(--sw-a), var(--sw-b) 55%, var(--sw-c));
    animation: signin-wait-scan 1.35s cubic-bezier(0.65, 0, 0.35, 1) infinite;
  }

  @keyframes signin-wait-scan {
    0% {
      transform: translateX(-110%);
    }
    100% {
      transform: translateX(330%);
    }
  }

  :global(.signin-wait-orb) {
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    flex-shrink: 0;
    border-radius: 50%;
    overflow: hidden;
    background:
      radial-gradient(circle at 35% 26%, rgba(255, 255, 255, 0.22), transparent 62%),
      color-mix(in srgb, var(--text, #f2f2ee) 8%, transparent);
    box-shadow:
      inset 0 1px 0 color-mix(in srgb, var(--text, #f2f2ee) 22%, transparent),
      0 8px 18px rgba(0, 0, 0, 0.28);
  }

  :global(.signin-wait-orb img) {
    display: block;
    width: 124%;
    max-width: none;
    height: auto;
    transform: translateY(4%);
    filter: drop-shadow(0 2px 4px rgba(0, 0, 0, 0.32));
    user-select: none;
    -webkit-user-drag: none;
  }

  :global(.signin-wait-note) {
    margin: 11px 0 0;
    max-width: 290px;
    font-size: 11.5px;
    font-weight: 600;
    line-height: 1.4;
    color: color-mix(in srgb, var(--text, #f2f2ee) 54%, transparent);
    text-wrap: balance;
  }

  :global(.signin-wait-error) {
    width: 100%;
    margin: 13px 0 0;
    padding: 9px 12px;
    border-radius: 12px;
    background: color-mix(in srgb, var(--danger-text, #ff9d96) 14%, transparent);
    color: var(--danger-text, #ff9d96);
    font-size: 12px;
    font-weight: 700;
    line-height: 1.35;
  }

  :global(.signin-wait-account) {
    display: flex;
    align-items: center;
    gap: 11px;
    width: 100%;
    max-width: 320px;
    margin: 15px 0 0;
    padding: 10px 12px;
    border-radius: 16px;
    background: color-mix(in srgb, var(--text, #f2f2ee) 8%, transparent);
    text-align: left;
  }

  :global(.signin-wait-avatar) {
    display: grid;
    place-items: center;
    flex: 0 0 auto;
    width: 36px;
    height: 36px;
    overflow: hidden;
    border-radius: 50%;
    background: color-mix(in srgb, var(--sw-a, #4285f4) 34%, transparent);
    color: var(--text, #f2f2ee);
    font-size: 14px;
    font-weight: 800;
  }

  :global(.signin-wait-avatar img) {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  :global(.signin-wait-account-copy) {
    display: flex;
    flex-direction: column;
    min-width: 0;
    gap: 2px;
  }

  :global(.signin-wait-account-copy strong) {
    overflow: hidden;
    color: var(--text, #f2f2ee);
    font-size: 13px;
    font-weight: 750;
    line-height: 1.25;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  :global(.signin-wait-account-copy span) {
    overflow: hidden;
    color: color-mix(in srgb, var(--text, #f2f2ee) 62%, transparent);
    font-size: 11.5px;
    font-weight: 600;
    line-height: 1.25;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  :global(.signin-wait-actions) {
    display: flex;
    align-items: center;
    justify-content: center;
    flex-wrap: wrap;
    gap: 10px;
    width: 100%;
    margin-top: 20px;
  }

  :global(.signin-wait-card .signin-wait-btn) {
    min-height: 40px;
    font-size: 12.5px;
    font-weight: 700;
  }

  :global(.signin-wait-card .signin-wait-btn-open) {
    background: color-mix(in srgb, var(--sw-a, #4285f4) 26%, transparent);
  }

  :global(.signin-wait-card .signin-wait-btn-confirm) {
    background: color-mix(in srgb, var(--sw-a, #4285f4) 40%, transparent);
  }

  :global(.signin-wait-card .signin-wait-btn-cancel) {
    opacity: 0.86;
  }

  @media (max-width: 420px) {
    :global(.signin-wait .signin-wait-card) {
      padding: 24px 20px 20px;
    }

    :global(.signin-wait-actions) {
      flex-direction: column;
      align-items: stretch;
    }

    :global(.signin-wait-card .signin-wait-btn) {
      width: 100%;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .signin-wait-backdrop,
    .signin-wait-aura i,
    :global(.signin-wait .signin-wait-card),
    :global(.signin-wait-provider::after),
    :global(.signin-wait-dots i),
    :global(.signin-wait-bar i) {
      animation: none !important;
    }

    :global(.signin-wait-bar i) {
      width: 55%;
      transform: translateX(40%);
      opacity: 0.8;
    }
  }
</style>
