// Canvas lyric engine ported from Liner's src/features/lyrics/canvas/.
// Includes easing, exit clock, token highlighting, layout, scroll motion,
// edge fog, line bitmap cache, live layer and the draw loop.
import type { CanvasLyrics, CanvasLyricLine } from "./types.ts";

// ── easing.ts ────────────────────────────────────────────────────────────────
export type Easing = (progress: number) => number;

export function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

export function cubicBezier(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): Easing {
  const ax = 3 * x1 - 3 * x2 + 1;
  const bx = 3 * x2 - 6 * x1;
  const cx = 3 * x1;
  const ay = 3 * y1 - 3 * y2 + 1;
  const by = 3 * y2 - 6 * y1;
  const cy = 3 * y1;
  const sampleX = (t: number) => ((ax * t + bx) * t + cx) * t;
  const sampleY = (t: number) => ((ay * t + by) * t + cy) * t;
  const slopeX = (t: number) => (3 * ax * t + 2 * bx) * t + cx;

  const solve = (x: number) => {
    let t = x;
    for (let i = 0; i < 6; i++) {
      const error = sampleX(t) - x;
      const slope = slopeX(t);
      if (Math.abs(error) < 1e-5 || Math.abs(slope) < 1e-6) break;
      t -= error / slope;
    }
    if (t >= 0 && t <= 1 && Math.abs(sampleX(t) - x) < 1e-4) return t;
    let low = 0;
    let high = 1;
    t = x;
    for (let i = 0; i < 20; i++) {
      if (sampleX(t) < x) low = t;
      else high = t;
      t = (low + high) / 2;
    }
    return t;
  };

  return (progress) => {
    const x = clamp01(progress);
    if (x === 0 || x === 1) return x;
    return sampleY(solve(x));
  };
}

export const scrollEasing = cubicBezier(0.86, 0, 0.2, 1);
export const fogEasing = cubicBezier(0.22, 1, 0.36, 1);
export const cssEase = cubicBezier(0.25, 0.1, 0.25, 1);

// ── types.ts ─────────────────────────────────────────────────────────────────
export type LineAlign = "start" | "end" | "center";

export interface LyricToken {
  text: string;
  startMs: number;
  durationMs: number;
  background: boolean;
  space: boolean;
}

export interface LyricLineModel {
  startMs: number;
  durationMs: number;
  endMs: number;
  nextStartMs: number;
  align: LineAlign;
  rtl: boolean;
  instrumental: boolean;
  tokens: LyricToken[];
  subtitle: string | null;
}

export interface LyricsModel {
  lines: LyricLineModel[];
  shiftMs: number;
  timed: boolean;
}

export interface PlacedToken {
  token: LyricToken;
  x: number;
  baseline: number;
  width: number;
}

export interface PlacedText {
  text: string;
  x: number;
  baseline: number;
}

export interface LineLayout {
  line: LyricLineModel;
  top: number;
  height: number;
  tokens: PlacedToken[];
  subtitle: PlacedText[];
}

export interface LyricsTypography {
  family: string;
  size: number;
  weight: number;
  lineHeight: number;
  paddingY: number;
  paddingX: number;
}

// ── tokens.ts ────────────────────────────────────────────────────────────────
const LINE_SYNCED_DELAY_MS = 50;
const SPACE = /^\s+$/u;

export interface WordGroup {
  background: boolean;
  tokens: LyricToken[];
}

export type LineItem = WordGroup | LyricToken;

export function lineSyncedTokens(text: string, startMs: number): LyricToken[] {
  let wordIndex = 0;
  return (text.match(/\s+|\S+/gu) ?? []).map((chunk): LyricToken => {
    if (SPACE.test(chunk)) {
      return { text: chunk, startMs: 0, durationMs: 0, background: false, space: true };
    }
    const token: LyricToken = {
      text: chunk,
      startMs: startMs + wordIndex * LINE_SYNCED_DELAY_MS,
      durationMs: 0,
      background: false,
      space: false,
    };
    wordIndex += 1;
    return token;
  });
}

export function groupTokens(tokens: LyricToken[]): LineItem[] {
  const items: LineItem[] = [];
  let current: WordGroup | null = null;
  for (const token of tokens) {
    if (token.space) {
      current = null;
      items.push(token);
      continue;
    }
    if (!current || current.background !== token.background) {
      current = { background: token.background, tokens: [] };
      items.push(current);
    }
    current.tokens.push(token);
  }
  return items;
}

export function isGroup(item: LineItem): item is WordGroup {
  return "tokens" in item;
}

// ── font constants ───────────────────────────────────────────────────────────
export const LYRICS_TYPOGRAPHY: LyricsTypography = {
  family: "Montserrat, system-ui, sans-serif",
  size: 32,
  weight: 600,
  lineHeight: 44.8,
  paddingY: 20,
  paddingX: 8,
};

export const BACKGROUND_SCALE = 0.75;
export const SUBTITLE_SCALE = 0.8;
export const SUBTITLE_GAP = 8;

export function mainFont(type: LyricsTypography): string {
  return `${type.weight} ${type.size}px ${type.family}`;
}

export function backgroundFont(type: LyricsTypography): string {
  return `500 ${type.size * BACKGROUND_SCALE}px ${type.family}`;
}

export function subtitleFont(type: LyricsTypography): string {
  return `${type.weight} ${type.size * SUBTITLE_SCALE}px ${type.family}`;
}

export function resolveFamily(element: Element): string {
  if (typeof getComputedStyle !== "function") return LYRICS_TYPOGRAPHY.family;
  const family = getComputedStyle(element)
    .getPropertyValue("--font-montserrat-family")
    .trim();
  return family ? `${family}, system-ui, sans-serif` : LYRICS_TYPOGRAPHY.family;
}

export async function loadLyricsFonts(
  type: LyricsTypography,
  text?: string,
): Promise<void> {
  if (typeof document === "undefined" || !document.fonts) return;
  await Promise.allSettled([
    document.fonts.load(mainFont(type), text),
    document.fonts.load(backgroundFont(type), text),
    document.fonts.load(subtitleFont(type), text),
  ]);
}

// ── model builder (replaces buildLines.ts + braccato parser) ─────────────────
const RICHSYNC_SHIFT_MS = 150;
const LINE_SYNC_SHIFT_MS = 115;

function lineTokens(line: CanvasLyricLine, background: boolean): LyricToken[] {
  const words = line.words;
  if (words.length > 0) {
    const joined = words.map((w) => w.text).join("");
    if (joined.trim().length > 0) {
      const ranges: { start: number; end: number; t: number; endT: number }[] = [];
      let offset = 0;
      for (const w of words) {
        const end = offset + w.text.length;
        ranges.push({
          start: offset,
          end,
          t: w.t,
          endT: typeof w.end === "number" && w.end >= w.t ? w.end : w.t,
        });
        offset = end;
      }
      const timeAt = (charIndex: number, isEnd: boolean): number => {
        const range = ranges.find((r) => charIndex >= r.start && charIndex < r.end);
        if (!range) return words[words.length - 1]?.t ?? line.startMs ?? 0;
        const span = Math.max(1, range.end - range.start);
        const ratio = Math.min(1, Math.max(0, (charIndex - range.start + (isEnd ? 1 : 0)) / span));
        return range.t + (range.endT - range.t) * ratio;
      };
      const tokens: LyricToken[] = [];
      const matcher = /\s+|\S+/gu;
      let match: RegExpExecArray | null;
      while ((match = matcher.exec(joined))) {
        const chunk = match[0];
        const startChar = match.index;
        if (SPACE.test(chunk)) {
          tokens.push({
            text: chunk,
            startMs: 0,
            durationMs: 0,
            background,
            space: true,
          });
          continue;
        }
        const endChar = startChar + chunk.length - 1;
        const startMs = timeAt(startChar, false);
        const endMs = Math.max(startMs, timeAt(endChar, true));
        tokens.push({
          text: chunk,
          startMs,
          durationMs: endMs - startMs,
          background,
          space: false,
        });
      }
      return tokens;
    }
  }
  return lineSyncedTokens(line.text, line.startMs ?? 0).map((token) => ({
    ...token,
    background,
  }));
}

