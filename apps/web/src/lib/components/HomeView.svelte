<script lang="ts">
  import { flushSync, tick, untrack, onMount } from "svelte";
  import { listen } from "@tauri-apps/api/event";
  import { appState, onStateChange, setRoute, openArtist } from "../state.ts";
  import { trackMenuAction, openTrackMenu } from "../trackMenu.svelte.ts";
  import { browse, getPlaylists, getRecentTracks, type DivineTrack } from "../api.ts";
  import { playNow, togglePlayback } from "../player.ts";
  import { downloadState, refreshDownloads } from "../downloads.svelte.ts";
  import {
    readPreferences,
    updatePreferences,
    subscribePreferences,
    DEFAULT_PREFERENCES,
    type HomePrefs,
    type HomeSectionId,
    type HomeRowLayout,
  } from "../preferences.ts";
  import { openPlayer } from "../transition.ts";
  import { playMiniLanding } from "../miniLanding.ts";
  import {
    readLibraryCache,
    readHomeCache,
    writeHomeCache,
    writePlaylistMeta,
    readPlaylistMeta,
    recordPlaylistPlayed,
    sortPlaylistsForHome,
    lastPlayedAt,
  } from "../cache.ts";
  import Icon from "./Icon.svelte";
  import FluidSwitch from "./FluidSwitch.svelte";
  import FluidGlassSelect from "./FluidGlassSelect.svelte";
  import FluidGlassCarousel from "./FluidGlassCarousel.svelte";
  import FluidGlassLoadingCard from "./FluidGlassLoadingCard.svelte";
  import { sweepFrom, sweepPage } from "../../components/liquid-glass/glass-sweep";
  import ProfileOverlay from "./ProfileOverlay.svelte";
  import { startPlaylistIntro } from "../playlistIntro.svelte.ts";
  import UpdateNotice from "./UpdateNotice.svelte";
  import { OFFLINE_PLAYLIST_ID } from "../offlinePlaylist.ts";
  import { settingsStore } from "../settings.svelte.ts";

  const fluidTheme = $derived(settingsStore.value?.theme === "fluid");

  type PropsState =
    | { kind: "section"; id: HomeSectionId }
    | { kind: "row"; id: string };

  type DragKind = "section" | "row";

  interface DropTarget {
    kind: "section" | "row" | "row-end";
    rowId: string;
    index: number;
    sectionId?: HomeSectionId;
    position?: "before" | "after";
  }

  interface DragVisual {
    kind: DragKind;
    id: string;
    label: string;
    x: number;
    y: number;
    target: DropTarget | null;
  }

  interface DragSession {
    kind: DragKind;
    id: string;
    label: string;
    pointerId: number;
    startX: number;
    startY: number;
  }

  let { bootOverlay = false, onReady }: { bootOverlay?: boolean; onReady?: () => void } = $props();

  const libraryCache = readLibraryCache();
  let desktopWide = $state(false);
  onMount(() => {
    const query = window.matchMedia("(orientation: landscape) and (min-width: 1000px)");
    const sync = () => { desktopWide = query.matches; };
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  });
  const homeCache = readHomeCache();

  let featured = $state<any[]>(homeCache?.featured?.slice(0, 16) ?? []);
  let playlists = $state<any[]>(libraryCache?.playlists ?? []);
  let recent = $state<any[]>(
    (homeCache?.recent?.length ? homeCache.recent : appState.recentTracks).slice(0, 14),
  );
  let loading = $state(!(libraryCache || homeCache));
  let loadError = $state("");
  let activeTrackId = $state<string | null>(null);
  let isAuthenticated = $state(appState.isAuthenticated);
  let isPlaying = $state(appState.isPlaying);
  let currentTrack: any = $state(appState.currentTrack);
  let toast = $state("");
  let toastTimer: ReturnType<typeof setTimeout> | undefined;
  let homeRoot: HTMLElement | undefined = $state();
  let loadingCardEl: HTMLElement | null = $state(null);
  let readyNotified = false;
  function notifyReady() {
    if (readyNotified) return;
    readyNotified = true;
    onReady?.();
  }
  let scrolled = $state(false);
  let playedVersion = $state(0);
  let profileOpen = $state(false);
  let editing = $state(false);
  let propsState = $state<PropsState | null>(null);
  let propsPos = $state({ x: 16, y: 16 });
  let dragState = $state<DragVisual | null>(null);
  let dragSession: DragSession | null = null;
  let dragTimer: ReturnType<typeof setTimeout> | undefined;

  function cloneRows(rows: HomeRowLayout[]): HomeRowLayout[] {
    return rows.map((row) => ({
      id: row.id,
      sections: row.sections.map((section) => ({ ...section })),
    }));
  }

  function cloneHomePrefs(prefs: HomePrefs): HomePrefs {
    return {
      ...prefs,
      sectionOrder: [...prefs.sectionOrder],
      rows: cloneRows(prefs.rows),
      hiddenSections: [...prefs.hiddenSections],
    };
  }

  let homePrefs = $state<HomePrefs>(cloneHomePrefs(readPreferences().home));

  const sectionLabels: Record<HomeSectionId, string> = {
    hero: "Hero",
    playlists: "Your playlists",
    recent: "Recently played",
    featured: "Featured",
    offline: "Offline songs",
  };
  const heroSizeOptions: Array<{ value: HomePrefs["heroSize"]; label: string }> = [
    { value: "compact", label: "Compact" },
    { value: "default", label: "Default" },
    { value: "large", label: "Large" },
  ];
  const cardSizeOptions: Array<{ value: HomePrefs["cardSize"]; label: string }> = [
    { value: "compact", label: "Compact" },
    { value: "cozy", label: "Cozy" },
    { value: "spacious", label: "Spacious" },
  ];
  const columnOptions = [1, 2, 3, 4];
  const sectionWidthOptions: Array<{ value: number; label: string }> = [
    { value: 12, label: "Full" },
    { value: 6, label: "Half" },
    { value: 4, label: "Third" },
    { value: 3, label: "Quarter" },
  ];

  const greeting = $derived.by(() => {
    const hour = new Date().getHours();
    if (hour < 12) return "Good morning";
    if (hour < 18) return "Good afternoon";
    return "Good evening";
  });

  const sortedPlaylists = $derived.by(() => {
    void playedVersion;
    return sortPlaylistsForHome(playlists);
  });
  const visiblePlaylists = $derived(sortedPlaylists.slice(0, 8));
  const heroTrack = $derived(currentTrack ?? recent[0] ?? featured[0] ?? null);
  const heroIsCurrent = $derived(!!currentTrack);
  const completedOffline = $derived(
    downloadState.entries
      .filter((entry) => entry.status === "completed")
      .slice()
      .sort((a, b) => (b.created_at || 0) - (a.created_at || 0)),
  );
  const offlineTracks = $derived<DivineTrack[]>(
    completedOffline.map((entry) => ({
      id: entry.track_id,
      title: entry.title,
      artist: entry.artist,
      album: entry.album,
      duration_ms: entry.duration_ms,
      thumbnail: entry.thumbnail,
      color: null,
      source: entry.source,
      stream_url: null,
    })),
  );
  const visibleOffline = $derived(offlineTracks.slice(0, 8));
  const recentSlides = $derived(recent.map((track) => ({
    id: track.id,
    title: track.title,
    subtitle: track.artist || "Unknown artist",
    thumbnail: track.thumbnail,
    active: activeTrackId === track.id,
    playing: activeTrackId === track.id && isPlaying,
  })));
  const featuredSlides = $derived(featured.map((track) => ({
    id: track.id,
    title: track.title,
    subtitle: track.artist || "Unknown artist",
    meta: track.duration_ms ? formatTime(track.duration_ms) : undefined,
    thumbnail: track.thumbnail,
    active: activeTrackId === track.id,
    playing: activeTrackId === track.id && isPlaying,
  })));
  const offlineSlides = $derived(visibleOffline.map((track) => ({
    id: track.id,
    title: track.title,
    subtitle: track.artist || "Unknown artist",
    thumbnail: track.thumbnail,
    badge: "Offline",
    active: activeTrackId === track.id,
    playing: activeTrackId === track.id && isPlaying,
  })));
  const playRecentCarousel = (index: number, coverEl: HTMLElement | null) => playTrackItem(recent[index], recent, index, coverEl);
  const openRecentArtist = (index: number) => openArtist(recent[index].artist);
  const menuRecentCarousel = (index: number, x: number, y: number) => openTrackMenu(recent[index], x, y, { queue: recent, index });
  const playFeaturedCarousel = (index: number, coverEl: HTMLElement | null) => playTrackItem(featured[index], featured, index, coverEl);
  const openFeaturedArtist = (index: number) => openArtist(featured[index].artist);
  const menuFeaturedCarousel = (index: number, x: number, y: number) => openTrackMenu(featured[index], x, y, { queue: featured, index });
  const playOfflineCarousel = (index: number, coverEl: HTMLElement | null) => playOfflineTrack(visibleOffline[index], index, coverEl);
  const openOfflineArtist = (index: number) => openArtist(visibleOffline[index].artist);
  const menuOfflineCarousel = (index: number, x: number, y: number) => openTrackMenu(visibleOffline[index], x, y, { queue: offlineTracks, index });
  const offlineHasMore = $derived(offlineTracks.length > visibleOffline.length);
  const offlineAvailable = $derived(editing || completedOffline.length > 0);
  const newestPlayedId = $derived.by(() => {
    void playedVersion;
    for (const p of sortedPlaylists) {
      if (p?.id && lastPlayedAt(p.id) > 0) return p.id;
    }
    return null;
  });
  const propsSection = $derived.by(() => {
    if (propsState?.kind !== "section") return null;
    const id = propsState.id;
    for (let rowIndex = 0; rowIndex < homePrefs.rows.length; rowIndex++) {
      const row = homePrefs.rows[rowIndex];
      const sectionIndex = row.sections.findIndex((section) => section.id === id);
      if (sectionIndex >= 0) {
        return {
          row,
          section: row.sections[sectionIndex],
          rowIndex,
          sectionIndex,
          hidden: homePrefs.hiddenSections.includes(id),
        };
      }
    }
    return null;
  });

  const propsSectionPosition = $derived(
    propsState?.kind === "section" ? homePrefs.sectionOrder.indexOf(propsState.id) : -1,
  );

  const propsRow = $derived.by(() => {
    if (propsState?.kind !== "row") return null;
    const index = homePrefs.rows.findIndex((row) => row.id === propsState!.id);
    if (index < 0) return null;
    const row = homePrefs.rows[index];
    return {
      row,
      index,
      others: homePrefs.rows
        .map((entry, entryIndex) => ({ row: entry, index: entryIndex }))
        .filter((entry) => entry.row.id !== row.id),
    };
  });

  $effect(() => {
    const unsubscribe = subscribePreferences((prefs) => {
      homePrefs = cloneHomePrefs(prefs.home);
    });
    return unsubscribe;
  });

  $effect(() => {
    if (!propsState) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (target?.closest?.("[data-props-popover]")) return;
      if (target?.closest?.("[data-props-trigger]")) return;
      closeProps();
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    return () => window.removeEventListener("pointerdown", onPointerDown, true);
  });

  $effect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (propsState) {
        closeProps();
        return;
      }
      if (dragState || dragSession) {
        clearDrag();
        return;
      }
      if (editing) {
        toggleEditing(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  $effect(() => {
    const onPointerMove = (event: PointerEvent) => {
      const session = dragSession;
      if (!session || event.pointerId !== session.pointerId) return;
      if (!dragState) {
        const dx = event.clientX - session.startX;
        const dy = event.clientY - session.startY;
        if (Math.hypot(dx, dy) > 10) cancelDragSession();
        return;
      }
      if (event.cancelable) event.preventDefault();
      const target = resolveDropTarget(event.clientX, event.clientY, dragState);
      dragState = {
        ...dragState,
        x: event.clientX,
        y: event.clientY,
        target,
      };
    };
    const onPointerUp = (event: PointerEvent) => {
      const session = dragSession;
      if (!session || event.pointerId !== session.pointerId) return;
      if (dragState) commitDrop(dragState);
      clearDrag();
    };
    const onPointerCancel = (event: PointerEvent) => {
      if (dragSession && event.pointerId === dragSession.pointerId) clearDrag();
    };
    const onTouchMove = (event: TouchEvent) => {
      if (dragState && event.cancelable) event.preventDefault();
    };
    const onBlur = () => clearDrag();
    window.addEventListener("pointermove", onPointerMove, { passive: false });
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerCancel);
    window.addEventListener("touchmove", onTouchMove, { passive: false });
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerCancel);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("blur", onBlur);
      if (dragTimer) clearTimeout(dragTimer);
    };
  });

  $effect(() => {
    let alive = true;
    const syncLocal = () => {
      activeTrackId = appState.currentTrack?.id ?? null;
      currentTrack = appState.currentTrack;
      isPlaying = appState.isPlaying;
      isAuthenticated = appState.isAuthenticated;
    };
    syncLocal();
    const off = onStateChange(syncLocal);
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;
    let disposed = false;
    let unlistenLibrary: (() => void) | undefined;
    const scheduleSilentRefresh = () => {
      if (refreshTimer) clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => {
        refreshTimer = undefined;
        if (alive) void silentRefresh(() => alive);
      }, 250);
    };
    window.addEventListener("divine:sync-finished", scheduleSilentRefresh);
    void listen("library-updated", scheduleSilentRefresh)
      .then((unlisten) => {
        if (disposed) unlisten();
        else unlistenLibrary = unlisten;
      })
      .catch(() => {});
    untrack(() => {
      if (!loading) {
        void tick().then(() => {
          if (!alive) return;
          requestAnimationFrame(() => {
            if (alive) notifyReady();
          });
        });
      }
      void loadHome(() => alive);
    });
    return () => {
      alive = false;
      disposed = true;
      off();
      window.removeEventListener("divine:sync-finished", scheduleSilentRefresh);
      if (refreshTimer) clearTimeout(refreshTimer);
      unlistenLibrary?.();
      if (toastTimer) clearTimeout(toastTimer);
    };
  });

  $effect(() => {
    const scroller = homeRoot?.closest(".content") as HTMLElement | null;
    if (!scroller) return;
    const onScroll = () => {
      scrolled = scroller.scrollTop > 10;
    };
    onScroll();
    scroller.addEventListener("scroll", onScroll, { passive: true });
    return () => scroller.removeEventListener("scroll", onScroll);
  });

  function showToast(message: string) {
    toast = message;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toast = "";
    }, 2800);
  }

  function scrollTop() {
    const scroller = homeRoot?.closest(".content") as HTMLElement | null;
    if (!scroller) return;
    scroller.scrollTo({ top: 0, behavior: appState.reducedMotion ? "auto" : "smooth" });
  }

  function navigate(path: string) {
    if (editing) return;
    setRoute(path);
  }

  function sectionAvailable(id: HomeSectionId): boolean {
    return id === "offline" ? offlineAvailable : true;
  }

  function openOfflineManager() {
    if (editing) return;
    setRoute(`/playlist/${encodeURIComponent(OFFLINE_PLAYLIST_ID)}`);
  }

  function playOfflineTrack(track: DivineTrack, index: number, originEl?: Element | null) {
    if (editing || !track) return;
    const queue = offlineTracks.length > 0 ? offlineTracks.slice() : [track];
    const safeIndex = Math.max(0, Math.min(index, queue.length - 1));
    playNow(queue[safeIndex] ?? track, queue, safeIndex).catch((e) => {
      showToast(typeof e === "string" && e.trim() ? e : "Could not play this song.");
    });
    playMiniLanding({
      sourceEl: originEl ?? null,
      thumbnail: track.thumbnail ?? null,
      color: track.color ?? null,
    });
  }

  function finishHomeLoad() {
    if (!loading) {
      notifyReady();
      return;
    }
    if (bootOverlay) {
      flushSync(() => {
        loading = false;
      });
      notifyReady();
      return;
    }
    const card = loadingCardEl;
    if (card) {
      const played = sweepPage({
        ...sweepFrom(card, "center"),
        work: Promise.resolve(),
        change: () => {
          flushSync(() => {
            loading = false;
          });
        },
      });
      if (played) return;
    }
    loading = false;
  }

  let silentRefreshing = false;
  let silentRefreshQueued = false;

  // Refresh Home data in place after a sync or background feed update. Never
  // touches the loading card or boot handshake, so a visible Home stays put.
  async function silentRefresh(isAlive: () => boolean) {
    if (silentRefreshing) {
      silentRefreshQueued = true;
      return;
    }
    silentRefreshing = true;
    try {
      do {
        silentRefreshQueued = false;
        const results = await Promise.allSettled([
          browse(),
          getPlaylists(),
          getRecentTracks(),
        ]);
        if (!isAlive()) return;
        const [browseRes, playlistsRes, recentRes] = results;
        if (browseRes.status === "fulfilled") {
          const next = (browseRes.value ?? []).slice(0, 16);
          if (next.length > 0) featured = next;
        }
        if (playlistsRes.status === "fulfilled") {
          const next = (playlistsRes.value ?? []).slice();
          if (next.length > 0 || playlists.length === 0) playlists = next;
        }
        const serverRecent = recentRes.status === "fulfilled" ? (recentRes.value ?? []) : [];
        const merged = [...appState.recentTracks, ...serverRecent, ...recent];
        const seen = new Set<string>();
        recent = merged.filter((t) => {
          if (!t?.id || seen.has(t.id)) return false;
          seen.add(t.id);
          return true;
        }).slice(0, 14);
        if (results.some((r) => r.status === "fulfilled")) {
          writeHomeCache(featured.slice(0, 12), recent.slice(0, 6));
        }
      } while (silentRefreshQueued && isAlive());
    } catch {
      // A silent refresh must never disturb a rendered Home.
    } finally {
      silentRefreshing = false;
    }
  }

  async function loadHome(isAlive: () => boolean) {
    if (featured.length === 0 && playlists.length === 0 && recent.length === 0) loading = true;
    loadError = "";
    void refreshDownloads().catch(() => {});
    try {
      const results = await Promise.allSettled([
        browse(),
        getPlaylists(),
        getRecentTracks(),
      ]);
      if (!isAlive()) return;
      const [browseRes, playlistsRes, recentRes] = results;
      if (browseRes.status === "fulfilled") {
        featured = (browseRes.value ?? []).slice(0, 16);
      }
      if (playlistsRes.status === "fulfilled") {
        playlists = (playlistsRes.value ?? []).slice();
      }
      const serverRecent = recentRes.status === "fulfilled" ? (recentRes.value ?? []) : [];
      const merged = [...appState.recentTracks, ...serverRecent, ...recent];
      const seen = new Set<string>();
      recent = merged.filter((t) => {
        if (!t?.id || seen.has(t.id)) return false;
        seen.add(t.id);
        return true;
      }).slice(0, 14);
      if (results.some((r) => r.status === "fulfilled")) {
        writeHomeCache(featured.slice(0, 12), recent.slice(0, 6));
      }
      if (browseRes.status === "rejected" && playlistsRes.status === "rejected" && playlists.length === 0 && featured.length === 0) {
        loadError = typeof browseRes.reason === "string"
          ? browseRes.reason
          : "Could not load music right now.";
      }
    } catch (e: any) {
      if (isAlive() && featured.length === 0 && playlists.length === 0) {
        loadError = e?.message ?? "Could not load music right now.";
      }
    } finally {
      if (isAlive()) {
        if (loading && !loadingCardEl) await tick();
        if (isAlive()) finishHomeLoad();
      }
    }
  }

  function viewArtist(e: Event, name: string) {
    e.stopPropagation();
    e.preventDefault();
    openArtist(name);
  }

  function trackMenuOpts(track: any, list: any[], index: number) {
    return { track, queue: list, index };
  }

  function playTrackItem(track: any, list: any[] = [], index = 0, originEl?: Element | null) {
    if (editing || !track) return;
    const queueList = list.length > 0 ? list : [track];
    playNow(track, queueList, Math.max(0, index)).catch((e) => {
      showToast(typeof e === "string" ? e : e?.message ?? "Could not play this track.");
    });
    playMiniLanding({ sourceEl: originEl ?? null, thumbnail: track.thumbnail ?? null, color: track.color ?? null });
  }

  function toggleHeroPlay() {
    if (editing) return;
    if (!heroIsCurrent) {
      if (heroTrack) playTrackItem(heroTrack, recent.length ? recent : featured, 0);
      return;
    }
    togglePlayback().catch((e) => showToast(e?.message ?? "Playback failed."));
  }

  function openHeroPlayer(originEl?: Element | null) {
    if (editing || !heroTrack) return;
    if (!heroIsCurrent) {
      playTrackItem(heroTrack, recent.length ? recent : featured, 0, originEl);
      return;
    }
    openPlayer(originEl);
  }

  function openPlaylist(playlist: any, originEl?: Element | null) {
    if (editing || !playlist?.id) return;
    writePlaylistMeta(readPlaylistMeta(playlist.id) ?? playlist);
    recordPlaylistPlayed(playlist.id);
    playedVersion += 1;
    startPlaylistIntro(playlist, originEl);
    setRoute(`/playlist/${encodeURIComponent(playlist.id)}`);
  }

  function shufflePlay() {
    if (editing) return;
    const pool = [...featured, ...recent];
    if (pool.length === 0) {
      showToast("Nothing to play yet. Try searching for music.");
      return;
    }
    const pick = Math.floor(Math.random() * pool.length);
    playTrackItem(pool[pick], pool, pick);
  }

  function patchHome(updater: (home: HomePrefs) => HomePrefs) {
    const next = updatePreferences((current) => ({ ...current, home: updater(current.home) }));
    homePrefs = cloneHomePrefs(next.home);
  }

  function setHomePref<K extends keyof HomePrefs>(key: K, value: HomePrefs[K]) {
    patchHome((home) => {
      const next = { ...home };
      next[key] = value;
      return next;
    });
  }

  function updateRows(updater: (rows: HomeRowLayout[]) => HomeRowLayout[]) {
    patchHome((home) => {
      const rows = updater(cloneRows(home.rows));
      return {
        ...home,
        rows,
        sectionOrder: rows.flatMap((row) => row.sections.map((section) => section.id)),
      };
    });
  }

  function nextRowId(rows: HomeRowLayout[]): string {
    const used = new Set(rows.map((row) => row.id));
    let max = 0;
    for (const id of used) {
      const match = /^row-(\d+)$/.exec(id);
      if (match) max = Math.max(max, Number(match[1]));
    }
    let candidate = `row-${max + 1}`;
    while (used.has(candidate)) {
      max += 1;
      candidate = `row-${max + 1}`;
    }
    return candidate;
  }

  function fitRowLayout(row: HomeRowLayout) {
    const count = row.sections.length;
    if (count === 0) return;
    if (count === 1) {
      row.sections[0].span = 12;
      return;
    }
    const total = row.sections.reduce((sum, section) => sum + section.span, 0);
    if (total === 12) return;
    const base = Math.floor(12 / count);
    let remainder = 12 - base * count;
    for (const section of row.sections) {
      section.span = base + (remainder > 0 ? 1 : 0);
      if (remainder > 0) remainder -= 1;
    }
  }

  function toggleEditing(next?: boolean) {
    const value = next ?? !editing;
    editing = value;
    if (!value) {
      closeProps();
      clearDrag();
    }
  }

  function closeProps() {
    propsState = null;
  }

  function placePopover(x: number, y: number) {
    if (typeof window === "undefined") return;
    const width = Math.min(320, window.innerWidth - 24);
    const height = Math.min(460, window.innerHeight - 24);
    propsPos = {
      x: Math.max(12, Math.min(x, window.innerWidth - width - 12)),
      y: Math.max(12, Math.min(y, window.innerHeight - height - 12)),
    };
  }

  function openSectionProps(event: MouseEvent, id: HomeSectionId) {
    if (!editing) return;
    event.preventDefault();
    event.stopPropagation();
    propsState = { kind: "section", id };
    placePopover(event.clientX, event.clientY);
  }

  function openSectionPropsFromControl(event: MouseEvent, id: HomeSectionId) {
    if (!editing) return;
    event.preventDefault();
    event.stopPropagation();
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    propsState = { kind: "section", id };
    placePopover(rect.left, rect.bottom + 8);
  }

  function openRowProps(event: MouseEvent, id: string) {
    if (!editing) return;
    event.preventDefault();
    event.stopPropagation();
    propsState = { kind: "row", id };
    placePopover(event.clientX, event.clientY);
  }

  function openRowPropsFromControl(event: MouseEvent, id: string) {
    if (!editing) return;
    event.preventDefault();
    event.stopPropagation();
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    propsState = { kind: "row", id };
    placePopover(rect.left, rect.bottom + 8);
  }

  function moveSection(id: HomeSectionId, delta: number) {
    updateRows((rows) => {
      const positions: Array<{ rowIndex: number; sectionIndex: number; id: HomeSectionId }> = [];
      rows.forEach((row, rowIndex) => {
        row.sections.forEach((section, sectionIndex) => {
          positions.push({ rowIndex, sectionIndex, id: section.id });
        });
      });
      const currentPosition = positions.findIndex((entry) => entry.id === id);
      const targetPosition = currentPosition + delta;
      if (
        currentPosition < 0 ||
        targetPosition < 0 ||
        targetPosition >= positions.length
      ) {
        return rows;
      }
      const current = positions[currentPosition];
      const target = positions[targetPosition];
      const currentSection = rows[current.rowIndex].sections[current.sectionIndex];
      rows[current.rowIndex].sections[current.sectionIndex] =
        rows[target.rowIndex].sections[target.sectionIndex];
      rows[target.rowIndex].sections[target.sectionIndex] = currentSection;
      if (current.rowIndex !== target.rowIndex) {
        const seen = new Set<HomeRowLayout>();
        for (const { rowIndex } of [current, target]) {
          const row = rows[rowIndex];
          if (!seen.has(row)) {
            seen.add(row);
            fitRowLayout(row);
          }
        }
      }
      return rows;
    });
  }

  function setSectionSpan(id: HomeSectionId, span: number) {
    updateRows((rows) => {
      for (const row of rows) {
        const index = row.sections.findIndex((section) => section.id === id);
        if (index < 0) continue;
        const count = row.sections.length;
        if (count === 1) {
          row.sections[index].span = 12;
          return rows;
        }
        const clamped = Math.max(1, Math.min(Math.round(span), 12 - (count - 1)));
        row.sections[index].span = clamped;
        const remaining = 12 - clamped;
        const siblings = row.sections.filter((_, siblingIndex) => siblingIndex !== index);
        const base = Math.floor(remaining / siblings.length);
        let extra = remaining - base * siblings.length;
        for (const sibling of siblings) {
          sibling.span = base + (extra > 0 ? 1 : 0);
          if (extra > 0) extra -= 1;
        }
        return rows;
      }
      return rows;
    });
  }

  function moveSectionToPosition(id: HomeSectionId, targetRowId: string, targetIndex: number) {
    updateRows((rows) => {
      const sourceRow = rows.find((row) => row.sections.some((section) => section.id === id));
      if (!sourceRow) return rows;
      const sourceIndex = sourceRow.sections.findIndex((section) => section.id === id);
      const targetRow = rows.find((row) => row.id === targetRowId);
      if (!targetRow) return rows;
      const sameRow = sourceRow.id === targetRow.id;
      const [moving] = sourceRow.sections.splice(sourceIndex, 1);
      let insertIndex = targetIndex;
      if (sameRow && sourceIndex < insertIndex) insertIndex -= 1;
      insertIndex = Math.max(0, Math.min(insertIndex, targetRow.sections.length));
      if (sameRow && insertIndex === sourceIndex) {
        sourceRow.sections.splice(sourceIndex, 0, moving);
        return rows;
      }
      targetRow.sections.splice(insertIndex, 0, moving);
      if (!sameRow) {
        fitRowLayout(targetRow);
        if (sourceRow.sections.length === 0) {
          const remaining = rows.filter((row) => row.id !== sourceRow.id);
          if (remaining.length > 0) return remaining;
        }
        fitRowLayout(sourceRow);
      }
      return rows;
    });
  }

  function moveSectionToRow(id: HomeSectionId, targetRowId: string) {
    const currentRow = homePrefs.rows.find((row) => row.sections.some((section) => section.id === id));
    const target = homePrefs.rows.find((row) => row.id === targetRowId);
    if (!target || !currentRow || currentRow.id === targetRowId) return;
    moveSectionToPosition(id, targetRowId, target.sections.length);
  }

  function detachSectionToOwnRow(id: HomeSectionId) {
    updateRows((rows) => {
      const rowIndex = rows.findIndex((row) => row.sections.some((section) => section.id === id));
      if (rowIndex < 0) return rows;
      const row = rows[rowIndex];
      if (row.sections.length <= 1) return rows;
      const sectionIndex = row.sections.findIndex((section) => section.id === id);
      const [section] = row.sections.splice(sectionIndex, 1);
      section.span = 12;
      fitRowLayout(row);
      const newRow: HomeRowLayout = { id: nextRowId(rows), sections: [section] };
      rows.splice(rowIndex + 1, 0, newRow);
      return rows;
    });
  }

  function addRow(afterRowId?: string) {
    updateRows((rows) => {
      const newRow: HomeRowLayout = { id: nextRowId(rows), sections: [] };
      if (afterRowId) {
        const index = rows.findIndex((row) => row.id === afterRowId);
        if (index >= 0) {
          rows.splice(index + 1, 0, newRow);
          return rows;
        }
      }
      rows.push(newRow);
      return rows;
    });
  }

  function removeRow(rowId: string) {
    updateRows((rows) => {
      if (rows.length <= 1) return rows;
      const row = rows.find((entry) => entry.id === rowId);
      if (!row || row.sections.length > 0) return rows;
      return rows.filter((entry) => entry.id !== rowId);
    });
  }

  function mergeRows(sourceRowId: string, targetRowId: string) {
    if (sourceRowId === targetRowId) return;
    updateRows((rows) => {
      const source = rows.find((row) => row.id === sourceRowId);
      const target = rows.find((row) => row.id === targetRowId);
      if (!source || !target) return rows;
      for (const section of source.sections) {
        if (!target.sections.some((entry) => entry.id === section.id)) {
          target.sections.push({ ...section });
        }
      }
      fitRowLayout(target);
      return rows.filter((row) => row.id !== sourceRowId);
    });
  }

  function splitRow(rowId: string) {
    updateRows((rows) => {
      const rowIndex = rows.findIndex((row) => row.id === rowId);
      if (rowIndex < 0) return rows;
      const row = rows[rowIndex];
      if (row.sections.length <= 1) return rows;
      const generated: HomeRowLayout[] = [];
      for (let index = 0; index < row.sections.length; index++) {
        const section = row.sections[index];
        section.span = 12;
        generated.push({
          id: index === 0 ? row.id : nextRowId([...rows, ...generated]),
          sections: [section],
        });
      }
      rows.splice(rowIndex, 1, ...generated);
      return rows;
    });
  }

  function moveRow(rowId: string, delta: number) {
    updateRows((rows) => {
      const index = rows.findIndex((row) => row.id === rowId);
      const target = index + delta;
      if (index < 0 || target < 0 || target >= rows.length) return rows;
      [rows[index], rows[target]] = [rows[target], rows[index]];
      return rows;
    });
  }

  function moveRowToPosition(rowId: string, targetRowId: string, position: "before" | "after") {
    updateRows((rows) => {
      const sourceIndex = rows.findIndex((row) => row.id === rowId);
      const targetIndex = rows.findIndex((row) => row.id === targetRowId);
      if (sourceIndex < 0 || targetIndex < 0 || sourceIndex === targetIndex) return rows;
      const [moving] = rows.splice(sourceIndex, 1);
      const nextTargetIndex = rows.findIndex((row) => row.id === targetRowId);
      const insertIndex = position === "before" ? nextTargetIndex : nextTargetIndex + 1;
      rows.splice(insertIndex, 0, moving);
      return rows;
    });
  }

  function toggleSectionVisibility(id: HomeSectionId) {
    patchHome((home) => ({
      ...home,
      hiddenSections: home.hiddenSections.includes(id)
        ? home.hiddenSections.filter((entry) => entry !== id)
        : [...home.hiddenSections, id],
    }));
  }

  function resetHomeLayout() {
    closeProps();
    clearDrag();
    patchHome(() => cloneHomePrefs(DEFAULT_PREFERENCES.home));
  }

  function beginActiveDrag() {
    const session = dragSession;
    if (!session) return;
    propsState = null;
    dragState = {
      kind: session.kind,
      id: session.id,
      label: session.label,
      x: session.startX,
      y: session.startY,
      target: null,
    };
  }

  function cancelDragSession() {
    if (dragTimer) {
      clearTimeout(dragTimer);
      dragTimer = undefined;
    }
    dragSession = null;
  }

  function clearDrag() {
    cancelDragSession();
    dragState = null;
  }

  function startDrag(
    event: PointerEvent,
    kind: DragKind,
    id: string,
    immediate = false,
  ) {
    if (!editing) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    if (event.pointerType === "mouse") event.preventDefault();
    event.stopPropagation();
    clearDrag();
    const label =
      kind === "section"
        ? sectionLabels[id as HomeSectionId] ?? "Section"
        : `Row ${homePrefs.rows.findIndex((row) => row.id === id) + 1}`;
    dragSession = {
      kind,
      id,
      label,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
    };
    if (immediate || event.pointerType === "mouse") {
      beginActiveDrag();
    } else {
      dragTimer = setTimeout(() => {
        dragTimer = undefined;
        beginActiveDrag();
      }, 260);
    }
  }

  function rowVisualRect(rowElement: HTMLElement): { top: number; height: number } {
    const rect = rowElement.getBoundingClientRect();
    if (rect.width > 0 || rect.height > 0) return rect;
    let top = Infinity;
    let bottom = -Infinity;
    for (const child of rowElement.querySelectorAll<HTMLElement>(".row-edit-bar, .row-grid > *")) {
      const box = child.getBoundingClientRect();
      if (!box.width && !box.height) continue;
      if (box.top < top) top = box.top;
      if (box.bottom > bottom) bottom = box.bottom;
    }
    if (!Number.isFinite(top) || !Number.isFinite(bottom)) return rect;
    return { top, height: bottom - top };
  }

  function resolveDropTarget(x: number, y: number, drag: DragVisual): DropTarget | null {
    const element = document.elementFromPoint(x, y) as HTMLElement | null;
    if (!element) return null;
    const rowElement = element.closest<HTMLElement>("[data-home-row]");
    if (!rowElement) return null;
    const rowId = rowElement.dataset.homeRow;
    if (!rowId) return null;
    const row = homePrefs.rows.find((entry) => entry.id === rowId);
    if (!row) return null;

    if (drag.kind === "row") {
      if (rowId === drag.id) return null;
      const rect = rowVisualRect(rowElement);
      const position = y < rect.top + rect.height / 2 ? "before" : "after";
      return { kind: "row", rowId, index: 0, position };
    }

    const cellElement = element.closest<HTMLElement>("[data-layout-cell]");
    if (cellElement && rowElement.contains(cellElement)) {
      const sectionId = cellElement.dataset.layoutCell as HomeSectionId;
      if (sectionId === drag.id) return null;
      const index = row.sections.findIndex((section) => section.id === sectionId);
      if (index < 0) return null;
      const rect = cellElement.getBoundingClientRect();
      const before = x < rect.left + rect.width / 2;
      return {
        kind: "section",
        rowId,
        sectionId,
        index: before ? index : index + 1,
        position: before ? "before" : "after",
      };
    }

    return { kind: "row-end", rowId, index: row.sections.length, position: "after" };
  }

  function commitDrop(drag: DragVisual) {
    const target = drag.target;
    if (!target) return;
    if (drag.kind === "section") {
      moveSectionToPosition(drag.id as HomeSectionId, target.rowId, target.index);
    } else {
      moveRowToPosition(drag.id, target.rowId, target.position === "before" ? "before" : "after");
    }
  }

  function sectionPosition(id: HomeSectionId): number {
    return Math.max(0, homePrefs.sectionOrder.indexOf(id));
  }

  function formatTime(ms: number) {
    const totalSeconds = Math.floor((ms || 0) / 1000);
    const m = Math.floor(totalSeconds / 60);
    const s = totalSeconds % 60;
    return `${m}:${s.toString().padStart(2, "0")}`;
  }

  function sourceShort(source: string) {
    return source === "youtube_music" ? "YouTube Music" : source === "spotify" ? "Spotify" : source === "monochrome" ? "Monochrome" : "Local";
  }
