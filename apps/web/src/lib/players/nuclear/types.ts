export type NuclearRepeatMode = 'off' | 'all' | 'one';
export type NuclearPanel = 'player' | 'lyrics' | 'queue';
export type NuclearLyricsType = 'wordSynced' | 'lineSynced' | 'plain' | 'instrumental';

export interface NuclearTrack {
  id?: string;
  title: string;
  artist?: string;
  artists?: Array<{ name: string } | string>;
  album?: string;
  artworkUrl?: string;
  coverUrl?: string;
  durationMs?: number;
  explicit?: boolean;
  source?: { provider?: string; id?: string };
}

export interface NuclearQueueItem {
  id?: string;
  track: NuclearTrack;
  status?: 'success' | 'loading' | 'error' | string;
  addedAtIso?: string;
}

export interface NuclearLyricsSegment {
  text: string;
  startMs?: number;
  endMs?: number;
  ruby?: string;
}

export interface NuclearLyricsAnnotation {
  type?: 'romanization' | 'translation' | string;
  language?: string;
  text: string;
}

export interface NuclearLyricsLine {
  startMs?: number;
  endMs?: number;
  text?: string;
  segments?: NuclearLyricsSegment[];
  background?: NuclearLyricsSegment[];
  annotations?: NuclearLyricsAnnotation[];
  translation?: string;
  romanization?: string;
  vocalistIds?: string[];
}

export interface NuclearLyricsSection {
  label?: string;
  lines: NuclearLyricsLine[];
}

export interface NuclearLyricsVocalist {
  id: string;
  name: string;
  type?: string;
}

export interface NuclearLyrics {
  type?: NuclearLyricsType;
  source?: string;
  providerId?: string;
  providerName?: string;
  sections?: NuclearLyricsSection[];
  lines?: NuclearLyricsLine[];
  text?: string;
  plain?: string;
  metadata?: {
    vocalists?: NuclearLyricsVocalist[];
    language?: string;
    [key: string]: unknown;
  };
  vocalists?: NuclearLyricsVocalist[];
}

export interface NuclearLyricSource {
  id: string;
  name: string;
  type: NuclearLyricsType;
  lyrics?: NuclearLyrics;
}

export interface NuclearThemeVars {
  [key: string]: string;
}

export interface NuclearAdvancedTheme {
  version: 2;
  name: string;
  author?: string;
  description?: string;
  tags?: string[];
  palette?: [string, string, string, string];
  vars?: NuclearThemeVars;
  dark?: NuclearThemeVars;
}

export interface NuclearOptions {
  theme: string;
  dark: boolean;
  advancedTheme: NuclearAdvancedTheme | null;
  customVars: NuclearThemeVars;
  lyrics: {
    textSize: 0 | 1 | 2;
    autoScroll: boolean;
    offsetMs: number;
    showToolbar: boolean;
    showSourcePicker: boolean;
  };
  playback: {
    shuffle: boolean;
    repeat: NuclearRepeatMode;
    discovery: boolean;
    discoveryVariety: number;
    volume: number;
    muted: boolean;
    skipSeconds: number;
    crossfadeMs: number;
  };
  showDiscovery: boolean;
  showFavorite: boolean;
  showVolume: boolean;
  showLyricsButton: boolean;
  showQueueButton: boolean;
  panel: NuclearPanel;
}

export interface NuclearCustomizationOption {
  id: string;
  label: string;
  group: string;
  type: 'select' | 'toggle' | 'range' | 'number' | 'theme-json' | 'stepper' | 'text';
  default: unknown;
  options?: Array<{ value: string; label: string }>;
  min?: number;
  max?: number;
  step?: number;
  description?: string;
}

