// Nuvo lyrics parsing, layout metrics, timing helpers and highlight math.
// Ported from src/ui/karaoke/{layout.ts,lyricsTheme.ts,nowMark.ts,LyricsPane.tsx},
// src/lyrics/{types.ts,parse.ts,tapSync.ts} and src/ui/screens/lyrics/TimingStage.tsx.
// The React/braccato runtime is replaced with pure functions over the same data.

import type { NuvoLyricLine, NuvoLyricsInput, NuvoWord as NuvoLyricWord } from "./types.ts";

export const LAST_LINE_MS = 5000;
export const MAX_LINES = 5000;
export const MAX_LINE_CHARS = 2000;

// ---------------------------------------------------------------------------
// Layout metrics measured from Nuvo's look.json (1100 and 1200 px windows)

export interface NuvoLayoutMetrics {
  width: number;
  cover: { x: number; y: number; w: number; h: number; radius: string };
  title: { x: number; y: number; fontSize: number; fontWeight: string };
  artist: { x: number; y: number; fontSize: number; fontWeight: string };
  lyrics: { x: number; width: number; fontSize: number; activeColor: string; inactiveColor: string; scrollRatio: number };
}

export const NUVO_NARROW = {
  coverX: 97,
  coverY: 57.9,
  lyricsX: 574,
  lyricsWidth: 470,
} as const;

export const NUVO_WIDE = {
  coverX: 122,
  coverY: 95.4,
  lyricsX: 624,
  lyricsWidth: 520,
} as const;

export const NUVO_LAYOUT_METRICS = {
  narrow: {
    width: 1100,
    cover: { x: 97, y: 57.9, w: 340, h: 340, radius: "12px" },
    title: { x: 97, y: 421.9, fontSize: 20, fontWeight: "600" },
    artist: { x: 97, y: 449.9, fontSize: 14, fontWeight: "500" },
    lyrics: {
      x: 574,
      width: 470,
      fontSize: 32,
      activeColor: "rgb(255, 255, 255)",
      inactiveColor: "color(display-p3 1 1 1 / 0.3)",
      scrollRatio: 0.38,
    },
  },
  wide: {
    width: 1200,
    cover: { x: 122, y: 95.4, w: 340, h: 340, radius: "12px" },
    title: { x: 122, y: 459.4, fontSize: 20, fontWeight: "600" },
    artist: { x: 122, y: 487.4, fontSize: 14, fontWeight: "500" },
    lyrics: {
      x: 624,
      width: 520,
      fontSize: 32,
      activeColor: "rgb(255, 255, 255)",
      inactiveColor: "color(display-p3 1 1 1 / 0.3)",
      scrollRatio: 0.38,
    },
  },
} as const satisfies { narrow: NuvoLayoutMetrics; wide: NuvoLayoutMetrics };

export const COVER_GROWTH = 24;
export const SEEK_STEP_MS = 5000;
export const VOLUME_STEP = 0.05;
export const DEFAULT_VOLUME_LEVEL = 0.7;
export const COVER_LEVEL_PER_PIXEL = 0.0004;
export const COVER_PIXELS_PER_LINE = 40;

/** Linear interpolation between the measured 1100 px and 1200 px windows. */
export const along = (wide: number, narrow: number, width: number) =>
  narrow + ((wide - narrow) * (width - 1100)) / 100;

export function lyricsVarsFor(width: number): { left: string; lyrics: string; lines: string } {
  return {
    left: `${Math.max(24, along(NUVO_WIDE.coverX, NUVO_NARROW.coverX, width) - COVER_GROWTH)}px`,
    lyrics: `${Math.max(24, along(NUVO_WIDE.lyricsX, NUVO_NARROW.lyricsX, width))}px`,
    lines: `${NUVO_WIDE.lyricsWidth}px`,
  };
}

