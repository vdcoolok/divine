// Lyric motion math ported from BitChord's LyricLine.kt / PlayerLyrics.kt.
// Pure functions only: the Svelte view feeds them a clock and reads values back.

export interface MotionWord {
  startMs: number;
  endMs: number;
  text: string;
}

export interface GrowingWord {
  index: number;
  startMs: number;
  endMs: number;
  chars: number;
  restsAtMs: number;
  scalePeak: Float32Array;
  shiftPeak: Float32Array;
  risePeak: Float32Array;
  bloomPeak: Float32Array;
}

export interface MotionLine {
  timeMs: number;
  endMs: number;
  text: string;
  words: MotionWord[];
  wordSpans: Array<{ start: number; end: number }>;
  growingWords: GrowingWord[];
  animatesFromMs: number;
  animatesUntilMs: number;
  hasKnownEnd: boolean;
}

export const RISE_MS = 700;
export const RISE_MIN_MS = 250;
export const LIFT_QUICK_MS = 150;
export const LIFT_HELD_MS = 900;
export const LIFT_FLOOR = 0.25;

export const WORD_RISE = 2;
export const WIPE_FEATHER = 30;

export const UNSUNG_ALPHA = 0.45;
export const BROWSING_ALPHA = 0.8;
export const INACTIVE_SCALE = 0.98;
export const PRESSED_SCALE = 0.96;
export const LYRIC_SETTLE_MS = 400;
export const LYRIC_EASING = "cubic-bezier(0.41, 0, 0.12, 0.99)";

export const LINE_FALLOFF_ALPHA = [1, 0.8, 0.7, 0.58, 0.46];
export const LINE_FALLOFF_ALPHA_PHONE = [1, 0.74, 0.6, 0.48, 0.4, 0.34];
export const LINE_FALLOFF_BLUR = [0, 1, 1, 1.7, 2.4];

export const GAP_DOTS = 3;
export const GAP_DOT_SIZE = 13;
export const GAP_DOT_GAP = 5;
export const GAP_DOT_REST = 0.25;
export const GAP_REST_SCALE = 0.76;
export const GAP_ROW_HEIGHT = 40;
export const GAP_ROW_SPACING = 16;

export const SKELETON_BLOCKS: number[][] = [
  [0.97, 0.54],
  [0.92, 0.99, 0.41],
  [0.68],
  [0.95, 0.73],
  [0.89, 0.96, 0.37],
];
export const SKELETON_PERIOD_MS = 1400;

export const BACKING_LEAD_MS = 250;
export const BACKING_OPEN_MS = 400;
export const BACKING_CLOSE_MS = 450;
export const BACKING_RISE = 6;
export const BACKING_REST_SCALE = 0.94;
export const BACKING_FADE_LEAD = 1.6;
export const BACKING_ALPHA = 0.72;

export const SCROLL_LEAD_MIN_MS = 350;
export const SCROLL_LEAD_MAX_MS = 500;
export const STAGGER_STEPS = 3;
export const STAGGER_FRACTION = 0.06;

const GROW_MAX_CHARS = 7;
const GROW_MIN_SOLO_MS = 1100;
const GROW_MIN_SHORT_MS = 1360;
const GROW_SHORT_STEP_MS = 140;
const GROW_MIN_FOUR_MS = 1050;
const GROW_MIN_LONG_MS = 900;
const GROW_MS_PER_CHAR = 200;
const GROW_DECAY_LONG_CHARS = 5;
const GROW_DECAY_QUICK_MS = 1200;
const GROW_DECAY_QUICK_FLOOR_MS = 800;
const GROW_DECAY_LONG = 0.4;
const GROW_DECAY_QUICK = 0.3;
const GROW_DECAY_QUICK_TINY = 0.1;
const GROW_DECAY_MAX = 0.7;
const GROW_STAGGER = 0.09;
const GROW_SPAN = 1.5;
const GROW_IN = 0.25;
const GROW_HOLD = 0.3;
const GROW_OUT = 0.75;
const GROW_REST = 1;
const GROW_RAMP_MIN_MS = 400;
const GROW_RAMP_MAX_MS = 3000;
const GROW_BASE_SHORT = 0.05;
const GROW_BASE_LONG = 0.04;
const GROW_SCALE_RANGE = 0.08;
const GROW_SCALE_CEILING = 0.1;
const GROW_SCALE_TRIM = 0.98;
const GROW_SHIFT_EM = 25 / 34;
const GROW_BLOOM_FLOOR = 0.35;
const GROW_BLOOM_RANGE = 0.45;
const GROW_BLOOM_PACE_MS = 1500;
const GROW_BLOOM_PACE_MAX = 1.1;
const GROW_BLOOM_SHORT = 0.85;
const GROW_BLOOM_LONG = 1.1;
const GROW_LIFT_PACE_MS = 2000;
const GROW_LIFT_FLOOR = 0.3;

