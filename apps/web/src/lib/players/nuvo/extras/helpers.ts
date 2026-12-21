// Shared, dependency-free helpers for the Nuvo extras.
// Ported from Nuvo source (see ../NOTES.md for the exact file list):
//   src/lyrics/tapSync.ts                    -> SyncLine / tap / nudge / toLrc / toTtml
//   src/data/profiles/profilesStore.ts       -> profile CRUD + persistence
//   src/ui/shell/profiles/ProfilePicker.tsx  -> MAIN_PROFILE, MAX_PROFILES, MAX_PROFILE_NAME
//   src/visual/template/templates/index.ts   -> Scene ids + selections
//   src/i18n/locales/en.json                 -> English labels for scenes/aspect/quality

import type {
  NuvoProfileEntry,
  NuvoProfileSettings,
  NuvoProfilesSettings,
  NuvoTrack,
  NuvoWatchTrack,
} from "../types.ts";

export const mainProfileId = "main";
export const MAIN_PROFILE = mainProfileId;
export const MAX_PROFILES = 8;
export const MAX_PROFILE_NAME = 32;
export const CHOSEN_HOLD_MS = 260;
export const CONFIRM_MS = 3000;
export const CARD = 192;

export const PROFILES_KEY = "nuvo.profiles.v1";

// ---------------------------------------------------------------------------
// Timing / tap-sync port (src/lyrics/tapSync.ts)

export type SyncUnit = "line" | "word";

export interface SyncWord {
  text: string;
  atMs: number | null;
}

export interface SyncLine {
  text: string;
  atMs: number | null;
  endMs: number | null;
  words: SyncWord[];
}

export interface SyncCursor {
  line: number;
  word: number;
}

export interface SyncStep {
  lines: SyncLine[];
  cursor: SyncCursor;
}

export const OFFSET_LIMIT_MS = 30000;
export const LEAD_MS = 600;
export const LEAD_IN_MS = 1500;
export const HOLD_MS = 450;
export const LAST_LINE_MS = 5000;

export function detectFormat(text: string): "lrc" | "plain" {
  return /^\s*\[\d+:\d{2}/m.test(text) ? "lrc" : "plain";
}

const UNSPACED = /[\u3040-\u30ff\u3400-\u9fff\u0e00-\u0e7f]/;

export function splitWords(text: string): string[] {
  if (!UNSPACED.test(text)) return text.match(/\S+\s*/g) ?? [];
  const words: string[] = [];
  const segmenter =
    typeof Intl !== "undefined" && "Segmenter" in Intl
      ? new (Intl as unknown as { Segmenter: new (locale: undefined, options: { granularity: string }) => { segment(input: string): Iterable<{ segment: string; isWordLike?: boolean }> } }).Segmenter(undefined, { granularity: "word" })
      : null;
  if (!segmenter) return text.match(/\S+\s*/g) ?? [text];
  for (const { segment, isWordLike } of segmenter.segment(text)) {
    if (isWordLike || words.length === 0) words.push(segment);
    else words[words.length - 1] += segment;
  }
  return words;
}

function untimed(text: string): SyncLine {
  return { text, atMs: null, endMs: null, words: splitWords(text).map((word) => ({ text: word, atMs: null })) };
}

const STAMP_RE = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
const WORD_STAMP_RE = /<(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?>/g;

const stampMs = (minutes: string, seconds: string, frac?: string) => {
  const fracMs = frac === undefined ? 0 : Number(frac.padEnd(3, "0").slice(0, 3));
  return Number(minutes) * 60000 + Number(seconds) * 1000 + fracMs;
};

/** Parses LRC (plain or enhanced with <mm:ss.xx> word stamps) into editable lines. */
export function startSync(text: string): SyncLine[] {
  if (detectFormat(text) !== "lrc") {
    return text
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line !== "")
      .map(untimed);
  }
  const raw: Array<{ fromMs: number; body: string }> = [];
  for (const sourceLine of text.split(/\r?\n/)) {
    const stamps = [...sourceLine.matchAll(STAMP_RE)];
    if (stamps.length === 0) continue;
    const body = sourceLine.replace(STAMP_RE, "").trim();
    for (const stamp of stamps) raw.push({ fromMs: Math.max(0, stampMs(stamp[1], stamp[2], stamp[3])), body });
  }
  if (raw.length === 0) {
    return text
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line !== "")
      .map(untimed);
  }
  raw.sort((a, b) => a.fromMs - b.fromMs);
  const lines: SyncLine[] = [];
  raw.forEach((entry, index) => {
    if (entry.body === "") return;
    const nextStart = raw.slice(index + 1).find((candidate) => candidate.body !== "")?.fromMs;
    const words: SyncWord[] = [];
    const wordMatches = [...entry.body.matchAll(WORD_STAMP_RE)];
    let parsedText = entry.body;
    if (wordMatches.length > 0) {
      const prefix = entry.body.slice(0, wordMatches[0].index).replace(WORD_STAMP_RE, "");
      parsedText = entry.body.replace(WORD_STAMP_RE, "").trim();
      if (prefix.trim()) words.push({ text: prefix, atMs: entry.fromMs });
      wordMatches.forEach((match, at) => {
        const start = (match.index ?? 0) + match[0].length;
        const next = wordMatches[at + 1];
        const chunk = entry.body.slice(start, next ? next.index : entry.body.length);
        if (chunk) words.push({ text: chunk, atMs: stampMs(match[1], match[2], match[3]) });
      });
    } else {
      words.push(...splitWords(parsedText).map((word) => ({ text: word, atMs: null })));
    }
    const lastWordAt = [...words].reverse().find((word) => word.atMs !== null)?.atMs ?? null;
    lines.push({
      text: parsedText,
      atMs: entry.fromMs,
      endMs: lastWordAt !== null && lastWordAt !== nextStart ? lastWordAt : null,
      words,
    });
  });
  if (lines.length === 0) {
    return text
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line !== "")
      .map(untimed);
  }
  // Ignore trailing empty garbage; keep empty source lines out.
  return lines;
}

