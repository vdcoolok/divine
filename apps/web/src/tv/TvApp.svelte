<script lang="ts">
  import { onMount, tick } from "svelte";
  import {
    appState,
    onStateChange,
    setRoute,
    goBack,
    hasRememberedGuest,
    rememberGuest,
    setAuthStatus,
    setAuthenticated,
    setLoginError,
    setLikedTrackIds,
    toggleLikedTrackId,
    setReducedMotion,
    selectQueueIndex,
    setShuffle,
    cycleRepeat,
    nextQueueIndex,
    setRouteChangeHook,
    syncRouteFromHistory,
  } from "../lib/state.ts";
  import {
    getAuthStatus,
    completeGoogleLogin,
    completeSpotifyLogin,
    completeAppleMusicLogin,
    getLikedTracks,
    getLibrary,
    getPlaylists,
    getAlbums,
    getArtists,
    getRecentTracks,
    browse,
    getPlaylistTracksPage,
    getAlbumDetails,
    getArtistDetails,
    searchTracks,
    searchArtists,
    setLiked,
    syncProviders,
    logout,
    startProviderSignIn,
  } from "../lib/api.ts";
  import type {
    AuthStatus,
    DivineTrack,
    DivinePlaylist,
    DivineArtist,
    DivineAlbum,
  } from "../lib/api.ts";
  import {
    initPlayer,
    playNow,
    togglePlayback,
    stopPlaybackNow,
    seekToMs,
    setVolumeLevel,
    applyAudioSettings,
    loadMoreQueue,
  } from "../lib/player.ts";
  import { loadSettings, saveSetting, settingsStore } from "../lib/settings.svelte.ts";
  import { initDownloads } from "../lib/downloads.svelte.ts";
  import { applyTheme } from "../lib/theme.ts";
  import Icon from "../lib/components/Icon.svelte";
  import ArtThumb from "../lib/components/ArtThumb.svelte";
  import TvKeyboard from "./TvKeyboard.svelte";
  import { activeScope, focusDefault, moveFocus, restoreFocus } from "./focus.ts";

  const KEY = {
    UP: 19,
    DOWN: 20,
    LEFT: 21,
    RIGHT: 22,
    CENTER: 23,
    ENTER: 66,
    NUMPAD_ENTER: 160,
    BACK: 4,
    ESCAPE: 111,
    PLAY_PAUSE: 85,
    NEXT: 87,
    PREVIOUS: 88,
    STOP: 86,
    PLAY: 126,
    PAUSE: 127,
    REWIND: 89,
    FAST_FORWARD: 90,
    SEARCH: 84,
  };

  type LibraryTab = "playlists" | "albums" | "artists" | "songs" | "liked";

  function parseRoute(raw: string) {
    const [pathPart, queryPart = ""] = (raw || "/home").split("?");
    const path = pathPart || "/home";
    const params = new URLSearchParams(queryPart);
    let kind: "playlist" | "album" | "artist" | "other" = "other";
    let id = "";
    if (path.startsWith("/playlist/")) {
      kind = "playlist";
      id = decodeURIComponent(path.slice("/playlist/".length));
    } else if (path.startsWith("/album/")) {
      kind = "album";
      id = decodeURIComponent(path.slice("/album/".length));
    } else if (path.startsWith("/artist/")) {
      kind = "artist";
      id = decodeURIComponent(path.slice("/artist/".length));
    }
    return {
      path,
      kind,
      id,
      artist: params.get("artist") || "",
      sourceId: params.get("id") || "",
      key: raw,
    };
  }

  function emptyAuthStatus(): AuthStatus {
    return {
      google_connected: false,
      spotify_connected: false,
      apple_music_connected: false,
      youtube_account_name: null,
      youtube_account_email: null,
      youtube_account_channel_handle: null,
      youtube_account_thumbnail: null,
      spotify_account_name: null,
      spotify_account_thumbnail: null,
      apple_music_account_name: null,
    };
  }

  const tv = $state({
    route: appState.route,
    authenticated: appState.isAuthenticated,
    googleConnected: appState.googleConnected,
    spotifyConnected: appState.spotifyConnected,
    appleMusicConnected: appState.appleMusicConnected,
    youtubeAccountName: appState.youtubeAccountName,
    youtubeAccountEmail: appState.youtubeAccountEmail,
    spotifyAccountName: appState.spotifyAccountName,
    appleMusicAccountName: appState.appleMusicAccountName,
    loginError: appState.loginError,
    reducedMotion: appState.reducedMotion,
    isPlaying: appState.isPlaying,
    currentTrack: appState.currentTrack,
    playbackState: appState.playbackState,
    volume: appState.volume,
    positionMs: appState.positionMs,
    durationMs: appState.durationMs,
    queue: appState.queue,
    queueIndex: appState.queueIndex,
    shuffle: appState.shuffle,
    repeat: appState.repeat,
    likedTrackIds: appState.likedTrackIds,
  });

  function syncFromState() {
    tv.route = appState.route;
    tv.authenticated = appState.isAuthenticated;
    tv.googleConnected = appState.googleConnected;
    tv.spotifyConnected = appState.spotifyConnected;
    tv.appleMusicConnected = appState.appleMusicConnected;
    tv.youtubeAccountName = appState.youtubeAccountName;
    tv.youtubeAccountEmail = appState.youtubeAccountEmail;
    tv.spotifyAccountName = appState.spotifyAccountName;
    tv.appleMusicAccountName = appState.appleMusicAccountName;
    tv.loginError = appState.loginError;
    tv.reducedMotion = appState.reducedMotion;
    tv.isPlaying = appState.isPlaying;
    tv.currentTrack = appState.currentTrack;
    tv.playbackState = appState.playbackState;
    tv.volume = appState.volume;
    tv.positionMs = appState.positionMs;
    tv.durationMs = appState.durationMs;
    tv.queue = appState.queue.slice();
    tv.queueIndex = appState.queueIndex;
    tv.shuffle = appState.shuffle;
    tv.repeat = appState.repeat;
    tv.likedTrackIds = appState.likedTrackIds.slice();
  }

  const routeInfo = $derived(parseRoute(tv.route));
  const topLevel = $derived(
    routeInfo.path === "/home" ||
      routeInfo.path === "/search" ||
      routeInfo.path === "/library" ||
      routeInfo.path === "/settings",
  );

  let authChecked = $state(false);
  let keyboardOpen = $state(false);
  let playerOpen = $state(false);
  let exitOpen = $state(false);
  let toast = $state("");
  let toastTimer: ReturnType<typeof setTimeout> | undefined;
  let loggingIn = $state<"" | "google" | "spotify" | "apple_music">("");
  let syncing = $state(false);
  let keepScreenOn = $state(true);
  let libraryTab = $state<LibraryTab>("playlists");

  let home = $state({
    loading: false,
    loaded: false,
    error: "",
    recents: [] as DivineTrack[],
    playlists: [] as DivinePlaylist[],
    albums: [] as DivineAlbum[],
    artists: [] as DivineArtist[],
    discover: [] as DivineTrack[],
  });

  let library = $state({
    loading: false,
    loaded: false,
    error: "",
    tracks: [] as DivineTrack[],
    playlists: [] as DivinePlaylist[],
    albums: [] as DivineAlbum[],
    artists: [] as DivineArtist[],
  });

  let detail = $state({
    key: "",
    kind: "" as "" | "playlist" | "album" | "artist",
    loading: false,
    error: "",
    title: "",
    subtitle: "",
    description: "",
    thumbnail: null as string | null,
    tracks: [] as DivineTrack[],
    albums: [] as DivineAlbum[],
  });

  let search = $state({
    query: "",
    loading: false,
    error: "",
    tracks: [] as DivineTrack[],
    artists: [] as DivineArtist[],
    submitted: false,
  });
  let searchTimer: ReturnType<typeof setTimeout> | undefined;
  let searchToken = 0;
  let homeToken = 0;
  let libraryToken = 0;
  let detailToken = 0;

  let focusBeforeKeyboard: HTMLElement | null = null;
  let focusBeforePlayer: HTMLElement | null = null;
  let focusBeforeExit: HTMLElement | null = null;
  let lastRouteForFocus = "";
  let detailFocusKey = "";

  function showToast(message: string) {
    toast = message;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toast = "";
    }, 3000);
  }

  function formatTime(ms: number | null | undefined) {
    const total = Math.max(0, Math.floor((ms ?? 0) / 1000));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
    return `${m}:${String(s).padStart(2, "0")}`;
  }

  function greeting() {
    const hour = new Date().getHours();
    if (hour < 5) return "Still up?";
    if (hour < 12) return "Good morning";
    if (hour < 18) return "Good afternoon";
    return "Good evening";
  }

  function accountLabel() {
    if (tv.youtubeAccountName) return tv.youtubeAccountName;
    if (tv.spotifyAccountName) return tv.spotifyAccountName;
    if (tv.appleMusicAccountName) return tv.appleMusicAccountName;
    return "Guest";
  }

  function accountInitial() {
    const label = accountLabel().trim();
    return label ? label.charAt(0).toUpperCase() : "G";
  }

  function isLiked(track: DivineTrack | null | undefined) {
    return !!track && tv.likedTrackIds.includes(track.id);
  }

  function toggleLike(track: DivineTrack | null | undefined) {
    if (!track) return;
    const next = !isLiked(track);
    toggleLikedTrackId(track.id, next);
    setLiked(track.id, next).catch(() => toggleLikedTrackId(track.id, !next));
  }

  function progressPercent() {
    if (!tv.durationMs || tv.durationMs <= 0) return 0;
    return Math.max(0, Math.min(100, (tv.positionMs / tv.durationMs) * 100));
  }

  function repeatLabel() {
    if (tv.repeat === "one") return "Repeat one";
    if (tv.repeat === "all") return "Repeat all";
    return "Repeat off";
  }

  function navigate(path: string) {
    setRoute(path);
  }

  function goHome() {
    setRoute("/home");
  }

  function openPlaylist(playlist: DivinePlaylist) {
    setRoute(`/playlist/${encodeURIComponent(playlist.id)}`);
  }

  function openAlbumItem(album: DivineAlbum) {
    const params = new URLSearchParams();
    if (album.artist) params.set("artist", album.artist);
    if (album.id) params.set("id", album.id);
    const qs = params.toString();
    setRoute(`/album/${encodeURIComponent(album.title)}${qs ? `?${qs}` : ""}`);
  }

  function openArtistItem(artist: DivineArtist) {
    setRoute(`/artist/${encodeURIComponent(artist.name)}${artist.id ? `?id=${encodeURIComponent(artist.id)}` : ""}`);
  }

  function playTrack(track: DivineTrack, list?: DivineTrack[], index?: number) {
    const queue = list && list.length ? list.slice() : [track];
    const start = typeof index === "number" && index >= 0 ? index : Math.max(0, queue.findIndex((t) => t.id === track.id));
    playNow(track, queue, start).catch(() => showToast("Couldn't start that track"));
  }

  function playAll(tracks: DivineTrack[]) {
    if (!tracks.length) return;
    if (tv.shuffle) setShuffle(false);
    playNow(tracks[0], tracks.slice(), 0).catch(() => showToast("Couldn't start playback"));
  }

  function shufflePlay(tracks: DivineTrack[]) {
    if (!tracks.length) return;
    setShuffle(true);
    const index = Math.floor(Math.random() * tracks.length);
    playNow(tracks[index], tracks.slice(), index).catch(() => showToast("Couldn't start playback"));
  }

  function togglePlay() {
    if (!tv.currentTrack) {
      if (tv.queue.length > 0) {
        playTrack(tv.queue[tv.queueIndex >= 0 ? tv.queueIndex : 0], tv.queue.slice(), tv.queueIndex >= 0 ? tv.queueIndex : 0);
      } else {
        showToast("Nothing playing yet — pick a track first");
      }
      return;
    }
    if (tv.playbackState === "stopped" && !tv.isPlaying) {
      playTrack(tv.currentTrack, tv.queue.length ? tv.queue.slice() : [tv.currentTrack], tv.queueIndex >= 0 ? tv.queueIndex : 0);
      return;
    }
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

  function seekRelative(deltaMs: number) {
    if (!tv.currentTrack) return;
    const duration = tv.durationMs || tv.currentTrack.duration_ms || 0;
    const next = Math.max(0, Math.min(duration > 0 ? duration : tv.positionMs + deltaMs, tv.positionMs + deltaMs));
    seekToMs(next);
  }

  function changeVolume(delta: number) {
    const next = Math.max(0, Math.min(1, tv.volume + delta));
    setVolumeLevel(next);
  }

  async function toggleLikeCurrent() {
    const track = tv.currentTrack;
    if (track) toggleLike(track);
  }

  async function openKeyboard() {
    focusBeforeKeyboard = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    keyboardOpen = true;
    await tick();
    focusDefault();
  }

  async function closeKeyboard() {
    keyboardOpen = false;
    await tick();
    if (!restoreFocus(focusBeforeKeyboard)) focusDefault();
  }

  async function openPlayer() {
    if (!tv.currentTrack) return;
    focusBeforePlayer = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    playerOpen = true;
    await tick();
    focusDefault();
  }

  async function closePlayer() {
    playerOpen = false;
    await tick();
    if (!restoreFocus(focusBeforePlayer)) focusDefault();
  }

  async function openExitConfirm() {
    focusBeforeExit = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    exitOpen = true;
    await tick();
    focusDefault();
  }

  async function closeExitConfirm() {
    exitOpen = false;
    await tick();
    if (!restoreFocus(focusBeforeExit)) focusDefault();
  }

  function confirmExit() {
    exitOpen = false;
    const native = (window as any).DivineNative;
    if (typeof native?.exitApp === "function") {
      try {
        native.exitApp();
        return;
      } catch {}
    }
    showToast("Exit is available in the Android TV app");
  }

  function handleKeyboardChar(char: string) {
    search.query += char;
    scheduleSearch();
  }

  function handleKeyboardBackspace() {
    search.query = search.query.slice(0, -1);
    scheduleSearch();
  }

  function handleKeyboardClear() {
    search.query = "";
    search.submitted = false;
    search.tracks = [];
    search.artists = [];
    search.error = "";
    scheduleSearch();
  }

  function scheduleSearch() {
    if (searchTimer) clearTimeout(searchTimer);
    if (!search.query.trim()) {
      search.submitted = false;
      search.tracks = [];
      search.artists = [];
      search.error = "";
      search.loading = false;
      return;
    }
    searchTimer = setTimeout(() => {
      void runSearch();
    }, 420);
  }

  async function runSearch() {
    const query = search.query.trim();
    if (searchTimer) clearTimeout(searchTimer);
    if (!query) {
      search.submitted = false;
      search.tracks = [];
      search.artists = [];
      return;
    }
    const token = ++searchToken;
    search.loading = true;
    search.error = "";
    search.submitted = true;
    try {
      const [tracks, artists] = await Promise.all([
        searchTracks(query, 40).catch(() => [] as DivineTrack[]),
        searchArtists(query, 12).catch(() => [] as DivineArtist[]),
      ]);
      if (token !== searchToken) return;
      search.tracks = tracks ?? [];
      search.artists = artists ?? [];
    } catch (error: any) {
      if (token !== searchToken) return;
      search.error = typeof error === "string" ? error : error?.message ?? "Search failed";
    } finally {
      if (token === searchToken) search.loading = false;
    }
  }

  async function submitKeyboardSearch() {
    await runSearch();
    await closeKeyboard();
  }

  async function startLogin(provider: "google" | "spotify" | "apple_music") {
    if (loggingIn) return;
    setLoginError("");
    loggingIn = provider;
    const native = (window as any).DivineNative;
    try {
      if (provider === "google" && typeof native?.loginGoogle === "function") {
        native.loginGoogle();
        loggingIn = "";
        return;
      }
      if (provider === "spotify" && typeof native?.loginSpotify === "function") {
        native.loginSpotify();
        loggingIn = "";
        return;
      }
      if (provider === "apple_music" && typeof native?.loginAppleMusic === "function") {
        native.loginAppleMusic();
        loggingIn = "";
        return;
      }
      if (typeof (window as any).__TAURI_INTERNALS__ !== "object") {
        throw new Error("Sign-in requires the Divine app.");
      }
      await startProviderSignIn(provider);
    } catch (error: any) {
      const message = typeof error === "string" ? error : error?.message ?? "Could not open sign-in";
      setLoginError(message);
      showToast(message);
    } finally {
      loggingIn = "";
    }
  }

  function continueAsGuest() {
    setLoginError("");
    rememberGuest(true);
    setRoute("/home");
  }

  async function refreshLikes() {
    try {
      const ids = await getLikedTracks();
      setLikedTrackIds(ids ?? []);
    } catch {}
  }

  async function loadHome(force = false) {
    if (home.loading) return;
    if (home.loaded && !force) return;
    const token = ++homeToken;
    home.loading = true;
    home.error = "";
    try {
      const results = await Promise.allSettled([
        getRecentTracks(),
        getPlaylists(),
        getAlbums(),
        getArtists(),
        browse(),
      ]);
      if (token !== homeToken) return;
      const recents = results[0].status === "fulfilled" ? results[0].value ?? [] : [];
      home.recents = recents.length ? recents : appState.recentTracks.slice(0, 12);
      home.playlists = results[1].status === "fulfilled" ? results[1].value ?? [] : [];
      home.albums = results[2].status === "fulfilled" ? results[2].value ?? [] : [];
      home.artists = results[3].status === "fulfilled" ? results[3].value ?? [] : [];
      home.discover = results[4].status === "fulfilled" ? results[4].value ?? [] : [];
      const allFailed = results.every((r) => r.status === "rejected");
      home.error = allFailed ? "Couldn't reach your library." : "";
      home.loaded = true;
    } catch (error: any) {
      if (token !== homeToken) return;
      home.error = typeof error === "string" ? error : error?.message ?? "Couldn't load home";
    } finally {
      if (token === homeToken) home.loading = false;
    }
  }

  async function loadLibrary(force = false) {
    if (library.loading) return;
    if (library.loaded && !force) return;
    const token = ++libraryToken;
    library.loading = true;
    library.error = "";
    try {
      const results = await Promise.allSettled([
        getPlaylists(),
        getAlbums(),
        getArtists(),
        getLibrary(),
      ]);
      if (token !== libraryToken) return;
      library.playlists = results[0].status === "fulfilled" ? results[0].value ?? [] : [];
      library.albums = results[1].status === "fulfilled" ? results[1].value ?? [] : [];
      library.artists = results[2].status === "fulfilled" ? results[2].value ?? [] : [];
      library.tracks = results[3].status === "fulfilled" ? results[3].value ?? [] : [];
      const allFailed = results.every((r) => r.status === "rejected");
      library.error = allFailed ? "Couldn't load your library." : "";
      library.loaded = true;
    } catch (error: any) {
      if (token !== libraryToken) return;
      library.error = typeof error === "string" ? error : error?.message ?? "Couldn't load your library";
    } finally {
      if (token === libraryToken) library.loading = false;
    }
  }

  async function loadDetail(info: ReturnType<typeof parseRoute>) {
    const token = ++detailToken;
    detail.key = info.key;
    detail.kind = info.kind === "other" ? "" : info.kind;
    detail.loading = true;
    detail.error = "";
    detail.title = "";
    detail.subtitle = "";
    detail.description = "";
    detail.thumbnail = null;
    detail.tracks = [];
    detail.albums = [];
    try {
      if (info.kind === "playlist") {
        const page = await getPlaylistTracksPage(info.id, 0, 300);
        if (token !== detailToken) return;
        const playlist = page.playlist;
        detail.title = playlist?.name ?? "Playlist";
        detail.subtitle = `${playlist?.track_count ?? page.total ?? page.tracks.length} songs`;
        detail.description = playlist?.description ?? "";
        detail.thumbnail = playlist?.thumbnail ?? null;
        detail.tracks = page.tracks ?? [];
      } else if (info.kind === "album") {
        const result = await getAlbumDetails(info.id, info.artist || null, info.sourceId || null);
        if (token !== detailToken) return;
        detail.title = result.album?.title ?? info.id;
        detail.subtitle = `${result.album?.artist ?? info.artist}${result.album?.year ? ` · ${result.album.year}` : ""}`;
        detail.description = result.description ?? "";
        detail.thumbnail = result.album?.thumbnail ?? null;
        detail.tracks = result.tracks ?? [];
      } else if (info.kind === "artist") {
        const result = await getArtistDetails(info.id, info.sourceId || null);
        if (token !== detailToken) return;
        detail.title = result.artist?.name ?? info.id;
        detail.subtitle = result.genres?.length ? result.genres.join(" · ") : "Artist";
        detail.description = result.bio ?? "";
        detail.thumbnail = result.artist?.thumbnail ?? null;
        detail.tracks = result.tracks ?? [];
        detail.albums = result.albums ?? [];
      }
    } catch (error: any) {
      if (token !== detailToken) return;
      detail.error = typeof error === "string" ? error : error?.message ?? "Couldn't load this page";
    } finally {
      if (token === detailToken) detail.loading = false;
    }
  }

  async function setThemeMode(mode: "system" | "dark" | "light") {
    try {
      await saveSetting("theme_mode", mode);
      if (settingsStore.value) applyTheme(settingsStore.value);
    } catch {
      showToast("Couldn't save theme mode");
    }
  }

  async function toggleReducedMotion() {
    const next = !tv.reducedMotion;
    setReducedMotion(next);
    try {
      await saveSetting("reduced_motion", next);
    } catch {
      setReducedMotion(!next);
      showToast("Couldn't save setting");
    }
  }

  function toggleKeepScreenOn() {
    keepScreenOn = !keepScreenOn;
    try {
      (window as any).DivineNative?.setKeepScreenOn?.(keepScreenOn);
    } catch {}
  }

  async function syncNow() {
    if (syncing) return;
    syncing = true;
    try {
      const report = await syncProviders();
      window.dispatchEvent(new CustomEvent("divine:sync-finished", { detail: report }));
      await refreshLikes();
      const total = (report.spotify_tracks ?? 0) + (report.youtube_music_tracks ?? 0) + (report.apple_music_tracks ?? 0);
      showToast(report.success ? `Sync complete — ${total} tracks` : "Sync finished with a warning");
    } catch {
      showToast("Couldn't sync right now");
    } finally {
      syncing = false;
    }
  }

  async function signOut() {
    stopPlaybackNow();
    try {
      const status = await logout();
      setAuthStatus(status ?? emptyAuthStatus());
    } catch {
      setAuthStatus(emptyAuthStatus());
    }
    setAuthenticated(false);
    rememberGuest(false);
    try {
      (window as any).DivineNative?.logout?.();
    } catch {}
    home.loaded = false;
    library.loaded = false;
    setRoute("/login", { replace: true });
  }

  function requestBack() {
    if (keyboardOpen) {
      void closeKeyboard();
      return;
    }
    if (playerOpen) {
      void closePlayer();
      return;
    }
    if (exitOpen) {
      void closeExitConfirm();
      return;
    }
    if (routeInfo.path === "/login") {
      void openExitConfirm();
      return;
    }
    if (routeInfo.kind !== "other") {
      goBack("/library");
      return;
    }
    if (routeInfo.path !== "/home") {
      setRoute("/home");
      return;
    }
    void openExitConfirm();
  }

  function activateFocused() {
    const scope = activeScope();
    const active = document.activeElement;
    if (!(active instanceof HTMLElement) || active === document.body || !scope.contains(active)) {
      focusDefault();
      return;
    }
    active.click();
  }

  function handleKeyCode(code: number, repeat = false) {
    if (repeat && code !== KEY.UP && code !== KEY.DOWN && code !== KEY.LEFT && code !== KEY.RIGHT) return;
    if (code === KEY.BACK || code === KEY.ESCAPE) {
      requestBack();
      return;
    }
    if (code === KEY.UP) {
      moveFocus("up");
      return;
    }
    if (code === KEY.DOWN) {
      moveFocus("down");
      return;
    }
    if (code === KEY.LEFT) {
      moveFocus("left");
      return;
    }
    if (code === KEY.RIGHT) {
      moveFocus("right");
      return;
    }
    if (code === KEY.CENTER || code === KEY.ENTER || code === KEY.NUMPAD_ENTER) {
      activateFocused();
      return;
    }
    if (code === KEY.SEARCH) {
      if (routeInfo.path !== "/search") setRoute("/search");
      void openKeyboard();
      return;
    }
    if (code === KEY.PLAY_PAUSE) {
      togglePlay();
      return;
    }
    if (code === KEY.PLAY) {
      if (tv.currentTrack && !tv.isPlaying) togglePlay();
      return;
    }
    if (code === KEY.PAUSE) {
      if (tv.currentTrack && tv.isPlaying) togglePlay();
      return;
    }
    if (code === KEY.NEXT) {
      skipQueue(1);
      return;
    }
    if (code === KEY.PREVIOUS) {
      skipQueue(-1);
      return;
    }
    if (code === KEY.STOP) {
      stopPlaybackNow();
      return;
    }
    if (code === KEY.REWIND) {
      seekRelative(-15000);
      return;
    }
    if (code === KEY.FAST_FORWARD) {
      seekRelative(15000);
      return;
    }
  }

  function browserKeyToAndroid(event: KeyboardEvent): number | null {
    switch (event.key) {
      case "ArrowUp":
        return KEY.UP;
      case "ArrowDown":
        return KEY.DOWN;
      case "ArrowLeft":
        return KEY.LEFT;
      case "ArrowRight":
        return KEY.RIGHT;
      case "Enter":
        return event.code === "NumpadEnter" ? KEY.NUMPAD_ENTER : KEY.ENTER;
      case "Escape":
      case "Backspace":
        return KEY.BACK;
      case "MediaPlayPause":
        return KEY.PLAY_PAUSE;
      case "MediaTrackNext":
        return KEY.NEXT;
      case "MediaTrackPrevious":
        return KEY.PREVIOUS;
      case "MediaStop":
        return KEY.STOP;
      default:
        return null;
    }
  }

  function onWindowKeydown(event: KeyboardEvent) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === "Backspace" && keyboardOpen) {
      event.preventDefault();
      event.stopPropagation();
      handleKeyboardBackspace();
      return;
    }
    const code = browserKeyToAndroid(event);
    if (code === null) return;
    event.preventDefault();
    event.stopPropagation();
    handleKeyCode(code, event.repeat);
  }

  function onNativeTvKey(code: number, action: string, repeatCount: number) {
    if (action !== "down") return;
    handleKeyCode(Number(code), Number(repeatCount) > 0);
  }

  function onPopState() {
    const raw = (window.location.pathname || "").replace(/\/+$/, "");
    const isRoot = raw === "" || raw === "/index.html";
    const fallback = appState.isAuthenticated || hasRememberedGuest() ? "/home" : "/login";
    syncRouteFromHistory(isRoot ? fallback : raw);
  }

  $effect(() => {
    const s = settingsStore.value;
    if (s) applyTheme(s);
  });

  $effect(() => {
    const s = settingsStore.value;
    if (s) applyAudioSettings(s);
  });

  $effect(() => {
    const s = settingsStore.value;
    if (!s) return;
    if (s.reduced_motion !== undefined) setReducedMotion(!!s.reduced_motion);
  });

  $effect(() => {
    if (authChecked && !tv.authenticated && !hasRememberedGuest() && tv.route !== "/login") {
      setRoute("/login", { replace: true });
    }
  });

  $effect(() => {
    const raw = tv.route;
    if (raw === lastRouteForFocus) return;
    lastRouteForFocus = raw;
    const info = parseRoute(raw);
    if (info.kind === "playlist" || info.kind === "album" || info.kind === "artist") return;
    void tick().then(() => {
      const active = document.activeElement;
      const scope = activeScope();
      const stillValid =
        active instanceof HTMLElement &&
        active !== document.body &&
        active.isConnected &&
        scope.contains(active) &&
        !!active.closest(".tv-main") &&
        !active.closest("[inert]");
      if (!stillValid) focusDefault();
    });
  });

  $effect(() => {
    const raw = tv.route;
    const info = parseRoute(raw);
    if (info.kind !== "playlist" && info.kind !== "album" && info.kind !== "artist") {
      detailFocusKey = "";
      return;
    }
    if (detail.key !== raw || detail.loading) return;
    if (detailFocusKey === raw) return;
    detailFocusKey = raw;
    void tick().then(() => {
      const active = document.activeElement;
      if (
        active instanceof HTMLElement &&
        active !== document.body &&
        active.isConnected &&
        active.closest(".tv-detail") &&
        !active.closest("[inert]")
      ) {
        return;
      }
      focusDefault();
    });
  });

  $effect(() => {
    const raw = tv.route;
    const info = parseRoute(raw);
    if (!authChecked) return;
    if (raw === "/login") return;
    if (info.path === "/home") void loadHome();
    else if (info.path === "/library") void loadLibrary();
    else if (info.kind === "playlist" || info.kind === "album" || info.kind === "artist") {
      if (detail.key !== raw) void loadDetail(info);
    }
  });

  onMount(() => {
    syncFromState();
    const offState = onStateChange(syncFromState);
    initPlayer();
    void initDownloads();
    void loadSettings(true)
      .then((s) => {
        if (!s) return;
        if (s.reduced_motion !== undefined) setReducedMotion(!!s.reduced_motion);
        if (typeof s.default_volume === "number" && !appState.currentTrack) {
          setVolumeLevel(Math.max(0, Math.min(1, s.default_volume / 100)));
        }
      })
      .catch(() => {});

    try {
      (window as any).DivineNative?.setImmersive?.(true);
      (window as any).DivineNative?.setKeepScreenOn?.(true);
    } catch {}

    let alive = true;
    let settled = false;
    const settle = () => {
      if (!alive || settled) return;
      settled = true;
      authChecked = true;
      void tick().then(() => focusDefault());
    };
    getAuthStatus()
      .then((status) => {
        if (!alive) return;
        setAuthStatus(status);
        if (
          appState.route === "/login" &&
          (status.google_connected || status.spotify_connected || status.apple_music_connected === true)
        ) {
          setRoute("/home", { replace: true });
        }
        settle();
      })
      .catch(() => settle());
    const authTimer = setTimeout(settle, 3500);

    void refreshLikes();
    const onSyncFinished = () => void refreshLikes();
    window.addEventListener("divine:sync-finished", onSyncFinished);
    window.addEventListener("divine:likes-changed", onSyncFinished);

    const authHandler = async (payload: any) => {
      try {
        if (!payload) return;
        let status: AuthStatus;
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
          status = await completeAppleMusicLogin(payload.userToken, payload.developerToken ?? null);
        } else {
          return;
        }
        setAuthStatus(status);
        setLoginError("");
        void refreshLikes();
        if (payload.provider === "apple_music" || payload.provider === "spotify") {
          void syncProviders()
            .then((report) => window.dispatchEvent(new CustomEvent("divine:sync-finished", { detail: report })))
            .catch(() => {});
        }
        setRoute("/home");
      } catch (error: any) {
        const message = typeof error === "string" ? error : error?.message ?? "Sign-in failed. Please try again.";
        setLoginError(message);
      } finally {
        try {
          (window as any).DivineNative?.finishLogin?.();
        } catch {}
      }
    };
    (window as any).__divineAuth = authHandler;
    (window as any).__divineTvKey = onNativeTvKey;
    window.addEventListener("keydown", onWindowKeydown, true);
    window.addEventListener("popstate", onPopState);

    return () => {
      alive = false;
      clearTimeout(authTimer);
      offState();
      window.removeEventListener("divine:sync-finished", onSyncFinished);
      window.removeEventListener("divine:likes-changed", onSyncFinished);
      window.removeEventListener("keydown", onWindowKeydown, true);
      window.removeEventListener("popstate", onPopState);
      if (toastTimer) clearTimeout(toastTimer);
      if (searchTimer) clearTimeout(searchTimer);
      if ((window as any).__divineAuth === authHandler) delete (window as any).__divineAuth;
      if ((window as any).__divineTvKey === onNativeTvKey) delete (window as any).__divineTvKey;
      setRouteChangeHook(null);
    };
  });

  const navItems = [
    { path: "/home", label: "Home", icon: "home" },
    { path: "/search", label: "Search", icon: "search" },
    { path: "/library", label: "Library", icon: "library" },
    { path: "/settings", label: "Settings", icon: "settings" },
  ];

  const libraryTabs: { id: LibraryTab; label: string; icon: string }[] = [
    { id: "playlists", label: "Playlists", icon: "list" },
    { id: "albums", label: "Albums", icon: "albums" },
    { id: "artists", label: "Artists", icon: "user" },
    { id: "songs", label: "Songs", icon: "music" },
    { id: "liked", label: "Liked", icon: "heart" },
  ];

  const likedLibraryTracks = $derived.by(() => {
    const ids = new Set(tv.likedTrackIds);
    return library.tracks.filter((track) => ids.has(track.id));
  });

  const themeMode = $derived.by(() => {
    const value = settingsStore.value?.theme_mode;
    return value === "light" || value === "system" ? value : "dark";
  });