export function smooth(fraction: number) {
  const f = Math.max(0, Math.min(1, fraction));
  return f * f * (3 - 2 * f);
}

export function isBlockScript(ch: string) {
  const code = ch.charCodeAt(0);
  return (
    (code >= 0x4e00 && code <= 0x9fff) ||
    (code >= 0x3040 && code <= 0x309f) ||
    (code >= 0x30a0 && code <= 0x30ff) ||
    (code >= 0xac00 && code <= 0xd7af)
  );
}

export function isJoinedScript(ch: string) {
  const code = ch.charCodeAt(0);
  return (
    (code >= 0x0590 && code <= 0x06ff) ||
    (code >= 0x1cd0 && code <= 0x1cff) ||
    (code >= 0xa8e0 && code <= 0xa8ff) ||
    (code >= 0x200c && code <= 0x200d)
  );
}

export function canGrow(word: MotionWord) {
  const length = word.text.length;
  if (length === 0 || length > GROW_MAX_CHARS) return false;
  if (word.text.includes("-")) return false;
  for (const ch of word.text) {
    if (isBlockScript(ch) || isJoinedScript(ch)) return false;
  }
  const held = word.endMs - word.startMs;
  if (length === 1) return held >= GROW_MIN_SOLO_MS;
  if (length <= 3) return held >= GROW_MIN_SHORT_MS + (length - 2) * GROW_SHORT_STEP_MS;
  if (length === 4) return held >= GROW_MIN_FOUR_MS;
  return held >= GROW_MIN_LONG_MS && held >= length * GROW_MS_PER_CHAR;
}

function decayRate(length: number, heldMs: number) {
  const long = length > GROW_DECAY_LONG_CHARS;
  const quick = heldMs < GROW_DECAY_QUICK_MS;
  if (!long && !quick) return 0;
  let strength = 0;
  if (long) {
    strength += Math.min((length - GROW_DECAY_LONG_CHARS) / 5, 1) * GROW_DECAY_LONG;
  }
  if (quick) {
    const short = Math.max(0, 1 - (heldMs - GROW_DECAY_QUICK_FLOOR_MS) / 400);
    strength += short * (length > 3 ? GROW_DECAY_QUICK : GROW_DECAY_QUICK_TINY);
  }
  return Math.min(strength, GROW_DECAY_MAX);
}