export function canvasLyricsToModel(source: CanvasLyrics): LyricsModel {
  const timedLines = source.lines.filter((line) => line.startMs !== null);
  const timed =
    timedLines.length > 0 &&
    timedLines.some((line) => (line.startMs ?? 0) !== 0 || (line.endMs ?? 0) !== 0);
  const lines = source.lines.map((line, index): LyricLineModel => {
    const startMs = line.startMs ?? 0;
    const rawEnd = line.endMs ?? null;
    const durationMs =
      line.startMs !== null
        ? Math.max(0, (rawEnd ?? startMs + 5000) - startMs)
        : 0;
    const next = source.lines[index + 1];
    const nextStartMs =
      source.timed && next && next.startMs !== null
        ? next.startMs
        : line.startMs !== null
          ? startMs + durationMs + 1000
          : Number.POSITIVE_INFINITY;
    const tokens: LyricToken[] = line.isInstrumental
      ? []
      : [
          ...lineTokens(line, false),
          ...line.background.flatMap((bg) => lineTokens(bg, true)),
        ];
    return {
      startMs,
      durationMs,
      endMs: startMs + durationMs,
      nextStartMs,
      align: line.align,
      rtl: line.rtl,
      instrumental: line.isInstrumental,
      tokens,
      subtitle: line.subtitle ?? null,
    };
  });
  const hasTimedParts = source.lines.some(
    (line) =>
      !line.isInstrumental &&
      (line.words.some((w) => (w.end ?? w.t) > w.t) ||
        line.background.some((bg) => bg.words.length > 0)),
  );
  return {
    lines,
    shiftMs: hasTimedParts ? RICHSYNC_SHIFT_MS : LINE_SYNC_SHIFT_MS,
    timed,
  };
}

// ── exitClock.ts ─────────────────────────────────────────────────────────────
const FADE_OUT_MS = 500;
const LINE_END_PAD_MS = 50;
const REWIND_MS = 200;
const seenAt = new WeakMap<LyricLineModel, number>();

export function lineExitMs(line: LyricLineModel): number {
  return Math.max(line.nextStartMs, line.endMs + LINE_END_PAD_MS);
}

export function exitElapsedMs(
  line: LyricLineModel,
  timeMs: number,
  now: number,
): number | null {
  const exit = lineExitMs(line);
  if (timeMs < exit) {
    if (timeMs < exit - REWIND_MS) seenAt.delete(line);
    return null;
  }
  const mediaElapsed = timeMs - exit;
  const seen = seenAt.get(line) ?? now - mediaElapsed;
  seenAt.set(line, seen);
  return Math.max(mediaElapsed, now - seen);
}

export function exitFade(
  line: LyricLineModel,
  timeMs: number,
  now: number,
): number {
  const elapsed = exitElapsedMs(line, timeMs, now);
  if (elapsed === null) return 1;
  return 1 - cssEase(clamp01(elapsed / FADE_OUT_MS));
}

export function isExiting(
  line: LyricLineModel,
  timeMs: number,
  now: number,
): boolean {
  const elapsed = exitElapsedMs(line, timeMs, now);
  return elapsed !== null && elapsed < FADE_OUT_MS + 50;
}

// ── timing.ts ────────────────────────────────────────────────────────────────
const SWIPE_LEAD_RATIO = 0.1;
const SWIPE_DURATION_RATIO = 1.6;
const SWIPE_START_FROM = -0.2;
const SWIPE_START_TO = 1.4;
const SWIPE_WIDTH = 0.1;
const FADE_IN_MS = 330;
const SETUP_EARLY_MS = 2000;
const LONG_WORD_MS = 1500;
const GLOW_RATIO = 1.2;
const GLOW_MIN_MS = 1200;
const GLOW_RADIUS_REM = 0.8;

export interface TokenHighlight {
  opacity: number;
  solid: number;
  clear: number;
  glowRem: number;
}

export function isLineSelected(line: LyricLineModel, timeMs: number): boolean {
  return timeMs + SETUP_EARLY_MS >= line.startMs && timeMs < lineExitMs(line);
}

function sweepAt(token: LyricToken, elapsedMs: number): number {
  const swipeMs = token.durationMs * SWIPE_DURATION_RATIO;
  if (swipeMs <= 0) return SWIPE_START_TO;
  const swipeTime = Math.min(
    elapsedMs + token.durationMs * SWIPE_LEAD_RATIO,
    swipeMs,
  );
  return (
    SWIPE_START_FROM +
    ((SWIPE_START_TO - SWIPE_START_FROM) * swipeTime) / swipeMs
  );
}

function glowAt(token: LyricToken, elapsedMs: number): number {
  if (token.durationMs <= LONG_WORD_MS) return 0;
  const glowMs = Math.max(token.durationMs * GLOW_RATIO, GLOW_MIN_MS);
  if (elapsedMs >= glowMs) return 0;
  return GLOW_RADIUS_REM * (1 - cssEase(elapsedMs / glowMs));
}

export function tokenHighlight(
  token: LyricToken,
  line: LyricLineModel,
  timeMs: number,
  now: number,
): TokenHighlight | null {
  const exit = lineExitMs(line);
  if (timeMs < token.startMs || token.startMs > exit) return null;
  const elapsed = timeMs - token.startMs;
  if (timeMs >= exit) {
    const opacity = exitFade(line, timeMs, now);
    if (opacity <= 0) return null;
    return {
      opacity,
      solid: SWIPE_START_TO,
      clear: SWIPE_START_TO,
      glowRem: 0,
    };
  }
  if (token.durationMs <= 0) {
    const opacity = cssEase(clamp01(elapsed / FADE_IN_MS));
    return {
      opacity,
      solid: SWIPE_START_TO,
      clear: SWIPE_START_TO,
      glowRem: 0,
    };
  }
  const solid = sweepAt(token, elapsed);
  return {
    opacity: 1,
    solid,
    clear: solid + SWIPE_WIDTH,
    glowRem: glowAt(token, elapsed),
  };
}

function tokenSettleMs(token: LyricToken): number {
  if (token.durationMs <= 0) return FADE_IN_MS;
  const sweep = token.durationMs * SWIPE_DURATION_RATIO;
  if (token.durationMs <= LONG_WORD_MS) return sweep;
  return Math.max(sweep, token.durationMs * GLOW_RATIO, GLOW_MIN_MS);
}

export function isLineAnimating(
  line: LyricLineModel,
  timeMs: number,
  now: number,
): boolean {
  const exiting = isExiting(line, timeMs, now);
  if (timeMs >= lineExitMs(line)) return exiting;
  if (!isLineSelected(line, timeMs)) return false;
  if (line.instrumental) return true;
  return line.tokens.some(
    (token) =>
      !token.space &&
      timeMs >= token.startMs - 50 &&
      timeMs <= token.startMs + tokenSettleMs(token) + 50,
  );
}

// ── wrapRuns.ts ──────────────────────────────────────────────────────────────
export interface Run {
  width: number;
  inkWidth: number;
  breakAfter: boolean;
}

export interface PlacedRun {
  index: number;
  row: number;
  x: number;
}

function chunkRuns(runs: Run[]): number[][] {
  const chunks: number[][] = [];
  let current: number[] = [];
  runs.forEach((run, index) => {
    current.push(index);
    if (run.breakAfter) {
      chunks.push(current);
      current = [];
    }
  });
  if (current.length > 0) chunks.push(current);
  return chunks;
}

function chunkInk(runs: Run[], chunk: number[]): number {
  let width = 0;
  chunk.forEach((index, position) => {
    width +=
      position === chunk.length - 1 ? runs[index]!.inkWidth : runs[index]!.width;
  });
  return width;
}

