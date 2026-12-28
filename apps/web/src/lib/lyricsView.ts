import type { Lyrics, LyricLine, LyricWord } from "./lyrics.ts";
import {
  isSectionHeader,
  makeMotionLine,
  type MotionLine,
  type MotionWord,
} from "./lyricsMotion.ts";

export interface LyricToken {
  space?: string;
  word?: LyricWord;
  wi?: number;
  core?: string;
}

export interface LyricRowBackground {
  t: number;
  end?: number | null;
  text: string;
  words?: LyricWord[];
  wordSynced?: boolean;
  tokens?: LyricToken[];
  flagIndex?: number;
  motion?: MotionLine;
  hasKnownEnd?: boolean;
}

export interface LyricRow {
  t: number | null;
  end?: number | null;
  text: string;
  words?: LyricWord[];
  wordSynced?: boolean;
  tokens?: LyricToken[];
  background?: LyricRowBackground[];
  music?: boolean;
  gap?: boolean;
  section?: boolean;
  knownEnd?: boolean;
  motion?: MotionLine;
}

const LYRIC_INTRO_MIN = 4;
const LYRIC_GAP_MIN = 10;

function singFor(text: string) {
  return Math.min(6, Math.max(3, text.length * 0.18));
}

function stripParens(text: string) {
  return text.replace(/[()]/g, "").trim();
}

function normalizeWords(words: LyricWord[] | undefined): LyricWord[] {
  const out: LyricWord[] = [];
  for (const word of words ?? []) {
    const text = word.text.trim();
    if (!text) continue;
    out.push({ ...word, text });
  }
  return out;
}

function toMotionWords(words: LyricWord[], fallbackEndMs?: number): MotionWord[] {
  return words.map((word, index) => {
    const startMs = Math.max(0, word.t * 1000);
    const rawEnd = typeof word.end === "number" && Number.isFinite(word.end) ? word.end * 1000 : startMs;
    let endMs = rawEnd;
    const punctuationOnly = !/[\p{L}\p{N}]/u.test(word.text);
    if (punctuationOnly) {
      const next = words[index + 1];
      const nextStart = next ? Math.max(0, next.t * 1000) : null;
      if (!(rawEnd > startMs)) endMs = startMs;
      else if (nextStart != null && nextStart <= startMs) endMs = startMs;
      else if (nextStart != null && nextStart < rawEnd) endMs = nextStart;
      else endMs = rawEnd;
    } else if (!(endMs > startMs)) {
      const next = words[index + 1];
      const nextStart = next ? Math.max(0, next.t * 1000) : 0;
      if (nextStart > startMs) endMs = nextStart;
      else if (typeof fallbackEndMs === "number" && fallbackEndMs > startMs) endMs = fallbackEndMs;
      else endMs = startMs + Math.max(180, Math.min(900, word.text.length * 90));
    }
    return { startMs, endMs, text: word.text };
  });
}

export function tokenizeWords(words: LyricWord[] | undefined, text: string): LyricToken[] {
  if (!words || !words.length) {
    return text ? [{ space: text }] : [];
  }
  const tokens: LyricToken[] = [];
  let offset = 0;
  for (let wi = 0; wi < words.length; wi += 1) {
    const word = words[wi];
    const core = word.text;
    if (!core) continue;
    const start = text.indexOf(core, offset);
    if (start < 0) {
      if (offset < text.length) tokens.push({ space: text.slice(offset) });
      offset = text.length;
      break;
    }
    if (start > offset) tokens.push({ space: text.slice(offset, start) });
    tokens.push({ word, wi, core });
    offset = start + core.length;
  }
  if (offset < text.length) tokens.push({ space: text.slice(offset) });
  if (!tokens.length && text) tokens.push({ space: text });
  return tokens;
}

function makeGapRow(t: number, end: number | null): LyricRow {
  return {
    t,
    end,
    text: "",
    gap: true,
    music: true,
    motion: makeMotionLine(t * 1000, null, "", [], null),
  };
}