/** Same CSS variables/settings Nuvo hands to the braccato lyrics element. */
export function lyricsTheme(layout = NUVO_LAYOUT_METRICS.wide.lyrics): string {
  return [
    `/* blyrics-target-scroll-pos-ratio = ${layout.scrollRatio}; */`,
    "/* blyrics-long-word-wrap-threshold = 8; */",
    ".blyrics-container {",
    `  --blyrics-font-size: calc(${layout.fontSize}px * var(--n-lyrics-scale, 1));`,
    '  --blyrics-font-family: var(--n-font-lyrics, -apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI Variable", system-ui, var(--n-font-fallback), sans-serif);',
    "  --blyrics-font-weight: 600;",
    "  --blyrics-line-height: 1.4;",
    `  --blyrics-lyric-active-color: ${layout.activeColor};`,
    `  --blyrics-lyric-inactive-color: ${layout.inactiveColor};`,
    "  --blyrics-scale: 1;",
    "  --blyrics-animate-line-scale: 0;",
    "  --blyrics-animate-word-wobble: 0;",
    "  --blyrics-animate-highlight-swipe: 0;",
    "  --blyrics-animate-highlight-glow: 0;",
    "  --blyrics-animate-highlight-fade: 0;",
    "  --blyrics-animate-instrumental: 0;",
    "  --blyrics-richsync-timing-offset: 0s;",
    "  --blyrics-padding: 20px;",
    `  padding-top: ${layout.scrollRatio * 100}cqh;`,
    "}",
    ".blyrics-container > div {",
    "  padding-inline: 0 !important;",
    "}",
    ".blyrics-highlight-run {",
    "  display: none;",
    "}",
    ".blyrics--word {",
    "  transition: color 140ms linear;",
    "}",
    ".blyrics--word[data-nuvo-now],",
    "[data-nuvo-now] .blyrics--word {",
    "  color: var(--blyrics-lyric-active-color);",
    "  transition: none;",
    "}",
    ".blyrics--word[data-nuvo-fill] {",
    "  color: transparent;",
    "  background-image: linear-gradient(90deg, var(--blyrics-lyric-active-color) calc(var(--nuvo-fill, 0) * 100%), var(--blyrics-lyric-inactive-color) 0);",
    "  background-clip: text;",
    "  transition: none;",
    "}",
    ".blyrics--word.blyrics-rtl[data-nuvo-fill] {",
    "  background-image: linear-gradient(270deg, var(--blyrics-lyric-active-color) calc(var(--nuvo-fill, 0) * 100%), var(--blyrics-lyric-inactive-color) 0);",
    "}",
    "@media (prefers-reduced-motion: reduce) {",
    "  .blyrics--word {",
    "    transition: none;",
    "  }",
    "}",
  ].join("\n");
}

// ---------------------------------------------------------------------------
// Parsing

export interface ParsedLyrics {
  lines: NuvoLyricLine[];
  plainText: string;
  synced: boolean;
  wordTimed: boolean;
}

export const EMPTY_PARSED: ParsedLyrics = { lines: [], plainText: "", synced: false, wordTimed: false };

const COMPANION_TAG = /^\s*<[a-z]+>\s*/i;
const MUSIC_ONLY = /^[\s♪♫♬♩]*$/;

export function formatStamp(ms: number): string {
  const centis = Math.floor(Math.max(0, ms) / 10);
  const minutes = Math.floor(centis / 6000);
  const seconds = Math.floor((centis % 6000) / 100);
  const frac = centis % 100;
  return `[${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}.${String(frac).padStart(2, "0")}]`;
}

