<script lang="ts">
  import { appState, setRoute, onStateChange, setPlaybackState, setLandscape, setAuthStatus, setLoginError, setLikedTrackIds, setShowMiniPlayer, setReducedMotion } from "./lib/state.ts";
  import { getSettings, getAuthStatus, completeGoogleLogin, completeSpotifyLogin, onPlaybackState, getLikedTracks } from "./lib/api.ts";
  import { initPlayer, setVolumeLevel } from "./lib/player.ts";
  import { applyTheme } from "./lib/theme.ts";

  import HomeView from "./lib/components/HomeView.svelte";
  import LibraryView from "./lib/components/LibraryView.svelte";
  import PlayerView from "./lib/components/PlayerView.svelte";
  import SettingsView from "./lib/components/SettingsView.svelte";
  import LoginView from "./lib/components/LoginView.svelte";
  import Dock from "./lib/components/Dock.svelte";

  let route = $state(appState.route);
  let isAuthenticated = $state(appState.isAuthenticated);
  let loginError = $state(appState.loginError);
  let reducedMotion = $state(appState.reducedMotion);
  let isLandscape = $state(appState.isLandscape);
  let bootChecked = $state(appState.route !== "/login");

  function readViewport() {
    setLandscape(window.innerWidth > window.innerHeight);
  }

  $effect(() => {
    applyTheme();
    window.history.replaceState({}, "", appState.route);
    const sync = () => {
      route = appState.route;
      isAuthenticated = appState.isAuthenticated;
      loginError = appState.loginError;
      reducedMotion = appState.reducedMotion;
      isLandscape = appState.isLandscape;
    };
    sync();
    readViewport();
    const off = onStateChange(sync);
    const onPop = () => {
      const raw = (window.location.pathname || "").replace(/\/+$/, "");
      appState.route = raw === "" || raw === "/index.html" ? "/login" : raw;
      sync();
    };
    window.addEventListener("popstate", onPop);
    window.addEventListener("resize", readViewport);
    window.addEventListener("orientationchange", readViewport);
    return () => {
      off();
      window.removeEventListener("popstate", onPop);
      window.removeEventListener("resize", readViewport);
      window.removeEventListener("orientationchange", readViewport);
    };
  });



  $effect(() => {
    const immersive = route === "/player" || route === "/login";
    try {
      (window as any).DivineNative?.setImmersive?.(immersive);
    } catch {}
  });

  $effect(() => {
    initPlayer();
    let alive = true;
    getLikedTracks()
      .then((ids) => { if (alive) setLikedTrackIds(ids ?? []); })
      .catch(() => {});
    return () => { alive = false; };
  });

  $effect(() => {
    let alive = true;
    const done = (status?: any) => {
      if (!alive) return;
      if (status) {
        setAuthStatus(status);
        const connected = status.google_connected || status.spotify_connected;
        if (connected && appState.route === "/login") {
          navigate("/home");
        }
      }
      bootChecked = true;
    };
    getAuthStatus()
      .then((status) => done(status))
      .catch(() => done());
    const timer = setTimeout(() => {
      if (alive) bootChecked = true;
    }, 1200);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  });

  $effect(() => {
    const handler = async (payload: any) => {
      try {
        if (!payload) return;
        let status;
        if (payload.provider === "google" && payload.cookies) {
          status = await completeGoogleLogin(payload.cookies, payload.visitorData ?? null, payload.dataSyncId ?? null);
        } else if (payload.provider === "spotify" && payload.spDc) {
          status = await completeSpotifyLogin(payload.spDc, payload.spKey ?? null);
        } else {
          return;
        }
        setAuthStatus(status);
        setLoginError("");
        navigate("/home");
      } catch (e: any) {
        console.error("Divine: login failed", e);
        const message = typeof e === "string" ? e : e?.message ?? "Sign-in failed. Please try again.";
        setLoginError(message);
      } finally {
        try {
          (window as any).DivineNative?.finishLogin?.();
        } catch {}
      }
    };
    (window as any).__divineAuth = handler;
    return () => {
      if ((window as any).__divineAuth === handler) delete (window as any).__divineAuth;
    };
  });

  $effect(() => {
    let alive = true;
    getSettings().then((s: any) => {
      if (!alive || !s) return;
      if (s.reduced_motion !== undefined) setReducedMotion(!!s.reduced_motion);
      if (s.show_mini_player !== undefined) setShowMiniPlayer(!!s.show_mini_player);
      if (typeof s.default_volume === "number" && !appState.currentTrack) {
        setVolumeLevel(Math.max(0, Math.min(1, s.default_volume / 100)));
      }
    }).catch(() => {});
    return () => { alive = false; };
  });

  $effect(() => {
    let unsub: any = null;
    let alive = true;
    onPlaybackState((state) => setPlaybackState(state))
      .then((u) => { if (alive) unsub = u; else u(); })
      .catch(() => {});
    return () => {
      alive = false;
      if (unsub) unsub();
    };
  });

  function navigate(path: string) {
    setRoute(path);
  }
</script>

