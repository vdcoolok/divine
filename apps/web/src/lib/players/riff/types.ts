// Shared surface prop shapes for the Riff player port.

export interface RiffWord {
  fromMs: number;
  toMs: number;
  text: string;
}

export interface RiffLyricLine {
  fromMs: number;
  toMs?: number;
  text: string;
  words?: RiffWord[];
}

export interface RiffLyricsInput {
  lines?: RiffLyricLine[];
  plainText?: string;
  synced?: boolean;
  wordTimed?: boolean;
}

export interface RiffTrack {
  id?: string;
  title: string;
  artist?: string;
  album?: string;
  artwork?: string;
  durationMs?: number;
}

export interface RiffPlayerProps {
  track: RiffTrack | null;
  queue?: RiffTrack[];
  playing?: boolean;
  positionMs?: number;
  durationMs?: number;
  volume?: number;
  lyrics?: RiffLyricsInput | RiffLyricLine[] | string | null;
  attribution?: string;
  /** Customization values persisted from Settings. */
  surfaceSettings?: Record<string, unknown>;
  onPlayPause?: () => void;
  onNext?: () => void;
  onPrev?: () => void;
  onSeek?: (positionMs: number) => void;
  onSelectTrack?: (index: number, track: RiffTrack) => void;
  onVolumeChange?: (volume: number) => void;
}

export interface RiffLyricViewProps {
  lines: RiffLyricLine[];
  plainText?: string;
  synced?: boolean;
  wordTimed?: boolean;
  positionMs: number;
  playing: boolean;
  mode: "line" | "word";
  wordStyle: "gradient" | "words";
  ease: string;
  speed: number;
  gradientTightness: number;
  karaokeWords: boolean;
  autoscroll: boolean;
  align: "left" | "center";
  offsetMs: number;
  reduceMotion: boolean;
  onSeek?: (positionMs: number) => void;
}

export interface RiffVisualizerProps {
  style: "bars" | "wave" | "swift";
  playing: boolean;
  positionMs: number;
  sensitivity: number;
  smooth: number;
  connected: boolean;
  primary: string;
  secondary: string;
}
