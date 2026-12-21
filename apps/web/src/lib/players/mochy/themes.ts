// Shared Mochy style tones, iPod looks, Bedside ink, formatting and lyric timing.
import type {
  IpodTheme,
  IpodWheelColor,
  MochyLyricLine,
  MochyLyricsInput,
  MochyOptions,
  PlayerCoverStyle,
  PlayerStyle,
} from "./types.ts";

export interface StyleTones {
  accent: string;
  played: string;
  remaining: string;
  ink: string;
  inkSoft: string;
  chip: string;
  surface: string;
  background: string;
}

export const INK = "#F1ECEC";
export const INK_SOFT = "rgba(241, 236, 236, 0.62)";
export const CHIP = "rgba(255, 255, 255, 0.22)";

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function formatTime(ms: number): string {
  const total = Math.max(0, Math.floor((Number.isFinite(ms) ? ms : 0) / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

/** deterministic hue from a string so artwork-less tracks still get stable colours */
export function stringHue(seed: string): number {
  let h = 0;
  for (let i = 0; i < seed.length; i += 1) {
    h = (h * 31 + seed.charCodeAt(i)) % 360;
  }
  return h;
}

/** rememberStyleTones(): saturation 0.06..0.24, played lightness 0.45, remaining 0.30 */
export function rememberStyleTones(seed: string, coverAccent?: string | null): StyleTones {
  let hue = stringHue(seed || "mochy");
  let sat = 0.16;
  if (coverAccent) {
    const parsed = parseAccent(coverAccent);
    if (parsed) {
      hue = parsed.h;
      sat = clamp(parsed.s * 0.42, 0.06, 0.24);
    }
  }
  const accent = `hsl(${Math.round(hue)} ${Math.round(sat * 100)}% 64%)`;
  return {
    accent,
    played: `hsl(${Math.round(hue)} ${Math.round(sat * 100)}% 45%)`,
    remaining: `hsl(${Math.round(hue)} ${Math.round(sat * 100)}% 30%)`,
    ink: INK,
    inkSoft: INK_SOFT,
    chip: CHIP,
    surface: "rgba(18, 18, 22, 0.72)",
    background: "rgba(9, 9, 12, 0.86)",
  };
}

export function parseAccent(input: string): { h: number; s: number; l: number } | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(input.trim());
  if (!m) return null;
  const int = parseInt(m[1], 16);
  const r = ((int >> 16) & 255) / 255;
  const g = ((int >> 8) & 255) / 255;
  const b = (int & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
  else if (max === g) h = ((b - r) / d + 2) / 6;
  else h = ((r - g) / d + 4) / 6;
  return { h: h * 360, s, l };
}

export interface IpodLook {
  name: string;
  bodyTop: string;
  bodyBottom: string;
  chevron: string;
  bezel: string;
  screenLightBg: string;
  screenLightInk: string;
  screenLightSoft: string;
  screenDarkBg: string;
  screenDarkInk: string;
  screenDarkSoft: string;
  wheelFace: string;
  wheelCenter: string;
  wheelGlyph: string;
  wheelPress: string;
  clicker: string;
}

/** IpodLook.kt: Silver, Black, U2, True Dark plus wheel colour overrides. */
export function ipodLook(theme: IpodTheme, wheel: IpodWheelColor): IpodLook {
  const lightScreen = {
    screenLightBg: "linear-gradient(180deg, #F4F5F7 0%, #E7E9ED 100%)",
    screenLightInk: "#1B1C20",
    screenLightSoft: "#6E7078",
  };
  const darkScreen = {
    screenDarkBg: "linear-gradient(180deg, #101114 0%, #050506 100%)",
    screenDarkInk: "#FFFFFF",
    screenDarkSoft: "#9A9CA3",
  };
  let body: Pick<IpodLook, "name" | "bodyTop" | "bodyBottom" | "chevron" | "bezel" | "clicker">;
  if (theme === "BLACK") {
    body = {
      name: "Black",
      bodyTop: "#7D7C7D",
      bodyBottom: "#1E1E1E",
      chevron: "#F2F2F2",
      bezel: "#3A3A3C",
      clicker: "#2A2A2C",
    };
  } else if (theme === "U2") {
    body = {
      name: "U2",
      bodyTop: "#7D7C7D",
      bodyBottom: "#1E1E1E",
      chevron: "#FF3B30",
      bezel: "#C7C7CC",
      clicker: "#1D1D1F",
    };
  } else if (theme === "TRUE_DARK") {
    body = {
      name: "True Dark",
      bodyTop: "#1C1C1E",
      bodyBottom: "#000000",
      chevron: "#8E8E93",
      bezel: "#2C2C2E",
      clicker: "#0A0A0B",
    };
  } else {
    body = {
      name: "Silver",
      bodyTop: "#E9E9E9",
      bodyBottom: "#D9D9D9",
      chevron: "#555555",
      bezel: "#8A8A8A",
      clicker: "#EDEDEE",
    };
  }
  let wheelFace: string;
  let wheelCenter: string;
  let wheelGlyph: string;
  let wheelPress: string;
  switch (wheel) {
    case "WHITE":
      wheelFace = "#F5F5F7";
      wheelCenter = "#FFFFFF";
      wheelGlyph = "#C7C7CC";
      wheelPress = "#E5E5EA";
      break;
    case "BLACK":
      wheelFace = "#1C1C1E";
      wheelCenter = "#2C2C2E";
      wheelGlyph = "#8E8E93";
      wheelPress = "#3A3A3C";
      break;
    case "RED":
      wheelFace = "#D92D27";
      wheelCenter = "#F2F2F7";
      wheelGlyph = "#FFFFFF";
      wheelPress = "#B0211C";
      break;
    default:
      if (theme === "SILVER") {
        wheelFace = "#F2F2F4";
        wheelCenter = "#FFFFFF";
        wheelGlyph = "#A6A6AC";
        wheelPress = "#DCDCE0";
      } else if (theme === "U2") {
        wheelFace = "#1C1C1E";
        wheelCenter = "#2C2C2E";
        wheelGlyph = "#8E8E93";
        wheelPress = "#3A3A3C";
      } else {
        wheelFace = "#2C2C2E";
        wheelCenter = "#3A3A3C";
        wheelGlyph = "#98989D";
        wheelPress = "#48484A";
      }
  }
  return {
    ...body,
    ...(theme === "SILVER" ? lightScreen : darkScreen),
    wheelFace,
    wheelCenter,
    wheelGlyph,
    wheelPress,
  };
}

export interface BedsideInk {
  main: string;
  soft: string;
  dim: string;
  tint: string;
}

export function bedsideInk(tint: "OFF" | "ORANGE" | "COVER", accent?: string | null): BedsideInk {
  if (tint === "ORANGE") {
    return {
      main: "#FF9F5A",
      soft: "rgba(255, 159, 90, 0.62)",
      dim: "rgba(255, 159, 90, 0.32)",
      tint: "rgba(255, 122, 40, 0.12)",
    };
  }
  if (tint === "COVER" && accent) {
    return {
      main: accent,
      soft: "rgba(255, 255, 255, 0.62)",
      dim: "rgba(255, 255, 255, 0.3)",
      tint: accent,
    };
  }
  return {
    main: "#FFFFFF",
    soft: "rgba(255, 255, 255, 0.62)",
    dim: "rgba(255, 255, 255, 0.3)",
    tint: "#FFFFFF",
  };
}

export function normalizeLyrics(
  input: MochyLyricsInput | MochyLyricLine[] | string | null | undefined,
): MochyLyricsInput | null {
  if (!input) return null;
  if (typeof input === "string") {
    const lines = input
      .split(/\r?\n/)
      .map((text) => text.trim())
      .filter(Boolean)
      .map((text) => ({ t: null, text }));
    return { synced: false, lines, plainText: input };
  }
  if (Array.isArray(input)) {
    const synced = input.some((line) => typeof line.t === "number");
    return {
      synced,
      lines: input.map((line) => ({
        t: line.t ?? null,
        end: line.end,
        text: line.text,
        words: line.words,
        background: line.background,
      })),
      wordLevel: input.some((line) => Boolean(line.words?.length)),
    };
  }
  const lines = (input.lines ?? []).map((line) => ({
    t: line.t ?? null,
    end: line.end,
    text: line.text,
    words: line.words,
    background: line.background,
  }));
  return {
    synced: input.synced ?? lines.some((l) => typeof l.t === "number"),
    lines,
    plainText: input.plainText,
    wordLevel: input.wordLevel ?? lines.some((l) => Boolean(l.words?.length)),
    source: input.source,
  };
}

export function activeLineIndex(lines: MochyLyricLine[], positionMs: number): number {
  let active = -1;
  for (let i = 0; i < lines.length; i += 1) {
    const t = lines[i].t;
    if (typeof t === "number" && t <= positionMs) active = i;
    else if (typeof t === "number" && t > positionMs) break;
  }
  return active;
}

export function activeWordProgress(
  line: MochyLyricLine | undefined,
  positionMs: number,
): { index: number; progress: number } {
  if (!line?.words?.length) return { index: -1, progress: 0 };
  let index = -1;
  let progress = 0;
  for (let i = 0; i < line.words.length; i += 1) {
    const w = line.words[i];
    if (positionMs >= w.t) {
      index = i;
      const span = Math.max(1, w.end - w.t);
      progress = clamp((positionMs - w.t) / span, 0, 1);
    } else break;
  }
  return { index, progress };
}

export function coverInlineStyle(style: PlayerCoverStyle): string {
  switch (style) {
    case "SQUARED":
      return "border-radius: 18px;";
    case "DISC_SMALL_FULL":
    case "DISC_SMALL_LABEL":
    case "DISC_BIG_FULL":
    case "DISC_BIG_LABEL":
    case "DISC_ALBUM":
    case "TURNTABLE":
      return "border-radius: 50%;";
    default:
      return "border-radius: 0;";
  }
}

export function styleFrameTone(style: PlayerStyle): { base: string; ink: string } {
  switch (style) {
    case "POSTER":
      return { base: "#0b0b0d", ink: "#F4F1EA" };
    case "TIMELINE":
      return { base: "#0e0d0b", ink: "#F4F1EA" };
    case "LYRICS":
      return { base: "#101014", ink: "#F4F1EA" };
    case "BEDSIDE":
    case "BEDSIDE_TILES":
      return { base: "#000000", ink: "#FFFFFF" };
    default:
      return { base: "#0a0a0c", ink: INK };
  }
}

const OPTIONS_KEY = "divine:mochy-options:v1";

export function loadMochyOptions(): Partial<MochyOptions> {
  try {
    if (typeof localStorage === "undefined") return {};
    const raw = localStorage.getItem(OPTIONS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function saveMochyOptions(options: MochyOptions): void {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(OPTIONS_KEY, JSON.stringify(options));
  } catch {
    /* storage unavailable: in-memory state still drives the player */
  }
}
