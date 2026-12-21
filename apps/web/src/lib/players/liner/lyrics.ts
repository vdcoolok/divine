// Liner lyric normalization: Divine/LRC input -> canvas model + overlay cursor.
import type {
  CanvasLyricLine,
  CanvasLyricWord,
  CanvasLyrics,
  LinerLyricLine,
  LinerLyricWord,
  LinerLyricsInput,
  OverlayLyricLine,
  OverlayLyricWord,
  OverlayLyrics,
} from "./types.ts";

const RTL = /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}\p{Script=Adlam}\p{Script=Mandaic}\p{Script=Hanifi_Rohingya}\p{Script=Samaritan}\p{Script=Yezidi}\p{Script=Mende_Kikakui}\p{Script=Old_Hungarian}]/u;
const LTR = /[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Han}\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}]/u;

function isRtl(text: string): boolean {
  for (const char of text) {
    if (RTL.test(char)) return true;
    if (LTR.test(char)) return false;
  }
  return false;
}

function alignFor(agent: string | undefined): "start" | "center" | "end" {
  if (agent === "v2" || agent === "v3") return "end";
  if (agent === "v1000") return "center";
  return "start";
}

function normalizeWord(word: LinerLyricWord): CanvasLyricWord {
  const start = Number.isFinite(word.t) ? word.t : 0;
  let end = typeof word.end === "number" && Number.isFinite(word.end) ? word.end : start;
  if (end < start) end = start;
  return { t: start, end, text: typeof word.text === "string" ? word.text : "" };
}

function normalizeLine(line: LinerLyricLine, nextStart: number | null): CanvasLyricLine {
  const hasStart = typeof line.t === "number" && Number.isFinite(line.t);
  const start = hasStart ? (line.t as number) : null;
  let end = typeof line.end === "number" && Number.isFinite(line.end) ? line.end : null;
  if (end === null && start !== null) {
    end = nextStart !== null ? Math.max(start, nextStart) : start + 5000;
  }
  const background = (line.background ?? [])
    .map((b) => normalizeLine(b, nextStart))
    .filter((b) => b.text.length > 0);
  const subtitleText = line.translation ?? line.romanization ?? null;
  return {
    startMs: start,
    endMs: end,
    text: typeof line.text === "string" ? line.text : "",
    words: (line.words ?? []).map(normalizeWord).filter((w) => w.text.length > 0),
    background,
    subtitle: subtitleText && subtitleText.trim() ? subtitleText.trim() : null,
    isInstrumental: Boolean(line.isInstrumental),
    align: alignFor(line.agent),
    rtl: isRtl(line.text ?? ""),
  };
}

function parsePlainLines(text: string): LinerLyricLine[] {
  return text
    .split(/\r?\n/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => ({ t: null, text: part }));
}

/** Normalize any accepted lyrics input into timed/untimed canvas lines. */
export function normalizeLinerLyrics(input: LinerLyricsInput): CanvasLyrics {
  if (!input) return { lines: [], timed: false, wordLevel: false };
  let rawLines: LinerLyricLine[];
  if (typeof input === "string") {
    rawLines = parsePlainLines(input);
  } else if (Array.isArray(input)) {
    rawLines = input;
  } else {
    rawLines = input.lines ?? [];
  }
  const lines: CanvasLyricLine[] = [];
  rawLines.forEach((line, index) => {
    const next = rawLines[index + 1];
    const nextStart =
      next && typeof next.t === "number" && Number.isFinite(next.t) ? next.t : null;
    const normalized = normalizeLine(line, nextStart);
    if (!normalized.text && !normalized.isInstrumental && normalized.background.length === 0) return;
    lines.push(normalized);
  });
  const timedLines = lines.filter((line) => line.startMs !== null);
  const timed = timedLines.length > 0 && timedLines.some((line) => (line.startMs ?? 0) > 0 || (line.endMs ?? 0) > 0);
  const wordLevel = lines.some((line) => line.words.length > 0);
  return { lines, timed, wordLevel };
}

/** The overlay only shows lyrics when at least one line has a real start time. */
export function overlayLyricsUsable(input: CanvasLyrics): boolean {
  if (!input.timed) return false;
  return input.lines.some((line) => line.startMs !== null && line.startMs > 0);
}

