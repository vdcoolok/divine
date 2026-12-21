// Mochy Music player port — complete prop, style and customization model.
// Mirrors constants/PreferenceKeys.kt enums plus ui/player style options.

export const MOCHY_ATTRIBUTION =
  "Mochy Music · github.com/realidkroo/Mochy-Music · GPL-3.0";

export type PlayerStyle =
  | "FLAGSHIP"
  | "TURNTABLE"
  | "VIDEO"
  | "IPOD"
  | "POSTER"
  | "TIMELINE"
  | "LYRICS"
  | "BEDSIDE"
  | "BEDSIDE_TILES"
  | "MODULE";

export const PLAYER_STYLES: PlayerStyle[] = [
  "FLAGSHIP",
  "TURNTABLE",
  "VIDEO",
  "IPOD",
  "POSTER",
  "TIMELINE",
  "LYRICS",
  "BEDSIDE",
  "BEDSIDE_TILES",
  "MODULE",
];

/** Legacy ids from older installs, mapped the way PreferenceKeys does. */
export function normalizePlayerStyle(raw: string | null | undefined): PlayerStyle {
  const key = (raw ?? "").trim().toUpperCase();
  if (key === "SIMPLE" || key === "SIMPLE_COMPACT") return "TIMELINE";
  if (key === "LYRICS_ABSTRACT") return "LYRICS";
  if (key === "DEFAULT" || key === "CLASSIC") return "FLAGSHIP";
  if ((PLAYER_STYLES as string[]).includes(key)) return key as PlayerStyle;
  return "FLAGSHIP";
}

export const PLAYER_STYLE_META: Record<
  PlayerStyle,
  { label: string; description: string; mobile: boolean; landscape: boolean }
> = {
  FLAGSHIP: {
    label: "Flagship",
    description: "Frosted cover fade, moving cover colours, transport and bottom bar.",
    mobile: true,
    landscape: true,
  },
  TURNTABLE: {
    label: "Turntable",
    description: "The flagship with a record, disc label and tonearm.",
    mobile: true,
    landscape: true,
  },
  VIDEO: {
    label: "Video",
    description: "Sideways video playback with panes, ambient edges and lyric overlay.",
    mobile: true,
    landscape: true,
  },
  IPOD: {
    label: "iPod",
    description: "Click-wheel iPod body, screen and Cover Flow.",
    mobile: true,
    landscape: true,
  },
  POSTER: {
    label: "Poster",
    description: "Giant circular cover art, riding title and visualizer room.",
    mobile: true,
    landscape: true,
  },
  TIMELINE: {
    label: "Timeline",
    description: "The song as time: oversized elapsed clock, split progress and transport.",
    mobile: true,
    landscape: true,
  },
  LYRICS: {
    label: "Lyrics",
    description: "Lyrics-first layout with an oversized expressive lyric stage.",
    mobile: true,
    landscape: true,
  },
  BEDSIDE: {
    label: "Bedside",
    description: "Pure-black bedside clock and now-playing pages with night tint.",
    mobile: true,
    landscape: true,
  },
  BEDSIDE_TILES: {
    label: "Bedside Tiles",
    description: "Two swipeable bedside tiles: music control and info clock.",
    mobile: true,
    landscape: true,
  },
  MODULE: {
    label: "Module",
    description: "User-authored skin layouts compiled from block, flow, panel and queue modules.",
    mobile: true,
    landscape: true,
  },
};

export type PlayerCoverStyle =
  | "EDGE_TO_EDGE"
  | "SQUARED"
  | "DISC_SMALL_FULL"
  | "DISC_SMALL_LABEL"
  | "DISC_BIG_FULL"
  | "DISC_BIG_LABEL"
  | "DISC_ALBUM"
  | "TURNTABLE";

export type PlayerBackgroundStyle =
  | "COVER_GRADIENT"
  | "SOLID"
  | "DARK_GRADIENT"
  | "APPLE_MUSIC"
  | "AMBIENT";

export type PlayerBottomBarStyle = "STACK" | "VOLUME";
export type FlagshipTransportLayout = "THREE" | "TEN_SECONDS" | "QUEUE_REPEAT";
export type PlayerButtonsStyle = "DEFAULT" | "PRIMARY" | "TERTIARY";
export type PlayerEndTimestamp = "END_TIME" | "TIME_LEFT";
export type PlayerTextContent =
  | "MUSIC_NAME"
  | "ALBUM_NAME"
  | "ARTIST_NAME"
  | "COMBINED";