const whole = (ms: number) => Math.max(0, Math.round(ms));
const replaced = (lines: SyncLine[], index: number, line: SyncLine) => lines.map((other, at) => (at === index ? line : other));
const moved = (ms: number | null, delta: number) => (ms === null ? null : whole(ms + delta));

function shifted(line: SyncLine, delta: number): SyncLine {
  return {
    ...line,
    atMs: moved(line.atMs, delta),
    endMs: moved(line.endMs, delta),
    words: line.words.map((word) => ({ ...word, atMs: moved(word.atMs, delta) })),
  };
}

function withWord(line: SyncLine, index: number, atMs: number | null): SyncLine {
  return {
    ...line,
    ...(index === 0 ? { atMs } : {}),
    words: line.words.map((word, at) => (at === index ? { ...word, atMs } : word)),
  };
}

function forward(lines: SyncLine[], { line, word }: SyncCursor, unit: SyncUnit): SyncCursor {
  return unit === "word" && word + 1 < lines[line].words.length ? { line, word: word + 1 } : { line: line + 1, word: 0 };
}

function back(lines: SyncLine[], { line, word }: SyncCursor, unit: SyncUnit): SyncCursor {
  if (unit === "word" && word > 0) return { line, word: word - 1 };
  if (line === 0) return { line: 0, word: 0 };
  return { line: line - 1, word: unit === "word" ? Math.max(0, lines[line - 1].words.length - 1) : 0 };
}

export function tap(lines: SyncLine[], cursor: SyncCursor, ms: number, unit: SyncUnit): SyncStep {
  const line = lines[cursor.line];
  if (!line) return { lines, cursor };
  const atMs = whole(ms);
  const timed = unit === "word" ? withWord(line, cursor.word, atMs) : line.atMs === null ? { ...line, atMs } : shifted(line, atMs - line.atMs);
  return { lines: replaced(lines, cursor.line, timed), cursor: forward(lines, cursor, unit) };
}