export function makeGrowingWord(index: number, word: MotionWord): GrowingWord {
  const chars = word.text.length;
  const scalePeak = new Float32Array(chars);
  const shiftPeak = new Float32Array(chars);
  const risePeak = new Float32Array(chars);
  const bloomPeak = new Float32Array(chars);
  const held = Math.max(1, word.endMs - word.startMs);
  const earnedRaw = Math.max(0, Math.min(1, (held - GROW_RAMP_MIN_MS) / (GROW_RAMP_MAX_MS - GROW_RAMP_MIN_MS)));
  const earned = earnedRaw * earnedRaw * earnedRaw;
  const decay = decayRate(chars, held);
  const bloomPace = Math.min(GROW_BLOOM_PACE_MAX, held / GROW_BLOOM_PACE_MS);
  const bloomSpread = chars <= 3 ? GROW_BLOOM_SHORT : chars >= 6 ? GROW_BLOOM_LONG : 1;
  const base = chars <= 3 ? GROW_BASE_SHORT : GROW_BASE_LONG;
  const liftPace = Math.max(GROW_LIFT_FLOOR, Math.min(1, held / GROW_LIFT_PACE_MS));
  for (let i = 0; i < chars; i += 1) {
    const place = chars > 1 ? i / (chars - 1) : 0;
    const reach = earned * (1 - place * decay);
    const scale = 1 + base + reach * GROW_SCALE_RANGE;
    scalePeak[i] = scale * GROW_SCALE_TRIM;
    bloomPeak[i] = (GROW_BLOOM_FLOOR + reach * GROW_BLOOM_RANGE) * bloomPace * bloomSpread;
    risePeak[i] = ((scale - 1) / GROW_SCALE_CEILING) * liftPace;
    const centre = (i + 0.5) / chars;
    shiftPeak[i] = (centre - 0.5) * 2 * (scale - 1) * GROW_SHIFT_EM * GROW_SCALE_TRIM;
  }
  const last = Math.max(0, chars - 1) * GROW_STAGGER + GROW_SPAN;
  return {
    index,
    startMs: word.startMs,
    endMs: word.endMs,
    chars,
    restsAtMs: word.startMs + Math.floor(held * last),
    scalePeak,
    shiftPeak,
    risePeak,
    bloomPeak,
  };
}

export interface CharGrowth {
  scale: number;
  shift: number;
  rise: number;
  bloom: number;
}

const scratchGrowth: CharGrowth = { scale: 1, shift: 0, rise: 0, bloom: 0 };

export function sampleGrowingWord(gw: GrowingWord, charIndex: number, positionMs: number): CharGrowth {
  const span = Math.max(1, gw.endMs - gw.startMs);
  const elapsed = positionMs - gw.startMs - charIndex * span * GROW_STAGGER;
  const phase = Math.max(0, Math.min(1, elapsed / (span * GROW_SPAN)));
  const peakScale = gw.scalePeak[charIndex];
  if (phase < GROW_IN) {
    const t = smooth(phase / GROW_IN);
    scratchGrowth.scale = 1 + (peakScale - 1) * t;
    scratchGrowth.shift = gw.shiftPeak[charIndex] * t;
    scratchGrowth.rise = gw.risePeak[charIndex] * t;
    scratchGrowth.bloom = gw.bloomPeak[charIndex] * t;
  } else if (phase < GROW_HOLD) {
    scratchGrowth.scale = peakScale;
    scratchGrowth.shift = gw.shiftPeak[charIndex];
    scratchGrowth.rise = gw.risePeak[charIndex];
    scratchGrowth.bloom = gw.bloomPeak[charIndex];
  } else if (phase < GROW_OUT) {
    const t = smooth((phase - GROW_HOLD) / (GROW_OUT - GROW_HOLD));
    scratchGrowth.scale = peakScale + (1 - peakScale) * t;
    scratchGrowth.shift = gw.shiftPeak[charIndex] * (1 - t);
    scratchGrowth.rise = gw.risePeak[charIndex] + (GROW_REST - gw.risePeak[charIndex]) * t;
    scratchGrowth.bloom = gw.bloomPeak[charIndex] * (1 - t);
  } else {
    scratchGrowth.scale = 1;
    scratchGrowth.shift = 0;
    scratchGrowth.rise = GROW_REST;
    scratchGrowth.bloom = 0;
  }
  return scratchGrowth;
}

export function charsSungAt(word: MotionWord, positionMs: number) {
  if (positionMs <= word.startMs) return 0;
  if (positionMs >= word.endMs) return word.text.length;
  const span = Math.max(1, word.endMs - word.startMs);
  return ((positionMs - word.startMs) / span) * word.text.length;
}

export function revealedChars(line: MotionLine, positionMs: number) {
  if (line.words.length === 0) {
    return positionMs >= line.timeMs ? line.text.length : 0;
  }
  let offset = 0;
  for (let index = 0; index < line.words.length; index += 1) {
    const word = line.words[index];
    let start = line.text.indexOf(word.text, offset);
    if (start < 0) start = offset;
    const end = start + word.text.length;
    if (positionMs < word.startMs) return start;
    const next = line.words[index + 1];
    const cap = next && next.startMs < word.endMs ? Math.max(word.startMs, next.startMs) : word.endMs;
    if (positionMs < cap) {
      const span = Math.max(1, cap - word.startMs);
      return start + ((positionMs - word.startMs) / span) * word.text.length;
    }
    if (next && positionMs < next.startMs) {
      let gapStart = line.text.indexOf(next.text, end);
      if (gapStart < 0) gapStart = end;
      const pause = Math.max(1, next.startMs - word.endMs);
      const through = (positionMs - word.endMs) / pause;
      return end + through * (gapStart - end);
    }
    offset = end;
  }
  return line.text.length;
}