export function formatTime(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

const STAMP_RE = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
const WORD_STAMP_RE = /<(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?>/g;

function stampToMs(minutes: string, seconds: string, frac?: string): number {
  const fracMs = frac === undefined ? 0 : Number(frac.padEnd(3, "0").slice(0, 3));
  return Number(minutes) * 60000 + Number(seconds) * 1000 + fracMs;
}

function splitTimedWords(body: string, lineStart: number, lineEnd: number): { text: string; words?: NuvoLyricWord[] } {
  const matches = [...body.matchAll(WORD_STAMP_RE)];
  if (matches.length === 0) return { text: body.trim() };
  const rawText = body.replace(WORD_STAMP_RE, "").trim();
  const words: NuvoLyricWord[] = [];
  let prefix = "";
  const firstAt = matches[0].index ?? 0;
  prefix = body.slice(0, firstAt).replace(WORD_STAMP_RE, "");
  if (prefix.trim()) {
    const firstStart = stampToMs(matches[0][1], matches[0][2], matches[0][3]);
    words.push({ fromMs: lineStart, toMs: Math.max(lineStart, Math.min(firstStart, lineEnd)), text: prefix });
  }
  matches.forEach((match, index) => {
    const start = match.index ?? 0;
    const contentStart = start + match[0].length;
    const next = matches[index + 1];
    const chunk = body.slice(contentStart, next ? next.index : body.length);
    const fromMs = stampToMs(match[1], match[2], match[3]);
    const toMs = next ? stampToMs(next[1], next[2], next[3]) : lineEnd;
    if (!chunk) return;
    words.push({ fromMs, toMs: Math.max(fromMs, Math.min(toMs, lineEnd)), text: chunk });
  });
  return { text: rawText, ...(words.length ? { words } : {}) };
}

export function parseLrc(text: string, trackMs = 0): ParsedLyrics {
  const meta = /^\s*\[offset:\s*([+-]?\d+)\s*\]/im.exec(text);
  const offset = meta ? Number(meta[1]) : 0;
  const raw: Array<{ fromMs: number; body: string }> = [];
  for (const sourceLine of text.split(/\r?\n/)) {
    const stamps = [...sourceLine.matchAll(STAMP_RE)];
    if (stamps.length === 0) continue;
    const body = sourceLine.replace(STAMP_RE, "").trim();
    for (const stamp of stamps) {
      raw.push({ fromMs: Math.max(0, stampToMs(stamp[1], stamp[2], stamp[3]) + offset), body });
    }
  }
  if (raw.length === 0) return plainParsed(text);
  raw.sort((a, b) => a.fromMs - b.fromMs);
  const limited = raw.slice(0, MAX_LINES);
  const lines: NuvoLyricLine[] = limited.map((entry, index) => {
    const next = limited[index + 1];
    const fromMs = entry.fromMs;
    const toMs = next ? next.fromMs : Math.max(fromMs + LAST_LINE_MS, trackMs > fromMs ? Math.min(fromMs + LAST_LINE_MS, trackMs) : fromMs + LAST_LINE_MS);
    const companion = COMPANION_TAG.test(entry.body);
    const stripped = entry.body.replace(COMPANION_TAG, "").trim();
    const timed = splitTimedWords(stripped, fromMs, toMs);
    const clipped = timed.text.slice(0, MAX_LINE_CHARS);
    return {
      fromMs,
      toMs,
      text: clipped,
      ...(timed.words ? { words: timed.words } : {}),
      companion,
      instrumental: MUSIC_ONLY.test(clipped),
    };
  });
  const plainText = lines
    .filter((line) => !line.instrumental)
    .map((line) => line.text)
    .join("\n");
  if (lines.every((line) => line.fromMs === 0)) return { lines: [], plainText, synced: false, wordTimed: false };
  return { lines, plainText, synced: true, wordTimed: lines.some((line) => (line.words?.length ?? 0) > 0) };
}

function clockToMs(value: string | undefined): number | null {
  if (!value) return null;
  const match = /^(?:(\d+):)?(\d{1,2}):(\d{2})(?:\.(\d+))?$/.exec(value.trim());
  if (!match) return null;
  const frac = match[4] ? Number(match[4].padEnd(3, "0").slice(0, 3)) : 0;
  return ((Number(match[1] ?? 0) * 60 + Number(match[2])) * 60 + Number(match[3])) * 1000 + frac;
}

export function parseTtml(text: string, trackMs = 0): ParsedLyrics {
  const paragraphs = [...text.matchAll(/<p\b([^>]*)>([\s\S]*?)<\/p>/gi)];
  if (paragraphs.length === 0) return plainParsed(text);
  const lines: NuvoLyricLine[] = [];
  for (const paragraph of paragraphs.slice(0, MAX_LINES)) {
    const begin = /\bbegin="([^"]+)"/i.exec(paragraph[1])?.[1];
    const end = /\bend="([^"]+)"/i.exec(paragraph[1])?.[1];
    const fromMs = clockToMs(begin);
    if (fromMs === null) continue;
    const inner = paragraph[2];
    const spans = [...inner.matchAll(/<span\b([^>]*)>([\s\S]*?)<\/span>/gi)];
    let words: NuvoLyricWord[] | undefined;
    let plain = inner.replace(/<[^>]+>/g, "");
    if (spans.length > 0) {
      words = [];
      for (const span of spans) {
        const wb = clockToMs(/\bbegin="([^"]+)"/i.exec(span[1])?.[1]);
        const we = clockToMs(/\bend="([^"]+)"/i.exec(span[1])?.[1]);
        if (wb === null) continue;
        words.push({ fromMs: wb, toMs: we ?? wb, text: decodeXml(span[2].replace(/<[^>]+>/g, "")) });
      }
      plain = spans.map((span) => decodeXml(span[2].replace(/<[^>]+>/g, ""))).join("");
      if (words.length === 0) words = undefined;
    } else {
      plain = decodeXml(plain);
    }
    const toMs = end !== null && clockToMs(end) !== null ? clockToMs(end)! : Math.max(fromMs + LAST_LINE_MS, trackMs);
    lines.push({
      fromMs,
      toMs,
      text: plain.trim().slice(0, MAX_LINE_CHARS),
      ...(words ? { words } : {}),
      companion: false,
      instrumental: MUSIC_ONLY.test(plain.trim()),
    });
  }
  if (lines.length === 0) return plainParsed(text);
  const plainText = lines
    .filter((line) => !line.instrumental)
    .map((line) => line.text)
    .join("\n");
  return { lines, plainText, synced: true, wordTimed: lines.some((line) => (line.words?.length ?? 0) > 0) };
}