export function wrapRuns(runs: Run[], maxWidth: number): PlacedRun[] {
  const placed: PlacedRun[] = [];
  let row = 0;
  let x = 0;
  for (const chunk of chunkRuns(runs)) {
    if (x > 0 && x + chunkInk(runs, chunk) > maxWidth) {
      row += 1;
      x = 0;
    }
    for (const index of chunk) {
      const run = runs[index]!;
      if (x > 0 && x + run.inkWidth > maxWidth) {
        row += 1;
        x = 0;
      }
      placed.push({ index, row, x });
      x += run.width;
    }
  }
  return placed;
}

export function rowExtents(runs: Run[], placed: PlacedRun[]): number[] {
  const extents: number[] = [];
  for (const item of placed) {
    const end = item.x + runs[item.index]!.inkWidth;
    extents[item.row] = Math.max(extents[item.row] ?? 0, end);
  }
  return extents;
}

export function alignOffset(
  align: "start" | "end" | "center",
  rowWidth: number,
  maxWidth: number,
): number {
  if (align === "start") return 0;
  if (rowWidth > maxWidth) return (maxWidth - rowWidth) / 2;
  if (align === "end") return maxWidth - rowWidth;
  return (maxWidth - rowWidth) / 2;
}

// ── textMeasure.ts ───────────────────────────────────────────────────────────
export interface TextMeasure {
  width: (font: string, text: string) => number;
  ascent: (font: string) => number;
  descent: (font: string) => number;
}

export function createTextMeasure(ctx: CanvasRenderingContext2D): TextMeasure {
  const widths = new Map<string, number>();
  const metrics = new Map<string, TextMetrics>();

  const metricsFor = (font: string) => {
    const cached = metrics.get(font);
    if (cached) return cached;
    ctx.font = font;
    const next = ctx.measureText("Hg");
    metrics.set(font, next);
    return next;
  };

  return {
    width: (font, text) => {
      const key = `${font}\u0000${text}`;
      const cached = widths.get(key);
      if (cached !== undefined) return cached;
      ctx.font = font;
      const value = ctx.measureText(text).width;
      widths.set(key, value);
      return value;
    },
    ascent: (font) => metricsFor(font).fontBoundingBoxAscent ?? 0,
    descent: (font) => metricsFor(font).fontBoundingBoxDescent ?? 0,
  };
}

// ── layoutBlock.ts ───────────────────────────────────────────────────────────
export interface BlockFrame {
  left: number;
  width: number;
}

export interface PlacedBlock {
  tokens: PlacedToken[];
  rows: number;
}

interface BlockRun extends Run {
  tokens: LyricToken[];
}

function blockRuns(tokens: LyricToken[], font: string, measure: TextMeasure) {
  const runs: BlockRun[] = [];
  let pendingSpace = "";
  for (const item of groupTokens(tokens)) {
    if (!isGroup(item)) {
      pendingSpace += item.text;
      continue;
    }
    if (runs.length > 0 && pendingSpace) {
      const width = measure.width(font, " ");
      runs.push({ width, inkWidth: 0, breakAfter: true, tokens: [] });
    }
    pendingSpace = "";
    const width = item.tokens.reduce(
      (total, token) => total + measure.width(font, token.text),
      0,
    );
    runs.push({
      width,
      inkWidth: width,
      breakAfter: false,
      tokens: item.tokens,
    });
  }
  return runs;
}

export function layoutBlock(
  line: LyricLineModel,
  tokens: LyricToken[],
  font: string,
  measure: TextMeasure,
  frame: BlockFrame,
  baselineAt: (row: number) => number,
): PlacedBlock {
  const runs = blockRuns(tokens, font, measure);
  const placed = wrapRuns(runs, frame.width);
  const extents = rowExtents(runs, placed);
  const align = line.rtl && line.align === "start" ? "end" : line.align;
  const result: PlacedToken[] = [];
  for (const item of placed) {
    const run = runs[item.index]!;
    const rowWidth = extents[item.row] ?? 0;
    const shift = frame.left + alignOffset(align, rowWidth, frame.width);
    let cursor = item.x;
    for (const token of run.tokens) {
      const width = measure.width(font, token.text);
      const logical = line.rtl ? rowWidth - cursor - width : cursor;
      result.push({
        token,
        x: shift + logical,
        baseline: baselineAt(item.row),
        width,
      });
      cursor += width;
    }
  }
  return { tokens: result, rows: extents.length };
}

// ── layoutLines.ts ───────────────────────────────────────────────────────────
export interface LayoutFrame extends BlockFrame {
  top: number;
}

function layoutSubtitle(
  line: LyricLineModel,
  measure: TextMeasure,
  type: LyricsTypography,
  frame: LayoutFrame,
  top: number,
): { items: PlacedText[]; rows: number } {
  if (!line.subtitle) return { items: [], rows: 0 };
  const font = subtitleFont(type);
  const chunks = line.subtitle.match(/\S+\s*/g) ?? [];
  const runs: Run[] = chunks.map((chunk) => ({
    width: measure.width(font, chunk),
    inkWidth: measure.width(font, chunk.trimEnd()),
    breakAfter: true,
  }));
  const placed = wrapRuns(runs, frame.width);
  const extents = rowExtents(runs, placed);
  const align = line.rtl && line.align === "start" ? "end" : line.align;
  const rowHeight = type.size * SUBTITLE_SCALE * 1.3;
  const items = placed.map((item): PlacedText => {
    const ink = runs[item.index]!.inkWidth;
    const rowWidth = extents[item.row] ?? 0;
    const logical = line.rtl ? rowWidth - item.x - ink : item.x;
    return {
      text: chunks[item.index]!.trimEnd(),
      x: frame.left + alignOffset(align, rowWidth, frame.width) + logical,
      baseline: top + item.row * rowHeight + rowHeight * 0.78,
    };
  });
  return { items, rows: extents.length };
}

function layoutSung(
  line: LyricLineModel,
  measure: TextMeasure,
  type: LyricsTypography,
  frame: LayoutFrame,
  top: number,
): LineLayout {
  const font = mainFont(type);
  const ascent = Math.round(measure.ascent(font));
  const descent = Math.round(measure.descent(font));
  const baselineInRow =
    Math.floor((type.lineHeight - ascent - descent) / 2) + ascent;
  const rowBaseline = (row: number) =>
    type.paddingY + row * type.lineHeight + baselineInRow;
  const main = layoutBlock(
    line,
    line.tokens.filter((token) => token.space || !token.background),
    font,
    measure,
    frame,
    rowBaseline,
  );
  const background = layoutBlock(
    line,
    line.tokens.filter((token) => token.space || token.background),
    backgroundFont(type),
    measure,
    frame,
    (row) => rowBaseline(main.rows + row),
  );
  const rows = main.rows + background.rows;
  const textBottom = type.paddingY + rows * type.lineHeight;
  const subtitle = layoutSubtitle(
    line,
    measure,
    type,
    frame,
    textBottom + SUBTITLE_GAP,
  );
  const subtitleHeight =
    subtitle.rows > 0
      ? SUBTITLE_GAP + subtitle.rows * type.size * SUBTITLE_SCALE * 1.3
      : 0;
  return {
    line,
    top,
    height: textBottom + subtitleHeight + type.paddingY,
    tokens: [...main.tokens, ...background.tokens],
    subtitle: subtitle.items,
  };
}

export function layoutLines(
  lines: LyricLineModel[],
  measure: TextMeasure,
  type: LyricsTypography,
  frame: LayoutFrame,
): LineLayout[] {
  let top = frame.top;
  return lines.map((line): LineLayout => {
    const layout = line.instrumental
      ? {
          line,
          top,
          height: type.paddingY * 2 + type.size,
          tokens: [],
          subtitle: [],
        }
      : layoutSung(line, measure, type, frame, top);
    top += layout.height;
    return layout;
  });
}

// ── scrollPlan.ts ────────────────────────────────────────────────────────────
export const SCROLL_TIME_OFFSET_MS = 500;
export const TARGET_RATIO = 0.37;
const EARLY_SCROLL_CONSIDER_MS = 540;
const ENDING_THRESHOLD_MS = 500;

export interface ScrollTarget {
  active: number[];
  scrollTop: number;
  anchor: number;
  overflows: boolean;
}