function liftHeight(word: MotionWord) {
  const held = word.endMs - word.startMs;
  const through = Math.max(0, Math.min(1, (held - LIFT_QUICK_MS) / (LIFT_HELD_MS - LIFT_QUICK_MS)));
  return LIFT_FLOOR + (1 - LIFT_FLOOR) * smooth(through);
}

export function wordLift(line: MotionLine, index: number, positionMs: number) {
  const word = line.words[index];
  if (!word) return 0;
  const riseMs = Math.max(RISE_MIN_MS, Math.min(RISE_MS, word.endMs - word.startMs));
  const rising = Math.max(0, Math.min(1, (positionMs - word.startMs) / riseMs));
  const falling = Math.max(0, Math.min(1, 1 - (positionMs - word.endMs) / RISE_MS));
  return liftHeight(word) * smooth(Math.min(rising, falling));
}

export function wordFall(line: MotionLine, index: number, positionMs: number) {
  const word = line.words[index];
  if (!word) return 0;
  const falling = Math.max(0, Math.min(1, 1 - (positionMs - word.endMs) / RISE_MS));
  return liftHeight(word) * smooth(falling);
}

export function isGrowing(line: MotionLine, positionMs: number) {
  for (const gw of line.growingWords) {
    if (positionMs >= gw.startMs && positionMs <= gw.restsAtMs) return true;
  }
  return false;
}

export function isLifted(line: MotionLine, positionMs: number) {
  const first = line.words[0];
  if (!first) return false;
  if (positionMs <= first.startMs) return false;
  const last = line.words[line.words.length - 1];
  return positionMs < last.endMs + RISE_MS || isGrowing(line, positionMs);
}

export function makeMotionLine(
  timeMs: number,
  explicitEndMs: number | null | undefined,
  text: string,
  wordsMs: MotionWord[],
  extraEndMs: number | null | undefined,
  forceLineSynced = false,
): MotionLine {
  const words = forceLineSynced ? [] : wordsMs;
  const wordSpans: Array<{ start: number; end: number }> = [];
  let offset = 0;
  for (const word of words) {
    let start = text.indexOf(word.text, offset);
    if (start < 0) start = offset;
    const end = start + word.text.length;
    wordSpans.push({ start, end });
    offset = end;
  }
  const leadEnd = words.length
    ? words[words.length - 1].endMs
    : explicitEndMs != null
      ? explicitEndMs
      : timeMs;
  const endMs = Math.max(leadEnd, extraEndMs ?? leadEnd);
  const hasKnownEnd = words.length > 0 || explicitEndMs != null;
  const growingWords: GrowingWord[] = [];
  for (let i = 0; i < words.length; i += 1) {
    if (canGrow(words[i])) growingWords.push(makeGrowingWord(i, words[i]));
  }
  const firstStart = words.length ? words[0].startMs : timeMs;
  const lastSettled = words.length ? words[words.length - 1].endMs + RISE_MS : endMs;
  let grownRest = -Infinity;
  for (const gw of growingWords) grownRest = Math.max(grownRest, gw.restsAtMs);
  return {
    timeMs,
    endMs,
    text,
    words,
    wordSpans,
    growingWords,
    animatesFromMs: Math.min(timeMs, firstStart),
    animatesUntilMs: Math.max(endMs, lastSettled, grownRest),
    hasKnownEnd,
  };
}

export function wordReveal(line: MotionLine, wordIndex: number, positionMs: number) {
  const span = line.wordSpans[wordIndex];
  if (!span) return 0;
  const length = span.end - span.start;
  if (length <= 0) return positionMs >= line.timeMs ? 1 : 0;
  const revealed = revealedChars(line, positionMs);
  return Math.max(0, Math.min(1, (revealed - span.start) / length));
}

