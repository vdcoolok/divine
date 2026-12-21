// Liner player surface — prop, track, lyric, theme and overlay contracts.
// Ported from the Liner desktop client (https://github.com/tryliner/desktop).

export const LINER_ATTRIBUTION =
  "Liner · github.com/tryliner/desktop · source-available license";

export type LinerVariant = "fullscreen" | "overlay";

export type ThemeMode = "system" | "light" | "dark";
export type MiniPlayerStyle = "default" | "rounded";
export type OverlayPosition = "top-left" | "top-center" | "top-right";
export type RepeatMode = "off" | "all" | "one";
export type AccentColor = string;

export interface LinerTrack {
  id?: string;
  title: string;
  artist?: string;
  artists?: string;
  album?: string;
  coverUrl?: string | null;
  cover?: string | null;
  artwork?: string | null;
  thumbnail?: string | null;
  durationMs?: number;
  duration_ms?: number;
  explicit?: boolean;
  liked?: boolean;
  artistId?: string;
  /** loopback/texture only: local files never show the like button or artist link */
  isLocal?: boolean;
}

export interface LinerLyricWord {
  t: number;
  end?: number | null;
  text: string;
}

export interface LinerLyricLine {
  t: number | null;
  end?: number | null;
  text: string;
  words?: LinerLyricWord[];
  background?: LinerLyricLine[];
  translation?: string;
  romanization?: string;
  isInstrumental?: boolean;
  agent?: string;
}

export interface LinerLyricsObject {
  synced?: boolean;
  lines: LinerLyricLine[];
  source?: string;
  provider?: string;
}

export type LinerLyricsInput =
  | LinerLyricsObject
  | LinerLyricLine[]
  | string
  | null
  | undefined;

/** One normalized line in the canvas renderer's model (timing in milliseconds). */
export interface CanvasLyricWord {
  t: number;
  end: number;
  text: string;
}

export interface CanvasLyricLine {
  /** line start; null for untimed lines */
  startMs: number | null;
  /** line end when known; used for scroll/exit timing */
  endMs: number | null;
  text: string;
  words: CanvasLyricWord[];
  /** extra background/vocal lines (harmonies, translations) */
  background: CanvasLyricLine[];
  subtitle?: string | null;
  isInstrumental: boolean;
  align: "start" | "center" | "end";
  rtl: boolean;
}

export interface CanvasLyrics {
  lines: CanvasLyricLine[];
  timed: boolean;
  wordLevel: boolean;
}

export interface OverlayLyricWord {
  /** start and end, ms into the track (lyrics offset already applied) */
  t: number;
  e: number;
  text: string;
}

export interface OverlayLyricLine {
  t: number;
  /** empty for an instrumental break */
  text: string;
  words?: OverlayLyricWord[];
}

export interface OverlayLyrics {
  trackId: string;
  /** every sung line has word timings */
  wordLevel: boolean;
  lines: OverlayLyricLine[];
}

export interface OverlaySettings {
  enabled: boolean;
  position: OverlayPosition;
  shortcut: string;
  autoShowOnMinimize: boolean;
  alwaysOnTop: boolean;
  autoShowOnBlur: boolean;
  rememberPosition: boolean;
  showLyrics: boolean;
  openMainOnDoubleClick: boolean;
  mascot: boolean;
  mascotUnlocked: boolean;
}

export type LinerLocale = "en" | "ru" | "uk";

export interface LinerOptions {
  theme: ThemeMode;
  accent: AccentColor;
  miniPlayerStyle: MiniPlayerStyle;
  /** AppearanceTab: popups grow out of the button that opened them */
  popupMorph: boolean;
  /** Electron AppearanceTab option; exposed in the port settings surface */
  rememberWindowBounds: boolean;
  /** library sidebar prefs exposed by the Appearance tab */
  sidebarShowCached: boolean;
  sidebarShowLocal: boolean;
  sidebarPinnedOnly: boolean;
  /** language selection from the Appearance tab */
  locale: LinerLocale;
  overlay: OverlaySettings;
  /** canvas lyrics tuning, mapped from the fullscreen lyrics setup */
  lyricsFog: boolean;
  lyricsGlow: boolean;
  lyricsBackground: boolean;
  lyricsOffsetMs: number;
}

export const DEFAULT_OVERLAY_SETTINGS: OverlaySettings = {
  enabled: true,
  position: "top-center",
  shortcut: "Alt+Shift+O",
  autoShowOnMinimize: true,
  alwaysOnTop: true,
  autoShowOnBlur: false,
  rememberPosition: false,
  showLyrics: true,
  openMainOnDoubleClick: true,
  mascot: false,
  mascotUnlocked: false,
};

export const DEFAULT_LINER_OPTIONS: LinerOptions = {
  theme: "system",
  accent: "mono",
  miniPlayerStyle: "default",
  popupMorph: true,
  rememberWindowBounds: false,
  sidebarShowCached: true,
  sidebarShowLocal: true,
  sidebarPinnedOnly: false,
  locale: "en",
  overlay: { ...DEFAULT_OVERLAY_SETTINGS },
  lyricsFog: true,
  lyricsGlow: true,
  lyricsBackground: true,
  lyricsOffsetMs: 0,
};

export interface LinerPlayerProps {
  variant?: LinerVariant;
  track?: LinerTrack | null;
  queue?: LinerTrack[];
  queueIndex?: number;
  playing?: boolean;
  loading?: boolean;
  positionMs?: number;
  durationMs?: number;
  /** linear playback gain 0..1 (Divine appState.volume); UI uses the squared slider curve */
  volume?: number;
  lyrics?: LinerLyricsInput;
  lyricsLoading?: boolean;
  lyricsError?: string | null;
  liked?: boolean;
  likedTrackIds?: string[];
  shuffle?: boolean;
  repeat?: RepeatMode;
  reducedMotion?: boolean;
  isLandscape?: boolean;
  /** render the Kawarp WebGL backdrop when available */
  effectsReady?: boolean;
  attribution?: string;
  initialOptions?: Partial<LinerOptions>;
  /** open the customization panel on mount */
  settingsOpen?: boolean;
  /** overlay visibility (used by the overlay variant's slide-in/out) */
  overlayVisible?: boolean;
  onPlayPause?: () => void;
  onNext?: () => void;
  onPrev?: () => void;
  onSeek?: (positionMs: number) => void;
  onSeekBy?: (deltaMs: number) => void;
  onVolumeChange?: (gain: number) => void;
  onLike?: (track: LinerTrack) => void;
  onShuffle?: () => void;
  onRepeat?: () => void;
  onClose?: () => void;
  onOpenMain?: () => void;
  onOverlayAction?: (action: string, payload?: Record<string, unknown>) => void;
  onSelectTrack?: (index: number, track: LinerTrack) => void;
  onToggleVariant?: (variant: LinerVariant) => void;
}