export function activeLineIndices(layouts: LineLayout[], scrollTime: number) {
  const active: number[] = [];
  layouts.forEach(({ line }, index) => {
    if (
      scrollTime >= line.startMs - EARLY_SCROLL_CONSIDER_MS &&
      (scrollTime < line.nextStartMs || scrollTime < line.endMs)
    ) {
      active.push(index);
    }
  });
  return active.length > 0 || layouts.length === 0 ? active : [0];
}

function findAnchor(layouts: LineLayout[], sung: number[], scrollTime: number) {
  const running = sung.filter((index) => {
    const { line } = layouts[index]!;
    return line.startMs <= scrollTime && scrollTime < line.endMs;
  });
  const started = sung.filter(
    (index) => layouts[index]!.line.startMs <= scrollTime,
  );
  return running.at(-1) ?? started.at(-1) ?? sung[0]!;
}

export function scrollTarget(
  layouts: LineLayout[],
  scrollTime: number,
  viewportHeight: number,
): ScrollTarget {
  const active = activeLineIndices(layouts, scrollTime);
  const sung = active.filter(
    (index, position) =>
      scrollTime < layouts[index]!.line.endMs - ENDING_THRESHOLD_MS ||
      position === active.length - 1,
  );
  const anchorIndex = findAnchor(layouts, sung, scrollTime);
  const first = layouts[sung[0]!]!;
  const last = layouts[sung[sung.length - 1]!]!;
  const anchor = layouts[anchorIndex]!;
  const centre =
    sung.reduce(
      (total, index) =>
        total + layouts[index]!.top + layouts[index]!.height / 2,
      0,
    ) / sung.length;
  let scrollTop = centre - viewportHeight * TARGET_RATIO;
  scrollTop = Math.max(scrollTop, last.top + last.height - viewportHeight);
  scrollTop = Math.min(scrollTop, last.top);
  scrollTop = Math.min(scrollTop, first.top);
  scrollTop = Math.max(scrollTop, anchor.top + anchor.height - viewportHeight);
  scrollTop = Math.min(scrollTop, anchor.top);
  return {
    active,
    scrollTop,
    anchor: anchorIndex,
    overflows: last.top + last.height - first.top > viewportHeight,
  };
}

export function maxScrollFor(layouts: LineLayout[], viewportHeight: number) {
  const last = layouts[layouts.length - 1];
  if (!last) return 0;
  const content = last.top + last.height;
  const tail = 1 - TARGET_RATIO;
  const bottom = Math.max(
    last.top + last.height / 2 + viewportHeight * tail - content,
    viewportHeight - content,
    viewportHeight * tail - last.height / 2,
    0,
  );
  return Math.max(0, content + Math.ceil(bottom) - viewportHeight);
}

// ── scrollMotion.ts ──────────────────────────────────────────────────────────
const BASE_DURATION_MS = 750;
const MAX_DURATION_MS = 1900;
const WHEEL_SMOOTHING_MS = 70;
const MIN_GLIDE_PX = 2;

interface Glide {
  delta: number;
  startedAt: number;
  anchor: number;
}

export function glideDuration(relativeIndex: number, delta: number): number {
  const distance = Math.abs(relativeIndex);
  const above =
    (relativeIndex < 0 && delta >= 0) || (relativeIndex > 0 && delta < 0);
  if (above) return BASE_DURATION_MS + Math.min(distance, 6) * 20;
  return BASE_DURATION_MS + Math.log(distance + 2) * 80 + (distance + 1) * 20;
}

export class ScrollMotion {
  position = 0;
  private max = 0;
  private glides: Glide[] = [];
  private wheelTarget: number | null = null;

  setMax(max: number) {
    this.max = Math.max(0, max);
    this.position = this.clamp(this.position);
    if (this.wheelTarget !== null) this.wheelTarget = this.clamp(this.wheelTarget);
  }

  jumpTo(value: number) {
    this.position = this.clamp(value);
    this.glides = [];
    this.wheelTarget = null;
  }

  glideTo(value: number, anchor: number, now: number) {
    const target = this.clamp(value);
    this.wheelTarget = null;
    const delta = target - this.position;
    if (Math.abs(delta) <= MIN_GLIDE_PX) {
      this.position = target;
      return;
    }
    this.glides.push({ delta, startedAt: now, anchor });
    this.position = target;
  }

  wheel(delta: number) {
    this.wheelTarget = this.clamp((this.wheelTarget ?? this.position) + delta);
  }

  isWheelMoving(): boolean {
    return (
      this.wheelTarget !== null &&
      Math.abs(this.wheelTarget - this.position) >= 0.5
    );
  }

  step(now: number, elapsedMs: number) {
    this.glides = this.glides.filter(
      (glide) => now - glide.startedAt < MAX_DURATION_MS,
    );
    if (this.wheelTarget === null) return;
    const remaining = this.wheelTarget - this.position;
    if (Math.abs(remaining) < 0.5) {
      this.position = this.wheelTarget;
      return;
    }
    const factor = 1 - Math.exp(-elapsedMs / WHEEL_SMOOTHING_MS);
    this.position += remaining * factor;
  }

  offsetFor(index: number, now: number): number {
    let offset = 0;
    for (const glide of this.glides) {
      const progress = clamp01(
        (now - glide.startedAt) /
          glideDuration(index - glide.anchor, glide.delta),
      );
      offset += glide.delta * (1 - scrollEasing(progress));
    }
    return offset;
  }

  isMoving(): boolean {
    return this.glides.length > 0 || this.isWheelMoving();
  }

  atTop(): boolean {
    return this.position <= 4;
  }

  atBottom(): boolean {
    return this.max - this.position <= 4;
  }

  private clamp(value: number): number {
    return Math.min(this.max, Math.max(0, value));
  }
}

// ── scrollFollow.ts ──────────────────────────────────────────────────────────
const TIME_JUMP_MS = 500;

export interface ScrollDecision {
  scrollTop: number;
  anchor: number;
}

export class ScrollFollower {
  private committed: number[] = [];
  private pinned: number | null = null;
  private lastTimeMs = Number.NaN;
  private forced = true;

  reset() {
    this.committed = [];
    this.pinned = null;
    this.forced = true;
  }

  decide(
    layouts: LineLayout[],
    timeMs: number,
    viewportHeight: number,
  ): ScrollDecision | null {
    if (layouts.length === 0) return null;
    const scrollTime = timeMs + SCROLL_TIME_OFFSET_MS;
    const jumped =
      Number.isNaN(this.lastTimeMs) ||
      Math.abs(timeMs - this.lastTimeMs) > TIME_JUMP_MS;
    this.lastTimeMs = timeMs;
    const target = scrollTarget(layouts, scrollTime, viewportHeight);
    const entered = target.active.some(
      (index) =>
        !this.committed.includes(index) &&
        scrollTime >= layouts[index]!.line.startMs,
    );
    const pinnedEnded =
      this.pinned !== null &&
      this.pinned !== target.anchor &&
      (!target.active.includes(this.pinned) ||
        scrollTime >= layouts[this.pinned]!.line.endMs);
    if (!this.forced && !jumped && !entered && !pinnedEnded) return null;
    this.forced = false;
    this.committed = target.active;
    this.pinned = target.overflows ? target.anchor : null;
    return {
      scrollTop: target.scrollTop,
      anchor: target.active[target.active.length - 1] ?? 0,
    };
  }

  apply(
    motion: ScrollMotion,
    layouts: LineLayout[],
    timeMs: number,
    viewportHeight: number,
    pinnedTop: boolean,
    now: number | null,
  ) {
    const decision = this.decide(layouts, timeMs, viewportHeight);
    if (!decision) return;
    const target = pinnedTop ? 0 : decision.scrollTop;
    if (now === null) motion.jumpTo(target);
    else motion.glideTo(target, decision.anchor, now);
  }
}

// ── edgeFog.ts ───────────────────────────────────────────────────────────────
const FOG_TOP = 0.22;
const FOG_BOTTOM = 0.26;
const FOG_TRANSITION_MS = 450;