</script>

{#snippet renderSection(sectionId: HomeSectionId, sectionIndex: number)}
        {#if sectionId === "hero"}
          {#if heroTrack}
            <section class="hero" class:no-quick={!homePrefs.showQuickActions} aria-label="Continue listening">
              <div
                class="hero-card"
                class:playing={heroIsCurrent && isPlaying}
                role="button"
                tabindex="0"
                aria-label={heroIsCurrent ? `Open player: ${heroTrack.title}` : `Play ${heroTrack.title} by ${heroTrack.artist}`}
                onclick={(e) => openHeroPlayer(e.currentTarget.querySelector(".hero-art"))}
                onkeydown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openHeroPlayer(e.currentTarget.querySelector(".hero-art")); } }}
                style:--hero-color={heroTrack.color || "#1f1f1f"}
              >
                <span class="hero-tint" aria-hidden="true"></span>
                <div class="hero-art" data-mini-origin>
                  {#if heroTrack.thumbnail}
                    <img src={heroTrack.thumbnail} alt="" draggable="false" />
                  {:else}
                    <span class="cover-placeholder"><Icon name="music" size={26} /></span>
                  {/if}
                </div>
                <div class="hero-copy">
                  <span class="hero-eyebrow">{heroIsCurrent ? (isPlaying ? "Now playing" : "Paused") : "Pick up where you left off"}</span>
                  <span class="hero-title">{heroTrack.title}</span>
                  <span
                    class="hero-artist artist-link"
                    role="link"
                    tabindex="0"
                    onclick={(e) => viewArtist(e, heroTrack.artist)}
                    onkeydown={(e) => { if (e.key === "Enter" || e.key === " ") viewArtist(e, heroTrack.artist); }}
                  >{heroTrack.artist}</span>
                </div>
                <div class="hero-actions">
                  <button
                    class="hero-play"
                    aria-label={heroIsCurrent ? (isPlaying ? "Pause" : "Play") : `Play ${heroTrack.title}`}
                    onclick={(e) => { e.stopPropagation(); toggleHeroPlay(); }}
                  >
                    <Icon name={heroIsCurrent && isPlaying ? "pause" : "play"} size={20} />
                  </button>
                </div>
              </div>
              <div class="hero-quick" class:quick-hidden={!homePrefs.showQuickActions}>
                <button class="quick-btn" aria-label="Shuffle play" onclick={shufflePlay}>
                  <Icon name="shuffle" size={18} />
                  <span>Shuffle</span>
                </button>
                <button class="quick-btn" aria-label="Search music" onclick={() => navigate("/search")}>
                  <Icon name="search" size={18} />
                  <span>Search</span>
                </button>
              </div>
            </section>
          {:else if loadError}
            <section class="empty-state">
              <div class="empty-icon"><Icon name="music" size={26} /></div>
              <div class="empty-text">{loadError}</div>
              <div class="empty-hint">Search for a song or open Library to find music.</div>
              <button class="empty-action" onclick={() => navigate("/library")}>Open Library</button>
            </section>
          {:else if editing}
            <div class="section-placeholder">
              <span class="section-placeholder-icon"><Icon name="music" size={22} /></span>
              <span class="section-placeholder-title">Hero</span>
              <span class="section-placeholder-copy">Your latest track or pick-up point appears here.</span>
            </div>
          {/if}
        {:else if sectionId === "playlists"}
          <section class="section" style="--i: {sectionIndex}" aria-label="Playlists">
            <div class="section-header">
              <div class="section-heading">
                <h2 class="section-title">Your playlists</h2>
                {#if visiblePlaylists.length > 0}
                  <span class="section-count">{sortedPlaylists.length}</span>
                {/if}
              </div>
              <button class="link-btn" onclick={() => navigate("/library")}>
                <span>See all</span>
                <Icon name="chevron-right" size={15} />
              </button>
            </div>
            {#if visiblePlaylists.length > 0}
              <div class="pl-grid">
                {#each visiblePlaylists as playlist, i (playlist.id ?? i)}
                  <div
                    class="pl-tile"
                    class:played-recently={playlist.id === newestPlayedId}
                    data-playlist-id={playlist.id}
                    role="button"
                    tabindex="0"
                    aria-label={`Open playlist ${playlist.name}`}
                    onclick={(e) => openPlaylist(playlist, e.currentTarget)}
                    onkeydown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openPlaylist(playlist, e.currentTarget); } }}
                    style:--i={i}
                  >
                    <span class="pl-cover">
                      {#if playlist.thumbnail}
                        <img src={playlist.thumbnail} alt="" draggable="false" />
                      {:else}
                        <span class="cover-placeholder"><Icon name="library" size={22} /></span>
                      {/if}
                    </span>
                    <span class="pl-copy">
                      <span class="pl-name">{playlist.name}</span>
                      <span class="pl-meta">{playlist.track_count ?? 0} songs · {playlist.owner || sourceShort(playlist.source)}</span>
                    </span>
                  </div>
                {/each}
              </div>
            {:else}
              <div class="soft-empty">No playlists yet. Connect an account or import one from Library.</div>
            {/if}
          </section>
        {:else if sectionId === "recent"}
          <section class="section" style="--i: {sectionIndex}" aria-label="Recently played">
            <div class="section-header">
              <div class="section-heading">
                <h2 class="section-title">Recently played</h2>
              </div>
              {#if recent.length > 0}
                <button class="link-btn" onclick={() => navigate("/search")}>
                  <span>Find more</span>
                  <Icon name="chevron-right" size={15} />
                </button>
              {/if}
            </div>
            {#if recent.length > 0 && fluidTheme}
              <FluidGlassCarousel
                ariaLabel="Recently played"
                slides={recentSlides}
                onPlay={playRecentCarousel}
                onSubtitleClick={openRecentArtist}
                onMenu={menuRecentCarousel}
              />
            {:else if recent.length > 0}
              <div class="recent-strip">
                {#each recent as track, i (track.id ?? i)}
                  <div
                    class="recent-card"
                    class:active={activeTrackId === track.id}
                    role="button"
                    tabindex="0"
                    use:trackMenuAction={() => trackMenuOpts(track, recent, i)}
                    aria-label={`Play ${track.title} by ${track.artist}`}
                    onclick={(e) => playTrackItem(track, recent, i, e.currentTarget.querySelector(".recent-cover"))}
                    onkeydown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); playTrackItem(track, recent, i, e.currentTarget.querySelector(".recent-cover")); } }}
                    style:--i={i}
                  >
                    <div class="recent-cover" data-mini-origin>
                      {#if track.thumbnail}
                        <img src={track.thumbnail} alt="" draggable="false" loading="lazy" />
                      {:else}
                        <span class="cover-placeholder"><Icon name="music" size={26} /></span>
                      {/if}
                      <span class="recent-play" aria-hidden="true">
                        {#if activeTrackId === track.id && isPlaying}
                          <span class="eq-bars"><i></i><i></i><i></i></span>
                        {:else}
                          <Icon name="play" size={15} />
                        {/if}
                      </span>
                    </div>
                    <div class="recent-info">
                      <span class="recent-title">{track.title}</span>
                      <span class="recent-artist">
                        <span
                          class="artist-link"
                          role="link"
                          tabindex="0"
                          onclick={(e) => viewArtist(e, track.artist)}
                          onkeydown={(e) => { if (e.key === "Enter" || e.key === " ") viewArtist(e, track.artist); }}
                        >{track.artist}</span>
                      </span>
                    </div>
                  </div>
                {/each}
              </div>
            {:else}
              <div class="soft-empty">Tracks you play will show up here for quick access.</div>
            {/if}
          </section>
        {:else if sectionId === "featured"}
          {#if featured.length > 0}
          <section class="section" style="--i: {sectionIndex}" aria-label="Featured">
            <div class="section-header">
              <div class="section-heading">
                <h2 class="section-title">Featured</h2>
              </div>
              <button class="link-btn" onclick={() => navigate("/library")}>
                <span>Browse all</span>
                <Icon name="chevron-right" size={15} />
              </button>
            </div>
            {#if fluidTheme}
              <FluidGlassCarousel
                ariaLabel="Featured"
                slides={featuredSlides}
                onPlay={playFeaturedCarousel}
                onSubtitleClick={openFeaturedArtist}
                onMenu={menuFeaturedCarousel}
              />
            {:else}
            <div class="featured-strip">
              {#each featured as track, i (track.id ?? i)}
                <div
                  class="featured-card"
                  class:active={activeTrackId === track.id}
                  role="button"
                  tabindex="0"
                  use:trackMenuAction={() => trackMenuOpts(track, featured, i)}
                  aria-label={`Play ${track.title} by ${track.artist}`}
                  onclick={(e) => playTrackItem(track, featured, i, e.currentTarget.querySelector(".featured-cover"))}
                  onkeydown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); playTrackItem(track, featured, i, e.currentTarget.querySelector(".featured-cover")); } }}
                  style:--i={i}
                >
                  <div class="featured-cover" data-mini-origin>
                    {#if track.thumbnail}
                      <img src={track.thumbnail} alt="" draggable="false" loading="lazy" />
                    {:else}
                      <span class="cover-placeholder"><Icon name="music" size={28} /></span>
                    {/if}
                    <span class="featured-play" aria-hidden="true">
                      <Icon name={activeTrackId === track.id && isPlaying ? "pause" : "play"} size={16} />
                    </span>
                  </div>
                  <div class="featured-info">
                    <span class="featured-title">{track.title}</span>
                    <span class="featured-artist">
                      <span
                        class="artist-link"
                        role="link"
                        tabindex="0"
                        onclick={(e) => viewArtist(e, track.artist)}
                        onkeydown={(e) => { if (e.key === "Enter" || e.key === " ") viewArtist(e, track.artist); }}
                      >{track.artist}</span>
                    </span>
                    {#if track.duration_ms}
                      <span class="featured-time">{formatTime(track.duration_ms)}</span>
                    {/if}
                  </div>
                </div>
              {/each}
            </div>
            {/if}
          </section>
          {:else if editing}
            <div class="section-placeholder">
              <span class="section-placeholder-icon"><Icon name="music" size={22} /></span>
              <span class="section-placeholder-title">Featured</span>
              <span class="section-placeholder-copy">Featured tracks will show up here once loaded.</span>
            </div>
          {/if}
        {:else if sectionId === "offline"}
          <section class="section" style="--i: {sectionIndex}" aria-label="Offline songs">
            <div class="section-header">
              <div class="section-heading">
                <h2 class="section-title">Offline songs</h2>
                {#if completedOffline.length > 0}
                  <span class="section-count">{completedOffline.length}</span>
                {/if}
              </div>
              {#if completedOffline.length > 0}
                <button class="link-btn" onclick={openOfflineManager}>
                  <span>Manage offline</span>
                  <Icon name="chevron-right" size={15} />
                </button>
              {/if}
            </div>
            {#if completedOffline.length > 0 && fluidTheme}
              <FluidGlassCarousel
                ariaLabel="Offline songs"
                slides={offlineSlides}
                onPlay={playOfflineCarousel}
                onSubtitleClick={openOfflineArtist}
                onMenu={menuOfflineCarousel}
              />
            {:else if completedOffline.length > 0}
              <div class="recent-strip offline-strip">
                {#each visibleOffline as track, i (track.id)}
                  <div
                    class="recent-card offline-card"
                    class:active={activeTrackId === track.id}
                    role="button"
                    tabindex="0"
                    aria-label={`Play ${track.title} by ${track.artist}`}
                    onclick={(e) => playOfflineTrack(track, i, e.currentTarget.querySelector(".offline-cover"))}
                    onkeydown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); playOfflineTrack(track, i, e.currentTarget.querySelector(".offline-cover")); } }}
                    style:--i={i}
                  >
                    <div class="recent-cover offline-cover" data-mini-origin>
                      {#if track.thumbnail}
                        <img src={track.thumbnail} alt="" draggable="false" loading="lazy" />
                      {:else}
                        <span class="cover-placeholder"><Icon name="music" size={26} /></span>
                      {/if}
                      <span class="offline-tag">
                        <Icon name="download-done" size={11} />
                        Offline
                      </span>
                      <span class="recent-play" aria-hidden="true">
                        {#if activeTrackId === track.id && isPlaying}
                          <span class="eq-bars"><i></i><i></i><i></i></span>
                        {:else}
                          <Icon name="play" size={15} />
                        {/if}
                      </span>
                    </div>
                    <div class="recent-info">
                      <span class="recent-title">{track.title}</span>
                      <span class="recent-artist">{track.artist || "Unknown artist"}</span>
                    </div>
                  </div>
                {/each}
                {#if offlineHasMore}
                  <button
                    type="button"
                    class="offline-more"
                    onclick={openOfflineManager}
                    aria-label={`Open all ${completedOffline.length} offline songs`}
                  >
                    <span class="offline-more-icon"><Icon name="cloud-download" size={22} /></span>
                    <span class="offline-more-title">View all</span>
                    <span class="offline-more-count">{completedOffline.length} offline</span>
                  </button>
                {/if}
              </div>
            {:else if editing}
              <div class="section-placeholder">
                <span class="section-placeholder-icon"><Icon name="cloud-download" size={22} /></span>
                <span class="section-placeholder-title">Offline songs</span>
                <span class="section-placeholder-copy">Downloaded songs will show up here, with tools to manage them.</span>
              </div>
            {/if}
          </section>
        {/if}
{/snippet}


{#snippet rowEditBar(row: HomeRowLayout, rowIndex: number)}
    <div class="row-edit-bar">
      <button
        type="button"
        class="row-grip"
        aria-label={`Drag Row ${rowIndex + 1}`}
        onpointerdown={(event) => startDrag(event, "row", row.id, true)}
      >
        <Icon name="reorder-three" size={16} />
      </button>
      <span class="row-edit-title">Row {rowIndex + 1}</span>
      <span class="row-edit-count">{row.sections.length} {row.sections.length === 1 ? "section" : "sections"}</span>
      <span class="row-edit-spacer"></span>
      <button
        type="button"
        class="cell-tool"
        aria-label={`Move Row ${rowIndex + 1} up`}
        disabled={rowIndex === 0}
        onclick={() => moveRow(row.id, -1)}
      >
        <Icon name="chevron-up" size={14} />
      </button>
      <button
        type="button"
        class="cell-tool"
        aria-label={`Move Row ${rowIndex + 1} down`}
        disabled={rowIndex === homePrefs.rows.length - 1}
        onclick={() => moveRow(row.id, 1)}
      >
        <Icon name="chevron-down" size={14} />
      </button>
      <button
        type="button"
        class="cell-tool"
        data-props-trigger
        aria-label={`Row ${rowIndex + 1} properties`}
        aria-haspopup="dialog"
        onclick={(event) => openRowPropsFromControl(event, row.id)}
      >
        <Icon name="sliders" size={14} />
      </button>
    </div>
{/snippet}

<div
  class="home-view"
  class:editing
  class:card-compact={homePrefs.cardSize === "compact"}
  class:card-cozy={homePrefs.cardSize === "cozy"}
  class:card-spacious={homePrefs.cardSize === "spacious"}
  class:hero-compact={homePrefs.heroSize === "compact"}
  class:hero-default={homePrefs.heroSize === "default"}
  class:hero-large={homePrefs.heroSize === "large"}
  class:playlist-list={homePrefs.playlistStyle === "list"}
  class:round-art={homePrefs.roundArt}
  style="--home-columns: {homePrefs.columns}"
  bind:this={homeRoot}
>
  <header class="home-head" class:scrolled={scrolled}>
    <div class="home-head-row">
      <button class="brand-btn" aria-label="Scroll to top" onclick={scrollTop}>
        <img class="brand-logo" src="/cherub.png" alt="" draggable="false" />
        <span class="brand-copy">
          <span class="brand-title dot-display">Divine</span>
          <span class="brand-sub">{greeting}</span>
        </span>
      </button>
      <div class="head-actions">
        {#if !isAuthenticated}
          <button
            class="head-pill"
            disabled={editing}
            onclick={() => { if (!editing) setRoute("/login"); }}
          >Log in</button>
        {/if}
        <button
          class="head-btn"
          class:active={editing}
          aria-label={editing ? "Exit inline edit mode" : "Edit home inline"}
          aria-pressed={editing}
          title={editing ? "Exit inline edit mode" : "Edit home inline"}
          onclick={() => toggleEditing()}
        >
          <Icon name="pencil" size={19} />
        </button>
        <button
          class="head-btn"
          aria-label="Search"
          disabled={editing}
          onclick={() => { if (!editing) setRoute("/search"); }}
        >
          <Icon name="search" size={20} />
        </button>
        <button
          class="head-btn"
          aria-label="Profile"
          disabled={editing}
          onclick={() => { if (!editing) profileOpen = true; }}
        >
          <Icon name="user" size={20} />
        </button>
      </div>
    </div>
    <UpdateNotice />
  </header>

  {#if editing}
    <section class="edit-bar" aria-label="Inline home editor">
      <div class="edit-bar-main">
        <div class="edit-bar-title">
          <Icon name="pencil" size={16} />
          <span>Inline edit mode</span>
        </div>
        <p class="edit-bar-hint">
          Drag a section or row to move it (hold on touch) · Right-click for properties
        </p>
      </div>
      <div class="edit-bar-actions">
        <button
          type="button"
          class="editor-btn"
          onclick={() => {
            addRow();
            showToast("Empty row added at the bottom.");
          }}
        >
          <Icon name="plus" size={15} />
          <span>Add row</span>
        </button>
        <button type="button" class="editor-btn" onclick={resetHomeLayout}>Reset</button>
        <button type="button" class="editor-btn done" onclick={() => toggleEditing(false)}>
          <Icon name="check" size={15} />
          <span>Done</span>
        </button>
      </div>
    </section>
  {/if}

  {#if loading && !bootOverlay}
    <div class="home-loading" aria-live="polite">
      <div class="home-loading-card-host" bind:this={loadingCardEl}>
        <FluidGlassLoadingCard label="Loading..." />
      </div>
    </div>
  {:else}
    <div class="home-rows" class:is-editing={editing} class:is-dragging={!!dragState}>
      {#each homePrefs.rows as row, rowIndex (row.id)}
        {@const visibleCount = row.sections.filter((section) => !homePrefs.hiddenSections.includes(section.id) && sectionAvailable(section.id)).length}
        <div
          class="home-row"
          class:is-editing={editing}
          class:is-empty={visibleCount === 0}
          class:is-dragged={dragState?.kind === "row" && dragState.id === row.id}
          class:is-drop-row={!!dragState?.target && dragState.target.rowId === row.id}
          class:drop-row-end={dragState?.kind === "section" && dragState.target?.kind === "row-end" && dragState.target.rowId === row.id}
          class:drop-before={dragState?.kind === "row" && dragState.target?.kind === "row" && dragState.target.rowId === row.id && dragState.target.position === "before"}
          class:drop-after={dragState?.kind === "row" && dragState.target?.kind === "row" && dragState.target.rowId === row.id && dragState.target.position === "after"}
          role="group"
          aria-label={`Home row ${rowIndex + 1}`}
          data-home-row={row.id}
          oncontextmenu={(event) => { if (editing && !dragSession && !dragState) openRowProps(event, row.id); }}
        >
          {#if editing && (!desktopWide || row.sections.length === 0)}
            {@render rowEditBar(row, rowIndex)}
          {/if}
          <div class="row-grid">
            {#each row.sections as item (item.id)}
              {@const isHidden = homePrefs.hiddenSections.includes(item.id)}
              {@const isAvailable = sectionAvailable(item.id)}
              {#if isAvailable && (editing || !isHidden)}
                <div
                  class="layout-cell"
                  class:is-editing={editing}
                  class:is-hidden-section={isHidden}
                  class:is-dragged={dragState?.kind === "section" && dragState.id === item.id}
                  class:drop-before={dragState?.kind === "section" && dragState.target?.kind === "section" && dragState.target.sectionId === item.id && dragState.target.position === "before"}
                  class:drop-after={dragState?.kind === "section" && dragState.target?.kind === "section" && dragState.target.sectionId === item.id && dragState.target.position === "after"}
                  role="group"
                  aria-label={sectionLabels[item.id]}
                  data-layout-cell={item.id}
                  style:--span={item.span}
                  oncontextmenu={(event) => { if (editing && !dragSession && !dragState) openSectionProps(event, item.id); }}
                >
                  {#if editing}
                    {#if desktopWide && row.sections.length > 0 && row.sections[0].id === item.id}
                      {@render rowEditBar(row, rowIndex)}
                    {/if}
                    <div class="cell-edit-bar">
                      <button
                        type="button"
                        class="cell-grip"
                        aria-label={`Drag ${sectionLabels[item.id]}`}
                        onpointerdown={(event) => startDrag(event, "section", item.id, true)}
                      >
                        <Icon name="reorder-three" size={15} />
                      </button>
                      <span class="cell-edit-name">{sectionLabels[item.id]}</span>
                      {#if isHidden}
                        <span class="cell-hidden-flag">Hidden</span>
                      {/if}
                      <span class="cell-edit-spacer"></span>
                      <button
                        type="button"
                        class="cell-tool"
                        aria-label={`Move ${sectionLabels[item.id]} up`}
                        disabled={homePrefs.sectionOrder.indexOf(item.id) === 0}
                        onclick={() => moveSection(item.id, -1)}
                      >
                        <Icon name="chevron-up" size={14} />
                      </button>
                      <button
                        type="button"
                        class="cell-tool"
                        aria-label={`Move ${sectionLabels[item.id]} down`}
                        disabled={homePrefs.sectionOrder.indexOf(item.id) === homePrefs.sectionOrder.length - 1}
                        onclick={() => moveSection(item.id, 1)}
                      >
                        <Icon name="chevron-down" size={14} />
                      </button>
                      <button
                        type="button"
                        class="cell-tool"
                        data-props-trigger
                        aria-label={`${sectionLabels[item.id]} properties`}
                        aria-haspopup="dialog"
                        onclick={(event) => openSectionPropsFromControl(event, item.id)}
                      >
                        <Icon name="sliders" size={14} />
                      </button>
                    </div>
                  {/if}
                  <div class="cell-body" inert={editing}>
                    {@render renderSection(item.id, sectionPosition(item.id))}
                  </div>
                  {#if editing}
                    <div
                      class="cell-shield"
                      aria-hidden="true"
                      onpointerdown={(event) => startDrag(event, "section", item.id, false)}
                    ></div>
                  {/if}
                </div>
              {/if}
            {/each}
            {#if editing && row.sections.length === 0}
              <div class="row-empty-drop">
                <Icon name="plus" size={18} />
                <span>Empty row — drag a section here</span>
              </div>
            {/if}
          </div>
        </div>
      {/each}
    </div>

    {#if !editing && !heroTrack && visiblePlaylists.length === 0 && recent.length === 0 && featured.length === 0 && completedOffline.length === 0 && !loadError}
      <section class="empty-state">
        <div class="empty-icon"><Icon name="music" size={26} /></div>
        <div class="empty-text">Your music lives here</div>
        <div class="empty-hint">Connect Google or Spotify in Library, or search for a song to start.</div>
        <button class="empty-action" onclick={() => setRoute("/search")}>Search music</button>
      </section>
    {/if}
  {/if}

  {#if propsState?.kind === "section" && propsSection}
    {@const sectionId = propsState.id}
    {@const info = propsSection}
    <div
      class="props-popover"
      data-props-popover
      role="dialog"
      aria-label={`${sectionLabels[sectionId]} properties`}
      style:left="{propsPos.x}px"
      style:top="{propsPos.y}px"
    >
      <div class="props-head">
        <span class="props-title">{sectionLabels[sectionId]}</span>
        <button type="button" class="props-close" aria-label="Close properties" onclick={closeProps}>
          <Icon name="close" size={15} />
        </button>
      </div>
      <div class="props-body">
        <div class="props-toggle-row">
          <span>Visible on Home</span>
          {#if fluidTheme}
            <FluidSwitch
              checked={!info.hidden}
              onChange={() => toggleSectionVisibility(sectionId)}
              label={`Show ${sectionLabels[sectionId]}`}
            />
          {:else}
            <button
              type="button"
              class="switch"
              role="switch"
              aria-checked={!info.hidden}
              aria-label={`Show ${sectionLabels[sectionId]}`}
              onclick={() => toggleSectionVisibility(sectionId)}
            ></button>
          {/if}
        </div>

        {#if info.row.sections.length > 1}
          <div class="props-field">
            <span class="props-label">Width in row</span>
            <div class="seg" role="group" aria-label={`${sectionLabels[sectionId]} width`}>
              {#each sectionWidthOptions as option (option.value)}
                <button
                  type="button"
                  class="seg-btn"
                  class:selected={info.section.span === option.value}
                  aria-pressed={info.section.span === option.value}
                  onclick={() => {
                    if (option.value >= 12) {
                      detachSectionToOwnRow(sectionId);
                    } else {
                      setSectionSpan(sectionId, option.value);
                    }
                  }}
                >
                  {option.label}
                </button>
              {/each}
            </div>
          </div>
        {:else}
          <div class="props-note">Full row width. Merge another section into this row to size it.</div>
        {/if}

        <div class="props-field">
          <span class="props-label">Row placement</span>
          {#if fluidTheme}
            <FluidGlassSelect
              label={`Row for ${sectionLabels[sectionId]}`}
              value={info.row.id}
              width="100%"
              options={homePrefs.rows.map((row, index) => ({
                value: row.id,
                label: `Row ${index + 1} · ${row.sections.length} ${row.sections.length === 1 ? "section" : "sections"}`,
              }))}
              onChange={(value) => moveSectionToRow(sectionId, value)}
            />
          {:else}
            <select
              class="props-select"
              value={info.row.id}
              aria-label={`Row for ${sectionLabels[sectionId]}`}
              onchange={(event) => moveSectionToRow(sectionId, event.currentTarget.value)}
            >
              {#each homePrefs.rows as row, index (row.id)}
                <option value={row.id}>Row {index + 1} · {row.sections.length} {row.sections.length === 1 ? "section" : "sections"}</option>
              {/each}
            </select>
          {/if}
        </div>

        <div class="props-field">
          <span class="props-label">Reorder</span>
          <div class="props-row-buttons">
            <button
              type="button"
              class="props-btn"
              disabled={propsSectionPosition <= 0}
              onclick={() => moveSection(sectionId, -1)}
            >
              <Icon name="chevron-up" size={14} />
              <span>Move up</span>
            </button>
            <button
              type="button"
              class="props-btn"
              disabled={propsSectionPosition >= homePrefs.sectionOrder.length - 1}
              onclick={() => moveSection(sectionId, 1)}
            >
              <Icon name="chevron-down" size={14} />
              <span>Move down</span>
            </button>
          </div>
        </div>

        {#if info.row.sections.length > 1}
          <button type="button" class="props-btn full" onclick={() => detachSectionToOwnRow(sectionId)}>
            <span>Move to its own row</span>
          </button>
        {/if}

        {#if sectionId === "hero"}
          <div class="props-field">
            <span class="props-label">Hero size</span>
            <div class="seg" role="group" aria-label="Hero size">
              {#each heroSizeOptions as option (option.value)}
                <button
                  type="button"
                  class="seg-btn"
                  class:selected={homePrefs.heroSize === option.value}
                  aria-pressed={homePrefs.heroSize === option.value}
                  onclick={() => setHomePref("heroSize", option.value)}
                >
                  {option.label}
                </button>
              {/each}
            </div>
          </div>
          <div class="props-toggle-row">
            <span>Quick actions</span>
            {#if fluidTheme}
              <FluidSwitch
                checked={homePrefs.showQuickActions}
                onChange={(next) => setHomePref("showQuickActions", next)}
                label="Show quick actions"
              />
            {:else}
              <button
                type="button"
                class="switch"
                role="switch"
                aria-checked={homePrefs.showQuickActions}
                aria-label="Show quick actions"
                onclick={() => setHomePref("showQuickActions", !homePrefs.showQuickActions)}
              ></button>
            {/if}
          </div>
        {:else if sectionId === "playlists"}
          <div class="props-field">
            <span class="props-label">Playlist layout</span>
            <div class="seg" role="group" aria-label="Playlist layout">
              <button
                type="button"
                class="seg-btn"
                class:selected={homePrefs.playlistStyle === "grid"}
                aria-pressed={homePrefs.playlistStyle === "grid"}
                onclick={() => setHomePref("playlistStyle", "grid")}
              >
                <Icon name="grid" size={13} />
                <span>Grid</span>
              </button>
              <button
                type="button"
                class="seg-btn"
                class:selected={homePrefs.playlistStyle === "list"}
                aria-pressed={homePrefs.playlistStyle === "list"}
                onclick={() => setHomePref("playlistStyle", "list")}
              >
                <Icon name="list" size={13} />
                <span>List</span>
              </button>
            </div>
          </div>
          {#if homePrefs.playlistStyle === "grid"}
            <div class="props-field">
              <span class="props-label">Playlist columns</span>
              <div class="seg" role="group" aria-label="Playlist columns">
                {#each columnOptions as count (count)}
                  <button
                    type="button"
                    class="seg-btn"
                    class:selected={homePrefs.columns === count}
                    aria-pressed={homePrefs.columns === count}
                    aria-label={`${count} column${count === 1 ? "" : "s"}`}
                    onclick={() => setHomePref("columns", count)}
                  >
                    {count}
                  </button>
                {/each}
              </div>
            </div>
          {/if}
        {:else if sectionId === "recent" || sectionId === "featured"}
          <div class="props-field">
            <span class="props-label">Card size</span>
            <div class="seg" role="group" aria-label="Card size">
              {#each cardSizeOptions as option (option.value)}
                <button
                  type="button"
                  class="seg-btn"
                  class:selected={homePrefs.cardSize === option.value}
                  aria-pressed={homePrefs.cardSize === option.value}
                  onclick={() => setHomePref("cardSize", option.value)}
                >
                  {option.label}
                </button>
              {/each}
            </div>
          </div>
          <div class="props-toggle-row">
            <span>Round album art</span>
            {#if fluidTheme}
              <FluidSwitch
                checked={homePrefs.roundArt}
                onChange={(next) => setHomePref("roundArt", next)}
                label="Round album art"
              />
            {:else}
              <button
                type="button"
                class="switch"
                role="switch"
                aria-checked={homePrefs.roundArt}
                aria-label="Round album art"
                onclick={() => setHomePref("roundArt", !homePrefs.roundArt)}
              ></button>
            {/if}
          </div>
        {/if}
      </div>
    </div>
  {:else if propsState?.kind === "row" && propsRow}
    {@const rowInfo = propsRow}
    {@const sectionCount = rowInfo.row.sections.length}
    <div
      class="props-popover"
      data-props-popover
      role="dialog"
      aria-label={`Row ${rowInfo.index + 1} properties`}
      style:left="{propsPos.x}px"
      style:top="{propsPos.y}px"
    >
      <div class="props-head">
        <span class="props-title">Row {rowInfo.index + 1}</span>
        <button type="button" class="props-close" aria-label="Close properties" onclick={closeProps}>
          <Icon name="close" size={15} />
        </button>
      </div>
      <div class="props-body">
        <div class="props-note">
          {sectionCount} {sectionCount === 1 ? "section" : "sections"} in this row.
        </div>
        <div class="props-field">
          <span class="props-label">Reorder row</span>
          <div class="props-row-buttons">
            <button
              type="button"
              class="props-btn"
              disabled={rowInfo.index === 0}
              onclick={() => moveRow(rowInfo.row.id, -1)}
            >
              <Icon name="chevron-up" size={14} />
              <span>Move up</span>
            </button>
            <button
              type="button"
              class="props-btn"
              disabled={rowInfo.index >= homePrefs.rows.length - 1}
              onclick={() => moveRow(rowInfo.row.id, 1)}
            >
              <Icon name="chevron-down" size={14} />
              <span>Move down</span>
            </button>
          </div>
        </div>

        {#if rowInfo.others.length > 0}
          <div class="props-field">
            <span class="props-label">Merge into another row</span>
            {#if fluidTheme}
              <FluidGlassSelect
                label={`Merge Row ${rowInfo.index + 1} into another row`}
                value=""
                placeholder="Choose a row…"
                width="100%"
                options={rowInfo.others.map((entry) => ({
                  value: entry.row.id,
                  label: `Row ${entry.index + 1} · ${entry.row.sections.length} ${entry.row.sections.length === 1 ? "section" : "sections"}`,
                }))}
                onChange={(targetRowId) => {
                  if (!targetRowId) return;
                  mergeRows(rowInfo.row.id, targetRowId);
                  closeProps();
                }}
              />
            {:else}
              <select
                class="props-select"
                value=""
                aria-label={`Merge Row ${rowInfo.index + 1} into another row`}
                onchange={(event) => {
                  const targetRowId = event.currentTarget.value;
                  if (!targetRowId) return;
                  mergeRows(rowInfo.row.id, targetRowId);
                  closeProps();
                }}
              >
                <option value="">Choose a row…</option>
                {#each rowInfo.others as entry (entry.row.id)}
                  <option value={entry.row.id}>
                    Row {entry.index + 1} · {entry.row.sections.length} {entry.row.sections.length === 1 ? "section" : "sections"}
                  </option>
                {/each}
              </select>
            {/if}
          </div>
        {/if}

        {#if sectionCount > 1}
          <button
            type="button"
            class="props-btn full"
            onclick={() => {
              splitRow(rowInfo.row.id);
              closeProps();
            }}
          >
            <span>Split into separate rows</span>
          </button>
        {/if}

        <button
          type="button"
          class="props-btn full"
          onclick={() => {
            addRow(rowInfo.row.id);
            closeProps();
          }}
        >
          <Icon name="plus" size={15} />
          <span>Add row below</span>
        </button>

        <button
          type="button"
          class="props-btn full danger"
          disabled={sectionCount > 0 || homePrefs.rows.length <= 1}
          onclick={() => {
            removeRow(rowInfo.row.id);
            closeProps();
          }}
        >
          <Icon name="trash" size={15} />
          <span>Delete empty row</span>
        </button>
        {#if sectionCount > 0}
          <div class="props-note">Move or merge the sections out before deleting this row.</div>
        {/if}
      </div>
    </div>
  {/if}

  {#if dragState}
    <div
      class="drag-ghost"
      style:left="{dragState.x}px"
      style:top="{dragState.y}px"
      aria-hidden="true"
    >
      <Icon name={dragState.kind === "row" ? "queue" : "reorder-three"} size={15} />
      <span>{dragState.label}</span>
      {#if dragState.target}
        <span class="drag-ghost-target">
          {`Row ${homePrefs.rows.findIndex((row) => row.id === dragState.target?.rowId) + 1}`}
        </span>
      {/if}
    </div>
  {/if}

  {#if toast}
    <div class="home-toast" role="status">{toast}</div>
  {/if}
</div>

<ProfileOverlay open={profileOpen} onClose={() => (profileOpen = false)} />

<style>
  .home-view {
    position: relative;
    padding: 0 16px 230px;
    max-width: 1040px;
    margin: 0 auto;
  }

  /* Floating scroll-edge header */
  .home-head {
    position: sticky;
    top: 0;
    z-index: 20;
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 8px;
    margin: 0 -16px;
    padding: calc(10px + env(safe-area-inset-top, 0px)) 16px 10px;
    background: transparent;
    border-bottom: 1px solid transparent;
    transition: background-color 220ms ease, border-color 220ms ease, backdrop-filter 220ms ease;
  }

  .home-head-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    min-width: 0;
  }

  .home-head.scrolled {
    background: var(--scrolled-header);
    backdrop-filter: blur(calc(22px * var(--bg-blur-scale, 1))) saturate(1.25);
    -webkit-backdrop-filter: blur(calc(22px * var(--bg-blur-scale, 1))) saturate(1.25);
    border-bottom-color: var(--chrome-fill);
  }

  .brand-btn {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
    padding: 2px 4px 2px 0;
    border: none;
    background: transparent;
    color: inherit;
    cursor: pointer;
    border-radius: 12px;
    transition: transform 120ms cubic-bezier(0.2, 0, 0, 1), opacity 140ms ease;
  }

  .brand-btn:active {
    transform: scale(0.96);
  }

  .brand-logo {
    width: 34px;
    height: 34px;
    display: block;
    object-fit: contain;
    flex-shrink: 0;
    background: transparent;
    border: none;
    border-radius: 0;
    box-shadow: none;
  }

  .brand-copy {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    line-height: 1.05;
    min-width: 0;
  }

  .brand-title {
    font-size: 23px;
    font-weight: 800;
    letter-spacing: -0.3px;
  }

  .brand-sub {
    font-size: 12px;
    font-weight: 600;
    color: var(--text-2, #8c8c87);
    margin-top: 2px;
  }

  .head-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
  }

  .head-btn {
    width: 40px;
    height: 40px;
    display: flex;
    align-items: center;
    justify-content: center;
    border: 1px solid var(--chrome-fill-strong);
    border-radius: 50%;
    background: var(--chrome-fill);
    color: var(--text, #f2f2ee);
    cursor: pointer;
    transition: transform 120ms cubic-bezier(0.2, 0, 0, 1), background-color 160ms ease;
  }

  .head-btn:active {
    transform: scale(0.9);
    background: var(--chrome-fill-stronger);
  }

  .head-btn.active {
    background: var(--accent, #f2f2ee);
    color: var(--on-accent, #0a0a0a);
    border-color: transparent;
  }

  .head-pill {
    min-height: 36px;
    padding: 0 14px;
    border: none;
    border-radius: 18px;
    background: var(--accent, #f2f2ee);
    color: var(--on-accent, #0a0a0a);
    font-size: 14px;
    font-weight: 700;
    cursor: pointer;
  }

  .head-pill:disabled,
  .head-btn:disabled {
    opacity: 0.35;
    cursor: default;
    transform: none;
  }

  @media (hover: hover) and (pointer: fine) {
    .head-btn:hover {
      background: var(--chrome-fill-stronger);
    }

    .head-btn.active:hover {
      background: var(--accent, #f2f2ee);
    }
  }

  /* Inline home editor */
  .edit-bar {
    position: sticky;
    top: calc(60px + env(safe-area-inset-top, 0px));
    z-index: 18;
    margin: 8px 0 18px;
    padding: 12px 14px;
    border-radius: 20px;
    border: 1px solid var(--chrome-fill-strong);
    background: var(--popover-gradient);
    box-shadow: 0 16px 36px rgba(0, 0, 0, 0.4), inset 0 1px 0 var(--chrome-fill);
    backdrop-filter: blur(calc(18px * var(--bg-blur-scale, 1)));
    -webkit-backdrop-filter: blur(calc(18px * var(--bg-blur-scale, 1)));
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
    animation: rise 280ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
  }

  .edit-bar-main {
    display: flex;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
    flex: 1 1 200px;
  }

  .edit-bar-title {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 14px;
    font-weight: 800;
  }

  .edit-bar-hint {
    margin: 0;
    font-size: 12px;
    line-height: 1.35;
    color: var(--text-2, #8c8c87);
  }

  .edit-bar-actions {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }

  .editor-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    min-height: 34px;
    padding: 0 12px;
    border-radius: 12px;
    border: 1px solid var(--chrome-fill-strong);
    background: var(--chrome-fill);
    color: var(--text, #f2f2ee);
    font-size: 13px;
    font-weight: 700;
    cursor: pointer;
    transition: transform 120ms cubic-bezier(0.2, 0, 0, 1), background-color 160ms ease;
  }

  .editor-btn:active {
    transform: scale(0.96);
  }

  .editor-btn.done {
    background: var(--accent, #f2f2ee);
    color: var(--on-accent, #0a0a0a);
    border-color: transparent;
  }

  @media (hover: hover) and (pointer: fine) {
    .editor-btn:hover {
      background: var(--chrome-fill-stronger);
    }

    .editor-btn.done:hover {
      background: var(--accent, #f2f2ee);
    }
  }

  .seg {
    display: flex;
    flex-wrap: wrap;
    gap: 3px;
    padding: 3px;
    border-radius: 12px;
    background: var(--chrome-fill-soft);
    border: 1px solid var(--chrome-fill);
  }

  .seg-btn {
    flex: 1;
    min-width: 0;
    min-height: 30px;
    padding: 0 8px;
    border: none;
    border-radius: 9px;
    background: transparent;
    color: var(--text-2, #a4a49e);
    font-size: 12px;
    font-weight: 700;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    white-space: nowrap;
    cursor: pointer;
    transition: background-color 140ms ease, color 140ms ease;
  }

  .seg-btn.selected {
    background: var(--chrome-fill-stronger);
    color: var(--text, #f2f2ee);
    box-shadow: inset 0 1px 0 var(--chrome-fill-strong);
  }

  .switch {
    position: relative;
    width: 40px;
    height: 24px;
    padding: 0;
    flex-shrink: 0;
    border: none;
    border-radius: 12px;
    background: var(--chrome-fill-stronger);
    cursor: pointer;
    transition: background-color 160ms ease;
  }

  .switch::after {
    content: "";
    position: absolute;
    top: 3px;
    left: 3px;
    width: 18px;
    height: 18px;
    border-radius: 50%;
    background: var(--accent);
    transition: transform 160ms cubic-bezier(0.2, 0, 0, 1), background-color 160ms ease;
  }

  .switch[aria-checked="true"] {
    background: var(--accent, #f2f2ee);
  }

  .switch[aria-checked="true"]::after {
    transform: translateX(16px);
    background: var(--on-accent, #0a0a0a);
  }

  .home-rows {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .home-row {
    position: relative;
    min-width: 0;
    border-radius: 22px;
    transition: background-color 160ms ease, box-shadow 160ms ease, opacity 160ms ease;
  }

  .home-view:not(.editing) .home-row.is-empty {
    display: none;
  }

  .home-row.is-editing {
    margin: 0 -10px 22px;
    padding: 10px;
    border: 1px solid var(--chrome-fill);
    background: var(--chrome-fill-soft);
  }

  .home-row.is-editing.is-dragged {
    opacity: 0.4;
  }

  .row-grid {
    display: grid;
    grid-template-columns: repeat(12, minmax(0, 1fr));
    gap: 0 20px;
    align-items: start;
    min-width: 0;
  }

  .layout-cell {
    position: relative;
    min-width: 0;
    grid-column: span var(--span, 12);
    border-radius: 22px;
  }

  .layout-cell.is-editing {
    outline: 1.5px dashed var(--chrome-border-strong);
    outline-offset: 6px;
    padding-bottom: 4px;
  }

  .layout-cell.is-editing.is-hidden-section {
    outline-color: var(--chrome-fill-strong);
  }

  .layout-cell.is-editing.is-hidden-section .cell-body {
    opacity: 0.38;
    filter: grayscale(0.65);
  }

  .layout-cell.is-editing.is-dragged {
    opacity: 0.3;
  }

  .layout-cell.is-editing .cell-body {
    pointer-events: none;
    user-select: none;
  }

  .cell-edit-bar {
    position: relative;
    z-index: 5;
    display: flex;
    align-items: center;
    gap: 4px;
    min-height: 32px;
    margin-bottom: 6px;
    padding: 2px;
    pointer-events: none;
  }

  .cell-edit-bar button {
    pointer-events: auto;
  }

  .cell-edit-name {
    font-size: 12px;
    font-weight: 800;
    letter-spacing: 0.01em;
    padding: 0 4px;
    color: var(--text, #f2f2ee);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    min-width: 0;
  }

  .cell-hidden-flag {
    flex-shrink: 0;
    padding: 2px 6px;
    border-radius: 6px;
    background: var(--chrome-fill-strong);
    color: var(--text-2, #a4a49e);
    font-size: 10px;
    font-weight: 800;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .cell-edit-spacer,
  .row-edit-spacer {
    flex: 1;
    min-width: 4px;
  }

  .row-edit-bar {
    position: relative;
    z-index: 5;
    display: flex;
    align-items: center;
    gap: 4px;
    min-height: 32px;
    margin-bottom: 6px;
    padding: 2px 4px;
  }

  .row-edit-title {
    font-size: 12px;
    font-weight: 800;
    letter-spacing: 0.01em;
    color: var(--text, #f2f2ee);
    white-space: nowrap;
  }

  .row-edit-count {
    font-size: 11px;
    font-weight: 600;
    color: var(--text-2, #8c8c87);
    white-space: nowrap;
  }

  .cell-grip,
  .row-grip,
  .cell-tool {
    width: 28px;
    height: 28px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    border: none;
    border-radius: 8px;
    background: var(--chrome-fill-strong);
    color: var(--text, #f2f2ee);
    cursor: pointer;
    transition: background-color 140ms ease, opacity 140ms ease, transform 120ms ease;
  }

  .cell-grip,
  .row-grip {
    cursor: grab;
    touch-action: none;
  }

  .cell-grip:active,
  .row-grip:active {
    cursor: grabbing;
    transform: scale(0.94);
  }

  .cell-tool {
    background: var(--chrome-fill);
  }

  .cell-tool:disabled {
    opacity: 0.3;
    cursor: default;
  }

  @media (hover: hover) and (pointer: fine) {
    .cell-tool:hover:not(:disabled),
    .cell-grip:hover,
    .row-grip:hover {
      background: var(--chrome-fill-stronger);
    }

    .seg-btn:hover {
      color: var(--text, #f2f2ee);
    }
  }

  .cell-shield {
    position: absolute;
    inset: 0;
    z-index: 3;
    border-radius: 22px;
    cursor: grab;
    touch-action: pan-y;
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
    background: transparent;
  }

  .cell-shield:active {
    cursor: grabbing;
  }

  .row-empty-drop {
    grid-column: 1 / -1;
    min-height: 76px;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    border-radius: 16px;
    border: 1.5px dashed var(--chrome-border-strong);
    background: var(--chrome-fill-soft);
    color: var(--text-2, #8c8c87);
    font-size: 13px;
    font-weight: 700;
  }

  .home-row.is-drop-row {
    background: var(--chrome-fill);
    box-shadow: inset 0 0 0 1px var(--chrome-fill-stronger);
  }

  .home-row.drop-before::before,
  .home-row.drop-after::after {
    content: "";
    position: absolute;
    left: 8px;
    right: 8px;
    height: 3px;
    border-radius: 3px;
    background: var(--accent, #f2f2ee);
    box-shadow: 0 0 12px var(--chrome-border-strong);
    z-index: 7;
    pointer-events: none;
  }

  .home-row.drop-before::before {
    top: -2px;
  }

  .home-row.drop-after::after {
    bottom: -2px;
  }

  .home-row.drop-row-end {
    background: var(--chrome-fill);
    box-shadow: inset 0 0 0 1px var(--chrome-fill-stronger);
  }

  .home-row.drop-row-end::after {
    content: "";
    position: absolute;
    left: 8px;
    right: 8px;
    bottom: -2px;
    height: 3px;
    border-radius: 3px;
    background: var(--accent, #f2f2ee);
    box-shadow: 0 0 12px var(--chrome-border-strong);
    z-index: 7;
    pointer-events: none;
  }

  .layout-cell.drop-before::before,
  .layout-cell.drop-after::after {
    content: "";
    position: absolute;
    top: -6px;
    bottom: -6px;
    width: 3px;
    border-radius: 3px;
    background: var(--accent, #f2f2ee);
    box-shadow: 0 0 12px var(--chrome-border-strong);
    z-index: 7;
    pointer-events: none;
  }

  .layout-cell.drop-before::before {
    left: -10px;
  }

  .layout-cell.drop-after::after {
    right: -10px;
  }

  .layout-cell.drop-before,
  .layout-cell.drop-after {
    outline-color: var(--chrome-border-strong);
  }

  .section-placeholder {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 4px;
    min-height: 120px;
    padding: 20px;
    margin-bottom: 22px;
    border-radius: 20px;
    border: 1px dashed var(--chrome-fill-strong);
    background: var(--chrome-fill-soft);
    color: var(--text-2, #8c8c87);
    text-align: center;
  }

  .section-placeholder-icon {
    width: 34px;
    height: 34px;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--chrome-fill);
  }

  .section-placeholder-title {
    font-size: 15px;
    font-weight: 800;
    color: var(--text, #f2f2ee);
  }

  .section-placeholder-copy {
    font-size: 12px;
    line-height: 1.35;
    max-width: 220px;
  }

  .props-popover {
    position: fixed;
    z-index: 130;
    width: min(320px, calc(100vw - 24px));
    max-height: min(460px, calc(100vh - 24px));
    overflow-y: auto;
    padding: 12px;
    border-radius: 18px;
    border: 1px solid var(--chrome-fill-stronger);
    background: var(--popover-gradient);
    box-shadow: 0 20px 48px rgba(0, 0, 0, 0.6), inset 0 1px 0 var(--chrome-fill-strong);
    backdrop-filter: blur(calc(20px * var(--bg-blur-scale, 1)));
    -webkit-backdrop-filter: blur(calc(20px * var(--bg-blur-scale, 1)));
    display: flex;
    flex-direction: column;
    gap: 10px;
    animation: rise 180ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
  }

  .props-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }

  .props-title {
    font-size: 14px;
    font-weight: 800;
  }

  .props-close {
    width: 28px;
    height: 28px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border: none;
    border-radius: 8px;
    background: var(--chrome-fill);
    color: var(--text, #f2f2ee);
    cursor: pointer;
    transition: background-color 140ms ease;
  }

  .props-body {
    display: flex;
    flex-direction: column;
    gap: 9px;
  }

  .props-field {
    display: flex;
    flex-direction: column;
    gap: 5px;
    min-width: 0;
  }

  .props-label {
    font-size: 10px;
    font-weight: 800;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--text-2, #8c8c87);
  }

  .props-note {
    padding: 7px 9px;
    border-radius: 10px;
    border: 1px solid var(--chrome-fill);
    background: var(--chrome-fill-soft);
    color: var(--text-2, #8c8c87);
    font-size: 12px;
    line-height: 1.35;
  }

  .props-toggle-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 7px 9px;
    border-radius: 10px;
    background: var(--chrome-fill-soft);
    border: 1px solid var(--chrome-fill);
  }

  .props-toggle-row span {
    font-size: 13px;
    font-weight: 700;
  }

  .props-select {
    width: 100%;
    min-height: 34px;
    padding: 0 10px;
    border-radius: 10px;
    border: 1px solid var(--chrome-fill-strong);
    background: var(--surface);
    color: var(--text, #f2f2ee);
    font-size: 13px;
    font-weight: 700;
    cursor: pointer;
  }

  .props-row-buttons {
    display: flex;
    gap: 6px;
  }

  .props-btn {
    flex: 1;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    min-height: 34px;
    padding: 0 11px;
    border: 1px solid var(--chrome-fill-strong);
    border-radius: 10px;
    background: var(--chrome-fill);
    color: var(--text, #f2f2ee);
    font-size: 12px;
    font-weight: 700;
    white-space: nowrap;
    cursor: pointer;
    transition: background-color 140ms ease, opacity 140ms ease;
  }

  .props-btn.full {
    width: 100%;
    flex: none;
  }

  .props-btn.danger {
    color: var(--danger-text);
    border-color: rgba(255, 120, 110, 0.24);
  }

  .props-btn:disabled {
    opacity: 0.35;
    cursor: default;
  }

  @media (hover: hover) and (pointer: fine) {
    .props-btn:hover:not(:disabled) {
      background: var(--chrome-fill-stronger);
    }

    .props-close:hover {
      background: var(--chrome-fill-stronger);
    }
  }

  .drag-ghost {
    position: fixed;
    z-index: 140;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 7px 11px;
    border-radius: 12px;
    border: 1px solid var(--chrome-fill-stronger);
    background: var(--glass-menu);
    color: var(--text, #f2f2ee);
    font-size: 12px;
    font-weight: 800;
    white-space: nowrap;
    box-shadow: 0 12px 30px rgba(0, 0, 0, 0.5);
    backdrop-filter: blur(calc(14px * var(--bg-blur-scale, 1)));
    -webkit-backdrop-filter: blur(calc(14px * var(--bg-blur-scale, 1)));
    pointer-events: none;
    transform: translate(14px, 14px);
  }

  .drag-ghost-target {
    padding: 1px 6px;
    border-radius: 6px;
    background: var(--chrome-fill-stronger);
    color: var(--text-2, #a4a49e);
    font-size: 10px;
    font-weight: 800;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  @media (pointer: coarse) {
    .cell-grip,
    .row-grip,
    .cell-tool {
      width: 34px;
      height: 34px;
      border-radius: 10px;
    }

    .cell-edit-bar,
    .row-edit-bar {
      min-height: 38px;
    }

    .seg-btn,
    .props-select,
    .props-btn {
      min-height: 38px;
    }
  }

  @media (max-width: 640px) {
    .layout-cell {
      grid-column: 1 / -1;
    }

    .row-grid {
      gap: 0;
    }

    .home-row.is-editing {
      margin: 0 -6px 18px;
      padding: 8px;
    }

    .cell-edit-name {
      max-width: 130px;
    }

    .layout-cell.drop-before::before,
    .layout-cell.drop-after::after {
      top: auto;
      bottom: auto;
      left: 0;
      right: 0;
      width: auto;
      height: 3px;
    }

    .layout-cell.drop-before::before {
      top: -6px;
    }

    .layout-cell.drop-after::after {
      bottom: -6px;
    }
  }

  /* Card size and layout variables */
  .home-view.card-compact {
    --card-pad: 6px;
    --card-gap: 8px;
    --cover-sm: 40px;
    --cover-radius: 10px;
    --name-size: 13px;
    --meta-size: 11px;
    --recent-w: 112px;
    --featured-w: 128px;
  }

  .home-view.card-cozy {
    --card-pad: 8px;
    --card-gap: 10px;
    --cover-sm: 52px;
    --cover-radius: 13px;
    --name-size: 15px;
    --meta-size: 12px;
    --recent-w: 132px;
    --featured-w: 148px;
  }

  .home-view.card-spacious {
    --card-pad: 12px;
    --card-gap: 14px;
    --cover-sm: 66px;
    --cover-radius: 16px;
    --name-size: 17px;
    --meta-size: 13px;
    --recent-w: 156px;
    --featured-w: 176px;
  }

  /* Hero */
  .hero {
    margin: 8px 0 22px;
    display: flex;
    flex-direction: column;
    gap: 10px;
    animation: rise 460ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
  }

  .hero-card {
    position: relative;
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 12px;
    border-radius: 22px;
    overflow: hidden;
    background: var(--card-gradient);
    border: 1px solid var(--chrome-fill);
    box-shadow: 0 18px 40px rgba(0, 0, 0, 0.42), inset 0 1px 0 var(--chrome-fill-strong);
    cursor: pointer;
    transition: transform 160ms cubic-bezier(0.2, 0, 0, 1), box-shadow 200ms ease;
  }

  .hero-card:active {
    transform: scale(0.985);
  }

  .hero-card.playing {
    border-color: var(--chrome-border-strong);
  }

  @media (hover: hover) and (pointer: fine) {
    .hero-card:hover {
      box-shadow: 0 22px 46px rgba(0, 0, 0, 0.5), inset 0 1px 0 var(--chrome-fill-strong);
    }
  }

  .hero-tint {
    position: absolute;
    inset: 0;
    background: var(--hero-color, #1f1f1f);
    opacity: 0.26;
    pointer-events: none;
  }

  .hero-card > :not(.hero-tint) {
    position: relative;
    z-index: 1;
  }

  .hero-art {
    width: 78px;
    height: 78px;
    border-radius: 16px;
    overflow: hidden;
    flex-shrink: 0;
    background: var(--recessed);
    box-shadow: 0 10px 24px rgba(0, 0, 0, 0.5);
  }

  .hero-art img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .hero-copy {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .hero-eyebrow {
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 1.5px;
    text-transform: uppercase;
    color: var(--ink-soft);
  }

  .hero-title {
    font-size: 21px;
    font-weight: 800;
    line-height: 1.1;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .artist-link {
    cursor: pointer;
    text-decoration: underline;
    text-decoration-color: var(--ink-faint);
    text-underline-offset: 2px;
  }

  .artist-link:hover {
    color: var(--text);
    text-decoration-color: var(--ink-bright);
  }

  .hero-artist {
    font-size: 14px;
    color: var(--ink-bright);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .hero-actions {
    flex-shrink: 0;
  }

  .hero-play {
    width: 46px;
    height: 46px;
    border: none;
    border-radius: 50%;
    background: var(--accent, #f2f2ee);
    color: var(--on-accent, #0a0a0a);
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    box-shadow: 0 8px 20px rgba(0, 0, 0, 0.45), inset 0 1px 0 var(--chrome-border-strong);
    transition: transform 120ms cubic-bezier(0.2, 0, 0, 1);
  }

  .hero-play:active {
    transform: scale(0.88);
  }

  .hero-quick {
    display: flex;
    gap: 8px;
  }

  .quick-btn {
    flex: 1;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    min-height: 42px;
    border: 1px solid var(--chrome-fill);
    border-radius: 14px;
    background: var(--chrome-fill-soft);
    color: var(--text, #f2f2ee);
    font-size: 15px;
    font-weight: 700;
    cursor: pointer;
    transition: transform 120ms cubic-bezier(0.2, 0, 0, 1), background-color 160ms ease;
  }

  .quick-btn:active {
    transform: scale(0.97);
    background: var(--chrome-fill-strong);
  }

  .hero-quick.quick-hidden {
    display: none;
  }

  .home-view.hero-compact .hero-card {
    padding: 8px 10px;
    gap: 10px;
    border-radius: 18px;
  }

  .home-view.hero-compact .hero-art {
    width: 52px;
    height: 52px;
    border-radius: 12px;
  }

  .home-view.hero-compact .hero-title {
    font-size: 17px;
  }

  .home-view.hero-compact .hero-artist {
    font-size: 12px;
  }

  .home-view.hero-compact .hero-play {
    width: 38px;
    height: 38px;
  }

  .home-view.hero-large .hero-card {
    padding: 18px;
    gap: 18px;
    border-radius: 26px;
  }

  .home-view.hero-large .hero-art {
    width: 104px;
    height: 104px;
    border-radius: 20px;
  }

  .home-view.hero-large .hero-title {
    font-size: 26px;
  }

  .home-view.hero-large .hero-artist {
    font-size: 15px;
  }

  .home-view.hero-large .hero-play {
    width: 54px;
    height: 54px;
  }

  /* Sections */
  .section {
    margin-bottom: 24px;
    animation: rise 460ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
    animation-delay: calc(var(--i, 0) * 70ms);
  }

  .section-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 10px;
    padding: 0 2px;
  }

  .section-heading {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }

  .section-title {
    font-size: 21px;
    font-weight: 800;
    margin: 0;
    line-height: 1.1;
  }

  .section-count {
    font-size: 12px;
    font-weight: 700;
    padding: 2px 8px;
    border-radius: 10px;
    background: var(--chrome-fill-strong);
    color: var(--text-2, #a4a49e);
  }

  .link-btn {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    min-height: 40px;
    padding: 0 4px 0 8px;
    border: none;
    background: transparent;
    color: var(--text-2, #a4a49e);
    font-size: 14px;
    font-weight: 700;
    cursor: pointer;
    border-radius: 10px;
    transition: color 140ms ease, opacity 140ms ease;
  }

  .link-btn:active {
    opacity: 0.65;
  }

  @media (hover: hover) and (pointer: fine) {
    .link-btn:hover {
      color: var(--text, #f2f2ee);
    }
  }

  .cover-placeholder {
    width: 100%;
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--text-2, #8c8c87);
    background: var(--placeholder-gradient);
  }

  /* Playlist tiles */
  .pl-grid {
    display: grid;
    grid-template-columns: repeat(var(--home-columns, 2), minmax(0, 1fr));
    gap: 8px;
  }

  .pl-tile {
    position: relative;
    display: flex;
    align-items: center;
    gap: var(--card-gap, 10px);
    min-width: 0;
    padding: var(--card-pad, 8px);
    border: 1px solid var(--chrome-fill);
    border-radius: 16px;
    background: var(--tile-gradient);
    box-shadow: 0 6px 14px rgba(0, 0, 0, 0.32), inset 0 1px 0 var(--chrome-fill);
    color: var(--text, #f2f2ee);
    text-align: left;
    cursor: pointer;
    animation: rise 380ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
    animation-delay: calc(var(--i, 0) * 40ms);
    transition: transform 140ms cubic-bezier(0.2, 0, 0, 1), background-color 180ms ease, border-color 180ms ease;
  }

  .pl-tile:active {
    transform: scale(0.975);
  }

  .pl-cover {
    width: var(--cover-sm, 52px);
    height: var(--cover-sm, 52px);
    border-radius: var(--cover-radius, 11px);
    overflow: hidden;
    flex-shrink: 0;
    background: var(--recessed);
    box-shadow: 0 5px 12px rgba(0, 0, 0, 0.45);
  }

  .pl-cover img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .pl-copy {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding-right: 2px;
  }

  .pl-name {
    font-size: var(--name-size, 15px);
    font-weight: 700;
    line-height: 1.15;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .pl-meta {
    font-size: var(--meta-size, 12px);
    color: var(--text-2, #8c8c87);
    line-height: 1.15;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .pl-tile.played-recently .pl-meta {
    color: var(--ink-bright);
  }

  .playlist-list .pl-grid {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .playlist-list .pl-tile {
    width: 100%;
  }

  @media (hover: hover) and (pointer: fine) {
    .pl-tile:hover {
      background: var(--chrome-fill-strong);
      border-color: var(--chrome-fill-strong);
      transform: translateY(-1px);
    }
  }

  .home-view.round-art .pl-cover,
  .home-view.round-art .recent-cover,
  .home-view.round-art .featured-cover,
  .home-view.round-art .hero-art {
    border-radius: 50%;
  }

  /* Horizontal strips */
  .recent-strip,
  .featured-strip {
    display: flex;
    gap: 14px;
    overflow-x: auto;
    padding: 4px 2px 10px;
    margin: 0 -2px;
    scrollbar-width: none;
    scroll-snap-type: x proximity;
  }

  .recent-strip::-webkit-scrollbar,
  .featured-strip::-webkit-scrollbar {
    display: none;
  }

  .recent-card {
    flex: 0 0 var(--recent-w, 132px);
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 7px;
    cursor: pointer;
    scroll-snap-align: start;
    animation: rise 400ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
    animation-delay: calc(var(--i, 0) * 40ms);
  }

  .recent-cover {
    position: relative;
    width: 100%;
    min-width: 0;
    max-width: 100%;
    aspect-ratio: 1;
    border-radius: var(--cover-radius, 15px);
    overflow: hidden;
    background: var(--art-bg);
    box-shadow: 0 10px 22px rgba(0, 0, 0, 0.45), inset 0 1px 0 var(--chrome-fill);
    transition: transform 150ms cubic-bezier(0.2, 0, 0, 1), box-shadow 180ms ease;
  }

  .recent-card:active .recent-cover {
    transform: scale(0.955);
  }

  .recent-cover img,
  .featured-cover img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .recent-play {
    position: absolute;
    right: 7px;
    bottom: 7px;
    width: 32px;
    height: 32px;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    background: rgba(10, 10, 10, 0.68);
    backdrop-filter: blur(calc(10px * var(--bg-blur-scale, 1)));
    -webkit-backdrop-filter: blur(calc(10px * var(--bg-blur-scale, 1)));
    color: var(--on-media);
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.4), inset 0 1px 0 var(--chrome-fill-stronger);
    transition: transform 130ms cubic-bezier(0.2, 0, 0, 1), background-color 160ms ease;
  }

  .recent-card:active .recent-play {
    transform: scale(0.88);
  }

  .recent-card.active .recent-cover {
    box-shadow: 0 0 0 1.5px var(--chrome-border-strong), 0 12px 26px rgba(0, 0, 0, 0.55);
  }

  .offline-tag {
    position: absolute;
    top: 7px;
    left: 7px;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 21px;
    padding: 0 7px;
    border-radius: 999px;
    background: rgba(10, 10, 10, 0.68);
    border: 1px solid var(--chrome-fill-strong);
    color: var(--on-media);
    font-size: 9.5px;
    font-weight: 800;
    letter-spacing: 0.02em;
    text-transform: uppercase;
    backdrop-filter: blur(calc(8px * var(--bg-blur-scale, 1)));
    -webkit-backdrop-filter: blur(calc(8px * var(--bg-blur-scale, 1)));
  }

  .offline-more {
    flex: 0 0 var(--recent-w, 132px);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 5px;
    min-height: calc(var(--recent-w, 132px) + 42px);
    padding: 14px 10px;
    border-radius: var(--cover-radius, 15px);
    border: 1px dashed var(--chrome-border-strong);
    background: var(--chrome-fill-soft);
    color: var(--ink-soft);
    font: inherit;
    cursor: pointer;
    transition: background-color 150ms ease, border-color 150ms ease, transform 140ms ease;
  }

  .offline-more:hover {
    background: var(--chrome-fill);
    border-color: var(--chrome-fill-stronger);
    color: var(--text, #f2f2ee);
  }

  .offline-more:active {
    transform: scale(0.97);
  }

  .offline-more-icon {
    width: 42px;
    height: 42px;
    display: grid;
    place-items: center;
    border-radius: 14px;
    background: var(--chrome-fill);
    border: 1px solid var(--chrome-fill-strong);
    color: var(--text, #f2f2ee);
  }

  .offline-more-title {
    font-size: 13px;
    font-weight: 750;
    color: var(--text, #f2f2ee);
  }

  .offline-more-count {
    font-size: 11px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }

  .recent-info,
  .featured-info {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 1px;
    padding: 0 2px;
  }

  .recent-title,
  .featured-title {
    font-size: var(--name-size, 15px);
    font-weight: 700;
    line-height: 1.15;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .recent-artist,
  .featured-artist {
    font-size: var(--meta-size, 13px);
    color: var(--text-2, #8c8c87);
    line-height: 1.15;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .featured-card {
    flex: 0 0 var(--featured-w, 148px);
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
    cursor: pointer;
    scroll-snap-align: start;
    animation: rise 400ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
    animation-delay: calc(var(--i, 0) * 40ms);
  }

  .featured-cover {
    position: relative;
    width: 100%;
    min-width: 0;
    max-width: 100%;
    aspect-ratio: 1;
    border-radius: var(--cover-radius, 16px);
    overflow: hidden;
    background: var(--art-bg);
    box-shadow: 0 10px 24px rgba(0, 0, 0, 0.48), inset 0 1px 0 var(--chrome-fill);
    transition: transform 150ms cubic-bezier(0.2, 0, 0, 1);
  }

  .featured-card:active .featured-cover {
    transform: scale(0.955);
  }

  .featured-card.active .featured-cover {
    box-shadow: 0 0 0 1.5px var(--chrome-border-strong), 0 12px 26px rgba(0, 0, 0, 0.55);
  }

  .featured-play {
    position: absolute;
    right: 8px;
    bottom: 8px;
    width: 34px;
    height: 34px;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    background: rgba(10, 10, 10, 0.68);
    backdrop-filter: blur(calc(10px * var(--bg-blur-scale, 1)));
    -webkit-backdrop-filter: blur(calc(10px * var(--bg-blur-scale, 1)));
    color: var(--on-media);
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.4), inset 0 1px 0 var(--chrome-fill-stronger);
  }

  .featured-time {
    font-size: 11px;
    color: var(--text-2, #8c8c87);
    font-variant-numeric: tabular-nums;
    margin-top: 1px;
  }

  @media (hover: hover) and (pointer: fine) {
    .recent-card:hover .recent-cover,
    .featured-card:hover .featured-cover {
      transform: translateY(-2px);
    }
  }

  .eq-bars {
    display: inline-flex;
    align-items: flex-end;
    gap: 2px;
    height: 13px;
  }

  .eq-bars i {
    display: block;
    width: 3px;
    border-radius: 2px;
    background: var(--accent);
    animation: eqBounce 900ms ease-in-out infinite;
  }

  .eq-bars i:nth-child(1) {
    height: 55%;
    animation-delay: -160ms;
  }

  .eq-bars i:nth-child(2) {
    height: 100%;
    animation-delay: -40ms;
  }

  .eq-bars i:nth-child(3) {
    height: 70%;
  }

  @keyframes eqBounce {
    0%,
    100% {
      transform: scaleY(0.45);
    }
    50% {
      transform: scaleY(1);
    }
  }

  .soft-empty {
    padding: 18px 16px;
    border-radius: 16px;
    border: 1px dashed var(--chrome-fill-strong);
    background: var(--chrome-fill-soft);
    color: var(--text-2, #8c8c87);
    font-size: 14px;
    line-height: 1.35;
  }

  .empty-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    gap: 6px;
    padding: 32px 20px;
    margin: 12px 0 22px;
    border-radius: 20px;
    background: linear-gradient(160deg, var(--float), var(--panel-dark));
    box-shadow: 0 12px 28px rgba(0, 0, 0, 0.4), inset 0 1px 0 var(--chrome-fill);
  }

  .empty-icon {
    width: 54px;
    height: 54px;
    border-radius: 27px;
    background: var(--chrome-fill);
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--text-2, #8c8c87);
    margin-bottom: 4px;
  }

  .empty-text {
    font-size: 19px;
    font-weight: 800;
  }

  .empty-hint {
    font-size: 14px;
    color: var(--text-2, #8c8c87);
    max-width: 290px;
    line-height: 1.3;
  }

  .empty-action {
    margin-top: 10px;
    min-height: 44px;
    padding: 0 20px;
    border: none;
    border-radius: 22px;
    background: var(--accent, #f2f2ee);
    color: var(--on-accent, #0a0a0a);
    font-size: 15px;
    font-weight: 700;
    cursor: pointer;
    transition: transform 120ms cubic-bezier(0.2, 0, 0, 1);
  }

  .empty-action:active {
    transform: scale(0.96);
  }

  /* Loading card */
  .home-loading {
    min-height: 64dvh;
    display: grid;
    place-items: center;
    padding: 24px 0 140px;
  }

  .home-loading-card-host {
    display: flex;
    align-items: center;
    justify-content: center;
  }

  :global(.home-loading-card) {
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

  :global(.home-loading-card .home-loading-mark) {
    position: relative;
    width: 92px;
    height: 92px;
    display: grid;
    place-items: center;
    margin-bottom: 20px;
  }

  :global(.home-loading-card .home-loading-mark::before) {
    content: "";
    position: absolute;
    inset: 0;
    border-radius: 50%;
    border: 1px solid color-mix(in srgb, var(--text, #f2f2ee) 9%, transparent);
  }

  :global(.home-loading-card .home-loading-halo) {
    position: absolute;
    inset: 6%;
    border-radius: 50%;
    background: radial-gradient(circle, rgba(255, 69, 58, 0.34), rgba(255, 69, 58, 0.08) 52%, transparent 72%);
    filter: blur(3px);
  }

  :global(.home-loading-card .home-loading-ring) {
    position: absolute;
    inset: 0;
    border-radius: 50%;
    background: conic-gradient(from 0deg, transparent 0 24%, rgba(255, 69, 58, 0.9) 47%, #ffc4bc 68%, transparent 76%);
    -webkit-mask: radial-gradient(farthest-side, transparent calc(100% - 2.5px), #000 calc(100% - 1.5px));
    mask: radial-gradient(farthest-side, transparent calc(100% - 2.5px), #000 calc(100% - 1.5px));
    animation: home-loading-spin 1.05s linear infinite;
  }

  :global(.home-loading-card .home-loading-orb) {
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
  }

  :global(.home-loading-card .home-loading-orb img) {
    display: block;
    width: 118%;
    max-width: none;
    height: auto;
    transform: translateY(6%);
    filter: drop-shadow(0 3px 6px rgba(0, 0, 0, 0.35));
    user-select: none;
    -webkit-user-drag: none;
  }

  :global(.home-loading-card .home-loading-label) {
    font-size: 16px;
    font-weight: 750;
    line-height: 1.1;
    letter-spacing: -0.01em;
    color: color-mix(in srgb, var(--text, #f2f2ee) 90%, transparent);
  }

  :global(.home-loading-card .home-loading-bar) {
    position: relative;
    width: 128px;
    height: 3px;
    margin-top: 18px;
    border-radius: 999px;
    overflow: hidden;
    background: color-mix(in srgb, var(--text, #f2f2ee) 9%, transparent);
  }

  :global(.home-loading-card .home-loading-bar i) {
    position: absolute;
    inset: 0 auto 0 0;
    display: block;
    width: 42%;
    border-radius: inherit;
    background: linear-gradient(90deg, #ff453a, #ff8b82);
    animation: home-loading-bar 1.15s cubic-bezier(0.65, 0, 0.35, 1) infinite;
  }

  @keyframes home-loading-spin {
    to {
      transform: rotate(360deg);
    }
  }

  @keyframes home-loading-bar {
    from {
      transform: translateX(-105%);
    }
    to {
      transform: translateX(260%);
    }
  }

  @keyframes rise {
    from {
      opacity: 0;
      transform: translateY(10px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  .home-toast {
    position: fixed;
    left: 50%;
    bottom: calc(156px + env(safe-area-inset-bottom, 0px));
    transform: translateX(-50%);
    z-index: 1300;
    max-width: calc(100vw - 40px);
    padding: 10px 16px;
    border-radius: 16px;
    background: var(--glass-menu);
    border: 1px solid var(--chrome-fill-strong);
    box-shadow: 0 12px 28px rgba(0, 0, 0, 0.55);
    color: var(--text, #f2f2ee);
    font-size: 14px;
    font-weight: 600;
    text-align: center;
  }

  @media (min-width: 720px) {
    .home-view {
      padding: 0 28px 230px;
    }

    .home-head {
      margin: 0 -28px;
      padding-left: 28px;
      padding-right: 28px;
    }
  }

  @media (max-width: 420px) {
    .home-head-row {
      gap: 8px;
    }

    .head-actions {
      gap: 5px;
    }

    .head-btn {
      width: 36px;
      height: 36px;
    }

    .head-pill {
      min-height: 34px;
      padding: 0 10px;
      font-size: 13px;
    }

    .brand-title {
      font-size: 20px;
    }

    .pl-grid {
      gap: 6px;
    }

    .pl-tile {
      padding: 6px;
      gap: 6px;
      border-radius: 13px;
    }

    .pl-cover {
      width: min(var(--cover-sm, 52px), 40px);
      height: min(var(--cover-sm, 52px), 40px);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .edit-bar,
    .props-popover,
    .drag-ghost,
    .home-row,
    .layout-cell,
    .cell-grip,
    .row-grip,
    .cell-tool,
    .props-btn,
    .props-close,
    .switch,
    .switch::after {
      animation: none !important;
      transition: none !important;
    }

    .home-view .section,
    .home-view .hero,
    .home-view .pl-tile,
    .home-view .recent-card,
    .home-view .featured-card,
    :global(.home-loading-card .home-loading-ring),
    :global(.home-loading-card .home-loading-bar i) {
      animation: none !important;
    }
  }

  /* Desktop / fullscreen landscape composition */
  @media (orientation: landscape) and (min-width: 1000px) {
    .home-view {
      max-width: 1760px;
      padding: 0 36px 96px;
    }

    .home-head {
      margin: 0 -36px;
      padding: calc(14px + env(safe-area-inset-top, 0px)) 36px 14px;
    }

    .brand-logo {
      width: 40px;
      height: 40px;
    }

    .brand-title {
      font-size: 27px;
    }

    .brand-sub {
      font-size: 13px;
    }

    .head-btn {
      width: 42px;
      height: 42px;
    }

    .home-view .home-rows {
      display: grid;
      grid-template-columns: repeat(12, minmax(0, 1fr));
      column-gap: 24px;
      row-gap: 30px;
      align-items: start;
      padding-top: 12px;
    }

    .home-view .home-row,
    .home-view .home-row .row-grid {
      display: contents;
    }

    .home-view .layout-cell {
      grid-column: span 12;
      min-width: 0;
    }

    .home-view .layout-cell[data-layout-cell="playlists"] {
      grid-column: span 7;
    }

    .home-view .layout-cell[data-layout-cell="recent"] {
      grid-column: span 5;
    }

    .home-view .home-rows:not(:has([data-layout-cell="recent"])) [data-layout-cell="playlists"],
    .home-view .home-rows:not(:has([data-layout-cell="playlists"])) [data-layout-cell="recent"] {
      grid-column: span 12;
    }

    .home-view .hero,
    .home-view .section {
      margin: 0;
    }

    .home-view .hero {
      display: grid;
      grid-template-columns: minmax(0, 1fr) clamp(220px, 17vw, 330px);
      grid-template-rows: repeat(2, minmax(0, 1fr));
      gap: 12px;
      align-items: stretch;
    }

    .home-view .hero.no-quick {
      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: auto;
    }

    .home-view .hero-card {
      grid-column: 1;
      grid-row: 1 / span 2;
      min-height: clamp(150px, 14vw, 190px);
      padding: 22px 26px 22px 22px;
      gap: clamp(18px, 2vw, 28px);
      border-radius: 28px;
      border-color: var(--chrome-fill-strong);
      background:
        radial-gradient(120% 160% at 0% 0%, var(--chrome-fill), transparent 46%),
        var(--card-gradient);
      box-shadow: 0 24px 60px rgba(0, 0, 0, 0.5), inset 0 1px 0 var(--chrome-fill-strong);
    }

    .home-view .hero.no-quick .hero-card {
      grid-column: 1 / -1;
      grid-row: auto;
    }

    .home-view .hero-tint {
      background: radial-gradient(70% 140% at 8% 40%, var(--hero-color, #1f1f1f), transparent 72%);
      opacity: 0.58;
      filter: saturate(1.2);
    }

    .home-view .hero-art {
      width: clamp(110px, 9.5vw, 148px);
      height: clamp(110px, 9.5vw, 148px);
      border-radius: 22px;
      box-shadow: 0 18px 40px rgba(0, 0, 0, 0.55), inset 0 1px 0 var(--chrome-fill-stronger);
    }

    .home-view .hero-copy {
      gap: 6px;
    }

    .home-view .hero-eyebrow {
      font-size: 12px;
      letter-spacing: 1.8px;
      color: var(--ink-soft);
    }

    .home-view .hero-title {
      font-size: clamp(24px, 2.2vw, 34px);
      line-height: 1.06;
      letter-spacing: -0.015em;
    }

    .home-view .hero-artist {
      font-size: clamp(15px, 1.15vw, 18px);
      color: var(--ink-bright);
    }

    .home-view .hero-play {
      width: 56px;
      height: 56px;
      box-shadow: 0 12px 30px rgba(0, 0, 0, 0.5), inset 0 1px 0 var(--chrome-border-strong);
    }

    .home-view .hero-quick {
      grid-column: 2;
      grid-row: 1 / span 2;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }

    .home-view .hero-quick.quick-hidden {
      display: none;
    }

    .home-view .quick-btn {
      flex: 1 1 0;
      justify-content: flex-start;
      gap: 14px;
      padding: 0 22px;
      min-height: 62px;
      border-radius: 20px;
      border: 1px solid var(--chrome-fill);
      background: linear-gradient(145deg, var(--chrome-fill), var(--chrome-fill-soft));
      box-shadow: inset 0 1px 0 var(--chrome-fill), 0 10px 24px rgba(0, 0, 0, 0.28);
      font-size: 16px;
      transition: transform 140ms cubic-bezier(0.2, 0, 0, 1), background-color 160ms ease, border-color 160ms ease;
    }

    .home-view .quick-btn :global(svg) {
      width: 23px;
      height: 23px;
    }

    .home-view .section-header {
      margin-bottom: 14px;
      padding: 0 2px;
    }

    .home-view .section-title {
      font-size: 22px;
      letter-spacing: -0.01em;
    }

    .home-view .pl-grid {
      grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
      gap: 10px;
    }

    .home-view.playlist-list .pl-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
      gap: 10px;
    }

    .home-view .pl-tile {
      padding: 10px;
      gap: 12px;
      border-radius: 18px;
      border-color: var(--chrome-fill);
      background: linear-gradient(150deg, var(--float) 0%, var(--panel-dark) 100%);
      box-shadow: 0 8px 18px rgba(0, 0, 0, 0.28), inset 0 1px 0 var(--chrome-fill);
      animation: none;
    }

    .home-view .pl-cover {
      width: 58px;
      height: 58px;
      border-radius: 14px;
    }

    .home-view .pl-name {
      font-size: 15px;
    }

    .home-view .recent-strip,
    .home-view .featured-strip {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(108px, 1fr));
      gap: 16px 12px;
      overflow: visible;
      padding: 2px 2px 4px;
      margin: 0 -2px;
      scroll-snap-type: none;
    }

    .home-view .featured-strip {
      grid-template-columns: repeat(auto-fit, minmax(148px, 1fr));
      gap: 18px 16px;
    }

    .home-view .recent-card,
    .home-view .featured-card {
      flex: initial;
      width: auto;
      min-width: 0;
      scroll-snap-align: none;
      animation: none;
    }

    .home-view .recent-cover,
    .home-view .featured-cover {
      border-radius: 16px;
      box-shadow: 0 12px 28px rgba(0, 0, 0, 0.4), inset 0 1px 0 var(--chrome-fill-strong);
      transition: transform 160ms cubic-bezier(0.2, 0, 0, 1), box-shadow 180ms ease;
    }

    .home-view .recent-title,
    .home-view .featured-title {
      font-size: 13.5px;
    }

    .home-view .recent-artist,
    .home-view .featured-artist {
      font-size: 12px;
    }

    .home-view .recent-play,
    .home-view .featured-play {
      width: 36px;
      height: 36px;
    }

    @media (hover: hover) and (pointer: fine) {
      .home-view .quick-btn:hover {
        background: linear-gradient(145deg, var(--chrome-fill-strong), var(--chrome-fill-soft));
        border-color: var(--chrome-fill-stronger);
        transform: translateY(-1px);
      }

      .home-view .recent-card:hover .recent-cover,
      .home-view .featured-card:hover .featured-cover {
        transform: translateY(-2px);
        box-shadow: 0 16px 34px rgba(0, 0, 0, 0.5), inset 0 1px 0 var(--chrome-fill-strong);
      }

      .home-view .pl-tile:hover {
        transform: translateY(-2px);
      }
    }

    /* Editing keeps the desktop bento composition */
    .home-view.editing .home-row.is-editing {
      margin: 0;
      padding: 0;
      border: none;
      background: transparent;
    }

    .home-view.editing .home-row.is-editing.is-dragged {
      opacity: 0.4;
    }

    .home-view.editing .home-rows > .home-row > .row-edit-bar {
      grid-column: 1 / -1;
      margin-bottom: 0;
      padding: 4px 6px;
      border-radius: 12px;
      border: 1px solid var(--chrome-fill);
      background: var(--chrome-fill-soft);
    }

    .home-view.editing .layout-cell > .row-edit-bar {
      margin-bottom: 4px;
      padding: 4px 6px;
      border-radius: 12px;
      border: 1px solid var(--chrome-fill);
      background: var(--chrome-fill-soft);
    }

    .home-view.editing .layout-cell > .row-edit-bar .row-grip,
    .home-view.editing .layout-cell > .row-edit-bar .cell-tool {
      width: 26px;
      height: 26px;
    }

    .home-view.editing .row-empty-drop {
      grid-column: 1 / -1;
    }

    .home-view.editing .layout-cell.is-editing {
      outline-offset: 4px;
    }

    .home-view.editing .home-row.drop-before .row-grid > .layout-cell:first-child {
      box-shadow: 0 -3px 0 0 var(--chrome-border-strong);
    }

    .home-view.editing .home-row.drop-after .row-grid > .layout-cell:last-child {
      box-shadow: 0 3px 0 0 var(--chrome-border-strong);
    }

    .home-view.editing .home-row.drop-row-end .row-grid > .layout-cell:last-child {
      box-shadow: 3px 0 0 0 var(--chrome-border-strong);
    }
  }</style>