function decodeXml(text: string): string {
  return text.replace(/&(amp|lt|gt|quot|apos|#\d+|#x[0-9a-f]+);/gi, (whole, entity: string) => {
    const key = entity.toLowerCase();
    if (key === "amp") return "&";
    if (key === "lt") return "<";
    if (key === "gt") return ">";
    if (key === "quot") return '"';
    if (key === "apos") return "'";
    if (key.startsWith("#x")) return String.fromCodePoint(parseInt(key.slice(2), 16));
    if (key.startsWith("#")) return String.fromCodePoint(parseInt(key.slice(1), 10));
    return whole;
  });
}

export function plainParsed(text: string): ParsedLyrics {
  const trimmed = text.trim();
  if (!trimmed) return { ...EMPTY_PARSED };
  return { lines: [], plainText: trimmed, synced: false, wordTimed: false };
}

export function detectFormat(text: string): "lrc" | "ttml" | "plain" {
  if (/<tt\b|<p\b[^>]*\bbegin=/i.test(text)) return "ttml";
  if (/^\s*\[\d{1,3}:\d{2}/m.test(text)) return "lrc";
  return "plain";
}

export function parseLyricsText(text: string, trackMs = 0): ParsedLyrics {
  const trimmed = text.trim();
  if (!trimmed) return { ...EMPTY_PARSED };
  const format = detectFormat(trimmed);
  if (format === "ttml") return parseTtml(trimmed, trackMs);
  if (format === "lrc") return parseLrc(trimmed, trackMs);
  return plainParsed(trimmed);
}

export interface ResolvedLyrics extends ParsedLyrics {
  status: "idle" | "loading" | "ready" | "instrumental" | "none" | "error";
  error: string | null;
  offsetMs: number;
  versions: Array<{ provider: string; label?: string | null; syncLevel?: string; quality?: number; made?: string }>;
  activeVersion: string | null;
  made: "written" | "timed" | null;
}

export function resolveLyrics(
  input: NuvoLyricsInput | NuvoLyricLine[] | string | null | undefined,
  trackMs: number,
  fallbackOffsetMs = 0,
): ResolvedLyrics {
  const base: ResolvedLyrics = {
    ...EMPTY_PARSED,
    status: "none",
    error: null,
    offsetMs: fallbackOffsetMs,
    versions: [],
    activeVersion: null,
    made: null,
  };
  if (input === null || input === undefined) return base;
  if (typeof input === "string") {
    const parsed = parseLyricsText(input, trackMs);
    if (!parsed.plainText && parsed.lines.length === 0) return base;
    return { ...base, ...parsed, status: "ready" };
  }
  if (Array.isArray(input)) {
    if (input.length === 0) return base;
    const lines = [...input].sort((a, b) => a.fromMs - b.fromMs);
    const plainText = lines.filter((line) => !line.instrumental).map((line) => line.text).join("\n");
    return {
      ...base,
      lines,
      plainText,
      synced: true,
      wordTimed: lines.some((line) => (line.words?.length ?? 0) > 0),
      status: "ready",
    };
  }
  const offsetMs = typeof input.offsetMs === "number" ? input.offsetMs : fallbackOffsetMs;
  const status = input.status ?? ((input.lines?.length ?? 0) > 0 || input.plainText ? "ready" : "none");
  const lines = [...(input.lines ?? [])].sort((a, b) => a.fromMs - b.fromMs);
  const plainText = input.plainText ?? lines.filter((line) => !line.instrumental).map((line) => line.text).join("\n");
  const synced = input.synced ?? (lines.length > 0 && lines.some((line) => line.fromMs > 0 || lines.length > 1));
  const wordTimed = input.wordTimed ?? lines.some((line) => (line.words?.length ?? 0) > 0);
  return {
    ...base,
    status,
    lines,
    plainText,
    synced,
    wordTimed,
    error: input.error ?? null,
    offsetMs,
    versions: input.versions ?? [],
    activeVersion: input.activeVersion ?? null,
    made: input.made ?? null,
  };
}

/** Convert raw lines back to sorted, typed lyric lines for the scene/extras views. */
export function normalizeLines(lines: NuvoLyricLine[]): NuvoLyricLine[] {
  return [...lines]
    .filter((line) => Number.isFinite(line.fromMs))
    .sort((a, b) => a.fromMs - b.fromMs)
    .map((line) => ({
      ...line,
      fromMs: Math.max(0, Math.round(line.fromMs)),
      toMs: Math.max(Math.round(line.fromMs), Math.round(line.toMs || line.fromMs + LAST_LINE_MS)),
    }));
}

// ---------------------------------------------------------------------------
// Highlight math (equivalent of nowMark.ts over rendered line/word nodes)

export type HighlightMode = "line" | "word" | "fill" | "step";

export interface WordHighlight {
  sung: boolean;
  current: boolean;
  fill: number | null;
}

export interface ActiveHighlight {
  line: number;
  word: number;
  words: WordHighlight[];
  /** Fill progress of the active line (used when no word timing exists). */
  lineFill: number | null;
}

/**
 * Mirrors NowMark: marks start at `fromMs`; the active mark survives up to
 * `min(toMs + HOLD_MS, nextStart)`; fill only paints the word being sung.
 */
export function highlightAt(
  lines: NuvoLyricLine[],
  atMs: number,
  mode: HighlightMode,
  reducedMotion = false,
): ActiveHighlight {
  const HOLD_MS = 120;
  if (lines.length === 0) return { line: -1, word: -1, words: [], lineFill: null };
  let line = -1;
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].fromMs <= atMs) line = i;
    else break;
  }
  if (line < 0) return { line: -1, word: -1, words: [], lineFill: null };
  const currentLine = lines[line];
  const nextStart = lines[line + 1]?.fromMs ?? Infinity;
  const keeps = mode === "fill" || mode === "step";
  const hasWords = (currentLine.words?.length ?? 0) > 0 && mode !== "line";
  const lineEnd = Math.min(currentLine.toMs + HOLD_MS, nextStart);
  if (!hasWords) {
    const alive = atMs < lineEnd || mode === "line";
    const span = Math.max(1, currentLine.toMs - currentLine.fromMs);
    const lineFill = mode === "fill" && !reducedMotion && alive ? Math.min(1, Math.max(0, (atMs - currentLine.fromMs) / span)) : null;
    return { line: alive ? line : -1, word: -1, words: [], lineFill };
  }
  const words = currentLine.words!;
  const marks = words.map((word) => {
    const fromMs = word.fromMs;
    const sungMs = word.toMs;
    return { fromMs, sungMs, toMs: Math.min(sungMs + HOLD_MS, nextStart) };
  });
  let step = -1;
  for (let i = 0; i < marks.length; i += 1) {
    if (marks[i].fromMs <= atMs) step = i;
    else break;
  }
  const currentMark = marks[step];
  const alive = step >= 0 && (keeps ? atMs < lineEnd : atMs < (currentMark?.toMs ?? -Infinity));
  const results: WordHighlight[] = words.map((_, index) => ({ sung: false, current: false, fill: null }));
  if (!alive || step < 0) {
    return { line: -1, word: -1, words: results, lineFill: null };
  }
  if (mode === "word") {
    results[step].current = true;
    return { line, word: step, words: results, lineFill: null };
  }
  for (let i = 0; i < step; i += 1) results[i].sung = true;
  const mark = marks[step];
  const filling = mode === "fill" && !reducedMotion && atMs < mark.sungMs;
  if (filling) {
    results[step].fill = Math.min(1, Math.max(0, (atMs - mark.fromMs) / Math.max(1, mark.sungMs - mark.fromMs)));
    results[step].current = true;
  } else {
    results[step].current = true;
  }
  return { line, word: step, words: results, lineFill: null };
}