interface FogTween {
  from: number;
  to: number;
  startedAt: number;
}

function tweenValue(tween: FogTween, now: number): number {
  const progress = clamp01((now - tween.startedAt) / FOG_TRANSITION_MS);
  return tween.from + (tween.to - tween.from) * fogEasing(progress);
}

export class EdgeFog {
  enabled = true;
  private top: FogTween = { from: 0, to: 0, startedAt: 0 };
  private bottom: FogTween = { from: FOG_BOTTOM, to: FOG_BOTTOM, startedAt: 0 };
  private edges = "";

  track(atTop: boolean, atBottom: boolean, now: number): boolean {
    this.update(atTop, atBottom, now);
    const edges = `${atTop}:${atBottom}`;
    if (edges === this.edges) return false;
    this.edges = edges;
    return true;
  }

  update(atTop: boolean, atBottom: boolean, now: number) {
    this.top = this.retarget(this.top, atTop ? 0 : FOG_TOP, now);
    this.bottom = this.retarget(this.bottom, atBottom ? 0 : FOG_BOTTOM, now);
  }

  insets(height: number, now: number) {
    if (!this.enabled) return { top: 0, bottom: 0 };
    return {
      top: tweenValue(this.top, now) * height,
      bottom: tweenValue(this.bottom, now) * height,
    };
  }

  isMoving(now: number): boolean {
    return (
      now - this.top.startedAt < FOG_TRANSITION_MS ||
      now - this.bottom.startedAt < FOG_TRANSITION_MS
    );
  }

  draw(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    now: number,
  ) {
    if (!this.enabled) return;
    const top = tweenValue(this.top, now) * height;
    const bottom = tweenValue(this.bottom, now) * height;
    ctx.save();
    ctx.globalCompositeOperation = "destination-out";
    if (top > 0.5) {
      const gradient = ctx.createLinearGradient(0, 0, 0, top);
      gradient.addColorStop(0, "rgba(0, 0, 0, 1)");
      gradient.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, width, top);
    }
    if (bottom > 0.5) {
      const gradient = ctx.createLinearGradient(0, height - bottom, 0, height);
      gradient.addColorStop(0, "rgba(0, 0, 0, 0)");
      gradient.addColorStop(1, "rgba(0, 0, 0, 1)");
      ctx.fillStyle = gradient;
      ctx.fillRect(0, height - bottom, width, bottom);
    }
    ctx.restore();
  }

  private retarget(tween: FogTween, to: number, now: number): FogTween {
    if (tween.to === to) return tween;
    return { from: tweenValue(tween, now), to, startedAt: now };
  }
}

// ── drawWord.ts ──────────────────────────────────────────────────────────────
export interface TokenPaint {
  ctx: CanvasRenderingContext2D;
  top: number;
  rtl: boolean;
  base: number;
  remPx: number;
  dpr: number;
}

const SCRATCH_PAD_X = 16;
const SCRATCH_PAD_TOP = 48;
const SCRATCH_PAD_BOTTOM = 24;

let scratchCanvas: HTMLCanvasElement | null = null;
let scratchCtx: CanvasRenderingContext2D | null = null;

function acquireScratch(
  pixelWidth: number,
  pixelHeight: number,
): CanvasRenderingContext2D | null {
  if (typeof document === "undefined") return null;
  if (!scratchCanvas) {
    scratchCanvas = document.createElement("canvas");
    scratchCtx = scratchCanvas.getContext("2d");
  }
  if (!scratchCtx) return null;
  if (scratchCanvas.width < pixelWidth) scratchCanvas.width = pixelWidth;
  if (scratchCanvas.height < pixelHeight) scratchCanvas.height = pixelHeight;
  return scratchCtx;
}

export function white(alpha: number): string {
  return `rgba(255, 255, 255, ${Math.max(0, Math.min(1, alpha)).toFixed(3)})`;
}

function highlightStyle(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  tokenWidth: number,
  rtl: boolean,
  highlight: TokenHighlight,
): string | CanvasGradient {
  if (highlight.solid >= 1) return white(highlight.opacity);
  const width = Math.max(1, tokenWidth);
  const start = rtl ? x + width : x;
  const end = rtl ? x : x + width;
  const gradient = ctx.createLinearGradient(start, y, end, y);
  const solid = highlight.solid;
  const clear = highlight.clear + 1 / width;
  const alphaAt = (offset: number) =>
    highlight.opacity *
    Math.max(0, Math.min(1, (clear - offset) / Math.max(1e-6, clear - solid)));
  gradient.addColorStop(0, white(alphaAt(0)));
  if (solid > 0 && solid < 1) gradient.addColorStop(solid, white(alphaAt(solid)));
  if (clear > 0 && clear < 1) gradient.addColorStop(clear, white(0));
  gradient.addColorStop(1, white(alphaAt(1)));
  return gradient;
}

function drawGradientGlow(
  paint: TokenPaint,
  placed: PlacedToken,
  highlight: TokenHighlight,
  y: number,
  blur: number,
): boolean {
  const { ctx, dpr, rtl } = paint;
  const dx = Math.floor((placed.x - SCRATCH_PAD_X) * dpr) / dpr;
  const dy = Math.round((y - SCRATCH_PAD_TOP) * dpr) / dpr;
  const localX = placed.x - dx;
  const localY = y - dy;
  const cssWidth = localX + Math.max(1, placed.width) + SCRATCH_PAD_X;
  const cssHeight = localY + SCRATCH_PAD_BOTTOM;
  const pixelWidth = Math.max(1, Math.ceil(cssWidth * dpr));
  const pixelHeight = Math.max(1, Math.ceil(cssHeight * dpr));
  const sctx = acquireScratch(pixelWidth, pixelHeight);
  if (!sctx || !scratchCanvas) return false;

  sctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  sctx.clearRect(0, 0, pixelWidth / dpr, pixelHeight / dpr);
  sctx.font = ctx.font;
  sctx.direction = ctx.direction;
  sctx.textAlign = "left";
  sctx.textBaseline = "alphabetic";
  sctx.fillStyle = highlightStyle(sctx, localX, localY, placed.width, rtl, highlight);
  sctx.fillText(placed.token.text, localX, localY);

  ctx.save();
  ctx.shadowColor = white(1);
  ctx.shadowBlur = blur;
  ctx.drawImage(
    scratchCanvas,
    0,
    0,
    pixelWidth,
    pixelHeight,
    dx,
    dy,
    pixelWidth / dpr,
    pixelHeight / dpr,
  );
  ctx.restore();
  return true;
}

export function drawToken(
  paint: TokenPaint,
  placed: PlacedToken,
  highlight: TokenHighlight | null,
) {
  const { ctx } = paint;
  const y = Math.round((paint.top + placed.baseline) * paint.dpr) / paint.dpr;
  const text = placed.token.text;
  ctx.fillStyle = white(paint.base);
  ctx.fillText(text, placed.x, y);
  if (!highlight || highlight.opacity <= 0) return;
  if (highlight.clear <= 0) return;
  if (highlight.glowRem > 0) {
    const blur = highlight.glowRem * paint.remPx * paint.dpr;
    if (highlight.solid < 1 && drawGradientGlow(paint, placed, highlight, y, blur)) {
      return;
    }
    ctx.save();
    ctx.fillStyle = highlightStyle(ctx, placed.x, y, placed.width, paint.rtl, highlight);
    ctx.shadowColor = white(1);
    ctx.shadowBlur = blur;
    ctx.fillText(text, placed.x, y);
    ctx.restore();
    return;
  }
  ctx.fillStyle = highlightStyle(ctx, placed.x, y, placed.width, paint.rtl, highlight);
  ctx.fillText(text, placed.x, y);
}

// ── drawLine.ts ──────────────────────────────────────────────────────────────
const INACTIVE_ALPHA = 0.3;
const BACKGROUND_ALPHA = INACTIVE_ALPHA * 0.78;
const SUBTITLE_ALPHA = 0.6;
const REM_PX = 16;