export function wordCharPosition(line: MotionLine, wordIndex: number, positionMs: number) {
  const span = line.wordSpans[wordIndex];
  if (!span) return 0;
  return Math.max(0, revealedChars(line, positionMs) - span.start);
}

export function falloffAlpha(step: number, phone: boolean) {
  const arr = phone ? LINE_FALLOFF_ALPHA_PHONE : LINE_FALLOFF_ALPHA;
  return arr[Math.min(Math.max(0, step), arr.length - 1)];
}

export function falloffBlur(step: number) {
  return LINE_FALLOFF_BLUR[Math.min(Math.max(0, step), LINE_FALLOFF_BLUR.length - 1)];
}

export function isRtlText(text: string) {
  let rtl = 0;
  let ltr = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code >= 0xfb1d && code <= 0xfb4f) return true;
    if (
      (code >= 0x0590 && code <= 0x08ff) ||
      (code >= 0xfb50 && code <= 0xfdff) ||
      (code >= 0xfe70 && code <= 0xfeff)
    ) {
      if ((code >= 0x0590 && code <= 0x05ff) || (code >= 0x0600 && code <= 0x06ff)) rtl += 1;
    } else if ((code >= 0x0041 && code <= 0x005a) || (code >= 0x0061 && code <= 0x007a)) {
      ltr += 1;
    }
  }
  return rtl > ltr;
}

export function isSectionHeader(text: string) {
  const trimmed = text.trim();
  return trimmed.length >= 3 && trimmed.length <= 60 && trimmed.startsWith("[") && trimmed.endsWith("]");
}

export function gapUntil<T extends { t: number | null; end?: number | null }>(rows: T[], index: number, fallbackMs: number) {
  const row = rows[index];
  const next = rows[index + 1];
  if (next && next.t != null) return next.t * 1000;
  if (row && row.end != null) return row.end * 1000;
  return fallbackMs;
}

export interface ActiveRowShape {
  t: number | null;
  motionEndMs: number;
  isGap: boolean;
  hasKnownEnd: boolean;
  backgroundKnownEnd: boolean;
}

export function activeRowIndices(rows: ActiveRowShape[], positionMs: number) {
  let latest = -1;
  for (let i = 0; i < rows.length; i += 1) {
    const stamp = rows[i].t;
    if (stamp != null && stamp * 1000 <= positionMs) latest = i;
  }
  if (latest < 0) return [] as number[];
  const out: number[] = [];
  for (let i = 0; i <= latest; i += 1) {
    const row = rows[i];
    if (i === latest) {
      out.push(i);
      continue;
    }
    if (!row.isGap && row.t != null && (row.hasKnownEnd || row.backgroundKnownEnd) && row.t * 1000 <= positionMs && positionMs < row.motionEndMs) {
      out.push(i);
    }
  }
  return out;
}

export function scrollLeadMs(rows: Array<{ t: number | null; motionEndMs: number }>, positionMs: number) {
  let current = -1;
  for (let i = 0; i < rows.length; i += 1) {
    const stamp = rows[i].t;
    if (stamp != null && stamp * 1000 <= positionMs) current = i;
  }
  if (current < 0) return SCROLL_LEAD_MIN_MS;
  const next = rows[current + 1];
  if (!next || next.t == null) return SCROLL_LEAD_MIN_MS;
  const gap = next.t * 1000 - rows[current].motionEndMs;
  return Math.max(SCROLL_LEAD_MIN_MS, Math.min(SCROLL_LEAD_MAX_MS, gap));
}

export interface LyricClockReading {
  positionMs: number;
  sampledAtMs: number;
  discontinuity: number;
  isPlaying: boolean;
}

export interface LyricPlayhead {
  subscribe(listener: (positionMs: number) => void): () => void;
}

export interface LyricWindowRow {
  t: number | null;
  text: string;
  motion?: MotionLine;
  background?: Array<{ t: number; motion?: MotionLine }>;
}

