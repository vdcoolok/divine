<script lang="ts">
  import { appState, onStateChange, setRoute } from "../state.ts";
  import { togglePlayback } from "../player.ts";
  import { openPlayer } from "../transition.ts";
  import Icon from "./Icon.svelte";

  let { route = "/home", visible = true } = $props();

  let track = $state(appState.currentTrack);
  let isPlaying = $state(appState.isPlaying);
  let showMini = $state(appState.showMiniPlayer);
  let isLandscape = $state(appState.isLandscape);

  const tabs = [
    { path: "/home", icon: "home", label: "Home" },
    { path: "/library", icon: "search", label: "Library" },
    { path: "/settings", icon: "settings", label: "Settings" },
  ];

  const activeIndex = $derived(Math.max(0, tabs.findIndex((t) => t.path === route)));

  $effect(() => {
    const sync = () => {
      track = appState.currentTrack;
      isPlaying = appState.isPlaying;
      showMini = appState.showMiniPlayer;
      isLandscape = appState.isLandscape;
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
  <aside class="land-dock" aria-label="Primary">
    <button class="land-search" aria-label="Search library" onclick={() => setRoute("/library")}>
      <Icon name="search" size={25} />
    </button>

    <nav class="land-col" aria-label="Tabs">
      <span
        class="land-marker"
        aria-hidden="true"
        style="transform: translateY({activeIndex * 56}px)"
      ></span>
      {#each tabs as tab (tab.path)}
        <button
          class="land-tab"
          class:active={route === tab.path}
          aria-label={tab.label}
          aria-current={route === tab.path ? "page" : undefined}
          onclick={() => setRoute(tab.path)}
        >
          <Icon name={tab.icon} size={24} />
        </button>
      {/each}
    </nav>

    {#if track}
      <button
        class="land-mini"
        class:paused={!isPlaying}
        aria-label={`Open player: ${track.title} by ${track.artist}`}
        onclick={(e) => openFrom(e.currentTarget.querySelector(".land-mini-art"))}
      >
        <span class="land-mini-art" data-mini-origin style:background-color={track.color ?? "#262626"}>
          {#if track.thumbnail}
            <img src={track.thumbnail} alt="" />
          {:else}
            <Icon name="music" size={22} />
          {/if}
        </span>
      </button>
    {:else}
      <button class="land-mini idle" aria-label="Open player" onclick={(e) => openFrom(e.currentTarget.querySelector(".land-mini-art"))}>
        <span class="land-mini-art" data-mini-origin>
          <Icon name="disc" size={22} />
        </span>
      </button>
    {/if}
  </aside>
{:else if visible}
  <div class="dock-wrap">
    {#if showMini}
      <div class="mini-pill" class:idle={!track}>
        <button class="mini-main" aria-label="Open player" onclick={(e) => openFrom(e.currentTarget.querySelector(".mini-art"))}>
          <span class="mini-art" data-mini-origin style:background-color={track?.color ?? "#262626"}>
            {#if track?.thumbnail}
              <img src={track.thumbnail} alt="" />
            {:else}
              <Icon name="music" size={19} />
            {/if}
          </span>
          <span class="mini-text">
            <span class="mini-title">{track?.title ?? "Nothing playing"}</span>
            <span class="mini-artist">{track?.artist ?? "Pick a track to start"}</span>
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
          class:active={route === tab.path}
          aria-label={tab.label}
          aria-current={route === tab.path ? "page" : undefined}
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
    background: var(--float, #1c1c1c);
    box-shadow: var(--shadow-float);
    min-width: 0;
    transition: transform 140ms cubic-bezier(0.2, 0, 0, 1), opacity 200ms linear;
  }

  .mini-pill.idle {
    opacity: 0.86;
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
    width: 42px;
    height: 42px;
    border-radius: 12px;
    overflow: hidden;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--text-2, #8c8c87);
    box-shadow: var(--shadow-knob);
  }

  .mini-art img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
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
    background: var(--float, #1c1c1c);
    box-shadow: var(--shadow-float);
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

  .dock-tab:focus-visible {
    outline: none;
    box-shadow: 0 0 0 2px var(--accent-red, #ff453a);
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

  .land-search,
  .land-mini {
    width: 58px;
    height: 58px;
    padding: 0;
    border: 1px solid rgba(255, 255, 255, 0.1);
    border-radius: 22px;
    background: var(--float, #1c1c1c);
    box-shadow: var(--shadow-float);
    color: var(--text, #f2f2ee);
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition: transform 120ms cubic-bezier(0.2, 0, 0, 1), opacity 160ms ease;
  }

  .land-search:active,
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
    width: 46px;
    height: 46px;
    border-radius: 15px;
    overflow: hidden;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--text-2, #8c8c87);
  }

  .land-mini-art img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  @media (hover: hover) and (pointer: fine) {
    .land-search:hover,
    .land-mini:hover {
      border-color: rgba(255, 255, 255, 0.22);
    }
    .land-tab:not(.active):hover {
      color: var(--text, #f2f2ee);
    }
  }
</style>
