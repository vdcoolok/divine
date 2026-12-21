// ReChord player surface definition and public types.
// Source: https://github.com/dabestakoh/ReChord (local reference /home/vd/projects/ReChord)
// Ported look & behaviour from sharedUi/.../ui/player/* and shared/.../data/settings/PlayerEnums.kt.

import type { Component } from "svelte";
import ReChordPlayer from "./ReChordPlayer.svelte";

export type ReChordThemeMode = "SYSTEM" | "LIGHT" | "DARK";
export type NowPlayingLayout = "DEFAULT" | "VINYL" | "POSTER" | "TAPE_DECK";
export type PlayerTheme = "DEFAULT" | "LEGACY" | "SIMPLE";
export type LyricsStyle = "DEFAULT" | "MOTION" | "WAVE" | "LIFT" | "PLAIN";
export type RepeatMode = "OFF" | "ALL" | "ONE";
export type LayoutMode = "auto" | "portrait" | "landscape" | "desktop";
export type LastPlayerScreen = "MAIN" | "LYRICS" | "QUEUE";

export type VinylColorMode = "BLACK" | "ALBUM" | "CUSTOM";
export type VinylFinish =
  | "PLAIN" | "TRANSLUCENT" | "SMOKED" | "MARBLED" | "SWIRL" | "GALAXY"
  | "SPLATTER" | "SPLIT" | "COLOR_IN_COLOR" | "SHIMMER" | "METALLIC"
  | "GLITTER" | "PICTURE_DISC" | "PINWHEEL" | "TRI_COLOR" | "GOLD_RECORD";

export type ReelFinish = "ALUMINUM" | "BLACK" | "GOLD" | "CHROME" | "SMOKED";
export type ReelColorMode = "NATURAL" | "ALBUM" | "CUSTOM";
export type TapeColor = "BROWN" | "BLACK";
export type ReelCover = "CENTER" | "WHOLE_REEL" | "FULL";

export interface ReChordTrack {
  id?: string;
  title: string;
  artist: string;
  album?: string;
  albumArtist?: string;
  artworkUrl?: string | null;
  /** Looping Spotify Canvas / Apple motion artwork clip. */
  canvasUrl?: string | null;
  /** Music-video surface, when the track has one. */
  videoUrl?: string | null;
  durationMs?: number;
  bestPartMs?: number | null;
  liked?: boolean;
  /** "Playing from" source label for the status caption. */
  source?: string | null;
  /** Album / artist identifiers for navigation events. */
  albumId?: string | null;
  artistId?: string | null;
  /** Multiple artist credit entries, matching ReChord's Song.artists. */
  artists?: { id?: string | null; name: string }[];
  /** Codec / bitrate / sample rate text for nerd stats. */
  codec?: string | null;
  bitrateKbps?: number | null;
  sampleRateHz?: number | null;
}

export interface ReChordLyricWord {
  t: number;
  end: number;
  text: string;
}

export interface ReChordLyricLine {
  /** Start time in ms; null for unsynced lines. */
  t: number | null;
  end?: number | null;
  text: string;
  words?: ReChordLyricWord[];
  /** Translation line hung under the original. */
  translation?: string | null;
  /** Romanization line hung under the original. */
  romanization?: string | null;
}

export interface ReChordLyrics {
  synced: boolean;
  lines: ReChordLyricLine[];
  source?: string;
  provider?: string;
  label?: string;
}

export interface ReChordPalette {
  primary: string;
  onPrimary: string;
  background: string;
  surface: string;
  surfaceVariant: string;
  onSurface: string;
  onSurfaceVariant: string;
  outline: string;
  /** Artwork-derived player accent (LocalPlayerAccent). */
  accent: string;
  /** Mesh / blob colours, bottom to top. */
  mesh: [string, string, string, string];
}

export type ReChordCustomizationValue = string | number | boolean | null;

export interface ReChordCustomizationOption {
  id: string;
  label: string;
  group: "Appearance" | "Player" | "Layout" | "Lyrics" | "Artwork" | "Controls" | "Vinyl" | "Tape Deck" | "Queue";
  type: "toggle" | "select" | "range" | "number" | "color";
  default: ReChordCustomizationValue;
  options?: { value: string; label: string }[];
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  description?: string;
}