export function endLine(lines: SyncLine[], cursor: SyncCursor, ms: number): SyncLine[] {
  const index = cursor.word > 0 ? cursor.line : cursor.line - 1;
  const line = lines[index];
  const last = line ? (line.words.at(-1)?.atMs ?? line.atMs) : null;
  return line && last !== null && whole(ms) > last ? replaced(lines, index, { ...line, endMs: whole(ms) }) : lines;
}

export function untap(lines: SyncLine[], cursor: SyncCursor, unit: SyncUnit): SyncStep {
  const to = back(lines, cursor, unit);
  const line = lines[to.line];
  if (!line || (to.line === cursor.line && to.word === cursor.word)) return { lines, cursor };
  const cleared = unit === "word" ? { ...withWord(line, to.word, null), endMs: null } : { ...line, atMs: null, endMs: null };
  return { lines: replaced(lines, to.line, cleared), cursor: to };
}

export function nudge(lines: SyncLine[], { line: index, word }: SyncCursor, deltaMs: number, unit: SyncUnit): SyncLine[] {
  const line = lines[index];
  if (!line || line.atMs === null) return lines;
  if (unit === "line") return replaced(lines, index, shifted(line, deltaMs));
  const atMs = line.words[word]?.atMs ?? null;
  return atMs === null ? lines : replaced(lines, index, withWord(line, word, whole(atMs + deltaMs)));
}

export const lineTimed = (line: SyncLine) => line.atMs !== null;
export const wordsTimed = (line: SyncLine) => line.words.length > 0 && line.words.every((word) => word.atMs !== null);

export function timedCount(lines: SyncLine[], unit: SyncUnit): { done: number; total: number } {
  if (unit === "line") return { done: lines.filter(lineTimed).length, total: lines.length };
  const words = lines.flatMap((line) => line.words);
  return { done: words.filter((word) => word.atMs !== null).length, total: words.length };
}

export function isComplete(lines: SyncLine[]): boolean {
  return lines.length > 0 && lines.every(lineTimed);
}

export function firstOpen(lines: SyncLine[], unit: SyncUnit): SyncCursor {
  const line = lines.findIndex((candidate) => (unit === "line" ? !lineTimed(candidate) : !wordsTimed(candidate)));
  if (line < 0) return { line: lines.length, word: 0 };
  return {
    line,
    word:
      unit === "word"
        ? Math.max(0, lines[line].words.findIndex((word) => word.atMs === null))
        : 0,
  };
}

export function soundingAt(lines: SyncLine[], ms: number): SyncCursor | null {
  let line = -1;
  lines.forEach((candidate, index) => {
    if (candidate.atMs !== null && candidate.atMs <= ms) line = index;
  });
  if (line < 0 || (lines[line].endMs !== null && lines[line].endMs! <= ms)) return null;
  let word = -1;
  lines[line].words.forEach((candidate, index) => {
    if (candidate.atMs !== null && candidate.atMs <= ms) word = index;
  });
  return { line, word };
}

const pad = (value: number) => String(value).padStart(2, "0");

export function formatStamp(ms: number): string {
  const hundredths = Math.floor(Math.max(0, ms) / 10);
  return `[${pad(Math.floor(hundredths / 6000))}:${pad(Math.floor((hundredths % 6000) / 100))}.${pad(hundredths % 100)}]`;
}