export function rowPhaseWindow(row: LyricWindowRow, gapUntilMs = 0) {
  if (!row.text) {
    const startMs = (row.t ?? 0) * 1000;
    const endMs = Math.max(startMs, Number.isFinite(gapUntilMs) ? gapUntilMs : startMs);
    return { startMs, endMs };
  }
  let startMs = Infinity;
  let endMs = -Infinity;
  if (row.motion) {
    startMs = Math.min(startMs, row.motion.animatesFromMs);
    endMs = Math.max(endMs, row.motion.animatesUntilMs);
  }
  if (row.background) {
    for (const group of row.background) {
      if (!group.motion) continue;
      startMs = Math.min(startMs, group.t * 1000 - BACKING_LEAD_MS);
      endMs = Math.max(endMs, group.motion.endMs);
    }
  }
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return { startMs: 0, endMs: 0 };
  return { startMs, endMs };
}

export class LyricClock {
  displayedMs: number;
  private lastNowMs = NaN;
  private lastReportMs = -Infinity;
  private lastSampledAtMs = NaN;
  private heldAtMs = -Infinity;
  private heldDiscontinuity: number | null = null;
  private lastDiscontinuity: number | null = null;
  private jumpPending = false;
  private anchorAtMs = NaN;
  private anchorMs = 0;
  private rate = 1;
  private historyAt = new Float64Array(CLOCK_HISTORY);
  private historyMs = new Float64Array(CLOCK_HISTORY);
  private historySize = 0;
  private rateSettled = false;
  private pairLearnAtMs = NaN;
  private suspectAtMs = NaN;
  private suspectMs = 0;
  private rejections = 0;
  private glideStartMs = NaN;
  private glideOffsetMs = 0;
  private correctionGlide = false;

  constructor(startMs: number) {
    this.displayedMs = startMs;
  }

  restart() {
    this.lastNowMs = NaN;
    this.jumpPending = false;
    this.glideStartMs = NaN;
    this.clearSuspect();
  }

  hold(
    positionMs: number,
    nowMs: number,
    discontinuity: number | null = this.lastDiscontinuity,
    preserveDisplay = false,
  ) {
    this.restart();
    if (!preserveDisplay) this.displayedMs = positionMs;
    this.heldAtMs = nowMs;
    this.heldDiscontinuity = discontinuity;
  }

  observe(reading: LyricClockReading, nowMs: number, active = true): number | null {
    if (reading.isPlaying) {
      if (active) return null;
      this.restart();
      this.displayedMs = reading.positionMs;
      this.heldAtMs = -Infinity;
      this.heldDiscontinuity = null;
    } else {
      const sameDiscontinuity =
        (this.heldDiscontinuity ?? this.lastDiscontinuity) === reading.discontinuity;
      this.hold(reading.positionMs, nowMs, reading.discontinuity, active && sameDiscontinuity);
    }
    return this.displayedMs;
  }

  frame(nowMs: number, reading: LyricClockReading): number {
    const held = this.observe(reading, nowMs);
    if (held != null) return held;
    return this.step(nowMs, reading.positionMs, reading.sampledAtMs, reading.discontinuity);
  }

  private step(nowMs: number, reportedMs: number, sampledAtMs: number, discontinuity: number): number {
    const firstOfRun = Number.isNaN(this.lastNowMs);
    if (discontinuity !== this.lastDiscontinuity) {
      if (this.lastDiscontinuity !== null && !firstOfRun) this.jumpPending = true;
      this.lastDiscontinuity = discontinuity;
    }
    const isNew =
      reportedMs !== this.lastReportMs ||
      (!Number.isNaN(sampledAtMs) && sampledAtMs !== this.lastSampledAtMs);
    this.lastReportMs = reportedMs;
    this.lastSampledAtMs = sampledAtMs;

    if (firstOfRun) {
      this.lastNowMs = nowMs;
      const resuming = this.heldDiscontinuity === discontinuity;
      this.heldDiscontinuity = null;
      const takenAt =
        Number.isNaN(sampledAtMs) || sampledAtMs <= this.heldAtMs
          ? nowMs
          : Math.min(sampledAtMs, nowMs);
      this.anchor(takenAt, reportedMs);
      const target = this.targetAt(nowMs);
      if (!resuming || target >= this.displayedMs) this.displayedMs = target;
      return this.displayedMs;
    }

    const dt = Math.max(0, nowMs - this.lastNowMs);
    this.lastNowMs = nowMs;
    this.advance(nowMs, dt);

    if (isNew) {
      const takenAt = Number.isNaN(sampledAtMs) ? nowMs : Math.min(sampledAtMs, nowMs);
      const previousTarget = this.targetAt(nowMs);
      if (takenAt >= this.anchorAtMs || this.jumpPending) this.take(nowMs, takenAt, reportedMs);
      if (this.correctionGlide && !Number.isNaN(this.glideStartMs) && this.targetAt(nowMs) < previousTarget) {
        this.glideStartMs = NaN;
      }
    }
    return this.displayedMs;
  }

