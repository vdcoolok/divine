<script lang="ts">
  import { appState, setRoute, goBack, hasRememberedGuest, onStateChange, setLandscape, setAuthStatus, setLoginError, setLikedTrackIds, setShowMiniPlayer, setReducedMotion, setRouteChangeHook, syncRouteFromHistory } from "./lib/state.ts";
  import { getAuthStatus, completeGoogleLogin, completeSpotifyLogin, getLikedTracks, syncProviders } from "./lib/api.ts";
  import { initPlayer, setVolumeLevel, applyAudioSettings } from "./lib/player.ts";
  import { loadSettings, settingsStore } from "./lib/settings.svelte.ts";
  import { initDownloads } from "./lib/downloads.svelte.ts";
  import { applyTheme, normalizeThemeMode } from "./lib/theme.ts";
  import { setPrewarmHook, warmPlayerStage, syncPlayerStage, syncStageViewport, closePlayer, isPlayerClosing } from "./lib/transition.ts";

  import HomeView from "./lib/components/HomeView.svelte";
  import LibraryView from "./lib/components/LibraryView.svelte";
  import SearchView from "./lib/components/SearchView.svelte";
  import PlaylistView from "./lib/components/PlaylistView.svelte";
  import PlaylistImportView from "./lib/components/PlaylistImportView.svelte";
  import DownloadsView from "./lib/components/DownloadsView.svelte";
  import ArtistView from "./lib/components/ArtistView.svelte";
  import AlbumView from "./lib/components/AlbumView.svelte";
  import TrackContextMenu from "./lib/components/TrackContextMenu.svelte";
  import PlayerSurfaceHost from "./lib/components/PlayerSurfaceHost.svelte";
  import PlayerExtras from "./lib/components/PlayerExtras.svelte";
  import SettingsView from "./lib/components/SettingsView.svelte";
  import LoginView from "./lib/components/LoginView.svelte";
  import Dock from "./lib/components/Dock.svelte";
  import { initUpdater } from "./lib/update.svelte.ts";
  import { startPlaylistOutro } from "./lib/playlistIntro.svelte.ts";

  let route = $state(appState.route);
  let isAuthenticated = $state(appState.isAuthenticated);
  let loginError = $state(appState.loginError);
  let reducedMotion = $state(appState.reducedMotion);
  let isLandscape = $state(appState.isLandscape);
  let bootChecked = $state(appState.route !== "/login");
  let playerMounted = $state(false);
  let contentEl = $state<HTMLElement | null>(null);

  const playlistImportId = $derived.by(() => {
    if (!route.startsWith("/playlist/")) return "";
    const rest = route.slice("/playlist/".length).split("?")[0];
    if (!rest.endsWith("/import")) return "";
    const raw = rest.slice(0, -"/import".length);
    try { return decodeURIComponent(raw); } catch { return raw; }
  });
  const playlistId = $derived.by(() => {
    if (!route.startsWith("/playlist/")) return "";
    const rest = route.slice("/playlist/".length).split("?")[0];
    if (rest.endsWith("/import")) return "";
    try { return decodeURIComponent(rest); } catch { return rest; }
  });
  const downloadsPlaylistId = $derived(
    route.startsWith("/downloads/") ? decodeURIComponent(route.slice("/downloads/".length).split("?")[0]) : "",
  );
  const artistName = $derived(
    route.startsWith("/artist/") ? route.slice("/artist/".length).split("?")[0] : "",
  );
  const artistId = $derived.by(() => {
    if (!route.startsWith("/artist/")) return null;
    const queryStart = route.indexOf("?");
    if (queryStart < 0) return null;
    return new URLSearchParams(route.slice(queryStart + 1)).get("id");
  });
  const albumTitle = $derived(
    route.startsWith("/album/") ? route.slice("/album/".length).split("?")[0] : "",
  );

  $effect(() => {
    const stop = initUpdater();
    return () => stop();
  });

  $effect(() => {
    setRouteChangeHook((from, to) => {
      if (!from.startsWith("/playlist/")) return;
      const target = (to.split("?")[0] || "/").replace(/\/+$/, "") || "/";
      if (target !== "/home" && target !== "/library") return;
      const id = decodeURIComponent(from.slice("/playlist/".length));
      startPlaylistOutro(id);
    });
    return () => setRouteChangeHook(null);
  });

  $effect(() => {
    setPrewarmHook(() => {
      playerMounted = true;
    });
    return () => setPrewarmHook(null);
  });

  $effect(() => {
    if (!playerMounted) return;
    const raf = requestAnimationFrame(() => warmPlayerStage());
    return () => cancelAnimationFrame(raf);
  });

  $effect(() => {
    if (!bootChecked || playerMounted) return;
    const timer = setTimeout(() => {
      playerMounted = true;
    }, 900);
    return () => clearTimeout(timer);
  });

  function readViewport() {
    setLandscape(window.innerWidth > window.innerHeight);
    syncStageViewport();
  }

  $effect(() => {
    window.history.replaceState(
      { divineRoute: true, from: "", path: appState.route, root: true },
      "",
      appState.route,
    );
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
      const isRoot = raw === "" || raw === "/index.html";
      const fallbackRoute =
        appState.isAuthenticated || hasRememberedGuest() ? "/home" : "/login";
      syncRouteFromHistory(isRoot ? fallbackRoute : raw);
      if (!isPlayerClosing()) syncPlayerStage();
      sync();
    };
    let viewportRaf = 0;
    let viewportTimer: ReturnType<typeof setTimeout> | undefined;
    const readViewportSoon = () => {
      readViewport();
      cancelAnimationFrame(viewportRaf);
      viewportRaf = requestAnimationFrame(readViewport);
      if (viewportTimer !== undefined) clearTimeout(viewportTimer);
      viewportTimer = setTimeout(readViewport, 260);
    };
    const orientation = window.screen?.orientation;
    window.addEventListener("popstate", onPop);
    window.addEventListener("resize", readViewportSoon);
    window.addEventListener("orientationchange", readViewportSoon);
    window.visualViewport?.addEventListener("resize", readViewportSoon);
    orientation?.addEventListener?.("change", readViewportSoon);
    return () => {
      off();
      cancelAnimationFrame(viewportRaf);
      if (viewportTimer !== undefined) clearTimeout(viewportTimer);
      window.removeEventListener("popstate", onPop);
      window.removeEventListener("resize", readViewportSoon);
      window.removeEventListener("orientationchange", readViewportSoon);
      window.visualViewport?.removeEventListener("resize", readViewportSoon);
      orientation?.removeEventListener?.("change", readViewportSoon);
    };
  });

  $effect(() => {
    if (route === "/player") return;
    if (isPlayerClosing()) return;
    syncPlayerStage();
  });



  $effect(() => {
    if (typeof window === "undefined") return;
    const onGlobalEscape = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      const atRoute = appState.route;
      if (atRoute === "/login" || atRoute === "/home") return;
      setTimeout(() => {
        if (e.defaultPrevented || appState.route !== atRoute) return;
        if (atRoute === "/player") {
          closePlayer();
          return;
        }
        if (atRoute.startsWith("/playlist/")) {
          const rest = atRoute.slice("/playlist/".length).split("?")[0];
          if (rest.endsWith("/import")) {
            const raw = rest.slice(0, -"/import".length);
            goBack(`/playlist/${raw}`);
          } else {
            goBack("/library");
          }
        }
        else if (atRoute === "/settings") goBack("/library");
        else if (atRoute.startsWith("/artist/")) goBack("/home");
        else if (atRoute.startsWith("/album/")) goBack("/home");
        else goBack("/home");
      }, 0);
    };
    window.addEventListener("keydown", onGlobalEscape);
    return () => window.removeEventListener("keydown", onGlobalEscape);
  });

  $effect(() => {
    const suppressNativeMenu = (e: MouseEvent) => {
      e.preventDefault();
    };
    window.addEventListener("contextmenu", suppressNativeMenu, { capture: true });
    return () => window.removeEventListener("contextmenu", suppressNativeMenu, { capture: true });
  });

  $effect(() => {
    void route;
    if (contentEl) contentEl.scrollTop = 0;
    try {
      (window as any).DivineNative?.setImmersive?.(true);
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
        if (payload.provider === "google" && payload.error) {
          setLoginError(payload.error);
          return;
        }
        if (payload.provider === "google" && payload.cookie) {
          status = await completeGoogleLogin({
            cookie: payload.cookie,
            visitorData: payload.visitorData ?? null,
            dataSyncId: payload.dataSyncId ?? null,
          });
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
    const s = settingsStore.value;
    applyTheme(s);
    if (!s || normalizeThemeMode(s.theme_mode, s.theme) !== "system" || typeof window.matchMedia !== "function") return;
    const media = window.matchMedia("(prefers-color-scheme: light)");
    const onChange = () => applyTheme(settingsStore.value);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  });

  $effect(() => {
    const s = settingsStore.value;
    if (s) applyAudioSettings(s);
  });

  $effect(() => {
    if (settingsStore.value?.auto_sync !== true) return;
    let stopped = false;
    const run = () => {
      if (stopped || !appState.isAuthenticated) return;
      if (!appState.spotifyConnected && !appState.youtubeMusicConnected) return;
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      void syncProviders()
        .then((report) => {
          if (!stopped) {
            window.dispatchEvent(new CustomEvent("divine:sync-finished", { detail: report }));
          }
        })
        .catch(() => {});
    };
    const timer = setInterval(run, 30 * 60 * 1000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  });

  $effect(() => {
    let alive = true;
    void initDownloads();
    loadSettings(true).then((s: any) => {
      if (!alive || !s) return;
      if (s.reduced_motion !== undefined) setReducedMotion(!!s.reduced_motion);
      if (s.show_mini_player !== undefined) setShowMiniPlayer(!!s.show_mini_player);
      if (typeof s.default_volume === "number" && !appState.currentTrack) {
        setVolumeLevel(Math.max(0, Math.min(1, s.default_volume / 100)));
      }
    }).catch(() => {});
    return () => { alive = false; };
  });

  function navigate(path: string) {
    setRoute(path);
  }
</script>

<div class="app" class:landscape={isLandscape} data-reduced-motion={reducedMotion ? "on" : undefined}>
  {#if bootChecked}
  <main
    bind:this={contentEl}
    class="content"
    class:content-player={route === "/player"}
    class:content-login={route === "/login"}
    class:content-land={isLandscape && route !== "/login" && route !== "/player"}
  >
    {#if route === "/login"}
      <LoginView externalError={loginError} onLogin={() => { navigate("/home"); }} />
    {:else if route === "/home"}
      <HomeView />
    {:else if route === "/search"}
      <SearchView />
    {:else if route === "/library"}
      <LibraryView />
    {:else if artistName}
      <ArtistView {artistName} {artistId} />
    {:else if albumTitle}
      <AlbumView {albumTitle} />
    {:else if downloadsPlaylistId}
      <DownloadsView playlistId={downloadsPlaylistId} />
    {:else if playlistImportId}
      <PlaylistImportView playlistId={playlistImportId} />
    {:else if playlistId}
      <PlaylistView {playlistId} />
    {:else if route === "/player"}
      <!-- PlayerView is kept mounted in player-host below -->
    {:else if route === "/settings"}
      <SettingsView {reducedMotion} onReducedMotionChange={(v: boolean) => { reducedMotion = v; setReducedMotion(v); }} />
    {:else}
      <HomeView />
    {/if}
  </main>

  {#if playerMounted}
    <div class="player-stage" data-player-stage aria-hidden={route !== "/player"}>
      <div class="player-frame" data-player-frame>
        <div class="player-inner" data-player-inner>
          <div class="player-screen" data-player-screen>
            <PlayerSurfaceHost {reducedMotion} visible={route === "/player"} />
          </div>
        </div>
      </div>
      <div class="player-veil" data-player-veil></div>
      <div class="player-fly" data-player-fly>
        <div class="player-fly-clip" data-player-fly-clip></div>
      </div>
    </div>
  {/if}

  {#if route !== "/login"}
    <PlayerExtras visible={route === "/player"} />
    <Dock {route} />
    <TrackContextMenu />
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

  @font-face {
    font-family: "DivineRounded";
    src: url("/fonts/Nunito.ttf") format("truetype");
    font-weight: 200 1000;
    font-style: normal;
    font-display: swap;
  }

  :global(:root) {
    --bg-blur-scale: 1;
    --bg: #0a0a0a;
    --surface: #1a1a1a;
    --text: #f2f2ee;
    --text-2: #8c8c87;
    --accent: #f2f2ee;
    --accent-red: #ff453a;
    --on-accent: #0a0a0a;
    --on-red: #ffffff;
    --on-media: #f2f2ee;
    --on-accent-fill: rgba(10, 10, 10, 0.1);
    --on-accent-soft: rgba(10, 10, 10, 0.68);
    --danger-text: #ff9d96;
    --warn-text: #fcd68a;
    --info-text: #9bdcff;
    --ok-text: #86efac;
    --frost-tint: rgba(8, 8, 14, 0.32);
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
    --skeleton: rgba(242, 242, 238, 0.08);
    --glass-chrome: rgba(28, 28, 28, 0.82);
    --glass-idle: rgba(32, 32, 32, 0.56);
    --glass-panel: rgba(22, 22, 22, 0.9);
    --glass-menu: rgba(28, 28, 28, 0.95);
    --glass-hover: rgba(40, 40, 40, 0.86);
    --chrome-border: rgba(255, 255, 255, 0.1);
    --chrome-border-soft: rgba(255, 255, 255, 0.07);
    --chrome-border-strong: rgba(255, 255, 255, 0.18);
    --chrome-fill: rgba(255, 255, 255, 0.055);
    --chrome-fill-soft: rgba(255, 255, 255, 0.04);
    --chrome-fill-strong: rgba(255, 255, 255, 0.08);
    --chrome-fill-stronger: rgba(255, 255, 255, 0.13);
    --chrome-fill-active: rgba(255, 255, 255, 0.085);
    --ink-bright: rgba(242, 242, 238, 0.82);
    --ink-soft: rgba(242, 242, 238, 0.56);
    --ink-muted: rgba(242, 242, 238, 0.42);
    --ink-faint: rgba(242, 242, 238, 0.38);
    --scroll-thumb: rgba(255, 255, 255, 0.16);
    --chrome-hover: #262626;
    --accent-hover: #ffffff;
    --vinyl-1: #1b1b1b;
    --vinyl-2: #0c0c0c;
    --vinyl-3: #050505;
    --vinyl-bg: #101010;
    --vinyl-ring: rgba(0, 0, 0, 0.9);
    --glass-shadow: 0 24px 60px rgba(0, 0, 0, 0.55);
    --menu-shadow: 0 12px 28px rgba(0, 0, 0, 0.55);
    --toast-bg: rgba(28, 28, 28, 0.94);
    --toast-border: rgba(255, 255, 255, 0.09);
    --card-gradient: linear-gradient(160deg, #1d1d1d 0%, #141414 58%, #101010 100%);
    --tile-gradient: linear-gradient(160deg, #1b1b1b 0%, #151515 100%);
    --popover-gradient: linear-gradient(165deg, rgba(34, 34, 34, 0.96), rgba(20, 20, 20, 0.96));
    --skeleton-gradient: linear-gradient(100deg, #171717 30%, #212121 50%, #171717 70%);
    --art-bg: #151515;
    --header-fade: linear-gradient(180deg, rgba(10, 10, 10, 0.94) 0%, rgba(10, 10, 10, 0.78) 70%, rgba(10, 10, 10, 0) 100%);
    --scrolled-header: rgba(10, 10, 10, 0.74);
    --landscape-bg: linear-gradient(180deg, #0b0b0b 0%, #0a0a0a 100%);
    --chip-bg: rgba(34, 34, 34, 0.72);
    --placeholder-gradient: radial-gradient(circle at 38% 30%, #2c2c2c, #111111);
    --scrim: rgba(10, 10, 10, 0.58);
    --ease-out: cubic-bezier(0.16, 1, 0.3, 1);
    --ease-spring: cubic-bezier(0.22, 1, 0.36, 1);
  }

  :global(html) {
    font-family: "DivineRounded", "Nunito", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    font-weight: 500;
    letter-spacing: -0.005em;
    -webkit-font-smoothing: antialiased;
    -moz-osx-font-smoothing: grayscale;
    text-rendering: optimizeLegibility;
    font-kerning: normal;
    -webkit-tap-highlight-color: transparent;
    -webkit-user-select: none;
    user-select: none;
  }

  :global(.pl-outro-clone),
  :global(.pl-outro-clone *) {
    animation: none !important;
    transition: none !important;
    pointer-events: none !important;
  }

  :global(.pl-outro-clone .icon-round) {
    backdrop-filter: none !important;
    -webkit-backdrop-filter: none !important;
  }

  :global(.dot-display) {
    font-family: "DivineDot", sans-serif;
    letter-spacing: 0.4px;
  }

  :global(*),
  :global(*::before),
  :global(*::after) {
    box-sizing: border-box;
  }

  :global(body) {
    margin: 0;
    padding: 0;
    background: var(--bg, #0a0a0a);
    color: var(--text, #f2f2ee);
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

  :global(:focus),
  :global(:focus-visible) {
    outline: none;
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
    --dock-gutter: calc(72px + env(safe-area-inset-right, 0px));
    padding-right: var(--dock-gutter);
  }

  @media (orientation: landscape) and (min-width: 1100px) {
    .content-land {
      --dock-gutter: calc(92px + env(safe-area-inset-right, 0px));
    }
  }

  .player-stage {
    position: fixed;
    inset: 0;
    z-index: 200;
    display: none;
    pointer-events: none;
    contain: layout paint;
    overflow: hidden;
  }

  .player-frame {
    position: absolute;
    left: 0;
    top: 0;
    width: 100%;
    height: 100%;
    overflow: hidden;
    transform-origin: left top;
    will-change: transform, border-radius, width, height;
    background: var(--bg, #0a0a0a);
  }

  .player-inner {
    position: absolute;
    left: 0;
    top: 0;
    width: 100%;
    height: 100%;
    transform-origin: left top;
    will-change: transform;
  }

  .player-screen {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    will-change: opacity;
  }

  .player-veil {
    position: absolute;
    inset: 0;
    background: var(--bg, #0b0b0b);
    opacity: 0;
    pointer-events: none;
    will-change: opacity;
  }

  .player-fly {
    position: absolute;
    left: 0;
    top: 0;
    width: 100px;
    height: 100px;
    opacity: 0;
    pointer-events: none;
    transform-origin: left top;
    will-change: transform, opacity;
    overflow: hidden;
    box-shadow: 0 24px 60px rgba(0, 0, 0, 0.55);
  }

  .player-fly-clip {
    position: absolute;
    inset: 0;
    overflow: hidden;
    background: var(--panel-dark, #161616);
    will-change: border-radius;
  }

  [data-reduced-motion="on"] :global(*) {
    transition-duration: 0ms !important;
    animation-duration: 0ms !important;
  }

  :global(:root[data-bg-blur="off"]) { --bg-blur-scale: 0; }
  :global(:root[data-bg-blur="light"]) { --bg-blur-scale: 0.55; }
  :global(:root[data-bg-blur="medium"]) { --bg-blur-scale: 1; }
  :global(:root[data-bg-blur="heavy"]) { --bg-blur-scale: 1.65; }

  :global(:root[data-compact="on"] .track-row),
  :global(:root[data-compact="on"] .queue-row),
  :global(:root[data-compact="on"] .track-item),
  :global(:root[data-compact="on"] .song-row),
  :global(:root[data-compact="on"] .result-row) {
    min-height: 42px !important;
    padding-top: 4px !important;
    padding-bottom: 4px !important;
  }
</style>