export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(total / 60)}:${pad(total % 60)}`;
}

export function formatOffset(ms: number): string {
  return `${ms >= 0 ? "+" : ""}${(ms / 1000).toFixed(1)}s`;
}

const wordStamp = (ms: number) => `<${formatStamp(ms).slice(1, -1)}>`;

export function toLrc(lines: SyncLine[]): string {
  return lines
    .filter(lineTimed)
    .flatMap((line) => {
      const start = formatStamp(line.atMs!);
      if (wordsTimed(line)) {
        const words = line.words.map((word) => `${wordStamp(word.atMs!)}${word.text}`).join("");
        return [`${start}${words}${line.endMs === null ? "" : wordStamp(line.endMs)}`];
      }
      return line.endMs === null ? [`${start} ${line.text}`] : [`${start} ${line.text}`, formatStamp(line.endMs)];
    })
    .join("\n");
}

const xml = (text: string) =>
  text.replace(/[&<>"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char]!);
const clock = (ms: number) => `${formatStamp(ms).slice(1, 6)}.${String(Math.max(0, Math.round(ms)) % 1000).padStart(3, "0")}`;

export function toTtml(lines: SyncLine[], durationMs: number): string {
  const timed = lines.filter(lineTimed);
  const rows = timed.map((line, index) => {
    const lastStart = line.words.at(-1)?.atMs ?? line.atMs!;
    const end = line.endMs ?? timed[index + 1]?.atMs ?? Math.max(lastStart, Math.min(durationMs, lastStart + LAST_LINE_MS));
    const starts = wordsTimed(line) ? line.words.map((word) => word.atMs!) : [];
    const body = starts.length
      ? line.words
          .map((word, at) => `<span begin="${clock(starts[at])}" end="${clock(Math.max(starts[at], starts[at + 1] ?? end))}">${xml(word.text)}</span>`)
          .join("")
      : xml(line.text);
    return `      <p begin="${clock(line.atMs!)}" end="${clock(end)}">${body}</p>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<tt xmlns="http://www.w3.org/ns/ttml">
  <body dur="${clock(Math.max(0, Math.round(durationMs)))}">
    <div>
${rows.join("\n")}
    </div>
  </body>
</tt>
`;
}

/** Converts editable SyncLines back to the plain text form. */
export function toPlainText(lines: SyncLine[]): string {
  return lines.map((line) => line.text).join("\n");
}

export function downloadText(filename: string, content: string, type = "text/plain;charset=utf-8"): void {
  if (typeof document === "undefined") return;
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function safeFilename(title: string, ext: string): string {
  const base = (title || "lyrics").replace(/[^\p{L}\p{N}._-]+/gu, "_").slice(0, 80) || "lyrics";
  return `${base}.${ext}`;
}

// ---------------------------------------------------------------------------
// Profiles store (src/data/profiles/profilesStore.ts)

export const DEFAULT_PROFILES: NuvoProfilesSettings = {
  active: MAIN_PROFILE,
  askAtStart: true,
  list: [{ id: MAIN_PROFILE, name: "", tiles: [] }],
};

const newId = () => `p${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;

function sanitizeProfiles(raw: unknown): NuvoProfilesSettings {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_PROFILES, list: DEFAULT_PROFILES.list.map((entry) => ({ ...entry, tiles: [...entry.tiles] })) };
  const value = raw as Partial<NuvoProfilesSettings>;
  const source = Array.isArray(value.list) ? value.list : [];
  const list: NuvoProfileEntry[] = [];
  for (const item of source.slice(0, MAX_PROFILES)) {
    if (!item || typeof item !== "object") continue;
    const entry = item as Partial<NuvoProfileEntry>;
    const id = typeof entry.id === "string" && entry.id ? entry.id : null;
    if (!id || list.some((other) => other.id === id)) continue;
    list.push({
      id,
      name: typeof entry.name === "string" ? entry.name.slice(0, MAX_PROFILE_NAME) : "",
      tiles: Array.isArray(entry.tiles) ? entry.tiles.filter((tile): tile is string => typeof tile === "string").slice(0, 12) : [],
      ...(entry.settings && typeof entry.settings === "object" ? { settings: entry.settings as NuvoProfileSettings } : {}),
    });
  }
  if (!list.some((entry) => entry.id === MAIN_PROFILE)) {
    list.unshift({ id: MAIN_PROFILE, name: "", tiles: [] });
  }
  const active = typeof value.active === "string" && list.some((entry) => entry.id === value.active) ? value.active : MAIN_PROFILE;
  return { active, askAtStart: typeof value.askAtStart === "boolean" ? value.askAtStart : true, list };
}

export function loadProfiles(): NuvoProfilesSettings {
  if (typeof localStorage === "undefined") return { ...DEFAULT_PROFILES, list: DEFAULT_PROFILES.list.map((entry) => ({ ...entry, tiles: [] })) };
  try {
    const raw = localStorage.getItem(PROFILES_KEY);
    return sanitizeProfiles(raw ? JSON.parse(raw) : null);
  } catch {
    return { ...DEFAULT_PROFILES, list: DEFAULT_PROFILES.list.map((entry) => ({ ...entry, tiles: [] })) };
  }
}

