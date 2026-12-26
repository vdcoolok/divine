export type PlayerDiscSize = "small" | "medium" | "large";
export type PlayerLyricAlign = "left" | "center";
export type PlayerLyricWeight = "regular" | "bold";
export type HomeSectionId = "hero" | "playlists" | "recent" | "featured" | "offline";
export type HomeCardSize = "compact" | "cozy" | "spacious";
export type HomePlaylistStyle = "grid" | "list";
export type HomeWallpaperFit = "cover" | "contain";

export interface HomeWallpaperPrefs {
  enabled: boolean;
  imageId: string | null;
  blur: number;
  opacity: number;
  dim: number;
  scale: number;
  fit: HomeWallpaperFit;
  dynamic: boolean;
  dynamicOpacity: number;
}

export interface HomeSectionLayout {
  id: HomeSectionId;
  span: number;
}

export interface HomeRowLayout {
  id: string;
  sections: HomeSectionLayout[];
}

export interface LyricScalePrefs {
  portrait: number;
  landscape: number;
}

export interface PlayerPrefs {
  discSize: PlayerDiscSize;
  showProgressArc: boolean;
  showTools: boolean;
  showVolRail: boolean;
  showLyricsByDefault: boolean;
  lyricAlign: PlayerLyricAlign;
  lyricWeight: PlayerLyricWeight;
  backgroundOpacity: number;
  lyricLineGap: number;
  spinDisc: boolean;
  wordByWordLyrics: boolean;
}

export interface HomePrefs {
  sectionOrder: HomeSectionId[];
  rows: HomeRowLayout[];
  hiddenSections: HomeSectionId[];
  playlistStyle: HomePlaylistStyle;
  columns: number;
  cardSize: HomeCardSize;
  heroSize: "compact" | "default" | "large";
  showQuickActions: boolean;
  roundArt: boolean;
  wallpaper: HomeWallpaperPrefs;
}

export interface LibraryPrefs {
  pinnedPlaylistIds: string[];
  offlinePlaylistPinned: boolean;
  cardScale: number;
  density: "compact" | "comfortable";
  showPinnedLabel: boolean;
  showSubtitles: boolean;
}

export interface DockPrefs {
  labels: boolean;
  landscapeLabels: boolean;
  size: number;
  miniSize: number;
  width: number;
}

export interface DivinePreferences {
  lyricScale: LyricScalePrefs;
  player: PlayerPrefs;
  home: HomePrefs;
  library: LibraryPrefs;
  dock: DockPrefs;
}

const PREFS_KEY = "divine.preferences.v1";
const LEGACY_LYRIC_SCALE_KEY = "divine.lyrics.scale";
const EVENT_NAME = "divine:preferences";

const HOME_SECTIONS: HomeSectionId[] = ["hero", "playlists", "recent", "featured", "offline"];
const HOME_SPAN_MIN = 1;
const HOME_SPAN_MAX = 12;

function defaultHomeRows(): HomeRowLayout[] {
  return HOME_SECTIONS.map((id, index) => ({
    id: `row-${index + 1}`,
    sections: [{ id, span: HOME_SPAN_MAX }],
  }));
}

export const DEFAULT_PREFERENCES: DivinePreferences = {
  lyricScale: { portrait: 1, landscape: 1 },
  player: {
    discSize: "medium",
    showProgressArc: true,
    showTools: true,
    showVolRail: true,
    showLyricsByDefault: true,
    lyricAlign: "left",
    lyricWeight: "bold",
    backgroundOpacity: 0.9,
    lyricLineGap: 1,
    spinDisc: true,
    wordByWordLyrics: true,
  },
  home: {
    sectionOrder: [...HOME_SECTIONS],
    rows: defaultHomeRows(),
    hiddenSections: [],
    playlistStyle: "grid",
    columns: 2,
    cardSize: "cozy",
    heroSize: "default",
    showQuickActions: true,
    roundArt: false,
    wallpaper: {
      enabled: false,
      imageId: null,
      blur: 0,
      opacity: 0.9,
      dim: 0.35,
      scale: 1.04,
      fit: "cover",
      dynamic: false,
      dynamicOpacity: 0.75,
    },
  },
  library: {
    pinnedPlaylistIds: [],
    offlinePlaylistPinned: true,
    cardScale: 1,
    density: "comfortable",
    showPinnedLabel: true,
    showSubtitles: true,
  },
  dock: {
    labels: true,
    landscapeLabels: true,
    size: 1,
    miniSize: 1,
    width: 1,
  },
};