export type ReChordCustomizationState = Record<string, ReChordCustomizationValue> & {
  themeMode: ReChordThemeMode;
  nowPlayingLayout: NowPlayingLayout;
  playerTheme: PlayerTheme;
  lyricsStyle: LyricsStyle;
  vinylColorMode: VinylColorMode;
  vinylFinish: VinylFinish;
  vinylCustomColor: string;
  vinylSecondaryColor: string;
  reelFinish: ReelFinish;
  reelColorMode: ReelColorMode;
  reelCustomColor: string;
  tapeColor: TapeColor;
  reelCover: ReelCover;
  fullBleedArtwork: boolean;
  portraitCoverArt: boolean;
  showTotalDuration: boolean;
  hideVolumeBar: boolean;
  hideSongStatus: boolean;
  hidePlayerHandle: boolean;
  hideLyricsPreview: boolean;
  syncedLyrics: boolean;
  lyricsBlur: boolean;
  lyricsEffects: boolean;
  lyricsOffsetMs: number;
  showActionRail: boolean;
  showQueueHistory: boolean;
  showNerdStats: boolean;
  showBestPart: boolean;
  reduceAnimation: boolean;
};

export interface ReChordPlayerProps {
  track: ReChordTrack | null;
  queue?: ReChordTrack[];
  queueIndex?: number;
  isPlaying?: boolean;
  isLoading?: boolean;
  positionMs?: number;
  durationMs?: number;
  volume?: number;
  lyrics?: ReChordLyrics | null;
  lyricsOffsetMs?: number;
  lyricsLoading?: boolean;
  lyricsUnavailable?: boolean;
  shuffleEnabled?: boolean;
  repeatMode?: RepeatMode;
  autoplayEnabled?: boolean;
  /** Who selected the current track in Listen Together. */
  playedBy?: string | null;
  /** "Playing from" source label. */
  playOrigin?: string | null;
  isLiked?: boolean;
  layout?: LayoutMode;
  themeMode?: ReChordThemeMode | null;
  settings?: Partial<ReChordCustomizationState>;
  palette?: Partial<ReChordPalette> | null;
  /** Initial screen when opening straight into lyrics or queue. */
  initialScreen?: LastPlayerScreen;
  /** Render an inline settings drawer; false folds it into the parent picker. */
  showCustomizationPanel?: boolean;
  /** Generic callback handlers. Aliases kept for host compatibility. */
  onPlay?: () => void;
  onPause?: () => void;
  onNext?: () => void;
  onPrev?: () => void;
  onPrevious?: () => void;
  onSeek?: (positionMs: number) => void;
  onSeekFinished?: (positionMs: number) => void;
  onVolumeChange?: (volume: number) => void;
  onSelectTrack?: (index: number, track: ReChordTrack) => void;
  onToggleShuffle?: () => void;
  onCycleRepeat?: () => void;
  onToggleAutoplay?: () => void;
  onToggleLike?: (liked: boolean) => void;
  onOpenLyrics?: () => void;
  onOpenQueue?: () => void;
  onOpenAlbum?: (albumId: string) => void;
  onOpenArtist?: (artistId: string | null, artistName: string) => void;
  onShare?: () => void;
  onClose?: () => void;
  onBestPart?: (positionMs: number) => void;
  onProviderChange?: () => void;
  onTranslateLyrics?: () => void;
  onRomanizeLyrics?: () => void;
  onCustomizationChange?: (settings: ReChordCustomizationState) => void;
  /** Unified emit hook: play/pause/next/prev/seek/select/volume/layout/theme/... */
  emit?: (event: string, detail?: unknown) => void;
}

export interface PlayerSurfaceDef {
  id: string;
  name: string;
  sourceRepo: string;
  sourcePath: string;
  attribution: string;
  license: string;
  description: string;
  supportedModes: string[];
  supportedThemes: string[];
  customizations: ReChordCustomizationOption[];
  component: Component<any>;
}