  private take(nowMs: number, takenAt: number, reportedMs: number) {
    if (this.jumpPending) {
      this.jumpPending = false;
      this.clearSuspect();
      this.anchor(takenAt, reportedMs);
      this.jumpTo(nowMs);
      return;
    }
    const elapsed = takenAt - this.anchorAtMs;
    if (Math.abs(reportedMs - (this.anchorMs + elapsed * this.rate)) <= this.tolerance(elapsed)) {
      this.clearSuspect();
      this.anchor(takenAt, reportedMs, true);
      return;
    }
    const sinceSuspect = takenAt - this.suspectAtMs;
    const agrees =
      !Number.isNaN(this.suspectAtMs) &&
      sinceSuspect >= 0 &&
      Math.abs(reportedMs - (this.suspectMs + sinceSuspect * this.rate)) <= this.tolerance(sinceSuspect);
    this.rejections++;
    if (agrees) {
      const firstAt = this.suspectAtMs;
      const first = this.suspectMs;
      this.clearSuspect();
      this.anchor(firstAt, first);
      this.anchor(takenAt, reportedMs, true);
    } else if (this.rejections > CLOCK_MAX_REJECTIONS) {
      this.clearSuspect();
      this.anchor(takenAt, reportedMs);
    } else {
      this.suspectAtMs = takenAt;
      this.suspectMs = reportedMs;
    }
  }

  private tolerance(elapsedMs: number): number {
    return CLOCK_OUTLIER_MS + Math.abs(elapsedMs) * (this.rateSettled ? CLOCK_RATE_SLACK : CLOCK_UNSETTLED_RATE_SLACK);
  }

  private anchor(atMs: number, positionMs: number, continues = false) {
    this.anchorAtMs = atMs;
    this.anchorMs = positionMs;
    if (!continues) this.historySize = 0;
    if (this.historySize === CLOCK_HISTORY) {
      this.historyAt.copyWithin(0, 1, CLOCK_HISTORY);
      this.historyMs.copyWithin(0, 1, CLOCK_HISTORY);
      this.historySize--;
    }
    this.historyAt[this.historySize] = atMs;
    this.historyMs[this.historySize] = positionMs;
    this.historySize++;
    this.learnRate();
  }

  private learnRate() {
    const newest = this.historySize - 1;
    if (newest < 1) return;
    let oldest = 0;
    while (oldest < newest && this.historyAt[newest] - this.historyAt[oldest] > CLOCK_RATE_WINDOW_MS) oldest++;
    const span = this.historyAt[newest] - this.historyAt[oldest];
    if (span >= CLOCK_MIN_RATE_SPAN_MS) {
      this.rate = clampNumber(
        (this.historyMs[newest] - this.historyMs[oldest]) / span,
        CLOCK_MIN_RATE,
        CLOCK_MAX_RATE,
      );
      this.rateSettled = true;
      return;
    }
    if (!this.rateSettled && span >= CLOCK_MIN_PAIR_SPAN_MS) {
      const newestAt = this.historyAt[newest];
      if (Number.isNaN(this.pairLearnAtMs) || newestAt - this.pairLearnAtMs >= CLOCK_MIN_PAIR_SPAN_MS) {
        this.pairLearnAtMs = newestAt;
        const measured = clampNumber(
          (this.historyMs[newest] - this.historyMs[oldest]) / span,
          CLOCK_MIN_RATE,
          CLOCK_MAX_RATE,
        );
        this.rate += (measured - this.rate) * CLOCK_PAIR_LEARNING;
      }
    }
  }