export type DiscLabelContent =
  | "CUSTOM"
  | "MUSIC_NAME"
  | "ARTIST_NAME"
  | "ALBUM_NAME"
  | "MUSIC_AND_ARTIST"
  | "NONE";

export type IpodTheme = "SILVER" | "BLACK" | "U2" | "TRUE_DARK";
export type IpodWheelColor = "THEME" | "WHITE" | "BLACK" | "RED";
export type BedsideClockFace = "BIG" | "STACKED" | "ANALOG" | "COVER";
export type BedsideNightTint = "OFF" | "ORANGE" | "COVER";
export type LockScreenStyle = "OFF" | "FLAGSHIP" | "TURNTABLE" | "MODULE";

export type LyricsMotionStyle = "MOTION" | "LEGACY" | "BORING" | "PLAIN";
export type LyricsAnimationStyle =
  | "NONE"
  | "FADE"
  | "GLOW"
  | "SLIDE"
  | "KARAOKE"
  | "APPLE"
  | "APPLE_V2"
  | "MOCHY_1"
  | "LYRICS_V2"
  | "METRO_LYRICS";

export type LyricsTextPosition = "TOP" | "CENTER" | "BOTTOM";
export type LyricsReadingScript =
  | "ORIGINAL"
  | "ROMANIZED"
  | "TRANSLATED"
  | "BOTH";
export type VideoModeReturnStyle = "STAY" | "RETURN_TO_PLAYER" | "RETURN_TO_VIDEO_LIST";

export type MochyModuleFlag =
  | "Playing"
  | "Paused"
  | "Liked"
  | "Shuffle"
  | "Repeat"
  | "RepeatOne"
  | "Lyrics"
  | "Landscape"
  | "Singing"
  | "HasNext"
  | "HasPrev"
  | "Lossless"
  | "About";

export type MochySkinBlockKind =
  | "cover"
  | "artwork"
  | "title"
  | "artist"
  | "album"
  | "progress"
  | "timeline"
  | "transport"
  | "volume"
  | "lyrics"
  | "spacer"
  | "clock"
  | "visualizer"
  | "queue"
  | "chip"
  | "panel"
  | "flow"
  | "bubble-menu"
  | "size";

export interface MochySkinBlock {
  id: string;
  kind: MochySkinBlockKind;
  /** width share when laid out in a row, or basis in a stack */
  span?: number;
  /** pixel height for vertical blocks */
  height?: number;
  align?: "start" | "center" | "end";
  color?: string;
  text?: string;
  /** conditional visibility flag (`@Playing`, `@Lyrics`, ...) */
  visibleWhen?: MochyModuleFlag;
  children?: MochySkinBlock[];
}

export interface MochyModuleSkin {
  id: string;
  name: string;
  background: string;
  accent: string;
  ink: string;
  radius: number;
  layout: MochySkinBlock[];
  /** optional separate landscape layout */
  landscape?: MochySkinBlock[];
}

export interface MochyModuleContext {
  track: MochyTrack | null;
  queue: MochyTrack[];
  queueIndex: number;
  playing: boolean;
  positionMs: number;
  durationMs: number;
  volume: number;
  lyrics: MochyLyricsInput | null;
  options: MochyOptions;
  reducedMotion: boolean;
  isLandscape: boolean;
  liked: boolean;
  shuffle: boolean;
  repeat: "off" | "all" | "one";
  tones: {
    accent: string;
    played: string;
    remaining: string;
    ink: string;
    inkSoft: string;
    chip: string;
  };
  tokens: Record<string, string>;
  flags: Record<MochyModuleFlag, boolean>;
  pulse: number;
  nowLabel: string;
  callbacks: {
    onPlayPause?: () => void;
    onNext?: () => void;
    onPrev?: () => void;
    onSeek?: (positionMs: number) => void;
    onSelectTrack?: (index: number, track: MochyTrack) => void;
    onVolumeChange?: (volume: number) => void;
    onLike?: () => void;
    onShuffle?: () => void;
    onRepeat?: () => void;
    onOpenBubble?: (id: string) => void;
  };
}

export type MochyRomanizeKey =
  | "japanese"
  | "korean"
  | "chinese"
  | "russian"
  | "ukrainian"
  | "serbian"
  | "bulgarian"
  | "belarusian"
  | "kyrgyz"
  | "macedonian"
  | "hindi"
  | "punjabi";

