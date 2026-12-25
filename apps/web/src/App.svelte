<script lang="ts">
  import { appState, setRoute, goBack, hasRememberedGuest, onStateChange, setLandscape, setAuthStatus, setLoginError, setLikedTrackIds, setShowMiniPlayer, setReducedMotion, setRouteChangeHook, syncRouteFromHistory, isLandscapeViewport } from "./lib/state.ts";
  import { getSettings, getAuthStatus, completeGoogleLogin, completeSpotifyLogin, getLikedTracks, syncProviders } from "./lib/api.ts";
  import { initPlayer, setVolumeLevel, applyAudioSettings } from "./lib/player.ts";
  import { warmMonochromeSession } from "./lib/monochromeSession.svelte.ts";
  import { loadSettings, settingsStore } from "./lib/settings.svelte.ts";
  import { initDownloads } from "./lib/downloads.svelte.ts";
  import { applyTheme } from "./lib/theme.ts";
  import { getGlassEngine, setGlassTempo } from "./components/liquid-glass/engine.ts";
  import { setPrewarmHook, warmPlayerStage, syncPlayerStage, syncStageViewport, closePlayer, isPlayerClosing, onPlayerClosed, reopenPlayer } from "./lib/transition.ts";

  import HomeView from "./lib/components/HomeView.svelte";
  import LibraryView from "./lib/components/LibraryView.svelte";
  import SearchView from "./lib/components/SearchView.svelte";
  import PlaylistView from "./lib/components/PlaylistView.svelte";
  import PlaylistImportView from "./lib/components/PlaylistImportView.svelte";
  import DownloadsView from "./lib/components/DownloadsView.svelte";
  import ArtistDownloadManager from "./lib/components/ArtistDownloadManager.svelte";
  import ArtistView from "./lib/components/ArtistView.svelte";
  import AlbumView from "./lib/components/AlbumView.svelte";
  import TrackContextMenu from "./lib/components/TrackContextMenu.svelte";
  import PlayerView from "./lib/components/PlayerView.svelte";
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
  let playerUp = $state(false);
  let loginSplash = $state(false);
  let loginSplashLeaving = $state(false);
  let loginSplashSeq = 0;
  let contentEl = $state<HTMLElement | null>(null);
  const LOGIN_SPLASH_MESSAGE = "Logged in successfully, enjoy music in the highest quality available :D!";
  const dockMode = $derived(
    settingsStore.value?.dock_mode === "liquid_glass" || settingsStore.value?.dock_mode === "bitchord"
      ? "liquid_glass"
      : settingsStore.value?.dock_mode === "apple"
        ? "apple"
        : settingsStore.value?.dock_mode === "divine"
          ? "divine"
          : "bar",
  );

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
  const artistDownloadsName = $derived.by(() => {
    if (!route.startsWith("/downloads/artist/")) return "";
    const raw = route.slice("/downloads/artist/".length).split("?")[0];
    try { return decodeURIComponent(raw); } catch { return raw; }
  });
  const artistDownloadsId = $derived.by(() => {
    if (!route.startsWith("/downloads/artist/")) return null;
    const queryStart = route.indexOf("?");
    if (queryStart < 0) return null;
    return new URLSearchParams(route.slice(queryStart + 1)).get("id");
  });
  const downloadsPlaylistId = $derived.by(() => {
    if (!route.startsWith("/downloads/") || route.startsWith("/downloads/artist/")) return "";
    const raw = route.slice("/downloads/".length).split("?")[0];
    try { return decodeURIComponent(raw); } catch { return raw; }
  });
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

  const homeRoute = $derived(
    route !== "/login" &&
    route !== "/search" &&
    route !== "/library" &&
    route !== "/settings" &&
    route !== "/player" &&
    !artistName &&
    !albumTitle &&
    !artistDownloadsName &&
    !downloadsPlaylistId &&
    !playlistImportId &&
    !playlistId,
  );
  let homeMounted = $state(
    appState.route !== "/login" &&
    appState.route !== "/search" &&
    appState.route !== "/library" &&
    appState.route !== "/settings" &&
    appState.route !== "/player" &&
    !appState.route.startsWith("/artist/") &&
    !appState.route.startsWith("/album/") &&
    !appState.route.startsWith("/downloads/") &&
    !appState.route.startsWith("/playlist/"),
  );
  $effect(() => {
    if (homeRoute) homeMounted = true;
  });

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
    setLandscape(isLandscapeViewport(window.innerWidth, window.innerHeight));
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
    if (route === "/player") playerUp = true;
  });

  $effect(() => onPlayerClosed(() => { playerUp = false; }));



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
        else if (atRoute.startsWith("/downloads/artist/")) goBack("/home");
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
    warmMonochromeSession();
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
        await runLoginSplash();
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
    if (!s) return;
    applyTheme(s);
    const followSystem =
      (s.theme !== "material" && s.theme !== "pop" && s.theme_mode === "system") ||
      (s.theme === "pop" && !!s.pop_follow_system);
    if (!followSystem || typeof window.matchMedia !== "function") return;
    const media = window.matchMedia("(prefers-color-scheme: light)");
    const onChange = () => applyTheme(settingsStore.value);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  });

  $effect(() => {
    setGlassTempo(settingsStore.value?.glass_quick === true ? "quick" : "default");
  });

  let glassEngineWarmed = false;
  $effect(() => {
    if (!bootChecked || glassEngineWarmed) return;
    if (settingsStore.value?.theme !== "fluid") return;
    glassEngineWarmed = true;
    const warm = () => {
      const engine = getGlassEngine();
      engine?.prepare();
    };
    const idle = (window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback;
    if (typeof idle === "function") idle(warm, { timeout: 1200 });
    else setTimeout(warm, 200);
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

  async function runLoginSplash() {
    const seq = ++loginSplashSeq;
    const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
    loginSplashLeaving = false;
    loginSplash = true;
    // Let the success backdrop and loading bar read before HomeView mounts behind it.
    await sleep(1050);
    if (seq !== loginSplashSeq) return;
    navigate("/home");
    await sleep(420);
    if (seq !== loginSplashSeq) return;
    loginSplashLeaving = true;
    await sleep(720);
    if (seq !== loginSplashSeq) return;
    loginSplash = false;
    loginSplashLeaving = false;
  }

  function navigate(path: string) {
    setRoute(path);
  }
</script>

<div class="app" class:landscape={isLandscape} data-reduced-motion={reducedMotion ? "on" : undefined}>
  <div class="app-pattern" aria-hidden="true"></div>
  {#if bootChecked}
  <main
    bind:this={contentEl}
    class="content"
    class:content-player={route === "/player"}
    class:content-login={route === "/login"}
    class:content-land={isLandscape && route !== "/login" && route !== "/player"}
    class:content-land-bar={dockMode === "bar"}
  >
    {#if homeMounted}
      <div class="home-view-host" class:home-view-host-hidden={!homeRoute}>
        <HomeView />
      </div>
    {/if}
    {#if route === "/login"}
      <LoginView externalError={loginError} onLogin={() => { navigate("/home"); }} />
    {:else if route === "/search"}
      <SearchView />
    {:else if route === "/library"}
      <LibraryView />
    {:else if artistName}
      <ArtistView {artistName} {artistId} />
    {:else if albumTitle}
      <AlbumView {albumTitle} />
    {:else if artistDownloadsName}
      <ArtistDownloadManager artistName={artistDownloadsName} artistId={artistDownloadsId} />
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
    {/if}
  </main>

  {#if playerMounted}
    <div class="player-stage" data-player-stage aria-hidden={route !== "/player"}>
      <div class="player-frame" data-player-frame>
        <div class="player-inner" data-player-inner>
          <div class="player-screen" data-player-screen>
            <PlayerView {reducedMotion} visible={route === "/player"} />
          </div>
        </div>
      </div>
      <div class="player-veil" data-player-veil></div>
      <div
        class="player-fly"
        data-player-fly
        onpointerdown={(e) => {
          if (appState.route === "/player") return;
          e.preventDefault();
          reopenPlayer();
        }}
      >
        <div class="player-fly-shadow" data-player-fly-shadow></div>
        <div class="player-fly-clip" data-player-fly-clip></div>
        <div class="player-fly-slab" data-player-fly-slab></div>
      </div>
    </div>
  {/if}

  {#if route !== "/login"}
    <Dock {route} {playerUp} onReopen={reopenPlayer} />
    <TrackContextMenu />
  {/if}
  {/if}

  {#if loginSplash}
    <div
      class="login-splash"
      class:login-splash-leaving={loginSplashLeaving}
      role="status"
      aria-live="polite"
    >
      <div class="login-splash-backdrop" aria-hidden="true">
        <div class="login-splash-dots"></div>
        <div class="login-splash-glow"></div>
      </div>
      <div class="login-splash-center">
        <div class="login-splash-mark" aria-hidden="true">
          <span class="login-splash-ring"></span>
          <img src="/cherub.png" alt="" draggable="false" />
        </div>
        <p class="login-splash-copy">{LOGIN_SPLASH_MESSAGE}</p>
        <div class="login-splash-bar" aria-hidden="true"><span></span></div>
      </div>
    </div>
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
    transition: background-color 320ms ease, color 320ms ease;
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
    position: relative;
    display: flex;
    flex-direction: column;
    height: 100vh;
    height: 100dvh;
    width: 100vw;
    overflow: hidden;
    background: var(--bg, #0a0a0a);
    color: var(--text, #f2f2ee);
    transition: background-color 320ms ease, color 320ms ease;
  }

  .app-pattern {
    position: absolute;
    inset: 0;
    z-index: 0;
    pointer-events: none;
    display: none;
  }

  :global(:root[data-theme="pop"][data-pop-pattern="dots"]) .app-pattern {
    display: block;
    background-image: radial-gradient(circle at center, var(--text) 1.3px, transparent 1.5px);
    background-size: 18px 18px;
    opacity: 0.18;
  }

  :global(:root[data-theme="pop"][data-pop-pattern="grid"]) .app-pattern {
    display: block;
    background-image:
      linear-gradient(to right, var(--text) 1px, transparent 1px),
      linear-gradient(to bottom, var(--text) 1px, transparent 1px);
    background-size: 22px 22px;
    opacity: 0.09;
  }

  .home-view-host-hidden {
    display: none;
  }

  .content {
    position: relative;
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
    --dock-gutter: calc(96px + env(safe-area-inset-right, 0px));
    padding-right: var(--dock-gutter);
  }

  .content-land.content-land-bar {
    --dock-gutter: calc(104px + env(safe-area-inset-right, 0px));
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
    overflow: visible;
  }

  .player-fly-shadow {
    position: absolute;
    inset: 0;
    pointer-events: none;
    will-change: opacity, border-radius;
  }

  .player-fly-clip {
    position: absolute;
    inset: 0;
    overflow: hidden;
    background: var(--panel-dark, #161616);
    will-change: border-radius, opacity;
  }

  .player-fly-slab {
    position: absolute;
    inset: 0;
    pointer-events: none;
    opacity: 0;
    border: 1px solid rgba(255, 255, 255, 0.28);
    box-shadow:
      inset 0 1px 0 rgba(255, 255, 255, 0.42),
      inset 0 0 0 1px rgba(255, 255, 255, 0.06);
    will-change: opacity, border-radius;
  }

  [data-reduced-motion="on"] :global(*) {
    transition-duration: 0ms !important;
    animation-duration: 0ms !important;
  }

  :global(:root[data-theme-switching="on"]),
  :global(:root[data-theme-switching="on"] *),
  :global(:root[data-theme-switching="on"] *::before),
  :global(:root[data-theme-switching="on"] *::after) {
    transition: none !important;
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

  /* --- Flat skin surfaces: Material 3 Expressive / Pop (no glass noise) --- */
  :global(:root[data-theme="material"] .app :not(.apple-dock):not(.apple-dock *):not(.chrome):not(.apple-lens):not(.mini-bubble):not(.bar-dock)),
  :global(:root[data-theme="material"] .app :not(.apple-dock):not(.apple-dock *):not(.chrome):not(.apple-lens):not(.mini-bubble):not(.bar-dock)::before),
  :global(:root[data-theme="material"] .app :not(.apple-dock):not(.apple-dock *):not(.chrome):not(.apple-lens):not(.mini-bubble):not(.bar-dock)::after),
  :global(:root[data-theme="pop"] .app :not(.apple-dock):not(.apple-dock *):not(.chrome):not(.apple-lens):not(.mini-bubble):not(.bar-dock)),
  :global(:root[data-theme="pop"] .app :not(.apple-dock):not(.apple-dock *):not(.chrome):not(.apple-lens):not(.mini-bubble):not(.bar-dock)::before),
  :global(:root[data-theme="pop"] .app :not(.apple-dock):not(.apple-dock *):not(.chrome):not(.apple-lens):not(.mini-bubble):not(.bar-dock)::after) {
    backdrop-filter: none !important;
    -webkit-backdrop-filter: none !important;
  }

  :global(:root[data-theme="material"] .app),
  :global(:root[data-theme="material"] .content),
  :global(:root[data-theme="material"] .panel-card),
  :global(:root[data-theme="pop"] .content){
    background: transparent;
  }

  /* Material: flat surfaces, elevation only for floating chrome */
  :global(:root[data-theme="material"] .app :not(.apple-dock):not(.apple-dock *):not(.chrome):not(.apple-lens):not(.mini-bubble):not(.bar-dock)) {
    box-shadow: none;
  }

  :global(:root[data-theme="material"] .tm-menu),
  :global(:root[data-theme="material"] .ctx-menu),
  :global(:root[data-theme="material"] .dropdown-panel),
  :global(:root[data-theme="material"] .overlay-panel),
  :global(:root[data-theme="material"] .sheet),
  :global(:root[data-theme="material"] .props-popover){
    box-shadow: var(--shadow-float) !important;
  }

  :global(:root[data-theme="material"] .panel-card),
  :global(:root[data-theme="material"] .entry-chip),
  :global(:root[data-theme="material"] .track-row),
  :global(:root[data-theme="material"] .result-row),
  :global(:root[data-theme="material"] .hero-card),
  :global(:root[data-theme="material"] .recent-cover),
  :global(:root[data-theme="material"] .featured-cover),
  :global(:root[data-theme="material"] .pl-tile),
  :global(:root[data-theme="material"] .sort-chip),
  :global(:root[data-theme="material"] .chip),
  :global(:root[data-theme="material"] .icon-btn),
  :global(:root[data-theme="material"] .icon-round),
  :global(:root[data-theme="material"] .action-btn),
  :global(:root[data-theme="material"] .primary-action),
  :global(:root[data-theme="material"] .secondary-action),
  :global(:root[data-theme="material"] .play-all),
  :global(:root[data-theme="material"] .search-field),
  :global(:root[data-theme="material"] .state-box),
  :global(:root[data-theme="material"] .empty-state),
  :global(:root[data-theme="material"] .segment),
  :global(:root[data-theme="material"] .back-btn){
    border: none;
    background: var(--surface);
    color: var(--text);
    box-shadow: none;
  }

  :global(:root[data-theme="material"] .entry-chip),
  :global(:root[data-theme="material"] .sort-chip),
  :global(:root[data-theme="material"] .chip),
  :global(:root[data-theme="material"] .segment),
  :global(:root[data-theme="material"] .icon-btn),
  :global(:root[data-theme="material"] .icon-round),
  :global(:root[data-theme="material"] .action-btn),
  :global(:root[data-theme="material"] .primary-action),
  :global(:root[data-theme="material"] .secondary-action),
  :global(:root[data-theme="material"] .play-all),
  :global(:root[data-theme="material"] .back-btn),
  :global(:root[data-theme="material"] .search-field),
  :global(:root[data-theme="material"] .state-box),
  :global(:root[data-theme="material"] .empty-state),
  :global(:root[data-theme="material"] .panel-card){
    border-radius: 16px;
  }

  :global(:root[data-theme="material"] .segment.active),
  :global(:root[data-theme="material"] .sort-chip.active),
  :global(:root[data-theme="material"] .chip.active),
  :global(:root[data-theme="material"] .track-row.active-track),
  :global(:root[data-theme="material"] .result-row.active-track){
    background: var(--surface-tonal);
    color: var(--accent);
  }

  :global(:root[data-theme="material"] .primary-action),
  :global(:root[data-theme="material"] .play-all),
  :global(:root[data-theme="material"] .action-btn.primary),
  :global(:root[data-theme="material"] .hero-play),
  :global(:root[data-theme="material"] .recent-play),
  :global(:root[data-theme="material"] .featured-play),
  :global(:root[data-theme="material"] .mini-play),
  :global(:root[data-theme="material"] .land-play){
    background: var(--accent);
    color: var(--on-accent);
  }

  :global(:root[data-theme="material"] .album-card),
  :global(:root[data-theme="material"] .artist-card),
  :global(:root[data-theme="material"] .hero-art),
  :global(:root[data-theme="material"] .recent-cover),
  :global(:root[data-theme="material"] .featured-cover),
  :global(:root[data-theme="material"] .pl-cover),
  :global(:root[data-theme="material"] .pl-art),
  :global(:root[data-theme="material"] .cover-box),
  :global(:root[data-theme="material"] .track-art),
  :global(:root[data-theme="material"] .result-cover),
  :global(:root[data-theme="material"] .queue-art){
    box-shadow: none !important;
  }

  /* Material / Pop / dot flat cover in mini players: no vinyl disc or glossy rim */
  :global(:root[data-theme="material"] .mini-art),
  :global(:root[data-theme="pop"] .mini-art),
  :global(:root[data-theme="material"] .land-mini-art),
  :global(:root[data-theme="pop"] .land-mini-art),
  :global(:root[data-theme="material"] .acc-art),
  :global(:root[data-theme="pop"] .acc-art){
    border-radius: 10px;
    background: var(--pop-fill, var(--surface));
    box-shadow: none;
  }

  :global(:root[data-theme="material"] .mini-art .vinyl-stage),
  :global(:root[data-theme="pop"] .mini-art .vinyl-stage),
  :global(:root[data-theme="material"] .land-mini-art .vinyl-stage),
  :global(:root[data-theme="pop"] .land-mini-art .vinyl-stage),
  :global(:root[data-theme="material"] .acc-art .vinyl-stage),
  :global(:root[data-theme="pop"] .acc-art .vinyl-stage),
  :global(:root[data-theme="material"] .mini-art .vinyl-disc),
  :global(:root[data-theme="pop"] .mini-art .vinyl-disc),
  :global(:root[data-theme="material"] .land-mini-art .vinyl-disc),
  :global(:root[data-theme="pop"] .land-mini-art .vinyl-disc),
  :global(:root[data-theme="material"] .acc-art .vinyl-disc),
  :global(:root[data-theme="pop"] .acc-art .vinyl-disc){
    border-radius: 10px;
    background: transparent;
    transform: none !important;
  }

  :global(:root[data-theme="material"] .mini-art .vinyl-disc img),
  :global(:root[data-theme="pop"] .mini-art .vinyl-disc img),
  :global(:root[data-theme="material"] .land-mini-art .vinyl-disc img),
  :global(:root[data-theme="pop"] .land-mini-art .vinyl-disc img),
  :global(:root[data-theme="material"] .acc-art .vinyl-disc img),
  :global(:root[data-theme="pop"] .acc-art .vinyl-disc img){
    width: 100%;
    height: 100%;
    border-radius: 10px;
    box-shadow: none;
  }

  /* Pop: ink outline + hard offset shadow + press drop */
  :global(:root[data-theme="pop"] .panel-card),
  :global(:root[data-theme="pop"] .entry-chip),
  :global(:root[data-theme="pop"] .track-row),
  :global(:root[data-theme="pop"] .result-row),
  :global(:root[data-theme="pop"] .hero-card),
  :global(:root[data-theme="pop"] .pl-tile),
  :global(:root[data-theme="pop"] .recent-card),
  :global(:root[data-theme="pop"] .featured-card),
  :global(:root[data-theme="pop"] .album-card),
  :global(:root[data-theme="pop"] .artist-card),
  :global(:root[data-theme="pop"] .chip),
  :global(:root[data-theme="pop"] .sort-chip),
  :global(:root[data-theme="pop"] .search-field),
  :global(:root[data-theme="pop"] .state-box),
  :global(:root[data-theme="pop"] .empty-state),
  :global(:root[data-theme="pop"] .segment),
  :global(:root[data-theme="pop"] .sheet),
  :global(:root[data-theme="pop"] .tm-menu),
  :global(:root[data-theme="pop"] .ctx-menu),
  :global(:root[data-theme="pop"] .dropdown-trigger),
  :global(:root[data-theme="pop"] .dropdown-panel),
  :global(:root[data-theme="pop"] .props-popover),
  :global(:root[data-theme="pop"] .overlay-panel),
  :global(:root[data-theme="pop"] .icon-btn),
  :global(:root[data-theme="pop"] .icon-round),
  :global(:root[data-theme="pop"] .action-btn),
  :global(:root[data-theme="pop"] .primary-action),
  :global(:root[data-theme="pop"] .secondary-action),
  :global(:root[data-theme="pop"] .play-all),
  :global(:root[data-theme="pop"] .back-btn),
  :global(:root[data-theme="pop"] .corner-pill),
  :global(:root[data-theme="pop"] .hero-play),
  :global(:root[data-theme="pop"] .recent-play),
  :global(:root[data-theme="pop"] .featured-play),
  :global(:root[data-theme="pop"] .pl-toast),
  :global(:root[data-theme="pop"] .home-toast),
  :global(:root[data-theme="pop"] .artist-toast){
    border: min(var(--pop-line), 2.5px) solid var(--pop-ink) !important;
    border-radius: 14px;
    background: var(--pop-fill, var(--surface));
    box-shadow: calc(var(--pop-offset) * 0.75) calc(var(--pop-offset) * 0.75) 0 var(--pop-shadow) !important;
    color: var(--text);
  }

  :global(:root[data-theme="pop"] .panel-card),
  :global(:root[data-theme="pop"] .hero-card),
  :global(:root[data-theme="pop"] .sheet),
  :global(:root[data-theme="pop"] .tm-menu),
  :global(:root[data-theme="pop"] .ctx-menu),
  :global(:root[data-theme="pop"] .dropdown-panel),
  :global(:root[data-theme="pop"] .props-popover),
  :global(:root[data-theme="pop"] .overlay-panel){
    border-radius: 20px;
    box-shadow: var(--pop-offset) var(--pop-offset) 0 var(--pop-shadow) !important;
  }

  :global(:root[data-theme="pop"] .segment){
    padding: 0;
    gap: 0;
    overflow: hidden;
    border-radius: 11px;
  }

  :global(:root[data-theme="pop"] .segment + .segment),
  :global(:root[data-theme="pop"] .segment:not(:first-child)){
    border-left: min(var(--pop-line), 2.5px) solid var(--pop-ink) !important;
  }

  :global(:root[data-theme="pop"] .segment.active),
  :global(:root[data-theme="pop"] .sort-chip.active),
  :global(:root[data-theme="pop"] .chip.active),
  :global(:root[data-theme="pop"] .track-row.active-track),
  :global(:root[data-theme="pop"] .result-row.active-track){
    background: var(--accent);
    color: #111111;
    box-shadow: none !important;
  }

  :global(:root[data-theme="pop"] .primary-action),
  :global(:root[data-theme="pop"] .play-all),
  :global(:root[data-theme="pop"] .action-btn.primary),
  :global(:root[data-theme="pop"] .hero-play),
  :global(:root[data-theme="pop"] .recent-play),
  :global(:root[data-theme="pop"] .featured-play),
  :global(:root[data-theme="pop"] .mini-play),
  :global(:root[data-theme="pop"] .land-play){
    background: var(--accent);
    color: #111111;
    border: min(var(--pop-line), 2.5px) solid var(--pop-ink) !important;
    box-shadow: calc(var(--pop-offset) * 0.75) calc(var(--pop-offset) * 0.75) 0 var(--pop-shadow) !important;
  }

  :global(:root[data-theme="pop"] .entry-chip:active),
  :global(:root[data-theme="pop"] .track-row:active),
  :global(:root[data-theme="pop"] .result-row:active),
  :global(:root[data-theme="pop"] .chip:active),
  :global(:root[data-theme="pop"] .sort-chip:active),
  :global(:root[data-theme="pop"] .icon-btn:active),
  :global(:root[data-theme="pop"] .icon-round:active),
  :global(:root[data-theme="pop"] .action-btn:active),
  :global(:root[data-theme="pop"] .primary-action:active),
  :global(:root[data-theme="pop"] .secondary-action:active),
  :global(:root[data-theme="pop"] .play-all:active),
  :global(:root[data-theme="pop"] .hero-play:active),
  :global(:root[data-theme="pop"] .recent-play:active),
  :global(:root[data-theme="pop"] .featured-play:active),
  :global(:root[data-theme="pop"] .mini-play:active),
  :global(:root[data-theme="pop"] .land-play:active),
  :global(:root[data-theme="pop"] .mini-pill:active),
  :global(:root[data-theme="pop"] .land-search:active),
  :global(:root[data-theme="pop"] .land-tab:active),
  :global(:root[data-theme="pop"] .bar-tab:active){
    transform: translate(var(--pop-offset), var(--pop-offset)) scale(1);
    box-shadow: none !important;
  }

  :global(:root[data-theme="pop"] .album-art),
  :global(:root[data-theme="pop"] .recent-cover),
  :global(:root[data-theme="pop"] .featured-cover),
  :global(:root[data-theme="pop"] .pl-cover),
  :global(:root[data-theme="pop"] .pl-art),
  :global(:root[data-theme="pop"] .cover-box),
  :global(:root[data-theme="pop"] .track-art),
  :global(:root[data-theme="pop"] .result-cover),
  :global(:root[data-theme="pop"] .queue-art),
  :global(:root[data-theme="pop"] .hero-art){
    border: min(var(--pop-line), 2.5px) solid var(--pop-ink);
    border-radius: 12px;
    box-shadow: calc(var(--pop-offset) * 0.75) calc(var(--pop-offset) * 0.75) 0 var(--pop-shadow) !important;
  }

  :global(:root[data-theme="pop"] .track-label),
  :global(:root[data-theme="pop"] .row-title),
  :global(:root[data-theme="pop"] .section-title),
  :global(:root[data-theme="pop"] h1),
  :global(:root[data-theme="pop"] h2){
    font-weight: 800;
  }

  .login-splash {
    position: fixed;
    inset: 0;
    z-index: 900;
    display: grid;
    place-items: center;
    overflow: hidden;
    background: var(--bg, #0a0a0a);
    color: var(--text, #f2f2ee);
    pointer-events: auto;
  }

  .login-splash-leaving {
    pointer-events: none;
    animation: login-splash-sweep 680ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
  }

  .login-splash-backdrop {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }

  .login-splash-dots {
    position: absolute;
    inset: 0;
    background-image: radial-gradient(var(--chrome-fill-strong, rgba(255, 255, 255, 0.08)) 1px, transparent 1.3px);
    background-size: 20px 20px;
    mask-image: radial-gradient(ellipse 80% 60% at 50% 46%, #000 20%, transparent 78%);
    -webkit-mask-image: radial-gradient(ellipse 80% 60% at 50% 46%, #000 20%, transparent 78%);
  }

  .login-splash-glow {
    position: absolute;
    left: 50%;
    top: -18%;
    width: 140%;
    height: 76%;
    transform: translateX(-50%);
    background: radial-gradient(
      ellipse at 50% 42%,
      rgba(255, 69, 58, 0.22),
      rgba(255, 69, 58, 0.07) 42%,
      transparent 70%
    );
  }

  .login-splash-center {
    position: relative;
    z-index: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 18px;
    width: min(640px, calc(100vw - 56px));
    text-align: center;
  }

  .login-splash-mark {
    position: relative;
    width: 132px;
    height: 132px;
    display: grid;
    place-items: center;
  }

  .login-splash-ring {
    position: absolute;
    inset: 1%;
    border-radius: 50%;
    border: 1px dashed rgba(255, 69, 58, 0.38);
    animation: login-splash-spin 28s linear infinite;
  }

  .login-splash-mark img {
    position: relative;
    z-index: 1;
    width: 82%;
    height: auto;
    user-select: none;
    -webkit-user-drag: none;
    filter:
      drop-shadow(0 12px 24px rgba(255, 69, 58, 0.3))
      drop-shadow(0 2px 0 rgba(0, 0, 0, 0.55));
  }

  .login-splash-copy {
    margin: 0;
    max-width: 600px;
    font-size: clamp(19px, 2.5vw, 26px);
    font-weight: 800;
    line-height: 1.25;
    letter-spacing: -0.01em;
    color: var(--text, #f2f2ee);
    animation: login-splash-rise 520ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
  }

  .login-splash-bar {
    position: relative;
    width: min(320px, 64vw);
    height: 4px;
    margin-top: 2px;
    border-radius: 999px;
    overflow: hidden;
    background: rgba(255, 255, 255, 0.09);
    box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.04);
  }

  .login-splash-bar span {
    position: absolute;
    inset: 0 auto 0 0;
    display: block;
    width: 100%;
    border-radius: inherit;
    background: linear-gradient(90deg, var(--accent-red, #ff453a), #ff8b82 55%, var(--accent, #f2f2ee));
    transform-origin: left center;
    animation: login-splash-load 1080ms cubic-bezier(0.22, 0.8, 0.24, 1) both;
  }

  .login-splash-leaving .login-splash-center {
    animation: login-splash-content 560ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
  }

  .login-splash-leaving .login-splash-bar {
    opacity: 0;
    transition: opacity 180ms ease;
  }

  @keyframes login-splash-load {
    0% { transform: scaleX(0.02); }
    38% { transform: scaleX(0.46); }
    72% { transform: scaleX(0.82); }
    100% { transform: scaleX(1); }
  }

  @keyframes login-splash-rise {
    from { opacity: 0; transform: translateY(12px); }
    to { opacity: 1; transform: translateY(0); }
  }

  @keyframes login-splash-spin {
    to { transform: rotate(360deg); }
  }

  @keyframes login-splash-content {
    from { opacity: 1; transform: translateY(0) scale(1); }
    to { opacity: 0; transform: translateY(-18px) scale(0.985); }
  }

  @keyframes login-splash-sweep {
    0% {
      opacity: 1;
      transform: translateY(0) scale(1);
      clip-path: inset(0 0 0 0);
    }
    55% {
      opacity: 0.94;
    }
    100% {
      opacity: 0;
      transform: translateY(-4%) scale(1.012);
      clip-path: inset(0 0 100% 0);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .login-splash-leaving,
    .login-splash-copy,
    .login-splash-bar span,
    .login-splash-ring,
    .login-splash-leaving .login-splash-center {
      animation-duration: 1ms;
    }
  }
</style>