export function markSingingLines(lines: NuvoLyricLine[], active: number): Set<number> {
  const set = new Set<number>();
  if (active >= 0) {
    set.add(active);
    for (let i = active + 1; i < lines.length && lines[i].companion; i += 1) set.add(i);
  }
  return set;
}

// ---------------------------------------------------------------------------
// TTML / LRC export helpers shared with Lyrics Maker

export function toLrcFromLines(lines: NuvoLyricLine[]): string {
  const rows: string[] = [];
  for (const line of lines) {
    if (line.instrumental && !line.text) continue;
    const start = formatStamp(line.fromMs);
    if (line.words && line.words.length > 0) {
      const body = line.words.map((word) => `<${formatStamp(word.fromMs).slice(1, -1)}>${word.text}`).join("");
      rows.push(`${start}${body}<${formatStamp(line.toMs).slice(1, -1)}>`);
    } else {
      rows.push(`${start} ${line.text}`);
    }
  }
  return rows.join("\n");
}

const xmlEscape = (text: string) =>
  text.replace(/[&<>"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char]!);

export function toTtmlFromLines(lines: NuvoLyricLine[], durationMs: number): string {
  const toClock = (ms: number) => {
    const stamp = formatStamp(ms).slice(1, 6);
    return `${stamp}.${String(Math.max(0, Math.round(ms)) % 1000).padStart(3, "0")}`;
  };
  const timed = lines.filter((line) => Number.isFinite(line.fromMs));
  const rows = timed.map((line, index) => {
    const end = line.toMs > line.fromMs ? line.toMs : (timed[index + 1]?.fromMs ?? line.fromMs + LAST_LINE_MS);
    const words = line.words ?? [];
    const body =
      words.length > 0
        ? words
            .map((word, at) => {
              const next = words[at + 1]?.fromMs ?? end;
              return `<span begin="${toClock(word.fromMs)}" end="${toClock(Math.max(word.fromMs, next))}">${xmlEscape(word.text)}</span>`;
            })
            .join("")
        : xmlEscape(line.text);
    return `      <p begin="${toClock(line.fromMs)}" end="${toClock(end)}">${body}</p>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<tt xmlns="http://www.w3.org/ns/ttml">
  <body dur="${toClock(Math.max(0, Math.round(durationMs)))}">
    <div>
${rows.join("\n")}
    </div>
  </body>
</tt>
`;
}
