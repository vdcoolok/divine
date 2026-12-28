<script lang="ts">
  import { untrack } from "svelte";
  import { appState, onStateChange, setRoute, openArtist } from "../state.ts";
  import { setRouteSwept } from "../routeSweep.ts";
  import { trackMenuAction } from "../trackMenu.svelte.ts";
  import {
    getLibrary, getPlaylists, getArtists, getAlbums, getListeningStats,
    getLikedTracks, importPlaylist, syncProviders, updatePlaylistDetails, deletePlaylist,
    createPlaylist, pickPlaylistFile, importM3uPlaylist, pickLocalAudioFiles, pickAudioFolder,
    addLocalFiles,
  } from "../api.ts";
  import type {
    DivineTrack, DivinePlaylist, DivineArtist, DivineAlbum, ListeningStats,
  } from "../api.ts";
  import { playNow } from "../player.ts";
  import { playMiniLanding } from "../miniLanding.ts";
  import { readLibraryCache, writeLibraryCache, scheduleLibraryCacheWrite, writePlaylistMeta, readPlaylistMeta, rememberPlaylist, forgetPlaylist, upsertLibraryPlaylist } from "../cache.ts";
  import {
    readPreferences,
    subscribePreferences,
    updatePreferences,
    type LibraryPrefs,
  } from "../preferences.ts";
  import Icon from "./Icon.svelte";
  import FluidGlassTabs from "./FluidGlassTabs.svelte";
  import { settingsStore } from "../settings.svelte.ts";
  import { startPlaylistIntro } from "../playlistIntro.svelte.ts";
  import { downloadState, refreshDownloads, removeTrackDownload } from "../downloads.svelte.ts";
  import {
    OFFLINE_PLAYLIST_ID,
    isOfflinePlaylistId,
    offlinePlaylistMeta,
  } from "../offlinePlaylist.ts";

  type Filter = "all" | "profile" | "playlist" | "album" | "artist" | "archived";
  type Sort = "recents" | "alpha";
  type Layout = "list" | "columns" | "covers2" | "covers3";
  type ViewMode = "custom" | "az" | "album" | "artist";
  type EntryKind = "liked" | "playlist" | "album" | "artist";

  interface LibraryEntry {
    key: string;
    id: string;
    kind: EntryKind;
    title: string;
    subtitle: string;
    thumb: string | null;
    count: number;
    owner: string;
    source: string;
    raw: DivinePlaylist | DivineAlbum | DivineArtist | null;
  }

  const fluidTheme = $derived(settingsStore.value?.theme === "fluid");

  const LAYOUT_ORDER: Layout[] = ["list", "columns", "covers2", "covers3"];
  const VIEW_ORDER: ViewMode[] = ["custom", "az", "album", "artist"];
  const LAYOUT_ICON: Record<Layout, string> = {
    list: "list",
    columns: "grid",
    covers2: "albums",
    covers3: "apps",
  };
  const LAYOUT_STORE = "divine.library.layout";

  function readLayout(): Layout {
    try {
      const raw = window.localStorage.getItem(LAYOUT_STORE);
      if (raw && (LAYOUT_ORDER as string[]).includes(raw)) return raw as Layout;
    } catch {}
    return "list";
  }

  function errorMessage(e: unknown, fallback: string): string {
    if (typeof e === "string") return e;
    if (e && typeof e === "object" && "message" in e) {
      const m = (e as { message?: unknown }).message;
      if (typeof m === "string" && m.trim()) return m;
    }
    return fallback;
  }

  const initialCache = readLibraryCache();

  let loading = $state(!initialCache || (initialCache.playlists.length === 0 && initialCache.tracks.length === 0));
  let loadError = $state("");
  let syncing = $state(false);
  let toast = $state("");
  let toastTimer: ReturnType<typeof setTimeout> | undefined;

  let tracks = $state.raw<DivineTrack[]>(initialCache?.tracks ?? []);
  let playlists = $state.raw<DivinePlaylist[]>(initialCache?.playlists ?? []);
  let artists = $state.raw<DivineArtist[]>(initialCache?.artists ?? []);
  let albums = $state.raw<DivineAlbum[]>(initialCache?.albums ?? []);
  let likedIds = $state.raw<string[]>(initialCache?.likedIds ?? []);

  let filter = $state<Filter>("playlist");
  let lastListFilter = $state<Exclude<Filter, "profile">>("playlist");
  let sort = $state<Sort>("recents");
  let layout = $state<Layout>(readLayout());
  let query = $state("");

  let activeTrackId = $state<string | null>(null);
  let isLandscape = $state(appState.isLandscape);

  let youtubeName = $state("");
  let youtubeEmail = $state("");
  let youtubeHandle = $state("");
  let youtubeThumb = $state("");
  let spotifyName = $state("");
  let spotifyThumb = $state("");
  let spotifyConnected = $state(false);
  let youtubeConnected = $state(false);

  let listening = $state<ListeningStats | null>(null);

  let filterOpen = $state(false);
  let accountOpen = $state(false);
  let importOpen = $state(false);
  let importTab = $state<"link" | "youtube" | "empty" | "m3u" | "local">("link");
  let importValue = $state("");
  let importBusy = $state(false);
  let importError = $state("");
  let newPlaylistName = $state("");
  let pickedM3u = $state("");
  let pickedFiles = $state<string[]>([]);

  let menuEntry = $state<LibraryEntry | null>(null);
  let menuPos = $state({ x: 0, y: 0 });
  let editEntry = $state<LibraryEntry | null>(null);
  let editName = $state("");
  let editDescription = $state("");
  let editThumb = $state("");
  let editOriginalThumb = $state("");
  let editSaving = $state(false);
  let editError = $state("");
  let deleteEntry = $state<LibraryEntry | null>(null);
  let deleteBusy = $state(false);
  let coverInput: HTMLInputElement | undefined = $state();
  let suppressClickUntil = 0;
  let suppressClickTarget: HTMLElement | null = null;
  let longPressTimer: ReturnType<typeof setTimeout> | undefined;
  let menuOpenedAt = 0;
  let awaitingLongPressRelease = false;
  let suppressBackdropClick = false;
  let backdropGuardTimer: ReturnType<typeof setTimeout> | undefined;
  let pressOrigin = { x: 0, y: 0 };

  let selected = $state<LibraryEntry | null>(null);
  let collectionTracks = $state<DivineTrack[]>([]);
  let collectionLoading = $state(false);
  let collectionError = $state("");
  let collectionToken = 0;

  let rootEl: HTMLElement | null = null;
  let segmentEls: HTMLButtonElement[] = [];
  let libraryPrefs = $state<LibraryPrefs>(readPreferences().library);

  const likedSet = $derived(new Set(likedIds));
  const likedTracks = $derived(tracks.filter((t) => likedSet.has(t.id)));
  const completedOffline = $derived(
    downloadState.entries.filter((entry) => entry.status === "completed"),
  );
  const pinnedIds = $derived(new Set(libraryPrefs.pinnedPlaylistIds));
  const cardScale = $derived(libraryPrefs.cardScale);

  function isOfflineEntry(entry: LibraryEntry) {
    return entry.kind === "playlist" && isOfflinePlaylistId(entry.id);
  }

  function isPinnedPlaylist(entry: LibraryEntry) {
    if (entry.kind !== "playlist") return false;
    if (isOfflineEntry(entry)) return libraryPrefs.offlinePlaylistPinned !== false;
    return pinnedIds.has(entry.id);
  }

  function scaledPx(base: number) {
    return Math.round(base * cardScale);
  }

  const accountName = $derived(youtubeName || spotifyName || "Guest");
  const accountHandle = $derived(
    youtubeHandle
      ? (youtubeHandle.startsWith("@") ? youtubeHandle : `@${youtubeHandle}`)
      : youtubeEmail || (spotifyConnected && !youtubeConnected ? "Spotify" : ""),
  );
  const accountThumb = $derived(youtubeThumb || spotifyThumb || "");
  const accountInitial = $derived((accountName || "G").trim().charAt(0).toUpperCase() || "G");

  const totalPlays = $derived(listening?.total_plays ?? 0);
  const uniquePlayed = $derived(listening?.unique_tracks ?? 0);
  const repeatPlays = $derived(Math.max(0, totalPlays - uniquePlayed));
  const listeningTime = $derived(formatListeningTime(listening?.listened_ms ?? 0));
  const librarySongs = $derived(listening?.library.tracks ?? tracks.length);
  const libraryPlaylists = $derived(listening?.library.playlists ?? playlists.length);

  function playlistEntries(): LibraryEntry[] {
    const out: LibraryEntry[] = [];
    if (playlists.length > 0 || tracks.length > 0 || completedOffline.length > 0) {
      const hasLiked = likedTracks.length > 0 || tracks.length > 0;
      if (hasLiked) {
        out.push({
          key: "liked",
          id: "liked",
          kind: "liked",
          title: "Liked Songs",
          subtitle: `Playlist • ${likedTracks.length} songs`,
          thumb: null,
          count: likedTracks.length,
          owner: "You",
          source: "local",
          raw: null,
        });
      }
      if (completedOffline.length > 0) {
        out.push({
          key: `playlist:${OFFLINE_PLAYLIST_ID}`,
          id: OFFLINE_PLAYLIST_ID,
          kind: "playlist",
          title: "Offline songs",
          subtitle: `You • ${completedOffline.length} songs`,
          thumb: null,
          count: completedOffline.length,
          owner: "You",
          source: "local",
          raw: offlinePlaylistMeta(completedOffline.length),
        });
      }
    }
    for (const p of playlists) {
      out.push({
        key: `playlist:${p.id}`,
        id: p.id,
        kind: "playlist",
        title: p.name,
        subtitle: `${p.owner || sourceLabel(p.source)} • ${p.track_count} songs`,
        thumb: p.thumbnail,
        count: p.track_count,
        owner: p.owner || sourceLabel(p.source),
        source: p.source,
        raw: p,
      });
    }
    return out;
  }

  // Only materialize the kinds the active filter (and search) can show. Building
  // entries for every album and artist on the default playlists view reads
  // thousands of records that are then filtered out immediately.
  const allEntries = $derived.by(() => {
    if (filter === "profile") return [];
    const wantPlaylists = filter === "playlist" || filter === "archived" || filter === "all";
    const wantAlbums = filter === "album" || filter === "all";
    const wantArtists = filter === "artist" || filter === "all";
    const out: LibraryEntry[] = wantPlaylists ? playlistEntries() : [];
    if (wantAlbums) {
      for (const a of albums) {
        out.push({
          key: `album:${a.id}`,
          id: a.id,
          kind: "album",
          title: a.title,
          subtitle: a.artist || "Album",
          thumb: a.thumbnail,
          count: 0,
          owner: a.artist || "",
          source: a.source,
          raw: a,
        });
      }
    }
    if (wantArtists) {
      for (const ar of artists) {
        out.push({
          key: `artist:${ar.id}`,
          id: ar.id,
          kind: "artist",
          title: ar.name,
          subtitle: "Artist",
          thumb: ar.thumbnail,
          count: 0,
          owner: "",
          source: ar.source,
          raw: ar,
        });
      }
    }
    return out;
  });

  const entries = $derived.by(() => {
    const isArchived = (entry: LibraryEntry) =>
      entry.kind === "playlist" && !!(entry.raw as DivinePlaylist | null)?.archived;
    let list = allEntries.filter((entry) => {
      if (filter === "archived") return isArchived(entry);
      if (isArchived(entry)) return false;
      if (filter === "all") return true;
      if (filter === "playlist") return entry.kind === "liked" || entry.kind === "playlist";
      if (filter === "album") return entry.kind === "album";
      if (filter === "artist") return entry.kind === "artist";
      return false;
    });
    const q = query.trim().toLowerCase();
    if (q) {
      list = list.filter((entry) => {
        const hay = `${entry.title} ${entry.subtitle} ${entry.owner}`.toLowerCase();
        return hay.includes(q);
      });
    } else {
      if (sort === "alpha") {
        list = [...list].sort((a, b) => {
          if (a.kind === "liked" && b.kind !== "liked") return -1;
          if (b.kind === "liked" && a.kind !== "liked") return 1;
          return a.title.localeCompare(b.title);
        });
      } else if (filter === "all") {
        const rank: Record<EntryKind, number> = { liked: 0, playlist: 1, album: 2, artist: 3 };
        list = [...list].sort((a, b) => rank[a.kind] - rank[b.kind]);
      }
    }
    if (sort !== "alpha") {
      const pinned = list.filter((entry) => isPinnedPlaylist(entry));
      const rest = list.filter((entry) => !isPinnedPlaylist(entry));
      return [...pinned, ...rest];
    }
    return list;
  });

  const sectionIndex = $derived(filter === "profile" ? 0 : 1);
  const viewMode = $derived<ViewMode>(
    filter === "album" ? "album" : filter === "artist" ? "artist" : sort === "alpha" ? "az" : "custom",
  );
  const filteredActive = $derived(filter === "album" || filter === "artist" || filter === "archived" || sort === "alpha");
  const viewLabel = $derived(
    viewMode === "custom" ? "Custom order" : viewMode === "az" ? "A–Z" : viewMode === "album" ? "Albums" : "Artists",
  );
  const showNewTile = $derived(!query.trim() && !loading);

  $effect(() => {
    let alive = true;
    const sync = () => {
      activeTrackId = appState.currentTrack?.id ?? null;
      isLandscape = appState.isLandscape;
      youtubeName = appState.youtubeAccountName;
      youtubeEmail = appState.youtubeAccountEmail;
      youtubeHandle = appState.youtubeAccountChannelHandle;
      youtubeThumb = appState.youtubeAccountThumbnail;
      spotifyName = appState.spotifyAccountName;
      spotifyThumb = appState.spotifyAccountThumbnail;
      spotifyConnected = appState.spotifyConnected;
      youtubeConnected = appState.youtubeMusicConnected;
    };
    sync();
    const off = onStateChange(sync);
    const offPrefs = subscribePreferences((prefs) => {
      libraryPrefs = prefs.library;
    });
    untrack(() => {
      void loadAll(() => alive);
      void loadListeningStats();
      void refreshDownloads().catch(() => {});
    });
    return () => {
      alive = false;
      off();
      offPrefs();
      if (toastTimer) clearTimeout(toastTimer);
    };
  });

  function showToast(message: string) {
    toast = message;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toast = "";
    }, 3200);
  }

  function sourceLabel(source: string) {
    return source === "youtube_music" ? "YouTube Music" : source === "youtube" ? "YouTube" : source === "spotify" ? "Spotify" : source === "monochrome" ? "Monochrome" : source === "apple_music" ? "Apple Music" : "Local";
  }

  function formatTime(ms: number) {
    const totalSeconds = Math.floor((ms || 0) / 1000);
    const m = Math.floor(totalSeconds / 60);
    const s = totalSeconds % 60;
    return `${m}:${s.toString().padStart(2, "0")}`;
  }

  function formatListeningTime(ms: number) {
    const totalMinutes = Math.floor((ms || 0) / 60000);
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    if (hours > 0) return `${hours}h ${minutes}m`;
    return `${minutes}m`;
  }

  async function loadListeningStats() {
    try {
      const stats = await getListeningStats();
      if (stats) listening = stats;
    } catch {}
  }

  function openProfile(origin?: Element | null) {
    setRouteSwept("/stats", origin);
  }

  function shortSubtitle(entry: LibraryEntry) {
    if (entry.kind === "liked") return `${entry.count} songs`;
    if (entry.kind === "artist") return "Artist";
    if (entry.kind === "album") return entry.owner || "Album";
    return `${entry.count} songs`;
  }

  async function loadAll(isAlive: () => boolean) {
    if (tracks.length === 0 && playlists.length === 0) loading = true;
    loadError = "";
    try {
      const results = await Promise.allSettled([
        getLibrary(),
        getPlaylists(),
        getArtists(),
        getAlbums(),
        getLikedTracks(),
      ]);
      if (!isAlive()) return;
      const [libRes, plRes, arRes, alRes, likedRes] = results;
      if (libRes.status === "fulfilled") tracks = libRes.value ?? [];
      if (plRes.status === "fulfilled") playlists = plRes.value ?? [];
      if (arRes.status === "fulfilled") artists = arRes.value ?? [];
      if (alRes.status === "fulfilled") albums = alRes.value ?? [];
      if (likedRes.status === "fulfilled") likedIds = likedRes.value ?? [];
      if (libRes.status === "fulfilled") {
        try {
          const freshLikes = await getLikedTracks();
          if (!isAlive()) return;
          likedIds = freshLikes;
        } catch {}
      }
      if (results.some((r) => r.status === "fulfilled")) {
        scheduleLibraryCacheWrite({ tracks, playlists, artists, albums, likedIds });
      }
      if (results.every((r) => r.status === "rejected")) {
        if (playlists.length === 0 && tracks.length === 0) {
          loadError = errorMessage((libRes as PromiseRejectedResult).reason, "Could not load your library.");
        }
      } else {
        const firstError = results.find((r) => r.status === "rejected") as PromiseRejectedResult | undefined;
        if (firstError && playlists.length === 0 && tracks.length === 0) {
          loadError = errorMessage(firstError.reason, "Could not load your library.");
        }
      }
      const pendingId = appState.openPlaylistId;
      if (pendingId) {
        appState.openPlaylistId = null;
        setRoute(`/playlist/${encodeURIComponent(pendingId)}`);
      }
    } catch (e) {
      if (isAlive() && playlists.length === 0 && tracks.length === 0) {
        loadError = errorMessage(e, "Could not load your library.");
      }
    } finally {
      if (isAlive()) loading = false;
    }
  }

  function reloadLibrary() {
    loadAll(() => true);
  }

  async function syncLibrary() {
    if (syncing) return;
    syncing = true;
    try {
      const report = await syncProviders();
      if (report && report.error) {
        showToast(`Synced with issues: ${report.error}`);
      } else {
        showToast("Library synced");
      }
      await loadAll(() => true);
      if (selected?.kind === "playlist") {
        await openEntry(selected, true);
      }
    } catch (e) {
      showToast(errorMessage(e, "Sync failed"));
    } finally {
      syncing = false;
    }
  }

  function setFilter(next: Filter) {
    filter = next;
    if (next !== "profile") lastListFilter = next;
    selected = null;
    filterOpen = false;
  }

  function showSection(index: number) {
    if (index === 0) {
      filter = "profile";
      selected = null;
    } else if (filter === "profile") {
      filter = lastListFilter;
    }
  }

  function handleSegmentKey(e: KeyboardEvent, index: number) {
    let next = index;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") next = 1;
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") next = 0;
    else return;
    e.preventDefault();
    showSection(next);
    segmentEls[next]?.focus();
  }

  function cycleView() {
    const next = VIEW_ORDER[(VIEW_ORDER.indexOf(viewMode) + 1) % VIEW_ORDER.length];
    selected = null;
    if (next === "album") {
      filter = "album";
      sort = "recents";
    } else if (next === "artist") {
      filter = "artist";
      sort = "recents";
    } else {
      filter = "playlist";
      sort = next === "az" ? "alpha" : "recents";
    }
    lastListFilter = filter === "profile" ? lastListFilter : filter;
  }

  function cycleLayout() {
    const next = LAYOUT_ORDER[(LAYOUT_ORDER.indexOf(layout) + 1) % LAYOUT_ORDER.length];
    layout = next;
    try {
      window.localStorage.setItem(LAYOUT_STORE, next);
    } catch {}
  }

  function paintEntries() {
    const all = allEntries;
    return all;
  }

  function playTrackItem(track: DivineTrack, list: DivineTrack[], index: number, originEl?: Element | null) {
    if (!track) return;
    const queue = list.length > 0 ? list : [track];
    const safeIndex = Math.max(0, Math.min(index, queue.length - 1));
    playNow(track, queue, safeIndex)
      .catch((e) => showToast(errorMessage(e, "Could not play this track.")));
    playMiniLanding({ sourceEl: originEl ?? null, thumbnail: track.thumbnail, color: track.color });
  }

  function playAll(list: DivineTrack[], shuffle = false, originEl?: Element | null) {
    if (list.length === 0) return;
    const index = shuffle ? Math.floor(Math.random() * list.length) : 0;
    playTrackItem(list[index], list, index, originEl);
  }

  function viewTrackArtist(e: Event, track: DivineTrack) {
    e.stopPropagation();
    e.preventDefault();
    openArtist(track.artist);
  }

  function trackMenuOpts(track: DivineTrack, index: number) {
    return { track, queue: collectionTracks, index };
  }

  async function openEntry(entry: LibraryEntry, force = false, originEl?: Element | null) {
    if (entry.kind === "playlist") {
      if (isOfflineEntry(entry)) {
        setRoute(`/playlist/${encodeURIComponent(entry.id)}`);
        return;
      }
      const latest = readPlaylistMeta(entry.id) ?? (entry.raw as DivinePlaylist | null);
      if (latest) {
        writePlaylistMeta(latest);
        playlists = upsertLibraryPlaylist(playlists, latest);
      }
      startPlaylistIntro(latest ?? entry.raw ?? { id: entry.id }, originEl);
      setRoute(`/playlist/${encodeURIComponent(entry.id)}`);
      return;
    }
    if (entry.kind === "artist") {
      const artist = entry.raw as DivineArtist | null;
      openArtist(artist?.name ?? entry.title, artist?.id ?? entry.id);
      return;
    }
    if (!force) {
      selected = entry;
      collectionTracks = [];
      collectionError = "";
    }
    const token = ++collectionToken;

    if (entry.kind === "liked") {
      collectionLoading = false;
      collectionTracks = likedTracks;
      if (collectionTracks.length === 0) {
        try {
          const ids = await getLikedTracks();
          if (token !== collectionToken) return;
          likedIds = ids ?? [];
          collectionTracks = tracks.filter((t) => likedSet.has(t.id));
        } catch {}
      }
      return;
    }

    collectionLoading = false;
    if (entry.kind === "album") {
      const album = (entry.raw as DivineAlbum) ?? {
        id: entry.id,
        title: entry.title,
        artist: entry.owner,
        year: null,
        thumbnail: entry.thumb,
        source: entry.source as any,
      };
      collectionTracks = tracks.filter(
        (t) =>
          t.album.trim().toLowerCase() === album.title.trim().toLowerCase() &&
          (album.artist.trim() === "" || t.artist.trim().toLowerCase() === album.artist.trim().toLowerCase()),
      );
    } else if (entry.kind === "artist") {
      const artist = (entry.raw as DivineArtist) ?? {
        id: entry.id,
        name: entry.title,
        thumbnail: entry.thumb,
        source: entry.source as any,
      };
      collectionTracks = tracks.filter(
        (t) =>
          t.artist.trim().toLowerCase() === artist.name.trim().toLowerCase() ||
          t.artist.toLowerCase().includes(artist.name.toLowerCase()),
      );
    }
  }

  function closeDetail() {
    collectionToken += 1;
    selected = null;
    collectionTracks = [];
    collectionError = "";
    collectionLoading = false;
    if (rootEl && !isLandscape) {
      const scroller = rootEl.closest(".content") as HTMLElement | null;
      if (scroller) scroller.scrollTop = 0;
    }
  }

  function closeMenu() {
    awaitingLongPressRelease = false;
    menuEntry = null;
  }

  function onBackdropClick(e: MouseEvent) {
    if (suppressBackdropClick) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    closeMenu();
  }

  function onBackdropContext(e: MouseEvent) {
    e.preventDefault();
    if (Date.now() - menuOpenedAt < 600) return;
    closeMenu();
  }

  function findEntry(id: string): LibraryEntry | null {
    return playlistEntries().find((e) => e.kind === "playlist" && e.id === id) ?? null;
  }

  function openMenuFor(entry: LibraryEntry, clientX: number, clientY: number) {
    if (entry.kind !== "playlist") return;
    const width = 246;
    const height = 322;
    const x = Math.max(10, Math.min(clientX, window.innerWidth - width - 10));
    const y = Math.max(10, Math.min(clientY, window.innerHeight - height - 10));
    menuPos = { x, y };
    menuOpenedAt = Date.now();
    menuEntry = entry;
  }

  function togglePin(entry: LibraryEntry) {
    if (entry.kind !== "playlist") return;
    const id = entry.id;
    const willUnpin = isPinnedPlaylist(entry);
    const offline = isOfflineEntry(entry);
    const next = updatePreferences((current) => ({
      ...current,
      library: offline
        ? { ...current.library, offlinePlaylistPinned: !willUnpin }
        : {
            ...current.library,
            pinnedPlaylistIds: willUnpin
              ? current.library.pinnedPlaylistIds.filter((pid) => pid !== id)
              : [...current.library.pinnedPlaylistIds, id],
          },
    }));
    libraryPrefs = next.library;
    closeMenu();
    showToast(willUnpin ? "Playlist unpinned" : "Playlist pinned");
  }

  function openMenuById(id: string, clientX: number, clientY: number) {
    const entry = findEntry(id);
    if (entry) openMenuFor(entry, clientX, clientY);
  }

  function entryMenu(node: HTMLElement, id: string) {
    let entryId = id;
    const clearTimer = () => {
      if (longPressTimer) {
        clearTimeout(longPressTimer);
        longPressTimer = undefined;
      }
    };
    const onContext = (e: MouseEvent) => {
      const entry = findEntry(entryId);
      if (!entry) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.pointerType === "touch" || e.pointerType === "pen") return;
      clearTimer();
      openMenuFor(entry, e.clientX, e.clientY);
    };
    const onDown = (e: PointerEvent) => {
      if (e.pointerType === "mouse") return;
      clearTimer();
      pressOrigin = { x: e.clientX, y: e.clientY };
      longPressTimer = setTimeout(() => {
        longPressTimer = undefined;
        const entry = findEntry(entryId);
        if (!entry) return;
        suppressClickUntil = Date.now() + 900;
        suppressClickTarget = node;
        awaitingLongPressRelease = true;
        try { navigator.vibrate?.(12); } catch {}
        openMenuFor(entry, pressOrigin.x, pressOrigin.y);
      }, 520);
    };
    const onMove = (e: PointerEvent) => {
      if (!longPressTimer) return;
      if (Math.hypot(e.clientX - pressOrigin.x, e.clientY - pressOrigin.y) > 10) clearTimer();
    };
    const onUp = () => clearTimer();
    node.addEventListener("contextmenu", onContext);
    node.addEventListener("pointerdown", onDown);
    node.addEventListener("pointermove", onMove);
    node.addEventListener("pointerup", onUp);
    node.addEventListener("pointercancel", onUp);
    node.addEventListener("pointerleave", onUp);
    return {
      update(nextId: string) { entryId = nextId; },
      destroy() {
        clearTimer();
        node.removeEventListener("contextmenu", onContext);
        node.removeEventListener("pointerdown", onDown);
        node.removeEventListener("pointermove", onMove);
        node.removeEventListener("pointerup", onUp);
        node.removeEventListener("pointercancel", onUp);
        node.removeEventListener("pointerleave", onUp);
      },
    };
  }

  function openEdit(entry: LibraryEntry) {
    const raw = entry.raw as DivinePlaylist | null;
    const latest = readPlaylistMeta(entry.id) ?? raw;
    editEntry = entry;
    editName = latest?.name ?? entry.title;
    editDescription = latest?.description ?? "";
    editThumb = latest?.thumbnail ?? entry.thumb ?? "";
    editOriginalThumb = editThumb;
    editError = "";
    editSaving = false;
    menuEntry = null;
  }

  function openCoverPicker() {
    if (!coverInput) {
      const input = document.createElement("input");
      input.type = "file";
      input.accept = "image/*";
      input.onchange = () => void handleCoverFile(input.files?.[0]);
      input.click();
      return;
    }
    coverInput.value = "";
    coverInput.click();
  }

  async function handleCoverFile(file: File | undefined) {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      editError = "Choose an image file.";
      return;
    }
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ""));
        reader.onerror = () => reject(new Error("Could not read image"));
        reader.readAsDataURL(file);
      });
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error("Could not decode image"));
        img.src = dataUrl;
      });
      const size = 512;
      const scale = Math.min(1, size / Math.max(img.width || 1, img.height || 1));
      const w = Math.max(1, Math.round((img.width || 1) * scale));
      const h = Math.max(1, Math.round((img.height || 1) * scale));
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Could not process image");
      ctx.drawImage(img, 0, 0, w, h);
      editThumb = canvas.toDataURL("image/jpeg", 0.86);
      editError = "";
    } catch (e) {
      editError = errorMessage(e, "Could not load that image.");
    }
  }

  function updatePlaylistLocal(updated: DivinePlaylist) {
    playlists = upsertLibraryPlaylist(playlists, updated);
    writePlaylistMeta(updated);
    if (selected?.kind === "playlist" && selected.id === updated.id) {
      selected = {
        ...selected,
        title: updated.name,
        thumb: updated.thumbnail,
        subtitle: `${updated.owner || sourceLabel(updated.source)} • ${updated.track_count} songs`,
        raw: updated,
      };
    }
    writeLibraryCache({ tracks, playlists, artists, albums, likedIds });
  }

  async function saveEdit(e: Event) {
    e.preventDefault();
    if (!editEntry || editSaving) return;
    const name = editName.trim();
    if (!name) {
      editError = "Playlist name cannot be empty.";
      return;
    }
    editSaving = true;
    editError = "";
    try {
      const changes: { name: string; description: string; thumbnail?: string } = {
        name,
        description: editDescription,
      };
      if (editThumb !== editOriginalThumb) changes.thumbnail = editThumb;
      const updated = await updatePlaylistDetails(editEntry.id, changes);
      updatePlaylistLocal(updated);
      editEntry = null;
      showToast("Playlist updated");
    } catch (err) {
      editError = errorMessage(err, "Could not update playlist.");
    } finally {
      editSaving = false;
    }
  }

  async function toggleArchive(entry: LibraryEntry) {
    const raw = entry.raw as DivinePlaylist | null;
    if (!raw) return;
    closeMenu();
    try {
      const updated = await updatePlaylistDetails(entry.id, { archived: !raw.archived });
      updatePlaylistLocal(updated);
      showToast(updated.archived ? "Playlist archived" : "Playlist restored");
    } catch (e) {
      showToast(errorMessage(e, "Could not update playlist."));
    }
  }

  async function confirmDelete() {
    if (!deleteEntry || deleteBusy) return;
    const entry = deleteEntry;
    deleteBusy = true;
    try {
      if (isOfflineEntry(entry)) {
        const ids = downloadState.entries
          .filter((item) => item.status === "completed")
          .map((item) => item.track_id);
        let removed = 0;
        for (const id of ids) {
          try {
            await removeTrackDownload(id);
            removed += 1;
          } catch {
            // Keep removing the rest of the offline library.
          }
        }
        await refreshDownloads().catch(() => {});
        deleteEntry = null;
        showToast(
          removed > 0
            ? `Deleted ${removed} offline ${removed === 1 ? "song" : "songs"}`
            : "Offline songs deleted",
        );
        return;
      }
      await deletePlaylist(entry.id);
      const id = entry.id;
      playlists = playlists.filter((p) => p.id !== id);
      forgetPlaylist(id);
      writeLibraryCache({ tracks, playlists, artists, albums, likedIds });
      deleteEntry = null;
      showToast("Playlist deleted");
    } catch (e) {
      showToast(errorMessage(e, "Could not delete playlist."));
    } finally {
      deleteBusy = false;
    }
  }

  function quickChangeCover(entry: LibraryEntry) {
    openEdit(entry);
    setTimeout(() => openCoverPicker(), 0);
  }

  function resolveImportId(raw: string): string {
    const value = raw.trim();
    if (!value) return "";
    if (value.startsWith("spotify:") || value.startsWith("ytmusic:")) return value;
    try {
      const url = new URL(value);
      const host = url.hostname.toLowerCase();
      const segs = url.pathname.split("/").filter(Boolean);
      if (host.includes("spotify.com")) {
        const idx = segs.indexOf("playlist");
        const id = idx >= 0 ? segs[idx + 1] : segs[segs.length - 1];
        if (id) return `spotify:${id.split("?")[0]}`;
      }
      const list = url.searchParams.get("list");
      if (list) return `ytmusic:${list}`;
      if (host.includes("youtube.com") && segs[0] === "playlist" && segs[1]) {
        return `ytmusic:${segs[1]}`;
      }
    } catch {}
    if (/^[A-Za-z0-9]{22}$/.test(value)) return `spotify:${value}`;
    if (/^(PL|OLAK5uy_|RD|UU|LL)[A-Za-z0-9_-]+$/.test(value)) return `ytmusic:${value}`;
    return value.includes(":") ? value : `ytmusic:${value}`;
  }

  function resolveYouTubeImportId(raw: string): string {
    const value = raw.trim();
    if (!value) return "";
    if (value.startsWith("youtube:")) return value;
    try {
      const url = new URL(value);
      const host = url.hostname.toLowerCase();
      if (host === "music.youtube.com") return resolveImportId(value);
      const isYouTubeHost = host === "youtube.com" || host === "www.youtube.com" || host === "m.youtube.com" || host === "youtu.be";
      if (isYouTubeHost) {
        const segs = url.pathname.split("/").filter(Boolean);
        const list = url.searchParams.get("list");
        const playlistId = list || (segs[0] === "playlist" ? segs[1] : "");
        if (playlistId) {
          const cleaned = playlistId.startsWith("VL") ? playlistId.slice(2) : playlistId;
          return `youtube:${cleaned}`;
        }
        const videoId = url.searchParams.get("v")
          || ((segs[0] === "shorts" || segs[0] === "embed") ? segs[1] : "")
          || (host === "youtu.be" ? segs[0] : "");
        if (videoId) return `youtube:video:${videoId}`;
        return value;
      }
    } catch {}
    if (/^(PL|VL|OLAK5uy_)[A-Za-z0-9_-]+$/.test(value)) {
      const cleaned = value.startsWith("VL") ? value.slice(2) : value;
      return `youtube:${cleaned}`;
    }
    if (/^[A-Za-z0-9_-]{11}$/.test(value)) return `youtube:video:${value}`;
    return resolveImportId(value);
  }

  async function submitImport(resolve: (raw: string) => string = resolveImportId) {
    const id = resolve(importValue);
    if (!id) {
      importError = "Paste a playlist link or id.";
      return;
    }
    importBusy = true;
    importError = "";
    try {
      const playlist = await importPlaylist(id);
      importOpen = false;
      importValue = "";
      if (playlist) {
        playlists = upsertLibraryPlaylist(playlists, playlist);
        rememberPlaylist(playlist);
        writeLibraryCache({ tracks, playlists, artists, albums, likedIds });
        filter = "playlist";
        lastListFilter = "playlist";
        selected = null;
        setRoute(`/playlist/${encodeURIComponent(playlist.id)}`);
      }
    } catch (e) {
      importError = errorMessage(e, "Could not import that playlist.");
    } finally {
      importBusy = false;
    }
  }

  function openCreatedPlaylist(playlist: DivinePlaylist) {
    importOpen = false;
    importTab = "link";
    importValue = "";
    newPlaylistName = "";
    pickedM3u = "";
    pickedFiles = [];
    importError = "";
    playlists = upsertLibraryPlaylist(playlists, playlist);
    rememberPlaylist(playlist);
    writeLibraryCache({ tracks, playlists, artists, albums, likedIds });
    filter = "playlist";
    lastListFilter = "playlist";
    selected = null;
    setRoute(`/playlist/${encodeURIComponent(playlist.id)}`);
  }

  async function submitNewPlaylist() {
    const name = newPlaylistName.trim();
    if (!name) {
      importError = "Give the playlist a name.";
      return;
    }
    importBusy = true;
    importError = "";
    try {
      const playlist = await createPlaylist(name);
      openCreatedPlaylist(playlist);
    } catch (e) {
      importError = errorMessage(e, "Could not create the playlist.");
    } finally {
      importBusy = false;
    }
  }

  async function pickM3uFile() {
    importError = "";
    try {
      const path = await pickPlaylistFile();
      if (path) pickedM3u = path;
    } catch (e) {
      importError = errorMessage(e, "Could not open the file picker.");
    }
  }

  async function submitM3uImport() {
    if (!pickedM3u) {
      importError = "Choose a .m3u or .m3u8 file first.";
      return;
    }
    importBusy = true;
    importError = "";
    try {
      const result = await importM3uPlaylist(pickedM3u, newPlaylistName.trim() || null);
      if (result.missing.length > 0) {
        showToast(`${result.imported} imported · ${result.missing.length} files not found`);
      }
      openCreatedPlaylist(result.playlist);
    } catch (e) {
      importError = errorMessage(e, "Could not import that playlist file.");
    } finally {
      importBusy = false;
    }
  }

  async function pickLocalFiles(folder: boolean) {
    importError = "";
    try {
      const paths = folder ? await pickAudioFolder() : await pickLocalAudioFiles();
      if (paths.length > 0) pickedFiles = paths;
    } catch (e) {
      importError = errorMessage(e, "Could not open the file picker.");
    }
  }

  async function submitLocalImport() {
    if (pickedFiles.length === 0) {
      importError = "Choose audio files or a folder first.";
      return;
    }
    importBusy = true;
    importError = "";
    try {
      const created = await createPlaylist(newPlaylistName.trim() || "Local playlist");
      const imported = await addLocalFiles(created.id, pickedFiles);
      openCreatedPlaylist(imported.playlist ?? created);
    } catch (e) {
      importError = errorMessage(e, "Could not import those files.");
    } finally {
      importBusy = false;
    }
  }

  function handleGlobalKey(e: KeyboardEvent) {
    if (e.key !== "Escape") return;
    if (menuEntry) { e.preventDefault(); closeMenu(); }
    else if (editEntry) { e.preventDefault(); editEntry = null; }
    else if (deleteEntry) { e.preventDefault(); deleteEntry = null; }
    else if (filterOpen) { e.preventDefault(); filterOpen = false; }
    else if (accountOpen) { e.preventDefault(); accountOpen = false; }
    else if (importOpen) { e.preventDefault(); importOpen = false; }
    else if (selected) { e.preventDefault(); closeDetail(); }
  }

  $effect(() => {
    const onClickCapture = (e: MouseEvent) => {
      const target = e.target as Node | null;
      const onSuppressedEntry = suppressClickTarget && target && (target === suppressClickTarget || suppressClickTarget.contains(target));
      if (Date.now() < suppressClickUntil && onSuppressedEntry) {
        suppressClickUntil = 0;
        suppressClickTarget = null;
        e.preventDefault();
        e.stopPropagation();
      }
    };
    const onRelease = () => {
      if (!awaitingLongPressRelease) return;
      awaitingLongPressRelease = false;
      suppressBackdropClick = true;
      if (backdropGuardTimer) clearTimeout(backdropGuardTimer);
      backdropGuardTimer = setTimeout(() => {
        suppressBackdropClick = false;
      }, 500);
    };
    window.addEventListener("keydown", handleGlobalKey);
    window.addEventListener("click", onClickCapture, true);
    window.addEventListener("pointerup", onRelease, true);
    window.addEventListener("pointercancel", onRelease, true);
    return () => {
      window.removeEventListener("keydown", handleGlobalKey);
      window.removeEventListener("click", onClickCapture, true);
      window.removeEventListener("pointerup", onRelease, true);
      window.removeEventListener("pointercancel", onRelease, true);
      if (backdropGuardTimer) clearTimeout(backdropGuardTimer);
    };
  });