export interface MochyOptions {
  playerStyle: PlayerStyle;
  // Flagship / Turntable
  coverStyle: PlayerCoverStyle;
  backgroundStyle: PlayerBackgroundStyle;
  bottomBarStyle: PlayerBottomBarStyle;
  transportLayout: FlagshipTransportLayout;
  buttonsStyle: PlayerButtonsStyle;
  endTimestamp: PlayerEndTimestamp;
  textContent: PlayerTextContent;
  menuSlots: number;
  sideButton: "NONE" | "QUEUE" | "LYRICS" | "VOLUME" | "MENU";
  controlsShift: number;
  cardGrowth: number;
  discLabelContent: DiscLabelContent;
  showBigDiscStyles: boolean;
  discRotating: boolean;
  discRealistic: boolean;
  discName: string;
  coverZoom: number;
  titleSlot: "TOP" | "INLINE" | "HIDDEN";
  subtitleSlot: "TOP" | "INLINE" | "HIDDEN";
  miniPlayerBackground: "FLAGSHIP" | "SOLID" | "GLASS" | "PURE_BLACK";
  // Alternate styles
  posterVisualizer: boolean;
  lyricsTextPosition: LyricsTextPosition;
  // Lyrics
  showLyrics: boolean;
  swipeLyrics: boolean;
  carLyrics: boolean;
  notificationLyrics: boolean;
  islandLyrics: boolean;
  islandLyricsLeadMs: number;
  floatingLyrics: boolean;
  floatingLyricsX: number;
  floatingLyricsY: number;
  lyricsThumbnailPlayPause: boolean;
  lyricsClick: boolean;
  lyricsWaveAnimation: boolean;
  lyricsHighBloom: boolean;
  lyricsSoftLight: boolean;
  lyricsScroll: boolean;
  romanize: Record<MochyRomanizeKey, boolean>;
  romanizeAsMain: boolean;
  transliterateCyrillicByLine: boolean;
  translateLyrics: boolean;
  lyricsReadingScript: LyricsReadingScript;
  syncLyricsToVideo: boolean;
  lyricsGlowEffect: boolean;
  appleMusicLyricsBlur: boolean;
  lyricsStandardBlur: boolean;
  lyricsMotionStyle: LyricsMotionStyle;
  lyricsAnimationStyle: LyricsAnimationStyle;
  lyricsTextSize: number;
  lyricsLineSpacing: number;
  // System / player chrome
  volume: number;
  statusBar: boolean;
  navBar: boolean;
  // Video mode
  videoModeReturnStyle: VideoModeReturnStyle;
  videoModeWholeVideo: boolean;
  // Lock screen
  lockScreenStyle: LockScreenStyle;
  lockScreenFlagshipControls: boolean;
  lockScreenAlwaysOn: boolean;
  // iPod
  ipodTheme: IpodTheme;
  ipodWheelColor: IpodWheelColor;
  ipodTallScreen: boolean;
  ipodShadow: boolean;
  // Bedside
  bedsideClockFace: BedsideClockFace;
  bedsideNightTint: BedsideNightTint;
  bedsideScreenSaver: boolean;
  bedsideKeepAwake: boolean;
  bedsideLockScreen: boolean;
  bedsideMusicTilePage: number;
  bedsideInfoTilePage: number;
  // Module
  moduleSkins: MochyModuleSkin[];
  activeModuleSkinId: string;
  moduleEditorOpen: boolean;
}

