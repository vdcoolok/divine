<script lang="ts">
  import { appState, onStateChange, setRoute, nextQueueIndex, selectQueueIndex } from "../state.ts";
  import { togglePlayback, playNow, loadMoreQueue, seekToMs } from "../player.ts";
  import { openPlayer, onPlayerProgress } from "../transition.ts";
  import Icon from "./Icon.svelte";

  let { route = "/home", visible = true } = $props();

  let dockEl: HTMLElement | undefined = $state();
  let dockProgress = 0;

  let track = $state(appState.currentTrack);
  let isPlaying = $state(appState.isPlaying);
  let showMini = $state(appState.showMiniPlayer);
  let isLandscape = $state(appState.isLandscape);
  let reducedMotion = $state(appState.reducedMotion);
  let positionMs = $state(appState.positionMs);
  let durationMs = $state(appState.durationMs);
  let foreground = $state(typeof document === "undefined" ? true : !document.hidden);
  let discEl: HTMLElement | undefined = $state();
  let miniBarEl: HTMLElement | undefined = $state();
  let landBarEl: HTMLElement | undefined = $state();
  let scrubbing = $state(false);
  let scrubValue = $state(0);
  let scrubVertical = false;

  const RPM = 3;
  let spinAngle = 0;
  let spinning = false;
  let spinRaf = 0;
  let coastRaf = 0;
  let lastTs = 0;

  function clamp01(v: number) {
    return Math.max(0, Math.min(1, v));
  }

  const progress = $derived.by(() => {
    const total = durationMs > 0 ? durationMs : (track?.duration_ms ?? 0);
    if (total <= 0) return 0;
    return clamp01(positionMs / total);
  });

  const totalMs = $derived(durationMs > 0 ? durationMs : (track?.duration_ms ?? 0));
  const shownProgress = $derived(scrubbing ? scrubValue : progress);
  const shownMs = $derived(shownProgress * totalMs);

  function clock(ms: number) {
    const total = Math.max(0, Math.round(ms / 1000));
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${m}:${s < 10 ? "0" : ""}${s}`;
  }

  function ratioFrom(e: PointerEvent, el: HTMLElement | undefined, vertical: boolean) {
    if (!el) return 0;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return 0;
    const raw = vertical ? 1 - (e.clientY - r.top) / r.height : (e.clientX - r.left) / r.width;
    return clamp01(raw);
  }

  function scrubStart(e: PointerEvent, el: HTMLElement | undefined, vertical: boolean) {
    if (!track || totalMs <= 0) return;
    scrubbing = true;
    scrubVertical = vertical;
    scrubValue = ratioFrom(e, el, vertical);
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    e.preventDefault();
  }

  function scrubMove(e: PointerEvent, el: HTMLElement | undefined) {
    if (!scrubbing) return;
    scrubValue = ratioFrom(e, el, scrubVertical);
  }

  function scrubEnd(e: PointerEvent, el: HTMLElement | undefined) {
    if (!scrubbing) return;
    const ratio = ratioFrom(e, el, scrubVertical);
    scrubbing = false;
    if (totalMs > 0) seekToMs(Math.round(ratio * totalMs));
  }

  function scrubKey(e: KeyboardEvent) {
    if (totalMs <= 0) return;
    const step = e.shiftKey ? 15000 : 5000;
    if (e.key === "ArrowRight" || e.key === "ArrowUp") {
      e.preventDefault();
      seekToMs(Math.min(totalMs, positionMs + step));
    } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
      e.preventDefault();
      seekToMs(Math.max(0, positionMs - step));
    } else if (e.key === "Home") {
      e.preventDefault();
      seekToMs(0);
    } else if (e.key === "End") {
      e.preventDefault();
      seekToMs(totalMs);
    }
  }

  function applyDockProgress(pv: number) {
    dockProgress = pv;
    const el = dockEl;
    if (!el) return;
    if (isLandscape) {
      el.style.transform = `translateY(-50%) translate3d(${pv * 96}px, 0, 0) scale(var(--land-scale, 1))`;
    } else {
      el.style.transform = `translate3d(0, ${pv * 196}px, 0)`;
    }
    el.style.opacity = `${clamp01(1 - pv / 0.7)}`;
    el.style.pointerEvents = pv > 0.02 ? "none" : "";
  }

  function applyVinylAngle() {
    if (discEl) discEl.style.transform = `rotate(${spinAngle}deg)`;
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
    const sync = () => {
      track = appState.currentTrack;
      isPlaying = appState.isPlaying;
      showMini = appState.showMiniPlayer;
      isLandscape = appState.isLandscape;
      reducedMotion = appState.reducedMotion;
      positionMs = appState.positionMs;
      durationMs = appState.durationMs;
    };
    sync();
    return onStateChange(sync);
  });

  $effect(() => {
    return onPlayerProgress((pv) => applyDockProgress(pv));
  });

  $effect(() => {
    void dockEl;
    void isLandscape;
    applyDockProgress(dockProgress);
  });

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
    void discEl;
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

  function togglePlay() {
    if (!track) return;
    togglePlayback().catch(() => {});
  }

  function skipQueue(dir: 1 | -1) {
    const n = appState.queue.length;
    if (n === 0) return;
    let idx: number | null;
    if (appState.queueIndex < 0) idx = dir === 1 ? 0 : n - 1;
    else if (dir === 1 && appState.repeat === "one") idx = appState.queueIndex;
    else idx = nextQueueIndex(dir);
    if (idx === null) {
      if (dir === 1 && appState.queueSource?.hasMore) {
        void loadMoreQueue().then((added) => {
          if (added > 0) skipQueue(1);
        });
      }
      return;
    }
    if (idx < 0 || idx >= n) return;
    const next = appState.queue[idx];
    if (!next) return;
    if (appState.queueIndex !== idx) selectQueueIndex(idx);
    playNow(next, appState.queue.slice(), idx, appState.queueSource ?? undefined).catch(() => {});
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
      <div
        class="land-mini"
        data-player-frame
        data-mini-player
        class:paused={!isPlaying}
        title={`${track.title} — ${track.artist}`}
      >
        <button
          class="land-mini-open"
          aria-label={`Open player: ${track.title} by ${track.artist}`}
          onclick={(e) => openFrom(e.currentTarget.querySelector(".land-mini-art"))}
        >
          <span class="land-mini-art" data-mini-origin data-mini-target>
            {#if track.thumbnail}
              <span class="vinyl-disc" data-vinyl-disc bind:this={discEl}>
                <img src={track.thumbnail} alt="" />
              </span>
            {:else}
              <span class="vinyl-disc placeholder" data-vinyl-disc bind:this={discEl}>
                <Icon name="music" size={20} />
              </span>
            {/if}
          </span>
        </button>

        <div
          class="mini-progress land-progress"
          role="slider"
          tabindex="0"
          aria-label="Seek"
          aria-valuemin="0"
          aria-valuemax={Math.round(totalMs / 1000)}
          aria-valuenow={Math.round(shownMs / 1000)}
          aria-valuetext={`${clock(shownMs)} of ${clock(totalMs)}`}
          bind:this={landBarEl}
          style="--p:{shownProgress}"
          onpointerdown={(e) => scrubStart(e, landBarEl, true)}
          onpointermove={(e) => scrubMove(e, landBarEl)}
          onpointerup={(e) => scrubEnd(e, landBarEl)}
          onpointercancel={(e) => scrubEnd(e, landBarEl)}
          onkeydown={scrubKey}
        >
          <span class="mini-progress-fill" style="transform: scaleY({shownProgress})"></span>
          <span class="mini-progress-thumb" aria-hidden="true"></span>
        </div>

        <div class="land-controls">
          <button class="land-ctrl" aria-label="Previous track" onclick={() => skipQueue(-1)}>
            <Icon name="skip-back" size={15} />
          </button>
          <button
            class="land-ctrl land-play"
            aria-label={isPlaying ? "Pause" : "Play"}
            onclick={togglePlay}
          >
            <Icon name={isPlaying ? "pause" : "play"} size={17} />
          </button>
          <button class="land-ctrl" aria-label="Next track" onclick={() => skipQueue(1)}>
            <Icon name="skip-forward" size={15} />
          </button>
        </div>
      </div>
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
      <div class="mini-pill" data-player-frame data-mini-player class:idle={!track}>
        {#if track}
          <div
            class="mini-progress"
            role="slider"
            tabindex="0"
            aria-label="Seek"
            aria-valuemin="0"
            aria-valuemax={Math.round(totalMs / 1000)}
            aria-valuenow={Math.round(shownMs / 1000)}
            aria-valuetext={`${clock(shownMs)} of ${clock(totalMs)}`}
            bind:this={miniBarEl}
            style="--p:{shownProgress}"
            onpointerdown={(e) => scrubStart(e, miniBarEl, false)}
            onpointermove={(e) => scrubMove(e, miniBarEl)}
            onpointerup={(e) => scrubEnd(e, miniBarEl)}
            onpointercancel={(e) => scrubEnd(e, miniBarEl)}
            onkeydown={scrubKey}
          >
            <span class="mini-progress-fill" style="transform: scaleX({shownProgress})"></span>
            <span class="mini-progress-thumb" aria-hidden="true"></span>
          </div>
        {/if}
        <button
          class="mini-main"
          aria-label={track ? "Open player" : "Open search"}
          onclick={(e) => {
            if (!track) { setRoute("/search"); return; }
            openFrom(e.currentTarget.querySelector(".mini-art"));
          }}
        >
          <span class="mini-art" data-mini-origin data-mini-target={track ? "" : undefined}>
            {#if track?.thumbnail}
              <span class="vinyl-disc" data-vinyl-disc bind:this={discEl}>
                <img src={track.thumbnail} alt="" />
              </span>
            {:else if track}
              <span class="vinyl-disc placeholder" data-vinyl-disc bind:this={discEl}>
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
          <div class="mini-controls">
            <button class="mini-btn mini-skip" aria-label="Previous track" onclick={() => skipQueue(-1)}>
              <Icon name="skip-back" size={16} />
            </button>
            <button
              class="mini-btn mini-play"
              aria-label={isPlaying ? "Pause" : "Play"}
              onclick={togglePlay}
            >
              <Icon name={isPlaying ? "pause" : "play"} size={18} />
            </button>
            <button class="mini-btn mini-skip" aria-label="Next track" onclick={() => skipQueue(1)}>
              <Icon name="skip-forward" size={16} />
            </button>
          </div>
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
    position: relative;
    display: flex;
    align-items: center;
    height: 68px;
    padding: 0 7px 8px;
    border-radius: 34px;
    background: rgba(28, 28, 28, 0.82);
    border: 1px solid rgba(255, 255, 255, 0.08);
    box-shadow: var(--shadow-float);
    backdrop-filter: blur(24px) saturate(150%);
    -webkit-backdrop-filter: blur(24px) saturate(150%);
    min-width: 0;
    transition:
      transform 140ms cubic-bezier(0.2, 0, 0, 1),
      opacity 200ms linear,
      background-color 200ms linear,
      border-color 200ms linear,
      box-shadow 200ms linear;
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

  .mini-progress {
    position: absolute;
    left: 16px;
    right: 16px;
    bottom: 3px;
    height: 22px;
    z-index: 2;
    cursor: pointer;
    touch-action: none;
    user-select: none;
    outline: none;
  }

  .mini-progress::before {
    content: "";
    position: absolute;
    left: 0;
    right: 0;
    top: 50%;
    height: 4px;
    margin-top: -2px;
    border-radius: 2px;
    background: rgba(255, 255, 255, 0.16);
  }

  .mini-progress:focus-visible::before {
    background: rgba(255, 255, 255, 0.32);
  }

  .mini-progress-fill {
    position: absolute;
    left: 0;
    right: 0;
    top: 50%;
    height: 4px;
    margin-top: -2px;
    border-radius: 2px;
    background: var(--accent-red, #ff453a);
    transform-origin: left center;
    transform: scaleX(0);
    transition: transform 180ms linear;
    pointer-events: none;
  }

  .mini-progress:active .mini-progress-fill {
    transition: none;
  }

  .mini-progress-thumb {
    position: absolute;
    top: 50%;
    left: calc(var(--p, 0) * 100%);
    width: 12px;
    height: 12px;
    margin: -6px 0 0 -6px;
    border-radius: 50%;
    background: #ffffff;
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.55);
    transform: scale(0.85);
    transition: transform 140ms cubic-bezier(0.2, 0, 0, 1);
    pointer-events: none;
  }

  .mini-progress:hover .mini-progress-thumb,
  .mini-progress:active .mini-progress-thumb,
  .mini-progress:focus-visible .mini-progress-thumb {
    transform: scale(1.15);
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
    border-radius: 30px;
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
    transition: transform 300ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms linear;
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
    font-size: 17px;
    font-weight: 700;
    line-height: 1.05;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .mini-artist {
    font-size: 13px;
    color: var(--text-2, #8c8c87);
    line-height: 1.15;
    margin-top: 2px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .mini-controls {
    display: flex;
    align-items: center;
    flex-shrink: 0;
    margin-left: 2px;
  }

  .mini-btn {
    width: 34px;
    height: 38px;
    margin-left: 0;
    padding: 0;
    border-radius: 19px;
    border: none;
    background: transparent;
    color: var(--text-2, #8c8c87);
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    flex-shrink: 0;
    transition:
      transform 120ms cubic-bezier(0.2, 0, 0, 1),
      background-color 160ms ease,
      color 160ms ease,
      opacity 140ms linear;
  }

  .mini-btn:active {
    transform: scale(0.9);
  }

  .mini-play {
    width: 38px;
    height: 38px;
    margin-left: 1px;
    border-radius: 19px;
    background: var(--accent, #f2f2ee);
    color: var(--on-accent, #0a0a0a);
    box-shadow: var(--shadow-knob);
  }

  @media (hover: hover) and (pointer: fine) {
    .mini-btn:not(.mini-play):hover {
      background: #262626;
      color: var(--text, #f2f2ee);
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
    width: 58px;
    height: 200px;
    padding: 6px 4px 7px;
    border: 1px solid rgba(255, 255, 255, 0.1);
    border-radius: 27px;
    background: rgba(28, 28, 28, 0.82);
    box-shadow: var(--shadow-float);
    backdrop-filter: blur(24px) saturate(150%);
    -webkit-backdrop-filter: blur(24px) saturate(150%);
    color: var(--text, #f2f2ee);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: space-between;
    cursor: default;
    overflow: hidden;
    transition:
      transform 140ms cubic-bezier(0.2, 0, 0, 1),
      opacity 160ms ease,
      background-color 200ms linear,
      border-color 200ms linear,
      box-shadow 200ms linear;
  }

  .land-mini.idle {
    height: 58px;
    padding: 0;
    border-radius: 22px;
    justify-content: center;
    background: rgba(32, 32, 32, 0.56);
    backdrop-filter: blur(30px) saturate(170%);
    -webkit-backdrop-filter: blur(30px) saturate(170%);
    cursor: pointer;
  }

  .land-mini.idle:active {
    transform: scale(0.93);
  }

  .land-mini-open {
    width: 44px;
    height: 44px;
    padding: 0;
    border: none;
    border-radius: 50%;
    background: transparent;
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    flex-shrink: 0;
    transition: transform 120ms cubic-bezier(0.2, 0, 0, 1);
  }

  .land-mini-open:active {
    transform: scale(0.93);
  }

  .land-mini-art {
    position: relative;
    width: 44px;
    height: 44px;
    border-radius: 50%;
    overflow: hidden;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--text-2, #8c8c87);
    background: #101010;
    box-shadow: var(--shadow-knob);
    transition: transform 300ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms linear;
  }

  .land-progress {
    position: relative;
    left: auto;
    right: auto;
    top: auto;
    bottom: auto;
    width: 26px;
    height: 40px;
    flex-shrink: 0;
  }

  .land-progress::before {
    left: 50%;
    right: auto;
    top: 0;
    bottom: 0;
    width: 4px;
    height: auto;
    margin: 0 0 0 -2px;
  }

  .land-progress .mini-progress-fill {
    left: 50%;
    right: auto;
    top: auto;
    bottom: 0;
    width: 4px;
    height: 100%;
    margin: 0 0 0 -2px;
    transform-origin: bottom center;
    transform: scaleY(0);
  }

  .land-progress .mini-progress-thumb {
    top: auto;
    bottom: calc(var(--p, 0) * 100%);
    left: 50%;
    margin: 0 0 -6px -6px;
  }

  .land-controls {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
  }

  .land-ctrl {
    width: 38px;
    height: 30px;
    padding: 0;
    border: none;
    border-radius: 15px;
    background: transparent;
    color: var(--text-2, #8c8c87);
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    flex-shrink: 0;
    transition:
      transform 120ms cubic-bezier(0.2, 0, 0, 1),
      background-color 160ms ease,
      color 160ms ease;
  }

  .land-ctrl:active {
    transform: scale(0.9);
  }

  .land-play {
    width: 38px;
    height: 38px;
    border-radius: 19px;
    background: var(--accent, #f2f2ee);
    color: var(--on-accent, #0a0a0a);
    box-shadow: var(--shadow-knob);
  }

  .land-mini.paused .land-mini-art {
    opacity: 0.68;
  }

  @media (hover: hover) and (pointer: fine) {
    .land-mini:not(.idle):hover {
      border-color: rgba(255, 255, 255, 0.22);
    }
    .land-ctrl:not(.land-play):hover {
      background: #262626;
      color: var(--text, #f2f2ee);
    }
    .land-play:hover {
      background: #ffffff;
    }
    .land-tab:not(.active):hover {
      color: var(--text, #f2f2ee);
    }
  }

  /* --- Landing transition states --- */
  .mini-pill .mini-text,
  .mini-pill .mini-controls,
  .mini-pill .mini-progress,
  .land-mini .land-controls,
  .land-mini .mini-progress {
    transition: opacity 190ms linear, transform 260ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1));
  }

  .mini-pill .mini-art > *,
  .land-mini .land-mini-art > * {
    transition: opacity 170ms linear;
  }

  .mini-pill:global(.mini-landing-pending) {
    background: rgba(28, 28, 28, 0.46);
    border-color: rgba(255, 255, 255, 0.12);
    box-shadow: none;
  }

  .mini-pill:global(.mini-landing-pending) .mini-text,
  .mini-pill:global(.mini-landing-pending) .mini-controls,
  .mini-pill:global(.mini-landing-pending) .mini-progress {
    opacity: 0;
    transform: translateY(4px);
  }

  .mini-pill:global(.mini-landing-pending) .mini-art {
    opacity: 0.42;
    transform: scale(0.88);
  }

  .mini-pill:global(.mini-landing-pending) .mini-art > * {
    opacity: 0;
  }

  .mini-pill:global(.mini-landing-reveal) .mini-text {
    transition-delay: 40ms;
  }

  .mini-pill:global(.mini-landing-reveal) .mini-progress {
    transition-delay: 60ms;
  }

  .mini-pill:global(.mini-landing-reveal) .mini-controls {
    transition-delay: 100ms;
  }

  .land-mini:global(.mini-landing-pending) {
    background: rgba(28, 28, 28, 0.46);
    border-color: rgba(255, 255, 255, 0.12);
    box-shadow: none;
  }

  .land-mini:global(.mini-landing-pending) .land-controls,
  .land-mini:global(.mini-landing-pending) .mini-progress {
    opacity: 0;
    transform: translateY(3px) scale(0.94);
  }

  .land-mini:global(.mini-landing-pending) .land-mini-art {
    opacity: 0.42;
    transform: scale(0.88);
  }

  .land-mini:global(.mini-landing-pending) .land-mini-art > * {
    opacity: 0;
  }

  .land-mini:global(.mini-landing-reveal) .mini-progress {
    transition-delay: 50ms;
  }

  .land-mini:global(.mini-landing-reveal) .land-controls {
    transition-delay: 90ms;
  }

  @media (orientation: landscape) and (max-height: 620px) {
    .land-dock {
      --land-scale: 0.84;
    }
  }

  @media (orientation: landscape) and (min-width: 1100px) {
    .land-dock {
      right: calc(18px + env(safe-area-inset-right, 0px));
    }
  }
</style>