</script>

{#snippet pinGlyph(size: number, filled = false)}
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill={filled ? "currentColor" : "none"}
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    class="pin-glyph"
  >
    <path d="M9 3h6l-1 6 3.5 3.5v1.5h-11v-1.5L10 9Z" />
    <path d="M12 14v7" fill="none" />
  </svg>
{/snippet}

{#snippet profileBanner()}
  <button class="profile-banner" type="button" onclick={(e) => openProfile(e.currentTarget)} aria-label={`${accountName} listening stats`}>
    <span class="banner-top">
      <span class="banner-avatar">
        {#if accountThumb}
          <img src={accountThumb} alt="" draggable="false" />
        {:else}
          <span class="banner-initial">{accountInitial}</span>
        {/if}
      </span>
      <span class="banner-copy">
        <span class="banner-name">{accountName}</span>
        <span class="banner-handle">{accountHandle || "Local library"}</span>
      </span>
      <span class="banner-chevron" aria-hidden="true">
        <Icon name="chevron-right" size={18} />
      </span>
    </span>
    <span class="banner-stats">
      <span class="banner-stat">
        <span class="banner-stat-value">{librarySongs}</span>
        <span class="banner-stat-label">Songs</span>
      </span>
      <span class="banner-stat">
        <span class="banner-stat-value">{libraryPlaylists}</span>
        <span class="banner-stat-label">Playlists</span>
      </span>
      <span class="banner-stat">
        <span class="banner-stat-value">{repeatPlays}</span>
        <span class="banner-stat-label">Repeat plays</span>
      </span>
      <span class="banner-stat">
        <span class="banner-stat-value">{listeningTime}</span>
        <span class="banner-stat-label">Listening</span>
      </span>
    </span>
  </button>
{/snippet}

{#snippet segmented()}
  {#if fluidTheme}
    <FluidGlassTabs
      ariaLabel="Library section"
      value={filter === "profile" ? "profile" : "playlists"}
      size="md"
      options={[
        { value: "profile", label: "Profile" },
        { value: "playlists", label: "Playlists" },
      ]}
      onChange={(value) => showSection(value === "profile" ? 0 : 1)}
    />
  {:else}
    <div class="segment" role="tablist" aria-label="Library section">
      <span class="segment-thumb" style="transform: translateX({sectionIndex * 100}%)" aria-hidden="true"></span>
      {#each ["Profile", "Playlists"] as option, i (option)}
        <button
          bind:this={segmentEls[i]}
          class="segment-option"
          class:active={sectionIndex === i}
          role="tab"
          aria-selected={sectionIndex === i}
          tabindex={sectionIndex === i ? 0 : -1}
          onclick={() => showSection(i)}
          onkeydown={(e) => handleSegmentKey(e, i)}
        >
          {option}
        </button>
      {/each}
    </div>
  {/if}
{/snippet}

{#snippet controls()}
  <div class="list-controls">
    <div class="search-field">
      <span class="search-glyph" aria-hidden="true"><Icon name="search" size={17} /></span>
      <input
        type="search"
        placeholder="Search your library"
        aria-label="Search your library"
        autocomplete="off"
        autocorrect="off"
        spellcheck="false"
        bind:value={query}
      />
      {#if query.length > 0}
        <button class="search-clear" aria-label="Clear search" onclick={() => (query = "")}>
          <Icon name="close" size={15} />
        </button>
      {/if}
    </div>
    <button
      class="round-btn"
      class:spinning={syncing}
      aria-label={syncing ? "Syncing library" : "Sync library"}
      title="Sync library"
      onclick={syncLibrary}
    >
      <Icon name="sync" size={20} />
    </button>
    <button
      class="round-btn view-btn"
      aria-label={`View: ${viewLabel}`}
      title={viewLabel}
      onclick={cycleView}
    >
      {#if viewMode === "az"}
        <span class="az-glyph">A–Z</span>
      {:else if viewMode === "album"}
        <Icon name="disc" size={21} />
      {:else if viewMode === "artist"}
        <Icon name="mic" size={20} />
      {:else}
        <Icon name="reorder-three" size={21} />
      {/if}
    </button>
    <button class="round-btn" aria-label="Change layout" title="Change layout" onclick={cycleLayout}>
      <Icon name={LAYOUT_ICON[layout]} size={20} />
    </button>
  </div>
{/snippet}

{#snippet profilePanel()}
  <div class="profile-panel">
    {@render profileBanner()}
    <section class="panel-card" aria-label="Connected accounts">
      <div class="panel-title">Connected services</div>
      <div class="service-row">
        <span class="service-icon yt"><Icon name="youtube" size={20} /></span>
        <div class="service-copy">
          <span class="service-name">{youtubeConnected ? (youtubeName || "YouTube Music") : "YouTube Music"}</span>
          <span class="service-sub">{youtubeConnected ? (youtubeEmail || youtubeHandle || "Connected") : "Not connected"}</span>
        </div>
        <span class="service-status" class:on={youtubeConnected}>{youtubeConnected ? "Connected" : "Off"}</span>
      </div>
      <div class="service-row">
        <span class="service-icon sp"><Icon name="spotify" size={20} /></span>
        <div class="service-copy">
          <span class="service-name">{spotifyConnected ? (spotifyName || "Spotify") : "Spotify"}</span>
          <span class="service-sub">{spotifyConnected ? "Library and playlists synced" : "Not connected"}</span>
        </div>
        <span class="service-status" class:on={spotifyConnected}>{spotifyConnected ? "Connected" : "Off"}</span>
      </div>
    </section>
    <div class="profile-actions">
      <button class="primary-action" onclick={syncLibrary} disabled={syncing}>
        <Icon name="sync" size={18} />
        <span>{syncing ? "Syncing…" : "Sync library"}</span>
      </button>
      <button class="secondary-action" onclick={() => setRoute("/settings")}>
        <Icon name="settings" size={18} />
        <span>Settings</span>
      </button>
    </div>
  </div>
{/snippet}

{#snippet coverBox(entry: LibraryEntry, size: number)}
  {#if entry.thumb}
    <span class="cover-box" class:round={entry.kind === "artist"} style="width:{size}px;height:{size}px">
      <img src={entry.thumb} alt="" draggable="false" loading="lazy" />
    </span>
  {:else if entry.kind === "liked"}
    <span class="cover-box liked" style="width:{size}px;height:{size}px">
      <Icon name="heart" size={Math.max(18, Math.round(size * 0.38))} filled />
    </span>
  {:else if isOfflineEntry(entry)}
    <span class="cover-box placeholder offline-cover" style="width:{size}px;height:{size}px">
      <Icon name="cloud-download" size={Math.max(16, Math.round(size * 0.34))} />
    </span>
  {:else}
    <span class="cover-box placeholder" class:round={entry.kind === "artist"} style="width:{size}px;height:{size}px">
      <Icon
        name={entry.kind === "artist" ? "user" : entry.kind === "album" ? "disc" : "music"}
        size={Math.max(16, Math.round(size * 0.34))}
      />
    </span>
  {/if}
{/snippet}

{#snippet entryList()}
  <div class="entries entries-{layout}">
    {#if layout === "list"}
      {#each entries as entry, i (entry.key)}
        <button class="entry-row" data-playlist-id={entry.kind === "playlist" ? entry.id : undefined} use:entryMenu={entry.id} onclick={(e) => openEntry(entry, false, e.currentTarget)} style="--i:{Math.min(i, 12)}">
          {@render coverBox(entry, scaledPx(56))}
          <span class="entry-copy">
            <span class="entry-title-line">
              <span class="entry-title">{entry.title}</span>
              {#if libraryPrefs.showPinnedLabel && isPinnedPlaylist(entry)}
                <span class="pin-badge" role="img" aria-label="Pinned playlist" title="Pinned playlist">
                  {@render pinGlyph(12, true)}
                  <span class="pin-badge-label">Pinned</span>
                </span>
              {/if}
            </span>
            <span class="entry-sub">{entry.subtitle}{entry.kind === "playlist" && (entry.raw as DivinePlaylist | null)?.archived ? " · Archived" : ""}</span>
          </span>
          <span class="entry-chevron" aria-hidden="true"><Icon name="chevron-right" size={17} /></span>
        </button>
      {/each}
      {#if showNewTile}
        <button class="entry-row new-row" onclick={() => (importOpen = true)}>
          <span class="dashed-box"><Icon name="plus" size={24} /></span>
          <span class="entry-copy">
            <span class="entry-title">New playlist</span>
            <span class="entry-sub">Import from Spotify or YouTube Music</span>
          </span>
        </button>
      {/if}
    {:else if layout === "columns"}
      {#each entries as entry, i (entry.key)}
        <button class="entry-chip" data-playlist-id={entry.kind === "playlist" ? entry.id : undefined} use:entryMenu={entry.id} onclick={(e) => openEntry(entry, false, e.currentTarget)} style="--i:{Math.min(i, 12)}">
          {@render coverBox(entry, scaledPx(46))}
          <span class="chip-title">{entry.title}</span>
          {#if libraryPrefs.showPinnedLabel && isPinnedPlaylist(entry)}
            <span class="pin-badge icon-only" role="img" aria-label="Pinned playlist" title="Pinned playlist">
              {@render pinGlyph(14, true)}
            </span>
          {/if}
        </button>
      {/each}
      {#if showNewTile}
        <button class="entry-chip" onclick={() => (importOpen = true)}>
          <span class="dashed-box small"><Icon name="plus" size={22} /></span>
          <span class="chip-title">New playlist</span>
        </button>
      {/if}
    {:else}
      {#each entries as entry, i (entry.key)}
        <button class="entry-tile" class:artist-tile={entry.kind === "artist"} data-playlist-id={entry.kind === "playlist" ? entry.id : undefined} use:entryMenu={entry.id} onclick={(e) => openEntry(entry, false, e.currentTarget)} style="--i:{Math.min(i, 12)}">
          <span class="tile-cover-wrap">
            {@render coverBox(entry, scaledPx(200))}
            {#if libraryPrefs.showPinnedLabel && isPinnedPlaylist(entry)}
              <span class="tile-pin" role="img" aria-label="Pinned playlist" title="Pinned playlist">
                {@render pinGlyph(14, true)}
              </span>
            {/if}
          </span>
          <span class="tile-title">{entry.title}</span>
          <span class="tile-sub">{shortSubtitle(entry)}</span>
        </button>
      {/each}
      {#if showNewTile}
        <button class="entry-tile" onclick={() => (importOpen = true)}>
          <span class="new-tile-box"><Icon name="plus" size={30} /></span>
          <span class="tile-title">New playlist</span>
          <span class="tile-sub">Import a link</span>
        </button>
      {/if}
    {/if}
  </div>
{/snippet}

{#snippet detailView()}
  {#if selected}
    <div class="detail">
      <div class="detail-head">
        <button class="back-btn" aria-label="Back to library" onclick={closeDetail}>
          <Icon name="chevron-left" size={22} />
        </button>
        <button class="play-all" aria-label={`Play ${selected.title}`} onclick={(e) => playAll(collectionTracks, false, e.currentTarget)} disabled={collectionTracks.length === 0}>
          <Icon name="play" size={20} />
        </button>
        <button class="play-all ghost" aria-label={`Shuffle ${selected.title}`} onclick={(e) => playAll(collectionTracks, true, e.currentTarget)} disabled={collectionTracks.length === 0}>
          <Icon name="shuffle" size={19} />
        </button>
        <button class="sync-detail" aria-label="Refresh playlist" title="Refresh playlist" onclick={() => openEntry(selected!, true)}>
          <Icon name="sync" size={19} />
        </button>
      </div>
      <div class="detail-hero">
        {#if selected.thumb}
          <div class="detail-cover">
            <img src={selected.thumb} alt="" draggable="false" />
          </div>
        {:else if selected.kind === "liked"}
          <div class="detail-cover liked"><Icon name="heart" size={44} filled /></div>
        {:else if selected.kind === "artist"}
          <div class="detail-cover placeholder round"><Icon name="user" size={44} /></div>
        {:else}
          <div class="detail-cover placeholder"><Icon name={selected.kind === "album" ? "disc" : "music"} size={44} /></div>
        {/if}
        <div class="detail-copy">
          <span class="detail-kind">
            {selected.kind === "liked" ? "PLAYLIST" : selected.kind === "playlist" ? "PLAYLIST" : selected.kind === "album" ? "ALBUM" : "ARTIST"}
          </span>
          <h2>{selected.title}</h2>
          <p>
            {selected.owner || sourceLabel(selected.source)}
            {#if selected.kind === "playlist" || selected.kind === "liked" || selected.kind === "album"}
              · {collectionLoading ? selected.count : collectionTracks.length || selected.count} songs
            {/if}
            {#if selected.kind === "playlist"} · {sourceLabel(selected.source)}{/if}
          </p>
          {#if selected.kind === "playlist" && (selected.raw as DivinePlaylist | null)?.description}
            <p class="detail-desc">{(selected.raw as DivinePlaylist).description}</p>
          {/if}
        </div>
      </div>

      {#if collectionLoading}
        <div class="track-skeleton" aria-live="polite">
          <span class="skeleton-line"></span>
          <span class="skeleton-line"></span>
          <span class="skeleton-line short"></span>
        </div>
      {:else if collectionError}
        <div class="state-box error" role="alert">
          <span>{collectionError}</span>
          <button class="retry-btn" onclick={() => openEntry(selected!, true)}>Try again</button>
        </div>
      {:else if collectionTracks.length === 0}
        <div class="state-box">
          {selected.kind === "artist" ? "No cached tracks for this artist." :
           selected.kind === "album" ? "No cached tracks for this album." :
           selected.kind === "liked" ? "Songs you like will show up here." :
           "This playlist has no playable tracks."}
        </div>
      {:else}
        <div class="track-list">
          {#each collectionTracks as track, i (track.id + ":" + i)}
            <button
              class="track-row"
              class:active-track={activeTrackId === track.id}
              use:trackMenuAction={() => trackMenuOpts(track, i)}
              aria-label={`Play ${track.title} by ${track.artist}`}
              onclick={(e) => playTrackItem(track, collectionTracks, i, e.currentTarget.querySelector('.track-art'))}
            >
              <span class="track-index">
                {#if activeTrackId === track.id}
                  <Icon name="play" size={13} />
                {:else}
                  {String(i + 1).padStart(2, "0")}
                {/if}
              </span>
              <span class="track-art" data-mini-origin>
                {#if track.thumbnail}
                  <img src={track.thumbnail} alt="" draggable="false" loading="lazy" />
                {:else}
                  <Icon name="music" size={16} />
                {/if}
              </span>
              <span class="track-info">
                <span class="track-title">{track.title}</span>
                <span class="track-artist">
                  <span
                    class="artist-link"
                    role="link"
                    tabindex="0"
                    onclick={(e) => viewTrackArtist(e, track)}
                    onkeydown={(e) => { if (e.key === "Enter" || e.key === " ") viewTrackArtist(e, track); }}
                  >{track.artist}</span>{track.album ? ` · ${track.album}` : ""}
                </span>
              </span>
              <span class="track-source">{track.source === "youtube_music" ? "YT" : track.source === "youtube" ? "YTV" : track.source === "spotify" ? "SP" : track.source === "monochrome" ? "MONO" : track.source === "apple_music" ? "AM" : "LOC"}</span>
              <span class="track-duration">{formatTime(track.duration_ms)}</span>
            </button>
          {/each}
        </div>
      {/if}
    </div>
  {/if}
{/snippet}

<div
  class="library-root"
  class:landscape={isLandscape}
  class:density-compact={libraryPrefs.density === "compact"}
  class:hide-subtitles={!libraryPrefs.showSubtitles}
  style="--lib-scale:{cardScale}; --tile-cover-w:{Math.round(Math.min(1.04, cardScale) * 100)}%"
  bind:this={rootEl}
>
  {#if isLandscape}
    <section class="land-right">
      <div class="land-right-inner">
        <header class="lib-header">
          <h1>Library</h1>
          <div class="corner-pill">
            <button
              class="pill-btn filter-btn"
              class:filtered={filteredActive}
              aria-label="Filter library"
              onclick={() => (filterOpen = true)}
            >
              <Icon name="filter" size={21} />
            </button>
            <button class="pill-avatar" aria-label="Account menu" onclick={() => (accountOpen = true)}>
              {#if accountThumb}
                <img src={accountThumb} alt="" draggable="false" />
              {:else}
                <span>{accountInitial}</span>
              {/if}
            </button>
          </div>
        </header>
        <div class="land-subnav">{@render segmented()}</div>
        {#if filter === "profile"}
          {@render profilePanel()}
        {:else if selected}
          {@render detailView()}
        {:else}
          {@render controls()}
          {#if loading}
            <div class="state-box" aria-live="polite">Loading library…</div>
          {:else if loadError && entries.length === 0}
            <div class="state-box error" role="alert">
              <span>{loadError}</span>
              <button class="retry-btn" onclick={reloadLibrary}>Try again</button>
            </div>
          {:else}
            {@render entryList()}
          {/if}
        {/if}
      </div>
    </section>
  {:else}
    <header class="lib-header">
      <h1>Library</h1>
      <div class="corner-pill">
        <button
          class="pill-btn filter-btn"
          class:filtered={filteredActive}
          aria-label="Filter library"
          onclick={() => (filterOpen = true)}
        >
          <Icon name="filter" size={21} />
        </button>
        <button class="pill-avatar" aria-label="Account menu" onclick={() => (accountOpen = true)}>
          {#if accountThumb}
            <img src={accountThumb} alt="" draggable="false" />
          {:else}
            <span>{accountInitial}</span>
          {/if}
        </button>
      </div>
    </header>

    <div class="portrait-body">
      <div class="portrait-segment">{@render segmented()}</div>

      {#if filter === "profile"}
        {@render profilePanel()}
      {:else if selected}
        {@render detailView()}
      {:else}
        {@render controls()}
        {#if loading}
          <div class="state-box" aria-live="polite">Loading library…</div>
        {:else if loadError && entries.length === 0}
          <div class="state-box error" role="alert">
            <span>{loadError}</span>
            <button class="retry-btn" onclick={reloadLibrary}>Try again</button>
          </div>
        {:else if entries.length === 0}
          <div class="state-box">
            {query.trim() ? "No matches in your library." : filter === "album" ? "No albums yet." : filter === "artist" ? "No artists yet." : filter === "all" ? "Your library is empty." : "No playlists yet."}
          </div>
        {:else}
          {@render entryList()}
        {/if}
      {/if}
    </div>
  {/if}

  {#if filterOpen}
    <div class="sheet-backdrop" role="presentation" onclick={(e) => { if (e.target === e.currentTarget) filterOpen = false; }}>
      <div class="sheet" role="dialog" aria-modal="true" aria-label="Filter library">
        <div class="sheet-handle" aria-hidden="true"></div>
        <div class="sheet-title">Filter</div>
        <div class="sheet-list">
          {#each [
            { id: "all", label: "All", icon: "apps" },
            { id: "playlist", label: "Playlists", icon: "list" },
            { id: "album", label: "Albums", icon: "disc" },
            { id: "artist", label: "Artists", icon: "mic" },
            { id: "archived", label: "Archived", icon: "archive" },
          ] as option}
            <button
              class="sheet-row"
              class:active={filter === option.id}
              onclick={() => setFilter(option.id as Filter)}
            >
              <Icon name={option.icon} size={19} />
              <span>{option.label}</span>
              {#if filter === option.id}
                <span class="row-check"><Icon name="checkmark" size={17} /></span>
              {/if}
            </button>
          {/each}
        </div>
        <div class="sheet-label">Sort</div>
        <div class="sort-chips">
          <button class="sort-chip" class:active={sort === "recents"} onclick={() => { sort = "recents"; filterOpen = false; }}>
            Custom order
          </button>
          <button class="sort-chip" class:active={sort === "alpha"} onclick={() => { sort = "alpha"; filterOpen = false; }}>
            A–Z
          </button>
        </div>
      </div>
    </div>
  {/if}

  {#if accountOpen}
    <div class="sheet-backdrop" role="presentation" onclick={(e) => { if (e.target === e.currentTarget) accountOpen = false; }}>
      <div class="sheet" role="dialog" aria-modal="true" aria-label="Account">
        <div class="sheet-handle" aria-hidden="true"></div>
        <div class="account-head">
          <span class="account-avatar">
            {#if accountThumb}
              <img src={accountThumb} alt="" draggable="false" />
            {:else}
              <span>{accountInitial}</span>
            {/if}
          </span>
          <div class="account-copy">
            <span class="account-name">{accountName}</span>
            <span class="account-sub">{accountHandle || "Local session"}</span>
          </div>
        </div>
        <div class="sheet-list">
          <button class="sheet-row" onclick={() => { accountOpen = false; syncLibrary(); }}>
            <Icon name="sync" size={19} />
            <span>Sync library</span>
          </button>
          <button class="sheet-row" onclick={() => { accountOpen = false; setRoute("/settings"); }}>
            <Icon name="settings" size={19} />
            <span>Settings</span>
          </button>
        </div>
      </div>
    </div>
  {/if}

  {#if importOpen}
    <div class="sheet-backdrop" role="presentation" onclick={(e) => { if (e.target === e.currentTarget) importOpen = false; }}>
      <div class="sheet" role="dialog" aria-modal="true" aria-label="Add playlist">
        <div class="sheet-handle" aria-hidden="true"></div>
        <div class="sheet-title">Add playlist</div>
        {#if fluidTheme}
          <FluidGlassTabs
            ariaLabel="Playlist source"
            value={importTab}
            options={[
              { value: "link", label: "Link" },
              { value: "youtube", label: "YouTube" },
              { value: "empty", label: "Empty" },
              { value: "m3u", label: ".m3u file" },
              { value: "local", label: "Local files" },
            ]}
            onChange={(value) => { importTab = value as typeof importTab; importError = ""; }}
          />
        {:else}
          <div class="import-tabs" role="tablist" aria-label="Playlist source">
            <button type="button" role="tab" class:active={importTab === "link"} aria-selected={importTab === "link"} onclick={() => { importTab = "link"; importError = ""; }}>Link</button>
            <button type="button" role="tab" class:active={importTab === "youtube"} aria-selected={importTab === "youtube"} onclick={() => { importTab = "youtube"; importError = ""; }}>YouTube</button>
            <button type="button" role="tab" class:active={importTab === "empty"} aria-selected={importTab === "empty"} onclick={() => { importTab = "empty"; importError = ""; }}>Empty</button>
            <button type="button" role="tab" class:active={importTab === "m3u"} aria-selected={importTab === "m3u"} onclick={() => { importTab = "m3u"; importError = ""; }}>.m3u file</button>
            <button type="button" role="tab" class:active={importTab === "local"} aria-selected={importTab === "local"} onclick={() => { importTab = "local"; importError = ""; }}>Local files</button>
          </div>
        {/if}

        {#if importTab === "link"}
          <p class="sheet-hint">Paste a Spotify or YouTube Music playlist link.</p>
          <form class="import-form" onsubmit={(e) => { e.preventDefault(); submitImport(); }}>
            <input
              type="text"
              bind:value={importValue}
              placeholder="https://open.spotify.com/playlist/…"
              aria-label="Playlist link"
              autocomplete="off"
              autocorrect="off"
              spellcheck="false"
            />
            {#if importError}
              <div class="import-error" role="alert">{importError}</div>
            {/if}
            <div class="import-actions">
              <button type="button" class="secondary-action" onclick={() => { importOpen = false; importError = ""; }}>
                Cancel
              </button>
              <button type="submit" class="primary-action" disabled={importBusy}>
                {importBusy ? "Importing…" : "Import"}
              </button>
            </div>
          </form>
        {:else if importTab === "youtube"}
          <p class="sheet-hint">Paste a YouTube playlist or video link.</p>
          <form class="import-form" onsubmit={(e) => { e.preventDefault(); submitImport(resolveYouTubeImportId); }}>
            <input
              type="text"
              bind:value={importValue}
              placeholder="https://www.youtube.com/playlist?list=…"
              aria-label="YouTube playlist or video link"
              autocomplete="off"
              autocorrect="off"
              spellcheck="false"
            />
            {#if importError}
              <div class="import-error" role="alert">{importError}</div>
            {/if}
            <div class="import-actions">
              <button type="button" class="secondary-action" onclick={() => { importOpen = false; importError = ""; }}>
                Cancel
              </button>
              <button type="submit" class="primary-action" disabled={importBusy}>
                {importBusy ? "Importing…" : "Import"}
              </button>
            </div>
          </form>
        {:else if importTab === "empty"}
          <p class="sheet-hint">Start a new playlist and add songs afterward.</p>
          <form class="import-form" onsubmit={(e) => { e.preventDefault(); submitNewPlaylist(); }}>
            <input
              type="text"
              bind:value={newPlaylistName}
              placeholder="Playlist name"
              aria-label="Playlist name"
              autocomplete="off"
              spellcheck="false"
            />
            {#if importError}
              <div class="import-error" role="alert">{importError}</div>
            {/if}
            <div class="import-actions">
              <button type="button" class="secondary-action" onclick={() => { importOpen = false; importError = ""; }}>
                Cancel
              </button>
              <button type="submit" class="primary-action" disabled={importBusy}>
                {importBusy ? "Creating…" : "Create"}
              </button>
            </div>
          </form>
        {:else if importTab === "m3u"}
          <p class="sheet-hint">Import an .m3u or .m3u8 file with local audio paths.</p>
          <form class="import-form" onsubmit={(e) => { e.preventDefault(); submitM3uImport(); }}>
            <input
              type="text"
              bind:value={newPlaylistName}
              placeholder="Playlist name (optional)"
              aria-label="Playlist name"
              autocomplete="off"
              spellcheck="false"
            />
            <button type="button" class="file-pick-btn" onclick={() => void pickM3uFile()}>
              <Icon name="list" size={16} />
              <span>{pickedM3u ? pickedM3u.split(/[\\/]/).pop() : "Choose .m3u file"}</span>
            </button>
            {#if importError}
              <div class="import-error" role="alert">{importError}</div>
            {/if}
            <div class="import-actions">
              <button type="button" class="secondary-action" onclick={() => { importOpen = false; importError = ""; }}>
                Cancel
              </button>
              <button type="submit" class="primary-action" disabled={importBusy || !pickedM3u}>
                {importBusy ? "Importing…" : "Import"}
              </button>
            </div>
          </form>
        {:else}
          <p class="sheet-hint">Add FLAC, WAV, MP3, M4A and other local audio files.</p>
          <form class="import-form" onsubmit={(e) => { e.preventDefault(); submitLocalImport(); }}>
            <input
              type="text"
              bind:value={newPlaylistName}
              placeholder="Playlist name (optional)"
              aria-label="Playlist name"
              autocomplete="off"
              spellcheck="false"
            />
            <div class="file-pick-row">
              <button type="button" class="file-pick-btn" onclick={() => void pickLocalFiles(false)}>
                <Icon name="music" size={16} />
                <span>Choose files</span>
              </button>
              <button type="button" class="file-pick-btn" onclick={() => void pickLocalFiles(true)}>
                <Icon name="folder" size={16} />
                <span>Choose folder</span>
              </button>
            </div>
            {#if pickedFiles.length > 0}
              <p class="file-pick-summary">{pickedFiles.length} {pickedFiles.length === 1 ? "file" : "files"} selected</p>
            {/if}
            {#if importError}
              <div class="import-error" role="alert">{importError}</div>
            {/if}
            <div class="import-actions">
              <button type="button" class="secondary-action" onclick={() => { importOpen = false; importError = ""; }}>
                Cancel
              </button>
              <button type="submit" class="primary-action" disabled={importBusy || pickedFiles.length === 0}>
                {importBusy ? "Importing…" : "Import"}
              </button>
            </div>
          </form>
        {/if}
      </div>
    </div>
  {/if}

  {#if menuEntry}
    <div class="ctx-backdrop" role="presentation" onclick={onBackdropClick} oncontextmenu={onBackdropContext}></div>
    <div class="ctx-menu" role="menu" aria-label={`${menuEntry.title} options`} style="left:{menuPos.x}px; top:{menuPos.y}px;">
      <div class="ctx-head">
        <span class="ctx-thumb">
          {#if menuEntry.thumb}
            <img src={menuEntry.thumb} alt="" draggable="false" />
          {:else}
            <Icon name="music" size={18} />
          {/if}
        </span>
        <span class="ctx-copy">
          <span class="ctx-name">{menuEntry.title}</span>
          <span class="ctx-sub">{menuEntry.count} songs</span>
        </span>
      </div>
      <button
        class="ctx-item"
        class:pin-active={isPinnedPlaylist(menuEntry)}
        role="menuitem"
        aria-label={isPinnedPlaylist(menuEntry) ? "Unpin playlist" : "Pin playlist"}
        onclick={() => togglePin(menuEntry!)}
      >
        {@render pinGlyph(18, isPinnedPlaylist(menuEntry))}
        <span>{isPinnedPlaylist(menuEntry) ? "Unpin playlist" : "Pin playlist"}</span>
      </button>
      {#if !isOfflineEntry(menuEntry)}
        <button class="ctx-item" role="menuitem" onclick={() => openEdit(menuEntry!)}>
          <Icon name="pencil" size={18} /><span>Edit name &amp; details</span>
        </button>
        <button class="ctx-item" role="menuitem" onclick={() => quickChangeCover(menuEntry!)}>
          <Icon name="image" size={18} /><span>Change cover image</span>
        </button>
        <button class="ctx-item" role="menuitem" onclick={() => toggleArchive(menuEntry!)}>
          <Icon name="archive" size={18} /><span>{(menuEntry.raw as DivinePlaylist | null)?.archived ? "Restore playlist" : "Archive playlist"}</span>
        </button>
      {/if}
      <button class="ctx-item danger" role="menuitem" onclick={() => { deleteEntry = menuEntry; menuEntry = null; }}>
        <Icon name="trash" size={18} /><span>{isOfflineEntry(menuEntry) ? "Delete offline songs" : "Delete playlist"}</span>
      </button>
    </div>
  {/if}

  {#if editEntry}
    <div class="sheet-backdrop" role="presentation" onclick={(e) => { if (e.target === e.currentTarget && !editSaving) editEntry = null; }}>
      <div class="sheet edit-sheet" role="dialog" aria-modal="true" aria-label="Edit playlist">
        <div class="sheet-handle" aria-hidden="true"></div>
        <div class="sheet-title">Edit playlist</div>
        <form class="edit-form" onsubmit={saveEdit}>
          <div class="edit-cover-row">
            <button type="button" class="edit-cover" onclick={openCoverPicker} aria-label="Change playlist cover image">
              {#if editThumb}
                <img src={editThumb} alt="" draggable="false" />
              {:else}
                <Icon name="music" size={34} />
              {/if}
              <span class="edit-cover-badge"><Icon name="pencil" size={14} /></span>
            </button>
            <div class="edit-cover-copy">
              <span class="edit-label">Cover image</span>
              <span class="edit-hint">Tap the cover to choose a photo, or paste an image URL.</span>
              <div class="edit-cover-actions">
                <button type="button" class="edit-link" onclick={openCoverPicker}>Choose photo</button>
                {#if editThumb}
                  <button type="button" class="edit-link danger" onclick={() => (editThumb = "")}>Remove</button>
                {/if}
              </div>
            </div>
          </div>
          <input class="sheet-input" type="url" bind:value={editThumb} placeholder="https://… image URL" aria-label="Cover image URL" autocomplete="off" />
          <label class="edit-field">
            <span class="edit-label">Playlist name</span>
            <input class="sheet-input" type="text" bind:value={editName} maxlength="120" aria-label="Playlist name" autocomplete="off" />
          </label>
          <label class="edit-field">
            <span class="edit-label">Description</span>
            <textarea class="sheet-input edit-textarea" bind:value={editDescription} rows="3" maxlength="400" placeholder="Optional description" aria-label="Playlist description"></textarea>
          </label>
          {#if editError}
            <div class="import-error" role="alert">{editError}</div>
          {/if}
          <div class="import-actions">
            <button type="button" class="secondary-action" disabled={editSaving} onclick={() => (editEntry = null)}>Cancel</button>
            <button type="submit" class="primary-action" disabled={editSaving}>{editSaving ? "Saving…" : "Save changes"}</button>
          </div>
        </form>
        <input bind:this={coverInput} type="file" accept="image/*" hidden onchange={(e) => void handleCoverFile(e.currentTarget.files?.[0])} />
      </div>
    </div>
  {/if}

  {#if deleteEntry}
    <div class="sheet-backdrop" role="presentation" onclick={(e) => { if (e.target === e.currentTarget && !deleteBusy) deleteEntry = null; }}>
      <div class="sheet confirm-sheet" role="alertdialog" aria-modal="true" aria-label={isOfflineEntry(deleteEntry) ? "Delete offline songs" : "Delete playlist"}>
        <div class="sheet-handle" aria-hidden="true"></div>
        <div class="sheet-title">{isOfflineEntry(deleteEntry) ? "Delete offline songs?" : "Delete playlist?"}</div>
        {#if isOfflineEntry(deleteEntry)}
          <p class="sheet-hint">All {deleteEntry.count} downloaded {deleteEntry.count === 1 ? "song" : "songs"} will be removed from this device.</p>
        {:else}
          <p class="sheet-hint">“{deleteEntry.title}” will be removed from Divine. You can archive playlists instead if you want to keep them.</p>
        {/if}
        <div class="import-actions">
          <button type="button" class="secondary-action" disabled={deleteBusy} onclick={() => (deleteEntry = null)}>Cancel</button>
          <button type="button" class="danger-btn" disabled={deleteBusy} onclick={confirmDelete}>{deleteBusy ? "Deleting…" : isOfflineEntry(deleteEntry) ? "Delete offline songs" : "Delete"}</button>
        </div>
      </div>
    </div>
  {/if}

  {#if toast}
    <div class="toast" role="status">{toast}</div>
  {/if}
</div>

<style>
  .library-root {
    position: relative;
    min-height: 100%;
    padding: calc(6px + env(safe-area-inset-top, 0px)) 16px 220px;
    max-width: 1100px;
    margin: 0 auto;
  }

  .lib-header {
    position: sticky;
    top: 0;
    z-index: 30;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 8px 0 10px;
    margin: 0 -16px;
    padding-left: 16px;
    padding-right: 16px;
    background: var(--header-fade);
    backdrop-filter: blur(calc(16px * var(--bg-blur-scale, 1)));
    -webkit-backdrop-filter: blur(calc(16px * var(--bg-blur-scale, 1)));
  }

  .lib-header h1 {
    margin: 0;
    font-size: 34px;
    line-height: 1.05;
    font-weight: 700;
    letter-spacing: 0.4px;
  }

  .corner-pill {
    height: 46px;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 0 4px 0 6px;
    border-radius: 23px;
    background: var(--glass-chrome);
    border: 1px solid var(--chrome-fill-strong);
    box-shadow: inset 0 1px 0 var(--chrome-fill-strong), 0 10px 24px rgba(0, 0, 0, 0.55);
    backdrop-filter: blur(calc(18px * var(--bg-blur-scale, 1))) saturate(140%);
    -webkit-backdrop-filter: blur(calc(18px * var(--bg-blur-scale, 1))) saturate(140%);
  }

  .pill-btn {
    width: 38px;
    height: 36px;
    border: none;
    border-radius: 18px;
    background: transparent;
    color: var(--text, #f2f2ee);
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition: color 160ms ease, transform 120ms cubic-bezier(0.2, 0, 0, 1);
  }

  .pill-btn.filtered {
    color: var(--accent-red, #ff453a);
  }

  .pill-btn:active,
  .pill-avatar:active {
    transform: scale(0.92);
  }

  .pill-avatar {
    width: 36px;
    height: 36px;
    border: none;
    border-radius: 50%;
    overflow: hidden;
    padding: 0;
    background: var(--chrome-fill-stronger);
    color: var(--text, #f2f2ee);
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 15px;
    font-weight: 800;
    cursor: pointer;
  }

  .pill-avatar img,
  .account-avatar img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .portrait-body {
    display: flex;
    flex-direction: column;
  }

  .profile-banner {
    width: 100%;
    display: flex;
    flex-direction: column;
    gap: 16px;
    padding: 18px;
    border: 1px solid var(--chrome-fill-strong);
    border-radius: 22px;
    background: var(--chrome-fill-soft);
    color: var(--text, #f2f2ee);
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition:
      background-color 180ms ease,
      border-color 180ms ease,
      transform 120ms cubic-bezier(0.2, 0, 0, 1);
  }

  .banner-top {
    display: flex;
    align-items: center;
    gap: 14px;
    min-width: 0;
  }

  .banner-avatar {
    width: 60px;
    height: 60px;
    flex-shrink: 0;
    border-radius: 18px;
    overflow: hidden;
    display: grid;
    place-items: center;
    background: var(--chrome-fill-strong);
    color: var(--text, #f2f2ee);
  }

  .banner-avatar img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .banner-initial {
    font-size: 24px;
    font-weight: 700;
  }

  .banner-copy {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .banner-name {
    font-size: 21px;
    line-height: 1.15;
    font-weight: 700;
    letter-spacing: -0.02em;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .banner-handle {
    font-size: 13px;
    color: var(--text-2, #8c8c87);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .banner-chevron {
    display: flex;
    flex-shrink: 0;
    color: var(--text-2, #8c8c87);
  }

  .banner-stats {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 12px;
  }

  .banner-stat {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .banner-stat-value {
    font-size: clamp(20px, 3.2vw, 23px);
    line-height: 1.1;
    font-weight: 700;
    letter-spacing: -0.02em;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .banner-stat-label {
    font-size: 12px;
    font-weight: 500;
    color: var(--text-2, #8c8c87);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .profile-banner:active {
    transform: scale(0.99);
  }

  @media (hover: hover) and (pointer: fine) {
    .profile-banner:hover {
      background: var(--chrome-fill);
      border-color: var(--chrome-fill-stronger);
    }
  }

  @media (max-width: 520px) {
    .profile-banner {
      padding: 16px;
    }
    .banner-avatar {
      width: 54px;
      height: 54px;
      border-radius: 16px;
    }
    .banner-stats {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      row-gap: 12px;
    }
  }

  .stat-value {
    font-size: 18px;
    font-weight: 800;
    line-height: 1.05;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .stat-label {
    font-size: 11px;
    color: var(--text-2, #8c8c87);
    font-weight: 600;
    line-height: 1.15;
  }

  .portrait-segment {
    margin-top: 14px;
  }

  .segment {
    position: relative;
    display: flex;
    height: 40px;
    padding: 3px;
    border-radius: 20px;
    background: var(--recessed, #030303);
    box-shadow: var(--shadow-dn);
    overflow: hidden;
  }

  .segment-thumb {
    position: absolute;
    top: 3px;
    bottom: 3px;
    left: 3px;
    width: calc(50% - 3px);
    border-radius: 17px;
    background: var(--knob, #242424);
    box-shadow: var(--shadow-knob);
    transition: transform 200ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1));
  }

  .segment-option {
    position: relative;
    z-index: 1;
    flex: 1;
    border: none;
    border-radius: 17px;
    background: transparent;
    color: var(--text-2, #8c8c87);
    font-size: 14px;
    font-weight: 600;
    cursor: pointer;
    transition: color 180ms ease;
  }

  .segment-option.active {
    color: var(--text, #f2f2ee);
    font-weight: 700;
  }

  .list-controls {
    display: flex;
    align-items: center;
    gap: 7px;
    margin-top: 16px;
  }

  .search-field {
    flex: 1;
    min-width: 0;
    height: 44px;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0 10px 0 14px;
    border-radius: 22px;
    background: var(--surface, #1a1a1a);
    box-shadow: var(--shadow-dn);
    transition: box-shadow 160ms ease;
  }

  .search-glyph {
    display: flex;
    color: var(--text-2, #8c8c87);
    flex-shrink: 0;
  }

  .search-field input {
    flex: 1;
    min-width: 0;
    height: 100%;
    margin: 0;
    padding: 0;
    border: none;
    border-radius: 0;
    background: transparent;
    color: var(--text, #f2f2ee);
    font-size: 15px;
    line-height: 1;
    outline: none;
    box-shadow: none;
    appearance: none;
    -webkit-appearance: none;
  }

  .search-field input:focus,
  .search-field input:focus-visible {
    outline: none;
    box-shadow: none;
  }

  .search-field input::placeholder {
    color: var(--text-2, #8c8c87);
    opacity: 0.78;
  }

  .search-field input::-webkit-search-cancel-button,
  .search-field input::-webkit-search-decoration,
  .search-field input::-webkit-search-results-button,
  .search-field input::-webkit-search-results-decoration {
    display: none;
    -webkit-appearance: none;
  }

  .search-clear {
    width: 26px;
    height: 26px;
    border: none;
    border-radius: 50%;
    background: var(--chrome-fill-strong);
    color: var(--text-2, #8c8c87);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    cursor: pointer;
    padding: 0;
  }

  .search-clear:active {
    transform: scale(0.9);
  }

  .round-btn {
    width: 44px;
    height: 44px;
    flex-shrink: 0;
    padding: 0;
    border: none;
    border-radius: 50%;
    background: var(--surface, #1a1a1a);
    box-shadow: var(--shadow-up);
    color: var(--text, #f2f2ee);
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition: transform 120ms cubic-bezier(0.2, 0, 0, 1), color 160ms ease;
  }

  .round-btn:active {
    transform: scale(0.92);
    color: var(--accent-red, #ff453a);
  }

  .round-btn.spinning :global(svg) {
    animation: spin 900ms linear infinite;
  }

  .az-glyph {
    font-size: 13px;
    font-weight: 800;
    letter-spacing: -0.2px;
  }

  .entries {
    margin-top: 16px;
  }

  .entries-list {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .entry-row {
    width: 100%;
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 6px 8px;
    border: none;
    border-radius: 14px;
    background: transparent;
    color: var(--text, #f2f2ee);
    text-align: left;
    cursor: pointer;
    transition: background-color 140ms linear, transform 120ms cubic-bezier(0.2, 0, 0, 1);
    animation: rise 280ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
    animation-delay: calc(var(--i, 0) * 24ms);
  }

  .entry-row:active {
    background: var(--surface, #1a1a1a);
    transform: scale(0.99);
  }

  .entry-copy {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .entry-title-line {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }

  .entry-title {
    font-size: 16px;
    font-weight: 600;
    line-height: 1.15;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    min-width: 0;
  }

  .pin-glyph {
    display: block;
    flex-shrink: 0;
  }

  .pin-badge {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    flex-shrink: 0;
    padding: 2px 6px;
    border-radius: 8px;
    background: var(--chrome-fill-strong);
    color: var(--accent-red, #ff453a);
    font-size: 10px;
    font-weight: 700;
    line-height: 1.2;
    letter-spacing: 0.4px;
    text-transform: uppercase;
  }

  .pin-badge.icon-only {
    padding: 4px;
    border-radius: 9px;
  }

  .entry-sub {
    font-size: 13px;
    color: var(--text-2, #8c8c87);
    line-height: 1.2;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .entry-chevron {
    display: flex;
    color: var(--text-2, #8c8c87);
    opacity: 0.55;
    flex-shrink: 0;
  }

  .cover-box {
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    border-radius: 12px;
    overflow: hidden;
    background: var(--surface, #1a1a1a);
    color: var(--text-2, #8c8c87);
    box-shadow: inset 0 1px 0 var(--chrome-fill-strong), 0 4px 10px rgba(0, 0, 0, 0.45);
  }

  .cover-box.round {
    border-radius: 50%;
  }

  .cover-box img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .cover-box.liked {
    background: linear-gradient(145deg, #7a5cff 0%, #5b3cc4 55%, #3f2b91 100%);
    color: var(--ink-bright);
    box-shadow: inset 0 1px 0 var(--chrome-border-strong), 0 8px 18px rgba(60, 40, 150, 0.45);
  }

  .cover-box.placeholder {
    background: var(--surface, #1a1a1a);
  }

  .dashed-box {
    width: 56px;
    height: 56px;
    border-radius: 12px;
    border: 1.5px dashed var(--chrome-border-strong);
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--text, #f2f2ee);
    flex-shrink: 0;
  }

  .dashed-box.small {
    width: 46px;
    height: 46px;
    border-radius: 10px;
  }

  .entries-columns {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: calc(8px * var(--lib-scale, 1));
  }

  .entry-chip {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
    height: 60px;
    padding: 6px 10px 6px 6px;
    border: none;
    border-radius: 14px;
    background: var(--glass-panel);
    box-shadow: var(--shadow-up);
    color: var(--text, #f2f2ee);
    text-align: left;
    cursor: pointer;
    animation: rise 280ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
    animation-delay: calc(var(--i, 0) * 22ms);
    transition: transform 120ms cubic-bezier(0.2, 0, 0, 1);
  }

  .entry-chip:active {
    transform: scale(0.97);
  }

  .entry-chip .cover-box {
    border-radius: 9px;
  }

  .entry-chip .cover-box.round {
    border-radius: 50%;
  }

  .chip-title {
    flex: 1;
    min-width: 0;
    font-size: 13px;
    font-weight: 600;
    line-height: 1.15;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  .entries-covers2,
  .entries-covers3 {
    display: grid;
    gap: calc(16px * var(--lib-scale, 1)) calc(14px * var(--lib-scale, 1));
  }

  .entries-covers2 {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .entries-covers3 {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .entry-tile {
    min-width: 0;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    padding: 0;
    border: none;
    background: transparent;
    color: var(--text, #f2f2ee);
    text-align: left;
    cursor: pointer;
    animation: rise 300ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
    animation-delay: calc(var(--i, 0) * 30ms);
    transition: transform 130ms cubic-bezier(0.2, 0, 0, 1);
  }

  .entry-tile:active {
    transform: scale(0.96);
  }

  .tile-cover-wrap {
    position: relative;
    display: block;
    width: var(--tile-cover-w, 100%);
    margin-inline: auto;
  }

  .entry-tile .cover-box {
    width: 100% !important;
    height: auto !important;
    aspect-ratio: 1;
    border-radius: 16px;
  }

  .tile-pin {
    position: absolute;
    top: 8px;
    right: 8px;
    width: 26px;
    height: 26px;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    background: rgba(10, 10, 10, 0.78);
    border: 1px solid var(--chrome-fill-stronger);
    color: var(--accent-red, #ff453a);
    backdrop-filter: blur(calc(8px * var(--bg-blur-scale, 1)));
    -webkit-backdrop-filter: blur(calc(8px * var(--bg-blur-scale, 1)));
  }

  .entry-tile .cover-box.round {
    border-radius: 50%;
  }

  .entry-tile.artist-tile {
    align-items: center;
  }

  .tile-title {
    width: 100%;
    margin-top: 8px;
    font-size: 14px;
    font-weight: 700;
    line-height: 1.15;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .tile-sub {
    width: 100%;
    margin-top: 2px;
    font-size: 12px;
    font-weight: 600;
    color: var(--text-2, #8c8c87);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .entry-tile.artist-tile .tile-title,
  .entry-tile.artist-tile .tile-sub {
    text-align: center;
  }

  .new-tile-box {
    width: 100%;
    aspect-ratio: 1;
    border-radius: 16px;
    border: 1.5px dashed var(--chrome-border-strong);
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--text, #f2f2ee);
  }

  .profile-panel {
    display: flex;
    flex-direction: column;
    gap: 12px;
    margin-top: 14px;
  }

  .panel-card {
    padding: 14px;
    border-radius: 18px;
    background: var(--surface, #1a1a1a);
    box-shadow: var(--shadow-up);
  }

  .panel-title {
    font-size: 12px;
    font-weight: 700;
    letter-spacing: 1.4px;
    text-transform: uppercase;
    color: var(--text-2, #8c8c87);
    margin-bottom: 10px;
  }

  .service-row {
    display: flex;
    align-items: center;
    gap: 11px;
    padding: 8px 0;
  }

  .service-row + .service-row {
    border-top: 1px solid var(--border, #262626);
  }

  .service-icon {
    width: 38px;
    height: 38px;
    border-radius: 12px;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--recessed, #030303);
    color: var(--text, #f2f2ee);
    flex-shrink: 0;
  }

  .service-icon.yt {
    color: var(--accent-red);
  }

  .service-icon.sp {
    color: #1ed760;
  }

  .service-copy {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .service-name {
    font-size: 15px;
    font-weight: 700;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .service-sub {
    font-size: 12.5px;
    color: var(--text-2, #8c8c87);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .service-status {
    font-size: 11px;
    font-weight: 700;
    padding: 3px 8px;
    border-radius: 10px;
    background: var(--recessed, #030303);
    color: var(--text-2, #8c8c87);
    flex-shrink: 0;
  }

  .service-status.on {
    color: var(--ok-text);
  }

  .profile-actions {
    display: flex;
    gap: 10px;
  }

  .primary-action,
  .secondary-action {
    flex: 1;
    min-height: 46px;
    border: none;
    border-radius: 23px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    font-size: 15px;
    font-weight: 700;
    cursor: pointer;
    transition: transform 120ms cubic-bezier(0.2, 0, 0, 1), opacity 140ms ease;
  }

  .primary-action {
    background: var(--accent, #f2f2ee);
    color: var(--on-accent, #0a0a0a);
    box-shadow: var(--shadow-knob);
  }

  .secondary-action {
    background: var(--surface, #1a1a1a);
    color: var(--text, #f2f2ee);
    box-shadow: var(--shadow-up);
  }

  .primary-action:active,
  .secondary-action:active {
    transform: scale(0.96);
  }

  .primary-action:disabled {
    opacity: 0.6;
  }

  .detail {
    margin-top: 12px;
    animation: rise 240ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
  }

  .detail-head {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 12px;
  }

  .back-btn,
  .play-all,
  .sync-detail {
    border: none;
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition: transform 120ms cubic-bezier(0.2, 0, 0, 1), opacity 140ms ease;
  }

  .back-btn {
    width: 42px;
    height: 42px;
    border-radius: 50%;
    background: var(--surface, #1a1a1a);
    box-shadow: var(--shadow-up);
    color: var(--text, #f2f2ee);
  }

  .play-all {
    width: 42px;
    height: 42px;
    border-radius: 50%;
    background: var(--accent, #f2f2ee);
    color: var(--on-accent, #0a0a0a);
    box-shadow: var(--shadow-knob);
  }

  .play-all.ghost,
  .sync-detail {
    background: var(--surface, #1a1a1a);
    color: var(--text, #f2f2ee);
    box-shadow: var(--shadow-up);
  }

  .play-all:disabled {
    opacity: 0.4;
  }

  .back-btn:active,
  .play-all:active,
  .sync-detail:active {
    transform: scale(0.91);
  }

  .detail-hero {
    display: flex;
    align-items: flex-end;
    gap: 14px;
    padding: 14px;
    border-radius: 20px;
    background: var(--surface, #1a1a1a);
    box-shadow: var(--shadow-up);
  }

  .detail-cover {
    width: 104px;
    height: 104px;
    border-radius: 16px;
    overflow: hidden;
    flex-shrink: 0;
    background: var(--recessed, #030303);
    box-shadow: var(--shadow-dn);
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--text-2, #8c8c87);
  }

  .detail-cover.round {
    border-radius: 50%;
  }

  .detail-cover.liked {
    background: linear-gradient(145deg, #7a5cff 0%, #5b3cc4 55%, #3f2b91 100%);
    color: var(--ink-bright);
  }

  .detail-cover img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .detail-copy {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 3px;
    padding-bottom: 4px;
  }

  .detail-kind {
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 1.6px;
    color: var(--accent-red, #ff453a);
  }

  .detail-copy h2 {
    margin: 0;
    font-size: 23px;
    line-height: 1.1;
    font-weight: 700;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  .detail-copy p {
    margin: 0;
    font-size: 13px;
    line-height: 1.25;
    color: var(--text-2, #8c8c87);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .detail-copy .detail-desc {
    white-space: normal;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
  }

  .track-list {
    margin-top: 12px;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .track-row {
    width: 100%;
    min-height: 56px;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 6px 8px;
    border: none;
    border-radius: 13px;
    background: transparent;
    color: var(--text, #f2f2ee);
    text-align: left;
    cursor: pointer;
    transition: background-color 130ms linear, transform 110ms cubic-bezier(0.2, 0, 0, 1);
  }

  .track-row:active {
    background: var(--surface, #1a1a1a);
    transform: scale(0.99);
  }

  .track-row.active-track {
    background: var(--surface, #1a1a1a);
    box-shadow: var(--shadow-up);
  }

  .track-index {
    width: 22px;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 12px;
    color: var(--text-2, #8c8c87);
    font-variant-numeric: tabular-nums;
  }

  .active-track .track-index {
    color: var(--accent-red, #ff453a);
  }

  .track-art {
    width: 40px;
    height: 40px;
    border-radius: 10px;
    overflow: hidden;
    flex-shrink: 0;
    background: var(--surface, #1a1a1a);
    box-shadow: var(--shadow-dn);
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--text-2, #8c8c87);
  }

  .track-art img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .track-info {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .track-title {
    font-size: 16px;
    font-weight: 700;
    line-height: 1.15;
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

  .track-artist {
    font-size: 13px;
    color: var(--text-2, #8c8c87);
    line-height: 1.15;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .track-source {
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.4px;
    padding: 2px 5px;
    border-radius: 6px;
    background: var(--surface, #1a1a1a);
    color: var(--text-2, #8c8c87);
    flex-shrink: 0;
  }

  .track-duration {
    font-size: 12px;
    color: var(--text-2, #8c8c87);
    font-variant-numeric: tabular-nums;
    flex-shrink: 0;
  }

  .state-box {
    margin-top: 16px;
    padding: 28px 18px;
    border-radius: 18px;
    background: var(--surface, #1a1a1a);
    box-shadow: var(--shadow-up);
    color: var(--text-2, #8c8c87);
    text-align: center;
    font-size: 15px;
    line-height: 1.3;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
  }

  .state-box.error {
    color: var(--accent-red, #ff453a);
  }

  .retry-btn {
    border: none;
    border-radius: 18px;
    padding: 8px 16px;
    background: var(--accent, #f2f2ee);
    color: var(--on-accent, #0a0a0a);
    font-size: 14px;
    font-weight: 700;
    cursor: pointer;
  }

  .track-skeleton {
    margin-top: 12px;
    padding: 16px;
    border-radius: 18px;
    background: var(--surface, #1a1a1a);
    box-shadow: var(--shadow-up);
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .skeleton-line {
    height: 16px;
    border-radius: 8px;
    background: linear-gradient(90deg, var(--chrome-fill-strong), var(--chrome-fill-stronger), var(--chrome-fill-strong));
    background-size: 200% 100%;
    animation: shimmer 1300ms linear infinite;
  }

  .skeleton-line.short {
    width: 62%;
  }

  .sheet-backdrop {
    position: fixed;
    inset: 0;
    z-index: 400;
    background: var(--scrim);
    display: flex;
    align-items: flex-end;
    justify-content: center;
    padding: 0 10px calc(10px + env(safe-area-inset-bottom, 0px));
    animation: fade-in 160ms linear both;
  }

  .sheet {
    width: min(520px, 100%);
    padding: 8px 12px 14px;
    border-radius: 24px;
    background: var(--float, #1c1c1c);
    border: 1px solid var(--chrome-fill-strong);
    box-shadow: var(--shadow-float);
    animation: sheet-up 220ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
  }

  .sheet-handle {
    width: 38px;
    height: 4px;
    border-radius: 2px;
    background: var(--chrome-border-strong);
    margin: 0 auto 12px;
  }

  .sheet-title {
    font-size: 19px;
    font-weight: 700;
    padding: 0 6px 8px;
  }

  .sheet-hint {
    margin: 0;
    padding: 0 6px 12px;
    font-size: 13px;
    color: var(--text-2, #8c8c87);
  }

  .sheet-label {
    margin-top: 10px;
    padding: 8px 6px 6px;
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 1.4px;
    text-transform: uppercase;
    color: var(--text-2, #8c8c87);
  }

  .sheet-list {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .sheet-row {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 48px;
    padding: 0 12px;
    border: none;
    border-radius: 14px;
    background: transparent;
    color: var(--text, #f2f2ee);
    font-size: 16px;
    font-weight: 600;
    text-align: left;
    cursor: pointer;
  }

  .sheet-row:active {
    background: var(--chrome-fill-strong);
  }

  .sheet-row.active {
    background: var(--surface, #1a1a1a);
  }

  .sheet-row.active :global(svg) {
    color: var(--accent-red, #ff453a);
  }

  .row-check {
    margin-left: auto;
    display: flex;
    color: var(--accent-red, #ff453a);
  }

  .sort-chips {
    display: flex;
    gap: 8px;
    padding: 0 4px;
  }

  .sort-chip {
    flex: 1;
    height: 42px;
    border: none;
    border-radius: 21px;
    background: var(--surface, #1a1a1a);
    box-shadow: var(--shadow-up);
    color: var(--text-2, #8c8c87);
    font-size: 14px;
    font-weight: 700;
    cursor: pointer;
  }

  .sort-chip.active {
    background: var(--accent, #f2f2ee);
    color: var(--on-accent, #0a0a0a);
    box-shadow: var(--shadow-knob);
  }

  .account-head {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 2px 6px 12px;
  }

  .account-avatar {
    width: 48px;
    height: 48px;
    border-radius: 50%;
    overflow: hidden;
    background: var(--chrome-fill-stronger);
    color: var(--text, #f2f2ee);
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 19px;
    font-weight: 800;
    flex-shrink: 0;
  }

  .account-copy {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .account-name {
    font-size: 18px;
    font-weight: 700;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .account-sub {
    font-size: 13px;
    color: var(--text-2, #8c8c87);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .import-tabs {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 4px;
    padding: 4px;
    margin: 0 4px 12px;
    border-radius: 14px;
    background: var(--recessed, #030303);
    box-shadow: var(--shadow-dn);
  }

  .import-tabs button {
    height: 36px;
    border: none;
    border-radius: 10px;
    background: transparent;
    color: var(--text-2, #8c8c87);
    font-size: 12.5px;
    font-weight: 600;
    cursor: pointer;
    transition: background 140ms ease, color 140ms ease;
  }

  .import-tabs button.active {
    background: var(--chrome-fill-stronger);
    color: var(--text, #f2f2ee);
  }

  .file-pick-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    height: 46px;
    padding: 0 14px;
    border: 1px dashed var(--chrome-fill-strong);
    border-radius: 14px;
    background: transparent;
    color: var(--text, #f2f2ee);
    font-size: 14px;
    font-weight: 600;
    cursor: pointer;
    min-width: 0;
  }

  .file-pick-btn span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .file-pick-row {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
  }

  .file-pick-summary {
    margin: 0;
    font-size: 12.5px;
    color: var(--text-2, #8c8c87);
    text-align: center;
  }

  .import-form {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 0 4px;
  }

  .import-form input {
    height: 48px;
    padding: 0 14px;
    border: none;
    border-radius: 16px;
    background: var(--recessed, #030303);
    box-shadow: var(--shadow-dn);
    color: var(--text, #f2f2ee);
    font-size: 15px;
    outline: none;
    appearance: none;
    -webkit-appearance: none;
  }

  .import-form input::placeholder {
    color: var(--text-2, #8c8c87);
    opacity: 0.75;
  }

  .import-error {
    font-size: 13px;
    color: var(--accent-red, #ff453a);
    padding: 0 4px;
  }

  .import-actions {
    display: flex;
    gap: 8px;
  }

  .import-actions .primary-action,
  .import-actions .secondary-action {
    min-height: 44px;
  }

  .ctx-backdrop {
    position: fixed;
    inset: 0;
    z-index: 450;
    background: transparent;
  }

  .ctx-menu {
    position: fixed;
    z-index: 451;
    width: 246px;
    padding: 7px;
    border-radius: 20px;
    background: var(--glass-menu);
    border: 1px solid var(--chrome-fill-strong);
    box-shadow: 0 22px 50px rgba(0, 0, 0, 0.7), inset 0 1px 0 var(--chrome-fill-strong);
    backdrop-filter: blur(calc(24px * var(--bg-blur-scale, 1))) saturate(140%);
    -webkit-backdrop-filter: blur(calc(24px * var(--bg-blur-scale, 1))) saturate(140%);
    animation: ctx-in 160ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
  }

  .ctx-head {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 7px 8px 10px;
    margin-bottom: 4px;
    border-bottom: 1px solid var(--chrome-fill);
  }

  .ctx-thumb {
    width: 40px;
    height: 40px;
    flex-shrink: 0;
    border-radius: 10px;
    overflow: hidden;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--art-bg);
    color: var(--text-2, #8c8c87);
  }

  .ctx-thumb img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .ctx-copy {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .ctx-name {
    font-size: 14px;
    font-weight: 700;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .ctx-sub {
    font-size: 12px;
    color: var(--text-2, #8c8c87);
  }

  .ctx-item {
    width: 100%;
    display: flex;
    align-items: center;
    gap: 11px;
    min-height: 44px;
    padding: 0 10px;
    border: none;
    border-radius: 13px;
    background: transparent;
    color: var(--text, #f2f2ee);
    font-size: 14px;
    font-weight: 600;
    text-align: left;
    cursor: pointer;
  }

  .ctx-item :global(svg) {
    color: var(--text-2, #8c8c87);
    flex-shrink: 0;
  }

  .ctx-item:active {
    background: var(--chrome-fill-strong);
  }

  .ctx-item.danger,
  .ctx-item.danger :global(svg) {
    color: var(--accent-red, #ff453a);
  }

  .ctx-item.pin-active,
  .ctx-item.pin-active :global(svg) {
    color: var(--accent-red, #ff453a);
  }

  .library-root.density-compact .entries {
    margin-top: 10px;
  }

  .library-root.density-compact .entries-list {
    gap: 2px;
  }

  .library-root.density-compact .entry-row {
    padding: 3px 8px;
    gap: 10px;
  }

  .library-root.density-compact .entry-title {
    font-size: 15px;
  }

  .library-root.density-compact .entry-sub {
    font-size: 12px;
  }

  .library-root.density-compact .entries-columns {
    gap: calc(6px * var(--lib-scale, 1));
  }

  .library-root.density-compact .entry-chip {
    height: 50px;
    padding: 4px 8px 4px 4px;
    gap: 8px;
  }

  .library-root.density-compact .entries-covers2,
  .library-root.density-compact .entries-covers3 {
    gap: calc(10px * var(--lib-scale, 1)) calc(10px * var(--lib-scale, 1));
  }

  .library-root.density-compact .tile-title {
    margin-top: 6px;
    font-size: 13px;
  }

  .library-root.density-compact .tile-sub {
    font-size: 11px;
  }

  .library-root.hide-subtitles .entry-sub,
  .library-root.hide-subtitles .tile-sub,
  .library-root.hide-subtitles .chip-sub {
    display: none;
  }

  .edit-form {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 0 4px 4px;
  }

  .edit-sheet {
    max-height: min(88dvh, 720px);
    overflow-y: auto;
    scrollbar-width: none;
  }

  .edit-sheet::-webkit-scrollbar {
    display: none;
  }

  .edit-cover-row {
    display: flex;
    align-items: center;
    gap: 14px;
  }

  .edit-cover {
    position: relative;
    width: 96px;
    height: 96px;
    flex-shrink: 0;
    padding: 0;
    border: 1px solid var(--chrome-fill-strong);
    border-radius: 18px;
    overflow: hidden;
    background: var(--art-bg);
    color: var(--text-2, #8c8c87);
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
  }

  .edit-cover img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .edit-cover-badge {
    position: absolute;
    right: 6px;
    bottom: 6px;
    width: 28px;
    height: 28px;
    border-radius: 50%;
    background: var(--scrim);
    border: 1px solid var(--chrome-border-strong);
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--text, #f2f2ee);
  }

  .edit-cover-copy {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .edit-label {
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 1.2px;
    text-transform: uppercase;
    color: var(--text-2, #8c8c87);
  }

  .edit-hint {
    font-size: 13px;
    line-height: 1.35;
    color: var(--text-2, #8c8c87);
  }

  .edit-cover-actions {
    display: flex;
    gap: 14px;
    margin-top: 2px;
  }

  .edit-link {
    padding: 0;
    border: none;
    background: transparent;
    color: var(--text, #f2f2ee);
    font-size: 13px;
    font-weight: 700;
    text-decoration: underline;
    text-underline-offset: 3px;
    cursor: pointer;
  }

  .edit-link.danger {
    color: var(--accent-red, #ff453a);
  }

  .edit-field {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .sheet-input {
    width: 100%;
    min-height: 46px;
    padding: 11px 14px;
    border: 1px solid var(--chrome-fill);
    border-radius: 15px;
    background: var(--recessed, #030303);
    box-shadow: var(--shadow-dn);
    color: var(--text, #f2f2ee);
    font-family: inherit;
    font-size: 15px;
    outline: none;
    resize: none;
    appearance: none;
    -webkit-appearance: none;
  }

  .sheet-input::placeholder {
    color: var(--text-2, #8c8c87);
    opacity: 0.75;
  }

  .sheet-input:focus {
    border-color: var(--chrome-border-strong);
  }

  .edit-textarea {
    min-height: 84px;
    line-height: 1.4;
  }

  .danger-btn {
    flex: 1;
    min-height: 44px;
    border: none;
    border-radius: 22px;
    background: var(--accent-red, #ff453a);
    color: #fff;
    font-family: inherit;
    font-size: 15px;
    font-weight: 700;
    cursor: pointer;
  }

  .danger-btn:disabled {
    opacity: 0.55;
    cursor: default;
  }

  .confirm-sheet .import-actions {
    padding: 2px 4px 0;
  }

  .confirm-sheet .secondary-action,
  .confirm-sheet .danger-btn {
    flex: 1;
  }

  @keyframes ctx-in {
    from {
      opacity: 0;
      transform: scale(0.94) translateY(4px);
    }
    to {
      opacity: 1;
      transform: scale(1) translateY(0);
    }
  }

  /* Desktop pointer polish for the context menu */
  @media (hover: hover) and (pointer: fine) {
    .ctx-item:hover {
      background: var(--chrome-fill-strong);
    }
  }

  .toast {
    position: fixed;
    left: 50%;
    bottom: calc(150px + env(safe-area-inset-bottom, 0px));
    transform: translateX(-50%);
    z-index: 500;
    max-width: calc(100vw - 40px);
    padding: 11px 17px;
    border-radius: 20px;
    background: var(--glass-menu);
    border: 1px solid var(--chrome-fill-strong);
    box-shadow: var(--shadow-float);
    backdrop-filter: blur(calc(16px * var(--bg-blur-scale, 1)));
    -webkit-backdrop-filter: blur(calc(16px * var(--bg-blur-scale, 1)));
    color: var(--text, #f2f2ee);
    font-size: 14px;
    font-weight: 600;
    text-align: center;
    animation: rise 200ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
  }

  /* Landscape single-column layout with inline section tabs */
  .library-root.landscape {
    height: 100%;
    min-height: 0;
    max-width: none;
    margin: 0;
    padding: 0;
    display: flex;
    align-items: stretch;
    overflow: hidden;
  }

  .land-right {
    flex: 1;
    min-width: 0;
    overflow-y: auto;
    overflow-x: hidden;
    scrollbar-width: none;
  }

  .land-right::-webkit-scrollbar {
    display: none;
  }

  .land-right-inner {
    padding: 0 18px 120px;
    max-width: 1120px;
    margin: 0 auto;
  }

  .land-subnav {
    display: flex;
    margin-top: 14px;
  }

  .land-subnav .segment {
    width: min(340px, 100%);
  }

  .land-right .lib-header {
    margin: 0 -18px;
    padding-left: 18px;
    padding-right: 18px;
  }

  @media (hover: hover) and (pointer: fine) {
    .entry-row:hover,
    .track-row:hover {
      background: var(--surface, #1a1a1a);
    }
    .round-btn:hover,
    .entry-chip:hover,
    .entry-tile:hover,
    .media-card:hover {
      transform: translateY(-1px);
    }
    .sheet-row:hover {
      background: var(--chrome-fill-strong);
    }
  }

  @media (min-width: 720px) {
    .library-root:not(.landscape) {
      padding-left: 28px;
      padding-right: 28px;
    }
    .lib-header {
      margin-left: -28px;
      margin-right: -28px;
      padding-left: 28px;
      padding-right: 28px;
    }
    .entries-columns {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
    .entries-covers3 {
      grid-template-columns: repeat(4, minmax(0, 1fr));
    }
    .entries-covers2 {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }

  @keyframes rise {
    from {
      opacity: 0;
      transform: translateY(8px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  @keyframes fade-in {
    from {
      opacity: 0;
    }
    to {
      opacity: 1;
    }
  }

  @keyframes sheet-up {
    from {
      opacity: 0;
      transform: translateY(18px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  @keyframes shimmer {
    from {
      background-position: 200% 0;
    }
    to {
      background-position: -200% 0;
    }
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .entry-row,
    .entry-chip,
    .entry-tile,
    .detail,
    .sheet,
    .sheet-backdrop,
    .toast,
    .skeleton-line,
    .round-btn.spinning :global(svg) {
      animation: none !important;
    }
    .segment-thumb {
      transition: none;
    }
  }

  /* Desktop / fullscreen landscape */
  @media (orientation: landscape) and (min-width: 1000px) {
    .library-root.landscape {
      background: var(--landscape-bg);
    }

    .land-right-inner {
      max-width: 1560px;
      margin: 0 auto;
      padding: 0 36px 96px 32px;
    }

    .land-right .lib-header {
      margin: 0 -36px 0 -32px;
      padding: 14px 36px 14px 32px;
    }

    .land-subnav {
      margin-top: 18px;
    }

    .land-subnav .segment {
      width: 320px;
    }

    .library-root.landscape .profile-panel {
      max-width: 1120px;
      margin-top: 18px;
    }

    .library-root.landscape .profile-banner {
      padding: 22px;
      border-radius: 24px;
    }

    .library-root.landscape .banner-avatar {
      width: 68px;
      height: 68px;
      border-radius: 20px;
    }

    .library-root.landscape .banner-name {
      font-size: 24px;
    }

    .land-right .lib-header h1 {
      font-size: 38px;
      letter-spacing: 0;
    }

    .library-root.landscape .list-controls {
      margin-top: 20px;
      gap: 8px;
    }

    .library-root.landscape .search-field {
      height: 48px;
      border-radius: 24px;
      padding-left: 17px;
    }

    .library-root.landscape .search-field input {
      font-size: 16px;
    }

    .library-root.landscape .round-btn {
      width: 48px;
      height: 48px;
    }

    .library-root.landscape .entries {
      margin-top: 20px;
    }

    .library-root.landscape .entries-columns {
      grid-template-columns: repeat(auto-fill, minmax(230px, 1fr));
      gap: 10px;
    }

    .library-root.landscape .entries-covers2 {
      grid-template-columns: repeat(auto-fill, minmax(176px, 1fr));
      gap: 24px 18px;
    }

    .library-root.landscape .entries-covers3 {
      grid-template-columns: repeat(auto-fill, minmax(142px, 1fr));
      gap: 22px 16px;
    }

    .library-root.landscape .entry-row {
      padding: 8px 10px;
      gap: 14px;
    }

    .library-root.landscape .entry-chip {
      height: 64px;
    }

    .library-root.density-compact .entries-list {
      gap: 2px;
    }
  }

  @media (orientation: landscape) and (min-width: 1500px) {
    .library-root.landscape .entries-list {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 4px 24px;
      align-content: start;
    }
  }</style>