function clamp(value: unknown, min: number, max: number, fallback: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function clampLyricScale(value: unknown, fallback = 1): number {
  const n = clamp(value, 0.7, 2, fallback);
  return Math.round(n * 10) / 10;
}

function asBool(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function asEnum<T extends string>(value: unknown, options: readonly T[], fallback: T): T {
  return typeof value === "string" && (options as readonly string[]).includes(value) ? (value as T) : fallback;
}

function normalizeHomeRows(rawRows: unknown, order: HomeSectionId[]): HomeRowLayout[] {
  if (!Array.isArray(rawRows) || rawRows.length === 0) {
    return order.map((id, index) => ({
      id: `row-${index + 1}`,
      sections: [{ id, span: HOME_SPAN_MAX }],
    }));
  }

  const usedRowIds = new Set<string>();
  let nextRowNumber = 1;
  const makeRowId = () => {
    let id = `row-${nextRowNumber++}`;
    while (usedRowIds.has(id)) id = `row-${nextRowNumber++}`;
    usedRowIds.add(id);
    return id;
  };
  const uniqueId = (preferred: unknown) => {
    const candidate = typeof preferred === "string" && preferred.trim() ? preferred.trim() : "";
    if (candidate && !usedRowIds.has(candidate)) {
      usedRowIds.add(candidate);
      return candidate;
    }
    return makeRowId();
  };

  const parsed: HomeRowLayout[] = [];
  const seen = new Set<HomeSectionId>();

  for (const rawRow of rawRows) {
    if (!rawRow || typeof rawRow !== "object") continue;
    const rowInput = rawRow as Record<string, unknown>;
    const rowId = uniqueId(rowInput.id);
    const sections: HomeSectionLayout[] = [];
    const rawSections = Array.isArray(rowInput.sections) ? rowInput.sections : [];
    for (const rawSection of rawSections) {
      if (!rawSection || typeof rawSection !== "object") continue;
      const sectionInput = rawSection as Record<string, unknown>;
      const id = sectionInput.id as HomeSectionId;
      if (!HOME_SECTIONS.includes(id) || seen.has(id)) continue;
      seen.add(id);
      sections.push({
        id,
        span: Math.round(clamp(sectionInput.span, HOME_SPAN_MIN, HOME_SPAN_MAX, HOME_SPAN_MAX)),
      });
    }
    parsed.push({ id: rowId, sections });
  }

  if (parsed.length === 0) {
    return order.map((id, index) => ({
      id: `row-${index + 1}`,
      sections: [{ id, span: HOME_SPAN_MAX }],
    }));
  }

  const infoById = new Map<HomeSectionId, { span: number; rowId: string }>();
  for (const row of parsed) {
    for (const section of row.sections) {
      infoById.set(section.id, { span: section.span, rowId: row.id });
    }
  }
  for (const id of order) {
    if (!infoById.has(id)) infoById.set(id, { span: HOME_SPAN_MAX, rowId: makeRowId() });
  }

  const flattened = parsed.flatMap((row) => row.sections.map((section) => section.id));
  const orderMatches =
    flattened.length === order.length && flattened.every((id, index) => id === order[index]);

  if (orderMatches) {
    for (const id of order) {
      if (!parsed.some((row) => row.sections.some((section) => section.id === id))) {
        const info = infoById.get(id);
        if (info) parsed[parsed.length - 1]?.sections.push({ id, span: info.span });
      }
    }
    return parsed;
  }

  const rebuilt: HomeRowLayout[] = [];
  const rebuiltIds = new Set<string>();
  let currentSourceRowId: string | null = null;
  let currentRow: HomeRowLayout | null = null;
  for (const id of order) {
    const info = infoById.get(id);
    if (!info) continue;
    if (!currentRow || currentSourceRowId !== info.rowId) {
      let rowId = info.rowId;
      let suffix = 2;
      while (rebuiltIds.has(rowId)) {
        rowId = `${info.rowId}-${suffix++}`;
      }
      rebuiltIds.add(rowId);
      currentRow = { id: rowId, sections: [] };
      rebuilt.push(currentRow);
      currentSourceRowId = info.rowId;
    }
    currentRow.sections.push({ id, span: info.span });
  }
  return rebuilt;
}

function normalizePreferences(raw: unknown): DivinePreferences {
  const input = raw && typeof raw === "object" ? (raw as Record<string, any>) : {};
  const lyric = input.lyricScale && typeof input.lyricScale === "object" ? input.lyricScale : {};
  const player = input.player && typeof input.player === "object" ? input.player : {};
  const home = input.home && typeof input.home === "object" ? input.home : {};
  const library = input.library && typeof input.library === "object" ? input.library : {};
  const dock = input.dock && typeof input.dock === "object" ? input.dock : {};

  const orderRaw = Array.isArray(home.sectionOrder) ? home.sectionOrder : [];
  const order: HomeSectionId[] = [];
  for (const id of orderRaw) {
    if (HOME_SECTIONS.includes(id as HomeSectionId) && !order.includes(id as HomeSectionId)) {
      order.push(id as HomeSectionId);
    }
  }
  for (const id of HOME_SECTIONS) {
    if (!order.includes(id)) order.push(id);
  }
  const hidden = Array.isArray(home.hiddenSections)
    ? Array.from(
        new Set(
          home.hiddenSections.filter((id: unknown): id is HomeSectionId =>
            HOME_SECTIONS.includes(id as HomeSectionId),
          ),
        ),
      )
    : [];
  const rows = normalizeHomeRows(home.rows, order);
  const wallpaperRaw = home.wallpaper && typeof home.wallpaper === "object" ? home.wallpaper : {};
  const wallpaperDefaults = DEFAULT_PREFERENCES.home.wallpaper;
  const round2 = (value: unknown, min: number, max: number, fallback: number) =>
    Math.round(clamp(value, min, max, fallback) * 100) / 100;
  const wallpaper: HomeWallpaperPrefs = {
    enabled: asBool(wallpaperRaw.enabled, wallpaperDefaults.enabled),
    imageId:
      typeof wallpaperRaw.imageId === "string" && wallpaperRaw.imageId.trim()
        ? wallpaperRaw.imageId.trim().slice(0, 80)
        : null,
    blur: Math.round(clamp(wallpaperRaw.blur, 0, 30, wallpaperDefaults.blur) * 10) / 10,
    opacity: round2(wallpaperRaw.opacity, 0, 1, wallpaperDefaults.opacity),
    dim: round2(wallpaperRaw.dim, 0, 0.9, wallpaperDefaults.dim),
    scale: round2(wallpaperRaw.scale, 1, 1.6, wallpaperDefaults.scale),
    fit: asEnum(wallpaperRaw.fit, ["cover", "contain"] as const, wallpaperDefaults.fit),
    dynamic: asBool(wallpaperRaw.dynamic, wallpaperDefaults.dynamic),
    dynamicOpacity: round2(wallpaperRaw.dynamicOpacity, 0, 1, wallpaperDefaults.dynamicOpacity),
  };
  const pinned = Array.isArray(library.pinnedPlaylistIds)
    ? Array.from(new Set(library.pinnedPlaylistIds.filter((id: unknown): id is string => typeof id === "string" && id.length > 0)))
    : [];

  return {
    lyricScale: {
      portrait: clampLyricScale(lyric.portrait, DEFAULT_PREFERENCES.lyricScale.portrait),
      landscape: clampLyricScale(lyric.landscape, DEFAULT_PREFERENCES.lyricScale.landscape),
    },
    player: {
      discSize: asEnum(player.discSize, ["small", "medium", "large"] as const, DEFAULT_PREFERENCES.player.discSize),
      showProgressArc: asBool(player.showProgressArc, DEFAULT_PREFERENCES.player.showProgressArc),
      showTools: asBool(player.showTools, DEFAULT_PREFERENCES.player.showTools),
      showVolRail: asBool(player.showVolRail, DEFAULT_PREFERENCES.player.showVolRail),
      showLyricsByDefault: asBool(player.showLyricsByDefault, DEFAULT_PREFERENCES.player.showLyricsByDefault),
      lyricAlign: asEnum(player.lyricAlign, ["left", "center"] as const, DEFAULT_PREFERENCES.player.lyricAlign),
      lyricWeight: asEnum(player.lyricWeight, ["regular", "bold"] as const, DEFAULT_PREFERENCES.player.lyricWeight),
      backgroundOpacity: Math.round(clamp(player.backgroundOpacity, 0.3, 1, DEFAULT_PREFERENCES.player.backgroundOpacity) * 100) / 100,
      lyricLineGap: Math.round(clamp(player.lyricLineGap, 0.8, 1.4, DEFAULT_PREFERENCES.player.lyricLineGap) * 100) / 100,
      spinDisc: asBool(player.spinDisc, DEFAULT_PREFERENCES.player.spinDisc),
      wordByWordLyrics: asBool(player.wordByWordLyrics, DEFAULT_PREFERENCES.player.wordByWordLyrics),
    },
    home: {
      sectionOrder: order,
      rows,
      hiddenSections: hidden,
      playlistStyle: asEnum(home.playlistStyle, ["grid", "list"] as const, DEFAULT_PREFERENCES.home.playlistStyle),
      columns: Math.round(clamp(home.columns, 1, 4, DEFAULT_PREFERENCES.home.columns)),
      cardSize: asEnum(home.cardSize, ["compact", "cozy", "spacious"] as const, DEFAULT_PREFERENCES.home.cardSize),
      heroSize: asEnum(home.heroSize, ["compact", "default", "large"] as const, DEFAULT_PREFERENCES.home.heroSize),
      showQuickActions: asBool(home.showQuickActions, DEFAULT_PREFERENCES.home.showQuickActions),
      roundArt: asBool(home.roundArt, DEFAULT_PREFERENCES.home.roundArt),
      wallpaper,
    },
    library: {
      pinnedPlaylistIds: pinned,
      offlinePlaylistPinned: asBool(library.offlinePlaylistPinned, DEFAULT_PREFERENCES.library.offlinePlaylistPinned),
      cardScale: Math.round(clamp(library.cardScale, 0.85, 1.25, DEFAULT_PREFERENCES.library.cardScale) * 100) / 100,
      density: asEnum(library.density, ["compact", "comfortable"] as const, DEFAULT_PREFERENCES.library.density),
      showPinnedLabel: asBool(library.showPinnedLabel, DEFAULT_PREFERENCES.library.showPinnedLabel),
      showSubtitles: asBool(library.showSubtitles, DEFAULT_PREFERENCES.library.showSubtitles),
    },
    dock: {
      labels: asBool(dock.labels, DEFAULT_PREFERENCES.dock.labels),
      landscapeLabels: asBool(
        dock.landscapeLabels,
        DEFAULT_PREFERENCES.dock.landscapeLabels,
      ),
      size: Math.round(clamp(dock.size, 0.8, 1.2, DEFAULT_PREFERENCES.dock.size) * 100) / 100,
      miniSize: Math.round(clamp(dock.miniSize, 0.8, 1.3, DEFAULT_PREFERENCES.dock.miniSize) * 100) / 100,
      width: Math.round(clamp(dock.width, 0.75, 1.2, DEFAULT_PREFERENCES.dock.width) * 100) / 100,
    },
  };
}

export function readPreferences(): DivinePreferences {
  if (typeof window === "undefined") return normalizePreferences(DEFAULT_PREFERENCES);
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    let parsed: unknown = null;
    if (raw) {
      parsed = JSON.parse(raw);
    } else {
      const legacy = window.localStorage.getItem(LEGACY_LYRIC_SCALE_KEY);
      if (legacy !== null) {
        const value = clampLyricScale(legacy, 1);
        parsed = { lyricScale: { portrait: value, landscape: value } };
      }
    }
    return normalizePreferences(parsed);
  } catch {
    return normalizePreferences(DEFAULT_PREFERENCES);
  }
}

export function writePreferences(next: DivinePreferences) {
  if (typeof window === "undefined") return;
  const normalized = normalizePreferences(next);
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(normalized));
    window.localStorage.setItem(LEGACY_LYRIC_SCALE_KEY, String(normalized.lyricScale.portrait));
  } catch {
    /* storage unavailable: keep in-memory state in callers */
  }
  window.dispatchEvent(new CustomEvent<DivinePreferences>(EVENT_NAME, { detail: normalized }));
}

export function updatePreferences(updater: (current: DivinePreferences) => DivinePreferences): DivinePreferences {
  const next = normalizePreferences(updater(readPreferences()));
  writePreferences(next);
  return next;
}

export function resetPreferences(): DivinePreferences {
  const next = normalizePreferences(DEFAULT_PREFERENCES);
  writePreferences(next);
  return next;
}

export function subscribePreferences(listener: (prefs: DivinePreferences) => void): () => void {
  if (typeof window === "undefined") return () => {};
  const onLocal = (event: Event) => {
    listener(normalizePreferences((event as CustomEvent).detail));
  };
  const onStorage = (event: StorageEvent) => {
    if (event.key === PREFS_KEY || event.key === LEGACY_LYRIC_SCALE_KEY) {
      listener(readPreferences());
    }
  };
  window.addEventListener(EVENT_NAME, onLocal);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(EVENT_NAME, onLocal);
    window.removeEventListener("storage", onStorage);
  };
}

export function playerDiscScale(size: PlayerDiscSize): number {
  return size === "small" ? 0.82 : size === "large" ? 1.16 : 1;
}
