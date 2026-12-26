<script lang="ts">
  import { tick } from "svelte";
  import { appState, onStateChange } from "../state.ts";
  import { startProviderSignIn } from "../api.ts";
  import Icon from "./Icon.svelte";

  let { reducedMotion = false, onFinish = (_openSettings: boolean) => {} } = $props();

  let step = $state(0);
  let dialogEl: HTMLDivElement | undefined = $state();
  let connecting = $state(false);
  let connectError = $state("");
  let spotifyConnected = $state(appState.spotifyConnected);
  let spotifyName = $state(appState.spotifyAccountName);
  let syncNote = $state("");
  let closing = false;

  const totalSteps = 3;
  const stepMeta = [
    {
      eyebrow: "Step 1 of 3 · Spotify sync",
      title: "Wanna sync your Spotify playlists with Divine?",
      copy: "Connect Spotify once and Divine brings your playlists and liked songs into the same library as YouTube Music. You can also connect later in Settings → Services.",
    },
    {
      eyebrow: "Step 2 of 3 · Settings",
      title: "Find any setting in seconds.",
      copy: "The new Settings puts a search bar right at the top. Type what you need — equalizer, downloads, quality, theme — and jump straight to it. The Frequent row keeps your most-used settings one tap away.",
    },
    {
      eyebrow: "Step 3 of 3 · Make it yours",
      title: "Your music, your setup.",
      copy: "Theme, audio output, lyrics, accounts, downloads, backup, and logs now live in one organized place. Open Settings whenever you want to tune Divine.",
    },
  ];
  const meta = $derived(stepMeta[step]);

  $effect(() => {
    const off = onStateChange(() => {
      spotifyConnected = appState.spotifyConnected;
      spotifyName = appState.spotifyAccountName;
    });
    return off;
  });

  $effect(() => {
    const onSync = (event: Event) => {
      const report = (event as CustomEvent).detail;
      if (!report) return;
      if (report.success) {
        const parts: string[] = [];
        if (report.spotify_playlists) {
          parts.push(`${report.spotify_playlists} ${report.spotify_playlists === 1 ? "playlist" : "playlists"}`);
        }
        if (report.spotify_tracks) {
          parts.push(`${report.spotify_tracks} ${report.spotify_tracks === 1 ? "track" : "tracks"}`);
        }
        syncNote = parts.length ? `Synced ${parts.join(" and ")} from Spotify.` : "Spotify library synced.";
      } else {
        syncNote = report.error || "Connected. Sync will finish in the background.";
      }
    };
    window.addEventListener("divine:sync-finished", onSync);
    return () => window.removeEventListener("divine:sync-finished", onSync);
  });

  $effect(() => {
    const node = dialogEl;
    if (!node) return;
    void tick().then(() => node.focus({ preventScroll: true }));
  });

  async function connectSpotify() {
    connectError = "";
    const native = (window as any).DivineNative;
    if (typeof native?.loginSpotify === "function") {
      try {
        native.loginSpotify();
      } catch (e: any) {
        connectError = typeof e === "string" ? e : e?.message ?? "Could not open Spotify sign-in";
      }
      return;
    }
    if (typeof (window as any).__TAURI_INTERNALS__ !== "object") {
      connectError = "Spotify connect is available in the Divine app.";
      return;
    }
    connecting = true;
    try {
      await startProviderSignIn("spotify");
    } catch (e: any) {
      connectError = typeof e === "string" ? e : e?.message ?? "Could not connect Spotify.";
    } finally {
      connecting = false;
    }
  }

  function next() {
    if (step >= totalSteps - 1) return;
    connectError = "";
    step += 1;
  }

  function back() {
    if (step <= 0) return;
    connectError = "";
    step -= 1;
  }

  function finish(openSettings = false) {
    if (closing) return;
    closing = true;
    onFinish(openSettings);
  }

  function onKeydown(e: KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      finish(false);
      return;
    }
    if (e.key !== "Tab" || !dialogEl) return;
    const focusable = Array.from(
      dialogEl.querySelectorAll<HTMLElement>(
        'button:not(:disabled), [href], input, [tabindex]:not([tabindex="-1"])',
      ),
    ).filter((el) => el.offsetParent !== null);
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (e.shiftKey && (document.activeElement === first || document.activeElement === dialogEl)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }
</script>