export const RECHORD_CUSTOMIZATIONS: ReChordCustomizationOption[] = [
  {
    id: "themeMode",
    label: "App theme",
    group: "Appearance",
    type: "select",
    default: "DARK",
    options: [
      { value: "SYSTEM", label: "System" },
      { value: "LIGHT", label: "Light" },
      { value: "DARK", label: "Dark" },
    ],
  },
  {
    id: "nowPlayingLayout",
    label: "Now Playing layout",
    group: "Layout",
    type: "select",
    default: "DEFAULT",
    options: [
      { value: "DEFAULT", label: "Default — artwork + expressive lyrics" },
      { value: "VINYL", label: "Vinyl — spinning record + tonearm" },
      { value: "POSTER", label: "Poster — full-bleed art + curved wave" },
      { value: "TAPE_DECK", label: "Tape Deck — dual reels + action rail" },
    ],
  },
  {
    id: "playerTheme",
    label: "Player theme",
    group: "Appearance",
    type: "select",
    default: "DEFAULT",
    options: [
      { value: "DEFAULT", label: "Default — artwork mesh" },
      { value: "LEGACY", label: "Legacy — four drifting blobs" },
      { value: "SIMPLE", label: "Simple — blurred cover" },
    ],
  },
  {
    id: "lyricsStyle",
    label: "Lyrics style",
    group: "Lyrics",
    type: "select",
    default: "MOTION",
    options: [
      { value: "DEFAULT", label: "Default — rise + bloom" },
      { value: "MOTION", label: "Motion — rise + bloom" },
      { value: "WAVE", label: "Wave — bloom + shimmer" },
      { value: "LIFT", label: "Lift — rise only" },
      { value: "PLAIN", label: "Plain — no effects" },
    ],
  },
  { id: "reduceAnimation", label: "Reduce animation", group: "Appearance", type: "toggle", default: false },
  { id: "fullBleedArtwork", label: "Full-bleed artwork", group: "Artwork", type: "toggle", default: true },
  { id: "portraitCoverArt", label: "Portrait 3:4 cover crop", group: "Artwork", type: "toggle", default: false },
  { id: "hideSongStatus", label: "Hide Playing from / Played by caption", group: "Player", type: "toggle", default: false },
  { id: "hidePlayerHandle", label: "Hide top drag handle", group: "Player", type: "toggle", default: false },
  { id: "hideLyricsPreview", label: "Hide one-line lyric preview", group: "Lyrics", type: "toggle", default: false },
  { id: "syncedLyrics", label: "Time-synced lyrics", group: "Lyrics", type: "toggle", default: true },
  { id: "lyricsBlur", label: "Blur unfocused lyric lines", group: "Lyrics", type: "toggle", default: true },
  { id: "lyricsEffects", label: "Expressive lyric effects (rise/bloom/shimmer)", group: "Lyrics", type: "toggle", default: true },
  {
    id: "lyricsOffsetMs",
    label: "Lyrics offset",
    group: "Lyrics",
    type: "range",
    default: 0,
    min: -10000,
    max: 10000,
    step: 50,
    unit: "ms",
    description: "Positive delays lyrics; negative brings them forward.",
  },
  { id: "showTotalDuration", label: "Show total duration", group: "Player", type: "toggle", default: false },
  { id: "hideVolumeBar", label: "Hide volume slider", group: "Controls", type: "toggle", default: false },
  { id: "showActionRail", label: "Vertical action rail", group: "Controls", type: "toggle", default: true },
  { id: "showQueueHistory", label: "Show queue history", group: "Queue", type: "toggle", default: false },
  { id: "showNerdStats", label: "Codec / bitrate stats", group: "Player", type: "toggle", default: false },
  { id: "showBestPart", label: "Best Part button", group: "Player", type: "toggle", default: true },
  {
    id: "vinylColorMode",
    label: "Vinyl colour source",
    group: "Vinyl",
    type: "select",
    default: "BLACK",
    options: [
      { value: "BLACK", label: "Black" },
      { value: "ALBUM", label: "Album palette" },
      { value: "CUSTOM", label: "Custom colour" },
    ],
  },
  {
    id: "vinylFinish",
    label: "Vinyl finish",
    group: "Vinyl",
    type: "select",
    default: "PLAIN",
    options: [
      { value: "PLAIN", label: "Plain" },
      { value: "TRANSLUCENT", label: "Translucent" },
      { value: "SMOKED", label: "Smoked" },
      { value: "MARBLED", label: "Marbled" },
      { value: "SWIRL", label: "Swirl" },
      { value: "GALAXY", label: "Galaxy" },
      { value: "SPLATTER", label: "Splatter" },
      { value: "SPLIT", label: "Split" },
      { value: "COLOR_IN_COLOR", label: "Colour in colour" },
      { value: "SHIMMER", label: "Shimmer" },
      { value: "METALLIC", label: "Metallic" },
      { value: "GLITTER", label: "Glitter" },
      { value: "PICTURE_DISC", label: "Picture disc" },
      { value: "PINWHEEL", label: "Pinwheel" },
      { value: "TRI_COLOR", label: "Tri-colour" },
      { value: "GOLD_RECORD", label: "Gold record" },
    ],
  },
  { id: "vinylCustomColor", label: "Vinyl custom colour", group: "Vinyl", type: "color", default: "#275C79" },
  { id: "vinylSecondaryColor", label: "Vinyl secondary colour", group: "Vinyl", type: "color", default: "#B2478E" },
  {
    id: "reelFinish",
    label: "Reel finish",
    group: "Tape Deck",
    type: "select",
    default: "ALUMINUM",
    options: [
      { value: "ALUMINUM", label: "Aluminum" },
      { value: "BLACK", label: "Black" },
      { value: "GOLD", label: "Gold" },
      { value: "CHROME", label: "Chrome" },
      { value: "SMOKED", label: "Smoked" },
    ],
  },
  {
    id: "reelColorMode",
    label: "Reel colour source",
    group: "Tape Deck",
    type: "select",
    default: "NATURAL",
    options: [
      { value: "NATURAL", label: "Natural finish" },
      { value: "ALBUM", label: "Album palette" },
      { value: "CUSTOM", label: "Custom colour" },
    ],
  },
  { id: "reelCustomColor", label: "Reel custom colour", group: "Tape Deck", type: "color", default: "#33668D" },
  {
    id: "tapeColor",
    label: "Tape colour",
    group: "Tape Deck",
    type: "select",
    default: "BROWN",
    options: [
      { value: "BROWN", label: "Brown" },
      { value: "BLACK", label: "Black" },
    ],
  },
  {
    id: "reelCover",
    label: "Reel album cover",
    group: "Tape Deck",
    type: "select",
    default: "CENTER",
    options: [
      { value: "CENTER", label: "Supply reel centre only" },
      { value: "WHOLE_REEL", label: "Whole reel face (windows open)" },
      { value: "FULL", label: "Solid cover discs" },
    ],
  },
  {
    id: "layoutMode",
    label: "Host layout hint",
    group: "Layout",
    type: "select",
    default: "auto",
    options: [
      { value: "auto", label: "Auto" },
      { value: "portrait", label: "Portrait" },
      { value: "landscape", label: "Landscape" },
      { value: "desktop", label: "Desktop" },
    ],
  },
];