export interface NuclearSurfaceProps {
  track?: NuclearTrack | null;
  isPlaying?: boolean;
  positionMs?: number;
  durationMs?: number;
  queue?: NuclearQueueItem[];
  queueIndex?: number;
  lyrics?: NuclearLyrics | null;
  lyricsSources?: NuclearLyricSource[];
  selectedLyricsSourceId?: string;
  isLoading?: boolean;
  isBuffering?: boolean;
  hasLyricsProviders?: boolean;
  panel?: NuclearPanel;
  theme?: string;
  dark?: boolean;
  advancedTheme?: NuclearAdvancedTheme | null;
  options?: Partial<NuclearOptions>;
  isFavorite?: boolean;
  class?: string;
  onplay?: () => void;
  onpause?: () => void;
  onnext?: () => void;
  onprev?: () => void;
  onseek?: (positionMs: number) => void;
  ontoggleplay?: () => void;
  onvolumechange?: (volume: number) => void;
  onshufflechange?: (enabled: boolean) => void;
  onrepeatchange?: (mode: NuclearRepeatMode) => void;
  ondiscoverychange?: (enabled: boolean) => void;
  onselecttrack?: (index: number, item: NuclearQueueItem) => void;
  onremovefromqueue?: (index: number) => void;
  onclearqueue?: () => void;
  onselectlyricssource?: (sourceId: string) => void;
  onpanelchange?: (panel: NuclearPanel) => void;
  onfavorite?: (track: NuclearTrack | null) => void;
  onbrowseplugins?: () => void;
  onthemechange?: (themeId: string, dark: boolean) => void;
}

export const NUCLEAR_DEFAULT_OPTIONS: NuclearOptions = {
  theme: 'nuclear:default',
  dark: false,
  advancedTheme: null,
  customVars: {},
  lyrics: {
    textSize: 1,
    autoScroll: true,
    offsetMs: 0,
    showToolbar: true,
    showSourcePicker: true,
  },
  playback: {
    shuffle: false,
    repeat: 'off',
    discovery: false,
    discoveryVariety: 0.5,
    volume: 1,
    muted: false,
    skipSeconds: 5,
    crossfadeMs: 0,
  },
  showDiscovery: true,
  showFavorite: true,
  showVolume: true,
  showLyricsButton: true,
  showQueueButton: true,
  panel: 'player',
};

export function mergeNuclearOptions(partial?: Partial<NuclearOptions> | null): NuclearOptions {
  const p = partial ?? {};
  return {
    ...NUCLEAR_DEFAULT_OPTIONS,
    ...p,
    customVars: { ...NUCLEAR_DEFAULT_OPTIONS.customVars, ...(p.customVars ?? {}) },
    advancedTheme: p.advancedTheme === undefined ? NUCLEAR_DEFAULT_OPTIONS.advancedTheme : p.advancedTheme,
    lyrics: {
      ...NUCLEAR_DEFAULT_OPTIONS.lyrics,
      ...(p.lyrics ?? {}),
    },
    playback: {
      ...NUCLEAR_DEFAULT_OPTIONS.playback,
      ...(p.playback ?? {}),
    },
  };
}

export function nuclearTrackTitle(track: NuclearTrack | null | undefined, fallback = 'No track playing'): string {
  if (!track) return fallback;
  return track.title || fallback;
}

export function nuclearTrackArtist(track: NuclearTrack | null | undefined): string {
  if (!track) return '';
  if (track.artist) return track.artist;
  if (!track.artists || track.artists.length === 0) return '';
  return track.artists
    .map((artist) => (typeof artist === 'string' ? artist : artist?.name ?? ''))
    .filter(Boolean)
    .join(', ');
}

export function nuclearTrackArtwork(track: NuclearTrack | null | undefined): string | undefined {
  if (!track) return undefined;
  return track.artworkUrl ?? track.coverUrl;
}