<div
  class="tutorial"
  class:reduced={reducedMotion}
  bind:this={dialogEl}
  role="dialog"
  aria-modal="true"
  aria-labelledby="tutorial-title"
  tabindex="-1"
  onkeydown={onKeydown}
>
  <div class="tutorial-backdrop" aria-hidden="true">
    <div class="tutorial-dots"></div>
    <div class="tutorial-glow"></div>
  </div>

  <header class="tutorial-top">
    <div class="tutorial-brand">
      <img src="/cherub.png" alt="" draggable="false" />
      <span class="dot-display">Divine</span>
    </div>
    <div class="tutorial-steps" aria-label={`Step ${step + 1} of ${totalSteps}`}>
      {#each stepMeta as _, i (i)}
        <span class="step-dot" class:on={i === step} class:done={i < step}></span>
      {/each}
    </div>
    <button type="button" class="skip-btn" onclick={() => finish(false)}>Skip</button>
  </header>

  {#key step}
    <main class="tutorial-main" class:has-device={step > 0}>
      <section class="tutorial-copy">
        <span class="tutorial-eyebrow">{meta.eyebrow}</span>
        <h2 id="tutorial-title">{meta.title}</h2>
        <p>{meta.copy}</p>

        {#if step === 0}
          {#if spotifyConnected}
            <div class="spotify-state" role="status">
              <span class="state-icon" aria-hidden="true"><Icon name="check" size={16} /></span>
              <div>
                <strong>Spotify connected</strong>
                <span>{spotifyName || "Your playlists are linked to Divine."}</span>
              </div>
            </div>
            {#if syncNote}
              <p class="sync-note" role="status">{syncNote}</p>
            {/if}
            <div class="step-actions">
              <button type="button" class="tutorial-btn primary" onclick={next}>
                Continue
                <Icon name="chevron-right" size={18} />
              </button>
            </div>
          {:else}
            <div class="step-actions">
              <button type="button" class="tutorial-btn primary" onclick={connectSpotify} disabled={connecting}>
                <span class="btn-icon" aria-hidden="true"><Icon name="spotify" size={19} /></span>
                {connecting ? "Waiting for Spotify…" : "Connect Spotify"}
              </button>
              <button type="button" class="tutorial-btn ghost" onclick={next} disabled={connecting}>Not now</button>
            </div>
          {/if}
          {#if connectError}
            <div class="tutorial-error" role="alert">{connectError}</div>
          {/if}
        {:else}
          <div class="step-points">
            {#if step === 1}
              <span class="point"><i aria-hidden="true"></i>Search every setting</span>
              <span class="point"><i aria-hidden="true"></i>Frequent shortcuts</span>
              <span class="point"><i aria-hidden="true"></i>Organized categories</span>
            {:else}
              <span class="point"><i aria-hidden="true"></i>Accounts &amp; sync</span>
              <span class="point"><i aria-hidden="true"></i>Audio, lyrics &amp; downloads</span>
              <span class="point"><i aria-hidden="true"></i>Backup &amp; appearance</span>
            {/if}
          </div>
          <div class="tutorial-actions-row">
            <button type="button" class="tutorial-btn ghost" onclick={back}>Back</button>
            {#if step === 1}
              <button type="button" class="tutorial-btn primary" onclick={next}>
                Next
                <Icon name="chevron-right" size={18} />
              </button>
            {:else}
              <button type="button" class="tutorial-btn primary" onclick={() => finish(true)}>
                Open Settings
                <Icon name="chevron-right" size={18} />
              </button>
            {/if}
          </div>
          {#if step === 2}
            <button type="button" class="start-link" onclick={() => finish(false)}>Start listening instead</button>
          {/if}
        {/if}
      </section>

      {#if step > 0}
        <div class="device-stage" aria-hidden="true">
          <div class="device phone">
            <div class="phone-frame">
              <div class="phone-screen">
                <img
                  src={step === 1 ? "/tutorial/settings-search-phone.webp" : "/tutorial/settings-phone.webp"}
                  alt=""
                  width="390"
                  height="844"
                  decoding="async"
                  draggable="false"
                />
              </div>
              <span class="phone-island"></span>
            </div>
            <span class="phone-button phone-button-a"></span>
            <span class="phone-button phone-button-b"></span>
          </div>
          <div class="device laptop">
            <div class="laptop-lid">
              <span class="laptop-cam"></span>
              <div class="laptop-screen">
                <img
                  src={step === 1 ? "/tutorial/settings-search-laptop.webp" : "/tutorial/settings-laptop.webp"}
                  alt=""
                  width="1280"
                  height="800"
                  decoding="async"
                  draggable="false"
                />
              </div>
            </div>
            <div class="laptop-hinge"></div>
            <div class="laptop-base"><span class="laptop-notch"></span></div>
          </div>
        </div>
      {/if}
    </main>
  {/key}
</div>

<style>
  .tutorial {
    position: fixed;
    inset: 0;
    z-index: 500;
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding:
      calc(14px + env(safe-area-inset-top, 0px))
      calc(18px + env(safe-area-inset-right, 0px))
      calc(18px + env(safe-area-inset-bottom, 0px))
      calc(18px + env(safe-area-inset-left, 0px));
    background: var(--bg, #0a0a0a);
    color: var(--text, #f2f2ee);
    overflow-y: auto;
    overscroll-behavior: contain;
    animation: tutorial-in 320ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
    outline: none;
  }

  .tutorial-backdrop {
    position: fixed;
    inset: 0;
    z-index: 0;
    overflow: hidden;
    pointer-events: none;
  }

  .tutorial-dots {
    position: absolute;
    inset: 0;
    background-image: radial-gradient(var(--chrome-fill-strong) 1px, transparent 1.3px);
    background-size: 22px 22px;
    mask-image: radial-gradient(ellipse 85% 75% at 50% 45%, #000 20%, transparent 78%);
    -webkit-mask-image: radial-gradient(ellipse 85% 75% at 50% 45%, #000 20%, transparent 78%);
  }

  .tutorial-glow {
    position: absolute;
    left: 50%;
    top: -18%;
    width: 130%;
    height: 70%;
    transform: translateX(-50%);
    background: radial-gradient(
      ellipse at 50% 45%,
      rgba(255, 69, 58, 0.18),
      rgba(255, 69, 58, 0.05) 45%,
      transparent 72%
    );
  }

  .tutorial-top {
    position: relative;
    z-index: 2;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    width: 100%;
    max-width: 1080px;
    margin: 0 auto;
    flex: none;
  }

  .tutorial-brand {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 20px;
    letter-spacing: 0.5px;
    line-height: 1;
  }

  .tutorial-brand img {
    width: 30px;
    height: 30px;
    object-fit: contain;
    filter: drop-shadow(0 3px 8px rgba(255, 69, 58, 0.35));
    user-select: none;
    -webkit-user-drag: none;
  }

  .tutorial-steps {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .step-dot {
    width: 7px;
    height: 7px;
    border-radius: 999px;
    background: var(--chrome-fill-strong);
    transition:
      width 220ms ease,
      background-color 220ms ease;
  }

  .step-dot.done {
    background: rgba(255, 69, 58, 0.45);
  }

  .step-dot.on {
    width: 22px;
    background: var(--accent-red, #ff453a);
  }

  .skip-btn {
    min-height: 36px;
    padding: 0 14px;
    border: 1px solid var(--chrome-fill);
    border-radius: 999px;
    background: var(--surface, #1a1a1a);
    color: var(--text-2, #8c8c87);
    font: inherit;
    font-size: 12.5px;
    font-weight: 750;
    cursor: pointer;
    transition:
      color 180ms ease,
      background-color 180ms ease,
      transform 120ms cubic-bezier(0.2, 0, 0, 1);
  }

  .skip-btn:active {
    transform: scale(0.96);
  }

  .tutorial-main {
    position: relative;
    z-index: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 18px;
    width: 100%;
    max-width: 1080px;
    margin: auto;
    padding: 12px 0;
  }

  .tutorial-copy {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
    width: 100%;
    max-width: 560px;
    min-width: 0;
    text-align: center;
    animation: step-in 420ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
  }

  .tutorial-eyebrow {
    font-size: 10.5px;
    font-weight: 800;
    letter-spacing: 1.8px;
    text-transform: uppercase;
    color: var(--accent-red, #ff453a);
  }

  .tutorial-copy h2 {
    margin: 0;
    font-size: clamp(26px, 7vw, 40px);
    font-weight: 800;
    line-height: 1.08;
    letter-spacing: -0.025em;
    text-wrap: balance;
  }

  .tutorial-copy p {
    margin: 0;
    max-width: 48ch;
    font-size: 14.5px;
    line-height: 1.5;
    color: var(--text-2, #8c8c87);
  }

  .step-actions,
  .tutorial-actions-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 10px;
    width: 100%;
    margin-top: 6px;
  }

  .tutorial-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 9px;
    min-height: 50px;
    padding: 0 22px;
    border: none;
    border-radius: 999px;
    font: inherit;
    font-size: 15px;
    font-weight: 750;
    cursor: pointer;
    transition:
      transform 120ms cubic-bezier(0.2, 0, 0, 1),
      background-color 180ms ease,
      opacity 160ms ease;
  }

  .tutorial-btn.primary {
    padding: 0 18px;
    background: var(--accent, #f2f2ee);
    color: var(--on-accent, #0a0a0a);
    box-shadow: var(--shadow-knob);
  }

  .tutorial-btn .btn-icon {
    width: 30px;
    height: 30px;
    margin-left: -6px;
    display: grid;
    place-items: center;
    border-radius: 50%;
    background: var(--on-accent-fill);
  }

  .tutorial-btn.ghost {
    background: var(--recessed, #030303);
    color: var(--text, #f2f2ee);
    box-shadow: var(--shadow-dn);
  }

  .tutorial-btn:active:not(:disabled) {
    transform: scale(0.97);
  }

  .tutorial-btn:disabled {
    opacity: 0.55;
    cursor: default;
  }

  .start-link {
    padding: 4px 10px;
    margin-top: -4px;
    border: none;
    background: transparent;
    color: var(--text-2, #8c8c87);
    font: inherit;
    font-size: 13px;
    font-weight: 700;
    text-decoration: underline;
    text-underline-offset: 3px;
    cursor: pointer;
  }

  .spotify-state {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    max-width: 100%;
    padding: 10px 14px 10px 10px;
    border: 1px solid var(--chrome-fill);
    border-radius: 18px;
    background: var(--surface, #1a1a1a);
    box-shadow: var(--shadow-up);
    text-align: left;
  }

  .spotify-state .state-icon {
    width: 30px;
    height: 30px;
    flex: none;
    display: grid;
    place-items: center;
    border-radius: 50%;
    background: rgba(48, 209, 88, 0.16);
    color: var(--ok-text, #86efac);
  }

  .spotify-state div {
    display: flex;
    flex-direction: column;
    gap: 1px;
    min-width: 0;
  }

  .spotify-state strong {
    font-size: 13.5px;
  }

  .spotify-state div span {
    overflow: hidden;
    font-size: 12px;
    color: var(--text-2, #8c8c87);
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .sync-note {
    margin: 0;
    font-size: 12.5px;
    color: var(--ok-text, #86efac);
  }

  .tutorial-error {
    margin: 0;
    padding: 9px 13px;
    border: 1px solid rgba(255, 69, 58, 0.22);
    border-radius: 12px;
    background: rgba(255, 69, 58, 0.1);
    color: var(--accent-red, #ff453a);
    font-size: 13px;
    font-weight: 700;
  }

  .step-points {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 8px;
    margin-top: 2px;
  }

  .point {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    padding: 6px 11px;
    border: 1px solid var(--chrome-fill-soft);
    border-radius: 999px;
    background: var(--chrome-fill-soft);
    color: var(--text-2, #8c8c87);
    font-size: 12px;
    font-weight: 700;
  }

  .point i {
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: var(--accent-red, #ff453a);
    box-shadow: 0 0 8px rgba(255, 69, 58, 0.7);
  }

  .device-stage {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 100%;
    min-width: 0;
    perspective: 1400px;
    animation: step-in 480ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
  }

  .device {
    transform-style: preserve-3d;
    pointer-events: none;
  }

  .phone {
    position: relative;
    width: min(46vw, 190px);
    animation: float-phone 7s ease-in-out infinite;
  }

  .phone-frame {
    position: relative;
    padding: 8px;
    border-radius: 34px;
    background: linear-gradient(
      145deg,
      #5c5e66 0%,
      #24252a 20%,
      #0c0c0f 55%,
      #2d2e33 82%,
      #6d6f77 100%
    );
    box-shadow:
      inset 0 0 0 1px rgba(255, 255, 255, 0.22),
      inset 0 0 0 2.5px #09090b,
      0 24px 46px -16px rgba(0, 0, 0, 0.85),
      0 8px 18px rgba(0, 0, 0, 0.5);
    transform: rotateY(-9deg) rotateX(2deg);
  }

  .phone-screen {
    position: relative;
    overflow: hidden;
    border-radius: 27px;
    background: #08080a;
    aspect-ratio: 390 / 844;
    box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.9);
  }

  .phone-screen img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: top center;
    user-select: none;
    -webkit-user-drag: none;
  }

  .phone-island {
    position: absolute;
    top: 16px;
    left: 50%;
    z-index: 2;
    width: 29%;
    height: 17px;
    border-radius: 999px;
    background: #040405;
    box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.07);
    transform: translateX(-50%);
  }

  .phone-island::after {
    content: "";
    position: absolute;
    top: 50%;
    right: 6px;
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: radial-gradient(circle at 35% 35%, #3a4a6e, #0a0d14 68%);
    transform: translateY(-50%);
  }

  .phone-button {
    position: absolute;
    top: 0;
    width: 2.5px;
    border-radius: 2px;
    background: linear-gradient(180deg, #7b7d84, #2e2f33);
  }

  .phone-button-a {
    left: -2.5px;
    top: 23%;
    height: 30px;
  }

  .phone-button-b {
    right: -2.5px;
    top: 28%;
    height: 46px;
  }

  .laptop {
    display: none;
    width: min(72vw, 500px);
    animation: float-laptop 7.5s ease-in-out infinite;
  }

  .laptop-lid {
    position: relative;
    padding: 9px 9px 11px;
    border-radius: 16px 16px 8px 8px;
    background: linear-gradient(
      160deg,
      #55575f 0%,
      #1d1e22 15%,
      #0b0b0e 55%,
      #25262b 88%,
      #60626a 100%
    );
    box-shadow:
      inset 0 0 0 1px rgba(255, 255, 255, 0.17),
      0 22px 36px -18px rgba(0, 0, 0, 0.85);
    transform: rotateX(3deg);
  }

  .laptop-screen {
    position: relative;
    overflow: hidden;
    border-radius: 9px 9px 4px 4px;
    background: #070708;
    aspect-ratio: 16 / 10;
    box-shadow: inset 0 0 0 1.5px #000;
  }

  .laptop-screen img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: top left;
    user-select: none;
    -webkit-user-drag: none;
  }

  .laptop-cam {
    position: absolute;
    top: 4px;
    left: 50%;
    z-index: 2;
    width: 4px;
    height: 4px;
    margin-left: -2px;
    border-radius: 50%;
    background: #0c0d10;
    box-shadow: inset 0 0 0 0.6px rgba(255, 255, 255, 0.18);
  }

  .laptop-hinge {
    width: 86%;
    height: 7px;
    margin: 0 auto;
    border-radius: 0 0 5px 5px;
    background: linear-gradient(180deg, #17181b, #36383e 45%, #0d0e10);
    box-shadow: 0 4px 8px rgba(0, 0, 0, 0.5);
  }

  .laptop-base {
    position: relative;
    width: 108%;
    height: 16px;
    margin-left: -4%;
    border-radius: 2px 2px 12px 12px;
    background: linear-gradient(180deg, #70737a 0%, #3b3d43 30%, #1c1d21 78%, #09090b 100%);
    box-shadow:
      inset 0 1px 0 rgba(255, 255, 255, 0.35),
      0 18px 30px -10px rgba(0, 0, 0, 0.85);
    clip-path: polygon(2% 0, 98% 0, 100% 100%, 0 100%);
  }

  .laptop-notch {
    position: absolute;
    top: 0;
    left: 50%;
    width: 13%;
    height: 4px;
    margin-left: -6.5%;
    border-radius: 0 0 6px 6px;
    background: rgba(0, 0, 0, 0.55);
  }

  @media (hover: hover) and (pointer: fine) {
    .skip-btn:hover {
      color: var(--text, #f2f2ee);
      background: var(--chrome-hover, #262626);
    }
    .tutorial-btn.primary:hover:not(:disabled) {
      background: var(--accent-hover, #ffffff);
    }
    .tutorial-btn.ghost:hover:not(:disabled) {
      color: var(--accent-red, #ff453a);
    }
    .start-link:hover {
      color: var(--text, #f2f2ee);
    }
  }

  @media (max-width: 380px) and (max-height: 700px) {
    .phone {
      width: min(40vw, 156px);
    }
  }

  @media (min-width: 600px) and (max-width: 899px) {
    .phone {
      width: 220px;
    }
  }

  @media (min-width: 900px) {
    .tutorial-main.has-device {
      display: grid;
      grid-template-columns: minmax(0, 0.9fr) minmax(0, 1.1fr);
      align-items: center;
      gap: clamp(22px, 4vw, 48px);
    }

    .tutorial-main.has-device .tutorial-copy {
      align-items: flex-start;
      max-width: 460px;
      text-align: left;
    }

    .tutorial-main.has-device .tutorial-copy h2 {
      font-size: clamp(32px, 3.4vw, 44px);
    }

    .tutorial-main.has-device .step-points,
    .tutorial-main.has-device .step-actions,
    .tutorial-main.has-device .tutorial-actions-row {
      justify-content: flex-start;
    }

    .phone {
      display: none;
    }

    .laptop {
      display: block;
    }
  }

  @keyframes tutorial-in {
    from {
      opacity: 0;
    }
    to {
      opacity: 1;
    }
  }

  @keyframes step-in {
    from {
      opacity: 0;
      transform: translateY(10px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  @keyframes float-phone {
    0%,
    100% {
      transform: translate3d(0, 0, 0) rotateY(-2deg);
    }
    50% {
      transform: translate3d(0, -8px, 0) rotateY(1.5deg);
    }
  }

  @keyframes float-laptop {
    0%,
    100% {
      transform: translate3d(0, 0, 0) rotateY(-1.5deg);
    }
    50% {
      transform: translate3d(0, -7px, 0) rotateY(1deg);
    }
  }

  .tutorial.reduced *,
  .tutorial.reduced *::before,
  .tutorial.reduced *::after {
    animation-duration: 0.001ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.001ms !important;
  }

  .tutorial.reduced .device,
  .tutorial.reduced .tutorial-copy,
  .tutorial.reduced .device-stage {
    animation: none;
  }

  @media (prefers-reduced-motion: reduce) {
    .tutorial,
    .tutorial-copy,
    .device,
    .device-stage {
      animation: none;
    }
  }
</style>