export function saveProfiles(settings: NuvoProfilesSettings): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(PROFILES_KEY, JSON.stringify(settings));
  } catch {
    // Storage full or blocked; keep the in-memory state.
  }
}

export function createProfile(settings: NuvoProfilesSettings, name: string, initialSettings?: NuvoProfileSettings): { settings: NuvoProfilesSettings; id: string | null } {
  const trimmed = name.trim().slice(0, MAX_PROFILE_NAME);
  if (!trimmed || settings.list.length >= MAX_PROFILES) return { settings, id: null };
  const id = newId();
  const entry: NuvoProfileEntry = { id, name: trimmed, tiles: [], ...(initialSettings ? { settings: { ...initialSettings } } : {}) };
  return { settings: { ...settings, list: [...settings.list, entry] }, id };
}

export function renameProfile(settings: NuvoProfilesSettings, id: string, name: string): NuvoProfilesSettings {
  const trimmed = name.trim().slice(0, MAX_PROFILE_NAME);
  if (!trimmed && id !== MAIN_PROFILE) return settings;
  if (!settings.list.some((entry) => entry.id === id)) return settings;
  return { ...settings, list: settings.list.map((entry) => (entry.id === id ? { ...entry, name: trimmed } : entry)) };
}

export function removeProfile(settings: NuvoProfilesSettings, id: string): NuvoProfilesSettings {
  if (id === MAIN_PROFILE || !settings.list.some((entry) => entry.id === id)) return settings;
  return {
    ...settings,
    active: settings.active === id ? MAIN_PROFILE : settings.active,
    list: settings.list.filter((entry) => entry.id !== id),
  };
}

export function selectProfile(settings: NuvoProfilesSettings, id: string, leavingTiles: string[] = [], leavingSettings?: NuvoProfileSettings): NuvoProfilesSettings {
  if (!settings.list.some((entry) => entry.id === id)) return settings;
  const list = settings.list.map((entry) => {
    if (entry.id !== settings.active || entry.id === id) return entry;
    return {
      ...entry,
      tiles: [...leavingTiles],
      ...(leavingSettings ? { settings: { ...leavingSettings } } : {}),
    };
  });
  return { ...settings, active: id, list };
}

export function updateProfileSettings(
  settings: NuvoProfilesSettings,
  id: string,
  patch: NuvoProfileSettings,
  tiles?: string[],
): NuvoProfilesSettings {
  return {
    ...settings,
    list: settings.list.map((entry) =>
      entry.id === id
        ? { ...entry, settings: { ...(entry.settings ?? {}), ...patch }, ...(tiles ? { tiles: [...tiles] } : {}) }
        : entry,
    ),
  };
}

export function setAskAtStart(settings: NuvoProfilesSettings, on: boolean): NuvoProfilesSettings {
  return { ...settings, askAtStart: on };
}

export function activeProfile(settings: NuvoProfilesSettings): NuvoProfileEntry {
  return settings.list.find((entry) => entry.id === settings.active) ?? settings.list[0] ?? { id: MAIN_PROFILE, name: "", tiles: [] };
}

export function profileName(entry: Pick<NuvoProfileEntry, "id" | "name">): string {
  return entry.name.trim() || (entry.id === MAIN_PROFILE ? "Main" : "Profile");
}