export function nuclearFormatTime(seconds: number, forceSign = false): string {
  if (!Number.isFinite(seconds)) return '0:00';
  const sign = seconds < 0 ? '-' : forceSign && seconds > 0 ? '' : '';
  const abs = Math.abs(Math.floor(seconds));
  const minutes = Math.floor(abs / 60);
  const secs = abs % 60;
  const hours = Math.floor(minutes / 60);
  if (hours > 0) {
    const mins = minutes % 60;
    return `${sign}${hours}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${sign}${minutes}:${String(secs).padStart(2, '0')}`;
}

export function nuclearFormatOffset(offsetMs: number): string {
  const value = offsetMs / 1000;
  if (value === 0) return '0.0 s';
  const sign = value > 0 ? '+' : '-';
  return `${sign}${Math.abs(value).toFixed(1)} s`;
}

export const NUCLEAR_CUSTOMIZATION_OPTIONS: NuclearCustomizationOption[] = [
  {
    id: 'theme',
    label: 'Theme',
    group: 'appearance',
    type: 'select',
    default: NUCLEAR_DEFAULT_OPTIONS.theme,
    options: [
      { value: 'nuclear:default', label: 'Default' },
      { value: 'nuclear:aurora', label: 'Aurora' },
      { value: 'nuclear:ember', label: 'Ember' },
      { value: 'nuclear:lagoon', label: 'Lagoon' },
      { value: 'nuclear:arctic-moss', label: 'Arctic Moss' },
    ],
    description: 'Bundled basic themes from packages/themes/src/basic.',
  },
  {
    id: 'dark',
    label: 'Dark mode',
    group: 'appearance',
    type: 'toggle',
    default: NUCLEAR_DEFAULT_OPTIONS.dark,
    description: 'core theme.dark setting; applies the dark palette and dark gradients.',
  },
  {
    id: 'advancedTheme',
    label: 'Advanced theme (JSON v2)',
    group: 'appearance',
    type: 'theme-json',
    default: null,
    description:
      'JSON v2 theme with vars/dark maps using CSS custom property names without the leading --.',
  },
  {
    id: 'customVars',
    label: 'Custom CSS variables',
    group: 'appearance',
    type: 'text',
    default: {},
    description: 'Raw CSS custom properties applied on the surface root.',
  },
  { id: 'lyrics.textSize', label: 'Lyrics text size', group: 'lyrics', type: 'stepper', default: 1, min: 0, max: 2 },
  { id: 'lyrics.autoScroll', label: 'Auto-scroll', group: 'lyrics', type: 'toggle', default: true },
  { id: 'lyrics.offsetMs', label: 'Lyrics offset (ms)', group: 'lyrics', type: 'stepper', default: 0, min: -30000, max: 30000, step: 100 },
  { id: 'lyrics.showToolbar', label: 'Show lyrics toolbar', group: 'lyrics', type: 'toggle', default: true },
  { id: 'lyrics.showSourcePicker', label: 'Show lyrics source picker', group: 'lyrics', type: 'toggle', default: true },
  { id: 'playback.shuffle', label: 'Shuffle', group: 'playback', type: 'toggle', default: false },
  {
    id: 'playback.repeat',
    label: 'Repeat',
    group: 'playback',
    type: 'select',
    default: 'off',
    options: [
      { value: 'off', label: 'Off' },
      { value: 'all', label: 'All' },
      { value: 'one', label: 'One' },
    ],
  },
  { id: 'playback.discovery', label: 'Discovery', group: 'playback', type: 'toggle', default: false },
  { id: 'playback.discoveryVariety', label: 'Discovery variety', group: 'playback', type: 'range', default: 0.5, min: 0, max: 1, step: 0.05 },
  { id: 'playback.volume', label: 'Volume', group: 'playback', type: 'range', default: 1, min: 0, max: 1, step: 0.01 },
  { id: 'playback.muted', label: 'Muted', group: 'playback', type: 'toggle', default: false },
  { id: 'playback.skipSeconds', label: 'Skip seconds', group: 'playback', type: 'number', default: 5, min: 1, max: 60, step: 1 },
  { id: 'playback.crossfadeMs', label: 'Crossfade (ms)', group: 'playback', type: 'number', default: 0, min: 0, max: 5000, step: 50 },
  { id: 'showDiscovery', label: 'Show discovery button', group: 'player-bar', type: 'toggle', default: true },
  { id: 'showFavorite', label: 'Show favorite button', group: 'player-bar', type: 'toggle', default: true },
  { id: 'showVolume', label: 'Show volume', group: 'player-bar', type: 'toggle', default: true },
  { id: 'showLyricsButton', label: 'Show lyrics button', group: 'player-bar', type: 'toggle', default: true },
  { id: 'showQueueButton', label: 'Show queue button', group: 'player-bar', type: 'toggle', default: true },
  {
    id: 'panel',
    label: 'Active panel',
    group: 'player-bar',
    type: 'select',
    default: 'player',
    options: [
      { value: 'player', label: 'Player' },
      { value: 'lyrics', label: 'Lyrics' },
      { value: 'queue', label: 'Queue' },
    ],
  },
];