</script>

<svelte:head>
  <title>Divine TV</title>
</svelte:head>

{#snippet trackList(tracks: DivineTrack[], emptyTitle = "No tracks here yet", emptyText = "Try searching for something else.")}
  {#if tracks.length === 0}
    <div class="tv-empty">
      <div class="tv-empty-icon"><Icon name="music" size={38} /></div>
      <h3>{emptyTitle}</h3>
      <p>{emptyText}</p>
    </div>
  {:else}
    <div class="tv-track-list">
      {#each tracks as track, i (track.id + ":" + i)}
        <button
          type="button"
          class="tv-track tv-focusable"
          onclick={() => playTrack(track, tracks, i)}
          aria-label={`Play ${track.title} by ${track.artist}`}
        >
          <span class="tv-track-index">{i + 1}</span>
          <span class="tv-track-art">
            <ArtThumb src={track.thumbnail} size={22} />
          </span>
          <span class="tv-track-main">
            <span class="tv-track-title">{track.title}</span>
            <span class="tv-track-meta">{track.artist}{track.album ? ` · ${track.album}` : ""}</span>
          </span>
          {#if isLiked(track)}
            <span class="tv-track-liked" aria-label="Liked"><Icon name="heart" size={19} filled /></span>
          {/if}
          <span class="tv-track-dur">{formatTime(track.duration_ms)}</span>
        </button>
      {/each}
    </div>
  {/if}
{/snippet}

{#snippet playlistCard(playlist: DivinePlaylist)}
  <button type="button" class="tv-card tv-focusable" onclick={() => openPlaylist(playlist)}>
    <span class="tv-card-art">
      <ArtThumb src={playlist.thumbnail} size={42} />
      <span class="tv-card-play" aria-hidden="true"><Icon name="play" size={22} /></span>
    </span>
    <span class="tv-card-title">{playlist.name}</span>
    <span class="tv-card-meta">{playlist.track_count} {playlist.track_count === 1 ? "song" : "songs"}</span>
  </button>
{/snippet}

{#snippet albumCard(album: DivineAlbum)}
  <button type="button" class="tv-card tv-focusable" onclick={() => openAlbumItem(album)}>
    <span class="tv-card-art">
      <ArtThumb src={album.thumbnail} size={42} />
      <span class="tv-card-play" aria-hidden="true"><Icon name="play" size={22} /></span>
    </span>
    <span class="tv-card-title">{album.title}</span>
    <span class="tv-card-meta">{album.artist}{album.year ? ` · ${album.year}` : ""}</span>
  </button>
{/snippet}

{#snippet artistCard(artist: DivineArtist)}
  <button type="button" class="tv-card tv-card-artist tv-focusable" onclick={() => openArtistItem(artist)}>
    <span class="tv-card-art tv-card-art-round">
      <ArtThumb src={artist.thumbnail} size={42} />
    </span>
    <span class="tv-card-title">{artist.name}</span>
    <span class="tv-card-meta">Artist</span>
  </button>
{/snippet}

{#snippet trackCard(track: DivineTrack)}
  <button type="button" class="tv-card tv-card-track tv-focusable" onclick={() => playTrack(track, [track], 0)}>
    <span class="tv-card-art">
      <ArtThumb src={track.thumbnail} size={42} />
      <span class="tv-card-play" aria-hidden="true"><Icon name="play" size={22} /></span>
    </span>
    <span class="tv-card-title">{track.title}</span>
    <span class="tv-card-meta">{track.artist}</span>
  </button>
{/snippet}

<div id="tv-root" class="tv-shell" class:tv-reduced={tv.reducedMotion}>
  {#if !authChecked}
    <div class="tv-boot" role="status" aria-live="polite">
      <div class="tv-boot-glow" aria-hidden="true"></div>
      <div class="tv-boot-mark"><img src="/cherub.png" alt="" draggable="false" /></div>
      <div class="tv-boot-word">Divine</div>
      <p>Loading your music...</p>
      <span class="tv-boot-bar" aria-hidden="true"><i></i></span>
    </div>
  {:else if routeInfo.path === "/login"}
    <section class="tv-login" aria-label="Sign in to Divine">
      <div class="tv-login-bg" aria-hidden="true">
        <div class="tv-login-glow"></div>
        <div class="tv-login-grid"></div>
      </div>
      <div class="tv-login-content">
        <div class="tv-login-brand">
          <span class="tv-login-mark"><img src="/cherub.png" alt="" draggable="false" /></span>
          <span class="tv-login-word">Divine</span>
          <span class="tv-tv-badge">TV</span>
        </div>
        <p class="tv-login-tagline">Your music, made for the biggest screen in the house.</p>
        <div class="tv-login-actions">
          <button
            type="button"
            class="tv-login-btn tv-login-primary tv-focusable"
            data-tv-default
            disabled={loggingIn !== ""}
            onclick={() => startLogin("google")}
          >
            <span class="tv-login-btn-icon"><Icon name="google" size={26} /></span>
            <span class="tv-login-btn-text">
              <span>Continue with Google</span>
              <small>YouTube Music, liked songs and playlists</small>
            </span>
            <Icon name="chevron-right" size={24} />
          </button>
          <button
            type="button"
            class="tv-login-btn tv-focusable"
            disabled={loggingIn !== ""}
            onclick={() => startLogin("spotify")}
          >
            <span class="tv-login-btn-icon"><Icon name="spotify" size={26} /></span>
            <span class="tv-login-btn-text"><span>Continue with Spotify</span></span>
            <Icon name="chevron-right" size={24} />
          </button>
          <button
            type="button"
            class="tv-login-btn tv-focusable"
            disabled={loggingIn !== ""}
            onclick={() => startLogin("apple_music")}
          >
            <span class="tv-login-btn-icon"><Icon name="music" size={26} /></span>
            <span class="tv-login-btn-text"><span>Continue with Apple Music</span></span>
            <Icon name="chevron-right" size={24} />
          </button>
          <button type="button" class="tv-login-btn tv-login-guest tv-focusable" onclick={continueAsGuest}>
            <span class="tv-login-btn-icon"><Icon name="user" size={26} /></span>
            <span class="tv-login-btn-text">
              <span>Continue as guest</span>
              <small>Browse and play without signing in</small>
            </span>
            <Icon name="chevron-right" size={24} />
          </button>
        </div>
        {#if tv.loginError}
          <p class="tv-login-error" role="alert">{tv.loginError}</p>
        {/if}
        <p class="tv-login-hint">D-pad to move · OK to choose . Supported: YouTube Music, Spotify, Apple Music and local files</p>
      </div>
    </section>
  {:else}
    <header class="tv-topbar">
      <div class="tv-brand" aria-label="Divine">
        <span class="tv-brand-mark"><img src="/cherub.png" alt="" draggable="false" /></span>
        <span class="tv-brand-word">Divine</span>
      </div>
      <nav class="tv-nav" aria-label="Main">
        {#each navItems as item}
          <button
            type="button"
            class="tv-nav-item tv-focusable"
            class:active={routeInfo.path === item.path}
            data-tv-default={topLevel && routeInfo.path === item.path ? "" : undefined}
            onclick={() => navigate(item.path)}
          >
            <Icon name={item.icon} size={24} />
            <span>{item.label}</span>
          </button>
        {/each}
      </nav>
      <div class="tv-topbar-right">
        <span class="tv-account">{accountLabel()}</span>
        <span class="tv-account-avatar" aria-hidden="true">{accountInitial()}</span>
      </div>
    </header>

    <main class="tv-main" tabindex="-1">
      {#if routeInfo.path === "/home"}
        <section class="tv-page tv-home">
          <div class="tv-hero">
            <div>
              <p class="tv-eyebrow">Divine on the big screen</p>
              <h1>{greeting()}, {accountLabel()}.</h1>
              <p class="tv-hero-sub">Pick up where you left off, or find something new.</p>
            </div>
            <div class="tv-remote-hint" aria-hidden="true">
              <span><kbd>◀</kbd><kbd>▲</kbd><kbd>▼</kbd><kbd>▶</kbd></span>
              <span>Move</span>
              <kbd>OK</kbd>
              <span>Select</span>
              <kbd>Back</kbd>
              <span>Return</span>
            </div>
          </div>

          {#if home.loading && !home.loaded}
            <div class="tv-loading" role="status">
              <span class="tv-spinner" aria-hidden="true"></span>
              <p>Gathering your music...</p>
            </div>
          {:else if home.error && !home.loaded}
            <div class="tv-empty">
              <div class="tv-empty-icon"><Icon name="wifi-off" size={38} /></div>
              <h3>{home.error}</h3>
              <p>Check your connection and try again.</p>
              <button type="button" class="tv-btn tv-btn-primary tv-focusable" onclick={() => loadHome(true)}>Try again</button>
            </div>
          {:else if !home.loaded}
            <div class="tv-loading" role="status"><p>Preparing your music...</p></div>
          {:else}
            {@const hasAny = home.recents.length || home.playlists.length || home.albums.length || home.artists.length || home.discover.length}
            {#if !hasAny}
              <div class="tv-empty">
                <div class="tv-empty-icon"><Icon name="music" size={38} /></div>
                <h3>Nothing in your library yet</h3>
                <p>Head to Search to play something for the first time, or connect an account to see your playlists.</p>
                <div class="tv-empty-actions">
                  <button type="button" class="tv-btn tv-btn-primary tv-focusable" onclick={() => navigate("/search")}>Search music</button>
                  <button type="button" class="tv-btn tv-focusable" onclick={() => loadHome(true)}>Refresh</button>
                </div>
              </div>
            {/if}

            {#if home.recents.length}
              <section class="tv-rail" aria-label="Jump back in">
                <div class="tv-rail-head">
                  <h2>Jump back in</h2>
                  <span>Recently played</span>
                </div>
                <div class="tv-rail-track">
                  {#each home.recents as track, i (track.id + ":recent:" + i)}
                    {@render trackCard(track)}
                  {/each}
                </div>
              </section>
            {/if}

            {#if home.playlists.length}
              <section class="tv-rail" aria-label="Your playlists">
                <div class="tv-rail-head">
                  <h2>Your playlists</h2>
                  <span>Pick a mix</span>
                </div>
                <div class="tv-rail-track">
                  {#each home.playlists as playlist, i (playlist.id + ":home:" + i)}
                    {@render playlistCard(playlist)}
                  {/each}
                </div>
              </section>
            {/if}

            {#if home.albums.length}
              <section class="tv-rail" aria-label="Albums">
                <div class="tv-rail-head">
                  <h2>Albums for you</h2>
                  <span>Full records</span>
                </div>
                <div class="tv-rail-track">
                  {#each home.albums as album, i (album.id + ":album:" + i)}
                    {@render albumCard(album)}
                  {/each}
                </div>
              </section>
            {/if}

            {#if home.artists.length}
              <section class="tv-rail" aria-label="Artists">
                <div class="tv-rail-head">
                  <h2>Artists you love</h2>
                  <span>Dive into a discography</span>
                </div>
                <div class="tv-rail-track">
                  {#each home.artists as artist, i (artist.id + ":artist:" + i)}
                    {@render artistCard(artist)}
                  {/each}
                </div>
              </section>
            {/if}

            {#if home.discover.length}
              <section class="tv-rail" aria-label="Made for you">
                <div class="tv-rail-head">
                  <h2>Made for you</h2>
                  <span>Songs to try tonight</span>
                </div>
                <div class="tv-rail-track">
                  {#each home.discover as track, i (track.id + ":discover:" + i)}
                    {@render trackCard(track)}
                  {/each}
                </div>
              </section>
            {/if}

            {#if home.error}
              <div class="tv-inline-error">
                <span>{home.error}</span>
                <button type="button" class="tv-btn tv-focusable" onclick={() => loadHome(true)}>Retry</button>
              </div>
            {/if}
          {/if}
        </section>
      {:else if routeInfo.path === "/search"}
        <section class="tv-page tv-search-page">
          <div class="tv-page-head">
            <div>
              <p class="tv-eyebrow">Search</p>
              <h1>Find your next favorite</h1>
            </div>
          </div>
          <button
            type="button"
            class="tv-search-field tv-focusable"
            data-tv-default
            aria-label={`Search. Current query: ${search.query || "empty"}`}
            onclick={() => void openKeyboard()}
          >
            <span class="tv-search-icon"><Icon name="search" size={28} /></span>
            <span class="tv-search-query" class:tv-search-placeholder={!search.query}>
              {search.query || "Search songs, artists and albums..."}
            </span>
            <span class="tv-search-cta">Press OK to type</span>
          </button>

          {#if search.loading}
            <div class="tv-loading" role="status">
              <span class="tv-spinner" aria-hidden="true"></span>
              <p>Searching for “{search.query}”...</p>
            </div>
          {:else if search.error}
            <div class="tv-empty">
              <div class="tv-empty-icon"><Icon name="wifi-off" size={38} /></div>
              <h3>{search.error}</h3>
              <p>Try again in a moment.</p>
              <button type="button" class="tv-btn tv-btn-primary tv-focusable" onclick={() => runSearch()}>Try again</button>
            </div>
          {:else if search.submitted}
            {#if search.artists.length}
              <section class="tv-rail tv-search-artists" aria-label="Matching artists">
                <div class="tv-rail-head"><h2>Artists</h2></div>
                <div class="tv-rail-track">
                  {#each search.artists as artist, i (artist.id + ":sa:" + i)}
                    {@render artistCard(artist)}
                  {/each}
                </div>
              </section>
            {/if}
            {#if search.tracks.length}
              <section class="tv-search-tracks" aria-label="Matching tracks">
                <div class="tv-section-head"><h2>Tracks</h2><span>{search.tracks.length} results</span></div>
                {@render trackList(search.tracks, "No tracks found", "Try a different spelling or another artist.")}
              </section>
            {:else if !search.artists.length}
              <div class="tv-empty">
                <div class="tv-empty-icon"><Icon name="search" size={38} /></div>
                <h3>No results for “{search.query}”</h3>
                <p>Check the spelling or try searching for an artist, album or song.</p>
                <button type="button" class="tv-btn tv-btn-primary tv-focusable" onclick={() => void openKeyboard()}>Search again</button>
              </div>
            {/if}
          {:else}
            <div class="tv-search-tips">
              <div class="tv-search-tip">
                <span class="tv-tip-icon"><Icon name="search" size={30} /></span>
                <div>
                  <h3>Type with the remote</h3>
                  <p>Press OK on the search bar to open the on-screen keyboard. Use the D-pad to pick letters and OK to type.</p>
                </div>
              </div>
              <div class="tv-search-tip">
                <span class="tv-tip-icon"><Icon name="play" size={30} /></span>
                <div>
                  <h3>Start playing fast</h3>
                  <p>Pick a result with OK to play the song with its matching list queued up next.</p>
                </div>
              </div>
              <div class="tv-search-tip">
                <span class="tv-tip-icon"><Icon name="heart" size={30} /></span>
                <div>
                  <h3>Your favorites are close</h3>
                  <p>Songs you like appear in Library under Liked, and on the mini player whenever you open Now Playing.</p>
                </div>
              </div>
            </div>
          {/if}
        </section>
      {:else if routeInfo.path === "/library"}
        <section class="tv-page tv-library">
          <div class="tv-page-head">
            <div>
              <p class="tv-eyebrow">Collection</p>
              <h1>Your Library</h1>
            </div>
            <button type="button" class="tv-btn tv-btn-quiet tv-focusable" onclick={() => loadLibrary(true)} disabled={library.loading}>
              <Icon name="sync" size={20} />
              {library.loading ? "Refreshing..." : "Refresh"}
            </button>
          </div>
          <div class="tv-tabs" role="tablist" aria-label="Library sections">
            {#each libraryTabs as tab}
              <button
                type="button"
                role="tab"
                aria-selected={libraryTab === tab.id}
                class="tv-tab tv-focusable"
                class:active={libraryTab === tab.id}
                data-tv-default={topLevel && routeInfo.path === "/library" && libraryTab === tab.id ? "" : undefined}
                onclick={() => {
                  libraryTab = tab.id;
                }}
              >
                <Icon name={tab.icon} size={22} filled={tab.id === "liked" && libraryTab === tab.id} />
                <span>{tab.label}</span>
                {#if tab.id === "liked" && tv.likedTrackIds.length}
                  <em>{tv.likedTrackIds.length}</em>
                {/if}
              </button>
            {/each}
          </div>

          {#if library.loading && !library.loaded}
            <div class="tv-loading" role="status">
              <span class="tv-spinner" aria-hidden="true"></span>
              <p>Opening your collection...</p>
            </div>
          {:else if library.error && !library.loaded}
            <div class="tv-empty">
              <div class="tv-empty-icon"><Icon name="wifi-off" size={38} /></div>
              <h3>{library.error}</h3>
              <p>Check your connection and try again.</p>
              <button type="button" class="tv-btn tv-btn-primary tv-focusable" onclick={() => loadLibrary(true)}>Try again</button>
            </div>
          {:else if libraryTab === "playlists"}
            {#if library.playlists.length}
              <div class="tv-grid">
                {#each library.playlists as playlist, i (playlist.id + ":lib:" + i)}
                  {@render playlistCard(playlist)}
                {/each}
              </div>
            {:else}
              <div class="tv-empty">
                <div class="tv-empty-icon"><Icon name="list" size={38} /></div>
                <h3>No playlists yet</h3>
                <p>Connect an account or create playlists on your phone — they'll show up right here.</p>
              </div>
            {/if}
          {:else if libraryTab === "albums"}
            {#if library.albums.length}
              <div class="tv-grid">
                {#each library.albums as album, i (album.id + ":lib:" + i)}
                  {@render albumCard(album)}
                {/each}
              </div>
            {:else}
              <div class="tv-empty">
                <div class="tv-empty-icon"><Icon name="albums" size={38} /></div>
                <h3>No albums yet</h3>
                <p>Albums from your library will appear here.</p>
              </div>
            {/if}
          {:else if libraryTab === "artists"}
            {#if library.artists.length}
              <div class="tv-grid">
                {#each library.artists as artist, i (artist.id + ":lib:" + i)}
                  {@render artistCard(artist)}
                {/each}
              </div>
            {:else}
              <div class="tv-empty">
                <div class="tv-empty-icon"><Icon name="user" size={38} /></div>
                <h3>No artists yet</h3>
                <p>Artists from your library will appear here.</p>
              </div>
            {/if}
          {:else if libraryTab === "songs"}
            {@render trackList(library.tracks.slice(0, 300), "No songs yet", "Connect an account or add music to see your songs here.")}
            {#if library.tracks.length > 300}
              <p class="tv-list-note">Showing the first 300 songs. Use Search to find a specific track.</p>
            {/if}
          {:else}
            {@render trackList(likedLibraryTracks, "No liked songs yet", "Press the like button on the Now Playing screen to keep songs here.")}
          {/if}
        </section>
      {:else if routeInfo.kind === "playlist" || routeInfo.kind === "album" || routeInfo.kind === "artist"}
        <section class="tv-page tv-detail">
          {#if detail.loading && detail.key === tv.route}
            <div class="tv-loading" role="status">
              <span class="tv-spinner" aria-hidden="true"></span>
              <p>Loading {routeInfo.kind}...</p>
            </div>
          {:else if detail.error}
            <div class="tv-empty">
              <div class="tv-empty-icon"><Icon name="wifi-off" size={38} /></div>
              <h3>{detail.error}</h3>
              <p>Go back and try again.</p>
              <div class="tv-empty-actions">
                <button type="button" class="tv-btn tv-btn-primary tv-focusable" data-tv-default onclick={() => void loadDetail(routeInfo)}>Try again</button>
                <button type="button" class="tv-btn tv-focusable" onclick={requestBack}>Go back</button>
              </div>
            </div>
          {:else if detail.key === tv.route}
            <div class="tv-detail-hero">
              <div class="tv-detail-art"><ArtThumb src={detail.thumbnail} size={64} /></div>
              <div class="tv-detail-copy">
                <p class="tv-eyebrow">{routeInfo.kind}</p>
                <h1>{detail.title}</h1>
                <p class="tv-detail-sub">{detail.subtitle}</p>
                {#if detail.description}
                  <p class="tv-detail-desc">{detail.description}</p>
                {/if}
                <div class="tv-detail-actions">
                  <button
                    type="button"
                    class="tv-btn tv-btn-primary tv-focusable"
                    data-tv-default
                    onclick={() => playAll(detail.tracks)}
                    disabled={!detail.tracks.length}
                  >
                    <Icon name="play" size={22} />
                    Play all
                  </button>
                  <button
                    type="button"
                    class="tv-btn tv-focusable"
                    onclick={() => shufflePlay(detail.tracks)}
                    disabled={!detail.tracks.length}
                  >
                    <Icon name="shuffle" size={22} />
                    Shuffle
                  </button>
                </div>
              </div>
            </div>

            {#if detail.kind === "artist"}
              {#if detail.albums.length}
                <section class="tv-rail" aria-label="Albums by this artist">
                  <div class="tv-rail-head"><h2>Albums</h2></div>
                  <div class="tv-rail-track">
                    {#each detail.albums as album, i (album.id + ":ad:" + i)}
                      {@render albumCard(album)}
                    {/each}
                  </div>
                </section>
              {/if}
              <section class="tv-detail-tracks" aria-label="Popular tracks">
                <div class="tv-section-head"><h2>Popular tracks</h2></div>
                {@render trackList(detail.tracks, "No tracks yet", "This artist doesn't have any tracks to play.")}
              </section>
            {:else}
              <section class="tv-detail-tracks" aria-label="Tracks">
                <div class="tv-section-head"><h2>Tracks</h2><span>{detail.tracks.length} songs</span></div>
                {@render trackList(detail.tracks, "No tracks here yet", "This collection doesn't contain any playable tracks.")}
              </section>
            {/if}
          {:else}
            <div class="tv-loading" role="status"><span class="tv-spinner" aria-hidden="true"></span><p>Loading...</p></div>
          {/if}
        </section>
      {:else if routeInfo.path === "/settings"}
        <section class="tv-page tv-settings">
          <div class="tv-page-head">
            <div>
              <p class="tv-eyebrow">System</p>
              <h1>Settings</h1>
              <p class="tv-page-sub">Tune Divine for your living room.</p>
            </div>
          </div>
          <div class="tv-settings-grid">
            <section class="tv-setting-card">
              <h2>Account</h2>
              <div class="tv-account-row">
                <span class="tv-account-avatar tv-account-avatar-lg">{accountInitial()}</span>
                <div>
                  <p class="tv-setting-strong">{accountLabel()}</p>
                  <p class="tv-setting-muted">{tv.authenticated ? "Signed in" : "Listening as guest"}</p>
                </div>
              </div>
              {#if tv.youtubeAccountEmail}
                <p class="tv-setting-muted">{tv.youtubeAccountEmail}</p>
              {/if}
              <div class="tv-provider-pills">
                <span class:connected={tv.googleConnected}>YouTube Music</span>
                <span class:connected={tv.spotifyConnected}>Spotify</span>
                <span class:connected={tv.appleMusicConnected}>Apple Music</span>
              </div>
              <div class="tv-setting-actions">
                <button type="button" class="tv-btn tv-focusable" onclick={() => void syncNow()} disabled={syncing || !tv.authenticated}>
                  <Icon name="sync" size={20} />
                  {syncing ? "Syncing..." : "Sync now"}
                </button>
                {#if tv.authenticated}
                  <button type="button" class="tv-btn tv-btn-danger tv-focusable" onclick={() => void signOut()}>Sign out</button>
                {:else}
                  <button type="button" class="tv-btn tv-btn-primary tv-focusable" onclick={() => setRoute("/login")}>Sign in</button>
                {/if}
              </div>
            </section>

            <section class="tv-setting-card">
              <h2>Appearance</h2>
              <div class="tv-setting-block">
                <p class="tv-setting-strong">Theme</p>
                <p class="tv-setting-muted">Match the room or lock in dark mode for late-night listening.</p>
                <div class="tv-segmented" role="group" aria-label="Theme mode">
                  <button type="button" class="tv-seg tv-focusable" class:active={themeMode === "system"} onclick={() => void setThemeMode("system")}><Icon name="moon" size={19} /> System</button>
                  <button type="button" class="tv-seg tv-focusable" class:active={themeMode === "dark"} onclick={() => void setThemeMode("dark")}><Icon name="moon" size={19} filled /> Dark</button>
                  <button type="button" class="tv-seg tv-focusable" class:active={themeMode === "light"} onclick={() => void setThemeMode("light")}><Icon name="info" size={19} /> Light</button>
                </div>
              </div>
              <div class="tv-setting-row">
                <div>
                  <p class="tv-setting-strong">Reduce motion</p>
                  <p class="tv-setting-muted">Calmer transitions and animations.</p>
                </div>
                <button type="button" class="tv-toggle tv-focusable" class:on={tv.reducedMotion} aria-pressed={tv.reducedMotion} onclick={() => void toggleReducedMotion()}>
                  {tv.reducedMotion ? "On" : "Off"}
                </button>
              </div>
              <div class="tv-setting-row">
                <div>
                  <p class="tv-setting-strong">Keep screen awake</p>
                  <p class="tv-setting-muted">Prevent the TV from sleeping while Divine is open.</p>
                </div>
                <button type="button" class="tv-toggle tv-focusable" class:on={keepScreenOn} aria-pressed={keepScreenOn} onclick={toggleKeepScreenOn}>
                  {keepScreenOn ? "On" : "Off"}
                </button>
              </div>
            </section>

            <section class="tv-setting-card">
              <h2>Android TV</h2>
              <p class="tv-setting-muted">Dedicated 10-foot layout and remote controls. Use the D-pad to move, OK to select, Back to return and the Play/Pause key to control music from anywhere.</p>
              <div class="tv-celebration-list">
                <span><Icon name="play" size={18} /> Play / Pause remote key</span>
                <span><Icon name="skip-forward" size={18} /> Next / Previous remote keys</span>
                <span><Icon name="search" size={18} /> Search key opens the keyboard</span>
              </div>
              <div class="tv-setting-actions">
                <button type="button" class="tv-btn tv-btn-quiet tv-focusable" onclick={() => void openExitConfirm()}>
                  <Icon name="close" size={20} />
                  Exit Divine
                </button>
              </div>
            </section>
          </div>
          <p class="tv-remote-help">D-pad move · OK select · Back return · Play/Pause music · Rewind / Fast-forward skip 15s</p>
        </section>
      {:else}
        <section class="tv-page">
          <div class="tv-empty">
            <div class="tv-empty-icon"><Icon name="search" size={38} /></div>
            <h3>This screen took a wrong turn</h3>
            <p>Let's get you back to your music.</p>
            <button type="button" class="tv-btn tv-btn-primary tv-focusable" data-tv-default onclick={goHome}>Go home</button>
          </div>
        </section>
      {/if}
    </main>

    {#if tv.currentTrack}
      <footer class="tv-minibar" aria-label="Now playing bar">
        <div class="tv-mini-progress" aria-hidden="true">
          <div class="tv-mini-progress-fill" style={`width:${progressPercent()}%`}></div>
        </div>
        <button type="button" class="tv-mini-main tv-focusable" onclick={() => void openPlayer()} aria-label="Open now playing">
          <span class="tv-mini-art"><ArtThumb src={tv.currentTrack.thumbnail} size={22} /></span>
          <span class="tv-mini-text">
            <span class="tv-mini-title">{tv.currentTrack.title}</span>
            <span class="tv-mini-artist">{tv.currentTrack.artist}</span>
          </span>
          <span class="tv-mini-open-hint">Now playing <Icon name="chevron-up" size={18} /></span>
        </button>
        <div class="tv-mini-controls">
          <button type="button" class="tv-mini-btn tv-focusable" onclick={() => skipQueue(-1)} aria-label="Previous track">
            <Icon name="skip-back" size={22} />
          </button>
          <button type="button" class="tv-mini-btn tv-mini-play tv-focusable" onclick={togglePlay} aria-label={tv.isPlaying ? "Pause" : "Play"}>
            <Icon name={tv.isPlaying ? "pause" : "play"} size={24} />
          </button>
          <button type="button" class="tv-mini-btn tv-focusable" onclick={() => skipQueue(1)} aria-label="Next track">
            <Icon name="skip-forward" size={22} />
          </button>
        </div>
      </footer>
    {/if}
  {/if}

  {#if keyboardOpen}
    <TvKeyboard
      value={search.query}
      onchar={handleKeyboardChar}
      onbackspace={handleKeyboardBackspace}
      onclear={handleKeyboardClear}
      onsubmit={() => void submitKeyboardSearch()}
      onclose={() => void closeKeyboard()}
    />
  {/if}

  {#if playerOpen && tv.currentTrack}
    <div class="tv-player-layer" data-tv-modal role="dialog" aria-modal="true" aria-label="Now playing">
      <div class="tv-player-bg" aria-hidden="true">
        {#if tv.currentTrack.thumbnail}
          <img src={tv.currentTrack.thumbnail} alt="" draggable="false" />
        {/if}
      </div>
      <div class="tv-player">
        <button type="button" class="tv-player-close tv-focusable" onclick={() => void closePlayer()} aria-label="Close now playing">
          <Icon name="chevron-down" size={28} />
        </button>

        <div class="tv-player-art-col">
          <div class="tv-player-art">
            <ArtThumb src={tv.currentTrack.thumbnail} size={64} />
          </div>
          <p class="tv-player-source">{tv.currentTrack.source.replace(/_/g, " ")}</p>
        </div>

        <div class="tv-player-info">
          <p class="tv-eyebrow">Now playing</p>
          <h1 class="tv-player-title">{tv.currentTrack.title}</h1>
          <p class="tv-player-artist">
            {tv.currentTrack.artist}
            {#if tv.currentTrack.album}<span> · {tv.currentTrack.album}</span>{/if}
          </p>

          <div class="tv-progress">
            <div class="tv-progress-bar" aria-hidden="true">
              <div class="tv-progress-fill" style={`width:${progressPercent()}%`}></div>
            </div>
            <div class="tv-progress-times">
              <span>{formatTime(tv.positionMs)}</span>
              <span>{formatTime(tv.durationMs || tv.currentTrack.duration_ms)}</span>
            </div>
          </div>

          <div class="tv-player-controls">
            <button type="button" class="tv-pc tv-focusable" onclick={() => skipQueue(-1)} aria-label="Previous track">
              <Icon name="skip-back" size={26} />
            </button>
            <button type="button" class="tv-pc tv-focusable" onclick={() => seekRelative(-10000)} aria-label="Back 10 seconds">
              <Icon name="chevron-left" size={24} />
              <span class="tv-pc-caption">10s</span>
            </button>
            <button
              type="button"
              class="tv-pc tv-pc-main tv-focusable"
              data-tv-default
              onclick={togglePlay}
              aria-label={tv.isPlaying ? "Pause" : "Play"}
            >
              <Icon name={tv.isPlaying ? "pause" : "play"} size={34} />
            </button>
            <button type="button" class="tv-pc tv-focusable" onclick={() => seekRelative(10000)} aria-label="Forward 10 seconds">
              <Icon name="chevron-right" size={24} />
              <span class="tv-pc-caption">10s</span>
            </button>
            <button type="button" class="tv-pc tv-focusable" onclick={() => skipQueue(1)} aria-label="Next track">
              <Icon name="skip-forward" size={26} />
            </button>
          </div>

          <div class="tv-player-controls tv-player-controls-secondary">
            <button
              type="button"
              class="tv-pc-soft tv-focusable"
              class:active={tv.shuffle}
              onclick={() => setShuffle(!tv.shuffle)}
              aria-pressed={tv.shuffle}
            >
              <Icon name="shuffle" size={20} />
              <span>Shuffle</span>
            </button>
            <button
              type="button"
              class="tv-pc-soft tv-focusable"
              class:active={tv.repeat !== "off"}
              onclick={() => cycleRepeat()}
              aria-label={repeatLabel()}
            >
              <Icon name={tv.repeat === "one" ? "repeat-one" : "repeat"} size={20} />
              <span>{tv.repeat === "one" ? "Repeat 1" : tv.repeat === "all" ? "Repeat all" : "Repeat"}</span>
            </button>
            <button
              type="button"
              class="tv-pc-soft tv-focusable"
              class:active={isLiked(tv.currentTrack)}
              onclick={() => void toggleLikeCurrent()}
              aria-pressed={isLiked(tv.currentTrack)}
            >
              <Icon name="heart" size={20} filled={isLiked(tv.currentTrack)} />
              <span>{isLiked(tv.currentTrack) ? "Liked" : "Like"}</span>
            </button>
            <button type="button" class="tv-pc-soft tv-focusable" onclick={() => stopPlaybackNow()}>
              <Icon name="stop" size={18} />
              <span>Stop</span>
            </button>
          </div>

          <div class="tv-volume-row">
            <button type="button" class="tv-pc tv-pc-small tv-focusable" onclick={() => changeVolume(-0.1)} aria-label="Volume down">
              <Icon name="volume" size={20} />
              <span aria-hidden="true">−</span>
            </button>
            <div class="tv-volume-bar" aria-hidden="true">
              <div class="tv-volume-fill" style={`width:${Math.round(Math.max(0, Math.min(1, tv.volume)) * 100)}%`}></div>
            </div>
            <span class="tv-volume-value">{Math.round(tv.volume * 100)}%</span>
            <button type="button" class="tv-pc tv-pc-small tv-focusable" onclick={() => changeVolume(0.1)} aria-label="Volume up">
              <Icon name="volume" size={20} />
              <span aria-hidden="true">+</span>
            </button>
          </div>
        </div>

        <aside class="tv-queue" aria-label="Queue">
          <div class="tv-queue-head">
            <h2>Up next</h2>
            <span>{tv.queue.length} {tv.queue.length === 1 ? "track" : "tracks"}</span>
          </div>
          {#if tv.queue.length === 0}
            <p class="tv-queue-empty">Nothing queued yet.</p>
          {:else}
            <div class="tv-queue-list">
              {#each tv.queue as queued, idx (queued.id + ":" + idx)}
                <button
                  type="button"
                  class="tv-queue-item tv-focusable"
                  class:current={idx === tv.queueIndex}
                  onclick={() => {
                    if (tv.queueIndex !== idx) selectQueueIndex(idx);
                    playNow(queued, tv.queue.slice(), idx, appState.queueSource ?? undefined).catch(() => {});
                  }}
                >
                  <span class="tv-queue-art"><ArtThumb src={queued.thumbnail} size={18} /></span>
                  <span class="tv-queue-text">
                    <span class="tv-queue-title">{queued.title}</span>
                    <span class="tv-queue-artist">{queued.artist}</span>
                  </span>
                  {#if idx === tv.queueIndex && tv.isPlaying}
                    <span class="tv-queue-playing" aria-label="Playing"><Icon name="volume" size={17} /></span>
                  {:else}
                    <span class="tv-queue-dur">{formatTime(queued.duration_ms)}</span>
                  {/if}
                </button>
              {/each}
            </div>
          {/if}
        </aside>
      </div>
    </div>
  {/if}

  {#if exitOpen}
    <div class="tv-dialog-layer" data-tv-modal role="alertdialog" aria-modal="true" aria-labelledby="tv-exit-title">
      <div class="tv-dialog">
        <p class="tv-eyebrow">Exit Divine</p>
        <h2 id="tv-exit-title">Close the app?</h2>
        <p>Your music will stop and you'll return to the TV home screen.</p>
        <div class="tv-dialog-actions">
          <button type="button" class="tv-btn tv-btn-primary tv-focusable" data-tv-default onclick={() => void closeExitConfirm()}>Stay</button>
          <button type="button" class="tv-btn tv-btn-danger tv-focusable" onclick={confirmExit}>Exit to TV</button>
        </div>
      </div>
    </div>
  {/if}

  {#if toast}
    <div class="tv-toast" role="status" aria-live="polite">{toast}</div>
  {/if}
</div>
