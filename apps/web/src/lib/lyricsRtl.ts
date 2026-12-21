import type { LyricWord } from "./lyrics.ts";

export type TextDirection = "rtl" | "ltr";

const RTL_CHAR_RE = /[\u0590-\u05FF\u0600-\u06FF\u0700-\u074F\u0750-\u077F\u08A0-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF\u{1E800}-\u{1E8DF}\u{1EE00}-\u{1EEFF}]/u;
const LTR_STRONG_RE = /[A-Za-z\u00C0-\u024F\u0370-\u03FF\u0400-\u052F]/;
const DIGIT_RE = /[0-9\u0660-\u0669\u06F0-\u06F9]/;

function strongCounts(text: string) {
  let rtl = 0;
  let ltr = 0;
  let first: TextDirection | null = null;
  for (const ch of text) {
    if (RTL_CHAR_RE.test(ch)) {
      rtl++;
      first ??= "rtl";
    } else if (LTR_STRONG_RE.test(ch)) {
      ltr++;
      first ??= "ltr";
    }
  }
  return { rtl, ltr, first };
}

export function textDirection(text: string): TextDirection {
  const { rtl, ltr, first } = strongCounts(text);
  if (first === "rtl" || rtl > ltr) return "rtl";
  if (ltr > 0) return "ltr";
  return "ltr";
}

export function isRtlText(text: string): boolean {
  return textDirection(text) === "rtl";
}

export function wordDirection(text: string): TextDirection | undefined {
  const { rtl, ltr } = strongCounts(text);
  if (rtl || ltr) return textDirection(text);
  return DIGIT_RE.test(text) ? "ltr" : undefined;
}

export function wordFillAngle(text: string, lineDir?: TextDirection): "270deg" | "90deg" {
  const dir = wordDirection(text) ?? lineDir ?? textDirection(text);
  return dir === "rtl" ? "270deg" : "90deg";
}

export interface WordTextParts {
  leading: string;
  core: string;
  trailing: string;
}

export function splitWordText(text: string): WordTextParts {
  const leading = text.match(/^\s*/)?.[0] ?? "";
  const rest = text.slice(leading.length);
  const trailing = rest.match(/\s*$/)?.[0] ?? "";
  const core = rest.slice(0, rest.length - trailing.length);
  return { leading, core, trailing };
}

export interface LyricWordItem {
  index: number;
  word: LyricWord;
  core: string;
  gapBefore: string;
}

export interface LyricWordRun {
  dir: TextDirection;
  leading: string;
  trailing: string;
  items: LyricWordItem[];
}

function gapOf(value: string) {
  return value ? " " : "";
}

export function layoutWordRuns(
  words: readonly LyricWord[],
  lineDir?: TextDirection,
): LyricWordRun[] {
  if (!words.length) return [];
  const parts = words.map((word) => splitWordText(word.text));
  const baseDir = lineDir ?? textDirection(words.map((word) => word.text).join(" "));
  const explicit = parts.map((part) => wordDirection(part.core));
  const effective = explicit.map((dir, i): TextDirection => {
    if (dir) return dir;
    let prev: TextDirection | undefined;
    for (let j = i - 1; j >= 0; j--) {
      if (explicit[j]) {
        prev = explicit[j];
        break;
      }
    }
    let next: TextDirection | undefined;
    for (let j = i + 1; j < explicit.length; j++) {
      if (explicit[j]) {
        next = explicit[j];
        break;
      }
    }
    if (prev && next) return prev === next ? prev : baseDir;
    return prev ?? next ?? baseDir;
  });

  const gaps = parts.slice(0, -1).map((part, i) => gapOf(part.trailing || parts[i + 1].leading));
  const grouped: { dir: TextDirection; indices: number[] }[] = [];
  for (let i = 0; i < words.length; i++) {
    const last = grouped[grouped.length - 1];
    if (last && last.dir === effective[i]) {
      last.indices.push(i);
    } else {
      grouped.push({ dir: effective[i], indices: [i] });
    }
  }

  return grouped.map((group) => {
    const first = group.indices[0];
    const last = group.indices[group.indices.length - 1];
    return {
      dir: group.dir,
      leading: first === 0 ? gapOf(parts[first].leading) : "",
      trailing: last === words.length - 1 ? gapOf(parts[last].trailing) : gaps[last],
      items: group.indices.map((index) => ({
        index,
        word: words[index],
        core: parts[index].core,
        gapBefore: index === first ? "" : gaps[index - 1],
      })),
    };
  });
}

export function wordTokens(text: string): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  const pieces = trimmed.split(/\s+/);
  if (pieces.length === 1) {
    const chars = Array.from(trimmed);
    if (chars.length > 1 && chars.some((ch) => /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff\uac00-\ud7af]/.test(ch))) {
      return chars;
    }
  }
  return pieces;
}

export function synthesizeWords(
  text: string,
  start: number,
  end: number | null | undefined,
): LyricWord[] | undefined {
  const tokens = wordTokens(text);
  if (!tokens.length) return undefined;
  const tight = tokens.length > 1 && tokens.join("") === text.trim();
  const natural = Math.max(
    1.3,
    Math.min(6.5, tokens.reduce((sum, token) => sum + token.length + 1, 0) * 0.17),
  );
  const available = end != null && end > start ? end - start : natural;
  const span = Math.max(0.45, Math.min(available, natural));
  const weights = tokens.map((token) => Math.max(1, Array.from(token.replace(/\s+/g, "")).length));
  const total = weights.reduce((sum, weight) => sum + weight, 0) || 1;
  let cursor = 0;
  return tokens.map((token, index) => {
    const weight = weights[index];
    const t = start + (cursor / total) * span;
    cursor += weight;
    const wordEnd = start + (cursor / total) * span;
    const suffix = !tight && index < tokens.length - 1 ? " " : "";
    return { t, end: wordEnd, text: `${token}${suffix}` };
  });
}
