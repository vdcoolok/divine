<script module lang="ts">
  const playlistScrollMemory = new Map<string, number>();
</script>

<script lang="ts">
  import { flushSync, tick, untrack } from "svelte";
  import { appState, setRoute, goBack, hasRememberedGuest, isStartupRoot, onStateChange, setLandscape, setAuthStatus, setLoginError, setLikedTrackIds, setShowMiniPlayer, setReducedMotion, setRouteChangeHook, syncRouteFromHistory, isLandscapeViewport } from "./lib/state.ts";
  import { getSettings, getAuthStatus, completeGoogleLogin, completeSpotifyLogin, completeAppleMusicLogin, getLikedTracks, syncProviders } from "./lib/api.ts";
  import { initPlayer, setVolumeLevel, applyAudioSettings } from "./lib/player.ts";
  import { warmMonochromeSession } from "./lib/monochromeSession.svelte.ts";
  import { loadSettings, saveSetting, settingsStore } from "./lib/settings.svelte.ts";
  import { initDownloads } from "./lib/downloads.svelte.ts";
  import { applyTheme } from "./lib/theme.ts";
  import { getGlassEngine, setGlassTempo } from "./components/liquid-glass/engine.ts";
  import { setPrewarmHook, warmPlayerStage, syncPlayerStage, syncStageViewport, closePlayer, isPlayerClosing, onPlayerClosed, reopenPlayer } from "./lib/transition.ts";

  import HomeView from "./lib/components/HomeView.svelte";
  import FluidGlassLoadingCard from "./lib/components/FluidGlassLoadingCard.svelte";
  import { sweepFrom, sweepPage, warmSweep } from "./components/liquid-glass/glass-sweep";
  import LibraryView from "./lib/components/LibraryView.svelte";
  import SearchView from "./lib/components/SearchView.svelte";
  import PlaylistView from "./lib/components/PlaylistView.svelte";
  import PlaylistImportView from "./lib/components/PlaylistImportView.svelte";
  import DownloadsView from "./lib/components/DownloadsView.svelte";
  import GlobalDownloadToast from "./lib/components/GlobalDownloadToast.svelte";
  import GlobalVideoNoticeToast from "./lib/components/GlobalVideoNoticeToast.svelte";
  import ProviderSignInOverlay from "./lib/components/ProviderSignInOverlay.svelte";
  import ArtistDownloadManager from "./lib/components/ArtistDownloadManager.svelte";
  import ArtistView from "./lib/components/ArtistView.svelte";
  import AlbumView from "./lib/components/AlbumView.svelte";
  import TrackContextMenu from "./lib/components/TrackContextMenu.svelte";
  import PlayerView from "./lib/components/PlayerView.svelte";
  import SettingsView from "./lib/components/SettingsView.svelte";
  import ListeningStatsView from "./lib/components/ListeningStatsView.svelte";
  import LoginView from "./lib/components/LoginView.svelte";
  import TutorialView from "./lib/components/TutorialView.svelte";
  import Dock from "./lib/components/Dock.svelte";
  import { initUpdater } from "./lib/update.svelte.ts";
  import { startPlaylistOutro } from "./lib/playlistIntro.svelte.ts";

  let route = $state(appState.route);
  let isAuthenticated = $state(appState.isAuthenticated);
  let loginError = $state(appState.loginError);
  let reducedMotion = $state(appState.reducedMotion);
  let isLandscape = $state(appState.isLandscape);
  const startupRoot = isStartupRoot();
  const startupGate = startupRoot && appState.route === "/login";
  let bootChecked = $state(!startupGate);
  const startsAtHome =
    appState.route !== "/login" &&
    appState.route !== "/search" &&
    appState.route !== "/library" &&
    appState.route !== "/settings" &&
    appState.route !== "/player" &&
    appState.route !== "/stats" &&
    !appState.route.startsWith("/artist/") &&
    !appState.route.startsWith("/album/") &&
    !appState.route.startsWith("/downloads/") &&
    !appState.route.startsWith("/playlist/");
  let bootVisible = $state(startsAtHome || startupGate);
  let bootLoaded = $state(false);
  let bootLeaving = $state(false);
  let bootOrigin = $state({ x: "50%", y: "50%" });
  let bootCardEl: HTMLElement | null = $state(null);
  let bootSweepStarted = false;
  // An explicit `/login` visit that finds a connected account is redirected straight to Home:
  // that is not a cold startup, so Home mounts without replaying the boot overlay.
  let skipBootOnHome = false;
  let homeReady = $state(false);
  let bootWarmReady = $state(false);
  let bootWarmToken = 0;
  let bootShownAt = typeof performance !== "undefined" ? performance.now() : 0;
  let bootLoadedAt = 0;
  let bootLeaveTimer = 0;
  const BOOT_MIN_MS = 560;
  const BOOT_LOADED_MS = 560;
  const BOOT_WARM_MAX_MS = 2600;
  const BOOT_MAX_MS = 7500;
  const AUTH_TIMEOUT_MS = 4500;
  const BOOT_SWEEP_COLORS = ["#4b0b12", "#ff453a", "#ff8b7d", "#fff1e8"] as const;
  let playerMounted = $state(false);
  let playerUp = $state(false);
  let loginSplash = $state(false);
  let loginSplashLeaving = $state(false);
  let loginSplashSeq = 0;
  let tutorialOpen = $state(false);
  let tutorialSeen = $state(false);
  let contentEl = $state<HTMLElement | null>(null);
  const LOGIN_SPLASH_MESSAGE = "Logged in successfully, enjoy music in the highest quality available :D!";
  const dockMode = $derived(
    settingsStore.value?.dock_mode === "liquid_glass" || settingsStore.value?.dock_mode === "bitchord"
      ? "liquid_glass"
      : settingsStore.value?.dock_mode === "apple"
        ? "apple"
        : "divine",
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
    route !== "/stats" &&
    !artistName &&
    !albumTitle &&
    !artistDownloadsName &&
    !downloadsPlaylistId &&
    !playlistImportId &&
    !playlistId,
  );
  let homeMounted = $state(startsAtHome);
  let searchMounted = $state(route === "/search");
  let libraryMounted = $state(route === "/library");
  let statsMounted = $state(route === "/stats");
  let settingsMounted = $state(route === "/settings");

  $effect(() => {
    if (route === "/search") searchMounted = true;
    else if (route === "/library") libraryMounted = true;
    else if (route === "/stats") statsMounted = true;
    else if (route === "/settings") settingsMounted = true;
  });

  function showBoot() {
    const continuing = bootVisible && !bootLeaving;
    clearTimeout(bootLeaveTimer);
    bootLeaveTimer = 0;
    bootVisible = true;
    bootLoaded = false;
    bootWarmReady = false;
    bootLeaving = false;
    bootSweepStarted = false;
    bootLoadedAt = 0;
    if (!continuing) bootShownAt = performance.now();
  }

  $effect(() => {
    if (!homeRoute || homeMounted) return;
    homeMounted = true;
    if (skipBootOnHome) {
      skipBootOnHome = false;
      bootChecked = true;
      return;
    }
    if (!loginSplash) showBoot();
  });

  function leaveBoot() {
    if (!bootVisible || bootLeaving) return;
    clearTimeout(bootLeaveTimer);
    const still = reducedMotion || (typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches);
    if (still) {
      bootVisible = false;
      bootLeaving = false;
      return;
    }
    bootLeaving = true;
    bootLeaveTimer = window.setTimeout(() => {
      bootLeaveTimer = 0;
      bootVisible = false;
      bootLeaving = false;
    }, 640);
  }

  function sweepBoot() {
    if (!bootVisible || bootSweepStarted) return;
    bootSweepStarted = true;
    bootWarmToken += 1;
    clearTimeout(bootLeaveTimer);
    bootLeaveTimer = 0;
    const card = bootCardEl;
    if (card && route !== "/login") {
      const box = card.getBoundingClientRect();
      if (box.width > 0) {
        bootOrigin = {
          x: `${Math.round(box.left + box.width / 2)}px`,
          y: `${Math.round(box.top + box.height / 2)}px`,
        };
      }
      const played = sweepPage({
        ...sweepFrom(card, "center"),
        keep: undefined,
        from: "center",
        lean: true,
        colors: BOOT_SWEEP_COLORS,
        tune: { gather: 420, hold: 1.32, strike: 1.9, snap: 340, beat: 0, letGo: 420 },
        work: Promise.resolve(),
        change: () => {
          flushSync(() => {
            bootVisible = false;
            bootLeaving = false;
          });
        },
      });
      if (played) return;
    }
    leaveBoot();
  }

  $effect(() => {
    if (!bootVisible || bootLoaded || !homeReady) return;
    const wait = Math.max(0, BOOT_MIN_MS - (performance.now() - bootShownAt));
    const timer = setTimeout(() => {
      if (bootVisible) {
        bootLoadedAt = performance.now();
        bootLoaded = true;
      }
    }, wait);
    return () => clearTimeout(timer);
  });

  $effect(() => {
    if (!bootVisible || !bootLoaded || !bootWarmReady || !bootLoadedAt) return;
    const wait = Math.max(0, BOOT_LOADED_MS - (performance.now() - bootLoadedAt));
    const timer = setTimeout(sweepBoot, wait);
    return () => clearTimeout(timer);
  });

  $effect(() => {
    if (!bootVisible) return;
    // A load that never settles must not hold the boot overlay forever: lift it and let
    // HomeView's own loading card take over where the sweep leaves off.
    const wait = Math.max(0, BOOT_MAX_MS - (performance.now() - bootShownAt));
    const timer = setTimeout(sweepBoot, wait);
    return () => clearTimeout(timer);
  });

  // Once the card has settled on Loaded (its ring, check and bar transitions are over), take
  // one last picture of the settled page and make sure every shader and pipeline the sweep needs
  // is ready. The sweep waits for this, so its first frame never pays for a shader or a picture.
  $effect(() => {
    const card = bootCardEl;
    if (!bootVisible || !bootLoaded || !card) return;
    const token = ++bootWarmToken;
    bootWarmReady = false;
    let stop = () => {};
    let poll = 0;
    let fallback = 0;
    const begin = () => {
      if (!bootVisible || bootSweepStarted || token !== bootWarmToken) return;
      const ready = () => {
        if (token === bootWarmToken && bootVisible && !bootSweepStarted) bootWarmReady = true;
      };
      stop = warmSweep(card, "center", { keep: null, urgent: true, onReady: ready });
      // A driver that takes unusually long must not hold the loading card forever.
      fallback = window.setTimeout(ready, BOOT_WARM_MAX_MS);
    };
    const wait = window.setTimeout(() => {
      let tries = 0;
      const check = () => {
        if (!bootVisible || bootSweepStarted || token !== bootWarmToken) return;
        const moving = document.getAnimations().some((animation) => {
          if (animation.playState !== "running") return false;
          const target = (animation.effect as KeyframeEffect | null)?.target;
          return !!target && card.contains(target);
        });
        if (moving && tries < 12) {
          tries += 1;
          poll = window.setTimeout(check, 16);
          return;
        }
        begin();
      };
      check();
    }, 260);
    return () => {
      clearTimeout(wait);
      clearTimeout(poll);
      clearTimeout(fallback);
      stop();
    };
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
    if (!bootChecked || playerMounted || bootVisible || loginSplash || route === "/login") return;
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
        else if (atRoute === "/stats") goBack("/home");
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

  let playlistScrollFrame = 0;
  let playlistScrollToken = 0;
  let playlistScrollRestoring = false;

  function cancelPlaylistScrollRestore() {
    playlistScrollToken += 1;
    if (playlistScrollFrame) {
      cancelAnimationFrame(playlistScrollFrame);
      playlistScrollFrame = 0;
    }
    playlistScrollRestoring = false;
  }

  function onContentScroll() {
    if (!contentEl || !playlistId || playlistScrollRestoring) return;
    playlistScrollMemory.set(playlistId, contentEl.scrollTop);
  }

  function restoreContentScroll(target: number, token: number) {
    playlistScrollRestoring = true;
    let frames = 0;
    const step = () => {
      if (token !== playlistScrollToken) return;
      const el = contentEl;
      if (!el) {
        playlistScrollRestoring = false;
        playlistScrollFrame = 0;
        return;
      }
      const max = Math.max(0, el.scrollHeight - el.clientHeight);
      const next = Math.min(target, max);
      if (Math.abs(el.scrollTop - next) > 1) el.scrollTop = next;
      if (max >= target || el.scrollTop >= target - 1 || frames >= 120) {
        playlistScrollRestoring = false;
        playlistScrollFrame = 0;
        return;
      }
      frames += 1;
      playlistScrollFrame = requestAnimationFrame(step);
    };
    void tick().then(() => {
      if (token !== playlistScrollToken) return;
      playlistScrollFrame = requestAnimationFrame(step);
    });
  }

  $effect(() => {
    void route;
    const targetId = playlistId;
    cancelPlaylistScrollRestore();
    if (contentEl) {
      const saved = targetId ? playlistScrollMemory.get(targetId) : undefined;
      if (targetId && saved !== undefined && saved > 0) {
        restoreContentScroll(saved, playlistScrollToken);
      } else {
        contentEl.scrollTop = 0;
      }
    }
    getGlassEngine()?.wake();
    window.dispatchEvent(new Event("glass-reveal"));
    try {
      (window as any).DivineNative?.setImmersive?.(true);
    } catch {}
    return () => cancelPlaylistScrollRestore();
  });

  $effect(() => {
    initPlayer();
    warmMonochromeSession();
    let alive = true;
    const refreshLikes = () => {
      getLikedTracks()
        .then((ids) => { if (alive) setLikedTrackIds(ids ?? []); })
        .catch(() => {});
    };
    refreshLikes();
    window.addEventListener("divine:sync-finished", refreshLikes);
    window.addEventListener("divine:likes-changed", refreshLikes);
    return () => {
      alive = false;
      window.removeEventListener("divine:sync-finished", refreshLikes);
      window.removeEventListener("divine:likes-changed", refreshLikes);
    };
  });

  $effect(() => {
    let alive = true;
    let settled = false;
    let applied = false;
    const settle = () => {
      if (!alive || settled) return;
      settled = true;
      if (startupGate && appState.route === "/login") leaveBoot();
      bootChecked = true;
    };
    const apply = (status?: any) => {
      if (!alive || applied) return;
      applied = true;
      if (status) {
        setAuthStatus(status);
        const connected =
          status.google_connected || status.spotify_connected || status.apple_music_connected === true;
        if (connected && appState.route === "/login") {
          skipBootOnHome = true;
          navigate("/home");
        }
      }
      settle();
    };
    getAuthStatus()
      .then((status) => apply(status))
      .catch(() => apply());
    // A backend that stays quiet must not hold the loading card forever: reveal LoginView, and
    // still take a late status if one arrives.
    const timer = setTimeout(settle, AUTH_TIMEOUT_MS);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  });

  $effect(() => {
    const handler = async (payload: any) => {
      try {
        if (!payload) return;
        const tutorialActive = tutorialOpen;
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
            authUser: typeof payload.authUser === "number" ? payload.authUser : null,
          });
        } else if (payload.provider === "spotify" && payload.spDc) {
          status = await completeSpotifyLogin(payload.spDc, payload.spKey ?? null);
        } else if (payload.provider === "apple_music" && payload.userToken) {
          status = await completeAppleMusicLogin(
            payload.userToken,
            payload.developerToken ?? null,
          );
        } else {
          return;
        }
        setAuthStatus(status);
        setLoginError("");
        void getLikedTracks()
          .then((ids) => setLikedTrackIds(ids ?? []))
          .catch(() => {});
        if (payload.provider === "apple_music") {
          void syncProviders()
            .then((report) => {
              window.dispatchEvent(new CustomEvent("divine:sync-finished", { detail: report }));
            })
            .catch(() => {});
          await runLoginSplash();
          return;
        }
        if (payload.provider === "spotify" && tutorialActive) {
          void syncProviders()
            .then((report) => {
              window.dispatchEvent(new CustomEvent("divine:sync-finished", { detail: report }));
            })
            .catch(() => {});
          return;
        }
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

  $effect(() => {
    const s = settingsStore.value;
    if (s) applyAudioSettings(s);
  });

  $effect(() => {
    if (settingsStore.value?.auto_sync !== true) return;
    let stopped = false;
    const run = () => {
      if (stopped || !appState.isAuthenticated) return;
      if (!appState.spotifyConnected && !appState.youtubeMusicConnected && !appState.appleMusicConnected)
        return;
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
    untrack(() => {
      void initDownloads();
      loadSettings(true).then((s: any) => {
        if (!alive || !s) return;
        if (s.reduced_motion !== undefined) setReducedMotion(!!s.reduced_motion);
        if (s.show_mini_player !== undefined) setShowMiniPlayer(!!s.show_mini_player);
        if (typeof s.default_volume === "number" && !appState.currentTrack) {
          setVolumeLevel(Math.max(0, Math.min(1, s.default_volume / 100)));
        }
      }).catch(() => {});
    });
    return () => { alive = false; };
  });

  $effect(() => {
    if (tutorialOpen || tutorialSeen) return;
    if (!bootChecked || bootVisible || loginSplash) return;
    if (route === "/login") return;
    const s = settingsStore.value;
    if (!s || s.onboarding_done === true) return;
    if (!appState.googleConnected) return;
    tutorialSeen = true;
    tutorialOpen = true;
  });

  async function finishTutorial(openSettings = false) {
    tutorialOpen = false;
    tutorialSeen = true;
    if (openSettings) navigate("/settings");
    try {
      await saveSetting("onboarding_done", true);
    } catch (e) {
      console.error("Divine: could not save onboarding state", e);
    }
  }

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
    if (appState.route === "/home" && route !== "/login") showBoot();
  }

  function navigate(path: string) {
    setRoute(path);
  }
</script>

<div class="app" class:landscape={isLandscape} data-reduced-motion={reducedMotion ? "on" : undefined}>
  <div class="app-pattern" aria-hidden="true"></div>
  {#if bootVisible}
    <div
      class="app-boot"
      class:app-boot-loaded={bootLoaded}
      class:app-boot-leaving={bootLeaving}
      style={`--boot-x: ${bootOrigin.x}; --boot-y: ${bootOrigin.y};`}
      role="status"
      aria-live="polite"
      aria-label={bootLoaded ? "Loaded" : "Loading your music"}
    >
      <div class="app-boot-backdrop" aria-hidden="true">
        <div class="app-boot-grid"></div>
        <div class="app-boot-glow"></div>
      </div>
      <div class="app-boot-stack">
        <div class="app-boot-wordmark dot-display">Divine</div>
        <div class="app-boot-card-host" bind:this={bootCardEl}>
          <FluidGlassLoadingCard label={bootLoaded ? "Loaded" : "Loading..."} done={bootLoaded} />
        </div>
      </div>
    </div>
  {/if}
  {#if bootChecked}
  <main
    bind:this={contentEl}
    class="content"
    onscroll={onContentScroll}
    class:content-player={route === "/player"}
    class:content-login={route === "/login"}
    class:content-land={isLandscape && route !== "/login" && route !== "/player"}
    class:content-land-bar={dockMode === "bar"}
  >
    {#if homeMounted}
      <div class="home-view-host" class:view-hidden={!homeRoute} inert={!homeRoute}>
        <HomeView bootOverlay={bootVisible || loginSplash} onReady={() => { homeReady = true; }} />
      </div>
    {/if}
    {#if searchMounted}
      <div class="tab-view-host" class:view-hidden={route !== "/search"} inert={route !== "/search"}>
        <SearchView />
      </div>
    {/if}
    {#if libraryMounted}
      <div class="tab-view-host" class:view-hidden={route !== "/library"} inert={route !== "/library"}>
        <LibraryView />
      </div>
    {/if}
    {#if statsMounted}
      <div class="tab-view-host" class:view-hidden={route !== "/stats"} inert={route !== "/stats"}>
        <ListeningStatsView />
      </div>
    {/if}
    {#if settingsMounted}
      <div class="tab-view-host" class:view-hidden={route !== "/settings"} inert={route !== "/settings"}>
        <SettingsView {reducedMotion} onReducedMotionChange={(v: boolean) => { reducedMotion = v; setReducedMotion(v); }} />
      </div>
    {/if}
    {#if route === "/login"}
      <LoginView externalError={loginError} onLogin={() => { navigate("/home"); }} />
    {:else if route !== "/search" && route !== "/library" && route !== "/stats" && route !== "/settings" && route !== "/player"}
      {#if artistName}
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
      {/if}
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
    <GlobalDownloadToast />
    <GlobalVideoNoticeToast />
  {/if}
  {/if}

  <ProviderSignInOverlay />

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

  {#if tutorialOpen}
    <TutorialView {reducedMotion} onFinish={(openSettings) => void finishTutorial(openSettings)} />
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

  :global(html[data-route-fade="out"]) .content {
    opacity: 0;
    transition: opacity 120ms ease;
  }

  :global(html[data-route-fade="in"]) .content {
    animation: route-fade-in 260ms ease both;
  }

  @keyframes route-fade-in {
    from { opacity: 0; }
    to { opacity: 1; }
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

  .tab-view-host {
    height: 100%;
  }

  .view-hidden {
    position: fixed;
    top: 0;
    left: 0;
    right: var(--dock-gutter, 0px);
    visibility: hidden;
    pointer-events: none;
  }

  :global(.view-hidden *) {
    animation-play-state: paused !important;
  }

  :global(.view-hidden [data-glass-carousel-bent] > [data-glass-carousel-glass]) {
    visibility: hidden;
  }

  .app-boot {
    position: fixed;
    inset: 0;
    z-index: 2000;
    display: grid;
    place-items: center;
    padding:
      calc(24px + env(safe-area-inset-top, 0px))
      calc(24px + env(safe-area-inset-right, 0px))
      calc(24px + env(safe-area-inset-bottom, 0px))
      calc(24px + env(safe-area-inset-left, 0px));
    background: var(--bg, #0a0a0a);
    color: var(--text, #f2f2ee);
    overflow: hidden;
    isolation: isolate;
  }

  .app-boot-backdrop {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }

  .app-boot-grid {
    position: absolute;
    inset: 0;
    background-image: radial-gradient(color-mix(in srgb, var(--text, #f2f2ee) 13%, transparent) 1px, transparent 1.3px);
    background-size: 22px 22px;
    mask-image: radial-gradient(ellipse 68% 54% at 50% 50%, #000 12%, transparent 74%);
    -webkit-mask-image: radial-gradient(ellipse 68% 54% at 50% 50%, #000 12%, transparent 74%);
  }

  .app-boot-glow {
    position: absolute;
    left: 50%;
    top: 50%;
    width: min(116vw, 940px);
    aspect-ratio: 1;
    transform: translate(-50%, -54%);
    background: radial-gradient(circle, rgba(255, 69, 58, 0.2), rgba(255, 69, 58, 0.055) 40%, transparent 66%);
    filter: blur(8px);
  }

  .app-boot-stack {
    position: relative;
    z-index: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: clamp(18px, 3vh, 26px);
  }

  .app-boot-wordmark {
    font-size: 22px;
    line-height: 1;
    letter-spacing: 0.04em;
    color: color-mix(in srgb, var(--text, #f2f2ee) 86%, transparent);
  }

  .app-boot-card-host {
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .app-boot-leaving {
    pointer-events: none;
    animation: app-boot-fallback 520ms cubic-bezier(0.16, 1, 0.3, 1) both;
  }

  @keyframes app-boot-fallback {
    to {
      opacity: 0;
      transform: translateY(-10px) scale(1.015);
    }
  }

  :global(.app-boot .home-loading-card) {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    width: min(292px, calc(100vw - 44px));
    padding: 32px 28px 28px;
    color: var(--text, #f2f2ee);
    font-family: "DivineRounded", "Nunito", -apple-system, BlinkMacSystemFont, sans-serif;
  }

  :global(.app-boot .home-loading-card:not([data-glass-ready])) {
    background: linear-gradient(
      160deg,
      color-mix(in srgb, var(--text, #f2f2ee) 12%, transparent),
      color-mix(in srgb, var(--text, #f2f2ee) 4%, transparent) 64%,
      color-mix(in srgb, var(--text, #f2f2ee) 6%, transparent)
    ) !important;
    border: 1px solid color-mix(in srgb, var(--text, #f2f2ee) 14%, transparent) !important;
    box-shadow:
      inset 0 1px 0 color-mix(in srgb, var(--text, #f2f2ee) 18%, transparent),
      0 30px 74px rgba(0, 0, 0, 0.4) !important;
  }

  :global(.app-boot .home-loading-mark) {
    position: relative;
    width: 92px;
    height: 92px;
    display: grid;
    place-items: center;
    margin-bottom: 20px;
  }

  :global(.app-boot .home-loading-mark::before) {
    content: "";
    position: absolute;
    inset: 0;
    border-radius: 50%;
    border: 1px solid color-mix(in srgb, var(--text, #f2f2ee) 9%, transparent);
  }

  :global(.app-boot .home-loading-halo) {
    position: absolute;
    inset: 6%;
    border-radius: 50%;
    background: radial-gradient(circle, rgba(255, 69, 58, 0.34), rgba(255, 69, 58, 0.08) 52%, transparent 72%);
    filter: blur(3px);
    transition: opacity 300ms ease, transform 360ms cubic-bezier(0.16, 1, 0.3, 1);
  }

  :global(.app-boot .home-loading-ring) {
    position: absolute;
    inset: 0;
    border-radius: 50%;
    background: conic-gradient(from 0deg, transparent 0 24%, rgba(255, 69, 58, 0.9) 47%, #ffc4bc 68%, transparent 76%);
    -webkit-mask: radial-gradient(farthest-side, transparent calc(100% - 2.5px), #000 calc(100% - 1.5px));
    mask: radial-gradient(farthest-side, transparent calc(100% - 2.5px), #000 calc(100% - 1.5px));
    animation: app-boot-spin 1.05s linear infinite;
    transition: opacity 220ms ease, transform 340ms cubic-bezier(0.16, 1, 0.3, 1);
  }

  :global(.app-boot .home-loading-orb) {
    position: relative;
    z-index: 1;
    width: 62px;
    height: 62px;
    display: grid;
    place-items: center;
    border-radius: 50%;
    overflow: hidden;
    background:
      radial-gradient(circle at 35% 26%, var(--chrome-fill-stronger, rgba(255, 255, 255, 0.14)), transparent 64%),
      var(--chrome-fill, rgba(255, 255, 255, 0.055));
    box-shadow:
      inset 0 1px 0 var(--chrome-border-strong, rgba(255, 255, 255, 0.14)),
      0 10px 24px rgba(0, 0, 0, 0.3);
    transition: opacity 220ms ease, transform 340ms cubic-bezier(0.16, 1, 0.3, 1);
  }

  :global(.app-boot .home-loading-orb img) {
    display: block;
    width: 118%;
    max-width: none;
    height: auto;
    transform: translateY(6%);
    filter: drop-shadow(0 3px 6px rgba(0, 0, 0, 0.35));
    user-select: none;
    -webkit-user-drag: none;
  }

  :global(.app-boot .home-loading-check) {
    position: absolute;
    inset: 15px;
    z-index: 2;
    border-radius: 50%;
    opacity: 0;
    transform: scale(0.56) rotate(-10deg);
    background: linear-gradient(150deg, #ff7b70, #ff453a 54%, #c9201a);
    box-shadow:
      inset 0 1px 0 rgba(255, 255, 255, 0.4),
      inset 0 -2px 6px rgba(0, 0, 0, 0.2),
      0 12px 28px rgba(255, 69, 58, 0.34);
    transition: opacity 200ms ease, transform 380ms cubic-bezier(0.16, 1, 0.3, 1);
  }

  :global(.app-boot .home-loading-check::after) {
    content: "";
    position: absolute;
    left: 50%;
    top: 46%;
    width: 9px;
    height: 16px;
    border-right: 2.8px solid #fff;
    border-bottom: 2.8px solid #fff;
    transform: translate(-50%, -52%) rotate(45deg);
    border-radius: 1px;
  }

  :global(.app-boot .home-loading-label) {
    font-size: 16px;
    font-weight: 750;
    line-height: 1.1;
    letter-spacing: -0.01em;
    color: color-mix(in srgb, var(--text, #f2f2ee) 90%, transparent);
  }

  :global(.app-boot .home-loading-bar) {
    position: relative;
    width: 128px;
    height: 3px;
    margin-top: 18px;
    border-radius: 999px;
    overflow: hidden;
    background: color-mix(in srgb, var(--text, #f2f2ee) 9%, transparent);
  }

  :global(.app-boot .home-loading-bar i) {
    position: absolute;
    inset: 0 auto 0 0;
    display: block;
    width: 42%;
    border-radius: inherit;
    background: linear-gradient(90deg, #ff453a, #ff8b82);
    animation: app-boot-bar 1.15s cubic-bezier(0.65, 0, 0.35, 1) infinite;
  }

  .app-boot-loaded :global(.home-loading-ring) {
    opacity: 0;
    transform: scale(0.8) rotate(70deg);
    animation-play-state: paused;
  }

  .app-boot-loaded :global(.home-loading-orb) {
    opacity: 0;
    transform: scale(0.64);
  }

  .app-boot-loaded :global(.home-loading-halo) {
    opacity: 0.85;
    transform: scale(1.12);
  }

  .app-boot-loaded :global(.home-loading-check) {
    opacity: 1;
    transform: scale(1) rotate(0deg);
  }

  .app-boot-loaded :global(.home-loading-label) {
    color: var(--text, #f2f2ee);
  }

  .app-boot-loaded :global(.home-loading-bar i) {
    width: 100%;
    animation: none;
    transform: translateX(0);
    background: linear-gradient(90deg, #4fd6a0, #a5f3d0);
    transition: width 320ms cubic-bezier(0.16, 1, 0.3, 1);
  }

  @keyframes app-boot-spin {
    to {
      transform: rotate(360deg);
    }
  }

  @keyframes app-boot-bar {
    from {
      transform: translateX(-105%);
    }
    to {
      transform: translateX(260%);
    }
  }

  @media (max-width: 560px) {
    .app-boot-wordmark {
      font-size: 20px;
    }

    :global(.app-boot .home-loading-card) {
      width: min(276px, calc(100vw - 44px));
      padding: 28px 24px 24px;
    }

    :global(.app-boot .home-loading-mark) {
      width: 84px;
      height: 84px;
      margin-bottom: 17px;
    }

    :global(.app-boot .home-loading-orb) {
      width: 56px;
      height: 56px;
    }

    :global(.app-boot .home-loading-check) {
      inset: 14px;
    }
  }

  @media (max-height: 560px) and (orientation: landscape) {
    .app-boot-stack {
      gap: 12px;
    }

    .app-boot-wordmark {
      font-size: 17px;
    }

    :global(.app-boot .home-loading-card) {
      width: 260px;
      padding: 18px 22px 20px;
    }

    :global(.app-boot .home-loading-mark) {
      width: 64px;
      height: 64px;
      margin-bottom: 10px;
    }

    :global(.app-boot .home-loading-orb) {
      width: 44px;
      height: 44px;
    }

    :global(.app-boot .home-loading-check) {
      inset: 10px;
    }

    :global(.app-boot .home-loading-check::after) {
      width: 7px;
      height: 12px;
      border-width: 0 2.2px 2.2px 0;
    }

    :global(.app-boot .home-loading-bar) {
      margin-top: 12px;
    }
  }

  :global(:root[data-theme-mode="light"]) .app-boot-glow {
    opacity: 0.65;
  }

  :global(:root[data-theme-mode="light"]) .app-boot .home-loading-orb {
    background:
      radial-gradient(circle at 35% 26%, rgba(255, 255, 255, 0.95), rgba(255, 255, 255, 0.6) 64%),
      rgba(255, 255, 255, 0.5);
    box-shadow:
      inset 0 1px 0 rgba(255, 255, 255, 0.95),
      0 10px 24px rgba(24, 24, 38, 0.14);
  }

  @media (prefers-reduced-motion: reduce) {
    .app-boot-stack,
    .app-boot-leaving,
    :global(.app-boot .home-loading-ring),
    :global(.app-boot .home-loading-bar i) {
      animation: none;
    }

    :global(.app-boot .home-loading-bar i) {
      width: 100%;
    }

    :global(.app-boot .home-loading-card),
    :global(.app-boot .home-loading-ring),
    :global(.app-boot .home-loading-orb),
    :global(.app-boot .home-loading-check) {
      transition-duration: 1ms;
    }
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
