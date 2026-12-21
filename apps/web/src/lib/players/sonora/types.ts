export type SonoraPlayerBarLayout = 'classic' | 'centered' | 'compact' | 'minimal';
export type SonoraPlayerBarIsland = 'off' | 'wide' | 'fits';
export type SonoraRounding = 'square' | 'subtle' | 'rounded' | 'round';
export type SonoraRowSize = 'compact' | 'regular' | 'spacious';
export type SonoraPageWidth = 'centered' | 'wide';
export type SonoraFullscreenControlsAutohide = 'automatic' | 'always-hidden' | 'always-shown';
export type SonoraVisualizerStyle = 'none' | 'bars' | 'wave' | 'both';
export type SonoraAsideTab = 'lyrics' | 'queue';
export type SonoraShellMode = 'workspace' | 'fullscreen' | 'mini';
export type SonoraRepeatMode = 'off' | 'all' | 'one';

export interface SonoraTrack {
  id?: string;
  title: string;
  artist?: string;
  artists?: string[];
  album?: string;
  artworkUrl?: string;
  coverUrl?: string;
  durationMs?: number;
  explicit?: boolean;
  source?: string;
  liked?: boolean;
}

export interface SonoraQueueItem {
  id?: string;
  track: SonoraTrack;
  status?: 'idle' | 'loading' | 'ready' | 'error' | string;
  addedBy?: string;
}

export interface SonoraLyricWord {
  text: string;
  startMs?: number;
  endMs?: number;
  startTime?: number;
  endTime?: number;
}

export interface SonoraLyricLine {
  text?: string;
  startMs?: number;
  endMs?: number;
  startTime?: number;
  endTime?: number;
  words?: SonoraLyricWord[];
  romanization?: string;
  translation?: string;
  /** Instrumental marker line (no text, timing only). */
  instrumental?: boolean;
}

export interface SonoraLyricsCredits {
  source?: string;
  provider?: string;
  attribution?: string;
  submitter?: string;
  writers?: string[];
}

export interface SonoraLyrics {
  lines?: SonoraLyricLine[];
  plainText?: string;
  synced?: boolean;
  wordSynced?: boolean;
  romanized?: boolean;
  credits?: SonoraLyricsCredits;
  instrumental?: boolean;
  source?: string;
}

export interface SonoraThemeOverrides {
  colors?: Record<string, string>;
  radius?: number;
  fontSize?: number;
}

export interface SonoraOptions {
  theme: string;
  adaptiveTheme: boolean;
  ambient: boolean;
  ambientMotion: boolean;
  rounding: SonoraRounding;
  rowSize: SonoraRowSize;
  pageWidth: SonoraPageWidth;
  fontSize: number;
  interfaceScale: number;
  blur: boolean;
  fullscreenControlsAutohide: SonoraFullscreenControlsAutohide;
  backdrops: boolean;
  playerBar: {
    layout: SonoraPlayerBarLayout;
    island: SonoraPlayerBarIsland;
    islandPage: boolean;
    transparent: boolean;
    timeLeft: boolean;
  };
  visualizer: {
    enabled: boolean;
    style: SonoraVisualizerStyle;
    absolute: boolean;
  };
  lyrics: {
    enabled: boolean;
    preferWordSynced: boolean;
    karaoke: boolean;
    blur: boolean;
    scrollPlain: boolean;
    romanized: boolean;
    panelScale: number;
    fullscreenScale: number;
  };
  playback: {
    shuffle: boolean;
    repeat: SonoraRepeatMode;
    volume: number;
    muted: boolean;
    skipSeconds: number;
    sponsorBlock: boolean;
    gapless: boolean;
    normalisation: boolean;
  };
  shell: SonoraShellMode;
  panel: SonoraAsideTab;
  showQueue: boolean;
  autoplaySimilar: boolean;
}

export interface SonoraCustomizationOption {
  id: string;
  label: string;
  group: string;
  type: 'select' | 'toggle' | 'range' | 'number' | 'stepper';
  default: unknown;
  options?: Array<{ value: string; label: string }>;
  min?: number;
  max?: number;
  step?: number;
  description?: string;
}