  private clearSuspect() {
    this.suspectAtMs = NaN;
    this.rejections = 0;
  }

  private advance(nowMs: number, dt: number) {
    const target = this.targetAt(nowMs);
    const step = dt * this.rate;
    const error = target - (this.displayedMs + step);
    if (!Number.isNaN(this.glideStartMs)) {
      const progress = (nowMs - this.glideStartMs) / CLOCK_GLIDE_MS;
      if (progress >= 1) {
        this.displayedMs = target;
        this.glideStartMs = NaN;
      } else {
        this.displayedMs = target + this.glideOffsetMs * (1 - clockSmoothstep(progress));
      }
      return;
    }
    if (error <= -CLOCK_LOST_MS || error >= CLOCK_LOST_MS) {
      this.displayedMs = target;
      return;
    }
    if (error >= CLOCK_GLIDE_FROM_MS) {
      this.startGlide(nowMs - dt, this.displayedMs - (target - step), true);
      this.displayedMs = target + this.glideOffsetMs * (1 - clockSmoothstep(dt / CLOCK_GLIDE_MS));
      return;
    }
    const closing = error * (dt / (dt + CLOCK_CORRECTION_MS));
    this.displayedMs += step + clampNumber(closing, -CLOCK_MAX_SLOW * step, CLOCK_MAX_SLEW * step);
  }

  private jumpTo(nowMs: number) {
    const target = this.targetAt(nowMs);
    const offset = this.displayedMs - target;
    if (Math.abs(offset) > CLOCK_GLIDE_MAX_MS) {
      this.displayedMs = target;
      this.glideStartMs = NaN;
    } else {
      this.startGlide(nowMs, offset);
    }
  }

  private startGlide(startMs: number, offsetMs: number, correction = false) {
    this.glideStartMs = startMs;
    this.glideOffsetMs = offsetMs;
    this.correctionGlide = correction;
  }

  private targetAt(atMs: number): number {
    return this.anchorMs + (atMs - this.anchorAtMs) * this.rate;
  }
}

function clampNumber(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

function clockSmoothstep(fraction: number) {
  const t = clampNumber(fraction, 0, 1);
  return t * t * (3 - 2 * t);
}

const CLOCK_OUTLIER_MS = 250;
const CLOCK_RATE_SLACK = 0.2;
const CLOCK_UNSETTLED_RATE_SLACK = 0.75;
const CLOCK_MAX_REJECTIONS = 2;
const CLOCK_MIN_RATE_SPAN_MS = 900;
const CLOCK_RATE_WINDOW_MS = 4000;
const CLOCK_HISTORY = 1024;
const CLOCK_MIN_PAIR_SPAN_MS = 300;
const CLOCK_PAIR_LEARNING = 0.5;
const CLOCK_MIN_RATE = 0.25;
const CLOCK_MAX_RATE = 4;
const CLOCK_CORRECTION_MS = 600;
const CLOCK_MAX_SLEW = 0.25;
const CLOCK_MAX_SLOW = 0.5;
const CLOCK_GLIDE_FROM_MS = 300;
const CLOCK_GLIDE_MS = 260;
const CLOCK_GLIDE_MAX_MS = 2000;
const CLOCK_LOST_MS = 3000;

export function bezierEasing(x1: number, y1: number, x2: number, y2: number) {
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  const sampleX = (t: number) => ((ax * t + bx) * t + cx) * t;
  const sampleY = (t: number) => ((ay * t + by) * t + cy) * t;
  const sampleDX = (t: number) => (3 * ax * t + 2 * bx) * t + cx;
  return (x: number) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let t = x;
    for (let i = 0; i < 8; i += 1) {
      const err = sampleX(t) - x;
      if (Math.abs(err) < 1e-5) break;
      const d = sampleDX(t);
      if (Math.abs(d) < 1e-6) break;
      t -= err / d;
    }
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
    return sampleY(t);
  };
}

export const lyricEase = bezierEasing(0.41, 0, 0.12, 0.99);