export function drawLine(
  ctx: CanvasRenderingContext2D,
  layout: LineLayout,
  top: number,
  timeMs: number,
  type: LyricsTypography,
  dpr: number,
  now: number,
  timed = true,
) {
  const { line } = layout;
  ctx.direction = line.rtl ? "rtl" : "ltr";
  let current = "";
  for (const placed of layout.tokens) {
    const background = placed.token.background;
    const font = background ? backgroundFont(type) : mainFont(type);
    if (font !== current) {
      current = font;
      ctx.font = font;
    }
    drawToken(
      {
        ctx,
        top,
        rtl: line.rtl,
        base: background ? BACKGROUND_ALPHA : INACTIVE_ALPHA,
        remPx: REM_PX,
        dpr,
      },
      placed,
      timed ? tokenHighlight(placed.token, line, timeMs, now) : null,
    );
  }
  if (layout.subtitle.length === 0) return;
  ctx.font = subtitleFont(type);
  ctx.fillStyle = white(SUBTITLE_ALPHA);
  for (const text of layout.subtitle) {
    ctx.fillText(
      text.text,
      text.x,
      Math.round((top + text.baseline) * dpr) / dpr,
    );
  }
}

// ── instrumentalTiming.ts + instrumentalNote.ts + drawInstrumental.ts ───────
const FILL_FADE_MS = 150;
const FILL_FROM = 0.78;
const FILL_TO = -0.04;
const REST_SHIFT = 0;
const WAVE_FROM = 1.2;
const WAVE_TO = 0.0001;

export interface InstrumentalState {
  opacity: number;
  shift: number;
  height: number;
  phaseMs: number;
}

export function instrumentalState(
  line: LyricLineModel,
  timeMs: number,
  waveEasing: (value: number) => number,
  now: number,
): InstrumentalState | null {
  const elapsed = timeMs - line.startMs;
  const durationMs = Math.max(line.durationMs, 1);
  if (timeMs >= lineExitMs(line)) {
    const opacity = exitFade(line, timeMs, now);
    if (opacity <= 0) return null;
    return { opacity, shift: REST_SHIFT, height: WAVE_FROM, phaseMs: 0 };
  }
  if (!isLineSelected(line, timeMs)) return null;
  const progress = clamp01(elapsed / durationMs);
  return {
    opacity: elapsed < 0 ? 1 : cssEase(clamp01(elapsed / FILL_FADE_MS)),
    shift: FILL_FROM + (FILL_TO - FILL_FROM) * progress,
    height: WAVE_FROM + (WAVE_TO - WAVE_FROM) * waveEasing(progress),
    phaseMs: elapsed,
  };
}

export const NOTE_PATH =
  "M10 21q-1.65 0-2.825-1.175T6 17t1.175-2.825T10 13q.575 0 1.063.138t.937.412V4q0-.425.288-.712T13 3h4q.425 0 .713.288T18 4v2q0 .425-.288.713T17 7h-3v10q0 1.65-1.175 2.825T10 21";
export const NOTE_VIEWBOX = 24;
const WAVE_FLOOR = 4;
const WAVE_MID = 3;
const OSCILLATION_MS = 1250;
const WAVE_POINTS: [number, number, number][] = [
  [1, 5, -1],
  [10, 14, 1],
  [18, 22, -1],
  [26, 30, 1],
];
export const waveFlattenEasing = cubicBezier(0.42, 0, 1, 1);
const oscillationEasing = cubicBezier(0.42, 0, 0.58, 1);

let notePath: Path2D | null = null;

export function notePath2D(): Path2D {
  notePath ??= new Path2D(NOTE_PATH);
  return notePath;
}

function amplitude(phaseMs: number): number {
  const cycle =
    (((phaseMs % OSCILLATION_MS) + OSCILLATION_MS) % OSCILLATION_MS) /
    OSCILLATION_MS;
  const eased = oscillationEasing(cycle);
  const towardLow = eased < 0.5 ? eased * 2 : 2 - eased * 2;
  return 1 - 2 * towardLow;
}

export function waveClip(state: InstrumentalState): Path2D {
  const shift = state.shift * NOTE_VIEWBOX;
  const wave = amplitude(state.phaseMs);
  const y = (value: number) =>
    WAVE_FLOOR + (value - WAVE_FLOOR) * state.height + shift;
  const path = new Path2D();
  path.moveTo(-4, y(WAVE_MID));
  for (const [control, end, direction] of WAVE_POINTS) {
    path.quadraticCurveTo(
      control,
      y(WAVE_MID + direction * wave),
      end,
      y(WAVE_MID),
    );
  }
  path.lineTo(30, 30 + shift);
  path.lineTo(-4, 30 + shift);
  path.closePath();
  path.rect(-4, 3.9 + shift, 34, 30);
  return path;
}

export interface InstrumentalFrame {
  left: number;
  width: number;
}

let instrumentScratch: HTMLCanvasElement | null = null;

function instrumentScratchCanvas(size: number): CanvasRenderingContext2D | null {
  if (typeof document === "undefined") return null;
  instrumentScratch ??= document.createElement("canvas");
  if (instrumentScratch.width !== size || instrumentScratch.height !== size) {
    instrumentScratch.width = size;
    instrumentScratch.height = size;
  }
  const ctx = instrumentScratch.getContext("2d");
  ctx?.setTransform(1, 0, 0, 1, 0, 0);
  ctx?.clearRect(0, 0, size, size);
  return ctx;
}

const INST_GLOW_SIGMA = 5;
const INST_GLOW_ALPHA = 0.6;
const INST_GLOW_PAD = 3;

function noteLeft(layout: LineLayout, size: number, frame: InstrumentalFrame) {
  const box = (size * 4) / 3;
  const inset = (box - size) / 2;
  if (layout.line.align === "end") {
    return frame.left + frame.width + size / 3 - box + inset;
  }
  if (layout.line.align === "center") {
    return frame.left + (frame.width - box) / 2 + inset;
  }
  return frame.left - size / 3 + inset;
}

export function drawInstrumental(
  ctx: CanvasRenderingContext2D,
  layout: LineLayout,
  top: number,
  timeMs: number,
  type: LyricsTypography,
  frame: InstrumentalFrame,
  dpr: number,
  now: number,
) {
  const size = type.size;
  const scale = size / NOTE_VIEWBOX;
  const left = noteLeft(layout, size, frame);
  const noteTop = top + type.paddingY;
  ctx.save();
  ctx.translate(left, noteTop);
  ctx.scale(scale, scale);
  ctx.fillStyle = white(INACTIVE_ALPHA);
  ctx.fill(notePath2D());
  ctx.restore();

  const state = instrumentalState(layout.line, timeMs, waveFlattenEasing, now);
  if (!state) return;
  const pad = INST_GLOW_PAD * INST_GLOW_SIGMA * scale;
  const pixels = Math.ceil((size + pad * 2) * dpr);
  const fill = instrumentScratchCanvas(pixels);
  if (!fill || !instrumentScratch) return;
  fill.save();
  fill.scale(dpr, dpr);
  fill.translate(pad, pad);
  fill.scale(scale, scale);
  fill.clip(waveClip(state));
  fill.fillStyle = white(1);
  fill.fill(notePath2D());
  fill.restore();

  ctx.save();
  ctx.globalAlpha = state.opacity;
  ctx.shadowColor = white(INST_GLOW_ALPHA);
  ctx.shadowBlur = INST_GLOW_SIGMA * scale * 2 * dpr;
  ctx.drawImage(
    instrumentScratch,
    left - pad,
    noteTop - pad,
    size + pad * 2,
    size + pad * 2,
  );
  ctx.restore();
}

// ── lineBitmaps.ts ───────────────────────────────────────────────────────────
export const BITMAP_PAD = 24;

interface Bitmap {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  key: string;
}

export type PaintLine = (ctx: CanvasRenderingContext2D, top: number) => void;

export class LineBitmaps {
  private readonly bitmaps = new Map<number, Bitmap>();
  private seen = new Set<number>();