export interface SonoraSurfaceProps {
  track?: SonoraTrack | null;
  isPlaying?: boolean;
  positionMs?: number;
  durationMs?: number;
  queue?: SonoraQueueItem[];
  queueIndex?: number;
  lyrics?: SonoraLyrics | null;
  isLoading?: boolean;
  isBuffering?: boolean;
  liked?: boolean;
  volume?: number;
  options?: Partial<SonoraOptions>;
  shell?: SonoraShellMode;
  panel?: SonoraAsideTab;
  artworkTint?: string | null;
  showSettings?: boolean;
  class?: string;
  onplay?: () => void;
  onpause?: () => void;
  onnext?: () => void;
  onprev?: () => void;
  onseek?: (positionMs: number) => void;
  ontoggleplay?: () => void;
  onshufflechange?: (enabled: boolean) => void;
  onrepeatchange?: (mode: SonoraRepeatMode) => void;
  onvolumechange?: (volume: number) => void;
  onliketoggle?: (track: SonoraTrack | null) => void;
  onselecttrack?: (index: number, item: SonoraQueueItem) => void;
  onremovefromqueue?: (index: number) => void;
  onclearqueue?: () => void;
  onshellchange?: (shell: SonoraShellMode) => void;
  onpanelchange?: (panel: SonoraAsideTab) => void;
  onoptionschange?: (next: SonoraOptions) => void;
  oncreditsclick?: (credits: SonoraLyricsCredits) => void;
}

export const SONORA_DEFAULT_OPTIONS: SonoraOptions = {
  theme: 'dark',
  adaptiveTheme: false,
  ambient: true,
  ambientMotion: true,
  rounding: 'rounded',
  rowSize: 'regular',
  pageWidth: 'centered',
  fontSize: 14,
  interfaceScale: 1,
  blur: true,
  fullscreenControlsAutohide: 'automatic',
  backdrops: true,
  playerBar: {
    layout: 'classic',
    island: 'off',
    islandPage: true,
    transparent: true,
    timeLeft: false,
  },
  visualizer: {
    enabled: true,
    style: 'wave',
    absolute: false,
  },
  lyrics: {
    enabled: true,
    preferWordSynced: true,
    karaoke: true,
    blur: true,
    scrollPlain: true,
    romanized: true,
    panelScale: 1,
    fullscreenScale: 1,
  },
  playback: {
    shuffle: false,
    repeat: 'off',
    volume: 1,
    muted: false,
    skipSeconds: 5,
    sponsorBlock: false,
    gapless: true,
    normalisation: false,
  },
  shell: 'workspace',
  panel: 'lyrics',
  showQueue: true,
  autoplaySimilar: true,
};

export function mergeSonoraOptions(partial?: Partial<SonoraOptions> | null): SonoraOptions {
  const p = partial ?? {};
  return {
    ...SONORA_DEFAULT_OPTIONS,
    ...p,
    playerBar: { ...SONORA_DEFAULT_OPTIONS.playerBar, ...(p.playerBar ?? {}) },
    visualizer: { ...SONORA_DEFAULT_OPTIONS.visualizer, ...(p.visualizer ?? {}) },
    lyrics: { ...SONORA_DEFAULT_OPTIONS.lyrics, ...(p.lyrics ?? {}) },
    playback: { ...SONORA_DEFAULT_OPTIONS.playback, ...(p.playback ?? {}) },
  };
}

export function sonoraTrackTitle(track: SonoraTrack | null | undefined, fallback = 'Nothing playing'): string {
  if (!track) return fallback;
  return track.title || fallback;
}

export function sonoraTrackArtists(track: SonoraTrack | null | undefined): string[] {
  if (!track) return [];
  if (track.artists && track.artists.length > 0) return track.artists.filter(Boolean);
  return track.artist ? [track.artist] : [];
}

export function sonoraTrackArtist(track: SonoraTrack | null | undefined): string {
  return sonoraTrackArtists(track).join(', ');
}

export function sonoraTrackArtwork(track: SonoraTrack | null | undefined): string | undefined {
  if (!track) return undefined;
  return track.artworkUrl ?? track.coverUrl;
}