<div class="app" class:landscape={isLandscape} data-reduced-motion={reducedMotion ? "on" : undefined}>
  {#if bootChecked}
  {#if route === "/home" && !isLandscape}
    <header class="home-top">
      <button class="home-logo-btn" onclick={() => navigate("/home")} aria-label="Divine home">
        <img class="home-logo" src="/logo.png" alt="Divine" draggable="false" />
      </button>
      {#if !isAuthenticated}
        <button class="top-action" onclick={() => navigate("/login")}>Log in</button>
      {/if}
    </header>
  {/if}

  <main
    class="content"
    class:content-player={route === "/player"}
    class:content-login={route === "/login"}
    class:content-land={isLandscape && route !== "/login" && route !== "/player"}
  >
    {#if route === "/login"}
      <LoginView externalError={loginError} onLogin={() => { navigate("/home"); }} />
    {:else if route === "/home"}
      <HomeView />
    {:else if route === "/library"}
      <LibraryView />
    {:else if route === "/player"}
      <PlayerView {reducedMotion} />
    {:else if route === "/settings"}
      <SettingsView {reducedMotion} onReducedMotionChange={(v: boolean) => { reducedMotion = v; setReducedMotion(v); }} />
    {:else}
      <HomeView />
    {/if}
  </main>

  {#if route !== "/login" && route !== "/player"}
    <Dock {route} />
  {/if}
  {/if}
</div>

<style>
  @font-face {
    font-family: "DivineDot";
    src: url("/fonts/Handjet.ttf") format("truetype");
    font-weight: 100 900;
    font-style: normal;
    font-display: swap;
  }

  :global(:root) {
    --bg: #0a0a0a;
    --surface: #1a1a1a;
    --text: #f2f2ee;
    --text-2: #8c8c87;
    --accent: #f2f2ee;
    --accent-red: #ff453a;
    --on-accent: #0a0a0a;
    --border: #262626;
    --recessed: #030303;
    --float: #1c1c1c;
    --knob: #242424;
    --panel-dark: #161616;
    --shadow-up: inset 0px 1px 0px rgba(255, 255, 255, 0.1), 0px 0px 0px 1px rgba(0, 0, 0, 0.6),
      0px 8px 16px rgba(0, 0, 0, 0.7);
    --shadow-dn: inset 0px 2px 6px #000000, inset 0px -1px 0px rgba(255, 255, 255, 0.07);
    --shadow-float: inset 0px 1px 0px rgba(255, 255, 255, 0.1), 0px 0px 0px 1px rgba(0, 0, 0, 0.6),
      0px 12px 26px rgba(0, 0, 0, 0.8);
    --shadow-knob: inset 0px 1px 0px rgba(255, 255, 255, 0.12), 0px 3px 8px rgba(0, 0, 0, 0.7);
    --shadow-well: inset 0px 2px 6px #000000, inset 0px -1px 0px rgba(255, 255, 255, 0.07);
    --ease-out: cubic-bezier(0.16, 1, 0.3, 1);
    --ease-spring: cubic-bezier(0.22, 1, 0.36, 1);
  }

  :global(html) {
    font-family: "DivineDot", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    letter-spacing: 0.2px;
    -webkit-font-smoothing: antialiased;
    -webkit-tap-highlight-color: transparent;
    -webkit-user-select: none;
    user-select: none;
  }

  :global(*),
  :global(*::before),
  :global(*::after) {
    box-sizing: border-box;
  }

  :global(body) {
    margin: 0;
    padding: 0;
    background: #0a0a0a;
    color: #f2f2ee;
    height: 100vh;
    width: 100vw;
    overflow: hidden;
  }

  :global(button) {
    font-family: inherit;
    letter-spacing: inherit;
  }

  :global(input),
  :global(textarea),
  :global(select) {
    font-family: inherit;
    letter-spacing: inherit;
  }

  :global(:focus-visible) {
    outline: none;
    box-shadow: 0 0 0 2px var(--accent-red, #ff453a);
  }

  .app {
    display: flex;
    flex-direction: column;
    height: 100vh;
    height: 100dvh;
    width: 100vw;
    overflow: hidden;
    background: var(--bg, #0a0a0a);
    color: var(--text, #f2f2ee);
  }

  .home-top {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    height: calc(40px + env(safe-area-inset-top, 0px));
    padding: env(safe-area-inset-top, 0px) 16px 0;
    flex-shrink: 0;
  }

  .home-logo-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 48px;
    height: 36px;
    padding: 0;
    border: none;
    border-radius: 12px;
    background: transparent;
    cursor: pointer;
    transition: transform 120ms cubic-bezier(0.2, 0, 0, 1), opacity 140ms ease;
  }

  .home-logo-btn:active {
    transform: scale(0.92);
  }

  .home-logo {
    display: block;
    height: 32px;
    width: 32px;
    object-fit: contain;
    border-radius: 9px;
  }

  .top-action {
    position: absolute;
    right: 16px;
    bottom: 2px;
    border: none;
    background: var(--accent, #f2f2ee);
    color: var(--on-accent, #0a0a0a);
    font-size: 14px;
    font-weight: 700;
    padding: 7px 13px;
    border-radius: 18px;
    cursor: pointer;
  }

  .content {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overflow-x: hidden;
    -webkit-overflow-scrolling: touch;
    scrollbar-width: none;
  }

  .content::-webkit-scrollbar {
    display: none;
    width: 0;
    height: 0;
  }

  .content-player,
  .content-login {
    overflow: hidden;
  }

  .content-land {
    padding-right: calc(72px + env(safe-area-inset-right, 0px));
  }

  [data-reduced-motion="on"] :global(*) {
    transition-duration: 0ms !important;
    animation-duration: 0ms !important;
  }
</style>