export const RECHORD_DEFAULT_CUSTOMIZATIONS = Object.fromEntries(
  RECHORD_CUSTOMIZATIONS.map((option) => [option.id, option.default]),
) as ReChordCustomizationState;

export const RECHORD_SURFACE: PlayerSurfaceDef = {
  id: "rechord",
  name: "ReChord",
  sourceRepo: "https://github.com/dabestakoh/ReChord",
  sourcePath:
    "sharedUi/src/jvmSharedMain/kotlin/com/music/bitchord/ui/player + shared/src/jvmSharedMain/kotlin/com/music/bitchord/data/settings/PlayerEnums.kt",
  attribution: "ReChord by dabestakoh (dabestakoh/ReChord, GPL-3.0; fork of BitChord by Kushagra Singh) — Default, Vinyl, Poster and Tape Deck layouts, themes, lyric styles and controls ported 1:1.",
  license: "GPL-3.0",
  description:
    "ReChord's Now Playing suite: Default artwork+mesh, Vinyl record with 16 finishes, Poster full-bleed with curved wave rim, Tape Deck dual reels with 5 finishes and cover modes; Default/Legacy/Simple themes; Default/Motion/Wave/Lift/Plain lyric styles; synced expressive lyrics, vertical action rail, queue, lyrics and two-pane landscape/desktop player.",
  supportedModes: ["portrait", "landscape", "desktop"],
  supportedThemes: [
    "DARK",
    "LIGHT",
    "SYSTEM",
    "nowPlayingLayout:DEFAULT",
    "nowPlayingLayout:VINYL",
    "nowPlayingLayout:POSTER",
    "nowPlayingLayout:TAPE_DECK",
    "playerTheme:DEFAULT",
    "playerTheme:LEGACY",
    "playerTheme:SIMPLE",
    "lyricsStyle:DEFAULT",
    "lyricsStyle:MOTION",
    "lyricsStyle:WAVE",
    "lyricsStyle:LIFT",
    "lyricsStyle:PLAIN",
  ],
  customizations: RECHORD_CUSTOMIZATIONS,
  component: ReChordPlayer,
};

export { ReChordPlayer };
export default RECHORD_SURFACE;