export function sonoraFormatTime(seconds: number, roundDown = true): string {
  if (!Number.isFinite(seconds)) return '0:00';
  const sign = seconds < 0 ? '-' : '';
  const abs = Math.abs(seconds);
  const whole = roundDown ? Math.floor(abs) : Math.round(abs);
  const minutes = Math.floor(whole / 60);
  const secs = whole % 60;
  const hours = Math.floor(minutes / 60);
  if (hours > 0) {
    const mins = minutes % 60;
    return `${sign}${hours}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${sign}${minutes}:${String(secs).padStart(2, '0')}`;
}

export function sonoraFormatTimeLeft(remainingSeconds: number): string {
  return `-${sonoraFormatTime(Math.max(0, remainingSeconds))}`;
}

export const SONORA_CUSTOMIZATION_OPTIONS: SonoraCustomizationOption[] = [
  {
    id: 'theme',
    label: 'Theme',
    group: 'Appearance',
    type: 'select',
    default: 'dark',
    options: [
      { value: 'dark', label: 'Dark (Sonora default)' },
      { value: 'light', label: 'Light (Sonora default)' },
      { value: 'catppuccin-latte', label: 'Catppuccin Latte' },
      { value: 'catppuccin-frappe', label: 'Catppuccin Frappé' },
      { value: 'catppuccin-macchiato', label: 'Catppuccin Macchiato' },
      { value: 'catppuccin-mocha', label: 'Catppuccin Mocha' },
      { value: 'rose-pine-dawn', label: 'Rosé Pine Dawn' },
      { value: 'rose-pine-main', label: 'Rosé Pine Main' },
      { value: 'rose-pine-moon', label: 'Rosé Pine Moon' },
      { value: 'gruvbox-light', label: 'Gruvbox Light' },
      { value: 'gruvbox-light-hard', label: 'Gruvbox Light Hard' },
      { value: 'gruvbox-dark', label: 'Gruvbox Dark' },
      { value: 'gruvbox-dark-hard', label: 'Gruvbox Dark Hard' },
      { value: 'solarized-light', label: 'Solarized Light' },
      { value: 'solarized-dark', label: 'Solarized Dark' },
      { value: 'nord', label: 'Nord' },
      { value: 'dracula', label: 'Dracula' },
    ],
    description: 'Built-in dark/light palettes plus the 15 bundled Sonora theme JSONs.',
  },
  { id: 'adaptiveTheme', label: 'Adaptive theme from cover', group: 'Appearance', type: 'toggle', default: false },
  { id: 'ambient', label: 'Ambient backdrop', group: 'Appearance', type: 'toggle', default: true },
  { id: 'ambientMotion', label: 'Ambient motion', group: 'Appearance', type: 'toggle', default: true },
  {
    id: 'rounding',
    label: 'Corners',
    group: 'Appearance',
    type: 'select',
    default: 'rounded',
    options: [
      { value: 'square', label: 'Square' },
      { value: 'subtle', label: 'Subtle' },
      { value: 'rounded', label: 'Rounded' },
      { value: 'round', label: 'Round' },
    ],
  },
  {
    id: 'rowSize',
    label: 'Row height',
    group: 'Appearance',
    type: 'select',
    default: 'regular',
    options: [
      { value: 'compact', label: 'Compact' },
      { value: 'regular', label: 'Regular' },
      { value: 'spacious', label: 'Spacious' },
    ],
  },
  {
    id: 'pageWidth',
    label: 'Page width',
    group: 'Appearance',
    type: 'select',
    default: 'centered',
    options: [
      { value: 'centered', label: 'Centered' },
      { value: 'wide', label: 'Wide' },
    ],
  },
  { id: 'fontSize', label: 'Font size', group: 'Appearance', type: 'range', default: 14, min: 10, max: 24, step: 1 },
  { id: 'interfaceScale', label: 'Interface scale', group: 'Appearance', type: 'range', default: 1, min: 0.5, max: 2, step: 0.1 },
  { id: 'blur', label: 'Blur UI (frosted treatments)', group: 'Appearance', type: 'toggle', default: true },
  {
    id: 'fullscreenControlsAutohide',
    label: 'Fullscreen controls',
    group: 'Appearance',
    type: 'select',
    default: 'automatic',
    options: [
      { value: 'automatic', label: 'Automatic' },
      { value: 'always-shown', label: 'Always shown' },
      { value: 'always-hidden', label: 'Always hidden' },
    ],
  },
  { id: 'backdrops', label: 'Hero backdrops', group: 'Appearance', type: 'toggle', default: true },

  {
    id: 'playerBar.layout',
    label: 'Player bar layout',
    group: 'Player bar',
    type: 'select',
    default: 'classic',
    options: [
      { value: 'classic', label: 'Classic' },
      { value: 'centered', label: 'Centered' },
      { value: 'compact', label: 'Compact' },
      { value: 'minimal', label: 'Minimal' },
    ],
  },
  {
    id: 'playerBar.island',
    label: 'Island',
    group: 'Player bar',
    type: 'select',
    default: 'off',
    options: [
      { value: 'off', label: 'Off' },
      { value: 'wide', label: 'Wide windows' },
      { value: 'fits', label: 'When it fits' },
    ],
  },
  { id: 'playerBar.islandPage', label: 'Center island on page', group: 'Player bar', type: 'toggle', default: true },
  { id: 'playerBar.transparent', label: 'Transparent player bar', group: 'Player bar', type: 'toggle', default: true },
  { id: 'playerBar.timeLeft', label: 'Show time left', group: 'Player bar', type: 'toggle', default: false },

  { id: 'visualizer.enabled', label: 'Visualizer', group: 'Visualizer', type: 'toggle', default: true },
  {
    id: 'visualizer.style',
    label: 'Visualizer style',
    group: 'Visualizer',
    type: 'select',
    default: 'wave',
    options: [
      { value: 'none', label: 'None' },
      { value: 'bars', label: 'Bars' },
      { value: 'wave', label: 'Wave' },
      { value: 'both', label: 'Both' },
    ],
  },
  { id: 'visualizer.absolute', label: 'Visualizer at own level', group: 'Visualizer', type: 'toggle', default: false },

  { id: 'lyrics.enabled', label: 'Show lyrics', group: 'Lyrics', type: 'toggle', default: true },
  { id: 'lyrics.preferWordSynced', label: 'Prioritize word-synced lyrics', group: 'Lyrics', type: 'toggle', default: true },
  { id: 'lyrics.karaoke', label: 'Karaoke word-by-word highlight', group: 'Lyrics', type: 'toggle', default: true },
  { id: 'lyrics.blur', label: 'Blur inactive lines', group: 'Lyrics', type: 'toggle', default: true },
  { id: 'lyrics.scrollPlain', label: 'Auto-scroll plain lyrics', group: 'Lyrics', type: 'toggle', default: true },
  { id: 'lyrics.romanized', label: 'Romanized lyrics', group: 'Lyrics', type: 'toggle', default: true },
  { id: 'lyrics.panelScale', label: 'Lyrics size in panel', group: 'Lyrics', type: 'range', default: 1, min: 0.6, max: 2, step: 0.05 },
  { id: 'lyrics.fullscreenScale', label: 'Lyrics size in Now playing', group: 'Lyrics', type: 'range', default: 1, min: 0.6, max: 2, step: 0.05 },

  { id: 'playback.shuffle', label: 'Shuffle', group: 'Playback', type: 'toggle', default: false },
  {
    id: 'playback.repeat',
    label: 'Repeat',
    group: 'Playback',
    type: 'select',
    default: 'off',
    options: [
      { value: 'off', label: 'Off' },
      { value: 'all', label: 'All' },
      { value: 'one', label: 'One' },
    ],
  },
  { id: 'playback.volume', label: 'Volume', group: 'Playback', type: 'range', default: 1, min: 0, max: 1, step: 0.01 },
  { id: 'playback.muted', label: 'Mute', group: 'Playback', type: 'toggle', default: false },
  { id: 'playback.skipSeconds', label: 'Skip seconds', group: 'Playback', type: 'number', default: 5, min: 1, max: 60, step: 1 },
  { id: 'playback.sponsorBlock', label: 'SponsorBlock', group: 'Playback', type: 'toggle', default: false },
  { id: 'playback.gapless', label: 'Gapless playback', group: 'Playback', type: 'toggle', default: true },
  { id: 'playback.normalisation', label: 'Volume normalisation', group: 'Playback', type: 'toggle', default: false },
  { id: 'autoplaySimilar', label: 'Autoplay similar tracks', group: 'Playback', type: 'toggle', default: true },

  {
    id: 'shell',
    label: 'Shell',
    group: 'Surface',
    type: 'select',
    default: 'workspace',
    options: [
      { value: 'workspace', label: 'Workspace player bar' },
      { value: 'fullscreen', label: 'Now playing / fullscreen' },
      { value: 'mini', label: 'Mini player' },
    ],
  },
  {
    id: 'panel',
    label: 'Aside panel',
    group: 'Surface',
    type: 'select',
    default: 'lyrics',
    options: [
      { value: 'lyrics', label: 'Lyrics' },
      { value: 'queue', label: 'Queue' },
    ],
  },
];
