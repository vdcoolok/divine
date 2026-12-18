<script lang="ts">
  import { appState, onStateChange, setRoute } from "../state.ts";
  import { togglePlayback } from "../player.ts";
  import { openPlayer, onPlayerProgress } from "../transition.ts";
  import Icon from "./Icon.svelte";

  let { route = "/home", visible = true } = $props();

  let dockEl: HTMLElement | undefined = $state();
  let dockProgress = 0;

  function clamp01(v: number) {
    return Math.max(0, Math.min(1, v));
  }

  function applyDockProgress(pv: number) {
    dockProgress = pv;
    const el = dockEl;
    if (!el) return;
    if (isLandscape) {
      el.style.transform = `translateY(-50%) translate3d(${pv * 96}px, 0, 0)`;
      el.style.opacity = `${clamp01(1 - pv / 0.7)}`;
    } else {
      el.style.transform = `translate3d(0, ${pv * 196}px, 0)`;
      el.style.opacity = `${clamp01(1 - pv / 0.7)}`;
    }
    el.style.pointerEvents = pv > 0.02 ? "none" : "";
  }

  $effect(() => {
    const off = onPlayerProgress((pv) => applyDockProgress(pv));
    return off;
  });

  $effect(() => {
    void dockEl;
    void isLandscape;
    applyDockProgress(dockProgress);
  });

  let track = $state(appState.currentTrack);
  let isPlaying = $state(appState.isPlaying);
  let showMini = $state(appState.showMiniPlayer);
  let isLandscape = $state(appState.isLandscape);
  let reducedMotion = $state(appState.reducedMotion);
  let foreground = $state(typeof document === "undefined" ? true : !document.hidden);
  const RPM = 3;
  let spinAngle = 0;
  let spinning = false;
  let spinRaf = 0;
  let coastRaf = 0;
  let lastTs = 0;

  function applyVinylAngle() {
    for (const el of document.querySelectorAll<HTMLElement>("[data-vinyl-disc]")) {
      el.style.transform = `rotate(${spinAngle}deg)`;
    }
  }

  function startSpin() {
    if (spinning) return;
    spinning = true;
    cancelAnimationFrame(spinRaf);
    cancelAnimationFrame(coastRaf);
    spinAngle = ((spinAngle % 360) + 360) % 360;
    applyVinylAngle();
    lastTs = performance.now();
    const tick = (now: number) => {
      if (!spinning) return;
      const dt = Math.min(64, now - lastTs);
      lastTs = now;
      spinAngle += (360 / (60000 / RPM)) * dt;
      applyVinylAngle();
      spinRaf = requestAnimationFrame(tick);
    };
    spinRaf = requestAnimationFrame(tick);
  }

  function stopSpin(coast: boolean) {
    if (!spinning) return;
    spinning = false;
    cancelAnimationFrame(spinRaf);
    if (coast && !reducedMotion) {
      const from = ((spinAngle % 360) + 360) % 360;
      spinAngle = from;
      const to = from + 10;
      const start = performance.now();
      const duration = 1400;
      const step = (now: number) => {
        const k = Math.min(1, (now - start) / duration);
        const eased = 1 - Math.pow(1 - k, 3);
        spinAngle = from + (to - from) * eased;
        applyVinylAngle();
        if (k < 1) coastRaf = requestAnimationFrame(step);
      };
      coastRaf = requestAnimationFrame(step);
    } else {
      spinAngle = ((spinAngle % 360) + 360) % 360;
      applyVinylAngle();
    }
  }

  $effect(() => {
    const onVisibility = () => {
      foreground = !document.hidden;
    };
    onVisibility();
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  });

  $effect(() => {
    if (isPlaying && track && foreground && !reducedMotion) startSpin();
    else stopSpin(true);
  });

  $effect(() => {
    void track;
    void isPlaying;
    void showMini;
    applyVinylAngle();
  });

  $effect(() => {
    return () => {
      spinning = false;
      cancelAnimationFrame(spinRaf);
      cancelAnimationFrame(coastRaf);
    };
  });

  const tabs = [
    { path: "/home", icon: "home", label: "Home" },
    { path: "/search", icon: "search", label: "Search" },
    { path: "/library", icon: "library", label: "Library" },
    { path: "/settings", icon: "settings", label: "Settings" },
  ];

  function isTabActive(path: string) {
    return route === path || (path === "/library" && route.startsWith("/playlist"));
  }

  const activeIndex = $derived(Math.max(0, tabs.findIndex((t) => isTabActive(t.path))));

  $effect(() => {
    const sync = () => {
      track = appState.currentTrack;
      isPlaying = appState.isPlaying;
      showMini = appState.showMiniPlayer;
      isLandscape = appState.isLandscape;
      reducedMotion = appState.reducedMotion;
    };
    sync();
    const off = onStateChange(sync);
    return off;
  });

  function togglePlay() {
    if (!track) return;
    togglePlayback().catch(() => {});
  }

  function openFrom(el: Element | null) {
    openPlayer(el);
  }