  begin() {
    this.seen = new Set();
  }

  keep(index: number) {
    this.seen.add(index);
  }

  get(
    index: number,
    key: string,
    width: number,
    height: number,
    dpr: number,
    paint: PaintLine,
  ): HTMLCanvasElement | null {
    this.seen.add(index);
    const pixelWidth = Math.max(1, Math.ceil(width * dpr));
    const pixelHeight = Math.max(1, Math.ceil((height + BITMAP_PAD * 2) * dpr));
    let bitmap = this.bitmaps.get(index);
    if (!bitmap) {
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d");
      if (!ctx) return null;
      bitmap = { canvas, ctx, key: "" };
      this.bitmaps.set(index, bitmap);
    }
    const sized =
      bitmap.canvas.width === pixelWidth &&
      bitmap.canvas.height === pixelHeight;
    if (sized && bitmap.key === key) return bitmap.canvas;
    if (!sized) {
      bitmap.canvas.width = pixelWidth;
      bitmap.canvas.height = pixelHeight;
    }
    const { ctx } = bitmap;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height + BITMAP_PAD * 2);
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    paint(ctx, BITMAP_PAD);
    bitmap.key = key;
    return bitmap.canvas;
  }

  end() {
    for (const index of this.bitmaps.keys()) {
      if (!this.seen.has(index)) this.bitmaps.delete(index);
    }
  }

  clear() {
    this.bitmaps.clear();
  }
}

// ── liveLayer.ts ─────────────────────────────────────────────────────────────
export interface LivePiece {
  bitmap: HTMLCanvasElement;
  top: number;
  height: number;
}

export class LiveLayer {
  private readonly ctx: CanvasRenderingContext2D | null;
  private shown = false;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext("2d");
    canvas.style.visibility = "hidden";
  }

  hide() {
    if (!this.shown) return;
    this.shown = false;
    this.canvas.style.visibility = "hidden";
  }

  draw(pieces: LivePiece[], width: number, dpr: number) {
    const ctx = this.ctx;
    if (!ctx || pieces.length === 0) {
      this.hide();
      return;
    }
    const snap = (value: number, round: (v: number) => number) =>
      round(value * dpr) / dpr;
    const top = snap(
      Math.min(...pieces.map((piece) => piece.top - BITMAP_PAD)),
      Math.floor,
    );
    const bottom = snap(
      Math.max(...pieces.map((piece) => piece.top + piece.height + BITMAP_PAD)),
      Math.ceil,
    );
    const pixelWidth = Math.max(1, Math.round(width * dpr));
    const pixelHeight = Math.max(1, Math.round((bottom - top) * dpr));
    if (this.canvas.width !== pixelWidth) this.canvas.width = pixelWidth;
    if (this.canvas.height !== pixelHeight) this.canvas.height = pixelHeight;
    const style = this.canvas.style;
    const height = `${bottom - top}px`;
    const transform = `translateY(${top}px)`;
    if (style.height !== height) style.height = height;
    if (style.transform !== transform) style.transform = transform;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, bottom - top);
    for (const piece of pieces) {
      ctx.drawImage(
        piece.bitmap,
        0,
        piece.top - top - BITMAP_PAD,
        piece.bitmap.width / dpr,
        piece.bitmap.height / dpr,
      );
    }
    if (!this.shown) {
      this.shown = true;
      style.visibility = "visible";
    }
  }
}

// ── lyricsScene.ts ───────────────────────────────────────────────────────────
const SIDE_INSET = 24;
const TOP_INSET = 32;

export class LyricsScene {
  lines: LyricLineModel[] = [];
  shiftMs = 0;
  timed = true;
  layouts: LineLayout[] = [];
  width = 0;
  height = 0;
  typography: LyricsTypography = LYRICS_TYPOGRAPHY;
  measure: TextMeasure;
  version = 0;
  private disposed = false;

  constructor(
    private readonly ctx: CanvasRenderingContext2D,
    host: Element,
    private readonly onFontsReady: () => void,
  ) {
    this.typography = { ...LYRICS_TYPOGRAPHY, family: resolveFamily(host) };
    this.measure = createTextMeasure(ctx);
    if (typeof document !== "undefined" && document.fonts) {
      document.fonts.addEventListener("loadingdone", this.remeasure);
      void loadLyricsFonts(this.typography).then(this.remeasure);
    }
  }

  private readonly remeasure = () => {
    if (this.disposed) return;
    this.measure = createTextMeasure(this.ctx);
    this.relayout();
    this.onFontsReady();
  };

  dispose() {
    this.disposed = true;
    if (typeof document !== "undefined" && document.fonts) {
      document.fonts.removeEventListener("loadingdone", this.remeasure);
    }
  }

  get frame(): LayoutFrame {
    const left = SIDE_INSET + this.typography.paddingX;
    return { left, width: Math.max(1, this.width - left * 2), top: TOP_INSET };
  }

  setLyrics(source: CanvasLyrics) {
    const model = canvasLyricsToModel(source);
    this.lines = model.lines;
    this.shiftMs = model.shiftMs;
    this.timed = model.timed;
    this.relayout();
    const text = source.lines.map((line) => line.text).join("\n");
    void loadLyricsFonts(this.typography, text);
  }

  setSize(width: number, height: number) {
    const widthChanged = width !== this.width;
    this.width = width;
    this.height = height;
    if (widthChanged) this.relayout();
  }

  relayout() {
    this.version += 1;
    this.layouts =
      this.width > 0
        ? layoutLines(this.lines, this.measure, this.typography, this.frame)
        : [];
  }

  maxScroll(): number {
    return maxScrollFor(this.layouts, this.height);
  }

  contentBottom(): number {
    const last = this.layouts[this.layouts.length - 1];
    return last ? last.top + last.height : 0;
  }

  lineAt(y: number, scroll: number): number | null {
    const contentY = y + scroll;
    const index = this.layouts.findIndex(
      (layout) =>
        contentY >= layout.top && contentY < layout.top + layout.height,
    );
    return index >= 0 ? index : null;
  }
}

// ── sceneLines.ts + drawScene.ts ─────────────────────────────────────────────
export interface SceneFrame {
  ctx: CanvasRenderingContext2D;
  scene: LyricsScene;
  motion: ScrollMotion;
  fog: EdgeFog;
  bitmaps: LineBitmaps;
  dpr: number;
  now: number;
  timeMs: number;
}

export interface VisibleLine {
  index: number;
  layout: LineLayout;
  top: number;
  key: string;
  live: boolean;
  fading: boolean;
  moving: boolean;
}

export function paintLine(frame: SceneFrame, layout: LineLayout) {
  const { scene, timeMs, dpr, now } = frame;
  return (ctx: CanvasRenderingContext2D, top: number) => {
    if (layout.line.instrumental) {
      drawInstrumental(
        ctx,
        layout,
        top,
        timeMs,
        scene.typography,
        scene.frame,
        dpr,
        now,
      );
      return;
    }
    drawLine(ctx, layout, top, timeMs, scene.typography, dpr, now, scene.timed);
  };
}

function litState(layout: LineLayout, timeMs: number, timed: boolean) {
  if (!timed) return "static";
  if (timeMs >= lineExitMs(layout.line)) return "done";
  return String(
    layout.tokens.filter((placed) => placed.token.startMs <= timeMs).length,
  );
}

export function visibleLines(frame: SceneFrame): VisibleLine[] {
  const { scene, motion, now, timeMs, dpr } = frame;
  const lines: VisibleLine[] = [];
  scene.layouts.forEach((layout, index) => {
    const offset = motion.offsetFor(index, now);
    const exact = layout.top - motion.position + offset;
    const bottom = exact + layout.height + BITMAP_PAD;
    if (bottom < 0 || exact - BITMAP_PAD > scene.height) return;
    const live = scene.timed && isLineAnimating(layout.line, timeMs, now);
    const moving = offset !== 0 || motion.isWheelMoving();
    lines.push({
      index,
      layout,
      top: moving ? exact : Math.round(exact * dpr) / dpr,
      key: live
        ? `live:${now}`
        : `still:${scene.version}:${litState(layout, timeMs, scene.timed)}`,
      live,
      fading: live && timeMs >= lineExitMs(layout.line),
      moving,
    });
  });
  return lines;
}

