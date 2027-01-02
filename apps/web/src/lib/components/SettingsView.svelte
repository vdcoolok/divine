<script module lang="ts">
  const savedSettingsView: { tab: string; subTabs: Record<string, string> } = { tab: "appearance", subTabs: {} };
</script>

<script lang="ts">
  import { tick, untrack } from "svelte";
  import { appState, onStateChange, setAuthStatus, setLoginError, setShowMiniPlayer } from "../state.ts";
  import {
    getAuthStatus, logout, syncProviders, getSyncState, getStorageInfo, clearCache,
    startProviderSignIn, getPlaylists, importPlaylist, resetAppData,
  } from "../api.ts";
  import type { DivineSettings, OfflineDisplayMode, StorageInfo, SyncState } from "../api.ts";
  import { rememberPlaylist } from "../cache.ts";
  import {
    readPreferences, updatePreferences, resetPreferences, subscribePreferences,
    type DivinePreferences, type PlayerPrefs, type HomePrefs, type LibraryPrefs, type DockPrefs, type HomeSectionId,
  } from "../preferences.ts";
  import { getVersion } from "@tauri-apps/api/app";
  import {
    refreshUpdate,
    acceptUpdate,
    formatUpdateSize,
    isUpdaterAvailable,
    updateState,
  } from "../update.svelte.ts";
  import { loadSettings, saveSetting, resetAllSettings, settingsStore } from "../settings.svelte.ts";
  import { audioDspCapabilities } from "../player.ts";
  import {
    downloadState,
    initDownloads,
    refreshDownloads,
    activeDownloadCount,
    offlineBytes,
    displayProgress,
    cancelTrackDownload,
    clearAllDownloads,
  } from "../downloads.svelte.ts";
  import Icon from "./Icon.svelte";
  import FluidSwitch from "./FluidSwitch.svelte";
  import FluidSlider from "./FluidSlider.svelte";
  import FluidGlassTabBar from "./FluidGlassTabBar.svelte";
  import FluidGlassTabs from "./FluidGlassTabs.svelte";
  import FluidGlassSelect from "./FluidGlassSelect.svelte";
  import FluidGlassButton from "./FluidGlassButton.svelte";
  import FluidGlassActionButton from "./FluidGlassActionButton.svelte";
  import FluidGlassDialog from "./FluidGlassDialog.svelte";
  import LogsPanel from "./LogsPanel.svelte";
  import ParitySettings from "./ParitySettings.svelte";
  import FluidGlassSearch from "./FluidGlassSearch.svelte";
  import type { FluidGlassSearchBridgeLayer } from "../../components/FluidGlassSearchBridge.tsx";
  import { closeDropdown, dropdownState, toggleDropdown } from "../settingDropdown.svelte.ts";
  import {
    COLOR_PALETTES,
    ACCENTS,
    MATERIAL_ACCENT_ORDER,
    POP_THEME_ORDER,
    POP_THEME_NAMES,
    POP_THEMES,
  } from "../theme.ts";

  let { reducedMotion = appState.reducedMotion, onReducedMotionChange = (_v: boolean) => {} } = $props();

  type TabId = "appearance" | "customize" | "playback" | "audio" | "lyrics" | "services" | "network" | "integrations" | "storage" | "system" | "about" | "logs";
  const tabs: { id: TabId; label: string; icon: string; description: string }[] = [
    { id: "appearance", label: "Appearance", icon: "moon", description: "Theme, surface blur, and interface visibility." },
    { id: "customize", label: "Customize", icon: "sliders", description: "Lyrics, player controls, home sections, and library density." },
    { id: "playback", label: "Playback", icon: "music", description: "Volume normalization, default level, and offline display." },
    { id: "audio", label: "Audio", icon: "volume", description: "Bit-perfect output, devices, equalizer, and playback processing." },
    { id: "lyrics", label: "Lyrics", icon: "lyrics", description: "Lyric sources, timing offsets, sync, and provider order." },
    { id: "services", label: "Services", icon: "spotify", description: "Connected music accounts and library sync." },
    { id: "network", label: "Network", icon: "radio", description: "Stream quality, proxy, remote libraries, and addon sources." },
    { id: "integrations", label: "Integrations", icon: "headset", description: "Last.fm, ListenBrainz, Resonance, and Discord presence." },
    { id: "storage", label: "Storage", icon: "hard-drive", description: "Offline downloads, cache, and download quality." },
    { id: "system", label: "System", icon: "settings", description: "Backup, restore, and playback behavior." },
    { id: "about", label: "About", icon: "info", description: "App version, updates, and setting resets." },
    { id: "logs", label: "Logs", icon: "terminal", description: "Playback diagnostics and captured application logs." },
  ];
  let activeTab = $state<TabId>((savedSettingsView.tab as TabId) || "appearance");

  type SubTab = { id: string; label: string };
  const subTabs: Record<TabId, SubTab[]> = {
    appearance: [
      { id: "theme", label: "Theme" },
      { id: "dock", label: "Dock" },
      { id: "layout", label: "Layout" },
      { id: "blur", label: "Blur" },
    ],
    customize: [
      { id: "player", label: "Player & Lyrics" },
      { id: "home", label: "Home" },
      { id: "library", label: "Library" },
    ],
    playback: [
      { id: "playback", label: "Playback" },
      { id: "offline", label: "Offline" },
    ],
    audio: [
      { id: "output", label: "Output & Bit-Perfect" },
      { id: "equalizer", label: "Equalizer" },
      { id: "processing", label: "Playback Processing" },
      { id: "karaoke", label: "Karaoke" },
    ],
    lyrics: [
      { id: "lyrics", label: "Lyrics" },
      { id: "providers", label: "Providers" },
    ],
    services: [
      { id: "accounts", label: "Accounts" },
      { id: "sync", label: "Sync" },
    ],
    network: [
      { id: "streaming", label: "Streaming" },
      { id: "proxy", label: "Proxy" },
      { id: "remote", label: "Remote Libraries" },
      { id: "addons", label: "Addon Sources" },
      { id: "resolved", label: "Resolved Sources" },
    ],
    integrations: [
      { id: "lastfm", label: "Last.fm & Libre.fm" },
      { id: "listenbrainz", label: "ListenBrainz" },
      { id: "resonance", label: "Resonance" },
      { id: "outbox", label: "Scrobble & Outbox" },
      { id: "discord", label: "Discord" },
    ],
    storage: [
      { id: "downloads", label: "Downloads" },
      { id: "cache", label: "Cache" },
    ],
    system: [
      { id: "backup", label: "Backup & Restore" },
      { id: "performance", label: "Playback & Display" },
    ],
    about: [
      { id: "about", label: "About" },
      { id: "updates", label: "Updates" },
    ],
    logs: [
      { id: "diagnostics", label: "Diagnostics" },
      { id: "logs", label: "Logs" },
    ],
  };
  type QuickLink = { label: string; icon: string; tab: TabId; sub: string };
  const quickLinks: QuickLink[] = [
    { label: "Theme", icon: "moon", tab: "appearance", sub: "theme" },
    { label: "Apple Music", icon: "music", tab: "services", sub: "accounts" },
    { label: "Streaming", icon: "radio", tab: "network", sub: "streaming" },
    { label: "Downloads", icon: "download", tab: "storage", sub: "downloads" },
    { label: "Equalizer", icon: "sliders", tab: "audio", sub: "equalizer" },
    { label: "Discord", icon: "headset", tab: "integrations", sub: "discord" },
    { label: "Backup", icon: "archive", tab: "system", sub: "backup" },
    { label: "Logs", icon: "terminal", tab: "logs", sub: "logs" },
  ];

  const searchKeywords: Record<string, string> = {
    "appearance|theme": "palette color accent dark light mode surface wallpaper",
    "appearance|dock": "bar icons size merged glass quick",
    "appearance|layout": "interface mini player lyrics compact visibility motion",
    "appearance|blur": "backdrop background blur",
    "customize|player": "controls buttons lyrics customise",
    "customize|home": "sections carousel featured recent",
    "customize|library": "density grid list",
    "playback|playback": "normalization normalize volume default audio gapless crossfade",
    "playback|offline": "offline downloads display badges",
    "audio|output": "bit perfect dac usb audio device output sample rate dsd exclusive",
    "audio|equalizer": "eq bass treble bands presets",
    "audio|processing": "dsp spatial widening 8d",
    "audio|karaoke": "vocals drums bass stems remove",
    "lyrics|lyrics": "synced offset translation blur preview",
    "lyrics|providers": "lyrics sources lrclib genius provider order",
    "services|accounts": "spotify youtube google apple music login logout profiles connect",
    "services|sync": "import playlists auto sync library spotify",
    "network|streaming": "quality wifi cellular stream dolby atmos monochrome premium",
    "network|proxy": "network host port credentials",
    "network|remote": "webdav smb remote library server",
    "network|addons": "addon sources jiosaavn youtube music custom module",
    "network|resolved": "resolver sources",
    "integrations|lastfm": "scrobble last.fm libre.fm",
    "integrations|listenbrainz": "scrobble listenbrainz",
    "integrations|resonance": "presence resonance",
    "integrations|outbox": "scrobble outbox queue",
    "integrations|discord": "rich presence status activity",
    "storage|downloads": "quality storage auto download offline",
    "storage|cache": "clear cache audio cache storage",
    "system|backup": "backup restore export import data",
    "system|performance": "playback display refresh rate animations",
    "about|about": "version app credits",
    "about|updates": "update version install",
    "logs|diagnostics": "diagnostics debug status",
    "logs|logs": "logs terminal errors debug",
  };

  const searchItems = tabs.flatMap((tab) =>
    (subTabs[tab.id] ?? []).map((sub) => ({
      value: `${tab.id}|${sub.id}`,
      label: sub.label,
      description: `${tab.label} — ${tab.description}`,
      keywords: [
        tab.label,
        sub.label,
        `${tab.label} settings`,
        ...(searchKeywords[`${tab.id}|${sub.id}`] ?? "").split(/\s+/),
      ].filter(Boolean),
    })),
  );
  const searchLayers: FluidGlassSearchBridgeLayer[] = [
    { value: "settings", label: "Settings", icon: "settings", items: searchItems },
  ];
  const parityTabs: TabId[] = ["audio", "lyrics", "network", "integrations", "system"];
  let activeSubTabs = $state<Partial<Record<TabId, string>>>({ ...savedSettingsView.subTabs });
  const activeSubTabList = $derived(subTabs[activeTab] ?? []);
  const activeSubTab = $derived(activeSubTabs[activeTab] ?? activeSubTabList[0]?.id ?? "");
  const isParityTab = $derived(parityTabs.includes(activeTab));

  function selectTab(id: TabId) {
    activeTab = id;
    savedSettingsView.tab = id;
  }

  function selectSubTab(id: string) {
    activeSubTabs = { ...activeSubTabs, [activeTab]: id };
    savedSettingsView.subTabs[activeTab] = id;
  }

  let viewEl: HTMLDivElement | undefined = $state();
  let jumpTarget = $state("");
  let jumpTimer: ReturnType<typeof setTimeout> | undefined;

  $effect(() => () => {
    if (jumpTimer) clearTimeout(jumpTimer);
  });

  async function jumpTo(tab: TabId, sub?: string) {
    const nextSub = sub ?? subTabs[tab]?.[0]?.id ?? "";
    selectTab(tab);
    selectSubTab(nextSub);
    jumpTarget = `${tab}|${nextSub}`;
    if (jumpTimer) clearTimeout(jumpTimer);
    jumpTimer = setTimeout(() => {
      jumpTarget = "";
    }, 1600);
    await tick();
    const reduceMotion =
      reducedMotion ||
      reducedMotionLocal ||
      (typeof window !== "undefined" &&
        typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    viewEl?.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
  }

  function handleSearchAction(item: { value: string }) {
    const [tab, sub] = item.value.split("|");
    if (tabs.some((entry) => entry.id === tab)) void jumpTo(tab as TabId, sub || undefined);
  }

  function handleSubTabKey(e: KeyboardEvent) {
    const list = activeSubTabList;
    const idx = list.findIndex((t) => t.id === activeSubTab);
    let next = idx;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") next = (idx + 1) % list.length;
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") next = (idx - 1 + list.length) % list.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = list.length - 1;
    else return;
    e.preventDefault();
    selectSubTab(list[next].id);
    const buttons = Array.from((e.currentTarget as HTMLElement).querySelectorAll<HTMLButtonElement>(".sub-tab"));
    buttons[next]?.focus();
  }

  const activeTabMeta = $derived(tabs.find((tab) => tab.id === activeTab) ?? tabs[0]);

  function handleTabKey(e: KeyboardEvent) {
    const idx = tabs.findIndex((t) => t.id === activeTab);
    let next = idx;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") next = (idx + 1) % tabs.length;
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") next = (idx - 1 + tabs.length) % tabs.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = tabs.length - 1;
    else return;
    e.preventDefault();
    selectTab(tabs[next].id);
    viewEl?.querySelector<HTMLElement>(`#tab-${tabs[next].id}`)?.focus();
  }

  function horizontalWheel(node: HTMLElement) {
    const onWheel = (event: WheelEvent) => {
      if (node.scrollWidth <= node.clientWidth) return;
      let delta = Math.abs(event.deltaX) >= Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
      if (event.deltaMode === 1) delta *= 16;
      else if (event.deltaMode === 2) delta *= node.clientWidth;
      if (delta === 0) return;
      const before = node.scrollLeft;
      node.scrollLeft += delta;
      if (node.scrollLeft !== before) event.preventDefault();
    };
    node.addEventListener("wheel", onWheel, { passive: false });
    return {
      destroy() {
        node.removeEventListener("wheel", onWheel);
      },
    };
  }

  let theme = $state("dot");
  let themeMode = $state("system");
  let colorPalette = $state("divine");
  let playerTheme = $state("default");
  let materialDark = $state(false);
  let materialAccent = $state("green");
  let popTheme = $state("paper");
  let popFollowSystem = $state(false);
  let popLine = $state("bold");
  let popShadow = $state("short");
  let popShadowColor = $state("ink");
  let popPattern = $state("plain");
  let dockMode = $state("divine");
  let dockMerged = $state(false);
  let glassLowQuality = $state(false);
  let glassQuick = $state(false);
  let isMobile = $state(
    typeof window !== "undefined" &&
      (window.innerWidth < 1000 ||
        /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || "") ||
        (typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches)),
  );
  let bgBlur = $state("medium");
  let reducedMotionLocal = $state(false);
  let showLyrics = $state(true);
  let showMiniPlayer = $state(true);
  let compactMode = $state(false);
  let normalizeVolume = $state(false);
  let defaultVolume = $state(80);
  let autoSync = $state(true);
  let importPlaylists = $state(true);
  let downloadQuality = $state("High (320kbps)");
  let autoDownload = $state(false);
  let offlineDisplay = $state<OfflineDisplayMode>("badges");
  let lastSync = $state("");

  let spotifyConnected = $state(appState.spotifyConnected);
  let appleMusicConnected = $state(appState.appleMusicConnected);
  let youtubeMusicConnected = $state(appState.youtubeMusicConnected);
  let youtubeAccountName = $state(appState.youtubeAccountName);
  let spotifyAccountName = $state(appState.spotifyAccountName);
  let appleMusicAccountName = $state(appState.appleMusicAccountName);
  let authBusy = $state("");
  let authError = $state("");
  let loginError = $state(appState.loginError);

  type SpotifyImportStatus = "idle" | "importing" | "done" | "error";
  interface SpotifyImportItem {
    id: string;
    name: string;
    track_count: number;
    status: SpotifyImportStatus;
    error: string;
  }

  let spotifyImportOpen = $state(false);
  let spotifyImportItems = $state<SpotifyImportItem[]>([]);
  let spotifySelected = $state<string[]>([]);
  let spotifyImportLoading = $state(false);
  let spotifyImportRunning = $state(false);
  let spotifyImportError = $state("");
  let spotifyImportFinished = $state(false);

  const spotifyImportTotal = $derived(spotifySelected.length);
  const spotifyImportCompleted = $derived(
    spotifyImportItems.filter((item) => item.status === "done").length,
  );
  const spotifyImportPercent = $derived(
    spotifyImportTotal > 0
      ? Math.round((spotifyImportCompleted / spotifyImportTotal) * 100)
      : 0,
  );
  const spotifyImportActive = $derived(
    spotifyImportItems.find((item) => item.status === "importing") ?? null,
  );

  let syncState = $state<SyncState | null>(null);
  let syncing = $state(false);
  let syncMessage = $state("");
  let syncError = $state(false);

  let storage = $state<StorageInfo | null>(null);
  let clearing = $state(false);
  let refreshingStorage = $state(false);
  let clearingDownloads = $state(false);
  let confirmClearDownloads = $state(false);
  let confirmResetAll = $state(false);
  let confirmResetApp = $state<0 | 1 | 2>(0);
  let resettingApp = $state(false);
  let resetAppError = $state("");
  let cancellingId = $state("");
  let storageError = $state("");
  let storageNote = $state("");

  const activeDownloadEntries = $derived(
    downloadState.entries.filter((entry) => entry.status === "queued" || entry.status === "downloading"),
  );
  const completedDownloads = $derived(
    downloadState.entries.filter((entry) => entry.status === "completed"),
  );
  const activeDownloads = $derived(activeDownloadCount());
  const downloadCount = $derived(completedDownloads.length);
  const downloadBytes = $derived(offlineBytes());

  let appVersion = $state("0.1.0");
  const updaterAvailable = isUpdaterAvailable();
  const updateInfo = $derived(updateState.info);
  const hasUpdate = $derived(!!(updateInfo?.available && updateInfo?.asset_url));
  const updateBusy = $derived(
    updateState.phase === "downloading" ||
      updateState.phase === "installing" ||
      updateState.phase === "restarting" ||
      updateState.phase === "permission",
  );
  const checkingUpdate = $derived(updateState.checking);
  const updatePercent = $derived(Math.max(0, Math.min(100, updateState.progress)));
  const targetVersion = $derived(updateInfo?.latest_version ?? "");
  const updateDisplayVersion = $derived(appVersion || updateInfo?.current_version || "");
  const updateSizeLabel = $derived(
    updateInfo?.asset_size ? formatUpdateSize(updateInfo.asset_size) : "",
  );
  const updatePublishedLabel = $derived(formatReleaseDate(updateInfo?.published_at ?? ""));
  const updateCheckedLabel = $derived(formatCheckedAt(updateState.lastCheckedAt));
  const updateNotes = $derived(cleanReleaseNotes(updateInfo?.notes ?? ""));
  const updateTitle = $derived.by(() => {
    if (updateState.phase === "permission") return "Install permission needed";
    if (updateState.phase === "downloading") {
      return targetVersion ? `Downloading v${targetVersion}` : "Downloading update";
    }
    if (updateState.phase === "installing") return "Installing update";
    if (updateState.phase === "restarting") return "Restarting Divine";
    if (checkingUpdate) return "Checking for updates";
    if (hasUpdate) return "Update available";
    if (updateState.lastCheckedAt > 0) return "Divine is up to date";
    return "Check for updates";
  });
  const updateSubtitle = $derived.by(() => {
    if (!updaterAvailable) {
      return "Update checks run in the Divine desktop and Android app.";
    }
    if (updateState.phase === "permission") {
      return "Allow installs from Divine in Settings, then return here.";
    }
    if (updateState.phase === "downloading") {
      if (updateState.total > 0) {
        return `${formatUpdateSize(updateState.downloaded) || "0 B"} of ${formatUpdateSize(updateState.total)} · ${Math.round(updatePercent)}%`;
      }
      if (updateState.downloaded > 0) {
        return `${formatUpdateSize(updateState.downloaded)} downloaded · ${Math.round(updatePercent)}%`;
      }
      return "Starting download…";
    }
    if (updateState.phase === "installing") return "Confirm the install in the Android prompt.";
    if (updateState.phase === "restarting") {
      return targetVersion
        ? `Reopening on v${targetVersion}.`
        : "Reopening with the new version.";
    }
    if (checkingUpdate) return "Looking for a newer release…";
    if (hasUpdate) {
      const parts: string[] = [];
      if (updateSizeLabel) parts.push(updateSizeLabel);
      if (updatePublishedLabel) parts.push(`Released ${updatePublishedLabel}`);
      return parts.length ? parts.join(" · ") : "A newer version of Divine is ready to install.";
    }
    if (updateState.lastCheckedAt > 0) {
      return updateCheckedLabel
        ? `You're on the latest version · ${updateCheckedLabel}`
        : "You're on the latest version.";
    }
    return "Find out whether a newer version of Divine is available.";
  });
  const updatePrimaryLabel = $derived.by(() => {
    if (updateState.phase === "permission") return "Waiting for permission…";
    if (updateState.phase === "downloading") return `Downloading ${Math.round(updatePercent)}%`;
    if (updateState.phase === "installing") return "Installing…";
    if (updateState.phase === "restarting") return "Restarting…";
    if (checkingUpdate) return "Checking…";
    if (updateState.error) return "Try again";
    return "Update now";
  });

  let resetting = $state(false);
  let resetButtonKey = $state(0);
  let resetConfirm: { resolve: () => void; reject: (error: unknown) => void } | null = null;
  let settingsError = $state("");
  let statusNote = $state("");
  let customizeNote = $state("");

  type SegmentedOption = { value: string; label: string; swatch?: string };
  let prefs = $state<DivinePreferences>(readPreferences());

  $effect(() => {
    if (typeof window === "undefined") return;
    const close = () => closeDropdown();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    const onScroll = (e: Event) => {
      const target = e.target;
      if (target instanceof Element && target.closest(".dropdown-panel")) return;
      close();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", close);
    };
  });

  const sectionLabels: Record<HomeSectionId, string> = {
    hero: "Hero",
    playlists: "Playlists",
    recent: "Recently Played",
    featured: "Featured",
  };
  const discSizeOptions: SegmentedOption[] = [
    { value: "small", label: "Small" },
    { value: "medium", label: "Medium" },
    { value: "large", label: "Large" },
  ];
  const lyricAlignOptions: SegmentedOption[] = [
    { value: "left", label: "Left" },
    { value: "center", label: "Center" },
  ];
  const lyricWeightOptions: SegmentedOption[] = [
    { value: "regular", label: "Regular" },
    { value: "bold", label: "Bold" },
  ];
  const playlistStyleOptions: SegmentedOption[] = [
    { value: "grid", label: "Grid" },
    { value: "list", label: "List" },
  ];
  const cardSizeOptions: SegmentedOption[] = [
    { value: "compact", label: "Compact" },
    { value: "cozy", label: "Cozy" },
    { value: "spacious", label: "Spacious" },
  ];
  const heroSizeOptions: SegmentedOption[] = [
    { value: "compact", label: "Compact" },
    { value: "default", label: "Default" },
    { value: "large", label: "Large" },
  ];
  const densityOptions: SegmentedOption[] = [
    { value: "compact", label: "Compact" },
    { value: "comfortable", label: "Comfortable" },
  ];
  const blurOptions: SegmentedOption[] = [
    { value: "off", label: "Off" },
    { value: "light", label: "Light" },
    { value: "medium", label: "Medium" },
    { value: "heavy", label: "Heavy" },
  ];
  const themeOptions: SegmentedOption[] = [
    { value: "dot", label: "Divine" },
    { value: "material", label: "Material 3 Expressive" },
    { value: "pop", label: "Pop" },
    { value: "fluid", label: "Fluid motion" },
  ];
  const materialModeOptions: SegmentedOption[] = [
    { value: "light", label: "Light" },
    { value: "dark", label: "Dark" },
  ];
  const materialAccentOptions: SegmentedOption[] = MATERIAL_ACCENT_ORDER.map((id) => ({
    value: id,
    label: id.charAt(0).toUpperCase() + id.slice(1),
    swatch: ACCENTS[id].dark.accent,
  }));
  const popThemeOptions: SegmentedOption[] = POP_THEME_ORDER.map((id) => ({
    value: id,
    label: POP_THEME_NAMES[id],
    swatch: POP_THEMES[id].bg,
  }));
  const popLineOptions: SegmentedOption[] = [
    { value: "thin", label: "Thin" },
    { value: "bold", label: "Bold" },
    { value: "chunky", label: "Chunky" },
  ];
  const popShadowOptions: SegmentedOption[] = [
    { value: "none", label: "None" },
    { value: "short", label: "Short" },
    { value: "long", label: "Long" },
  ];
  const popShadowColorOptions: SegmentedOption[] = [
    { value: "ink", label: "Ink" },
    { value: "accent", label: "Accent" },
  ];
  const popPatternOptions: SegmentedOption[] = [
    { value: "plain", label: "Plain" },
    { value: "dots", label: "Dots" },
    { value: "grid", label: "Grid" },
  ];
  const dockModeOptions: SegmentedOption[] = [
    { value: "apple", label: "Apple" },
    { value: "liquid_glass", label: "Liquid Glass" },
    { value: "divine", label: "Divine" },
    { value: "bar", label: "Bar" },
  ];
  const colorPaletteOptions: SegmentedOption[] = COLOR_PALETTES.map((palette) => ({
    value: palette.id,
    label: palette.label,
    swatch: palette.color,
  }));
  const themeModeOptions: SegmentedOption[] = [
    { value: "system", label: "System" },
    { value: "dark", label: "Dark" },
    { value: "light", label: "Light" },
  ];
  const playerThemeOptions: SegmentedOption[] = [
    { value: "default", label: "Divine" },
  ];
  const qualityOptions: SegmentedOption[] = [
    { value: "Lossless (FLAC)", label: "Lossless · FLAC" },
    { value: "High (320kbps)", label: "High · 320kbps" },
    { value: "Medium (160kbps)", label: "Medium · 160kbps" },
    { value: "Low (96kbps)", label: "Low · 96kbps" },
  ];
  const offlineDisplayOptions: SegmentedOption[] = [
    { value: "badges", label: "Badges" },
    { value: "subtle", label: "Subtle" },
    { value: "hidden", label: "Hidden" },
  ];

  function fillPercent(value: number, min: number, max: number): number {
    if (!Number.isFinite(value) || max <= min) return 0;
    return Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100));
  }

  function setLyricScale(which: "portrait" | "landscape", value: number) {
    customizeNote = "";
    prefs = updatePreferences((p) => ({
      ...p,
      lyricScale: { ...p.lyricScale, [which]: value },
    }));
  }

  function resetLyricScale(which: "portrait" | "landscape") {
    setLyricScale(which, 1);
    customizeNote = `${which === "portrait" ? "Portrait" : "Landscape"} lyric size reset to 1.0×.`;
  }

  function patchPlayer(patch: Partial<PlayerPrefs>) {
    customizeNote = "";
    prefs = updatePreferences((p) => ({
      ...p,
      player: { ...p.player, ...patch },
    }));
  }

  function patchHome(patch: Partial<HomePrefs>) {
    customizeNote = "";
    prefs = updatePreferences((p) => ({
      ...p,
      home: { ...p.home, ...patch },
    }));
  }

  function patchLibrary(patch: Partial<LibraryPrefs>) {
    customizeNote = "";
    prefs = updatePreferences((p) => ({
      ...p,
      library: { ...p.library, ...patch },
    }));
  }

  $effect(() => {
    if (typeof window === "undefined") return;
    const update = () => {
      isMobile =
        window.innerWidth < 1000 ||
        /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || "") ||
        (typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches);
    };
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  });

  function patchDock(patch: Partial<DockPrefs>) {
    customizeNote = "";
    prefs = updatePreferences((p) => ({
      ...p,
      dock: { ...p.dock, ...patch },
    }));
  }

  function toggleHomeSection(section: HomeSectionId) {
    customizeNote = "";
    prefs = updatePreferences((p) => {
      const hidden = p.home.hiddenSections.includes(section)
        ? p.home.hiddenSections.filter((s) => s !== section)
        : [...p.home.hiddenSections, section];
      return { ...p, home: { ...p.home, hiddenSections: hidden } };
    });
  }

  function moveHomeSection(section: HomeSectionId, delta: -1 | 1) {
    customizeNote = "";
    prefs = updatePreferences((p) => {
      const order = [...p.home.sectionOrder];
      const from = order.indexOf(section);
      const to = from + delta;
      if (from < 0 || to < 0 || to >= order.length) return p;
      order[from] = order[to];
      order[to] = section;
      return { ...p, home: { ...p.home, sectionOrder: order } };
    });
  }

  function clearPinnedPlaylists() {
    const count = prefs.library.pinnedPlaylistIds.length;
    prefs = updatePreferences((p) => ({
      ...p,
      library: { ...p.library, pinnedPlaylistIds: [] },
    }));
    customizeNote = count > 0
      ? `Cleared ${count} pinned ${count === 1 ? "playlist" : "playlists"}.`
      : "No pinned playlists to clear.";
  }

  function resetCustomization() {
    prefs = resetPreferences();
    customizeNote = "Customization reset to defaults.";
  }

  function applySettings(s: DivineSettings | null | undefined) {
    if (!s) return;
    theme = s.theme === "material" || s.theme === "pop" || s.theme === "fluid" ? s.theme : "dot";
    themeMode = s.theme_mode || "system";
    colorPalette = s.color_palette || "divine";
    playerTheme = "default";
    materialDark = !!s.material_dark;
    materialAccent = s.material_accent || "green";
    popTheme = s.pop_theme || "paper";
    popFollowSystem = !!s.pop_follow_system;
    popLine = s.pop_line || "bold";
    popShadow = s.pop_shadow || "short";
    popShadowColor = s.pop_shadow_color === "accent" ? "accent" : "ink";
    popPattern = s.pop_pattern || "plain";
    dockMode =
      s.dock_mode === "apple" || s.dock_mode === "liquid_glass" || s.dock_mode === "bitchord" || s.dock_mode === "divine"
        ? s.dock_mode === "bitchord"
          ? "liquid_glass"
          : s.dock_mode
        : "divine";
    dockMerged = dockMode === "bar" && !!s.dock_merged;
    glassLowQuality = !!s.glass_low_quality;
    glassQuick = !!s.glass_quick;
    bgBlur = s.bg_blur || "medium";
    reducedMotionLocal = !!s.reduced_motion;
    showLyrics = !!s.show_lyrics;
    showMiniPlayer = !!s.show_mini_player;
    compactMode = !!s.compact_mode;
    normalizeVolume = !!s.normalize_volume;
    defaultVolume = Number.isFinite(s.default_volume) ? s.default_volume : 80;
    autoSync = !!s.auto_sync;
    importPlaylists = !!s.import_playlists;
    downloadQuality = s.download_quality || "High (320kbps)";
    autoDownload = !!s.auto_download;
    offlineDisplay = s.offline_display === "subtle" || s.offline_display === "hidden" ? s.offline_display : "badges";
    lastSync = s.last_sync ?? "";
    onReducedMotionChange(reducedMotionLocal);
    setShowMiniPlayer(showMiniPlayer);
  }

  $effect(() => {
    reducedMotionLocal = reducedMotion;
  });

  $effect(() => {
    if (!spotifyImportOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closeSpotifyImport();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  $effect(() => {
    prefs = readPreferences();
    return subscribePreferences((next) => {
      prefs = next;
    });
  });

  $effect(() => {
    const next = settingsStore.value;
    if (next) applySettings(next);
  });

  $effect(() => {
    let alive = true;
    let wasSpotifyConnected = appState.spotifyConnected;
    const syncAuth = () => {
      const nowConnected = appState.spotifyConnected;
      spotifyConnected = nowConnected;
      appleMusicConnected = appState.appleMusicConnected;
      youtubeMusicConnected = appState.youtubeMusicConnected;
      youtubeAccountName = appState.youtubeAccountName;
      spotifyAccountName = appState.spotifyAccountName;
      appleMusicAccountName = appState.appleMusicAccountName;
      loginError = appState.loginError;
      if (!wasSpotifyConnected && nowConnected && untrack(() => importPlaylists)) {
        openSpotifyImport();
      }
      wasSpotifyConnected = nowConnected;
    };
    syncAuth();
    const off = onStateChange(syncAuth);

    loadSettings(true)
      .then((s) => { if (alive && s) applySettings(s); })
      .catch((e) => { if (alive) settingsError = typeof e === "string" ? e : "Could not load settings."; });
    getAuthStatus()
      .then((s) => { if (alive) setAuthStatus(s); })
      .catch(() => {});
    getSyncState()
      .then((s) => { if (alive) syncState = s; })
      .catch(() => {});
    const onSyncFinished = (event: Event) => {
      if (!alive) return;
      const detail = (event as CustomEvent).detail;
      const now = new Date().toISOString();
      lastSync = now;
      if (detail && typeof detail === "object") {
        syncState = {
          ...(syncState ?? { last_sync: now, spotify_tracks: 0, spotify_playlists: 0, youtube_music_tracks: 0, youtube_music_playlists: 0, apple_music_tracks: 0, apple_music_playlists: 0 }),
          last_sync: now,
          spotify_tracks: Number(detail.spotify_tracks ?? syncState?.spotify_tracks ?? 0),
          spotify_playlists: Number(detail.spotify_playlists ?? syncState?.spotify_playlists ?? 0),
          youtube_music_tracks: Number(detail.youtube_music_tracks ?? syncState?.youtube_music_tracks ?? 0),
          youtube_music_playlists: Number(detail.youtube_music_playlists ?? syncState?.youtube_music_playlists ?? 0),
          apple_music_tracks: Number(detail.apple_music_tracks ?? syncState?.apple_music_tracks ?? 0),
          apple_music_playlists: Number(detail.apple_music_playlists ?? syncState?.apple_music_playlists ?? 0),
        };
      }
    };
    window.addEventListener("divine:sync-finished", onSyncFinished);
    void initDownloads().catch(() => {});
    untrack(() => {
      refreshDownloads().catch(() => {});
    });
    getStorageInfo()
      .then((s) => { if (alive) storage = s; })
      .catch(() => {});
    getVersion()
      .then((v) => { if (alive && v) appVersion = v; })
      .catch(() => {});

    return () => {
      alive = false;
      off();
      window.removeEventListener("divine:sync-finished", onSyncFinished);
    };
  });

  $effect(() => {
    if (activeTab !== "storage") return;
    untrack(() => {
      void refreshDownloads().catch(() => {});
      getStorageInfo()
        .then((s) => { if (s) storage = s; })
        .catch(() => {});
    });
  });

  async function save(key: string, value: unknown) {
    settingsError = "";
    try {
      const next = await saveSetting(key, value);
      if (next) applySettings(next);
    } catch (e: any) {
      settingsError = typeof e === "string" ? e : e?.message ?? "Could not save setting.";
    }
  }

  function setReducedMotion(next: boolean) {
    reducedMotionLocal = next;
    onReducedMotionChange(next);
    void save("reducedMotion", next);
  }

  function setLyricsSetting(next: boolean) {
    showLyrics = next;
    void save("showLyrics", next);
  }

  function setMiniSetting(next: boolean) {
    showMiniPlayer = next;
    setShowMiniPlayer(next);
    void save("showMiniPlayer", next);
  }

  function formatBytes(bytes: number): string {
    const n = Number(bytes) || 0;
    if (n < 1024) return `${n} B`;
    const units = ["KB", "MB", "GB", "TB"];
    let value = n;
    let i = -1;
    do {
      value /= 1024;
      i += 1;
    } while (value >= 1024 && i < units.length - 1);
    return `${value >= 10 ? value.toFixed(0) : value.toFixed(1)} ${units[i]}`;
  }

  function formatTimestamp(raw: string): string {
    if (!raw) return "Never";
    const date = new Date(raw);
    if (Number.isNaN(date.getTime())) return raw;
    return date.toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  }
  async function connect(provider: "google" | "spotify" | "apple_music") {
    authError = "";
    setLoginError("");
    const native = (window as any).DivineNative;
    const fn =
      provider === "google"
        ? native?.loginGoogle
        : provider === "spotify"
          ? native?.loginSpotify
          : native?.loginAppleMusic;
    if (typeof fn === "function") {
      authBusy = provider;
      try {
        if (provider === "google") native.loginGoogle();
        else if (provider === "spotify") native.loginSpotify();
        else native.loginAppleMusic();
      } catch (e: any) {
        authError = typeof e === "string" ? e : e?.message ?? "Could not start sign-in.";
      } finally {
        authBusy = "";
      }
      return;
    }
    if (typeof (window as any).__TAURI_INTERNALS__ !== "object") {
      authError = "Sign-in requires the Divine app.";
      return;
    }
    authBusy = provider;
    try {
      await startProviderSignIn(provider);
    } catch (e: any) {
      authError = typeof e === "string" ? e : e?.message ?? "Could not start sign-in.";
    } finally {
      authBusy = "";
    }
  }

  async function loadSpotifyPlaylists() {
    spotifyImportLoading = true;
    spotifyImportError = "";
    spotifyImportFinished = false;
    try {
      const playlists = await getPlaylists();
      const items = (playlists ?? [])
        .filter((playlist) => playlist.source === "spotify")
        .map((playlist) => ({
          id: playlist.id,
          name: playlist.name,
          track_count: playlist.track_count ?? 0,
          status: "idle" as SpotifyImportStatus,
          error: "",
        }));
      spotifyImportItems = items;
      spotifySelected = items.map((item) => item.id);
      if (items.length === 0) {
        spotifyImportError = "No Spotify playlists found on this account.";
      }
    } catch (e: any) {
      spotifyImportItems = [];
      spotifySelected = [];
      spotifyImportError = typeof e === "string" ? e : e?.message ?? "Could not load Spotify playlists.";
    } finally {
      spotifyImportLoading = false;
    }
  }

  function openSpotifyImport() {
    if (spotifyImportRunning) return;
    spotifyImportOpen = true;
    spotifyImportFinished = false;
    void loadSpotifyPlaylists();
  }

  function closeSpotifyImport() {
    if (spotifyImportRunning) return;
    spotifyImportOpen = false;
  }

  function toggleSpotifyPlaylist(id: string) {
    if (spotifyImportRunning) return;
    spotifySelected = spotifySelected.includes(id)
      ? spotifySelected.filter((item) => item !== id)
      : [...spotifySelected, id];
  }

  function toggleAllSpotifyPlaylists() {
    if (spotifyImportRunning) return;
    spotifySelected = spotifySelected.length === spotifyImportItems.length
      ? []
      : spotifyImportItems.map((item) => item.id);
  }

  async function runSpotifyImport() {
    if (spotifyImportRunning || spotifySelected.length === 0) return;
    spotifyImportRunning = true;
    spotifyImportFinished = false;
    spotifyImportError = "";
    const chosen = spotifyImportItems
      .filter((item) => spotifySelected.includes(item.id))
      .map((item) => item.id);
    spotifyImportItems = spotifyImportItems.map((item) =>
      chosen.includes(item.id) ? { ...item, status: "idle" as SpotifyImportStatus, error: "" } : item,
    );
    try {
      for (const id of chosen) {
        spotifyImportItems = spotifyImportItems.map((item) =>
          item.id === id ? { ...item, status: "importing" as SpotifyImportStatus, error: "" } : item,
        );
        try {
          const imported = await importPlaylist(id);
          if (imported) rememberPlaylist(imported);
          spotifyImportItems = spotifyImportItems.map((item) =>
            item.id === id ? { ...item, status: "done" as SpotifyImportStatus } : item,
          );
        } catch (e: any) {
          const message = typeof e === "string" ? e : e?.message ?? "Import failed.";
          spotifyImportItems = spotifyImportItems.map((item) =>
            item.id === id ? { ...item, status: "error" as SpotifyImportStatus, error: message } : item,
          );
        }
      }
      spotifyImportFinished = true;
    } finally {
      spotifyImportRunning = false;
    }
  }

  async function disconnect(provider: "google" | "spotify" | "apple_music") {
    authError = "";
    authBusy = `${provider}-out`;
    try {
      const status = await logout(provider);
      setAuthStatus(status);
    } catch (e: any) {
      authError = typeof e === "string" ? e : e?.message ?? "Could not disconnect service.";
    } finally {
      authBusy = "";
    }
  }

  async function runSync() {
    syncing = true;
    syncMessage = "";
    syncError = false;
    try {
      const report = await syncProviders();
      if (report.success) {
        syncMessage = `Synced ${report.spotify_tracks} Spotify · ${report.youtube_music_tracks} YouTube Music · ${report.apple_music_tracks ?? 0} Apple Music tracks`;
      } else {
        syncError = true;
        syncMessage = report.error || "Sync failed.";
      }
      window.dispatchEvent(new CustomEvent("divine:sync-finished", { detail: report }));
      const state = await getSyncState();
      syncState = state;
      lastSync = state.last_sync ?? lastSync;
      storage = await getStorageInfo();
    } catch (e: any) {
      syncError = true;
      syncMessage = typeof e === "string" ? e : e?.message ?? "Sync failed.";
    } finally {
      syncing = false;
    }
  }

  async function refreshStorage() {
    if (refreshingStorage) return;
    refreshingStorage = true;
    storageError = "";
    try {
      await refreshDownloads();
      storage = await getStorageInfo();
      storageNote = "";
    } catch (e: any) {
      storageError = typeof e === "string" ? e : e?.message ?? "Could not refresh storage.";
    } finally {
      refreshingStorage = false;
    }
  }

  async function clearCacheNow() {
    clearing = true;
    storageError = "";
    storageNote = "";
    try {
      const info = await clearCache();
      storage = info;
      storageNote = "Cache cleared.";
    } catch (e: any) {
      storageError = typeof e === "string" ? e : e?.message ?? "Could not clear cache.";
    } finally {
      clearing = false;
    }
  }

  async function clearDownloadsNow() {
    if (clearingDownloads) return;
    clearingDownloads = true;
    storageError = "";
    storageNote = "";
    try {
      const info = await clearAllDownloads();
      storage = info;
      storageNote = "Offline downloads cleared.";
      confirmClearDownloads = false;
    } catch (e: any) {
      storageError = typeof e === "string" ? e : e?.message ?? "Could not clear downloads.";
    } finally {
      clearingDownloads = false;
    }
  }

  async function cancelDownloadEntry(trackId: string) {
    if (!trackId || cancellingId) return;
    cancellingId = trackId;
    storageError = "";
    storageNote = "";
    try {
      await cancelTrackDownload(trackId);
      storage = await getStorageInfo().catch(() => storage);
      storageNote = "Download cancelled.";
    } catch (e: any) {
      storageError = typeof e === "string" ? e : e?.message ?? "Could not cancel download.";
    } finally {
      cancellingId = "";
    }
  }

  function cleanReleaseNotes(raw: string): string {
    if (!raw) return "";
    return raw
      .replace(/<\s*br\s*\/?>/gi, "\n")
      .replace(/<\/\s*(p|li|h[1-6]|div)\s*>/gi, "\n")
      .replace(/<li[^>]*>/gi, "• ")
      .replace(/<[^>]+>/g, "")
      .replace(/&nbsp;/gi, " ")
      .replace(/&#39;|&apos;/gi, "'")
      .replace(/&quot;/gi, '"')
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">")
      .replace(/&amp;/gi, "&")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  function formatReleaseDate(value: string): string {
    if (!value) return "";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    return date.toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  }

  function formatCheckedAt(ts: number): string {
    if (!Number.isFinite(ts) || ts <= 0) return "";
    const date = new Date(ts);
    const now = new Date();
    const sameDay =
      date.getFullYear() === now.getFullYear() &&
      date.getMonth() === now.getMonth() &&
      date.getDate() === now.getDate();
    const time = date.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
    return sameDay
      ? `Checked at ${time}`
      : `Checked ${date.toLocaleDateString(undefined, { month: "short", day: "numeric" })} at ${time}`;
  }

  async function checkForUpdates() {
    if (checkingUpdate || updateBusy) return;
    await refreshUpdate();
  }

  function requestResetAll() {
    if (resetConfirm) return Promise.resolve();
    return new Promise<void>((resolve, reject) => {
      resetConfirm = { resolve, reject };
      confirmResetAll = true;
    });
  }

  function settleResetAll(confirmed: boolean) {
    confirmResetAll = false;
    if (!confirmed) {
      const pending = resetConfirm;
      resetConfirm = null;
      pending?.reject(new Error("cancelled"));
      // Splitting the droplet back never counts as a failed action.
      resetButtonKey += 1;
      return;
    }
    void resetAll();
  }

  async function resetAppDataNow() {
    if (resettingApp) return;
    resettingApp = true;
    resetAppError = "";
    try {
      await resetAppData();
    } catch (e: any) {
      resetAppError =
        typeof e === "string" ? e : e?.message ?? "Could not reset app data. Nothing was changed.";
      resettingApp = false;
      confirmResetApp = 0;
      return;
    }
    try {
      window.localStorage.clear();
      window.sessionStorage.clear();
    } catch {}
    try {
      if (typeof caches !== "undefined") {
        const keys = await caches.keys();
        await Promise.all(keys.map((key) => caches.delete(key)));
      }
    } catch {}
    try {
      const idb = indexedDB as IDBFactory & { databases?: () => Promise<IDBDatabaseInfo[]> };
      if (typeof idb.databases === "function") {
        const databases = await idb.databases();
        await Promise.all(
          databases
            .map((entry) => entry.name)
            .filter((name): name is string => !!name)
            .map((name) => new Promise<void>((resolve) => {
              const request = indexedDB.deleteDatabase(name);
              request.onsuccess = request.onerror = request.onblocked = () => resolve();
            })),
        );
      }
    } catch {}
    try {
      window.history.replaceState(
        { divineRoute: true, from: "", path: "/home", root: true },
        "",
        "/home",
      );
    } catch {}
    window.location.reload();
  }

  async function resetAll(): Promise<boolean> {
    resetting = true;
    settingsError = "";
    statusNote = "";
    let ok = false;
    try {
      const next = await resetAllSettings();
      applySettings(next);
      statusNote = "Settings reset to defaults.";
      const [sync, info] = await Promise.all([
        getSyncState().catch(() => null),
        getStorageInfo().catch(() => null),
      ]);
      if (sync) syncState = sync;
      if (info) storage = info;
      ok = true;
    } catch (e: any) {
      settingsError = typeof e === "string" ? e : e?.message ?? "Could not reset settings.";
    } finally {
      resetting = false;
      const pending = resetConfirm;
      resetConfirm = null;
      if (ok) pending?.resolve();
      else pending?.reject(new Error(settingsError || "Could not reset settings."));
    }
    return ok;
  }

  const reducedClass = $derived(reducedMotionLocal);
  const fluidTheme = $derived(theme === "fluid");
  const dspCaps = $derived(audioDspCapabilities());
  const lastSyncLabel = $derived(lastSync || syncState?.last_sync || "");
  const connectedCount = $derived(
    (spotifyConnected ? 1 : 0) + (youtubeMusicConnected ? 1 : 0) + (appleMusicConnected ? 1 : 0),
  );
  const profileName = $derived(
    spotifyAccountName || youtubeAccountName || appleMusicAccountName || "Local library",
  );
</script>

<div class="settings-view" class:reduced={reducedClass} bind:this={viewEl}>
  {#snippet segmented(ariaLabel: string, current: string, options: SegmentedOption[], onPick: (value: string) => void)}
    {#if fluidTheme}
      <FluidGlassTabs
        {ariaLabel}
        value={current}
        options={options.map((option) => ({ value: option.value, label: option.label }))}
        onChange={onPick}
        size="md"
      />
    {:else}
      <div class="segmented" role="group" aria-label={ariaLabel}>
        {#each options as option (option.value)}
          <button
            type="button"
            class="segment"
            class:active={current === option.value}
            aria-pressed={current === option.value}
            onclick={() => onPick(option.value)}
          >
            {option.label}
          </button>
        {/each}
      </div>
    {/if}
  {/snippet}

  {#snippet dropdown(id: string, ariaLabel: string, current: string, options: SegmentedOption[], onPick: (value: string) => void)}
    {@const currentOption = options.find((option) => option.value === current)}
    {@const currentLabel = currentOption?.label ?? current}
    {#if fluidTheme}
      <FluidGlassSelect
        label={ariaLabel}
        value={current}
        options={options.map((option) => ({ value: option.value, label: option.label, swatch: option.swatch }))}
        onChange={onPick}
        width="min(220px, 52vw)"
      />
    {:else}
      <button
        type="button"
        class="dropdown-trigger"
        aria-haspopup="listbox"
        aria-expanded={dropdownState.current?.id === id}
        aria-label={ariaLabel}
        onclick={(e) => {
          toggleDropdown(id, e.currentTarget, {
            label: ariaLabel,
            current,
            options,
            onPick,
          });
        }}
      >
        <span class="dropdown-value">
          {#if currentOption?.swatch}
            <span class="palette-swatch" style="background:{currentOption.swatch}"></span>
          {/if}
          <span>{currentLabel}</span>
        </span>
        <Icon name="chevron-down" size={15} strokeWidth={2.4} />
      </button>
    {/if}
  {/snippet}

  {#snippet switchRow(id: string, label: string, hint: string, checked: boolean, onToggle: (next: boolean) => void)}
    <div class="row">
      <div class="body">
        <span class="label" id={id}>{label}</span>
        <span class="hint">{hint}</span>
      </div>
      {#if theme === "fluid"}
        <FluidSwitch {checked} onChange={onToggle} labelledBy={id} />
      {:else}
        <button
          type="button"
          class="switch"
          class:on={checked}
          role="switch"
          aria-checked={checked}
          aria-labelledby={id}
          onclick={() => onToggle(!checked)}
        >
          <span class="knob"></span>
        </button>
      {/if}
    </div>
  {/snippet}

  <div class="settings-frame">
    <header class="settings-header">
      <div class="header-copy">
        <span class="header-eyebrow">Settings</span>
        <h1>{activeTabMeta.label}</h1>
        <p>{activeTabMeta.description}</p>
      </div>
      <div class="settings-search" role="search">
        <FluidGlassSearch
          label="Search settings"
          placeholder="Search settings…"
          layers={searchLayers}
          material="clear"
          tint={0.74}
          onAction={handleSearchAction}
          className="w-full"
        />
      </div>
    </header>

    <nav class="settings-quick" aria-label="Frequent settings">
      <span class="quick-label">Frequent</span>
      {#if fluidTheme}
        {#each quickLinks as link (link.label)}
          {@const active = activeTab === link.tab && activeSubTab === link.sub}
          <FluidGlassButton
            label={link.label}
            icon={link.icon}
            iconPosition="start"
            size="md"
            material={active ? "tinted" : "clear"}
            className={`quick-chip quick-chip-fluid${active ? " active" : ""}`}
            ariaCurrent={active ? "true" : undefined}
            onClick={() => jumpTo(link.tab, link.sub)}
          />
        {/each}
      {:else}
        {#each quickLinks as link (link.label)}
          <button
            type="button"
            class="quick-chip"
            class:active={activeTab === link.tab && activeSubTab === link.sub}
            aria-current={activeTab === link.tab && activeSubTab === link.sub ? "true" : undefined}
            onclick={() => jumpTo(link.tab, link.sub)}
          >
            <span class="quick-icon" aria-hidden="true"><Icon name={link.icon} size={14} /></span>
            <span>{link.label}</span>
          </button>
        {/each}
      {/if}
    </nav>

    <div class="settings-rail">
    <aside class="rail-hero" aria-label="Divine overview">
      <div class="hero-top">
        <span class="hero-mark" aria-hidden="true">
          <img class="hero-mascot" src="/cherub.png" alt="" draggable="false" />
        </span>
        <div class="hero-title">
          <span class="hero-name">Divine</span>
          <span class="hero-version">v{appVersion}</span>
        </div>
      </div>
      <p class="hero-tagline">Sound, services, and storage.</p>
      <div class="hero-chips">
        <button type="button" class="hero-chip" class:on={spotifyConnected} onclick={() => void jumpTo("services", "accounts")}>
          <span class="status-dot" class:on={spotifyConnected}></span>
          Spotify
        </button>
        <button type="button" class="hero-chip" class:on={youtubeMusicConnected} onclick={() => void jumpTo("services", "accounts")}>
          <span class="status-dot" class:on={youtubeMusicConnected}></span>
          YouTube Music
        </button>
        <button type="button" class="hero-chip" class:on={appleMusicConnected} onclick={() => void jumpTo("services", "accounts")}>
          <span class="status-dot" class:on={appleMusicConnected}></span>
          Apple Music
        </button>
      </div>
      <div class="hero-account">
        <span class="hero-avatar" aria-hidden="true"><Icon name="user" size={15} /></span>
        <span class="hero-account-name">{profileName}</span>
        <span class="hero-account-count">{connectedCount}/3</span>
      </div>
    </aside>

    {#if fluidTheme}
      <div class="settings-tabs settings-tabs-fluid" role="tablist" tabindex="-1" aria-label="Settings categories" use:horizontalWheel onkeydown={handleTabKey}>
        {#each tabs as tab (tab.id)}
          {@const active = activeTab === tab.id}
          <FluidGlassButton
            label={tab.label}
            subtitle={tab.description}
            icon={tab.icon}
            iconPosition="start"
            size="lg"
            material={active ? "tinted" : "clear"}
            className={`settings-tab settings-rail-tab rounded-2xl${active ? " active" : ""}`}
            id={`tab-${tab.id}`}
            role="tab"
            ariaSelected={active}
            ariaControls={`panel-${tab.id}`}
            tabIndex={active ? 0 : -1}
            onClick={() => selectTab(tab.id)}
          />
        {/each}
      </div>
    {:else}
      <div class="settings-tabs" role="tablist" tabindex="-1" aria-label="Settings categories" use:horizontalWheel onkeydown={handleTabKey}>
        {#each tabs as tab (tab.id)}
          <button
            type="button"
            class="settings-tab"
            class:active={activeTab === tab.id}
            id="tab-{tab.id}"
            role="tab"
            aria-selected={activeTab === tab.id}
            aria-controls="panel-{tab.id}"
            tabindex={activeTab === tab.id ? 0 : -1}
            onclick={() => selectTab(tab.id)}
          >
            <span class="tab-icon" aria-hidden="true"><Icon name={tab.icon} size={17} /></span>
            <span class="tab-copy">
              <span class="tab-label">{tab.label}</span>
              <span class="tab-desc">{tab.description}</span>
            </span>
          </button>
        {/each}
      </div>
    {/if}
    </div>

    <div class="settings-body">
      {#if settingsError}
        <div class="banner error" role="alert">{settingsError}</div>
      {/if}
      {#if statusNote}
        <div class="banner" role="status">{statusNote}</div>
      {/if}

        <div
          class="settings-panel"
          class:single-group={activeTab === "about" || activeTab === "logs"}
          id="panel-{activeTab}"
          role="tabpanel"
          aria-labelledby="tab-{activeTab}"
          tabindex="0"
        >
          <div class="sub-tabs-wrap">
            {#if fluidTheme}
              <FluidGlassTabs
                ariaLabel="{activeTabMeta.label} sections"
                value={activeSubTab}
                options={activeSubTabList.map((sub) => ({ value: sub.id, label: sub.label }))}
                onChange={(value) => selectSubTab(value)}
                size="md"
              />
            {:else}
              <div
                class="sub-tabs"
                role="tablist"
                tabindex="-1"
                aria-label="{activeTabMeta.label} sections"
                use:horizontalWheel
                onkeydown={handleSubTabKey}
              >
                {#each activeSubTabList as sub (sub.id)}
                  <button
                    type="button"
                    class="sub-tab"
                    class:active={activeSubTab === sub.id}
                    id="subtab-{activeTab}-{sub.id}"
                    role="tab"
                    aria-selected={activeSubTab === sub.id}
                    aria-controls="subpanel-{activeTab}-{sub.id}"
                    tabindex={activeSubTab === sub.id ? 0 : -1}
                    onclick={() => selectSubTab(sub.id)}
                  >
                    {sub.label}
                  </button>
                {/each}
              </div>
            {/if}
          </div>

          <div
            class="sub-panel"
            class:just-jumped={jumpTarget === activeTab + "|" + activeSubTab}
            id="subpanel-{activeTab}-{activeSubTab}"
            role="tabpanel"
            aria-labelledby="subtab-{activeTab}-{activeSubTab}"
            tabindex="0"
          >
          {#if activeTab === "appearance"}
            {#if activeSubTab === "theme"}
              <section class="settings-group">
                <h3 class="group-title">Theme</h3>
                <div class="group">
                  <div class="row">
                    <div class="body">
                      <span class="label">Surface theme</span>
                      <span class="hint">Palette used across the interface</span>
                    </div>
                    {@render dropdown("theme", "Surface theme", theme, themeOptions, (value) => {
                      theme = value;
                      void save("theme", value);
                    })}
                  </div>
                  {#if theme === "dot" || theme === "fluid"}
                  <div class="row">
                    <div class="body">
                      <span class="label">Color palette</span>
                      <span class="hint">Soft tint applied across the whole interface</span>
                    </div>
                    {@render dropdown("color-palette", "Color palette", colorPalette, colorPaletteOptions, (value) => {
                      colorPalette = value;
                      void save("color_palette", value);
                    })}
                  </div>
                  <div class="row">
                    <div class="body">
                      <span class="label">Appearance mode</span>
                      <span class="hint">Follow the system, or force dark or light</span>
                    </div>
                    {@render dropdown("theme-mode", "Appearance mode", themeMode, themeModeOptions, (value) => {
                      themeMode = value;
                      void save("theme_mode", value);
                    })}
                  </div>
                  {:else if theme === "material"}
                  <div class="row">
                    <div class="body">
                      <span class="label">Material appearance</span>
                      <span class="hint">Light or dark Material surface</span>
                    </div>
                    {@render dropdown("material-mode", "Material appearance", materialDark ? "dark" : "light", materialModeOptions, (value) => {
                      materialDark = value === "dark";
                      void save("material_dark", materialDark);
                    })}
                  </div>
                  <div class="row">
                    <div class="body">
                      <span class="label">Material accent</span>
                      <span class="hint">Seed colour for the Material 3 tonal palette</span>
                    </div>
                    {@render dropdown("material-accent", "Material accent", materialAccent, materialAccentOptions, (value) => {
                      materialAccent = value;
                      void save("material_accent", value);
                    })}
                  </div>
                  {:else if theme === "pop"}
                  <div class="row">
                    <div class="body">
                      <span class="label">Pop theme</span>
                      <span class="hint">Flat neo-brutalist colour scheme</span>
                    </div>
                    {@render dropdown("pop-theme", "Pop theme", popTheme, popThemeOptions, (value) => {
                      popTheme = value;
                      void save("pop_theme", value);
                    })}
                  </div>
                  {@render switchRow("pop-follow-system", "Follow system", "Use Paper in light mode and Night in dark mode", popFollowSystem, (next) => {
                    popFollowSystem = next;
                    void save("pop_follow_system", next);
                  })}
                  <div class="row">
                    <div class="body">
                      <span class="label">Outline weight</span>
                      <span class="hint">Ink outline thickness on cards and controls</span>
                    </div>
                    {@render dropdown("pop-line", "Outline weight", popLine, popLineOptions, (value) => {
                      popLine = value;
                      void save("pop_line", value);
                    })}
                  </div>
                  <div class="row">
                    <div class="body">
                      <span class="label">Shadow offset</span>
                      <span class="hint">Hard offset shadow distance</span>
                    </div>
                    {@render dropdown("pop-shadow", "Shadow offset", popShadow, popShadowOptions, (value) => {
                      popShadow = value;
                      void save("pop_shadow", value);
                    })}
                  </div>
                  <div class="row">
                    <div class="body">
                      <span class="label">Shadow colour</span>
                      <span class="hint">Ink or theme accent for Pop shadows</span>
                    </div>
                    {@render dropdown("pop-shadow-color", "Shadow colour", popShadowColor, popShadowColorOptions, (value) => {
                      popShadowColor = value;
                      void save("pop_shadow_color", value);
                    })}
                  </div>
                  <div class="row">
                    <div class="body">
                      <span class="label">Background pattern</span>
                      <span class="hint">Optional dots or grid behind content</span>
                    </div>
                    {@render dropdown("pop-pattern", "Background pattern", popPattern, popPatternOptions, (value) => {
                      popPattern = value;
                      void save("pop_pattern", value);
                    })}
                  </div>
                  {/if}
                  <div class="row">
                    <div class="body">
                      <span class="label">Player surface</span>
                      <span class="hint">Layout density for the full-screen player</span>
                    </div>
                    {@render dropdown("player-theme", "Player surface", playerTheme, playerThemeOptions, (value) => {
                      playerTheme = value;
                      void save("player_theme", value);
                    })}
                  </div>
                </div>
              </section>
            {:else if activeSubTab === "dock"}
              <section class="settings-group">
                <h3 class="group-title">Dock</h3>
                <div class="group">
                  <div class="row">
                    <div class="body">
                      <span class="label">Dock style</span>
                      <span class="hint">Choose the dock layout</span>
                    </div>
                    {#if fluidTheme}
                      <FluidGlassTabBar
                        ariaLabel="Dock style"
                        value={dockMode}
                        items={dockModeOptions.map((option) => ({
                          value: option.value,
                          label: option.label,
                          icon: option.value === "apple" ? "apple" : option.value === "liquid_glass" ? "droplets" : option.value === "divine" ? "sparkles" : "panel-bottom",
                        }))}
                        onChange={(value) => {
                          dockMode = value;
                          if (value !== "bar") dockMerged = false;
                          void save("dock_mode", value);
                          if (value !== "bar") void save("dock_merged", false);
                        }}
                      />
                    {:else}
                      {@render segmented("Dock style", dockMode, dockModeOptions, (value) => {
                        dockMode = value;
                        if (value !== "bar") dockMerged = false;
                        void save("dock_mode", value);
                        if (value !== "bar") void save("dock_merged", false);
                      })}
                    {/if}
                  </div>
                  {#if dockMode !== "divine"}
                    {@render switchRow("dock-labels", "Dock labels", "Show tab labels on the dock", prefs.dock.labels, (next) => patchDock({ labels: next }))}
                  {:else}
                    {@render switchRow("dock-landscape-labels", "Landscape labels", "Show labels on the vertical dock", prefs.dock.landscapeLabels, (next) => patchDock({ landscapeLabels: next }))}
                  {/if}
                  {#if dockMode === "bar"}
                    {@render switchRow("dock-merged", "Merge mini player into dock", "Place the player in the bar dock", dockMerged, (next) => {
                      dockMerged = next;
                      void save("dock_merged", next);
                    })}
                  {/if}
                  {#if dockMode === "liquid_glass"}
                    {@render switchRow("glass-low-quality", "Low quality glass", "Lighter dock glass for low-end phones", glassLowQuality, (next) => {
                      glassLowQuality = next;
                      void save("glass_low_quality", next);
                    })}
                  {/if}
                  {#if dockMode === "liquid_glass" || fluidTheme}
                    {@render switchRow("glass-quick", "Quick glass transitions", "Faster Fluid menu, selector and list animations", glassQuick, (next) => {
                      glassQuick = next;
                      void save("glass_quick", next);
                    })}
                  {/if}
                </div>
              </section>
              {#if !isMobile}
              <section class="settings-group">
                <h3 class="group-title">Dock Size</h3>
                <div class="group">
                  <div class="row slider-row">
                    <div class="body row">
                      <div>
                        <span class="label">Dock size</span>
                        <span class="hint">Dock icon and cell scale</span>
                      </div>
                      <div class="slider-meta">
                        <span class="value-chip">{Math.round(prefs.dock.size * 100)}%</span>
                      </div>
                    </div>
                    {#if fluidTheme}
                      <div class="fluid-slider-row">
                        <FluidSlider
                          value={prefs.dock.size}
                          min={0.8}
                          max={1.2}
                          step={0.05}
                          ariaLabel="Dock size"
                          onChange={(value) => patchDock({ size: value })}
/>
                      </div>

                    {:else}
                    <input
                      type="range"
                      min="0.8"
                      max="1.2"
                      step="0.05"
                      aria-label="Dock size"
                      value={prefs.dock.size}
                      oninput={(e) => patchDock({ size: Number(e.currentTarget.value) })}
                      class="range-input"
                      style="--fill:{fillPercent(prefs.dock.size, 0.8, 1.2)}%"
                    />
{/if}
                  </div>
                  <div class="row slider-row">
                    <div class="body row">
                      <div>
                        <span class="label">Mini player size</span>
                        <span class="hint">Mini player scale</span>
                      </div>
                      <div class="slider-meta">
                        <span class="value-chip">{Math.round(prefs.dock.miniSize * 100)}%</span>
                      </div>
                    </div>
                    {#if fluidTheme}
                      <div class="fluid-slider-row">
                        <FluidSlider
                          value={prefs.dock.miniSize}
                          min={0.8}
                          max={1.3}
                          step={0.05}
                          ariaLabel="Mini player size"
                          onChange={(value) => patchDock({ miniSize: value })}
/>
                      </div>

                    {:else}
                    <input
                      type="range"
                      min="0.8"
                      max="1.3"
                      step="0.05"
                      aria-label="Mini player size"
                      value={prefs.dock.miniSize}
                      oninput={(e) => patchDock({ miniSize: Number(e.currentTarget.value) })}
                      class="range-input"
                      style="--fill:{fillPercent(prefs.dock.miniSize, 0.8, 1.3)}%"
                    />
{/if}
                  </div>
                  <div class="row slider-row">
                    <div class="body row">
                      <div>
                        <span class="label">Dock width</span>
                        <span class="hint">Dock and mini player width</span>
                      </div>
                      <div class="slider-meta">
                        <span class="value-chip">{Math.round(prefs.dock.width * 100)}%</span>
                      </div>
                    </div>
                    {#if fluidTheme}
                      <div class="fluid-slider-row">
                        <FluidSlider
                          value={prefs.dock.width}
                          min={0.75}
                          max={1.2}
                          step={0.05}
                          ariaLabel="Dock width"
                          onChange={(value) => patchDock({ width: value })}
/>
                      </div>

                    {:else}
                    <input
                      type="range"
                      min="0.75"
                      max="1.2"
                      step="0.05"
                      aria-label="Dock width"
                      value={prefs.dock.width}
                      oninput={(e) => patchDock({ width: Number(e.currentTarget.value) })}
                      class="range-input"
                      style="--fill:{fillPercent(prefs.dock.width, 0.75, 1.2)}%"
                    />
{/if}
                  </div>
                </div>
              </section>
              {/if}
            {:else if activeSubTab === "blur"}
              <section class="settings-group">
                <h3 class="group-title">Backdrop</h3>
                <div class="group">
                  <div class="row">
                    <div class="body">
                      <span class="label">Backdrop Blur</span>
                      <span class="hint">Intensity of blurred surfaces</span>
                    </div>
                    {@render dropdown("bgBlur", "Backdrop blur", bgBlur, blurOptions, (value) => {
                      bgBlur = value;
                      void save("bgBlur", value);
                    })}
                  </div>
                </div>
              </section>
            {:else}
              <section class="settings-group">
                <h3 class="group-title">Interface</h3>
                <div class="group">
                  <div class="row">
                    <div class="body">
                      <span class="label" id="lbl-reduced">Reduced Motion</span>
                      <span class="hint">Disable animations for better performance</span>
                    </div>
                    {#if theme === "fluid"}
                      <FluidSwitch checked={reducedMotionLocal} onChange={(next) => setReducedMotion(next)} labelledBy="lbl-reduced" />
                    {:else}
                      <button
                        type="button"
                        class="switch"
                        class:on={reducedMotionLocal}
                        role="switch"
                        aria-checked={reducedMotionLocal}
                        aria-labelledby="lbl-reduced"
                        onclick={() => setReducedMotion(!reducedMotionLocal)}
                      >
                        <span class="knob"></span>
                      </button>
                    {/if}
                  </div>

                  <div class="row">
                    <div class="body">
                      <span class="label" id="lbl-lyrics">Show Lyrics Panel</span>
                      <span class="hint">Display lyrics in the player</span>
                    </div>
                    {#if theme === "fluid"}
                      <FluidSwitch checked={showLyrics} onChange={(next) => setLyricsSetting(next)} labelledBy="lbl-lyrics" />
                    {:else}
                      <button
                        type="button"
                        class="switch"
                        class:on={showLyrics}
                        role="switch"
                        aria-checked={showLyrics}
                        aria-labelledby="lbl-lyrics"
                        onclick={() => setLyricsSetting(!showLyrics)}
                      >
                        <span class="knob"></span>
                      </button>
                    {/if}
                  </div>

                  <div class="row">
                    <div class="body">
                      <span class="label" id="lbl-mini">Mini Player</span>
                      <span class="hint">Show compact player pill</span>
                    </div>
                    {#if theme === "fluid"}
                      <FluidSwitch checked={showMiniPlayer} onChange={(next) => setMiniSetting(next)} labelledBy="lbl-mini" />
                    {:else}
                      <button
                        type="button"
                        class="switch"
                        class:on={showMiniPlayer}
                        role="switch"
                        aria-checked={showMiniPlayer}
                        aria-labelledby="lbl-mini"
                        onclick={() => setMiniSetting(!showMiniPlayer)}
                      >
                        <span class="knob"></span>
                      </button>
                    {/if}
                  </div>

                  <div class="row">
                    <div class="body">
                      <span class="label" id="lbl-compact">Compact Mode</span>
                      <span class="hint">Denser list layouts</span>
                    </div>
                    {#if theme === "fluid"}
                      <FluidSwitch checked={compactMode} onChange={(next) => { compactMode = next; void save("compactMode", next); }} labelledBy="lbl-compact" />
                    {:else}
                      <button
                        type="button"
                        class="switch"
                        class:on={compactMode}
                        role="switch"
                        aria-checked={compactMode}
                        aria-labelledby="lbl-compact"
                        onclick={() => { compactMode = !compactMode; void save("compactMode", compactMode); }}
                      >
                        <span class="knob"></span>
                      </button>
                    {/if}
                  </div>
                </div>
              </section>
            {/if}
          {:else if activeTab === "customize"}
            {#if customizeNote}
              <div class="banner" role="status">{customizeNote}</div>
            {/if}

            {#if activeSubTab === "player"}
            <section class="settings-group">
              <h3 class="group-title">Lyric Size</h3>
              <div class="group">
                <div class="row slider-row">
                  <div class="body row">
                    <div>
                      <span class="label">Portrait Lyrics</span>
                      <span class="hint">Lyric text scale in portrait player</span>
                    </div>
                    <div class="slider-meta">
                      <span class="value-chip">{prefs.lyricScale.portrait.toFixed(1)}×</span>
                      {#if fluidTheme}
                        <FluidGlassButton
                          label="Reset"
                          icon="sync"
                          iconPosition="start"
                          material="clear"
                          size="sm"
                          className="settings-fluid-compact"
                          disabled={prefs.lyricScale.portrait === 1}
                          ariaLabel="Reset portrait lyric size to 1.0"
                          onClick={() => resetLyricScale("portrait")}
                        />
                      {:else}
                        <button
                          type="button"
                          class="mini-btn"
                          disabled={prefs.lyricScale.portrait === 1}
                          aria-label="Reset portrait lyric size to 1.0"
                          onclick={() => resetLyricScale("portrait")}
                        >
                          Reset
                        </button>
                      {/if}
                    </div>
                  </div>
                  {#if fluidTheme}
                      <div class="fluid-slider-row">
                        <FluidSlider
                        value={prefs.lyricScale.portrait}
                        min={0.7}
                        max={2}
                        step={0.1}
                        ariaLabel="Portrait lyric size"
                        onChange={(value) => setLyricScale("portrait", value)}
/>
                    </div>

                  {:else}
                  <input
                    type="range"
                    min="0.7"
                    max="2"
                    step="0.1"
                    aria-label="Portrait lyric size"
                    value={prefs.lyricScale.portrait}
                    oninput={(e) => setLyricScale("portrait", Number(e.currentTarget.value))}
                    class="range-input"
                    style="--fill:{fillPercent(prefs.lyricScale.portrait, 0.7, 2)}%"
                  />
{/if}
                </div>

                <div class="row slider-row">
                  <div class="body row">
                    <div>
                      <span class="label">Landscape / Fullscreen Lyrics</span>
                      <span class="hint">Lyric text scale in landscape and fullscreen player</span>
                    </div>
                    <div class="slider-meta">
                      <span class="value-chip">{prefs.lyricScale.landscape.toFixed(1)}×</span>
                      {#if fluidTheme}
                        <FluidGlassButton
                          label="Reset"
                          icon="sync"
                          iconPosition="start"
                          material="clear"
                          size="sm"
                          className="settings-fluid-compact"
                          disabled={prefs.lyricScale.landscape === 1}
                          ariaLabel="Reset landscape lyric size to 1.0"
                          onClick={() => resetLyricScale("landscape")}
                        />
                      {:else}
                        <button
                          type="button"
                          class="mini-btn"
                          disabled={prefs.lyricScale.landscape === 1}
                          aria-label="Reset landscape lyric size to 1.0"
                          onclick={() => resetLyricScale("landscape")}
                        >
                          Reset
                        </button>
                      {/if}
                    </div>
                  </div>
                  {#if fluidTheme}
                      <div class="fluid-slider-row">
                        <FluidSlider
                        value={prefs.lyricScale.landscape}
                        min={0.7}
                        max={2}
                        step={0.1}
                        ariaLabel="Landscape lyric size"
                        onChange={(value) => setLyricScale("landscape", value)}
/>
                    </div>

                  {:else}
                  <input
                    type="range"
                    min="0.7"
                    max="2"
                    step="0.1"
                    aria-label="Landscape lyric size"
                    value={prefs.lyricScale.landscape}
                    oninput={(e) => setLyricScale("landscape", Number(e.currentTarget.value))}
                    class="range-input"
                    style="--fill:{fillPercent(prefs.lyricScale.landscape, 0.7, 2)}%"
                  />
{/if}
                </div>
              </div>
            </section>
            <section class="settings-group">
              <h3 class="group-title">Player</h3>
              <div class="group">
                <div class="row">
                  <div class="body">
                    <span class="label">Disc Size</span>
                    <span class="hint">Album art scale in the player</span>
                  </div>
                  {@render segmented("Disc size", prefs.player.discSize, discSizeOptions, (v) => patchPlayer({ discSize: v as PlayerPrefs["discSize"] }))}
                </div>

                {@render switchRow("lbl-arc", "Progress Arc", "Show playback progress ring around the disc", prefs.player.showProgressArc, (next) => patchPlayer({ showProgressArc: next }))}
                {@render switchRow("lbl-tools", "Tools Pill", "Show the quick tools pill in the player", prefs.player.showTools, (next) => patchPlayer({ showTools: next }))}
                {@render switchRow("lbl-vol-rail", "Volume Rail", "Show the vertical volume rail", prefs.player.showVolRail, (next) => patchPlayer({ showVolRail: next }))}
                {@render switchRow("lbl-lyrics-default", "Lyrics By Default", "Open the lyrics view when a track starts", prefs.player.showLyricsByDefault, (next) => patchPlayer({ showLyricsByDefault: next }))}
                {@render switchRow("lbl-word-lyrics", "Word-by-Word Lyrics", "Highlights each timed word. May be inaccurate on some songs.", prefs.player.wordByWordLyrics, (next) => patchPlayer({ wordByWordLyrics: next }))}

                <div class="row">
                  <div class="body">
                    <span class="label">Lyric Alignment</span>
                    <span class="hint">Horizontal alignment for lyric lines</span>
                  </div>
                  {@render segmented("Lyric alignment", prefs.player.lyricAlign, lyricAlignOptions, (v) => patchPlayer({ lyricAlign: v as PlayerPrefs["lyricAlign"] }))}
                </div>

                <div class="row">
                  <div class="body">
                    <span class="label">Lyric Weight</span>
                    <span class="hint">Font weight for active lyrics</span>
                  </div>
                  {@render segmented("Lyric weight", prefs.player.lyricWeight, lyricWeightOptions, (v) => patchPlayer({ lyricWeight: v as PlayerPrefs["lyricWeight"] }))}
                </div>

                <div class="row slider-row">
                  <div class="body row">
                    <div>
                      <span class="label">Background Opacity</span>
                      <span class="hint">Darkness of the player backdrop</span>
                    </div>
                    <div class="slider-meta">
                      <span class="value-chip">{Math.round(prefs.player.backgroundOpacity * 100)}%</span>
                    </div>
                  </div>
                  {#if fluidTheme}
                      <div class="fluid-slider-row">
                        <FluidSlider
                        value={prefs.player.backgroundOpacity}
                        min={0.3}
                        max={1}
                        step={0.01}
                        ariaLabel="Player background opacity"
                        onChange={(value) => patchPlayer({ backgroundOpacity: value })}
/>
                    </div>

                  {:else}
                  <input
                    type="range"
                    min="0.3"
                    max="1"
                    step="0.01"
                    aria-label="Player background opacity"
                    value={prefs.player.backgroundOpacity}
                    oninput={(e) => patchPlayer({ backgroundOpacity: Number(e.currentTarget.value) })}
                    class="range-input"
                    style="--fill:{fillPercent(prefs.player.backgroundOpacity, 0.3, 1)}%"
                  />
{/if}
                </div>

                <div class="row slider-row">
                  <div class="body row">
                    <div>
                      <span class="label">Lyric Line Gap</span>
                      <span class="hint">Spacing between lyric lines</span>
                    </div>
                    <div class="slider-meta">
                      <span class="value-chip">{prefs.player.lyricLineGap.toFixed(2)}×</span>
                    </div>
                  </div>
                  {#if fluidTheme}
                      <div class="fluid-slider-row">
                        <FluidSlider
                        value={prefs.player.lyricLineGap}
                        min={0.8}
                        max={1.4}
                        step={0.05}
                        ariaLabel="Lyric line gap"
                        onChange={(value) => patchPlayer({ lyricLineGap: value })}
/>
                    </div>

                  {:else}
                  <input
                    type="range"
                    min="0.8"
                    max="1.4"
                    step="0.05"
                    aria-label="Lyric line gap"
                    value={prefs.player.lyricLineGap}
                    oninput={(e) => patchPlayer({ lyricLineGap: Number(e.currentTarget.value) })}
                    class="range-input"
                    style="--fill:{fillPercent(prefs.player.lyricLineGap, 0.8, 1.4)}%"
                  />
{/if}
                </div>

                {@render switchRow("lbl-spin", "Spin Disc", "Rotate album art while playing", prefs.player.spinDisc, (next) => patchPlayer({ spinDisc: next }))}
              </div>
            </section>
            {:else if activeSubTab === "home"}
            <section class="settings-group">
              <h3 class="group-title">Home Sections</h3>
              <div class="group">
                {#each prefs.home.sectionOrder as section, index (section)}
                  {@const visible = !prefs.home.hiddenSections.includes(section)}
                  <div class="row">
                    <div class="body">
                      <span class="label" id="home-sec-{section}">{sectionLabels[section]}</span>
                      <span class="hint">{visible ? "Visible on Home" : "Hidden from Home"}</span>
                    </div>
                    <div class="row-actions">
                      {#if fluidTheme}
                        <FluidGlassButton
                          label="↑"
                          material="clear"
                          size="sm"
                          className="settings-fluid-icon"
                          disabled={index === 0}
                          ariaLabel={`Move ${sectionLabels[section]} up`}
                          onClick={() => moveHomeSection(section, -1)}
                        />
                        <FluidGlassButton
                          label="↓"
                          material="clear"
                          size="sm"
                          className="settings-fluid-icon"
                          disabled={index === prefs.home.sectionOrder.length - 1}
                          ariaLabel={`Move ${sectionLabels[section]} down`}
                          onClick={() => moveHomeSection(section, 1)}
                        />
                      {:else}
                        <button
                          type="button"
                          class="mini-btn icon-btn"
                          disabled={index === 0}
                          aria-label="Move {sectionLabels[section]} up"
                          onclick={() => moveHomeSection(section, -1)}
                        >
                          <span aria-hidden="true">↑</span>
                        </button>
                        <button
                          type="button"
                          class="mini-btn icon-btn"
                          disabled={index === prefs.home.sectionOrder.length - 1}
                          aria-label="Move {sectionLabels[section]} down"
                          onclick={() => moveHomeSection(section, 1)}
                        >
                          <span aria-hidden="true">↓</span>
                        </button>
                      {/if}
                      {#if theme === "fluid"}
                        <FluidSwitch checked={visible} onChange={() => toggleHomeSection(section)} labelledBy={`home-sec-${section}`} />
                      {:else}
                        <button
                          type="button"
                          class="switch"
                          class:on={visible}
                          role="switch"
                          aria-checked={visible}
                          aria-labelledby="home-sec-{section}"
                          onclick={() => toggleHomeSection(section)}
                        >
                          <span class="knob"></span>
                        </button>
                      {/if}
                    </div>
                  </div>
                {/each}
              </div>
            </section>

            <section class="settings-group">
              <h3 class="group-title">Home Layout</h3>
              <div class="group">
                <div class="row">
                  <div class="body">
                    <span class="label">Playlist Style</span>
                    <span class="hint">How playlists are arranged on Home</span>
                  </div>
                  {@render segmented("Home playlist style", prefs.home.playlistStyle, playlistStyleOptions, (v) => patchHome({ playlistStyle: v as HomePrefs["playlistStyle"] }))}
                </div>

                <div class="row slider-row">
                  <div class="body row">
                    <div>
                      <span class="label">Columns</span>
                      <span class="hint">Playlist columns in the Home grid</span>
                    </div>
                    <div class="slider-meta">
                      <span class="value-chip">{prefs.home.columns} {prefs.home.columns === 1 ? "col" : "cols"}</span>
                    </div>
                  </div>
                  {#if fluidTheme}
                      <div class="fluid-slider-row">
                        <FluidSlider
                        value={prefs.home.columns}
                        min={1}
                        max={4}
                        step={1}
                        ariaLabel="Home playlist columns"
                        onChange={(value) => patchHome({ columns: value })}
/>
                    </div>

                  {:else}
                  <input
                    type="range"
                    min="1"
                    max="4"
                    step="1"
                    aria-label="Home playlist columns"
                    value={prefs.home.columns}
                    oninput={(e) => patchHome({ columns: Number(e.currentTarget.value) })}
                    class="range-input"
                    style="--fill:{fillPercent(prefs.home.columns, 1, 4)}%"
                  />
{/if}
                </div>

                <div class="row">
                  <div class="body">
                    <span class="label">Card Size</span>
                    <span class="hint">Size of Home playlist cards</span>
                  </div>
                  {@render segmented("Home card size", prefs.home.cardSize, cardSizeOptions, (v) => patchHome({ cardSize: v as HomePrefs["cardSize"] }))}
                </div>

                <div class="row">
                  <div class="body">
                    <span class="label">Hero Size</span>
                    <span class="hint">Height of the Home hero banner</span>
                  </div>
                  {@render segmented("Home hero size", prefs.home.heroSize, heroSizeOptions, (v) => patchHome({ heroSize: v as HomePrefs["heroSize"] }))}
                </div>

                {@render switchRow("lbl-quick-actions", "Quick Actions", "Show quick action buttons on Home", prefs.home.showQuickActions, (next) => patchHome({ showQuickActions: next }))}
                {@render switchRow("lbl-round-art", "Round Album Art", "Use circular artwork on Home cards", prefs.home.roundArt, (next) => patchHome({ roundArt: next }))}
              </div>
            </section>
            {:else if activeSubTab === "library"}
            <section class="settings-group">
              <h3 class="group-title">Library</h3>
              <div class="group">
                <div class="row slider-row">
                  <div class="body row">
                    <div>
                      <span class="label">Card Scale</span>
                      <span class="hint">Scale of library playlist cards</span>
                    </div>
                    <div class="slider-meta">
                      <span class="value-chip">{prefs.library.cardScale.toFixed(2)}×</span>
                    </div>
                  </div>
                  {#if fluidTheme}
                      <div class="fluid-slider-row">
                        <FluidSlider
                        value={prefs.library.cardScale}
                        min={0.85}
                        max={1.25}
                        step={0.05}
                        ariaLabel="Library card scale"
                        onChange={(value) => patchLibrary({ cardScale: value })}
/>
                    </div>

                  {:else}
                  <input
                    type="range"
                    min="0.85"
                    max="1.25"
                    step="0.05"
                    aria-label="Library card scale"
                    value={prefs.library.cardScale}
                    oninput={(e) => patchLibrary({ cardScale: Number(e.currentTarget.value) })}
                    class="range-input"
                    style="--fill:{fillPercent(prefs.library.cardScale, 0.85, 1.25)}%"
                  />
{/if}
                </div>

                <div class="row">
                  <div class="body">
                    <span class="label">Density</span>
                    <span class="hint">Vertical spacing in the library</span>
                  </div>
                  {@render segmented("Library density", prefs.library.density, densityOptions, (v) => patchLibrary({ density: v as LibraryPrefs["density"] }))}
                </div>

                {@render switchRow("lbl-pinned-label", "Pinned Label", "Show the pinned label on pinned items", prefs.library.showPinnedLabel, (next) => patchLibrary({ showPinnedLabel: next }))}
                {@render switchRow("lbl-subtitles", "Subtitles", "Show artist and track subtitles on cards", prefs.library.showSubtitles, (next) => patchLibrary({ showSubtitles: next }))}

                <div class="row">
                  <div class="body">
                    <span class="label">Pinned Playlists</span>
                    <span class="hint">Remove every pinned playlist from your library</span>
                  </div>
                  <span class="value-chip">{prefs.library.pinnedPlaylistIds.length}</span>
                  {#if fluidTheme}
                    <FluidGlassButton
                      label="Clear All"
                      icon="trash"
                      iconPosition="start"
                      material="clear"
                      size="sm"
                      className="settings-fluid-btn"
                      disabled={prefs.library.pinnedPlaylistIds.length === 0}
                      ariaLabel="Clear all pinned playlists"
                      onClick={clearPinnedPlaylists}
                    />
                  {:else}
                    <button
                      type="button"
                      class="pill-btn danger"
                      disabled={prefs.library.pinnedPlaylistIds.length === 0}
                      aria-label="Clear all pinned playlists"
                      onclick={clearPinnedPlaylists}
                    >
                      Clear All
                    </button>
                  {/if}
                </div>
              </div>
            </section>

            <section class="settings-group">
              <h3 class="group-title">Reset</h3>
              <div class="group">
                <div class="row">
                  <div class="body">
                    <span class="label">Reset Customization</span>
                    <span class="hint">Restore lyric, player, home, and library preferences</span>
                  </div>
                  {#if fluidTheme}
                    <FluidGlassButton
                      label="Reset Customization"
                      icon="sync"
                      iconPosition="start"
                      material="clear"
                      size="sm"
                      className="settings-fluid-btn"
                      onClick={resetCustomization}
                    />
                  {:else}
                    <button type="button" class="pill-btn danger" onclick={resetCustomization}>
                      Reset Customization
                    </button>
                  {/if}
                </div>
              </div>
            </section>
            {/if}
          {:else if activeTab === "playback"}
            {#if activeSubTab === "playback"}
            <section class="settings-group">
              <h3 class="group-title">Playback</h3>
              <div class="group">
                <div class="row">
                  <div class="body">
                    <span class="label" id="lbl-norm">Volume Normalization</span>
                    <span class="hint">Compress loudness peaks so quiet and loud tracks sit closer together</span>
                  </div>
                  {#if theme === "fluid"}
                    <FluidSwitch
                      checked={normalizeVolume}
                      onChange={(next) => { normalizeVolume = next; void save("normalizeVolume", next); }}
                      labelledBy="lbl-norm"
                      disabled={!dspCaps.normalize}
                      title={dspCaps.normalize ? undefined : dspCaps.detail}
                    />
                  {:else}
                    <button
                      type="button"
                      class="switch"
                      class:on={normalizeVolume}
                      role="switch"
                      aria-checked={normalizeVolume}
                      aria-labelledby="lbl-norm"
                      disabled={!dspCaps.normalize}
                      title={dspCaps.normalize ? undefined : dspCaps.detail}
                      onclick={() => { normalizeVolume = !normalizeVolume; void save("normalizeVolume", normalizeVolume); }}
                    >
                      <span class="knob"></span>
                    </button>
                  {/if}
                </div>

                <div class="row slider-row">
                  <div class="body row">
                    <div>
                      <span class="label">Default Volume</span>
                      <span class="hint">Volume on app start</span>
                    </div>
                    <span class="value-chip">{defaultVolume}%</span>
                  </div>
                  {#if fluidTheme}
                    <div class="fluid-slider-row">
                      <FluidSlider
                        value={defaultVolume}
                        min={0}
                        max={100}
                        step={5}
                        ariaLabel="Default volume percent"
                        onChange={(value) => { defaultVolume = value; void save("defaultVolume", value); }}
                      />
                    </div>
                  {:else}
                    <input
                      type="range" min="0" max="100" step="5"
                      aria-label="Default volume percent"
                      bind:value={defaultVolume}
                      onchange={() => save("defaultVolume", Number(defaultVolume))}
                      class="range-input"
                      style="--fill:{defaultVolume}%"
                    />
                  {/if}
                </div>
              </div>
            </section>
            {:else if activeSubTab === "offline"}
            <section class="settings-group">
              <h3 class="group-title">Offline</h3>
              <div class="group">
                <div class="row">
                  <div class="body">
                    <span class="label">Offline Display</span>
                    <span class="hint">How downloaded tracks are marked in playlists and albums</span>
                  </div>
                  {@render segmented("Offline display", offlineDisplay, offlineDisplayOptions, (value) => {
                    offlineDisplay = value as OfflineDisplayMode;
                    void save("offline_display", value);
                  })}
                </div>
              </div>
            </section>
            {/if}
          {:else if activeTab === "services"}
            {#if activeSubTab === "accounts"}
            <section class="settings-group">
              <h3 class="group-title">Music Services</h3>
              <div class="group">
                <div class="row">
                  <div class="body">
                    <div class="service-head">
                      <span class="label">Spotify</span>
                      <span class="status">
                        <span class="status-dot" class:on={spotifyConnected}></span>
                        <span class="hint">{spotifyConnected ? "Connected" : "Not connected"}</span>
                      </span>
                    </div>
                    <span class="hint">
                      {spotifyConnected && spotifyAccountName
                        ? spotifyAccountName
                        : "Import your liked songs and playlists"}
                    </span>
                  </div>
                  {#if spotifyConnected}
                    <div class="service-actions">
                      {#if fluidTheme}
                        <FluidGlassButton
                          label="Playlists"
                          material="clear"
                          size="sm"
                          className="settings-fluid-btn"
                          onClick={openSpotifyImport}
                        />
                        <FluidGlassButton
                          label={authBusy === "spotify-out" ? "Working…" : "Disconnect"}
                          material="clear"
                          size="sm"
                          className="settings-fluid-btn"
                          disabled={authBusy === "spotify-out"}
                          onClick={() => void disconnect("spotify")}
                        />
                      {:else}
                        <button type="button" class="pill-btn accent" onclick={openSpotifyImport}>
                          Playlists
                        </button>
                        <button
                          type="button"
                          class="pill-btn danger"
                          disabled={authBusy === "spotify-out"}
                          onclick={() => disconnect("spotify")}
                        >
                          {authBusy === "spotify-out" ? "Working…" : "Disconnect"}
                        </button>
                      {/if}
                    </div>
                  {:else}
                    {#if fluidTheme}
                      <FluidGlassButton
                        label="Connect"
                        material="clear"
                        size="sm"
                        className="settings-fluid-btn"
                        disabled={authBusy === "spotify"}
                        onClick={() => void connect("spotify")}
                      />
                    {:else}
                      <button
                        type="button"
                        class="pill-btn accent"
                        disabled={authBusy === "spotify"}
                        onclick={() => connect("spotify")}
                      >
                        Connect
                      </button>
                    {/if}
                  {/if}
                </div>

                <div class="row">
                  <div class="body">
                    <div class="service-head">
                      <span class="label">Apple Music</span>
                      <span class="status">
                        <span class="status-dot" class:on={appleMusicConnected}></span>
                        <span class="hint">{appleMusicConnected ? "Connected" : "Not connected"}</span>
                      </span>
                    </div>
                    <span class="hint">
                      {appleMusicConnected && appleMusicAccountName
                        ? appleMusicAccountName
                        : "Sync your Apple Music library, playlists, and catalog search"}
                    </span>
                  </div>
                  {#if appleMusicConnected}
                    {#if fluidTheme}
                      <FluidGlassButton
                        label={authBusy === "apple_music-out" ? "Working…" : "Disconnect"}
                        material="clear"
                        size="sm"
                        className="settings-fluid-btn"
                        disabled={authBusy === "apple_music-out"}
                        onClick={() => void disconnect("apple_music")}
                      />
                    {:else}
                      <button
                        type="button"
                        class="pill-btn danger"
                        disabled={authBusy === "apple_music-out"}
                        onclick={() => disconnect("apple_music")}
                      >
                        {authBusy === "apple_music-out" ? "Working…" : "Disconnect"}
                      </button>
                    {/if}
                  {:else}
                    {#if fluidTheme}
                      <FluidGlassButton
                        label="Connect"
                        material="clear"
                        size="sm"
                        className="settings-fluid-btn"
                        disabled={authBusy === "apple_music"}
                        onClick={() => void connect("apple_music")}
                      />
                    {:else}
                      <button
                        type="button"
                        class="pill-btn accent"
                        disabled={authBusy === "apple_music"}
                        onclick={() => connect("apple_music")}
                      >
                        Connect
                      </button>
                    {/if}
                  {/if}
                </div>

                <div class="row">
                  <div class="body">
                    <div class="service-head">
                      <span class="label">YouTube Music</span>
                      <span class="status">
                        <span class="status-dot" class:on={youtubeMusicConnected}></span>
                        <span class="hint">{youtubeMusicConnected ? "Connected" : "Not connected"}</span>
                      </span>
                    </div>
                    <span class="hint">
                      {youtubeMusicConnected && youtubeAccountName
                        ? youtubeAccountName
                        : "Import your library and playlists"}
                    </span>
                  </div>
                  {#if youtubeMusicConnected}
                    {#if fluidTheme}
                      <FluidGlassButton
                        label={authBusy === "google-out" ? "Working…" : "Disconnect"}
                        material="clear"
                        size="sm"
                        className="settings-fluid-btn"
                        disabled={authBusy === "google-out"}
                        onClick={() => void disconnect("google")}
                      />
                    {:else}
                      <button
                        type="button"
                        class="pill-btn danger"
                        disabled={authBusy === "google-out"}
                        onclick={() => disconnect("google")}
                      >
                        {authBusy === "google-out" ? "Working…" : "Disconnect"}
                      </button>
                    {/if}
                  {:else}
                    {#if fluidTheme}
                      <FluidGlassButton
                        label="Connect"
                        material="clear"
                        size="sm"
                        className="settings-fluid-btn"
                        disabled={authBusy === "google"}
                        onClick={() => void connect("google")}
                      />
                    {:else}
                      <button
                        type="button"
                        class="pill-btn accent"
                        disabled={authBusy === "google"}
                        onclick={() => connect("google")}
                      >
                        Connect
                      </button>
                    {/if}
                  {/if}
                </div>
              </div>
            </section>
            {/if}

            {#if authError || loginError}
              <div class="banner error" role="alert">{authError || loginError}</div>
            {/if}

            {#if activeSubTab === "sync"}
            <section class="settings-group">
              <h3 class="group-title">Sync</h3>
              <div class="group">
                <div class="row">
                  <div class="body">
                    <span class="label" id="lbl-sync">Auto Sync</span>
                    <span class="hint">Auto-sync providers every 30 minutes</span>
                  </div>
                  {#if theme === "fluid"}
                    <FluidSwitch checked={autoSync} onChange={(next) => { autoSync = next; void save("autoSync", next); }} labelledBy="lbl-sync" />
                  {:else}
                    <button
                      type="button"
                      class="switch"
                      class:on={autoSync}
                      role="switch"
                      aria-checked={autoSync}
                      aria-labelledby="lbl-sync"
                      onclick={() => { autoSync = !autoSync; void save("autoSync", autoSync); }}
                    >
                      <span class="knob"></span>
                    </button>
                  {/if}
                </div>

                <div class="row">
                  <div class="body">
                    <span class="label" id="lbl-import">Import Playlists</span>
                    <span class="hint">Import provider playlists into library</span>
                  </div>
                  {#if theme === "fluid"}
                    <FluidSwitch checked={importPlaylists} onChange={(next) => { importPlaylists = next; void save("importPlaylists", next); }} labelledBy="lbl-import" />
                  {:else}
                    <button
                      type="button"
                      class="switch"
                      class:on={importPlaylists}
                      role="switch"
                      aria-checked={importPlaylists}
                      aria-labelledby="lbl-import"
                      onclick={() => { importPlaylists = !importPlaylists; void save("importPlaylists", importPlaylists); }}
                    >
                      <span class="knob"></span>
                    </button>
                  {/if}
                </div>

                <div class="row">
                  <div class="body">
                    <span class="label">Last Sync</span>
                    <span class="hint">
                      {lastSyncLabel ? formatTimestamp(lastSyncLabel) : "Never synced"}
                      {#if syncState && syncState.spotify_tracks + syncState.youtube_music_tracks + (syncState.apple_music_tracks ?? 0) > 0}
                        · {syncState.spotify_tracks + syncState.youtube_music_tracks + (syncState.apple_music_tracks ?? 0)} tracks
                      {/if}
                    </span>
                  </div>
                  {#if fluidTheme}
                    <FluidGlassActionButton
                      label="Sync Now"
                      pendingLabel="Syncing"
                      successLabel="Synced"
                      icon="sync"
                      size="lg"
                      material="clear"
                      resetAfter={2200}
                      className="settings-action-btn"
                      disabled={syncing}
                      onAction={() => runSync()}
                    />
                  {:else}
                    <button type="button" class="pill-btn accent" disabled={syncing} onclick={runSync}>
                      {syncing ? "Syncing…" : "Sync Now"}
                    </button>
                  {/if}
                </div>
              </div>
            </section>
            {#if syncMessage}
              <div class="banner" class:error={syncError} role={syncError ? "alert" : "status"}>{syncMessage}</div>
            {/if}
            {/if}
          {:else if activeTab === "storage"}
            {#if storageNote}
              <div class="banner" role="status">{storageNote}</div>
            {/if}

            {#if activeSubTab === "downloads"}
            <section class="settings-group">
              <h3 class="group-title">Offline Downloads</h3>
              <div class="group">
                <div class="storage-summary">
                  <div class="stat-card">
                    <span class="stat-icon" aria-hidden="true"><Icon name="download-done" size={18} /></span>
                    <div class="stat-copy">
                      <span class="stat-value">{downloadCount}</span>
                      <span class="stat-label">{downloadCount === 1 ? "Offline track" : "Offline tracks"}</span>
                    </div>
                  </div>
                  <div class="stat-card">
                    <span class="stat-icon" aria-hidden="true"><Icon name="hard-drive" size={18} /></span>
                    <div class="stat-copy">
                      <span class="stat-value">{formatBytes(downloadBytes)}</span>
                      <span class="stat-label">Offline storage</span>
                    </div>
                  </div>
                  <div class="stat-card">
                    <span class="stat-icon" aria-hidden="true"><Icon name="download" size={18} /></span>
                    <div class="stat-copy">
                      <span class="stat-value">{activeDownloads}</span>
                      <span class="stat-label">Active</span>
                    </div>
                  </div>
                </div>

                <div class="row">
                  <div class="body">
                    <span class="label">Download Quality</span>
                    <span class="hint">Quality for downloaded tracks</span>
                  </div>
                  {@render dropdown("downloadQuality", "Download quality", downloadQuality, qualityOptions, (value) => {
                    downloadQuality = value;
                    void save("downloadQuality", value);
                  })}
                </div>

                <div class="row">
                  <div class="body">
                    <span class="label" id="lbl-dl">Auto Download</span>
                    <span class="hint">Download tracks for offline listening</span>
                  </div>
                  {#if theme === "fluid"}
                    <FluidSwitch checked={autoDownload} onChange={(next) => { autoDownload = next; void save("autoDownload", next); }} labelledBy="lbl-dl" />
                  {:else}
                    <button
                      type="button"
                      class="switch"
                      class:on={autoDownload}
                      role="switch"
                      aria-checked={autoDownload}
                      aria-labelledby="lbl-dl"
                      onclick={() => { autoDownload = !autoDownload; void save("autoDownload", autoDownload); }}
                    >
                      <span class="knob"></span>
                    </button>
                  {/if}
                </div>

                {#if activeDownloadEntries.length > 0}
                  <div class="download-panel">
                    <div class="download-panel-head">
                      <span class="label">Active Downloads</span>
                      <span class="hint">{activeDownloadEntries.length} in progress</span>
                    </div>
                    <div class="download-list">
                      {#each activeDownloadEntries as entry (entry.track_id)}
                        {@const prog = displayProgress(entry, downloadState.progress[entry.track_id])}
                        <div class="download-item">
                          {#if entry.thumbnail}
                            <img class="download-art" src={entry.thumbnail} alt="" loading="lazy" />
                          {:else}
                            <span class="download-art placeholder" aria-hidden="true"><Icon name="music" size={16} /></span>
                          {/if}
                          <div class="download-copy">
                            <span class="download-title">{entry.title || "Track"}</span>
                            <span class="download-sub">{entry.artist || "Unknown artist"} · {Math.round(prog.percent)}%</span>
                            <div
                              class="download-bar"
                              role="progressbar"
                              aria-label="Download progress for {entry.title || "track"}"
                              aria-valuemin="0"
                              aria-valuemax="100"
                              aria-valuenow={Math.round(prog.percent)}
                            >
                              <span style="width:{Math.max(2, Math.min(100, prog.percent))}%"></span>
                            </div>
                          </div>
                          {#if fluidTheme}
                            <FluidGlassButton
                              label={cancellingId === entry.track_id ? "…" : "Cancel"}
                              material="clear"
                              size="sm"
                              className="settings-fluid-compact"
                              disabled={cancellingId === entry.track_id}
                              onClick={() => void cancelDownloadEntry(entry.track_id)}
                            />
                          {:else}
                            <button
                              type="button"
                              class="mini-btn"
                              disabled={cancellingId === entry.track_id}
                              onclick={() => cancelDownloadEntry(entry.track_id)}
                            >
                              {cancellingId === entry.track_id ? "…" : "Cancel"}
                            </button>
                          {/if}
                        </div>
                      {/each}
                    </div>
                  </div>
                {/if}

                <div class="row">
                  <div class="body">
                    <span class="label">Clear Downloads</span>
                    <span class="hint">Remove every offline track from this device</span>
                  </div>
                  {#if fluidTheme}
                    <FluidGlassButton
                      label="Clear Downloads"
                      material="clear"
                      size="sm"
                      tint={0.76}
                      disabled={clearingDownloads || (downloadCount === 0 && activeDownloads === 0)}
                      onClick={() => { confirmClearDownloads = true; }}
                    />
                  {:else}
                    <button
                      type="button"
                      class="pill-btn danger"
                      disabled={clearingDownloads || (downloadCount === 0 && activeDownloads === 0)}
                      onclick={() => { confirmClearDownloads = true; }}
                    >
                      Clear Downloads
                    </button>
                  {/if}
                </div>
              </div>
            </section>
            {:else if activeSubTab === "cache"}
            <section class="settings-group">
              <h3 class="group-title">Cache</h3>
              <div class="group">
                <div class="row">
                  <div class="body">
                    <span class="label">Cache Size</span>
                    <span class="hint">
                      {storage
                        ? `${storage.track_count} ${storage.track_count === 1 ? "track" : "tracks"} cached`
                        : "Offline cache storage"}
                    </span>
                  </div>
                  <span class="value-chip">{storage ? formatBytes(storage.bytes) : "—"}</span>
                  {#if fluidTheme}
                    <FluidGlassActionButton
                      label="Clear Cache"
                      pendingLabel="Clearing"
                      successLabel="Cleared"
                      size="lg"
                      material="clear"
                      resetAfter={2200}
                      className="settings-action-btn"
                      disabled={clearing}
                      onAction={() => clearCacheNow()}
                    />
                  {:else}
                    <button type="button" class="pill-btn" disabled={clearing} onclick={clearCacheNow}>
                      {clearing ? "Clearing…" : "Clear Cache"}
                    </button>
                  {/if}
                </div>

                <div class="row">
                  <div class="body">
                    <span class="label">Refresh Storage</span>
                    <span class="hint">Reload cache and offline download totals</span>
                  </div>
                  {#if fluidTheme}
                    <FluidGlassActionButton
                      label="Refresh"
                      pendingLabel="Refreshing"
                      successLabel="Refreshed"
                      size="lg"
                      material="clear"
                      resetAfter={2200}
                      className="settings-action-btn"
                      disabled={refreshingStorage}
                      onAction={() => refreshStorage()}
                    />
                  {:else}
                    <button
                      type="button"
                      class="pill-btn"
                      disabled={refreshingStorage}
                      onclick={refreshStorage}
                    >
                      {refreshingStorage ? "Refreshing…" : "Refresh"}
                    </button>
                  {/if}
                </div>
              </div>
            </section>
            {/if}

            {#if storageError}
              <div class="banner error" role="alert">{storageError}</div>
            {/if}
          {:else if activeTab === "logs"}
            <div class="logs-host" data-subtab={activeSubTab}>
              <LogsPanel />
            </div>
          {:else if activeTab === "about"}
            {#if activeSubTab === "about"}
            <section class="settings-group">
              <h3 class="group-title">About</h3>
              <div class="group">
                <div class="row">
                  <div class="body">
                    <span class="label">Version</span>
                    <span class="hint">Divine music player</span>
                  </div>
                  <span class="value-chip">v{appVersion}</span>
                </div>

                <div class="row reset-row">
                  <div class="body">
                    <span class="label">Reset Settings</span>
                    <span class="hint">Restore all settings to defaults</span>
                  </div>
                  {#if fluidTheme}
                    <FluidGlassActionButton
                      label="Reset All"
                      pendingLabel="Resetting"
                      successLabel="Reset"
                      errorLabel="Reset All"
                      icon="trash"
                      size="lg"
                      material="tinted"
                      resetAfter={2400}
                      resetKey={resetButtonKey}
                      className="settings-action-btn settings-reset-btn bg-rose-600 text-white"
                      disabled={resetting}
                      onAction={() => requestResetAll()}
                    />
                  {:else}
                    <button type="button" class="pill-btn danger" disabled={resetting} onclick={() => { confirmResetAll = true; }}>
                      {resetting ? "Resetting…" : "Reset All"}
                    </button>
                  {/if}
                </div>

                <div class="row reset-row">
                  <div class="body">
                    <span class="label">Reset App Data</span>
                    <span class="hint">Erase library, downloads, listening history, logins and settings, like a fresh install</span>
                  </div>
                  {#if fluidTheme}
                    <FluidGlassButton
                      label="Reset App Data"
                      icon="trash"
                      material="tinted"
                      size="sm"
                      className="settings-action-btn settings-reset-app-btn"
                      disabled={resettingApp}
                      onClick={() => { resetAppError = ""; confirmResetApp = 1; }}
                    />
                  {:else}
                    <button
                      type="button"
                      class="pill-btn danger"
                      disabled={resettingApp}
                      onclick={() => { resetAppError = ""; confirmResetApp = 1; }}
                    >
                      Reset App Data
                    </button>
                  {/if}
                </div>
              </div>
              {#if resetAppError}
                <div class="banner error" role="alert">{resetAppError}</div>
              {/if}
            </section>
            {:else if activeSubTab === "updates"}
            <section class="settings-group">
              <h3 class="group-title">Update checker</h3>
              <div class="group update-panel">
                <div class="update-head">
                  <span
                    class="update-icon"
                    class:spinning={checkingUpdate || updateBusy}
                    class:available={hasUpdate && !updateBusy && !checkingUpdate}
                    class:ready={!hasUpdate && !updateBusy && !checkingUpdate && updateState.lastCheckedAt > 0}
                    aria-hidden="true"
                  >
                    <Icon
                      name={!hasUpdate && !updateBusy && !checkingUpdate && updateState.lastCheckedAt > 0
                        ? "check"
                        : "sync"}
                      size={20}
                    />
                  </span>

                  <div class="update-copy">
                    <div class="update-title-row">
                      <span class="update-title">{updateTitle}</span>
                      {#if hasUpdate && targetVersion}
                        <span class="update-version-chip">v{targetVersion}</span>
                      {/if}
                    </div>
                    <span class="update-subtitle">{updateSubtitle}</span>
                  </div>

                  <div class="update-actions">
                    {#if fluidTheme}
                      {#if hasUpdate}
                        <FluidGlassActionButton
                          label={updatePrimaryLabel}
                          pendingLabel="Updating"
                          icon="download"
                          size="lg"
                          material="clear"
                          resetAfter={2200}
                          className="settings-action-btn"
                          disabled={updateBusy || checkingUpdate}
                          onAction={() => acceptUpdate()}
                        />
                        <FluidGlassActionButton
                          label="Check again"
                          pendingLabel="Checking"
                          successLabel="Checked"
                          icon="sync"
                          size="lg"
                          material="clear"
                          resetAfter={2200}
                          className="settings-action-btn"
                          disabled={updateBusy || checkingUpdate || !updaterAvailable}
                          onAction={() => checkForUpdates()}
                        />
                      {:else}
                        <FluidGlassActionButton
                          label={checkingUpdate ? "Checking…" : "Check for updates"}
                          pendingLabel="Checking"
                          successLabel="Checked"
                          icon="sync"
                          size="lg"
                          material="clear"
                          resetAfter={2200}
                          className="settings-action-btn"
                          disabled={checkingUpdate || updateBusy || !updaterAvailable}
                          onAction={() => checkForUpdates()}
                        />
                      {/if}
                    {:else}
                      {#if hasUpdate}
                        <button
                          class="update-btn accent"
                          type="button"
                          disabled={updateBusy || checkingUpdate}
                          onclick={() => void acceptUpdate()}
                        >
                          {updatePrimaryLabel}
                        </button>
                        <button
                          class="update-btn"
                          type="button"
                          disabled={updateBusy || checkingUpdate || !updaterAvailable}
                          onclick={() => void checkForUpdates()}
                        >
                          Check again
                        </button>
                      {:else}
                        <button
                          class="update-btn"
                          type="button"
                          disabled={checkingUpdate || updateBusy || !updaterAvailable}
                          onclick={() => void checkForUpdates()}
                        >
                          {checkingUpdate ? "Checking…" : "Check for updates"}
                        </button>
                      {/if}
                    {/if}
                  </div>
                </div>

                {#if hasUpdate && updateInfo}
                  <div class="update-versions">
                    <div class="update-ver">
                      <span class="update-ver-label">Installed</span>
                      <span class="update-ver-value">v{updateDisplayVersion || "—"}</span>
                    </div>
                    <span class="update-arrow" aria-hidden="true"><Icon name="chevron-right" size={16} /></span>
                    <div class="update-ver next">
                      <span class="update-ver-label">Available</span>
                      <span class="update-ver-value">v{targetVersion}</span>
                    </div>
                    {#if updateSizeLabel}
                      <span class="update-size">{updateSizeLabel}</span>
                    {/if}
                  </div>
                {/if}

                {#if updateState.phase === "downloading" || updateState.phase === "installing"}
                  <div class="update-progress">
                    <div class="update-progress-head">
                      <span>{updateState.phase === "downloading" ? "Download progress" : "Install progress"}</span>
                      <span class="update-progress-value">
                        {#if updateState.phase === "downloading"}
                          {#if updateState.total > 0}
                            {formatUpdateSize(updateState.downloaded) || "0 B"} / {formatUpdateSize(updateState.total)}
                          {:else if updateState.downloaded > 0}
                            {formatUpdateSize(updateState.downloaded)}
                          {/if}
                          · {Math.round(updatePercent)}%
                        {:else}
                          Installing…
                        {/if}
                      </span>
                    </div>
                    <div
                      class="update-progress-track"
                      class:indeterminate={updateState.phase === "downloading" && updateState.total <= 0 && updatePercent <= 0}
                      role="progressbar"
                      aria-label={updateState.phase === "downloading" ? "Update download progress" : "Update install progress"}
                      aria-valuemin="0"
                      aria-valuemax="100"
                      aria-valuenow={updateState.phase === "installing" ? 100 : Math.round(updatePercent)}
                    >
                      <span style={`width:${updateState.phase === "installing" ? 100 : updatePercent}%`}></span>
                    </div>
                  </div>
                {/if}

                {#if updateNotes || updateInfo?.title}
                  <div class="update-notes">
                    <span class="update-notes-label">What's new{targetVersion ? ` in v${targetVersion}` : ""}</span>
                    <p class="update-notes-body">{updateNotes || updateInfo?.title}</p>
                  </div>
                {/if}

                {#if updateState.error}
                  <div class="update-alert" role="alert">
                    <span class="update-alert-mark" aria-hidden="true">!</span>
                    <span>{updateState.error}</span>
                  </div>
                {:else if updateState.checkError}
                  <div class="update-alert" role="alert">
                    <span class="update-alert-mark" aria-hidden="true">!</span>
                    <span>{updateState.checkError}</span>
                  </div>
                {/if}
              </div>
            </section>
            {/if}
          {/if}
          <div class="parity-host" hidden={!isParityTab} aria-hidden={!isParityTab}>
            <ParitySettings tab={isParityTab ? activeTab : ""} subTab={isParityTab ? activeSubTab : ""} />
          </div>
          </div>
        </div>
    </div>
  </div>
  {#if spotifyImportOpen}
    <div
      class="spotify-import-backdrop"
      role="presentation"
      onclick={(e) => { if (e.target === e.currentTarget) closeSpotifyImport(); }}
    >
      <div class="spotify-import-sheet" role="dialog" aria-modal="true" aria-label="Choose Spotify playlists to import">
        <div class="si-head">
          <span class="si-icon" aria-hidden="true"><Icon name="spotify" size={22} /></span>
          <div class="si-head-copy">
            <span class="si-eyebrow">Spotify connected</span>
            <h2>Choose playlists to import</h2>
            <span class="si-sub">
              {spotifyAccountName ? spotifyAccountName + " · " : ""}Pick what lands in your Divine library.
            </span>
          </div>
          {#if fluidTheme}
            <FluidGlassButton
              label=""
              icon="close"
              iconPosition="start"
              material="clear"
              size="sm"
              className="settings-fluid-icon si-fluid-close"
              disabled={spotifyImportRunning}
              ariaLabel="Close"
              onClick={closeSpotifyImport}
            />
          {:else}
            <button type="button" class="si-close" aria-label="Close" disabled={spotifyImportRunning} onclick={closeSpotifyImport}>
              <Icon name="close" size={18} />
            </button>
          {/if}
        </div>

        {#if spotifyImportRunning || (spotifyImportFinished && spotifyImportTotal > 0)}
          <div class="si-progress">
            <div class="si-progress-head">
              <span class="si-progress-label">
                {spotifyImportRunning
                  ? spotifyImportActive
                    ? `Importing ${spotifyImportActive.name}`
                    : "Importing playlists"
                  : "Import complete"}
              </span>
              <span class="si-progress-count">{spotifyImportCompleted}/{spotifyImportTotal}</span>
            </div>
            <div class="si-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow={spotifyImportPercent}>
              <span class="si-bar-fill" style="width:{spotifyImportPercent}%"></span>
            </div>
          </div>
        {/if}

        {#if spotifyImportLoading}
          <div class="si-loading" aria-live="polite">
            {#each Array(5) as _, i}
              <div class="si-skeleton" style="animation-delay:{i * 60}ms">
                <span class="si-sk-check"></span>
                <span class="si-sk-copy"><i></i><b></b></span>
              </div>
            {/each}
          </div>
        {:else if spotifyImportError}
          <div class="si-state">
            <span>{spotifyImportError}</span>
            {#if fluidTheme}
              <FluidGlassButton label="Try again" material="clear" size="sm" className="settings-fluid-btn" onClick={() => void loadSpotifyPlaylists()} />
            {:else}
              <button type="button" class="pill-btn accent" onclick={() => loadSpotifyPlaylists()}>Try again</button>
            {/if}
          </div>
        {:else if spotifyImportItems.length === 0}
          <div class="si-state">
            <span>No playlists found on this Spotify account.</span>
            {#if fluidTheme}
              <FluidGlassButton label="Refresh" icon="sync" iconPosition="start" material="clear" size="sm" className="settings-fluid-btn" onClick={() => void loadSpotifyPlaylists()} />
            {:else}
              <button type="button" class="pill-btn accent" onclick={() => loadSpotifyPlaylists()}>Refresh</button>
            {/if}
          </div>
        {:else}
          <div class="si-toolbar">
            {#if fluidTheme}
              <FluidGlassButton
                label={spotifySelected.length === spotifyImportItems.length ? "Deselect all" : "Select all"}
                material="clear"
                size="sm"
                className="settings-fluid-btn"
                disabled={spotifyImportRunning}
                onClick={toggleAllSpotifyPlaylists}
              />
            {:else}
              <button type="button" class="si-select-all" onclick={toggleAllSpotifyPlaylists} disabled={spotifyImportRunning}>
                {spotifySelected.length === spotifyImportItems.length ? "Deselect all" : "Select all"}
              </button>
            {/if}
            <span class="si-selected-count">{spotifySelected.length} selected</span>
          </div>
          <div class="si-list">
            {#if fluidTheme}
              {#each spotifyImportItems as item (item.id)}
                {@const selected = spotifySelected.includes(item.id)}
                {@const statusIcon = item.status === "importing" ? "sync" : item.status === "done" ? "check" : item.status === "error" ? "close" : selected ? "check" : undefined}
                <FluidGlassButton
                  label={item.name}
                  subtitle={item.status === "error"
                    ? item.error || "Could not import this playlist."
                    : `${item.track_count} ${item.track_count === 1 ? "track" : "tracks"}`}
                  badge={item.status === "done" ? "Imported" : item.status === "error" ? "Failed" : item.status === "importing" ? "Importing" : undefined}
                  icon={statusIcon}
                  iconPosition="start"
                  material={selected ? "tinted" : "clear"}
                  size="md"
                  className={`si-item si-fluid-item${selected ? " selected" : ""}${item.status ? ` ${item.status}` : ""}`}
                  ariaPressed={selected}
                  disabled={spotifyImportRunning}
                  onClick={() => toggleSpotifyPlaylist(item.id)}
                />
              {/each}
            {:else}
              {#each spotifyImportItems as item, i (item.id)}
                <button
                  type="button"
                  class="si-item"
                  class:selected={spotifySelected.includes(item.id)}
                  class:done={item.status === "done"}
                  class:failed={item.status === "error"}
                  aria-pressed={spotifySelected.includes(item.id)}
                  disabled={spotifyImportRunning}
                  onclick={() => toggleSpotifyPlaylist(item.id)}
                  style="--i:{Math.min(i, 12)}"
                >
                  <span class="si-check" aria-hidden="true">
                    {#if item.status === "importing"}
                      <span class="si-spinner"></span>
                    {:else if item.status === "done"}
                      <Icon name="checkmark" size={14} strokeWidth={2.6} />
                    {:else if item.status === "error"}
                      <Icon name="close" size={13} strokeWidth={2.6} />
                    {:else if spotifySelected.includes(item.id)}
                      <Icon name="check" size={14} strokeWidth={2.6} />
                    {/if}
                  </span>
                  <span class="si-item-copy">
                    <span class="si-item-name">{item.name}</span>
                    <span class="si-item-sub">
                      {item.status === "error"
                        ? item.error || "Could not import this playlist."
                        : `${item.track_count} ${item.track_count === 1 ? "track" : "tracks"}`}
                    </span>
                  </span>
                  {#if item.status === "done"}
                    <span class="si-badge done">Imported</span>
                  {:else if item.status === "error"}
                    <span class="si-badge failed">Failed</span>
                  {:else if item.status === "importing"}
                    <span class="si-badge">Importing</span>
                  {/if}
                </button>
              {/each}
            {/if}
          </div>
        {/if}

        <div class="si-footer">
          {#if spotifyImportFinished}
            <span class="si-footer-note">
              {spotifyImportCompleted} of {spotifyImportTotal} playlists imported.
            </span>
            {#if fluidTheme}
              <FluidGlassButton label="Done" material="clear" size="sm" className="settings-fluid-btn" onClick={closeSpotifyImport} />
            {:else}
              <button type="button" class="pill-btn accent" onclick={closeSpotifyImport}>Done</button>
            {/if}
          {:else}
            {#if fluidTheme}
              <FluidGlassButton
                label="Skip"
                material="clear"
                size="sm"
                className="settings-fluid-btn"
                disabled={spotifyImportRunning}
                onClick={closeSpotifyImport}
              />
              <FluidGlassActionButton
                label={spotifyImportRunning
                  ? `Importing ${spotifyImportCompleted}/${spotifyImportTotal}…`
                  : spotifySelected.length > 0
                    ? `Import ${spotifySelected.length} ${spotifySelected.length === 1 ? "playlist" : "playlists"}`
                    : "Import playlists"}
                pendingLabel="Importing"
                icon="upload"
                size="lg"
                material="clear"
                resetAfter={2400}
                className="settings-action-btn"
                disabled={spotifyImportLoading || spotifyImportRunning || spotifySelected.length === 0}
                onAction={() => runSpotifyImport()}
              />
            {:else}
              <button type="button" class="pill-btn" disabled={spotifyImportRunning} onclick={closeSpotifyImport}>Skip</button>
              <button
                type="button"
                class="pill-btn accent"
                disabled={spotifyImportLoading || spotifyImportRunning || spotifySelected.length === 0}
                onclick={runSpotifyImport}
              >
                {spotifyImportRunning
                  ? `Importing ${spotifyImportCompleted}/${spotifyImportTotal}…`
                  : spotifySelected.length > 0
                    ? `Import ${spotifySelected.length} ${spotifySelected.length === 1 ? "playlist" : "playlists"}`
                    : "Import playlists"}
              </button>
            {/if}
          {/if}
        </div>
      </div>
    </div>
  {/if}

  {#if dropdownState.current}
    {@const menu = dropdownState.current}
    <button
      type="button"
      class="dropdown-scrim"
      tabindex="-1"
      aria-label="Close menu"
      onclick={() => closeDropdown()}
    ></button>
    <div
      class="dropdown-panel"
      role="listbox"
      aria-label={menu.label}
      data-tv-modal
      style="top: {menu.top}px; left: {menu.left}px; width: {menu.width}px;"
    >
      {#each menu.options as option (option.value)}
        <button
          type="button"
          class="dropdown-option"
          class:active={menu.current === option.value}
          role="option"
          aria-selected={menu.current === option.value}
          onclick={() => {
            const pick = menu.onPick;
            const value = option.value;
            closeDropdown();
            pick(value);
          }}
        >
          <span class="dropdown-option-label">
            {#if option.swatch}
              <span class="palette-swatch" style="background:{option.swatch}"></span>
            {/if}
            <span>{option.label}</span>
          </span>
          {#if menu.current === option.value}
            <Icon name="check" size={14} strokeWidth={2.6} />
          {/if}
        </button>
      {/each}
    </div>
  {/if}

  {#if fluidTheme}
    <FluidGlassDialog
      open={confirmClearDownloads}
      title="Clear downloads?"
      description="Every offline track will be removed from this device. This cannot be undone."
      confirmLabel={clearingDownloads ? "Clearing…" : "Clear downloads"}
      cancelLabel="Keep"
      destructive
      onResult={(confirmed) => {
        confirmClearDownloads = false;
        if (confirmed) void clearDownloadsNow();
      }}
    />
    <FluidGlassDialog
      open={confirmResetAll}
      title="Reset all settings?"
      description="Every preference returns to its default. Your library, logins and downloads stay as they are."
      confirmLabel={resetting ? "Resetting…" : "Reset All"}
      cancelLabel="Cancel"
      destructive
      onResult={(confirmed) => {
        settleResetAll(confirmed);
      }}
    />
  {/if}

  <FluidGlassDialog
    open={confirmResetApp === 1}
    title="Reset all app data?"
    description="This wipes your library, playlists, downloads, listening history, saved logins and every setting. Divine will look and behave like a brand-new install."
    confirmLabel="I understand, continue"
    cancelLabel="Cancel"
    destructive
    onResult={(confirmed) => {
      if (resettingApp) return;
      confirmResetApp = confirmed ? 2 : 0;
    }}
  />
  <FluidGlassDialog
    open={confirmResetApp === 2}
    title="Are you really sure?"
    description="Everything on this device will be permanently erased, including logins you may not be able to recover. There is no undo. Are you absolutely sure you want to erase it all?"
    confirmLabel={resettingApp ? "Erasing…" : "Yes, erase everything"}
    cancelLabel="No, go back"
    destructive
    onResult={(confirmed) => {
      if (resettingApp) return;
      if (!confirmed) {
        confirmResetApp = 0;
        return;
      }
      void resetAppDataNow();
    }}
  />
</div>

<style>
  .settings-view {
    --card-shadow:
      inset 0 1px 0 var(--chrome-fill),
      0 0 0 1px rgba(0, 0, 0, 0.55),
      0 14px 28px -20px rgba(0, 0, 0, 0.9);
    --raise-shadow:
      inset 0 1px 0 var(--chrome-fill-strong),
      0 0 0 1px rgba(0, 0, 0, 0.5),
      0 6px 14px -8px rgba(0, 0, 0, 0.85);
    padding:
      calc(18px + env(safe-area-inset-top, 0px))
      calc(16px + env(safe-area-inset-right, 0px))
      calc(220px + env(safe-area-inset-bottom, 0px))
      calc(16px + env(safe-area-inset-left, 0px));
    max-width: 820px;
    margin: 0 auto;
    color: var(--text, #f2f2ee);
    min-width: 0;
    overflow-x: clip;
  }

  .settings-view.reduced *,
  .settings-view.reduced *::before,
  .settings-view.reduced *::after {
    animation-duration: 0.001ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.001ms !important;
    scroll-behavior: auto !important;
  }

  .settings-frame {
    display: flex;
    flex-direction: column;
    gap: 16px;
    min-width: 0;
  }

  .settings-header {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: 14px 16px;
    padding: 4px 2px 2px;
    min-width: 0;
  }

  .header-copy {
    display: flex;
    flex: 1 1 280px;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
  }

  .settings-search {
    position: relative;
    z-index: 30;
    flex: 1 1 100%;
    width: 100%;
    max-width: 100%;
    min-width: 0;
  }

  .settings-search :global(.divine-glass-search),
  .settings-search :global(.divine-glass-search > *) {
    width: 100%;
    max-width: 100%;
  }

  .settings-search :global(input:focus),
  .settings-search :global(input:focus-visible),
  .settings-search :global([data-glass-host]:focus-visible) {
    outline: none !important;
    box-shadow: none !important;
  }

  .settings-quick {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    padding: 2px 2px 3px;
    overflow-x: auto;
    overflow-y: hidden;
    scrollbar-width: none;
    -webkit-overflow-scrolling: touch;
    animation: rise 300ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
  }

  .settings-quick::-webkit-scrollbar {
    display: none;
  }

  .quick-label {
    flex: none;
    padding: 0 4px 0 2px;
    font-size: 10px;
    font-weight: 800;
    letter-spacing: 1.4px;
    text-transform: uppercase;
    color: var(--text-2, #8c8c87);
  }

  .quick-chip {
    flex: none;
    display: inline-flex;
    align-items: center;
    gap: 7px;
    min-height: 36px;
    padding: 0 13px 0 6px;
    border: 1px solid var(--chrome-fill);
    border-radius: 999px;
    background: var(--surface, #1a1a1a);
    box-shadow: var(--shadow-up);
    color: var(--text, #f2f2ee);
    font: inherit;
    font-size: 12.5px;
    font-weight: 750;
    white-space: nowrap;
    cursor: pointer;
    transition:
      background-color 180ms ease,
      color 180ms ease,
      border-color 180ms ease,
      transform 120ms cubic-bezier(0.2, 0, 0, 1);
  }

  .quick-chip:active {
    transform: scale(0.96);
  }

  .quick-icon {
    width: 24px;
    height: 24px;
    flex: 0 0 24px;
    display: grid;
    place-items: center;
    border-radius: 50%;
    background: var(--chrome-fill);
    color: var(--text-2, #8c8c87);
    transition:
      background-color 180ms ease,
      color 180ms ease;
  }

  .quick-chip.active {
    border-color: rgba(255, 69, 58, 0.32);
    color: var(--accent-red, #ff453a);
  }

  .quick-chip.active .quick-icon {
    background: rgba(255, 69, 58, 0.14);
    color: var(--accent-red, #ff453a);
  }

  @media (hover: hover) and (pointer: fine) {
    .quick-chip:hover {
      background: var(--chrome-hover, #262626);
    }
    .quick-chip:hover .quick-icon {
      color: var(--text, #f2f2ee);
    }
  }

  .header-eyebrow {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    font-size: 10.5px;
    font-weight: 800;
    letter-spacing: 1.7px;
    text-transform: uppercase;
    color: var(--text-2, #8c8c87);
  }

  .header-eyebrow::before {
    content: "";
    width: 6px;
    height: 6px;
    flex: 0 0 6px;
    border-radius: 50%;
    background: var(--accent-red, #ff453a);
    box-shadow: 0 0 10px rgba(255, 69, 58, 0.7);
  }

  .settings-header h1 {
    margin: 0;
    font-size: 34px;
    font-weight: 800;
    line-height: 1.05;
    letter-spacing: -0.028em;
  }

  .settings-header p {
    margin: 4px 0 0;
    font-size: 13.5px;
    line-height: 1.4;
    color: var(--text-2, #8c8c87);
    max-width: 60ch;
  }

  .settings-rail {
    display: contents;
  }

  .rail-hero {
    display: none;
  }

  .settings-tabs {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 6px;
    border-radius: 999px;
    background: var(--surface, #1a1a1a);
    border: 1px solid var(--chrome-fill);
    box-shadow: var(--shadow-up);
    overflow-x: auto;
    overflow-y: hidden;
    scrollbar-width: none;
    -webkit-overflow-scrolling: touch;
    animation: rise 320ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
  }

  .settings-tabs::-webkit-scrollbar {
    display: none;
  }

  .settings-tab {
    flex: 1 0 auto;
    min-height: 42px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    padding: 0 14px;
    border: none;
    border-radius: 999px;
    background: transparent;
    color: var(--text-2, #8c8c87);
    font: inherit;
    font-size: 13px;
    font-weight: 750;
    white-space: nowrap;
    cursor: pointer;
    transition:
      background-color 200ms ease,
      color 200ms ease,
      box-shadow 200ms ease,
      transform 120ms cubic-bezier(0.2, 0, 0, 1);
  }

  .settings-tab:active {
    transform: scale(0.96);
  }

  .tab-icon {
    width: 26px;
    height: 26px;
    flex: 0 0 26px;
    display: grid;
    place-items: center;
    border-radius: 50%;
    background: var(--chrome-fill);
    color: var(--text-2, #8c8c87);
    transition:
      background-color 200ms ease,
      color 200ms ease;
  }

  .tab-copy {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 1px;
    min-width: 0;
    text-align: left;
  }

  .tab-label {
    line-height: 1.1;
  }

  .tab-desc {
    display: none;
    font-size: 11px;
    font-weight: 600;
    line-height: 1.25;
    color: var(--text-2, #8c8c87);
    white-space: normal;
  }

  .settings-tab.active {
    background: var(--accent, #f2f2ee);
    color: var(--on-accent, #0a0a0a);
    box-shadow:
      inset 0 1px 0 var(--chrome-border-strong),
      0 2px 4px rgba(0, 0, 0, 0.4);
  }

  .settings-tab.active .tab-icon {
    background: var(--on-accent-fill);
    color: var(--on-accent, #0a0a0a);
  }

  .settings-tab.active .tab-desc {
    color: var(--on-accent-soft);
  }

  @media (hover: hover) and (pointer: fine) {
    .settings-tab:not(.active):hover {
      color: var(--text, #f2f2ee);
      background: var(--chrome-fill);
    }
    .settings-tab:not(.active):hover .tab-icon {
      color: var(--text, #f2f2ee);
      background: var(--chrome-fill-strong);
    }
  }

  .settings-body {
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-width: 0;
  }

  .settings-panel {
    display: flex;
    flex-direction: column;
    gap: 14px;
    min-width: 0;
    animation: panel-in 260ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
    outline: none;
  }

  .settings-panel:focus-visible {
    outline: 2px solid var(--chrome-border-strong);
    outline-offset: 8px;
    border-radius: 24px;
  }

  .sub-tabs-wrap {
    min-width: 0;
    max-width: 100%;
  }

  .sub-panel {
    position: relative;
  }

  .sub-panel.just-jumped::before {
    content: "";
    position: absolute;
    inset: -12px;
    border-radius: 24px;
    border: 1px solid rgba(255, 69, 58, 0.5);
    box-shadow:
      0 0 0 1px rgba(255, 69, 58, 0.16),
      0 0 30px rgba(255, 69, 58, 0.16);
    pointer-events: none;
    animation: jump-glow 1.5s ease-out forwards;
  }

  @keyframes jump-glow {
    0% {
      opacity: 0;
    }
    16% {
      opacity: 1;
    }
    100% {
      opacity: 0;
    }
  }

  .sub-tabs {
    display: flex;
    align-items: center;
    gap: 4px;
    width: fit-content;
    max-width: 100%;
    padding: 4px;
    border-radius: 999px;
    background: var(--surface, #1a1a1a);
    border: 1px solid var(--chrome-fill);
    box-shadow: var(--shadow-up);
    overflow-x: auto;
    overflow-y: hidden;
    scrollbar-width: none;
    -webkit-overflow-scrolling: touch;
    overscroll-behavior-x: contain;
  }

  .sub-tabs::-webkit-scrollbar {
    display: none;
  }

  .sub-tab {
    flex: 0 0 auto;
    min-height: 40px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 0 16px;
    border: none;
    border-radius: 999px;
    background: transparent;
    color: var(--text-2, #8c8c87);
    font: inherit;
    font-size: 12.5px;
    font-weight: 750;
    line-height: 1.1;
    white-space: nowrap;
    cursor: pointer;
    scroll-snap-align: start;
    transition:
      background-color 180ms ease,
      color 180ms ease,
      box-shadow 180ms ease,
      transform 120ms cubic-bezier(0.2, 0, 0, 1);
  }

  .sub-tab:active {
    transform: scale(0.95);
  }

  .sub-tab.active {
    background: rgba(255, 69, 58, 0.16);
    color: var(--text, #f2f2ee);
    box-shadow:
      inset 0 1px 0 var(--chrome-fill-strong),
      inset 0 0 0 1px rgba(255, 69, 58, 0.32);
  }

  @media (hover: hover) and (pointer: fine) {
    .sub-tab:not(.active):hover {
      color: var(--text, #f2f2ee);
      background: var(--chrome-fill);
    }
  }

  .sub-panel {
    display: flex;
    flex-direction: column;
    gap: 16px;
    min-width: 0;
    outline: none;
  }

  .sub-panel:focus-visible {
    outline: 2px solid var(--chrome-border-strong);
    outline-offset: 6px;
    border-radius: 20px;
  }

  .parity-host {
    min-width: 0;
  }

  .parity-host[hidden] {
    display: none;
  }

  .logs-host {
    min-width: 0;
  }

  .logs-host[data-subtab="diagnostics"] :global(.logs-view) > :global(.logs-section:nth-child(2)),
  .logs-host[data-subtab="logs"] :global(.logs-view) > :global(.logs-section:nth-child(1)) {
    display: none;
  }

  @keyframes panel-in {
    from {
      opacity: 0;
      transform: translateY(10px) scale(0.995);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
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

  @keyframes dropdown-in {
    from {
      opacity: 0;
      transform: translateY(-6px) scale(0.97);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }

  @media (min-width: 720px) {
    .settings-view {
      padding:
        calc(24px + env(safe-area-inset-top, 0px))
        calc(28px + env(safe-area-inset-right, 0px))
        calc(220px + env(safe-area-inset-bottom, 0px))
        calc(28px + env(safe-area-inset-left, 0px));
    }
    .settings-header h1 {
      font-size: 38px;
    }
    .settings-search {
      flex: 0 1 360px;
      width: 360px;
      max-width: 360px;
    }
    .settings-tab {
      padding: 0 16px;
    }
  }

  /* Wide / landscape: left rail + right content */
  @media (orientation: landscape) and (min-width: 1000px) {
    .settings-view {
      max-width: 1440px;
      padding:
        calc(24px + env(safe-area-inset-top, 0px))
        calc(clamp(24px, 2.5vw, 40px) + env(safe-area-inset-right, 0px))
        calc(112px + env(safe-area-inset-bottom, 0px))
        calc(clamp(24px, 2.5vw, 40px) + env(safe-area-inset-left, 0px));
    }

    .settings-frame {
      display: grid;
      grid-template-columns: 286px minmax(0, 1fr);
      grid-template-rows: max-content max-content 1fr;
      grid-template-areas:
        "rail header"
        "rail quick"
        "rail body";
      column-gap: 28px;
      row-gap: 14px;
      align-items: start;
      align-content: start;
    }

    .settings-rail {
      grid-area: rail;
      display: flex;
      flex-direction: column;
      gap: 14px;
      min-width: 0;
      max-height: calc(100vh - 40px);
      position: sticky;
      top: 20px;
    }

    .settings-header {
      grid-area: header;
      padding: 10px 2px 0;
      min-height: 88px;
      align-items: flex-start;
    }

    .settings-header h1 {
      font-size: 40px;
      letter-spacing: -0.03em;
    }

    .settings-header p {
      font-size: 14px;
      margin-top: 6px;
      max-width: 64ch;
    }

    .settings-quick {
      grid-area: quick;
      padding-top: 0;
    }

    .rail-hero {
      display: flex;
      flex-direction: column;
      gap: 12px;
      padding: 16px;
      border-radius: 24px;
      background:
        radial-gradient(120% 90% at 0% 0%, rgba(255, 69, 58, 0.13), transparent 58%),
        linear-gradient(180deg, var(--chrome-fill-soft), var(--chrome-fill-soft) 46%),
        var(--surface, #1a1a1a);
      border: 1px solid var(--chrome-fill);
      box-shadow: var(--card-shadow);
    }

    .hero-top {
      display: flex;
      align-items: center;
      gap: 11px;
      min-width: 0;
    }

    .hero-mark {
      width: 60px;
      height: 60px;
      flex: 0 0 60px;
      display: grid;
      place-items: center;
      border-radius: 17px;
      background: radial-gradient(circle at 50% 58%, rgba(255, 69, 58, 0.2), transparent 72%);
      box-shadow: inset 0 0 0 1px var(--chrome-fill);
    }

    .hero-mascot {
      width: 100%;
      height: 100%;
      display: block;
      object-fit: contain;
      filter: drop-shadow(0 5px 12px rgba(255, 69, 58, 0.3));
      user-select: none;
      -webkit-user-drag: none;
    }

    .hero-title {
      display: flex;
      flex-direction: column;
      gap: 3px;
      min-width: 0;
    }

    .hero-name {
      font-size: 19px;
      font-weight: 800;
      letter-spacing: -0.02em;
      line-height: 1.05;
    }

    .hero-version {
      align-self: flex-start;
      padding: 2px 8px;
      border-radius: 999px;
      background: var(--chrome-fill);
      font-size: 10.5px;
      font-weight: 800;
      line-height: 1.4;
      color: var(--text-2, #8c8c87);
      font-variant-numeric: tabular-nums;
    }

    .hero-tagline {
      margin: 0;
      font-size: 12.5px;
      line-height: 1.4;
      color: var(--text-2, #8c8c87);
    }

    .hero-chips {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }

    .hero-chip {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 5px 10px;
      border-radius: 999px;
      background: var(--recessed, #030303);
      border: 1px solid var(--chrome-fill-soft);
      box-shadow: var(--shadow-dn);
      color: var(--text-2, #8c8c87);
      font-family: inherit;
      cursor: pointer;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.01em;
      line-height: 1.2;
    }

    .hero-chip.on {
      color: var(--text, #f2f2ee);
      border-color: var(--chrome-fill-strong);
    }

    .hero-account {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-top: 2px;
      padding-top: 12px;
      border-top: 1px solid var(--chrome-fill);
      min-width: 0;
    }

    .hero-avatar {
      width: 28px;
      height: 28px;
      flex: 0 0 28px;
      display: grid;
      place-items: center;
      border-radius: 50%;
      background: var(--chrome-fill);
      box-shadow: inset 0 0 0 1px var(--chrome-fill);
      color: var(--text-2, #8c8c87);
    }

    .hero-account-name {
      flex: 1;
      min-width: 0;
      font-size: 12.5px;
      font-weight: 700;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .hero-account-count {
      flex: 0 0 auto;
      padding: 2px 8px;
      border-radius: 999px;
      background: var(--chrome-fill);
      font-size: 10.5px;
      font-weight: 800;
      line-height: 1.4;
      color: var(--text-2, #8c8c87);
      font-variant-numeric: tabular-nums;
    }

    .settings-tabs {
      flex: 1 1 auto;
      min-height: 0;
      flex-direction: column;
      align-items: stretch;
      gap: 2px;
      padding: 8px;
      border-radius: 26px;
      overflow-x: hidden;
      overflow-y: auto;
      animation: none;
      scrollbar-width: none;
    }

    .settings-tabs::-webkit-scrollbar {
      display: none;
    }

    .settings-tab {
      flex: 0 0 auto;
      width: 100%;
      min-height: 48px;
      justify-content: flex-start;
      gap: 10px;
      padding: 5px 10px;
      border-radius: 16px;
      text-align: left;
      white-space: normal;
    }

    .tab-icon {
      width: 32px;
      height: 32px;
      flex: 0 0 32px;
      border-radius: 11px;
    }

    .tab-copy {
      flex: 1;
      gap: 2px;
    }

    .tab-label {
      font-size: 13.5px;
    }

    .tab-desc {
      display: -webkit-box;
      -webkit-line-clamp: 1;
      -webkit-box-orient: vertical;
      overflow: hidden;
      font-size: 10.5px;
      line-height: 1.28;
    }

    .settings-body {
      grid-area: body;
      padding-top: 6px;
      gap: 14px;
      min-width: 0;
    }

    .settings-panel {
      display: flex;
      flex-direction: column;
      gap: 14px;
      align-items: stretch;
    }

    .sub-tabs {
      flex-wrap: wrap;
      width: 100%;
      padding: 5px;
      border-radius: 18px;
      overflow: visible;
    }

    .sub-tab {
      padding: 0 18px;
    }

    .sub-panel {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 340px), 1fr));
      column-gap: 22px;
      row-gap: 26px;
      align-items: start;
    }

    .sub-panel > .settings-group {
      min-width: 0;
    }

    .sub-panel > .parity-host {
      grid-column: 1 / -1;
      min-width: 0;
    }

    .sub-panel > .banner {
      grid-column: 1 / -1;
      margin-bottom: 0;
    }

    .settings-panel.single-group {
      max-width: 880px;
    }

    .settings-panel.single-group .sub-panel {
      grid-template-columns: minmax(0, 1fr);
    }

    .settings-group .group-title {
      margin: 2px 8px 0;
    }

    .settings-group .group {
      margin-bottom: 0;
    }
  }

  .banner {
    padding: 11px 14px;
    border-radius: 14px;
    border: 1px solid var(--chrome-fill);
    background: var(--surface, #1a1a1a);
    box-shadow: var(--raise-shadow);
    color: var(--text, #f2f2ee);
    font-size: 13.5px;
    line-height: 1.4;
    animation: rise 220ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
  }

  .banner.error {
    color: var(--accent-red, #ff453a);
    border-color: rgba(255, 69, 58, 0.22);
    background: rgba(255, 69, 58, 0.08);
    box-shadow: none;
  }

  .settings-group {
    display: flex;
    flex-direction: column;
    gap: 9px;
    min-width: 0;
  }

  .group-title {
    display: flex;
    align-items: center;
    gap: 7px;
    margin: 2px 8px 0;
    font-size: 11px;
    font-weight: 800;
    letter-spacing: 1.5px;
    text-transform: uppercase;
    color: var(--text-2, #8c8c87);
  }

  .group-title::before {
    content: "";
    width: 5px;
    height: 5px;
    flex: 0 0 5px;
    border-radius: 50%;
    background: var(--accent-red, #ff453a);
    box-shadow: 0 0 8px rgba(255, 69, 58, 0.55);
  }

  .group {
    padding: 6px;
    border-radius: 22px;
    background:
      linear-gradient(180deg, var(--chrome-fill-soft), var(--chrome-fill-soft) 46%),
      var(--surface, #1a1a1a);
    border: 1px solid var(--chrome-fill);
    box-shadow: var(--card-shadow);
    margin-bottom: 0;
    min-width: 0;
  }

  .row {
    position: relative;
    display: flex;
    align-items: center;
    gap: 12px 14px;
    min-height: 62px;
    padding: 12px 14px;
    flex-wrap: wrap;
    min-width: 0;
    border-radius: 16px;
    transition: background-color 160ms ease;
  }

  .row + .row,
  .storage-summary + .row {
    box-shadow: inset 0 1px 0 0 var(--chrome-fill);
  }

  .slider-row {
    flex-direction: column;
    align-items: stretch;
    gap: 2px;
    padding-bottom: 15px;
  }

  .body {
    flex: 1 1 160px;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .body.row {
    flex: 0 0 auto;
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
    gap: 8px 10px;
    flex-wrap: wrap;
    width: 100%;
    padding: 0;
    min-height: 0;
    border-radius: 0;
  }

  .body.row > div:not(.slider-meta) {
    flex: 1 1 110px;
    display: flex;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
  }

  .body.row > .slider-meta {
    flex-direction: row;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
  }

  .label {
    font-size: 15.5px;
    font-weight: 780;
    line-height: 1.22;
    letter-spacing: -0.012em;
    overflow-wrap: break-word;
  }

  .hint {
    font-size: 12.5px;
    line-height: 1.4;
    color: var(--text-2, #8c8c87);
    overflow-wrap: break-word;
  }

  .value-chip {
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: 28px;
    padding: 3px 11px;
    border-radius: 999px;
    background: var(--recessed, #030303);
    border: 1px solid var(--chrome-fill-soft);
    box-shadow: var(--shadow-dn);
    color: var(--text, #f2f2ee);
    font-size: 12.5px;
    font-weight: 800;
    line-height: 1;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }

  .row-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
    flex-wrap: wrap;
  }

  .slider-meta {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
  }

  .service-head {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
  }

  .status {
    display: inline-flex;
    align-items: center;
    gap: 5px;
  }

  .status-dot {
    width: 8px;
    height: 8px;
    flex: 0 0 8px;
    border-radius: 50%;
    background: var(--text-2, #8c8c87);
    box-shadow: 0 0 0 2px rgba(0, 0, 0, 0.4);
  }

  .status-dot.on {
    background: var(--accent-red, #ff453a);
    box-shadow:
      0 0 0 2px rgba(0, 0, 0, 0.4),
      0 0 10px rgba(255, 69, 58, 0.55);
  }

  .service-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  /* Buttons */
  .pill-btn {
    flex-shrink: 0;
    min-height: 42px;
    padding: 0 18px;
    border: 1px solid var(--chrome-fill);
    border-radius: 999px;
    background:
      linear-gradient(180deg, var(--chrome-fill), var(--chrome-fill-soft)),
      var(--surface, #1a1a1a);
    box-shadow: var(--shadow-knob);
    color: var(--text, #f2f2ee);
    font: inherit;
    font-size: 13.5px;
    font-weight: 750;
    line-height: 1;
    cursor: pointer;
    transition:
      transform 120ms cubic-bezier(0.2, 0, 0, 1),
      opacity 140ms ease,
      background-color 160ms ease,
      border-color 160ms ease,
      color 160ms ease;
  }

  .pill-btn.accent {
    border-color: var(--chrome-border-strong);
    background:
      linear-gradient(180deg, var(--chrome-border-strong), var(--chrome-fill-soft) 58%),
      var(--accent-red, #ff453a);
    color: var(--on-red);
    box-shadow:
      inset 0 1px 0 var(--chrome-border-strong),
      0 6px 14px -8px rgba(255, 69, 58, 0.7);
  }

  .pill-btn.danger {
    color: var(--accent-red, #ff453a);
  }

  .pill-btn.danger-solid {
    border-color: var(--chrome-border-strong);
    background:
      linear-gradient(180deg, var(--chrome-border-strong), var(--chrome-fill-soft) 58%),
      var(--accent-red, #ff453a);
    color: var(--on-red);
    box-shadow:
      inset 0 1px 0 var(--chrome-border-strong),
      0 6px 14px -8px rgba(255, 69, 58, 0.7);
  }

  .pill-btn:active:not(:disabled) {
    transform: scale(0.96);
  }

  .pill-btn:disabled {
    opacity: 0.45;
    cursor: default;
    pointer-events: none;
  }

  .mini-btn {
    flex-shrink: 0;
    min-height: 34px;
    padding: 0 12px;
    border: 1px solid var(--chrome-fill);
    border-radius: 10px;
    background: var(--recessed, #030303);
    box-shadow: var(--shadow-dn);
    color: var(--text-2, #8c8c87);
    font: inherit;
    font-size: 12px;
    font-weight: 750;
    line-height: 1;
    cursor: pointer;
    transition:
      color 140ms ease,
      border-color 140ms ease,
      transform 120ms cubic-bezier(0.2, 0, 0, 1);
  }

  .mini-btn.icon-btn {
    width: 34px;
    padding: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: 15px;
    line-height: 1;
  }

  .mini-btn:active:not(:disabled) {
    transform: scale(0.94);
  }

  .mini-btn:disabled {
    opacity: 0.38;
    cursor: default;
  }

  /* Switch */
  .switch {
    position: relative;
    width: 56px;
    height: 32px;
    flex-shrink: 0;
    padding: 0;
    border: none;
    border-radius: 999px;
    background: var(--recessed, #030303);
    box-shadow:
      var(--shadow-dn),
      inset 0 0 0 1px var(--chrome-fill-soft);
    cursor: pointer;
    transition:
      background-color 200ms cubic-bezier(0.23, 1, 0.32, 1),
      box-shadow 200ms ease;
  }

  .switch .knob {
    position: absolute;
    top: 3px;
    left: 3px;
    width: 26px;
    height: 26px;
    border-radius: 50%;
    background: linear-gradient(180deg, #343434, var(--knob, #242424));
    box-shadow: var(--shadow-knob);
    transition:
      transform 260ms var(--ease-spring, cubic-bezier(0.22, 1, 0.36, 1)),
      background-color 200ms ease,
      box-shadow 200ms ease;
  }

  .switch.on {
    background: var(--accent-red, #ff453a);
    box-shadow:
      inset 0 1px 2px rgba(0, 0, 0, 0.25),
      inset 0 0 0 1px var(--chrome-border-strong),
      0 4px 12px -5px rgba(255, 69, 58, 0.65);
  }

  .switch.on .knob {
    transform: translateX(24px);
    background: linear-gradient(180deg, var(--accent), var(--accent-hover));
    box-shadow: 0 2px 6px rgba(0, 0, 0, 0.45);
  }

  .switch:active .knob {
    transform: scale(0.92);
  }

  .switch.on:active .knob {
    transform: translateX(24px) scale(0.92);
  }

  /* Range */
  .fluid-slider-row {
    width: 100%;
    margin: 8px 0 6px;
  }

  .fluid-slider-row :global(.fluid-range-slider) {
    max-width: none;
  }

  .fluid-tab-bar-host {
    flex-shrink: 0;
  }

  .fluid-tab-bar-host :global(.fluid-glass-tab-bar) {
    max-width: 100%;
  }

  .range-input {
    -webkit-appearance: none;
    appearance: none;
    width: 100%;
    height: 12px;
    margin: 11px 0 9px;
    border-radius: 999px;
    background: linear-gradient(
      to right,
      var(--accent-red, #ff453a) 0 var(--fill, 0%),
      var(--recessed, #030303) var(--fill, 0%) 100%
    );
    box-shadow:
      var(--shadow-dn),
      inset 0 0 0 1px var(--chrome-fill-soft);
    outline: none;
    cursor: pointer;
  }

  .range-input::-webkit-slider-thumb {
    -webkit-appearance: none;
    appearance: none;
    width: 24px;
    height: 24px;
    border-radius: 50%;
    background: linear-gradient(180deg, #3a3a3a, var(--knob, #242424));
    box-shadow: var(--shadow-knob);
    border: 1px solid var(--chrome-fill-stronger);
    cursor: grab;
    transition: border-color 140ms ease;
  }

  .range-input::-moz-range-thumb {
    width: 24px;
    height: 24px;
    border-radius: 50%;
    background: linear-gradient(180deg, #3a3a3a, var(--knob, #242424));
    box-shadow: var(--shadow-knob);
    border: 1px solid var(--chrome-fill-stronger);
    cursor: grab;
  }

  @media (hover: hover) and (pointer: fine) {
    .range-input:hover::-webkit-slider-thumb {
      border-color: var(--chrome-border-strong);
    }

    .range-input:hover::-moz-range-thumb {
      border-color: var(--chrome-border-strong);
    }
  }

  /* Segmented control */
  .segmented {
    display: inline-flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 2px;
    flex-shrink: 0;
    min-width: 0;
    max-width: 100%;
    padding: 3px;
    border-radius: 14px;
    background: var(--recessed, #030303);
    box-shadow:
      var(--shadow-dn),
      inset 0 0 0 1px var(--chrome-fill-soft);
  }

  .segment {
    flex: 1 1 auto;
    min-height: 36px;
    padding: 0 13px;
    border: none;
    border-radius: 11px;
    background: transparent;
    color: var(--text-2, #8c8c87);
    font: inherit;
    font-size: 13px;
    font-weight: 750;
    white-space: nowrap;
    cursor: pointer;
    transition:
      background-color 160ms ease,
      color 160ms ease,
      box-shadow 160ms ease,
      transform 120ms cubic-bezier(0.2, 0, 0, 1);
  }

  .segment.active {
    background: var(--accent, #f2f2ee);
    color: var(--on-accent, #0a0a0a);
    box-shadow:
      inset 0 1px 0 var(--chrome-border-strong),
      0 2px 4px rgba(0, 0, 0, 0.35);
  }

  .segment:active {
    transform: scale(0.95);
  }

  /* Dropdown */
  .dropdown-trigger {
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    min-height: 40px;
    max-width: 100%;
    padding: 0 10px 0 14px;
    border: 1px solid var(--chrome-fill);
    border-radius: 12px;
    background: var(--recessed, #030303);
    box-shadow: var(--shadow-dn);
    color: var(--text, #f2f2ee);
    font: inherit;
    font-size: 13.5px;
    font-weight: 750;
    white-space: nowrap;
    cursor: pointer;
    transition:
      color 140ms ease,
      border-color 160ms ease,
      transform 120ms cubic-bezier(0.2, 0, 0, 1);
  }

  .dropdown-trigger > span {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .dropdown-value,
  .dropdown-option-label {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }

  .dropdown-value > span:last-child,
  .dropdown-option-label > span:last-child {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .palette-swatch {
    width: 14px;
    height: 14px;
    flex-shrink: 0;
    border-radius: 50%;
    border: 1px solid var(--chrome-border-strong);
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.35);
  }

  .dropdown-trigger :global(svg) {
    flex-shrink: 0;
    color: var(--text-2, #8c8c87);
    transition: transform 200ms cubic-bezier(0.2, 0, 0, 1);
  }

  .dropdown-trigger[aria-expanded="true"] :global(svg) {
    transform: rotate(180deg);
  }

  .dropdown-trigger:active {
    transform: scale(0.97);
  }

  .dropdown-scrim {
    position: fixed;
    inset: 0;
    z-index: 1199;
    padding: 0;
    border: none;
    background: transparent;
    cursor: default;
  }

  .dropdown-panel {
    position: fixed;
    z-index: 1200;
    max-height: min(340px, calc(100vh - 24px));
    display: grid;
    gap: 2px;
    padding: 6px;
    overflow-y: auto;
    border-radius: 18px;
    border: 1px solid var(--chrome-fill-strong);
    background: var(--glass-menu);
    -webkit-backdrop-filter: blur(calc(26px * var(--bg-blur-scale, 1))) saturate(170%);
    backdrop-filter: blur(calc(26px * var(--bg-blur-scale, 1))) saturate(170%);
    box-shadow:
      0 26px 60px rgba(0, 0, 0, 0.6),
      0 1px 0 var(--chrome-fill) inset;
    transform-origin: top right;
    animation: dropdown-in 160ms cubic-bezier(0.2, 0, 0, 1);
    overscroll-behavior: contain;
    scrollbar-width: thin;
    scrollbar-color: var(--chrome-border-strong) transparent;
  }

  .dropdown-option {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    min-height: 40px;
    padding: 0 12px;
    border: none;
    border-radius: 11px;
    background: transparent;
    color: var(--text-2, #8c8c87);
    font: inherit;
    font-size: 13.5px;
    font-weight: 750;
    text-align: left;
    cursor: pointer;
    transition:
      background-color 140ms ease,
      color 140ms ease;
  }

  .dropdown-option :global(svg) {
    flex-shrink: 0;
    color: var(--accent-red, #ff453a);
  }

  .dropdown-option.active {
    color: var(--text, #f2f2ee);
    background: var(--chrome-fill);
  }

  @media (hover: hover) and (pointer: fine) {
    .row:not(.body):hover {
      background: var(--chrome-fill-soft);
    }
    .pill-btn.accent:hover:not(:disabled),
    .pill-btn.danger-solid:hover:not(:disabled) {
      border-color: var(--chrome-border-strong);
      background:
        linear-gradient(180deg, var(--chrome-border-strong), var(--chrome-fill-soft) 58%),
        var(--accent-red, #ff453a);
    }
    .pill-btn:not(.accent):not(.danger):not(.danger-solid):hover:not(:disabled) {
      border-color: var(--chrome-fill-stronger);
      color: var(--accent-red, #ff453a);
    }
    .pill-btn.danger:hover:not(:disabled) {
      border-color: rgba(255, 69, 58, 0.28);
      background: rgba(255, 69, 58, 0.12);
    }
    .mini-btn:not(:disabled):hover {
      color: var(--accent-red, #ff453a);
      border-color: var(--chrome-fill-stronger);
    }
    .segment:not(.active):hover {
      color: var(--text, #f2f2ee);
      background: var(--chrome-fill);
    }
    .dropdown-trigger:hover {
      border-color: var(--chrome-border-strong);
      color: var(--text, #f2f2ee);
    }
    .dropdown-trigger:hover :global(svg) {
      color: var(--text, #f2f2ee);
    }
    .dropdown-option:not(.active):hover {
      color: var(--text, #f2f2ee);
      background: var(--chrome-fill);
    }
  }

  /* Storage */
  .storage-summary {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(112px, 1fr));
    gap: 8px;
    padding: 10px 8px 8px;
  }

  .stat-card {
    display: flex;
    align-items: center;
    gap: 9px;
    min-width: 0;
    padding: 10px;
    border-radius: 15px;
    background: var(--recessed, #030303);
    border: 1px solid var(--chrome-fill-soft);
    box-shadow: var(--shadow-dn);
  }

  .stat-icon {
    width: 32px;
    height: 32px;
    flex: 0 0 32px;
    display: grid;
    place-items: center;
    border-radius: 10px;
    background: var(--chrome-fill);
    color: var(--text-2, #8c8c87);
  }

  .stat-copy {
    display: flex;
    flex-direction: column;
    gap: 1px;
    min-width: 0;
  }

  .stat-value {
    font-size: 15px;
    font-weight: 800;
    line-height: 1.15;
    letter-spacing: -0.01em;
    color: var(--text, #f2f2ee);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .stat-label {
    font-size: 10.5px;
    font-weight: 700;
    line-height: 1.2;
    color: var(--text-2, #8c8c87);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .download-panel {
    margin: 6px 4px 8px;
    padding: 12px;
    display: flex;
    flex-direction: column;
    gap: 10px;
    border-radius: 16px;
    background: var(--chrome-fill-soft);
    border: 1px solid var(--chrome-fill);
  }

  .download-panel-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
  }

  .download-panel-head .label {
    font-size: 14px;
  }

  .download-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .download-item {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }

  .download-art {
    width: 40px;
    height: 40px;
    flex: 0 0 40px;
    border-radius: 10px;
    object-fit: cover;
    background: var(--recessed, #030303);
  }

  .download-art.placeholder {
    display: grid;
    place-items: center;
    color: var(--text-2, #8c8c87);
    box-shadow: var(--shadow-dn);
  }

  .download-copy {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .download-title {
    font-size: 13px;
    font-weight: 700;
    line-height: 1.2;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .download-sub {
    font-size: 11.5px;
    color: var(--text-2, #8c8c87);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .download-bar {
    height: 5px;
    border-radius: 999px;
    background: var(--recessed, #030303);
    box-shadow: var(--shadow-dn);
    overflow: hidden;
  }

  .download-bar > span {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: linear-gradient(90deg, var(--accent-red, #ff453a), #ff8a7f);
    transition: width 180ms linear;
  }

  /* Focus rings */
  .settings-tab:focus-visible,
  .sub-tab:focus-visible,
  .segment:focus-visible,
  .mini-btn:focus-visible,
  .switch:focus-visible,
  .pill-btn:focus-visible,
  .dropdown-trigger:focus-visible,
  .dropdown-option:focus-visible,
  .si-close:focus-visible,
  .si-select-all:focus-visible,
  .si-item:focus-visible,
  .update-btn:focus-visible {
    outline: 2px solid var(--accent, #f2f2ee);
    outline-offset: 2px;
  }

  .range-input:focus-visible {
    outline: 2px solid var(--accent, #f2f2ee);
    outline-offset: 4px;
  }

  /* Update panel */
  .update-panel {
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: 16px;
  }

  .update-head {
    display: flex;
    align-items: center;
    gap: 12px;
    flex-wrap: wrap;
  }

  .update-icon {
    width: 42px;
    height: 42px;
    flex-shrink: 0;
    display: grid;
    place-items: center;
    border-radius: 14px;
    background: var(--recessed, #030303);
    box-shadow: var(--shadow-dn);
    color: var(--text-2, #8c8c87);
    transition:
      background-color 200ms ease,
      color 200ms ease;
  }

  .update-icon.spinning :global(svg) {
    animation: si-spin 1.1s linear infinite;
  }

  .update-icon.available {
    background: rgba(255, 69, 58, 0.14);
    color: var(--accent-red, #ff453a);
    box-shadow: inset 0 0 0 1px rgba(255, 69, 58, 0.18);
  }

  .update-icon.ready {
    background: rgba(74, 222, 128, 0.12);
    color: var(--ok-text);
    box-shadow: inset 0 0 0 1px rgba(74, 222, 128, 0.16);
  }

  .update-copy {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .update-title-row {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    flex-wrap: wrap;
  }

  .update-title {
    font-size: 17px;
    font-weight: 800;
    letter-spacing: -0.015em;
    line-height: 1.2;
  }

  .update-version-chip {
    flex-shrink: 0;
    padding: 2px 8px;
    border-radius: 999px;
    background: rgba(255, 69, 58, 0.14);
    color: var(--accent-red, #ff453a);
    font-size: 11px;
    font-weight: 800;
    letter-spacing: 0.02em;
    line-height: 1.4;
    font-variant-numeric: tabular-nums;
  }

  .update-subtitle {
    font-size: 13px;
    line-height: 1.35;
    color: var(--text-2, #8c8c87);
  }

  .update-actions {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
    flex-wrap: wrap;
    margin-left: auto;
  }

  .update-btn {
    min-height: 38px;
    padding: 0 16px;
    border: 0.5px solid var(--chrome-fill);
    border-radius: 19px;
    background: var(--recessed, #030303);
    box-shadow: var(--shadow-dn);
    color: var(--text, #f2f2ee);
    font: inherit;
    font-size: 13.5px;
    font-weight: 700;
    white-space: nowrap;
    cursor: pointer;
    transition:
      transform 120ms cubic-bezier(0.2, 0, 0, 1),
      background-color 160ms ease,
      color 160ms ease,
      opacity 140ms ease;
  }

  .update-btn.accent {
    background: var(--accent-red, #ff453a);
    color: var(--on-red);
    box-shadow: var(--shadow-knob);
  }

  .update-btn:active:not(:disabled) {
    transform: scale(0.96);
  }

  .update-btn:disabled {
    opacity: 0.55;
    cursor: default;
  }

  @media (hover: hover) and (pointer: fine) {
    .update-btn.accent:hover:not(:disabled) {
      background: #ff5c52;
    }
    .update-btn:not(.accent):hover:not(:disabled) {
      color: var(--accent-red, #ff453a);
    }
  }

  .update-versions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .update-ver {
    min-width: 108px;
    flex: 1 1 120px;
    max-width: 220px;
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 9px 12px;
    border-radius: 13px;
    background: var(--recessed, #030303);
    box-shadow: var(--shadow-dn);
  }

  .update-ver.next {
    background: rgba(255, 69, 58, 0.1);
    box-shadow: inset 0 0 0 1px rgba(255, 69, 58, 0.16);
  }

  .update-ver-label {
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.9px;
    text-transform: uppercase;
    color: var(--text-2, #8c8c87);
  }

  .update-ver-value {
    font-size: 16px;
    font-weight: 800;
    letter-spacing: -0.01em;
    color: var(--text, #f2f2ee);
    font-variant-numeric: tabular-nums;
  }

  .update-ver.next .update-ver-value {
    color: var(--accent-red, #ff453a);
  }

  .update-arrow {
    flex-shrink: 0;
    display: grid;
    place-items: center;
    color: var(--text-2, #8c8c87);
  }

  .update-size {
    margin-left: auto;
    padding: 4px 10px;
    border-radius: 999px;
    background: var(--recessed, #030303);
    box-shadow: var(--shadow-dn);
    color: var(--text-2, #8c8c87);
    font-size: 12px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }

  .update-progress {
    display: flex;
    flex-direction: column;
    gap: 7px;
  }

  .update-progress-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    font-size: 12px;
    font-weight: 600;
    color: var(--text-2, #8c8c87);
  }

  .update-progress-value {
    color: var(--text, #f2f2ee);
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .update-progress-track {
    position: relative;
    height: 8px;
    border-radius: 4px;
    background: var(--recessed, #030303);
    box-shadow: var(--shadow-dn);
    overflow: hidden;
  }

  .update-progress-track > span {
    display: block;
    height: 100%;
    border-radius: 4px;
    background: linear-gradient(90deg, var(--accent-red), #ff7a5c);
    transition: width 180ms linear;
  }

  .update-progress-track.indeterminate > span {
    width: 35% !important;
    animation: update-slide 1.1s ease-in-out infinite;
  }

  .update-notes {
    display: flex;
    flex-direction: column;
    gap: 5px;
    padding-top: 12px;
    border-top: 1px solid var(--chrome-fill);
  }

  .update-notes-label {
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.9px;
    text-transform: uppercase;
    color: var(--text-2, #8c8c87);
  }

  .update-notes-body {
    margin: 0;
    max-height: 128px;
    overflow-y: auto;
    padding-right: 4px;
    font-size: 13.5px;
    line-height: 1.45;
    color: var(--text, #f2f2ee);
    white-space: pre-line;
    scrollbar-width: thin;
    scrollbar-color: var(--chrome-border-strong) transparent;
  }

  .update-alert {
    display: flex;
    align-items: flex-start;
    gap: 9px;
    padding: 10px 12px;
    border: 1px solid rgba(255, 69, 58, 0.18);
    border-radius: 12px;
    background: rgba(255, 69, 58, 0.1);
    color: var(--danger-text);
    font-size: 13px;
    line-height: 1.35;
  }

  .update-alert-mark {
    width: 18px;
    height: 18px;
    flex-shrink: 0;
    display: grid;
    place-items: center;
    border-radius: 50%;
    background: rgba(255, 69, 58, 0.22);
    color: var(--danger-text);
    font-size: 11px;
    font-weight: 900;
    line-height: 1;
  }

  @keyframes update-slide {
    0% {
      transform: translateX(-100%);
    }
    100% {
      transform: translateX(320%);
    }
  }

  @keyframes si-spin {
    to {
      transform: rotate(360deg);
    }
  }

  /* Spotify import sheet */
  .spotify-import-backdrop {
    position: fixed;
    inset: 0;
    z-index: 1250;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 16px;
    background: var(--scrim);
    -webkit-backdrop-filter: blur(calc(10px * var(--bg-blur-scale, 1)));
    backdrop-filter: blur(calc(10px * var(--bg-blur-scale, 1)));
  }

  .spotify-import-sheet {
    width: min(620px, 100%);
    max-height: min(84vh, 720px);
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 18px;
    border-radius: 26px;
    background: var(--surface, #1a1a1a);
    border: 1px solid var(--chrome-fill-strong);
    box-shadow: 0 30px 90px rgba(0, 0, 0, 0.6);
    animation: rise 240ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
  }

  .si-head {
    display: flex;
    align-items: flex-start;
    gap: 12px;
  }

  .si-icon {
    width: 44px;
    height: 44px;
    flex: 0 0 44px;
    border-radius: 14px;
    display: grid;
    place-items: center;
    background: rgba(30, 215, 96, 0.14);
    color: #1ed760;
  }

  .si-head-copy {
    display: flex;
    flex-direction: column;
    gap: 2px;
    flex: 1;
    min-width: 0;
  }

  .si-eyebrow {
    font-size: 10.5px;
    font-weight: 700;
    letter-spacing: 1.4px;
    text-transform: uppercase;
    color: var(--text-2, #8c8c87);
  }

  .si-head-copy h2 {
    margin: 0;
    font-size: 20px;
    line-height: 1.15;
    font-weight: 750;
    letter-spacing: -0.01em;
    color: var(--text, #f2f2ee);
  }

  .si-sub {
    font-size: 12.5px;
    color: var(--text-2, #8c8c87);
    line-height: 1.35;
  }

  .si-close {
    width: 36px;
    height: 36px;
    flex: 0 0 36px;
    display: grid;
    place-items: center;
    border: none;
    border-radius: 50%;
    background: var(--chrome-fill);
    color: var(--text, #f2f2ee);
    cursor: pointer;
    transition: background-color 140ms ease;
  }

  .si-close:disabled {
    opacity: 0.4;
    cursor: default;
  }

  .si-progress {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 10px 12px;
    border-radius: 14px;
    background: var(--chrome-fill-soft);
  }

  .si-progress-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    font-size: 12px;
  }

  .si-progress-label {
    color: var(--text, #f2f2ee);
    font-weight: 600;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .si-progress-count {
    color: var(--text-2, #8c8c87);
    font-variant-numeric: tabular-nums;
    flex: 0 0 auto;
  }

  .si-bar {
    height: 6px;
    border-radius: 999px;
    background: var(--chrome-fill-strong);
    overflow: hidden;
  }

  .si-bar-fill {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: linear-gradient(90deg, #1ed760, #69f0a0);
    transition: width 240ms cubic-bezier(0.22, 1, 0.36, 1);
  }

  .si-toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 0 2px;
  }

  .si-select-all {
    border: none;
    background: none;
    padding: 4px 2px;
    font: inherit;
    font-size: 12.5px;
    font-weight: 650;
    color: var(--text, #f2f2ee);
    cursor: pointer;
  }

  .si-select-all:disabled {
    opacity: 0.5;
    cursor: default;
  }

  .si-selected-count {
    font-size: 12px;
    color: var(--text-2, #8c8c87);
  }

  .si-list {
    display: flex;
    flex-direction: column;
    gap: 4px;
    overflow-y: auto;
    min-height: 80px;
    padding: 2px;
    margin: 0 -2px;
    scrollbar-width: thin;
    scrollbar-color: var(--chrome-border-strong) transparent;
  }

  .si-item {
    width: 100%;
    display: flex;
    align-items: center;
    gap: 11px;
    padding: 10px 10px;
    border: 1px solid transparent;
    border-radius: 14px;
    background: transparent;
    color: var(--text, #f2f2ee);
    font: inherit;
    text-align: left;
    cursor: pointer;
    animation: rise 240ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
    animation-delay: calc(var(--i, 0) * 24ms);
    transition: background-color 140ms ease, border-color 140ms ease;
  }

  .si-item:hover:not(:disabled) {
    background: var(--chrome-fill);
  }

  .si-item.selected {
    background: var(--chrome-fill);
  }

  .si-item.done {
    background: rgba(30, 215, 96, 0.07);
  }

  .si-item.failed {
    background: rgba(255, 69, 58, 0.07);
  }

  .si-item:disabled {
    cursor: default;
  }

  .si-check {
    width: 24px;
    height: 24px;
    flex: 0 0 24px;
    border-radius: 8px;
    border: 1.5px solid var(--chrome-border-strong);
    display: grid;
    place-items: center;
    color: var(--text);
    background: transparent;
    transition: background-color 140ms ease, border-color 140ms ease;
  }

  .si-item.selected .si-check {
    background: var(--accent);
    border-color: var(--accent);
    color: var(--on-accent);
  }

  .si-item.done .si-check {
    background: #1ed760;
    border-color: #1ed760;
    color: #0b2414;
  }

  .si-item.failed .si-check {
    background: var(--accent-red);
    border-color: var(--accent-red);
    color: #fff;
  }

  .si-item-copy {
    display: flex;
    flex-direction: column;
    gap: 1px;
    flex: 1;
    min-width: 0;
  }

  .si-item-name {
    font-size: 13.5px;
    font-weight: 600;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .si-item-sub {
    font-size: 11.5px;
    color: var(--text-2, #8c8c87);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .si-badge {
    flex: 0 0 auto;
    padding: 4px 9px;
    border-radius: 999px;
    background: var(--chrome-fill-strong);
    font-size: 10.5px;
    font-weight: 700;
    letter-spacing: 0.3px;
    color: var(--text-2, #c8c8c2);
  }

  .si-badge.done {
    background: rgba(30, 215, 96, 0.16);
    color: var(--ok-text);
  }

  .si-badge.failed {
    background: rgba(255, 69, 58, 0.16);
    color: var(--danger-text);
  }

  .si-spinner {
    width: 14px;
    height: 14px;
    border-radius: 50%;
    border: 2px solid var(--chrome-border-strong);
    border-top-color: var(--accent);
    animation: si-spin 700ms linear infinite;
  }

  .si-loading {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .si-skeleton {
    display: flex;
    align-items: center;
    gap: 11px;
    padding: 11px 10px;
    animation: rise 240ms ease both;
  }

  .si-sk-check {
    width: 24px;
    height: 24px;
    border-radius: 8px;
    background: var(--chrome-fill);
  }

  .si-sk-copy {
    display: flex;
    flex-direction: column;
    gap: 6px;
    flex: 1;
  }

  .si-sk-copy i,
  .si-sk-copy b {
    display: block;
    height: 10px;
    border-radius: 5px;
    background: var(--chrome-fill);
  }

  .si-sk-copy i {
    width: 42%;
  }

  .si-sk-copy b {
    width: 22%;
    opacity: 0.7;
  }

  .si-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
    padding: 34px 12px;
    text-align: center;
    font-size: 13px;
    color: var(--text-2, #8c8c87);
  }

  .si-footer {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
    padding-top: 2px;
    flex-wrap: wrap;
  }

  .si-footer-note {
    flex: 1;
    font-size: 12.5px;
    color: var(--text-2, #8c8c87);
  }

  @media (orientation: landscape) and (min-width: 1000px) and (max-width: 1199px) {
    .settings-view {
      padding-left: calc(22px + env(safe-area-inset-left, 0px));
      padding-right: calc(22px + env(safe-area-inset-right, 0px));
    }

    .settings-frame {
      grid-template-columns: 232px minmax(0, 1fr);
      column-gap: 20px;
      row-gap: 14px;
    }

    .settings-header {
      min-height: 76px;
      padding-top: 6px;
    }

    .settings-header h1 {
      font-size: 34px;
    }

    .sub-panel {
      column-gap: 18px;
      row-gap: 22px;
    }

    .rail-hero {
      padding: 14px;
      gap: 10px;
      border-radius: 22px;
    }

    .hero-mark {
      width: 52px;
      height: 52px;
      flex-basis: 52px;
      border-radius: 14px;
    }

    .hero-name {
      font-size: 17px;
    }

    .settings-tabs {
      padding: 6px;
      gap: 2px;
      border-radius: 22px;
    }

    .settings-tab {
      min-height: 42px;
      padding: 4px 8px;
      gap: 9px;
      border-radius: 14px;
    }

    .tab-icon {
      width: 28px;
      height: 28px;
      flex-basis: 28px;
      border-radius: 9px;
    }

    .tab-desc {
      display: none;
    }

    .row {
      min-height: 58px;
      padding: 11px 12px;
      gap: 10px 12px;
    }

    .label {
      font-size: 14.5px;
    }

    .hint {
      font-size: 12px;
    }
  }

  @media (orientation: landscape) and (min-width: 1000px) and (max-height: 840px) {
    .settings-rail {
      gap: 12px;
    }

    .rail-hero {
      padding: 12px;
      gap: 8px;
    }

    .hero-mark {
      width: 48px;
      height: 48px;
      flex-basis: 48px;
      border-radius: 13px;
    }

    .hero-name {
      font-size: 16px;
    }

    .hero-tagline {
      font-size: 11.5px;
    }

    .hero-account {
      padding-top: 8px;
    }

    .settings-tabs {
      padding: 6px;
      gap: 2px;
    }

    .settings-tab {
      min-height: 42px;
      padding: 4px 8px;
    }

    .tab-icon {
      width: 28px;
      height: 28px;
      flex-basis: 28px;
      border-radius: 9px;
    }

    .tab-desc {
      font-size: 10px;
    }
  }

  /* Responsive */
  @media (max-width: 999px) {
    .sub-tabs {
      flex-wrap: nowrap;
      width: fit-content;
      max-width: 100%;
      padding: 4px;
      border-radius: 999px;
      overflow-x: auto;
      overflow-y: hidden;
      scroll-snap-type: x proximity;
    }

    .sub-panel {
      display: flex;
      flex-direction: column;
      gap: 16px;
    }

    .sub-tab {
      min-height: 42px;
      padding: 0 16px;
    }

    .settings-tab {
      min-height: 44px;
    }

    .segment {
      min-height: 40px;
    }

    .mini-btn {
      min-height: 40px;
    }

    .mini-btn.icon-btn {
      width: 40px;
    }

    .update-btn {
      min-height: 40px;
    }

    .switch::before {
      content: "";
      position: absolute;
      inset: -4px -2px;
    }
  }

  @media (orientation: landscape) and (max-width: 999px) and (max-height: 520px) {
    .settings-view {
      padding-top: calc(10px + env(safe-area-inset-top, 0px));
      padding-bottom: calc(150px + env(safe-area-inset-bottom, 0px));
    }

    .settings-frame {
      gap: 10px;
    }

    .settings-header {
      padding: 0 2px;
    }

    .settings-header h1 {
      font-size: 26px;
    }

    .settings-header p {
      margin-top: 2px;
      font-size: 12px;
    }
  }

  @media (max-width: 560px) {
    .update-panel {
      padding: 14px;
    }

    .update-actions {
      width: 100%;
      margin-left: 0;
    }

    .update-btn {
      flex: 1 1 auto;
    }

    .update-ver {
      max-width: none;
    }

    .update-size {
      margin-left: 0;
    }
  }

  @media (max-width: 520px) {
    .spotify-import-backdrop {
      align-items: flex-end;
      padding: 10px;
      padding-bottom: calc(10px + env(safe-area-inset-bottom, 0px));
    }

    .spotify-import-sheet {
      max-height: 86vh;
      border-radius: 22px;
      padding: 16px 14px;
    }

    .si-head-copy h2 {
      font-size: 18px;
    }

    .segmented {
      width: 100%;
    }

    .segment {
      flex: 1 1 auto;
      padding: 0 10px;
    }

    .dropdown-panel {
      min-width: 0;
    }

    .download-panel {
      margin: 6px 2px 8px;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .settings-tabs,
    .settings-panel,
    .sub-tabs,
    .banner,
    .si-spinner,
    .si-item,
    .si-skeleton,
    .spotify-import-sheet,
    .update-icon.spinning :global(svg),
    .update-progress-track.indeterminate > span {
      animation: none;
    }

    .dropdown-panel {
      animation: none;
    }

    .settings-tab,
    .sub-tab,
    .dropdown-trigger,
    .dropdown-trigger :global(svg),
    .dropdown-option,
    .switch,
    .switch .knob,
    .segment,
    .pill-btn,
    .mini-btn,
    .range-input,
    .si-bar-fill,
    .download-bar > span {
      transition: none;
    }
  }
  /* --- Material 3 Expressive settings --- */
  :global(:root[data-theme="material"] .group-title){
    color: var(--text-2, #8c8c87);
  }

  :global(:root[data-theme="material"] .group-title::before){
    background: var(--accent);
    box-shadow: none;
  }

  :global(:root[data-theme="material"] .group),
  :global(:root[data-theme="material"] .panel-card),
  :global(:root[data-theme="material"] .about-card){
    display: flex;
    flex-direction: column;
    gap: 3px;
    padding: 0;
    border: none;
    border-radius: 22px;
    background: transparent;
    box-shadow: none;
    overflow: hidden;
  }

  :global(:root[data-theme="material"] .group > .row){
    background: var(--surface, #1a1a1a);
    border-radius: 6px;
    box-shadow: none;
    padding: 12px 14px;
    min-height: 52px;
  }

  :global(:root[data-theme="material"] .row + .row),
  :global(:root[data-theme="material"] .storage-summary + .row){
    box-shadow: none;
  }

  :global(:root[data-theme="material"] .switch){
    background: var(--switch-off, var(--surface-dn));
    box-shadow: none;
  }

  :global(:root[data-theme="material"] .switch .knob){
    background: var(--surface-dn, #1a1a1a);
    box-shadow: none;
  }

  :global(:root[data-theme="material"] .switch.on){
    background: var(--accent);
    box-shadow: none;
  }

  :global(:root[data-theme="material"] .switch.on .knob){
    background: var(--on-accent);
    box-shadow: none;
  }

  :global(:root[data-theme="material"] .segmented){
    border: 1px solid var(--border, #d0d0d0);
    border-radius: 16px;
    background: transparent;
    box-shadow: none;
    gap: 0;
    padding: 0;
  }

  :global(:root[data-theme="material"] .segment){
    border-radius: 0;
    background: transparent;
    box-shadow: none;
  }

  :global(:root[data-theme="material"] .segment + .segment){
    border-left: 1px solid var(--border, #d0d0d0);
  }

  :global(:root[data-theme="material"] .segment.active){
    background: var(--accent);
    color: var(--on-accent);
    box-shadow: none;
    border-radius: 15px;
  }

  :global(:root[data-theme="material"] .dropdown-trigger),
  :global(:root[data-theme="material"] .dropdown-panel){
    border: 1px solid var(--border, #d0d0d0);
    background: var(--surface, #1a1a1a);
    box-shadow: none;
  }

  :global(:root[data-theme="material"] .dropdown-trigger){
    border-radius: 12px;
  }

  :global(:root[data-theme="material"] .dropdown-panel){
    border-radius: 16px;
  }

  :global(:root[data-theme="material"] .dropdown-option.active){
    background: var(--surface-tonal, var(--surface));
  }

  :global(:root[data-theme="material"] .pill-btn),
  :global(:root[data-theme="material"] .mini-btn){
    border: none;
    border-radius: 12px;
    background: var(--surface-dn, var(--surface));
    box-shadow: none;
  }

  :global(:root[data-theme="material"] .pill-btn.accent),
  :global(:root[data-theme="material"] .pill-btn.danger-solid){
    background: var(--accent);
    color: var(--on-accent);
    box-shadow: none;
  }

  :global(:root[data-theme="material"] .range-input){
    box-shadow: none;
    background: linear-gradient(to right, var(--accent) 0 var(--fill, 0%), var(--surface-dn) var(--fill, 0%) 100%);
  }

  :global(:root[data-theme="material"] .range-input::-webkit-slider-thumb),
  :global(:root[data-theme="material"] .range-input::-moz-range-thumb){
    background: var(--accent);
    box-shadow: none;
    border: none;
  }

  :global(:root[data-theme="material"] .tab-icon){
    border-radius: 12px;
    box-shadow: none;
  }

  :global(:root[data-theme="material"] .settings-tab.active){
    background: var(--surface-tonal, var(--surface));
    color: var(--on-accent);
  }

  /* --- Pop settings --- */
  :global(:root[data-theme="pop"] .settings-group){
    position: relative;
    padding-top: 14px;
    gap: 0;
  }

  :global(:root[data-theme="pop"] .group-title){
    position: absolute;
    top: 0;
    left: 12px;
    z-index: 2;
    margin: 0;
    padding: 2px 10px;
    border: var(--pop-line) solid #111111;
    border-radius: 9px;
    background: #D4F25A;
    color: #111111;
    font-size: 13px;
    font-weight: 900;
    letter-spacing: 0;
    text-transform: none;
    line-height: 1.15;
  }

  :global(:root[data-theme="pop"] .group-title::before){ display: none; }
  :global(:root[data-theme="pop"] .settings-group:nth-child(4n+2) .group-title){ background: #A98BF5; }
  :global(:root[data-theme="pop"] .settings-group:nth-child(4n+3) .group-title){ background: #FFD23F; }
  :global(:root[data-theme="pop"] .settings-group:nth-child(4n+4) .group-title){ background: #FF9BD0; }
  :global(:root[data-theme="pop"] .settings-group:nth-child(5n+1) .group-title){ background: #7CC8F8; }
  :global(:root[data-theme="pop"] .settings-group:nth-child(5n+2) .group-title){ background: #6FE3A5; }
  :global(:root[data-theme="pop"] .settings-group:nth-child(6n+1) .group-title){ background: #FF7A59; }

  :global(:root[data-theme="pop"] .group),
  :global(:root[data-theme="pop"] .panel-card),
  :global(:root[data-theme="pop"] .about-card){
    padding: 8px 14px 2px;
    border: var(--pop-line) solid var(--pop-ink);
    border-radius: 20px;
    background: var(--pop-fill, var(--surface));
    box-shadow: calc(var(--pop-offset) * 0.75) calc(var(--pop-offset) * 0.75) 0 var(--pop-shadow);
  }

  :global(:root[data-theme="pop"] .row){
    border-radius: 0;
  }

  :global(:root[data-theme="pop"] .row + .row),
  :global(:root[data-theme="pop"] .storage-summary + .row){
    box-shadow: none;
    border-top: 1.5px dashed color-mix(in srgb, var(--pop-ink) 27%, transparent);
  }

  :global(:root[data-theme="pop"] .label){
    font-weight: 700;
  }

  :global(:root[data-theme="pop"] .switch){
    border: var(--pop-line) solid var(--pop-ink);
    border-radius: 16px;
    background: var(--switch-off, #E4E2DA);
    box-shadow: none;
  }

  :global(:root[data-theme="pop"] .switch .knob){
    background: #111111;
    box-shadow: none;
  }

  :global(:root[data-theme="pop"] .switch.on){
    background: #6FE3A5;
    box-shadow: none;
  }

  :global(:root[data-theme="pop"] .switch.on .knob){
    background: #111111;
    box-shadow: none;
  }

  :global(:root[data-theme="pop"] .segmented){
    gap: 0;
    padding: 0;
    border: var(--pop-line) solid var(--pop-ink);
    border-radius: 11px;
    background: var(--pop-fill, var(--surface));
    box-shadow: none;
    overflow: hidden;
  }

  :global(:root[data-theme="pop"] .segment){
    border-radius: 0;
    color: var(--text);
    background: transparent;
    box-shadow: none;
  }

  :global(:root[data-theme="pop"] .segment + .segment){
    border-left: var(--pop-line) solid var(--pop-ink);
  }

  :global(:root[data-theme="pop"] .segment.active){
    background: var(--accent);
    color: #111111;
    box-shadow: none;
  }

  :global(:root[data-theme="pop"] .dropdown-trigger){
    border: var(--pop-line) solid var(--pop-ink);
    border-radius: 14px;
    background: var(--pop-fill, var(--surface));
    box-shadow: 3px 3px 0 var(--pop-shadow);
    color: var(--text);
  }

  :global(:root[data-theme="pop"] .dropdown-panel){
    border: var(--pop-line) solid var(--pop-ink);
    border-radius: 14px;
    background: var(--pop-fill, var(--surface));
    box-shadow: 4px 4px 0 var(--pop-shadow);
    backdrop-filter: none;
  }

  :global(:root[data-theme="pop"] .dropdown-option){
    border-radius: 10px;
  }

  :global(:root[data-theme="pop"] .dropdown-option.active){
    background: var(--accent);
    color: #111111;
  }

  :global(:root[data-theme="pop"] .pill-btn),
  :global(:root[data-theme="pop"] .mini-btn){
    border: var(--pop-line) solid var(--pop-ink);
    border-radius: 14px;
    background: var(--pop-fill, var(--surface));
    box-shadow: 3px 3px 0 var(--pop-shadow);
    color: var(--text);
  }

  :global(:root[data-theme="pop"] .pill-btn.accent),
  :global(:root[data-theme="pop"] .pill-btn.danger-solid){
    background: var(--accent);
    color: #111111;
    box-shadow: 3px 3px 0 var(--pop-shadow);
  }

  :global(:root[data-theme="pop"] .pill-btn:active:not(:disabled)),
  :global(:root[data-theme="pop"] .mini-btn:active:not(:disabled)){
    transform: translate(3px, 3px);
    box-shadow: none;
  }

  :global(:root[data-theme="pop"] .value-chip),
  :global(:root[data-theme="pop"] .hero-chip){
    border: min(var(--pop-line), 2.5px) solid var(--pop-ink);
    border-radius: 14px;
    background: var(--pop-fill, var(--surface));
    box-shadow: none;
    color: var(--text);
  }

  :global(:root[data-theme="pop"] .range-input){
    border: var(--pop-line) solid var(--pop-ink);
    border-radius: 14px;
    background: linear-gradient(to right, var(--accent) 0 var(--fill, 0%), var(--pop-fill) var(--fill, 0%) 100%);
    box-shadow: none;
  }

  :global(:root[data-theme="pop"] .range-input::-webkit-slider-thumb),
  :global(:root[data-theme="pop"] .range-input::-moz-range-thumb){
    border: 2px solid var(--pop-ink);
    background: #111111;
    box-shadow: none;
  }

  :global(:root[data-theme="pop"] .settings-tab),
  :global(:root[data-theme="pop"] .sub-tab){
    border-radius: 12px;
  }

  :global(:root[data-theme="pop"] .settings-tab.active),
  :global(:root[data-theme="pop"] .sub-tab.active){
    border: min(var(--pop-line), 2.5px) solid var(--pop-ink);
    background: var(--accent);
    color: #111111;
    box-shadow: none;
  }

  :global(:root[data-theme="pop"] .banner){
    border: var(--pop-line) solid var(--pop-ink);
    border-radius: 14px;
    background: var(--pop-fill);
    box-shadow: 3px 3px 0 var(--pop-shadow);
  }

  /* --- Fluid motion settings tabs --- */
  :global(:root[data-theme="fluid"]) .settings-tab.active {
    background: rgba(0, 0, 0, 0.08);
    color: var(--brand, var(--accent-red, #e5342a));
    box-shadow:
      inset 0 0 0 1px rgba(0, 0, 0, 0.06),
      inset 0 1px 0 rgba(255, 255, 255, 0.7);
  }

  :global(:root[data-theme="fluid"][data-theme-mode="dark"]) .settings-tab.active {
    background: rgba(0, 0, 0, 0.42);
    color: var(--brand, var(--accent-red, #ff453a));
    box-shadow:
      inset 0 0 0 1px rgba(255, 255, 255, 0.09),
      inset 0 1px 0 rgba(255, 255, 255, 0.14);
  }

  :global(:root[data-theme="fluid"]) .settings-tab.active .tab-icon {
    background: rgba(0, 0, 0, 0.06);
    color: var(--brand, var(--accent-red, #e5342a));
  }

  :global(:root[data-theme="fluid"][data-theme-mode="dark"]) .settings-tab.active .tab-icon {
    background: rgba(255, 255, 255, 0.08);
    color: var(--brand, var(--accent-red, #ff453a));
  }

  :global(:root[data-theme="fluid"]) .settings-tab.active .tab-desc {
    color: inherit;
    opacity: 0.72;
  }

  /* Fluid glass controls in settings: thicker, roomier, centered content. */
  .settings-view :global(.settings-fluid-btn),
  .settings-view :global(.parity-fluid-btn) {
    min-height: 46px;
    padding-inline: 22px !important;
    font-size: 14px;
    font-weight: 700;
    letter-spacing: -0.01em;
    justify-content: center;
    gap: 8px;
  }
  .settings-view :global(.settings-action-btn),
  .settings-view :global(.parity-action-btn) {
    font-size: 14px;
    font-weight: 700;
    letter-spacing: -0.01em;
  }
  .settings-view :global(.settings-reset-btn) {
    background-color: #e11d48;
    color: #ffffff;
  }
  .settings-view :global(.settings-reset-btn:hover) {
    background-color: #be123c;
  }
  .settings-view :global(.settings-reset-app-btn) {
    background-color: #e11d48;
    color: #ffffff;
  }
  .settings-view :global(.settings-reset-app-btn:hover) {
    background-color: #be123c;
  }
  /* Keep the destructive action on its own line on narrow phones, whatever its label width. */
  @media (max-width: 420px) {
    .reset-row .body {
      flex-basis: 100%;
    }
  }
  .settings-view :global(.settings-fluid-btn .divine-glass-label),
  .settings-view :global(.parity-fluid-btn .divine-glass-label) {
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }
  .settings-view :global(.settings-fluid-btn svg),
  .settings-view :global(.parity-fluid-btn svg) {
    width: 17px;
    height: 17px;
  }
  .settings-view :global(.settings-fluid-icon),
  .settings-view :global(.parity-fluid-icon) {
    min-height: 40px;
    min-width: 40px;
    padding: 0 !important;
    justify-content: center;
  }
  .settings-view :global(.settings-fluid-compact) {
    min-height: 36px;
    padding-inline: 14px !important;
    font-size: 13px;
  }
  .settings-view :global(.si-fluid-close) {
    min-height: 42px;
    min-width: 42px;
    padding: 0 !important;
  }
  .settings-view :global(.quick-chip-fluid) {
    height: 40px;
    min-height: 40px;
    padding: 0 18px 0 15px !important;
    gap: 8px;
    font-size: 13px;
    font-weight: 700;
    letter-spacing: -0.01em;
  }
  .settings-view :global(.quick-chip-fluid svg) {
    width: 16px;
    height: 16px;
  }
  .settings-view :global(.quick-chip-fluid.active) {
    border-color: color-mix(in srgb, var(--accent-red, #ff453a) 42%, transparent);
    background: color-mix(in srgb, var(--accent-red, #ff453a) 18%, rgba(255, 255, 255, 0.06));
    color: var(--accent-red, #ff453a);
  }
  .settings-view :global(.settings-tabs-fluid) {
    gap: 4px;
    padding: 7px;
  }
  .settings-view :global(.settings-rail-tab) {
    width: 100%;
    height: auto;
    min-height: 56px;
    justify-content: flex-start;
    gap: 10px;
    padding: 7px 12px !important;
    border-radius: 16px !important;
    text-align: left;
    white-space: normal;
    font-size: 13px;
    font-weight: 700;
  }
  .settings-view :global(.settings-rail-tab svg) {
    width: 18px;
    height: 18px;
    padding: 7px;
    box-sizing: content-box;
    border-radius: 11px;
    background: var(--chrome-fill, rgba(128, 128, 128, 0.16));
    color: var(--text-2, #8c8c87);
  }
  .settings-view :global(.settings-rail-tab.active svg) {
    background: color-mix(in srgb, var(--brand, var(--accent-red, #ff453a)) 18%, transparent);
    color: var(--brand, var(--accent-red, #ff453a));
  }
  :global(:root[data-theme="fluid"]) .settings-view :global(.settings-rail-tab.active) {
    background: color-mix(in srgb, var(--brand, var(--accent-red, #e5342a)) 12%, rgba(0, 0, 0, 0.06));
  }
  :global(:root[data-theme="fluid"][data-theme-mode="dark"]) .settings-view :global(.settings-rail-tab.active) {
    background: color-mix(in srgb, var(--brand, var(--accent-red, #ff453a)) 20%, rgba(0, 0, 0, 0.34));
  }
  .settings-view :global(.si-item.si-fluid-item) {
    width: 100%;
    height: auto;
    min-height: 60px;
    justify-content: flex-start;
    gap: 12px;
    padding: 10px 14px !important;
    border-radius: 20px !important;
    font-size: 14px;
    font-weight: 700;
    white-space: normal;
    text-align: left;
  }
  .settings-view :global(.si-fluid-item .fluid-glass-button-copy) {
    flex: 1;
    width: 100%;
    justify-content: space-between;
  }
  .settings-view :global(.si-fluid-item .fluid-glass-button-text) {
    flex: 1;
    gap: 3px;
  }
  .settings-view :global(.si-fluid-item .fluid-glass-button-label) {
    font-size: 14px;
    font-weight: 700;
  }
  .settings-view :global(.si-fluid-item .fluid-glass-button-subtitle) {
    font-size: 12px;
    opacity: 0.64;
  }
  .settings-view :global(.si-fluid-item svg) {
    width: 16px;
    height: 16px;
    padding: 7px;
    box-sizing: content-box;
    border-radius: 999px;
    background: rgba(128, 128, 128, 0.18);
  }
  .settings-view :global(.si-fluid-item.selected) {
    background: color-mix(in srgb, var(--brand, var(--accent-red, #ff453a)) 16%, transparent);
  }
  .settings-view :global(.si-fluid-item.done svg) {
    background: rgba(52, 199, 89, 0.22);
    color: #34c759;
  }
  .settings-view :global(.si-fluid-item.error svg) {
    background: rgba(255, 69, 58, 0.22);
    color: #ff453a;
  }
  .settings-view :global(.si-fluid-item.importing svg) {
    animation: si-fluid-spin 1s linear infinite;
  }
  @keyframes si-fluid-spin {
    to { transform: rotate(360deg); }
  }
  @media (max-width: 999px) {
    .settings-view :global(.settings-rail-tab) {
      width: auto;
      min-height: 46px;
      padding: 5px 13px !important;
    }
    .settings-view :global(.settings-rail-tab .fluid-glass-button-subtitle) {
      display: none;
    }
    .settings-view :global(.settings-rail-tab svg) {
      width: 16px;
      height: 16px;
      padding: 6px;
    }
  }
</style>