</script>

{#if visible && isLandscape}
  <aside class="land-dock" aria-label="Primary" bind:this={dockEl}>
    <nav class="land-col" aria-label="Tabs">
      <span
        class="land-marker"
        aria-hidden="true"
        style="transform: translateY({activeIndex * 56}px)"
      ></span>
      {#each tabs as tab (tab.path)}
        <button
          class="land-tab"
          class:active={isTabActive(tab.path)}
          aria-label={tab.label}
          aria-current={isTabActive(tab.path) ? "page" : undefined}
          onclick={() => setRoute(tab.path)}
        >
          <Icon name={tab.icon} size={24} />
        </button>
      {/each}
    </nav>

    {#if track}
      <button
        class="land-mini"
        data-player-frame
        class:paused={!isPlaying}
        aria-label={`Open player: ${track.title} by ${track.artist}`}
        onclick={(e) => openFrom(e.currentTarget.querySelector(".land-mini-art"))}
      >
        <span class="land-mini-art" data-mini-origin>
          {#if track.thumbnail}
            <span class="vinyl-disc" data-vinyl-disc>
              <img src={track.thumbnail} alt="" />
            </span>
          {:else}
            <span class="vinyl-disc placeholder" data-vinyl-disc>
              <Icon name="music" size={20} />
            </span>
          {/if}
        </span>
      </button>
    {:else}
      <button class="land-mini idle" aria-label="Open search" onclick={() => setRoute("/search")}>
        <span class="land-mini-art" data-mini-origin>
          <Icon name="search" size={22} />
        </span>
      </button>
    {/if}
  </aside>
{:else if visible}
  <div class="dock-wrap" bind:this={dockEl}>
    {#if showMini}
      <div class="mini-pill" data-player-frame class:idle={!track}>
        <button
          class="mini-main"
          aria-label={track ? "Open player" : "Open search"}
          onclick={(e) => {
            if (!track) { setRoute("/search"); return; }
            openFrom(e.currentTarget.querySelector(".mini-art"));
          }}
        >
          <span class="mini-art" data-mini-origin>
            {#if track?.thumbnail}
              <span class="vinyl-disc" data-vinyl-disc>
                <img src={track.thumbnail} alt="" />
              </span>
            {:else if track}
              <span class="vinyl-disc placeholder" data-vinyl-disc>
                <Icon name="music" size={18} />
              </span>
            {:else}
              <Icon name="search" size={19} />
            {/if}
          </span>
          <span class="mini-text">
            <span class="mini-title">{track?.title ?? "Nothing playing"}</span>
            <span class="mini-artist">{track?.artist ?? "Find something to play"}</span>
          </span>
        </button>
        {#if track}
          <button class="mini-btn mini-play" aria-label={isPlaying ? "Pause" : "Play"} onclick={togglePlay}>
            <Icon name={isPlaying ? "pause" : "play"} size={18} />
          </button>
        {/if}
      </div>
    {/if}

    <nav class="dock" aria-label="Primary">
      {#each tabs as tab (tab.path)}
        <button
          class="dock-tab"
          class:active={isTabActive(tab.path)}
          aria-label={tab.label}
          aria-current={isTabActive(tab.path) ? "page" : undefined}
          onclick={() => setRoute(tab.path)}
        >
          <span class="tab-glyph"><Icon name={tab.icon} size={24} /></span>
          <span class="tab-label">{tab.label}</span>
        </button>
      {/each}
    </nav>
  </div>
{/if}

<style>
  /* --- Portrait bottom dock --- */
  .dock-wrap {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 100;
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 8px;
    padding: 0 14px calc(14px + env(safe-area-inset-bottom, 0px));
    pointer-events: none;
  }

  .dock-wrap > * {
    pointer-events: auto;
  }

  .mini-pill {
    display: flex;
    align-items: center;
    height: 58px;
    padding: 0 7px;
    border-radius: 29px;
    background: rgba(28, 28, 28, 0.82);
    border: 1px solid rgba(255, 255, 255, 0.08);
    box-shadow: var(--shadow-float);
    backdrop-filter: blur(24px) saturate(150%);
    -webkit-backdrop-filter: blur(24px) saturate(150%);
    min-width: 0;
    transition: transform 140ms cubic-bezier(0.2, 0, 0, 1), opacity 200ms linear, background-color 200ms linear;
  }

  .mini-pill.idle {
    background: rgba(32, 32, 32, 0.56);
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.12), 0 10px 30px rgba(0, 0, 0, 0.55);
    backdrop-filter: blur(30px) saturate(170%);
    -webkit-backdrop-filter: blur(30px) saturate(170%);
  }

  .mini-pill:active {
    transform: scale(0.99);
  }

  .mini-main {
    flex: 1;
    min-width: 0;
    height: 100%;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 0;
    border: none;
    border-radius: 29px;
    background: transparent;
    color: inherit;
    text-align: left;
    cursor: pointer;
  }

  .mini-art {
    position: relative;
    width: 42px;
    height: 42px;
    border-radius: 50%;
    overflow: hidden;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--text-2, #8c8c87);
    background: #101010;
    box-shadow: var(--shadow-knob);
  }

  .vinyl-disc {
    position: absolute;
    inset: 0;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    background: radial-gradient(circle at 50% 45%, #1b1b1b 0%, #0c0c0c 62%, #050505 100%);
    will-change: transform;
  }

  .vinyl-disc img {
    width: 78%;
    height: 78%;
    border-radius: 50%;
    object-fit: cover;
    display: block;
    box-shadow: 0 0 0 1.5px rgba(0, 0, 0, 0.9);
  }

  .land-mini-art .vinyl-disc img {
    width: 84%;
    height: 84%;
  }

  .vinyl-disc.placeholder {
    color: var(--text-2, #8c8c87);
  }

  .mini-text {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    justify-content: center;
  }

  .mini-title {
    font-size: 18px;
    font-weight: 700;
    line-height: 1.05;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .mini-artist {
    font-size: 14px;
    color: var(--text-2, #8c8c87);
    line-height: 1.15;
    margin-top: 2px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .mini-btn {
    width: 44px;
    height: 44px;
    margin-left: 4px;
    border-radius: 22px;
    border: none;
    background: transparent;
    color: var(--text, #f2f2ee);
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    flex-shrink: 0;
    transition: transform 120ms cubic-bezier(0.2, 0, 0, 1), background-color 160ms ease, opacity 140ms linear;
  }

  .mini-btn:active {
    transform: scale(0.9);
  }

  .mini-play {
    background: var(--accent, #f2f2ee);
    color: var(--on-accent, #0a0a0a);
    box-shadow: var(--shadow-knob);
  }

  @media (hover: hover) and (pointer: fine) {
    .mini-btn:not(.mini-play):hover {
      background: #262626;
    }
    .mini-play:hover {
      background: #ffffff;
    }
  }

  .dock {
    display: flex;
    align-items: stretch;
    height: 66px;
    padding: 6px;
    border-radius: 33px;
    background: rgba(28, 28, 28, 0.82);
    border: 1px solid rgba(255, 255, 255, 0.08);
    box-shadow: var(--shadow-float);
    backdrop-filter: blur(24px) saturate(150%);
    -webkit-backdrop-filter: blur(24px) saturate(150%);
    gap: 2px;
  }

  .dock-tab {
    flex: 1 1 0;
    min-width: 0;
    height: 54px;
    border: none;
    background: transparent;
    border-radius: 27px;
    color: var(--text-2, #8c8c87);
    display: flex;
    align-items: center;
    justify-content: flex-start;
    gap: 0;
    padding: 0;
    cursor: pointer;
    overflow: hidden;
    transition:
      flex-grow 420ms cubic-bezier(0.22, 1, 0.36, 1),
      background-color 200ms linear,
      box-shadow 200ms linear,
      color 200ms linear;
  }

  .dock-tab .tab-glyph {
    display: flex;
    align-items: center;
    justify-content: center;
    flex: 1 1 auto;
    min-width: 0;
    height: 100%;
  }

  .dock-tab .tab-label {
    font-size: 18px;
    font-weight: 700;
    color: var(--accent-red, #ff453a);
    max-width: 0;
    opacity: 0;
    white-space: nowrap;
    overflow: hidden;
    flex-shrink: 0;
    transition:
      max-width 420ms cubic-bezier(0.22, 1, 0.36, 1),
      opacity 240ms linear 60ms;
  }

  .dock-tab.active {
    flex-grow: 2.5;
    background: var(--recessed, #030303);
    box-shadow: var(--shadow-well);
    color: var(--text, #f2f2ee);
  }

  .dock-tab.active .tab-glyph {
    flex: 0 0 46px;
    width: 46px;
    padding-left: 4px;
  }

  .dock-tab.active .tab-label {
    max-width: 120px;
    opacity: 1;
    padding-right: 14px;
  }

  .dock-tab:not(.active):active {
    color: var(--text, #f2f2ee);
  }

  @media (hover: hover) and (pointer: fine) {
    .dock-tab:not(.active):hover {
      color: var(--text, #f2f2ee);
    }
  }

  @media (min-width: 700px) {
    .dock-wrap {
      align-items: center;
      padding: 0 0 calc(18px + env(safe-area-inset-bottom, 0px));
    }

    .dock {
      width: min(520px, calc(100vw - 28px));
    }

    .mini-pill {
      width: min(520px, calc(100vw - 28px));
    }
  }

  /* --- Landscape right column (Apple Music style) --- */
  .land-dock {
    position: fixed;
    top: 50%;
    right: calc(10px + env(safe-area-inset-right, 0px));
    transform: translateY(-50%);
    z-index: 100;
    width: 58px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
  }

  .land-mini {
    width: 58px;
    height: 58px;
    padding: 0;
    border: 1px solid rgba(255, 255, 255, 0.1);
    border-radius: 22px;
    background: rgba(28, 28, 28, 0.82);
    box-shadow: var(--shadow-float);
    backdrop-filter: blur(24px) saturate(150%);
    -webkit-backdrop-filter: blur(24px) saturate(150%);
    color: var(--text, #f2f2ee);
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition: transform 120ms cubic-bezier(0.2, 0, 0, 1), opacity 160ms ease, background-color 200ms linear;
  }

  .land-mini.idle {
    background: rgba(32, 32, 32, 0.56);
    backdrop-filter: blur(30px) saturate(170%);
    -webkit-backdrop-filter: blur(30px) saturate(170%);
  }

  .land-mini:active {
    transform: scale(0.93);
  }

  .land-col {
    position: relative;
    width: 58px;
    padding: 4px;
    border: 1px solid rgba(255, 255, 255, 0.1);
    border-radius: 24px;
    background: var(--float, #1c1c1c);
    box-shadow: var(--shadow-float);
    display: flex;
    flex-direction: column;
  }

  .land-marker {
    position: absolute;
    left: 4px;
    top: 4px;
    width: 48px;
    height: 56px;
    border-radius: 19px;
    background: var(--recessed, #030303);
    box-shadow: var(--shadow-well);
    transition: transform 420ms cubic-bezier(0.22, 1, 0.36, 1);
    pointer-events: none;
  }

  .land-tab {
    position: relative;
    z-index: 1;
    width: 48px;
    height: 56px;
    padding: 0;
    border: none;
    border-radius: 19px;
    background: transparent;
    color: var(--text-2, #8c8c87);
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition: color 180ms ease, transform 120ms cubic-bezier(0.2, 0, 0, 1);
  }

  .land-tab:active {
    transform: scale(0.9);
  }

  .land-tab.active {
    color: var(--accent-red, #ff453a);
  }

  .land-mini {
    overflow: hidden;
  }

  .land-mini.paused {
    opacity: 0.68;
  }

  .land-mini-art {
    position: relative;
    width: 46px;
    height: 46px;
    border-radius: 50%;
    overflow: hidden;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--text-2, #8c8c87);
    background: #101010;
  }

  @media (hover: hover) and (pointer: fine) {
    .land-mini:hover {
      border-color: rgba(255, 255, 255, 0.22);
    }
    .land-tab:not(.active):hover {
      color: var(--text, #f2f2ee);
    }
  }

  @media (orientation: landscape) and (min-width: 1100px) {
    .land-dock {
      right: calc(18px + env(safe-area-inset-right, 0px));
    }
  }
</style>