export interface LyricCursor {
  line: number;
  word: number;
}

export const NOWHERE: LyricCursor = { line: -1, word: -1 };

function lastStarted(items: readonly { t: number }[], positionMs: number): number {
  let lo = 0;
  let hi = items.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (items[mid]!.t <= positionMs) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return found;
}

/** lyricCursor(): the last line (and word) that has started at positionMs. */
export function lyricCursor(lyrics: CanvasLyrics | null, positionMs: number): LyricCursor {
  if (!lyrics || !lyrics.timed) return NOWHERE;
  const timed = lyrics.lines
    .map((line, index) => ({ line, index }))
    .filter((entry) => entry.line.startMs !== null)
    .map((entry) => ({ t: entry.line.startMs as number, index: entry.index }));
  if (timed.length === 0) return NOWHERE;
  const found = lastStarted(timed, positionMs);
  if (found < 0) return NOWHERE;
  const lineIndex = timed[found]!.index;
  const words = lyrics.lines[lineIndex]!.words;
  if (!words.length) return { line: lineIndex, word: -1 };
  let wordIndex = -1;
  for (let i = 0; i < words.length; i += 1) {
    if (words[i]!.t <= positionMs) wordIndex = i;
    else break;
  }
  return { line: lineIndex, word: wordIndex };
}

export function sameCursor(a: LyricCursor, b: LyricCursor): boolean {
  return a.line === b.line && a.word === b.word;
}

/** Active line index for simple line-level views. */
export function activeLineIndex(lyrics: CanvasLyrics, positionMs: number): number {
  return lyricCursor(lyrics, positionMs).line;
}

/** Split a line's text into word pieces when word timings are absent. */
export function lineWordPieces(text: string, startMs: number, endMs: number): CanvasLyricWord[] {
  const chunks = text.match(/\S+\s*/g) ?? [];
  if (chunks.length === 0) return [];
  const totalLetters = chunks.reduce((n, c) => n + c.trim().length, 0) || 1;
  const span = Math.max(1, endMs - startMs);
  let cursor = 0;
  return chunks.map((chunk) => {
    const start = startMs + (span * cursor) / totalLetters;
    cursor += chunk.trim().length;
    const end = startMs + (span * cursor) / totalLetters;
    return { t: start, end, text: chunk };
  });
}

/**
 * Overlay lyrics: timed lines cut down for the tray. Null for plain or missing
 * lyrics so the overlay only shows its tray for line- or word-level sync.
 */
export function toOverlayLyrics(
  input: LinerLyricsInput,
  trackId: string,
): OverlayLyrics | null {
  const canvas = normalizeLinerLyrics(input);
  if (!canvas.timed) return null;
  const timed = canvas.lines.filter((line) => line.startMs !== null);
  if (timed.length === 0 || !timed.some((line) => (line.startMs ?? 0) > 0)) return null;

  const out: OverlayLyricLine[] = timed.map((line) => {
    const words: OverlayLyricWord[] = [];
    for (const word of line.words) {
      if (word.text.trim().length === 0) {
        const last = words[words.length - 1];
        if (last && !/\s$/.test(last.text)) last.text += " ";
        continue;
      }
      words.push({ t: word.t, e: word.end, text: word.text });
    }
    return {
      t: line.startMs as number,
      text: line.isInstrumental ? "" : line.text.trim(),
      ...(words.length > 0 ? { words } : {}),
    };
  });
  const withText = out.filter((line) => line.text.length > 0);
  const wordLevel =
    withText.length > 0 && withText.every((line) => (line.words?.length ?? 0) > 0);
  return { trackId, wordLevel, lines: out };
}

/** Overlay cursor over start times: the last line (and word) that has started. */
export function overlayLyricCursor(
  lyrics: OverlayLyrics | null,
  positionMs: number,
): LyricCursor {
  if (!lyrics) return NOWHERE;
  const line = lastStarted(lyrics.lines, positionMs);
  if (line < 0) return NOWHERE;
  const words = lyrics.wordLevel ? lyrics.lines[line]!.words : undefined;
  return { line, word: words ? lastStarted(words, positionMs) : -1 };
}
