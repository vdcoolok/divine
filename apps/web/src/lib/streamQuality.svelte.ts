// Real stream-format probe for the now-playing quality badge. Reads the first
// bytes of the resolved stream (local proxy included) with a byte Range request
// and derives codec, bit depth, sample rate and channels the same way the
// Monochrome badge does. Only headers explicitly exposed by the proxy are used.

export interface StreamQualityInfo {
  codec: string;
  lossless: boolean;
  sampleRateHz?: number;
  channels?: number;
  bitDepth?: number;
  source?: string;
  bitrateKbps?: number | null;
}

export const streamQualityState = $state<{
  trackId: string;
  url: string;
  loading: boolean;
  info: StreamQualityInfo | null;
}>({
  trackId: "",
  url: "",
  loading: false,
  info: null,
});

const probeCache = new Map<string, Promise<StreamQualityInfo | null>>();
let probeToken = 0;

function parseHead(bytes: Uint8Array): StreamQualityInfo | null {
  const ascii = (from: number, len: number) => {
    let out = "";
    for (let i = from; i < from + len && i < bytes.length; i += 1) {
      out += String.fromCharCode(bytes[i]);
    }
    return out;
  };
  if (ascii(0, 4) === "fLaC" && bytes.length >= 22) {
    const sampleRateHz = (bytes[18] << 12) | (bytes[19] << 4) | (bytes[20] >> 4);
    const channels = ((bytes[20] >> 1) & 0x7) + 1;
    const bitDepth = (((bytes[20] & 0x1) << 4) | (bytes[21] >> 4)) + 1;
    return { codec: "flac", lossless: true, sampleRateHz, channels, bitDepth };
  }
  if (ascii(4, 4) === "ftyp") return { codec: "aac", lossless: false };
  if (ascii(0, 3) === "ID3" || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0)) {
    return { codec: "mp3", lossless: false };
  }
  if (ascii(0, 4) === "OggS") return { codec: "ogg", lossless: false };
  return null;
}

export async function probeStream(url: string, cacheKey = url): Promise<StreamQualityInfo | null> {
  if (!url || !/^https?:/i.test(url)) return null;
  const existing = probeCache.get(cacheKey);
  if (existing) return existing;
  const request = (async () => {
    try {
      const res = await fetch(url, { headers: { Range: "bytes=0-41" } });
      if (!res.ok) return null;
      const bytes = new Uint8Array(await res.arrayBuffer()).slice(0, 42);
      const rawBitrate = Number(res.headers.get("X-Bitrate"));
      const bitrate = Number.isFinite(rawBitrate) && rawBitrate > 0 ? rawBitrate : null;
      const source = res.headers.get("X-Source") || undefined;
      const parsed = parseHead(bytes);
      if (!parsed) return null;
      return {
        ...parsed,
        source,
        bitrateKbps: parsed.lossless ? null : bitrate,
      } satisfies StreamQualityInfo;
    } catch {
      return null;
    }
  })();
  probeCache.set(cacheKey, request);
  const result = await request;
  if (!result) probeCache.delete(cacheKey);
  return result;
}

function khz(hz: number): string {
  const k = hz / 1000;
  return Number.isInteger(k) ? String(k) : k.toFixed(1);
}

function sourceName(info: StreamQualityInfo | null | undefined): string {
  return info?.source || "Auto";
}

export function servedLabel(info: StreamQualityInfo | null | undefined): string {
  if (!info || (!info.codec && info.lossless == null)) return "";
  const codec = String(info.codec || "").toLowerCase();
  if (codec === "flac" || (info.lossless && !codec)) {
    return info.bitDepth && info.sampleRateHz
      ? `FLAC ${info.bitDepth}/${khz(info.sampleRateHz)}`
      : "FLAC";
  }
  const name =
    codec.includes("aac") || codec.includes("mp4")
      ? "AAC"
      : codec
        ? codec.toUpperCase()
        : "LOSSY";
  return info.bitrateKbps ? `${name} ${info.bitrateKbps}` : name;
}

export function servedDetails(info: StreamQualityInfo | null | undefined): Array<[string, string]> {
  const rows: Array<[string, string]> = [["Source", sourceName(info)]];
  if (!info) return rows;
  const codec = String(info.codec || "").toLowerCase();
  if (codec === "flac" || info.lossless) {
    rows.push(["Format", "FLAC (lossless)"]);
    if (info.bitDepth) rows.push(["Bit depth", `${info.bitDepth}-bit`]);
    if (info.sampleRateHz) rows.push(["Sample rate", `${khz(info.sampleRateHz)} kHz`]);
  } else {
    rows.push(["Format", `${servedLabel({ ...info, bitrateKbps: null })} (lossy)`]);
    if (info.bitrateKbps) rows.push(["Bitrate", `${info.bitrateKbps} kbps`]);
  }
  if (info.channels) {
    rows.push([
      "Channels",
      info.channels === 2 ? "Stereo" : info.channels === 1 ? "Mono" : String(info.channels),
    ]);
  }
  return rows;
}

export function clearStreamQuality(): void {
  probeToken += 1;
  streamQualityState.trackId = "";
  streamQualityState.url = "";
  streamQualityState.loading = false;
  streamQualityState.info = null;
}

export function refreshStreamQuality(trackId: string, url: string): void {
  const token = ++probeToken;
  streamQualityState.trackId = trackId;
  streamQualityState.url = url;
  streamQualityState.info = null;
  if (!trackId || !url || !/^https?:/i.test(url)) {
    streamQualityState.loading = false;
    return;
  }
  streamQualityState.loading = true;
  probeStream(url)
    .then((info) => {
      if (token !== probeToken) return;
      streamQualityState.info = info;
      streamQualityState.loading = false;
    })
    .catch(() => {
      if (token !== probeToken) return;
      streamQualityState.info = null;
      streamQualityState.loading = false;
    });
}