export function lineBitmap(frame: SceneFrame, line: VisibleLine) {
  return frame.bitmaps.get(
    line.index,
    line.key,
    frame.scene.width,
    line.layout.height,
    frame.dpr,
    paintLine(frame, line.layout),
  );
}

export interface SceneResult {
  animating: boolean;
  fading: boolean;
  signature: string;
}

function canSplit(frame: SceneFrame, lines: VisibleLine[]): boolean {
  if (frame.fog.isMoving(frame.now)) return false;
  if (lines.some((line) => line.moving)) return false;
  const { top, bottom } = frame.fog.insets(frame.scene.height, frame.now);
  const limit = frame.scene.height - bottom;
  return lines
    .filter((line) => line.live)
    .every(
      (line) =>
        line.top - BITMAP_PAD >= top &&
        line.top + line.layout.height + BITMAP_PAD <= limit,
    );
}

function paintBase(frame: SceneFrame, lines: VisibleLine[]) {
  const { ctx, scene, dpr, now } = frame;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, scene.width, scene.height);
  ctx.imageSmoothingEnabled = true;
  for (const line of lines) {
    const bitmap = lineBitmap(frame, line);
    if (!bitmap) continue;
    ctx.drawImage(
      bitmap,
      0,
      line.top - BITMAP_PAD,
      bitmap.width / dpr,
      bitmap.height / dpr,
    );
  }
  frame.fog.draw(ctx, scene.width, scene.height, now);
}

export function drawScene(
  frame: SceneFrame,
  previous: string,
  live: LiveLayer,
): SceneResult {
  const lines = visibleLines(frame);
  const animating = lines.some((line) => line.live);
  const fading = lines.some((line) => line.fading);
  const split = canSplit(frame, lines);
  const baseLines = split ? lines.filter((line) => !line.live) : lines;
  const signature =
    (split ? "split|" : "full|") +
    baseLines
      .map((line) => `${line.index}@${line.top.toFixed(2)}#${line.key}`)
      .join("|");
  frame.bitmaps.begin();
  for (const line of lines) frame.bitmaps.keep(line.index);
  if (signature !== previous || frame.fog.isMoving(frame.now)) {
    paintBase(frame, baseLines);
  }
  if (split) {
    const pieces: LivePiece[] = [];
    for (const line of lines.filter((entry) => entry.live)) {
      const bitmap = lineBitmap(frame, line);
      if (bitmap) {
        pieces.push({ bitmap, top: line.top, height: line.layout.height });
      }
    }
    live.draw(pieces, frame.scene.width, frame.dpr);
  } else {
    live.hide();
  }
  frame.bitmaps.end();
  return { animating, fading, signature };
}

// ── frame loop + renderer ────────────────────────────────────────────────────
export type FrameDemand = "animate" | "poll" | "idle";

export interface LyricsClock {
  timeMs: () => number;
  playing: () => boolean;
}

export type EdgesListener = (atTop: boolean, atBottom: boolean) => void;

const POLL_MS = 50;

export class LyricsCanvasRenderer {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly scene: LyricsScene;
  private readonly motion = new ScrollMotion();
  private readonly follower = new ScrollFollower();
  private readonly fog = new EdgeFog();
  private readonly bitmaps = new LineBitmaps();
  private readonly live: LiveLayer;
  private readonly onVisibility: () => void;
  private rafId: number | null = null;
  private pollId: number | null = null;
  private lastFrame = 0;
  private dpr = 1;
  private following = true;
  private pinnedTop = false;
  private signature = "";
  private disposed = false;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    liveCanvas: HTMLCanvasElement,
    private readonly clock: LyricsClock,
    private readonly onEdges: EdgesListener,
  ) {
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("2d canvas is not available");
    this.ctx = ctx;
    this.live = new LiveLayer(liveCanvas);
    this.scene = new LyricsScene(ctx, canvas, () => this.snap());
    this.onVisibility = () => {
      if (typeof document !== "undefined" && !document.hidden) this.poke();
    };
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", this.onVisibility);
    }
  }

  setLyrics(lyrics: CanvasLyrics) {
    this.scene.setLyrics(lyrics);
    this.motion.jumpTo(0);
    this.snap();
  }

  resize(width: number, height: number, dpr: number) {
    this.dpr = dpr;
    this.canvas.width = Math.max(1, Math.round(width * dpr));
    this.canvas.height = Math.max(1, Math.round(height * dpr));
    this.scene.setSize(width, height);
    this.snap();
  }

  setFogEnabled(enabled: boolean) {
    this.fog.enabled = enabled;
    this.signature = "";
    this.poke();
  }

  setPinnedTop(pinned: boolean) {
    this.pinnedTop = pinned;
    this.follower.reset();
    this.poke();
  }

  follow() {
    this.following = true;
    this.follower.reset();
    this.poke();
  }

  wheel(deltaY: number) {
    this.following = false;
    this.motion.wheel(deltaY);
    this.poke();
  }

  lineStartAt(y: number): number | null {
    if (!this.scene.timed) return null;
    const index = this.scene.lineAt(y, this.motion.position);
    return index === null ? null : this.scene.lines[index]!.startMs;
  }

  invalidate() {
    this.poke();
  }

  dispose() {
    this.disposed = true;
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    if (this.pollId !== null) window.clearTimeout(this.pollId);
    this.rafId = null;
    this.pollId = null;
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", this.onVisibility);
    }
    this.scene.dispose();
    this.bitmaps.clear();
  }

  private poke() {
    if (this.disposed) return;
    if (this.pollId !== null) {
      window.clearTimeout(this.pollId);
      this.pollId = null;
    }
    if (this.rafId !== null) return;
    this.rafId = requestAnimationFrame(this.onFrame);
  }

  private lyricTimeMs(): number {
    return this.clock.timeMs() + this.scene.shiftMs;
  }

  private followScroll(now: number | null) {
    if (!this.scene.timed) return;
    const { layouts, height } = this.scene;
    this.follower.apply(
      this.motion,
      layouts,
      this.lyricTimeMs(),
      height,
      this.pinnedTop,
      now,
    );
  }

  private snap() {
    this.signature = "";
    const max = this.scene.maxScroll();
    this.motion.setMax(max);
    this.follower.reset();
    if (this.following) this.followScroll(null);
    this.poke();
  }

  private readonly onFrame = (now: number) => {
    this.rafId = null;
    if (this.disposed) return;
    if (typeof document !== "undefined" && document.hidden) return;
    const elapsed = this.lastFrame === 0 ? 16 : Math.min(100, now - this.lastFrame);
    this.lastFrame = now;
    const demand = this.tick(now, elapsed);
    if (demand === "animate") {
      this.rafId = requestAnimationFrame(this.onFrame);
    } else if (demand === "poll") {
      this.pollId = window.setTimeout(() => {
        this.pollId = null;
        this.poke();
      }, POLL_MS);
    }
  };

  private readonly tick = (now: number, elapsedMs: number): FrameDemand => {
    if (this.following) this.followScroll(now);
    this.motion.step(now, elapsedMs);
    const atTop = this.motion.atTop();
    const atBottom = this.motion.atBottom();
    if (this.fog.track(atTop, atBottom, now)) this.onEdges(atTop, atBottom);
    const { animating, fading, signature } = drawScene(
      {
        ctx: this.ctx,
        scene: this.scene,
        motion: this.motion,
        fog: this.fog,
        bitmaps: this.bitmaps,
        dpr: this.dpr,
        now,
        timeMs: this.lyricTimeMs(),
      },
      this.signature,
      this.live,
    );
    this.signature = signature;
    if (this.motion.isMoving() || this.fog.isMoving(now) || fading) {
      return "animate";
    }
    if (!this.clock.playing()) return "idle";
    return animating ? "animate" : "poll";
  };
}
