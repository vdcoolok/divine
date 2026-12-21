import type { DivineTrack } from "./api.ts";
import type { Lyrics } from "./lyrics.ts";
import type { RepeatMode } from "./state.ts";
import type { ThemeModePreference } from "./theme.ts";

export function toSurfaceTrack(track: DivineTrack | null | undefined): any {
  if (!track) return null;
  const artwork = track.thumbnail ?? null;
  return {
    id: track.id,
    title: track.title,
    artist: track.artist,
    album: track.album,
    albumArtist: track.artist,
    durationMs: track.duration_ms ?? 0,
    thumbnail: artwork,
    artworkUrl: artwork,
    artwork,
    coverUrl: artwork ?? undefined,
    color: track.color,
    source: track.source,
    streamUrl: track.stream_url,
    liked: false,
  };
}

export function toSurfaceQueue(queue: DivineTrack[] | null | undefined): any[] {
  return (queue ?? []).map((track) => toSurfaceTrack(track)).filter(Boolean);
}

export function toWrappedQueue(queue: DivineTrack[] | null | undefined): any[] {
  return (queue ?? []).map((track) => ({
    id: track.id,
    track: toSurfaceTrack(track),
    status: "success",
  }));
}

function hasWordTiming(lyrics: Lyrics): boolean {
  return lyrics.lines.some((line) => (line.words?.length ?? 0) > 0);
}

export function toCommonLyrics(lyrics: Lyrics | null | undefined): any {
  if (!lyrics) return null;
  return {
    synced: lyrics.synced,
    source: lyrics.source,
    provider: lyrics.provider,
    label: lyrics.label,
    lines: lyrics.lines.map((line) => ({
      t: line.t,
      end: line.end ?? null,
      text: line.text,
      words: line.words?.map((word) => ({ t: word.t, end: word.end, text: word.text })),
      background: line.background?.map((background) => ({
        t: background.t,
        end: background.end ?? null,
        text: background.text,
        words: background.words?.map((word) => ({ t: word.t, end: word.end, text: word.text })),
      })),
    })),
  };
}

export function toNuclearLyrics(lyrics: Lyrics | null | undefined): any {
  if (!lyrics) return null;
  const lines = lyrics.lines.map((line) => ({
    startMs: line.t ?? undefined,
    endMs: line.end ?? undefined,
    text: line.text,
    segments: line.words?.map((word) => ({ text: word.text, startMs: word.t, endMs: word.end })),
  }));
  return {
    type: hasWordTiming(lyrics) ? "wordSynced" : lyrics.synced ? "lineSynced" : "plain",
    source: lyrics.source,
    providerName: lyrics.provider,
    sections: [{ lines }],
    lines,
  };
}

export function toSonoraLyrics(lyrics: Lyrics | null | undefined): any {
  if (!lyrics) return null;
  return {
    synced: lyrics.synced,
    wordSynced: hasWordTiming(lyrics),
    source: lyrics.provider ?? lyrics.source,
    lines: lyrics.lines.map((line) => ({
      text: line.text,
      startMs: line.t ?? undefined,
      endMs: line.end ?? undefined,
      words: line.words?.map((word) => ({
        text: word.text,
        startMs: word.t,
        endMs: word.end,
      })),
    })),
  };
}

export function toTimedLyrics(
  lyrics: Lyrics | null | undefined,
  durationMs: number,
  trailingWordSpace: boolean,
): any {
  if (!lyrics) return null;
  const source = lyrics.lines;
  return {
    synced: lyrics.synced,
    wordTimed: hasWordTiming(lyrics),
    plainText: source.map((line) => line.text).join("\n"),
    lines: source.map((line, index) => {
      const fromMs = line.t ?? 0;
      const nextStart = source[index + 1]?.t;
      const toMs =
        line.end ??
        (nextStart != null && nextStart > fromMs
          ? nextStart
          : Math.max(fromMs + 1, durationMs || fromMs + 4000));
      return {
        fromMs,
        toMs,
        text: line.text,
        words: line.words?.map((word, wordIndex) => ({
          fromMs: word.t,
          toMs: word.end,
          text:
            trailingWordSpace && wordIndex < (line.words?.length ?? 0) - 1
              ? `${word.text} `
              : word.text,
        })),
      };
    }),
  };
}

export function resolveThemeMode(
  preference: ThemeModePreference | undefined,
  systemDark: boolean,
): "light" | "dark" {
  if (preference === "light") return "light";
  if (preference === "dark") return "dark";
  return systemDark ? "dark" : "light";
}

export function upperThemeMode(mode: "light" | "dark"): "LIGHT" | "DARK" {
  return mode === "light" ? "LIGHT" : "DARK";
}

export function upperRepeatMode(mode: RepeatMode): "OFF" | "ALL" | "ONE" {
  return mode === "all" ? "ALL" : mode === "one" ? "ONE" : "OFF";
}
