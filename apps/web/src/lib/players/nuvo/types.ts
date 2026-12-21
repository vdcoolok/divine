// Shared surface prop shapes for the Nuvo player port.
// Source: https://github.com/Ziuziuk-Denys/Nuvo (local reference /home/vd/projects/Nuvo)

export type NuvoRepeatMode = "off" | "all" | "one";

export interface NuvoTrack {
  id: string;
  title: string;
  /** Single artist string, or supply `artists` like Nuvo's track model. */
  artist?: string;
  artists?: string[];
  album?: string;
  /** Nuvo names artwork `coverUrl`; `artwork` is accepted for Divine surfaces. */
  coverUrl?: string;
  artwork?: string;
  durationMs?: number;
  /** Optional source metadata used by Songs You Can Watch. */
  videoUrl?: string;
  watchUrl?: string;
  videoTitle?: string;
  source?: string;
  year?: number;
}

export interface NuvoWord {
  fromMs: number;
  toMs: number;
  /** Keeps its trailing space, so joining the words gives the line. */
  text: string;
  background?: boolean;
}

export interface NuvoLyricLine {
  fromMs: number;
  toMs: number;
  text: string;
  words?: NuvoWord[];
  companion?: boolean;
  instrumental?: boolean;
}

export interface NuvoLyricsInput {
  lines?: NuvoLyricLine[];
  plainText?: string | null;
  synced?: boolean;
  wordTimed?: boolean;
  status?: "idle" | "loading" | "ready" | "instrumental" | "none" | "error";
  offsetMs?: number;
  /** Provider versions (lrclib, whisper-base, user, ...). */
  versions?: Array<{ provider: string; label?: string | null; syncLevel?: string; quality?: number; made?: string }>;
  activeVersion?: string | null;
  made?: "written" | "timed" | null;
  error?: string | null;
}

export interface NuvoPlayerProps {
  track: NuvoTrack | null;
  queue?: NuvoTrack[];
  playing?: boolean;
  positionMs?: number;
  durationMs?: number;
  volume?: number;
  lyrics?: NuvoLyricsInput | NuvoLyricLine[] | string | null;
  liked?: boolean;
  shuffle?: boolean;
  repeat?: NuvoRepeatMode;
  attribution?: string;
  /** Optional initial lyric offset in ms. */
  offsetMs?: number;
  romanize?: (text: string) => string | null;
  /** Existing Nuvo lyric-mode override; otherwise read from localStorage. */
  highlightMode?: "line" | "word" | "fill" | "step";
  controlsMode?: "fade" | "always";
  /** Start in the stage view (visual scene) instead of karaoke. */
  stage?: boolean;
  /** Customization values persisted from Settings. */
  surfaceCustomization?: Record<string, unknown>;
  /** Close button and Escape/F are active when supplied. */
  onClose?: () => void;
  onMinimize?: () => void;
  onMaximize?: () => void;
  onPlayPause?: () => void;
  onNext?: () => void;
  onPrev?: () => void;
  onSeek?: (positionMs: number) => void;
  onSelectTrack?: (index: number, track: NuvoTrack) => void;
  onVolumeChange?: (volume: number) => void;
  onToggleLike?: (liked: boolean) => void;
  onDislike?: (track: NuvoTrack, scope?: "exact" | "work" | "artist") => void;
  onShuffleChange?: (shuffle: boolean) => void;
  onRepeatChange?: (repeat: NuvoRepeatMode) => void;
  onLyricsChange?: (content: string, info: { format: "lrc" | "plain" | "ttml"; synced: boolean; wordTimed: boolean }) => void;
  onOffsetChange?: (offsetMs: number) => void;
  /** Extras entry points; buttons appear in the bottom tools when supplied. */
  onOpenProfiles?: () => void;
  onOpenWatch?: () => void;
  onOpenLyricsMaker?: () => void;
  /** Called when the first-run Scene/Karaoke choice or settings change. */
  onLookChange?: (look: { preset: string; mode: "light" | "dark"; stage: boolean }) => void;
}

export interface NuvoLayoutBox {
  x: number;
  y: number;
  w: number;
  h: number;
  radius?: string;
}

export interface NuvoLyricsLayout {
  x: number;
  width: number;
  fontSize: number;
  activeColor: string;
  inactiveColor: string;
  scrollRatio: number;
}

export interface NuvoLayout {
  scale: number;
  cover: NuvoLayoutBox;
  lyrics: NuvoLyricsLayout;
}

export interface NuvoSettingsProps {
  open?: boolean;
  onClose?: () => void;
  onLookChange?: (look: { preset: string; mode: "light" | "dark"; stage: boolean }) => void;
}

export type NuvoProfileSettings = {
  preset?: string;
  mode?: "light" | "dark" | "system";
  highlightMode?: "line" | "word" | "fill" | "step";
  lyricsOffsetMs?: number;
  volume?: number;
  shuffle?: boolean;
  repeat?: NuvoRepeatMode;
  romanized?: boolean;
};

export type NuvoProfileEntry = {
  id: string;
  name: string;
  tiles: string[];
  settings?: NuvoProfileSettings;
};

export type NuvoProfilesSettings = {
  active: string;
  askAtStart: boolean;
  list: NuvoProfileEntry[];
};

export type NuvoWatchTrack = NuvoTrack & {
  videoUrl?: string;
  watchUrl?: string;
  videoTitle?: string;
  durationMs?: number;
  tags?: string[];
};