export function buildLyricRows(
  source: Lyrics | null,
  durationSec: number,
  showBackground: boolean,
  wordByWord: boolean,
): LyricRow[] {
  if (!source) return [];
  if (!source.synced) {
    return source.lines.map((line) => {
      const text = line.text;
      if (!text.trim()) return { t: null as number | null, text: "", gap: true };
      if (isSectionHeader(text)) return { t: null as number | null, text, section: true };
      return { t: null as number | null, text };
    });
  }
  const src = source.lines.filter(
    (line): line is LyricLine & { t: number } => line.t != null,
  );
  const rows: LyricRow[] = [];
  if (src.length && src[0].t >= LYRIC_INTRO_MIN) {
    rows.push(makeGapRow(0, src[0].t));
  }
  for (let i = 0; i < src.length; i += 1) {
    const line = src[i];
    const nextT = i + 1 < src.length ? src[i + 1].t : durationSec > 0 ? durationSec : null;
    if (!line.text.trim()) {
      if (!rows.length || !rows[rows.length - 1].gap) {
        rows.push(makeGapRow(line.t, nextT));
      }
      continue;
    }
    const fallbackEnd = line.end ?? nextT;
    const realWords = !!(line.words && line.words.length);
    const normWords = normalizeWords(line.words);
    const useWords = wordByWord && normWords.length > 0;
    const background: LyricRowBackground[] | undefined =
      showBackground && line.background && line.background.length
        ? line.background.map((group) => {
            const stripped = stripParens(group.text);
            const cleanedText = stripped || group.text;
            const realGroupWords = !!(group.words && group.words.length);
            const normGroupWords = stripped
              ? normalizeWords(
                  (group.words ?? []).map((word) => ({ ...word, text: stripParens(word.text) })),
                )
              : normalizeWords(group.words);
            const useGroupWords = wordByWord && normGroupWords.length > 0;
            const groupEndMs =
              group.end != null ? group.end * 1000 : (fallbackEnd != null ? fallbackEnd * 1000 : null);
            const groupMotion = makeMotionLine(
              group.t * 1000,
              group.end != null ? group.end * 1000 : null,
              cleanedText,
              useGroupWords ? toMotionWords(normGroupWords, groupEndMs ?? undefined) : [],
              null,
            );
            const tokens = useGroupWords ? tokenizeWords(normGroupWords, cleanedText) : undefined;
            return {
              t: group.t,
              end: group.end ?? fallbackEnd,
              text: cleanedText,
              ...(useGroupWords ? { words: normGroupWords, tokens, wordSynced: true } : {}),
              motion: groupMotion,
              hasKnownEnd: realGroupWords || group.end != null,
            };
          })
        : undefined;
    let bgEndMax: number | null = null;
    if (background) {
      for (const group of background) {
        if (group.motion && (bgEndMax == null || group.motion.endMs > bgEndMax)) {
          bgEndMax = group.motion.endMs;
        }
      }
    }
    const motion = makeMotionLine(
      line.t * 1000,
      line.end != null ? line.end * 1000 : null,
      line.text,
      useWords ? toMotionWords(normWords, fallbackEnd != null ? fallbackEnd * 1000 : undefined) : [],
      bgEndMax,
    );
    rows.push({
      t: line.t,
      end: fallbackEnd,
      text: line.text,
      wordSynced: useWords,
      knownEnd: realWords || line.end != null,
      ...(useWords ? { words: normWords, tokens: tokenizeWords(normWords, line.text) } : {}),
      ...(background ? { background } : {}),
      motion,
    });
    if (nextT != null && nextT - line.t >= LYRIC_GAP_MIN) {
      const at = line.t + singFor(line.text);
      if (nextT - at >= LYRIC_GAP_MIN / 2) {
        rows.push(makeGapRow(at, nextT));
      }
    }
  }
  let flagIndex = 0;
  for (const row of rows) {
    if (!row.background) continue;
    for (const group of row.background) group.flagIndex = flagIndex++;
  }
  return rows;
}