export const DEFAULT_MOCHY_OPTIONS: MochyOptions = {
  playerStyle: "FLAGSHIP",
  coverStyle: "EDGE_TO_EDGE",
  backgroundStyle: "COVER_GRADIENT",
  bottomBarStyle: "STACK",
  transportLayout: "THREE",
  buttonsStyle: "DEFAULT",
  endTimestamp: "END_TIME",
  textContent: "MUSIC_NAME",
  menuSlots: 4,
  sideButton: "QUEUE",
  controlsShift: 0,
  cardGrowth: 0,
  discLabelContent: "MUSIC_NAME",
  showBigDiscStyles: true,
  discRotating: true,
  discRealistic: false,
  discName: "",
  coverZoom: 1,
  titleSlot: "TOP",
  subtitleSlot: "INLINE",
  miniPlayerBackground: "FLAGSHIP",
  posterVisualizer: true,
  lyricsTextPosition: "CENTER",
  showLyrics: true,
  swipeLyrics: true,
  carLyrics: false,
  notificationLyrics: false,
  islandLyrics: true,
  islandLyricsLeadMs: 160,
  floatingLyrics: false,
  floatingLyricsX: 24,
  floatingLyricsY: 120,
  lyricsThumbnailPlayPause: true,
  lyricsClick: true,
  lyricsWaveAnimation: true,
  lyricsHighBloom: true,
  lyricsSoftLight: true,
  lyricsScroll: true,
  romanize: {
    japanese: false,
    korean: false,
    chinese: false,
    russian: false,
    ukrainian: false,
    serbian: false,
    bulgarian: false,
    belarusian: false,
    kyrgyz: false,
    macedonian: false,
    hindi: false,
    punjabi: false,
  },
  romanizeAsMain: false,
  transliterateCyrillicByLine: false,
  translateLyrics: false,
  lyricsReadingScript: "ORIGINAL",
  syncLyricsToVideo: true,
  lyricsGlowEffect: true,
  appleMusicLyricsBlur: true,
  lyricsStandardBlur: true,
  lyricsMotionStyle: "MOTION",
  lyricsAnimationStyle: "APPLE",
  lyricsTextSize: 30,
  lyricsLineSpacing: 1.35,
  volume: 1,
  statusBar: true,
  navBar: true,
  videoModeReturnStyle: "STAY",
  videoModeWholeVideo: false,
  lockScreenStyle: "OFF",
  lockScreenFlagshipControls: true,
  lockScreenAlwaysOn: false,
  ipodTheme: "SILVER",
  ipodWheelColor: "THEME",
  ipodTallScreen: false,
  ipodShadow: true,
  bedsideClockFace: "BIG",
  bedsideNightTint: "OFF",
  bedsideScreenSaver: false,
  bedsideKeepAwake: true,
  bedsideLockScreen: false,
  bedsideMusicTilePage: 0,
  bedsideInfoTilePage: 0,
  moduleSkins: [],
  activeModuleSkinId: "default",
  moduleEditorOpen: false,
};

export const DEFAULT_MOCHY_SKIN: MochyModuleSkin = {
  id: "default",
  name: "Midnight Stack",
  background: "linear-gradient(180deg, #0c0d12 0%, #050507 100%)",
  accent: "#9FFF57",
  ink: "#F1ECEC",
  radius: 22,
  layout: [
    { id: "row-main", kind: "panel", span: 1, children: [
      { id: "cover", kind: "cover", span: 0.42, align: "start" },
      { id: "meta", kind: "panel", span: 0.58, children: [
        { id: "title", kind: "title", span: 1 },
        { id: "artist", kind: "artist", span: 1 },
        { id: "chip", kind: "chip", text: "LOSSLESS", span: 1 },
      ] },
    ] },
    { id: "flow", kind: "flow", height: 150 },
    { id: "progress", kind: "progress", height: 34 },
    { id: "transport", kind: "transport", height: 64 },
    { id: "row-foot", kind: "panel", span: 1, children: [
      { id: "volume", kind: "volume", span: 0.5 },
      { id: "visualizer", kind: "visualizer", span: 0.5 },
    ] },
  ],
};

export interface MochyWord {
  t: number;
  end: number;
  text: string;
}

export interface MochyLyricLine {
  t: number | null;
  end?: number | null;
  text: string;
  words?: MochyWord[];
  background?: { t: number; end?: number | null; text: string; words?: MochyWord[] }[];
}

export interface MochyLyricsInput {
  synced: boolean;
  lines: MochyLyricLine[];
  plainText?: string;
  wordLevel?: boolean;
  source?: string;
}

export interface MochyTrack {
  id?: string;
  title: string;
  artist?: string;
  album?: string;
  artwork?: string;
  videoUrl?: string;
  durationMs?: number;
  explicit?: boolean;
  liked?: boolean;
}

export interface MochyPlayerProps {
  track?: MochyTrack | null;
  queue?: MochyTrack[];
  queueIndex?: number;
  playing?: boolean;
  positionMs?: number;
  durationMs?: number;
  volume?: number;
  lyrics?: MochyLyricsInput | MochyLyricLine[] | string | null;
  attribution?: string;
  reducedMotion?: boolean;
  isLandscape?: boolean;
  likedTrackIds?: string[];
  shuffle?: boolean;
  repeat?: "off" | "all" | "one";
  /** initial overrides for every persisted option */
  initialOptions?: Partial<MochyOptions>;
  onPlayPause?: () => void;
  onNext?: () => void;
  onPrev?: () => void;
  onSeek?: (positionMs: number) => void;
  onSelectTrack?: (index: number, track: MochyTrack) => void;
  onVolumeChange?: (volume: number) => void;
  onLike?: (track: MochyTrack) => void;
  onShuffle?: () => void;
  onRepeat?: () => void;
  onClose?: () => void;
}