/** Simple deterministic hash so a song always opens with the same scene when none is stored. */
export function hashString(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

// ---------------------------------------------------------------------------
// Scene / "Songs You Can Watch" catalog
// (src/visual/template/templates/index.ts + en.json visual.scene labels)

export interface NuvoWatchScene {
  id: string;
  name: string;
  background: string;
  atmosphere: string[];
  centrepiece: string | null;
  lyrics: string | null;
  /** Short visual note derived from the template definitions. */
  note: string;
}

export const WATCH_SCENES: NuvoWatchScene[] = [
  { id: "kinetic-ice", name: "Ice", background: "duo", atmosphere: [], centrepiece: null, lyrics: "kinetic", note: "Two colours flashing on the beat with kinetic type" },
  { id: "poster", name: "Poster", background: "print", atmosphere: [], centrepiece: null, lyrics: "poster", note: "Two-tone print cut on the beat" },
  { id: "engraving", name: "Engraving", background: "engraving", atmosphere: [], centrepiece: null, lyrics: "caption", note: "Engraved lines that swell with the song" },
  { id: "emblem", name: "Emblem", background: "dusk", atmosphere: ["dust", "streak"], centrepiece: "emblem", lyrics: null, note: "Chrome emblem, thorns and ribbon" },
  { id: "ascii", name: "Signal", background: "ascii", atmosphere: [], centrepiece: null, lyrics: "collage", note: "Video drawn in characters with flickering type" },
  { id: "glass", name: "Glass", background: "glass", atmosphere: [], centrepiece: null, lyrics: "wipe", note: "Rain drops on fogged glass" },
  { id: "film", name: "Film", background: "still", atmosphere: ["film"], centrepiece: null, lyrics: "whisper", note: "Grain, flicker and scratches in black and white" },
  { id: "kinetic-lens", name: "Lens", background: "still", atmosphere: [], centrepiece: null, lyrics: "lens", note: "Letters bend what is behind them" },
  { id: "kinetic-glitch", name: "Glitch", background: "still", atmosphere: [], centrepiece: null, lyrics: "glitch", note: "Letters tear and split on hits" },
  { id: "kinetic-chrome", name: "Chrome", background: "night", atmosphere: ["dust"], centrepiece: null, lyrics: "chrome-type", note: "Polished chrome lettering under dust" },
  { id: "kinetic-3d", name: "Depth", background: "night", atmosphere: ["dust"], centrepiece: null, lyrics: "extrude", note: "Extruded type with depth" },
  { id: "kinetic-rain", name: "Rain type", background: "still", atmosphere: ["rain"], centrepiece: null, lyrics: "kinetic", note: "Slanted rain behind kinetic words" },
  { id: "snowfall", name: "Snowfall", background: "night", atmosphere: ["snow", "dust"], centrepiece: null, lyrics: "line", note: "Soft snow at three depths, one clean line" },
  { id: "rain", name: "Night rain", background: "night", atmosphere: ["rain"], centrepiece: "disc", lyrics: "whisper", note: "Rain and a spinning cover disc" },
];

export const WATCH_ASPECTS = [
  { id: "9:16", label: "9:16 · Shorts / Reels / TikTok", width: 9, height: 16 },
  { id: "1:1", label: "1:1 · Square", width: 1, height: 1 },
  { id: "16:9", label: "16:9 · Wide", width: 16, height: 9 },
] as const;

export const WATCH_QUALITIES = [
  { id: "1080p", label: "1080p" },
  { id: "4k", label: "4K" },
] as const;

export const WATCH_CREDIT = "Made with Nuvo";

export function sceneForTrack(track: NuvoWatchTrack, preferred?: string): NuvoWatchScene {
  if (preferred) {
    const found = WATCH_SCENES.find((scene) => scene.id === preferred);
    if (found) return found;
  }
  const key = `${track.id}:${track.title}`;
  return WATCH_SCENES[hashString(key) % WATCH_SCENES.length];
}

export function trackArtists(track: NuvoTrack): string {
  return track.artist ?? track.artists?.join(", ") ?? "";
}

export function trackCover(track: NuvoTrack): string {
  return track.coverUrl ?? track.artwork ?? "";
}

export function watchableTracks(queue: NuvoTrack[], current: NuvoTrack | null): NuvoWatchTrack[] {
  const list = queue.length > 0 ? [...queue] : current ? [current] : [];
  if (current && !list.some((track) => track.id === current.id)) list.unshift(current);
  return list.map((track) => ({ ...track }));
}

export function watchCreditLine(track: Pick<NuvoWatchTrack, "title" | "artist" | "artists">): string {
  const artist = trackArtists(track as NuvoTrack);
  return `${track.title}${artist ? ` · ${artist}` : ""} — ${WATCH_CREDIT}`;
}
