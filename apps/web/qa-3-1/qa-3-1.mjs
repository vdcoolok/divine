// QA 3.1 — Chromium + mock-Tauri real-browser QA harness (built app: apps/web/build).
// Usage: node apps/web/qa-3-1/qa-3-1.mjs [--out apps/web/qa-3-1/out] [--only mobile|desktop]
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { launchChromium, sleep } from "./cdp.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../../..");
const BUILD = path.resolve(HERE, "../build");
const ART_DIR = path.join(HERE, "art");
const FIXTURES = path.join(ROOT, ".swarm/tmp/qa-3-1/fixtures");
const VIDEO_FIXTURE = path.join(FIXTURES, "video.mp4");
const AUDIO_FIXTURE = path.join(FIXTURES, "audio.m4a");
const LIVE_DIR = "/home/vd/.local/share/com.divine.music";
const LIVE_FILES = ["library.db", "auth.json"];

const YT_PLAYLIST_ID = "youtube:PLDIoUOhQQPlWm_njQtKkNIk5RYSGgzomm";
const YT_PLAYLIST_TITLE = "Songs 2027 - Music Playlist - My Mix - Mix Songs 2027";
const YT_OWNER = "Chillax";
const AUDIO_PLAYLIST_ID = "spotify:pl-audio-qa";
const YT_TRACK_COUNT = 150;
const FIRST_TRACK_ID = "youtube:video:qavid000001";
const YT_PLAYLIST_URL = "https://youtube.com/playlist?list=PLDIoUOhQQPlWm_njQtKkNIk5RYSGgzomm&si=abc123";
const LUMA_THRESHOLD = 10;
const FRAME_DIFF_THRESHOLD = 0.5;
const MEDIA_ADVANCE_MIN = 0.5;

const args = process.argv.slice(2);
let outArg = "apps/web/qa-3-1/out";
let onlyViewport = "";
let onlyScenario = "";
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--out" && args[i + 1]) outArg = args[++i];
  else if (args[i] === "--only" && args[i + 1]) onlyViewport = args[++i];
  else if (args[i] === "--scenario" && args[i + 1]) onlyScenario = args[++i];
}
const OUT_ROOT = path.resolve(process.cwd(), outArg);

const VIEWPORTS = [
  {
    name: "mobile",
    width: 390,
    height: 844,
    dpr: 2,
    mobile: true,
    ua: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
  },
  {
    name: "desktop",
    width: 1280,
    height: 800,
    dpr: 1,
    mobile: false,
    ua: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  },
];

// ---------------------------------------------------------------------------
// Art fixtures (10 distinct JPEGs) — generated once into apps/web/qa-3-1/art
// ---------------------------------------------------------------------------
const ART_COLORS = [
  ["#c94b4b", "#4b134f"],
  ["#2b5876", "#4e4376"],
  ["#f7971e", "#ffd200"],
  ["#11998e", "#38ef7d"],
  ["#8e2de2", "#4a00e0"],
  ["#ee0979", "#ff6a00"],
  ["#00c6ff", "#0072ff"],
  ["#f953c6", "#b91d73"],
  ["#43cea2", "#185a9d"],
  ["#eb3349", "#f45c43"],
];

function ensureArt() {
  fs.mkdirSync(ART_DIR, { recursive: true });
  for (let i = 0; i < 10; i++) {
    const file = path.join(ART_DIR, `art-${String(i + 1).padStart(2, "0")}.jpg`);
    if (fs.existsSync(file) && fs.statSync(file).size > 500) continue;
    const [c1, c2] = ART_COLORS[i];
    try {
      execFileSync(
        "convert",
        [
          "-size",
          "300x300",
          `gradient:${c1}-${c2}`,
          "-gravity",
          "center",
          "-fill",
          "rgba(255,255,255,0.85)",
          "-pointsize",
          "54",
          "-annotate",
          "+0+0",
          `QA ${i + 1}`,
          "-quality",
          "82",
          file,
        ],
        { stdio: "ignore" },
      );
    } catch (err) {
      throw new Error(`failed to generate art ${file}: ${err && err.message}`);
    }
  }
}

// ---------------------------------------------------------------------------
// Mock data builders (origin-dependent thumbnails)
// ---------------------------------------------------------------------------
function buildMockData(origin) {
  const ytTracks = Array.from({ length: YT_TRACK_COUNT }, (_, i) => {
    const n = i + 1;
    const vid = `qavid${String(n).padStart(6, "0")}`;
    return {
      id: `youtube:video:${vid}`,
      title: `Song ${n}`,
      artist: `Artist ${n}`,
      album: `Album ${(i % 7) + 1}`,
      duration_ms: i === 0 ? 20000 : 200000 + (i % 5) * 1000,
      thumbnail: `${origin}/art/art-${String((i % 10) + 1).padStart(2, "0")}.jpg`,
      color: null,
      source: "youtube",
      stream_url: null,
    };
  });
  const audioTracks = Array.from({ length: 5 }, (_, i) => ({
    id: `spotify:audioqa:${i + 1}`,
    title: `Audio Track ${i + 1}`,
    artist: `Audio Artist ${i + 1}`,
    album: "Audio QA Album",
    duration_ms: 20000,
    thumbnail: `${origin}/art/art-${String(((i + 3) % 10) + 1).padStart(2, "0")}.jpg`,
    color: null,
    source: "spotify",
    stream_url: null,
  }));
  const youtubePlaylist = {
    id: YT_PLAYLIST_ID,
    name: YT_PLAYLIST_TITLE,
    description: "QA YouTube playlist",
    thumbnail: `${origin}/art/art-01.jpg`,
    track_count: YT_TRACK_COUNT,
    source: "youtube",
    owner: YT_OWNER,
  };
  const audioPlaylist = {
    id: AUDIO_PLAYLIST_ID,
    name: "Audio QA Playlist",
    description: "Audio regression playlist",
    thumbnail: `${origin}/art/art-04.jpg`,
    track_count: audioTracks.length,
    source: "spotify",
    owner: "vd",
  };
  const settings = {
    theme: "fluid",
    theme_mode: "dark",
    color_palette: "divine",
    app_font: "default",
    player_theme: "default",
    material_dark: false,
    material_accent: "crimson",
    pop_theme: "classic",
    pop_follow_system: false,
    pop_line: "short",
    pop_shadow: "short",
    pop_shadow_color: "ink",
    pop_pattern: "plain",
    dock_mode: "liquid_glass",
    dock_merged: false,
    reduce_dynamic_blur: false,
    disable_blend_effects: false,
    liquid_glass: false,
    glass_low_quality: false,
    glass_performance: false,
    glass_quick: false,
    progressive_blur: false,
    full_bleed_artwork: false,
    reduced_motion: false,
    show_lyrics: true,
    show_mini_player: true,
    compact_mode: false,
    crossfade: 0,
    gapless: true,
    replaygain: false,
    normalization: false,
    sync_favorites: true,
    spotify_client_id: "",
    youtube_music_cookies: "",
    auto_sync: false,
    default_volume: 100,
    lyrics_blur: true,
    keep_screen_on: false,
    show_lyrics_buttons: true,
    show_lyrics_progress: true,
    lyrics_source_order: [],
    lyrics_offsets: {},
    lyrics_offset_ms: 0,
    lastfm_enabled: false,
    listenbrainz_enabled: false,
    resonance_enabled: false,
    discord_rpc_enabled: false,
    onboarding_done: true,
    lyrics_word_by_word: true,
    download_quality: "High (320kbps)",
    offline_display: "badges",
    synced_lyrics: true,
    auto_download: false,
    import_playlists: true,
    bg_blur: "medium",
    last_sync: null,
    bit_perfect_mode: "off",
    prefer_usb_dac: false,
    output_pcm_mode: "float_32",
    dac_volume: 100,
    usb_allow_fixed_volume: false,
    convert_for_limited_dac: false,
    sample_rate_policy: "native",
    dsd_enabled: true,
    output_device: "",
    loudness_off_on_speaker: false,
  };
  const authStatus = {
    google_connected: false,
    spotify_connected: true,
    apple_music_connected: false,
    youtube_account_name: null,
    youtube_account_email: null,
    youtube_account_channel_handle: null,
    youtube_account_thumbnail: null,
    spotify_account_name: "vd",
    spotify_account_thumbnail: null,
    apple_music_account_name: null,
  };
  return {
    origin,
    youtubePlaylistId: YT_PLAYLIST_ID,
    audioPlaylistId: AUDIO_PLAYLIST_ID,
    firstTrackId: FIRST_TRACK_ID,
    youtubePlaylist,
    audioPlaylist,
    youtubeTracks: ytTracks,
    audioTracks,
    settings,
    authStatus,
  };
}

// ---------------------------------------------------------------------------
// Mock-Tauri init script (runs before app scripts on every new document)
// NOTE: no template literals or backticks inside the script body.
// ---------------------------------------------------------------------------
const INIT_TEMPLATE = String.raw`(() => {
  const DATA = /*__DATA__*/ null;
  const PERSIST_KEY = "__qa31_mock_state_v1";

  const Q = {
    q: function (sel, root) { return (root || document).querySelector(sel); },
    qa: function (sel, root) { return Array.from((root || document).querySelectorAll(sel)); },
    vis: function (el) {
      if (!el) return false;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return false;
      const s = getComputedStyle(el);
      if (s.visibility === "hidden" || s.display === "none" || Number(s.opacity) <= 0.01) return false;
      return r.bottom > 0 && r.right > 0 && r.top < window.innerHeight + 40 && r.left < window.innerWidth + 40;
    },
    text: function (el) { return ((el && el.textContent) || "").replace(/\s+/g, " ").trim(); },
    sleep: function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); },
    waitFor: async function (fn, timeout, label) {
      const start = performance.now();
      let lastErr = "";
      while (performance.now() - start < (timeout || 10000)) {
        try {
          const v = await fn();
          if (v) return v;
        } catch (e) { lastErr = String(e && e.message ? e.message : e); }
        await Q.sleep(100);
      }
      throw new Error("timeout waiting for " + (label || "condition") + (lastErr ? " (" + lastErr + ")" : ""));
    },
    setInput: function (el, value) {
      const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const desc = Object.getOwnPropertyDescriptor(proto, "value");
      desc.set.call(el, value);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    },
    clickEl: function (el) {
      if (!el) return false;
      try { el.scrollIntoView({ block: "center", inline: "center" }); } catch (e) {}
      el.click();
      return true;
    },
  };
  window.__QA = Q;

  // Capture audio elements created with new Audio() by player.ts (detached element).
  try {
    const OrigAudio = window.Audio;
    window.__audios = [];
    function QA31Audio() {
      const a = new OrigAudio(...arguments);
      window.__audios.push(a);
      return a;
    }
    QA31Audio.prototype = OrigAudio.prototype;
    window.Audio = QA31Audio;
  } catch (e) {}

  // Seed localStorage (safe on every document; never clears existing data).
  try {
    localStorage.setItem("divine.guest", "1");
    localStorage.setItem("divine.preferences.v1", JSON.stringify({ player: { showLyricsByDefault: true, wordByWordLyrics: true, showTools: true } }));
    if (!localStorage.getItem("divine:lyrics-prefs:v1")) localStorage.setItem("divine:lyrics-prefs:v1", "{}");
    const firstId = DATA.firstTrackId;
    const cacheKey = "divine:lyrics-cache:v4:" + firstId + "::best";
    if (!localStorage.getItem(cacheKey)) {
      const lyrics = {
        synced: true,
        provider: "lrclib",
        lines: [
          { t: 0.4, end: 1.8, text: "Opening line" },
          {
            t: 2.2,
            end: 7.4,
            text: "Now, now, cow, now, now",
            words: [
              { text: "Now,", t: 2.2, end: 2.9 },
              { text: "now,", t: 3.0, end: 3.7 },
              { text: "cow,", t: 3.8, end: 4.5 },
              { text: "now,", t: 4.6, end: 5.3 },
              { text: "now", t: 5.4, end: 6.1 },
            ],
          },
          { t: 8.0, end: 12.0, text: "Next line after the comma line" },
          { t: 12.5, end: 16.0, text: "Final lyric line" },
        ],
      };
      localStorage.setItem(cacheKey, JSON.stringify(lyrics));
    }
  } catch (e) {}

  const state = {
    imported: {},
    downloads: {},
    importCalls: [],
    playCalls: [],
    prefetchCalls: [],
    pageCalls: [],
    queueCalls: [],
    resumeCalls: [],
    seekCalls: [],
    idleEvents: [],
    fetchLyricsCalls: [],
    invokeLog: [],
    unknown: [],
  };
  try {
    const prev = JSON.parse(sessionStorage.getItem(PERSIST_KEY) || "{}");
    if (prev && typeof prev === "object") {
      state.imported = prev.imported || {};
      state.downloads = prev.downloads || {};
    }
  } catch (e) {}

  function persist() {
    try {
      sessionStorage.setItem(PERSIST_KEY, JSON.stringify({ imported: state.imported, downloads: state.downloads }));
    } catch (e) {}
  }

  let settingsObj = JSON.parse(JSON.stringify(DATA.settings));

  // Tauri event/plugin plumbing
  let cbSeq = 0;
  const callbacks = new Map();
  const eventListeners = {};
  let eventSeq = 0;
  function emitEvent(event, payload) {
    const arr = (eventListeners[event] || []).slice();
    for (const l of arr) {
      const cb = callbacks.get(l.handler);
      if (!cb) continue;
      try { cb({ event: event, id: l.id, payload: payload }); } catch (e) {}
    }
  }
  window.__emit = emitEvent;

  function logInvoke(cmd, args) {
    try {
      if (state.invokeLog.length < 900) {
        state.invokeLog.push({ cmd: cmd, ts: Date.now(), keys: args && typeof args === "object" ? Object.keys(args) : [] });
      }
    } catch (e) {}
  }

  function trackList(pid) {
    if (pid === DATA.youtubePlaylistId) return DATA.youtubeTracks;
    if (pid === DATA.audioPlaylistId) return DATA.audioTracks;
    return [];
  }
  function playlistFor(pid) {
    if (pid === DATA.youtubePlaylistId) return DATA.youtubePlaylist;
    if (pid === DATA.audioPlaylistId) return DATA.audioPlaylist;
    return null;
  }
  function allPlaylists() {
    const list = [];
    if (state.imported[DATA.youtubePlaylistId]) list.push(DATA.youtubePlaylist);
    list.push(DATA.audioPlaylist);
    return list;
  }
  function downloadEntries() {
    return Object.keys(state.downloads).map(function (k) { return state.downloads[k]; });
  }
  function resolveStreamUrl(payload) {
    const tid = payload.track_id || payload.id || "";
    const dl = state.downloads[tid];
    if (dl && dl.status === "completed" && dl.file_name) {
      return DATA.origin + "/offline/" + encodeURIComponent(dl.file_name);
    }
    if (payload.source === "youtube" || String(tid).indexOf("youtube:") === 0) {
      return DATA.origin + "/media/video.mp4";
    }
    return DATA.origin + "/media/audio.m4a";
  }

  let nativeSim = false;
  let nativeBasePos = 0;
  let nativeLastPlayedAt = 0;
  let nativeStallArmed = false;
  let lastPlayback = { state: "paused", track: null, volume: 100, position_ms: 0 };

  function simPos() {
    if (!nativeSim) return Number(lastPlayback.position_ms) || 0;
    if (lastPlayback.state === "playing") {
      return nativeBasePos + Math.max(0, Date.now() - nativeLastPlayedAt);
    }
    return nativeBasePos;
  }
  function playbackSnapshot() {
    const snap = Object.assign({}, lastPlayback);
    if (nativeSim) snap.position_ms = simPos();
    return JSON.parse(JSON.stringify(snap));
  }

  async function invoke(cmd, args) {
    logInvoke(cmd, args);
    if (cmd === "plugin:event|listen") {
      const a = args || {};
      const ev = a.event;
      const handler = a.handler;
      const id = ++eventSeq;
      eventListeners[ev] = eventListeners[ev] || [];
      eventListeners[ev].push({ id: id, handler: handler });
      return id;
    }
    if (cmd === "plugin:event|unlisten") {
      const a = args || {};
      const ev = a.event;
      const id = a.eventId;
      const arr = eventListeners[ev] || [];
      eventListeners[ev] = arr.filter(function (l) { return l.id !== id; });
      return null;
    }
    switch (cmd) {
      case "get_settings":
        return JSON.parse(JSON.stringify(settingsObj));
      case "set_setting": {
        const key = args && args.payload ? args.payload.key : null;
        const value = args && args.payload ? args.payload.value : undefined;
        if (key) settingsObj[key] = value;
        return JSON.parse(JSON.stringify(settingsObj));
      }
      case "reset_settings":
        settingsObj = JSON.parse(JSON.stringify(DATA.settings));
        return JSON.parse(JSON.stringify(settingsObj));
      case "get_auth_status":
        return DATA.authStatus;
      case "get_library":
        return [];
      case "get_playlists":
        return allPlaylists();
      case "browse":
        return [];
      case "get_playlist_details":
        return playlistFor(args && (args.playlistId || args.playlist_id));
      case "get_playlist_tracks": {
        const pid = args && (args.playlistId || args.playlist_id);
        return trackList(pid);
      }
      case "get_playlist_tracks_page": {
        const a = args || {};
        const pid = a.playlistId || a.playlist_id;
        const all = trackList(pid);
        const offset = Math.max(0, Number(a.offset) || 0);
        const limit = Math.max(1, Number(a.limit) || 100);
        const slice = all.slice(offset, offset + limit);
        state.pageCalls.push({ playlistId: pid, offset: offset, limit: limit, ts: Date.now() });
        if (state.pageCalls.length > 40) state.pageCalls.shift();
        return {
          playlist: playlistFor(pid),
          tracks: slice,
          has_more: offset + slice.length < all.length,
          loaded: offset + slice.length,
          total: all.length,
        };
      }
      case "import_playlist": {
        const a = args || {};
        const pid = a.playlistId || a.playlist_id || "";
        state.importCalls.push({ playlistId: pid, ts: Date.now() });
        if (pid === DATA.youtubePlaylistId) {
          state.imported[pid] = true;
          persist();
          return DATA.youtubePlaylist;
        }
        throw new Error("unknown playlist to import: " + pid);
      }
      case "update_playlist_details": {
        const pid = args && (args.playlistId || args.playlist_id);
        return playlistFor(pid);
      }
      case "proxy_image_url":
        return (args && args.url) || null;
      case "play_track": {
        const payload = (args && args.payload) || {};
        const tid = payload.track_id || payload.id || "";
        const url = resolveStreamUrl(payload);
        const track = {
          id: tid,
          title: payload.title || "",
          artist: payload.artist || "",
          album: payload.album || "",
          duration_ms: payload.duration_ms || 0,
          thumbnail: payload.thumbnail || null,
          color: payload.color || null,
          source: payload.source || (String(tid).indexOf("youtube:") === 0 ? "youtube" : "spotify"),
          stream_url: url,
        };
        lastPlayback = { state: "playing", track: track, volume: 100, position_ms: 0 };
        if (nativeSim) {
          nativeBasePos = 0;
          nativeLastPlayedAt = Date.now();
          nativeStallArmed = false;
          lastPlayback.native = true;
        }
        state.playCalls.push({ track_id: tid, source: track.source, url: url, ts: Date.now() });
        if (state.playCalls.length > 40) state.playCalls.shift();
        emitEvent("playback-state-changed", playbackSnapshot());
        return playbackSnapshot();
      }
      case "prefetch_track_stream": {
        const payload = (args && args.payload) || {};
        const url = resolveStreamUrl(payload);
        state.prefetchCalls.push({ track_id: payload.track_id || payload.id || "", url: url, ts: Date.now() });
        if (state.prefetchCalls.length > 40) state.prefetchCalls.shift();
        return url;
      }
      case "get_playback_state":
        return playbackSnapshot();
      case "pause_track": {
        let wasPlaying = false;
        if (nativeSim) {
          wasPlaying = lastPlayback.state === "playing";
          nativeBasePos = simPos();
        }
        lastPlayback = Object.assign({}, lastPlayback, { state: "paused" });
        if (nativeSim && wasPlaying && lastPlayback.track) nativeStallArmed = true;
        return playbackSnapshot();
      }
      case "resume_track": {
        const rec = { ts: Date.now(), stalled: false };
        if (nativeSim && nativeStallArmed) {
          nativeStallArmed = false;
          lastPlayback = Object.assign({}, lastPlayback, { state: "paused" });
          rec.stalled = true;
          state.resumeCalls.push(rec);
          if (state.resumeCalls.length > 40) state.resumeCalls.shift();
          return playbackSnapshot();
        }
        lastPlayback = Object.assign({}, lastPlayback, { state: "playing" });
        if (nativeSim) nativeLastPlayedAt = Date.now();
        state.resumeCalls.push(rec);
        if (state.resumeCalls.length > 40) state.resumeCalls.shift();
        return playbackSnapshot();
      }
      case "stop_track":
        lastPlayback = { state: "stopped", track: null, volume: 100, position_ms: 0 };
        nativeBasePos = 0;
        nativeLastPlayedAt = 0;
        nativeStallArmed = false;
        return playbackSnapshot();
      case "seek": {
        const ms = Number(args && (args.ms != null ? args.ms : args.position_ms)) || 0;
        lastPlayback = Object.assign({}, lastPlayback, { position_ms: ms });
        if (nativeSim) nativeBasePos = ms;
        state.seekCalls.push({ ms: ms, ts: Date.now() });
        if (state.seekCalls.length > 40) state.seekCalls.shift();
        return playbackSnapshot();
      }
      case "set_volume": {
        const vol = Number(args && (args.volume != null ? args.volume : args.level));
        if (Number.isFinite(vol)) lastPlayback = Object.assign({}, lastPlayback, { volume: vol });
        return playbackSnapshot();
      }
      case "record_listen":
      case "update_listen":
      case "set_liked":
      case "clear_cache":
        return null;
      case "get_downloads":
        return downloadEntries();
      case "get_download_queue":
        return [];
      case "queue_downloads": {
        const payload = (args && args.payload) || args || {};
        const tracks = Array.isArray(payload.tracks) ? payload.tracks : [];
        const quality = payload.quality || settingsObj.download_quality || "High (320kbps)";
        const includeMusicVideos = payload.include_music_videos === true;
        const ids = tracks.map(function (t) { return t && (t.id || t.track_id); }).filter(Boolean);
        state.queueCalls.push({
          argKeys: args && typeof args === "object" ? Object.keys(args) : [],
          payloadKeys: payload && typeof payload === "object" ? Object.keys(payload) : [],
          include_music_videos: includeMusicVideos,
          tracks: tracks.map(function (t) { return { id: t && (t.id || t.track_id), source: t && t.source }; }),
          quality: quality,
          ids: ids,
          ts: Date.now(),
        });
        if (state.queueCalls.length > 20) state.queueCalls.shift();
        (async function () {
          for (const t of tracks) {
            const tid = t && (t.id || t.track_id);
            if (!tid) continue;
            const isYoutube = (t && t.source === "youtube") || String(tid).indexOf("youtube:") === 0;
            const wantsVideo = isYoutube && includeMusicVideos;
            const existing = state.downloads[tid];
            if (existing && (existing.status === "queued" || existing.status === "downloading" || existing.status === "paused")) continue;
            if (existing && existing.status === "completed" && !(wantsVideo && existing.has_video !== true)) continue;
            try {
              state.downloads[tid] = {
                track_id: tid,
                title: t.title || "",
                artist: t.artist || "",
                album: t.album || "",
                duration_ms: t.duration_ms || 0,
                thumbnail: t.thumbnail || null,
                source: (t && t.source) || (isYoutube ? "youtube" : "spotify"),
                quality: quality,
                has_video: wantsVideo,
                file_name: "",
                downloaded: 0,
                total: 0,
                status: "queued",
                error: null,
                created_at: Math.floor(Date.now() / 1000),
              };
              persist();
              emitEvent("downloads-changed", downloadEntries());
              emitEvent("download-progress", { track_id: tid, status: "downloading", downloaded: 0, total: 0, error: null });
              const baseName = String(t.title || tid).replace(/[^A-Za-z0-9 ._-]+/g, "_").trim() || "track";
              const fileName = baseName + (wantsVideo ? ".mp4" : ".m4a");
              const resp = await fetch("/__download", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ file_name: fileName, track_id: tid, title: t.title || "" }),
              });
              const info = await resp.json();
              const size = info && info.size ? info.size : 0;
              const fname = info && info.file_name ? info.file_name : fileName;
              const entry = {
                track_id: tid,
                title: t.title || "",
                artist: t.artist || "",
                album: t.album || "",
                duration_ms: t.duration_ms || 0,
                thumbnail: t.thumbnail || null,
                source: (t && t.source) || (isYoutube ? "youtube" : "spotify"),
                quality: quality,
                has_video: wantsVideo,
                file_name: fname,
                downloaded: size,
                total: size,
                status: "completed",
                error: null,
                created_at: Math.floor(Date.now() / 1000),
              };
              state.downloads[tid] = entry;
              persist();
              emitEvent("download-progress", { track_id: tid, status: "completed", downloaded: size, total: size, error: null });
              emitEvent("downloads-changed", downloadEntries());
            } catch (err) {
              emitEvent("download-progress", { track_id: tid, status: "failed", downloaded: 0, total: 0, error: String(err && err.message ? err.message : err) });
              emitEvent("downloads-changed", downloadEntries());
            }
          }
        })();
        return ids;
      }
      case "remove_download": {
        const tid = args && (args.trackId || args.track_id);
        if (tid && state.downloads[tid]) {
          delete state.downloads[tid];
          persist();
          emitEvent("downloads-changed", downloadEntries());
        }
        return null;
      }
      case "cancel_download":
      case "pause_download":
      case "resume_download":
      case "export_downloads":
      case "list_export_files":
      case "open_folder":
        return null;
      case "get_storage_info": {
        const entries = downloadEntries();
        let bytes = 0;
        for (const e of entries) bytes += Number(e.downloaded) || 0;
        return { bytes: 0, track_count: 0, download_bytes: bytes, download_count: entries.length };
      }
      case "get_sync_state":
        return { status: "idle", last_sync: null, spotify_tracks: DATA.audioTracks.length, spotify_playlists: 1, apple_music_tracks: 0, youtube_tracks: 0 };
      case "get_liked_tracks":
        return [];
      case "get_recent_tracks":
        return [];
      case "get_artists":
        return [];
      case "get_albums":
        return [];
      case "get_listening_stats":
        return {};
      case "get_day_plays":
        return [];
      case "get_lyrics_providers":
        return [];
      case "fetch_lyrics":
      case "fetch_lyrics_provider":
      case "fetch_lyrics_configured":
        state.fetchLyricsCalls.push({ cmd: cmd, ts: Date.now() });
        return null;
      case "fetch_lyrics_options":
        state.fetchLyricsCalls.push({ cmd: cmd, ts: Date.now() });
        return [];
      case "get_effective_proxy":
        return null;
      case "get_source_registry":
        return [];
      case "get_output_devices":
        return [];
      case "get_audio_pipeline":
        return {};
      case "get_monochrome_session_status":
        return { has_session: false, expires: 0, valid: false, needs_refresh: false };
      case "get_scrobble_outbox":
        return [];
      case "log_frontend":
      case "logout":
      case "sync_providers":
        return null;
      default:
        state.unknown.push(cmd);
        return null;
    }
  }

  window.__TAURI_INTERNALS__ = {
    invoke: invoke,
    transformCallback: function (fn, once) {
      const id = ++cbSeq;
      callbacks.set(id, fn);
      return id;
    },
    unregisterCallback: function (id) { callbacks.delete(id); },
    convertFileSrc: function (p) { return p; },
    metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main" } },
  };
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: function () {} };
  window.qaSetNativeSim = function (v) {
    nativeSim = !!v;
    if (!nativeSim) {
      nativeBasePos = 0;
      nativeLastPlayedAt = 0;
      nativeStallArmed = false;
      if (lastPlayback && lastPlayback.track) {
        lastPlayback = JSON.parse(JSON.stringify(lastPlayback));
        delete lastPlayback.native;
      }
    }
    return nativeSim;
  };
  window.__qaSimulateIdle = function (ms) {
    const rec = { simulated: true, simulatedIdleMs: Number(ms) || 0, path: "rustNative stalled resume retry", ts: Date.now() };
    state.idleEvents.push(rec);
    if (state.idleEvents.length > 20) state.idleEvents.shift();
    return rec;
  };
  window.__mockState = state;
  window.__unknown = state.unknown;
  window.__mockInfo = function () {
    return {
      imported: state.imported,
      downloads: state.downloads,
      importCalls: state.importCalls,
      playCalls: state.playCalls,
      prefetchCalls: state.prefetchCalls,
      pageCalls: state.pageCalls,
      queueCalls: state.queueCalls,
      resumeCalls: state.resumeCalls,
      seekCalls: state.seekCalls,
      idleEvents: state.idleEvents,
      nativeSim: nativeSim,
      fetchLyricsCalls: state.fetchLyricsCalls,
      invokeLog: state.invokeLog,
      unknown: state.unknown,
      settings: settingsObj,
    };
  };
})();`;

function buildInitScript(data) {
  return INIT_TEMPLATE.replace("/*__DATA__*/ null", JSON.stringify(data));
}

// ---------------------------------------------------------------------------
// HTTP server (app + media + offline + art + /__download)
// ---------------------------------------------------------------------------
let currentReqLog = [];
let activeOutDir = "";
let activeViewportName = "";
let serverUrl = "";
let serverPort = 0;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".ico": "image/x-icon",
  ".mp4": "video/mp4",
  ".m4a": "audio/mp4",
  ".mp3": "audio/mpeg",
  ".wasm": "application/wasm",
};

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
  "Access-Control-Allow-Headers": "Range, Content-Type",
  "Access-Control-Expose-Headers": "Content-Range, Content-Length, Accept-Ranges",
};

function logReq(req, pathname, status, extra) {
  currentReqLog.push({
    ts: Date.now(),
    viewport: activeViewportName,
    method: req.method,
    path: pathname,
    range: req.headers.range || null,
    status,
    ...(extra || {}),
  });
}

function serveMedia(req, res, pathname, file, contentType) {
  const headers = { ...CORS, "Accept-Ranges": "bytes", "Content-Type": contentType, "Cache-Control": "no-store" };
  if (!fs.existsSync(file)) {
    logReq(req, pathname, 404);
    res.writeHead(404, { ...CORS, "Content-Type": "text/plain" });
    res.end("not found");
    return;
  }
  const stat = fs.statSync(file);
  const range = req.headers.range;
  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(String(range).trim());
    let start;
    let end;
    if (m && m[1] === "" && m[2] !== "") {
      const suffix = parseInt(m[2], 10);
      start = Math.max(0, stat.size - suffix);
      end = stat.size - 1;
    } else {
      start = m && m[1] !== "" ? parseInt(m[1], 10) : 0;
      end = m && m[2] !== "" ? parseInt(m[2], 10) : stat.size - 1;
    }
    if (!Number.isFinite(start) || start < 0) start = 0;
    if (!Number.isFinite(end) || end >= stat.size) end = stat.size - 1;
    if (!Number.isFinite(start) || start > end) {
      logReq(req, pathname, 416, { range });
      res.writeHead(416, { ...headers, "Content-Range": `bytes */${stat.size}` });
      res.end();
      return;
    }
    logReq(req, pathname, 206, { range });
    res.writeHead(206, {
      ...headers,
      "Content-Range": `bytes ${start}-${end}/${stat.size}`,
      "Content-Length": end - start + 1,
    });
    if (req.method === "HEAD") {
      res.end();
      return;
    }
    const stream = fs.createReadStream(file, { start, end });
    stream.on("error", () => {
      try {
        res.destroy();
      } catch {
        /* already closed */
      }
    });
    res.on("close", () => stream.destroy());
    stream.pipe(res);
    return;
  }
  logReq(req, pathname, 200);
  res.writeHead(200, { ...headers, "Content-Length": stat.size });
  if (req.method === "HEAD") {
    res.end();
    return;
  }
  const stream = fs.createReadStream(file);
  stream.on("error", () => {
    try {
      res.destroy();
    } catch {
      /* already closed */
    }
  });
  res.on("close", () => stream.destroy());
  stream.pipe(res);
}

function serveStatic(req, res, pathname) {
  let rel = pathname.replace(/^\/+/, "");
  if (rel === "") rel = "index.html";
  const safe = path.normalize(rel).replace(/^(\.\.[/\\])+/, "");
  let file = path.join(BUILD, safe);
  if (!file.startsWith(BUILD) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    file = path.join(BUILD, "index.html");
  }
  const ext = path.extname(file).toLowerCase();
  const type = MIME[ext] || "application/octet-stream";
  const data = fs.readFileSync(file);
  logReq(req, pathname, 200);
  res.writeHead(200, {
    "Content-Type": type,
    "Content-Length": data.length,
    "Cache-Control": "no-store",
  });
  if (req.method === "HEAD") res.end();
  else res.end(data);
}

function startServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      let pathname;
      try {
        pathname = decodeURIComponent(new URL(req.url || "/", "http://127.0.0.1").pathname);
      } catch {
        pathname = "/";
      }
      try {
        if (req.method === "OPTIONS") {
          logReq(req, pathname, 204);
          res.writeHead(204, { ...CORS, "Access-Control-Max-Age": "600" });
          res.end();
          return;
        }
        if (pathname === "/__download") {
          if (req.method !== "POST") {
            logReq(req, pathname, 405);
            res.writeHead(405, { "Content-Type": "text/plain" });
            res.end("method not allowed");
            return;
          }
          let body = "";
          req.on("data", (chunk) => {
            body += chunk.toString();
            if (body.length > 100000) req.destroy();
          });
          req.on("end", () => {
            try {
              const payload = JSON.parse(body || "{}");
              let fileName = path.basename(String(payload.file_name || "download.mp4"));
              fileName = fileName.replace(/[^\w.\- ()]+/g, "_").replace(/\s+/g, " ").trim() || "download.mp4";
              if (!/\.(mp4|m4a|webm|mp3)$/i.test(fileName)) fileName += ".mp4";
              const destDir = path.join(activeOutDir, "offline");
              fs.mkdirSync(destDir, { recursive: true });
              const dest = path.join(destDir, fileName);
              fs.copyFileSync(/\.(mp4|webm)$/i.test(fileName) ? VIDEO_FIXTURE : AUDIO_FIXTURE, dest);
              const size = fs.statSync(dest).size;
              logReq(req, pathname, 200, { file_name: fileName, size, track_id: payload.track_id || null });
              res.writeHead(200, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ ok: true, file_name: fileName, size, dest }));
            } catch (err) {
              logReq(req, pathname, 500);
              res.writeHead(500, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ ok: false, error: String(err && err.message ? err.message : err) }));
            }
          });
          return;
        }
        if (pathname.startsWith("/media/")) {
          const name = path.basename(pathname);
          let file = "";
          if (name === "video.mp4") file = VIDEO_FIXTURE;
          else if (name === "audio.m4a") file = AUDIO_FIXTURE;
          serveMedia(req, res, pathname, file, name.endsWith(".m4a") ? "audio/mp4" : "video/mp4");
          return;
        }
        if (pathname.startsWith("/offline/")) {
          const name = path.basename(pathname);
          const file = path.join(activeOutDir, "offline", name);
          serveMedia(req, res, pathname, file, name.endsWith(".m4a") || name.endsWith(".mp3") ? "audio/mp4" : "video/mp4");
          return;
        }
        if (pathname.startsWith("/art/")) {
          const name = path.basename(pathname);
          const file = path.join(ART_DIR, name);
          if (!fs.existsSync(file)) {
            logReq(req, pathname, 404);
            res.writeHead(404, { ...CORS, "Content-Type": "text/plain" });
            res.end("not found");
            return;
          }
          const data = fs.readFileSync(file);
          logReq(req, pathname, 200);
          res.writeHead(200, {
            ...CORS,
            "Content-Type": "image/jpeg",
            "Content-Length": data.length,
            "Cache-Control": "no-store",
          });
          if (req.method === "HEAD") res.end();
          else res.end(data);
          return;
        }
        if (req.method !== "GET" && req.method !== "HEAD") {
          logReq(req, pathname, 405);
          res.writeHead(405, { "Content-Type": "text/plain" });
          res.end("method not allowed");
          return;
        }
        serveStatic(req, res, pathname);
      } catch (err) {
        try {
          logReq(req, pathname, 500);
          res.writeHead(500, { "Content-Type": "text/plain" });
          res.end("server error: " + String(err && err.message ? err.message : err));
        } catch {
          /* connection already gone */
        }
      }
    });
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      serverPort = addr.port;
      serverUrl = `http://127.0.0.1:${serverPort}`;
      resolve(server);
    });
  });
}

// ---------------------------------------------------------------------------
// Live-data checksum guard (must never be created or mutated)
// ---------------------------------------------------------------------------
function snapshotLive() {
  const out = {};
  for (const f of LIVE_FILES) {
    const p = path.join(LIVE_DIR, f);
    if (!fs.existsSync(p)) {
      out[f] = { present: false, sha256: null, size: null, error: "absent" };
    } else {
      try {
        const buf = fs.readFileSync(p);
        out[f] = {
          present: true,
          sha256: crypto.createHash("sha256").update(buf).digest("hex"),
          size: buf.length,
        };
      } catch (err) {
        out[f] = { present: false, sha256: null, size: null, error: String((err && err.message) || err) };
      }
    }
  }
  return out;
}

function compareLive(before, after) {
  const problems = [];
  for (const f of LIVE_FILES) {
    const b = before && before[f];
    const a = after && after[f];
    const beforeOk = !!(b && b.present === true && typeof b.sha256 === "string" && b.sha256);
    const afterOk = !!(a && a.present === true && typeof a.sha256 === "string" && a.sha256);
    if (!beforeOk) {
      const reason = b && b.error ? b.error : b && b.present === true ? "missing sha256" : "absent";
      problems.push(`${f}: missing or unreadable before (${reason})`);
    }
    if (!afterOk) {
      const reason = a && a.error ? a.error : a && a.present === true ? "missing sha256" : "absent";
      problems.push(`${f}: missing or unreadable after (${reason})`);
    }
    if (beforeOk && afterOk && b.sha256 !== a.sha256) {
      problems.push(`${f}: sha256 mismatch before=${b.sha256} after=${a.sha256}`);
    }
  }
  return { unchanged: problems.length === 0, error: problems.length ? problems.join("; ") : null };
}

// ---------------------------------------------------------------------------
// Node helpers for scenario JS snippets
// ---------------------------------------------------------------------------
function gridDiff(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length || !a.length) return 0;
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
  return sum / a.length;
}

function pick(n, obj) {
  const out = {};
  for (const k of n) if (obj && k in obj) out[k] = obj[k];
  return out;
}

const PLAY_ROW_HELPER = String.raw`
  function qaPlayRow() {
    var rows = Q.qa("button.pl-row").filter(Q.vis.bind(Q));
    if (rows.length) return rows[0];
    rows = Q.qa(".land-row-main").filter(Q.vis.bind(Q));
    if (rows.length) return rows[0];
    rows = Q.qa(".land-row button").filter(Q.vis.bind(Q));
    return rows.length ? rows[0] : null;
  }
  function qaTap(el) {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    const x = Math.round(r.left + r.width / 2);
    const y = Math.round(r.top + r.height / 2);
    const base = { bubbles: true, cancelable: true, composed: true, pointerId: 1, pointerType: "mouse", isPrimary: true, button: 0, clientX: x, clientY: y };
    try { el.dispatchEvent(new PointerEvent("pointerdown", Object.assign({}, base, { buttons: 1 }))); } catch (e) {}
    try { el.dispatchEvent(new PointerEvent("pointerup", Object.assign({}, base, { buttons: 0 }))); } catch (e) {}
    try { el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, composed: true, button: 0, clientX: x, clientY: y })); } catch (e) {}
    return true;
  }
  async function qaEnsurePlayer() {
    let openMethod = "auto";
    let opened = location.pathname === "/player";
    for (let i = 0; i < 35 && !opened; i++) {
      const mini = Q.qa('[aria-label*="Open player"]').find(Q.vis.bind(Q));
      if (mini) {
        qaTap(mini);
        openMethod = "mini";
        await Q.sleep(400);
      }
      opened = location.pathname === "/player";
      if (!opened) await Q.sleep(150);
    }
    if (!opened) throw new Error("player did not open; route=" + location.pathname + " mini=" + Q.qa('[aria-label*="Open player"]').length);
    await Q.waitFor(function () { return Q.q(".player-view") && Q.vis(Q.q(".player-view")); }, 12000, "player view visible");
    return openMethod;
  }
`;

// ---------------------------------------------------------------------------
// Scenario definitions
// ---------------------------------------------------------------------------
async function scenarioImport(ctx) {
  const { page, obs } = ctx;
  obs("1-import", "start", {});
  const res = await page.evaluate(`(async () => {
    const Q = window.__QA;
    const sleep = Q.sleep;
    await Q.waitFor(function () { return Q.q(".new-row") || Q.q(".entry-chip") || Q.q(".entry-row") || Q.q(".library-view"); }, 30000, "library view");
    await sleep(600);
    const bootInfo = {
      route: location.pathname,
      boot: !!Q.q(".app-boot"),
      newRow: !!Q.q(".new-row"),
      entriesBefore: Q.qa(".entry-row, .entry-chip").length,
      title: document.title,
    };
    const trigger = Q.q("button.new-row") || Q.qa("button").find(function (b) { return Q.vis(b) && /add playlist|new playlist/i.test((b.getAttribute("aria-label") || "") + " " + Q.text(b)); });
    if (!trigger) throw new Error("no add-playlist trigger; buttons=" + Q.qa("button").map(function (b) { return (b.getAttribute("aria-label") || Q.text(b)).slice(0, 28); }).slice(0, 24).join("|"));
    trigger.click();
    const dialog = await Q.waitFor(function () { return Q.qa('div.sheet[role="dialog"], [role="dialog"]').find(function (d) { return Q.vis(d); }); }, 8000, "add playlist dialog");
    await sleep(300);
    const tabsInfo = Q.qa('button, [role="tab"], [role="radio"]', dialog).map(function (e) { return { label: (e.getAttribute("aria-label") || Q.text(e)).trim(), role: e.getAttribute("role"), vis: Q.vis(e) }; });
    let tab = Q.qa('[role="radio"]', dialog).find(function (e) { return (e.getAttribute("aria-label") || Q.text(e)).trim() === "YouTube"; })
      || Q.qa('button[role="tab"]', dialog).find(function (e) { return Q.text(e) === "YouTube"; })
      || Q.qa('[role="tab"]', dialog).find(function (e) { return (e.getAttribute("aria-label") || Q.text(e)).indexOf("YouTube") >= 0; })
      || Q.qa('[role="radio"]', dialog).find(function (e) { return (e.getAttribute("aria-label") || Q.text(e)).indexOf("YouTube") >= 0; });
    if (!tab) throw new Error("no YouTube tab; candidates=" + JSON.stringify(tabsInfo.slice(0, 18)));
    tab.click();
    await sleep(300);
    const input = await Q.waitFor(function () { return Q.q('input[aria-label="YouTube playlist or video link"]', dialog) || Q.q('input[placeholder*="youtube"]', dialog) || Q.q("input.sheet-input", dialog) || Q.q('input[type="url"]', dialog) || Q.q('input[type="text"]', dialog); }, 8000, "youtube url input");
    const url = ${JSON.stringify(YT_PLAYLIST_URL)};
    Q.setInput(input, url);
    await sleep(250);
    const inputVal = input.value;
    const submit = dialog.querySelector('button[type="submit"].primary-action') || dialog.querySelector('button[type="submit"]');
    if (!submit) throw new Error("no submit button in dialog");
    submit.click();
    const submittedAt = Date.now();
    await Q.waitFor(function () {
      const err = document.querySelector(".import-error");
      if (err && Q.vis(err) && Q.text(err)) throw new Error("import error: " + Q.text(err));
      return location.pathname.indexOf("/playlist/") === 0;
    }, 30000, "playlist route after import");
    const route = location.pathname;
    const importMs = Date.now() - submittedAt;
    await Q.waitFor(function () { return Q.q("h1.pl-title") || Q.q(".pl-title"); }, 20000, "playlist title");
    await sleep(1200);
    await Q.waitFor(function () {
      const imgs = Q.qa(".playlist-view .pl-art img, .playlist-view .land-row img, .playlist-view img").filter(Q.vis.bind(Q));
      if (!imgs.length) return false;
      return imgs.some(function (i) { return i.complete && i.naturalWidth > 0; });
    }, 12000, "visible playlist cover art").catch(function () { return null; });
    await sleep(600);
    const view = Q.q(".playlist-view") || document.body;
    const title = Q.text(Q.q("h1.pl-title"));
    const meta = Q.text(Q.q("p.pl-meta"));
    const viewText = Q.text(view);
    const rows = Q.qa("button.pl-row").length + Q.qa(".land-row").length;
    const rowArts = Q.qa(".playlist-view .pl-art img, .playlist-view .land-row img").filter(Q.vis.bind(Q));
    const loadedVisible = rowArts.filter(function (i) { return i.complete && i.naturalWidth > 0; }).length;
    const brokenVisible = rowArts.filter(function (i) { return i.complete && i.naturalWidth === 0; }).length;
    const firstRows = Q.qa("button.pl-row, .land-row").filter(Q.vis.bind(Q)).slice(0, 3).map(function (r) { return Q.text(r).slice(0, 90); });
    const mock = window.__mockState || {};
    return {
      bootInfo: bootInfo,
      route: route,
      decodedRoute: decodeURIComponent(route),
      title: title,
      meta: meta,
      hasOwner: viewText.indexOf(${JSON.stringify(YT_OWNER)}) >= 0,
      hasYoutubeLabel: /YouTube/i.test(viewText),
      rows: rows,
      visibleRowArts: rowArts.length,
      loadedVisibleRowArts: loadedVisible,
      brokenVisibleRowArts: brokenVisible,
      firstRows: firstRows,
      importMs: importMs,
      inputVal: inputVal,
      tabsInfo: tabsInfo.slice(0, 14),
      importCalls: (mock.importCalls || []).slice(),
      importedKeys: Object.keys(mock.imported || {}),
    };
  })()`);
  const evidence = ["01-import-playlist.png"];
  await page.screenshot(path.join(ctx.outDir, "01-import-playlist.png"));
  obs("1-import", "result", res);
  const pass =
    res.decodedRoute === `/playlist/${YT_PLAYLIST_ID}` &&
    typeof res.title === "string" &&
    res.title.indexOf("Songs 2027") >= 0 &&
    res.hasOwner === true &&
    res.hasYoutubeLabel === true &&
    res.rows >= 100 &&
    res.loadedVisibleRowArts >= 1 &&
    res.brokenVisibleRowArts === 0 &&
    Array.isArray(res.importCalls) &&
    res.importCalls.some((c) => c.playlistId === YT_PLAYLIST_ID);
  return {
    id: "1-import",
    name: "YouTube playlist import via UI",
    pass,
    metrics: {
      route: res.decodedRoute,
      title: res.title,
      meta: res.meta,
      hasOwner: res.hasOwner,
      hasYoutubeLabel: res.hasYoutubeLabel,
      rows: res.rows,
      visibleRowArts: res.visibleRowArts,
      loadedVisibleRowArts: res.loadedVisibleRowArts,
      brokenVisibleRowArts: res.brokenVisibleRowArts,
      firstRows: res.firstRows,
      importMs: res.importMs,
      importCalls: res.importCalls,
      tabsInfo: res.tabsInfo,
      bootInfo: res.bootInfo,
    },
    evidence,
  };
}

const SAMPLE_VIDEO_EXPR = `(function () {
  const v = document.querySelector(".video-stage video") || document.querySelector(".player-view video") || document.querySelector("video");
  if (!v) return { error: "no video element" };
  const w = 64, h = 36;
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  try { ctx.drawImage(v, 0, 0, w, h); } catch (e) { return { error: "drawImage failed: " + String(e) }; }
  const d = ctx.getImageData(0, 0, w, h).data;
  const grid = [];
  let sum = 0; let sumSq = 0;
  for (let i = 0; i < d.length; i += 4) {
    const y = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
    grid.push(Math.round(y));
    sum += y; sumSq += y * y;
  }
  const n = grid.length;
  const mean = sum / n;
  return {
    t: Math.round(v.currentTime * 1000) / 1000,
    paused: v.paused,
    readyState: v.readyState,
    videoWidth: v.videoWidth,
    videoHeight: v.videoHeight,
    inStage: !!document.querySelector(".video-stage video"),
    src: (v.currentSrc || v.src || "").slice(0, 220),
    meanLuma: Math.round(mean * 100) / 100,
    lumaStd: Math.round(Math.sqrt(Math.max(0, sumSq / n - mean * mean)) * 100) / 100,
    grid: grid,
  };
})()`;

async function scenarioVideoPlayback(ctx) {
  const { page, obs, origin } = ctx;
  obs("2-video-playback", "start", {});
  await page.setBlockedURLs([]);
  const plUrl = `${origin}/playlist/${encodeURIComponent(YT_PLAYLIST_ID)}`;
  await page.navigate(plUrl, { settle: 900 });
  const res = await page.evaluate(`(async () => {
    const Q = window.__QA;
    const sleep = Q.sleep;
    ${PLAY_ROW_HELPER}
    await Q.waitFor(function () { return Q.q("button.pl-row") || Q.q(".land-row") || Q.q(".land-row-main"); }, 20000, "playlist rows");
    await sleep(600);
    const rows = Q.qa("button.pl-row").filter(Q.vis.bind(Q));
    const row = rows[0] || qaPlayRow();
    if (!row) throw new Error("no visible playable row");
    const rowLabel = row.getAttribute("aria-label") || Q.text(row).slice(0, 90);
    const downloads = (window.__mockState || {}).downloads || {};
    const completedVideoIds = Object.keys(downloads).filter(function (k) {
      const e = downloads[k];
      return e && e.status === "completed" && /\\.(mp4|webm)$/i.test(String(e.file_name || ""));
    });
    row.click();
    await sleep(600);
    const openMethod = await qaEnsurePlayer();
    function qaFindAudio() {
      const list = window.__audios || [];
      for (let i = list.length - 1; i >= 0; i--) {
        const a = list[i];
        if (a && (a.currentSrc || a.src)) return a;
      }
      return list.length ? list[list.length - 1] : null;
    }
    let au = null;
    const t0 = Date.now();
    while (Date.now() - t0 < 15000) {
      au = qaFindAudio();
      if (au && au.error) throw new Error("audio error " + au.error.code + " " + (au.error.message || ""));
      if (au && au.readyState >= 2 && (au.currentSrc || au.src)) break;
      await sleep(200);
    }
    if (!au) throw new Error("no captured audio element; audios=" + (window.__audios || []).length);
    const tA = au.currentTime;
    const src = au.currentSrc || au.src;
    await sleep(1700);
    const au2 = qaFindAudio();
    const tB = au2 ? au2.currentTime : -1;
    const cell = Q.q(".pill-cell.video-cell");
    const stage = Q.q(".video-stage");
    const stageVideo = Q.q(".video-stage video");
    const lastPlay = ((window.__mockState || {}).playCalls || []).slice(-1)[0] || null;
    return {
      rowLabel: rowLabel,
      openMethod: openMethod,
      route: location.pathname,
      downloadsBefore: Object.keys(downloads).length,
      completedVideoIds: completedVideoIds,
      src: src,
      tA: tA,
      tB: tB,
      advance: tB - tA,
      paused: au2 ? au2.paused : null,
      readyState: au2 ? au2.readyState : -1,
      videoCellPresent: !!cell,
      videoCellPressed: cell ? cell.getAttribute("aria-pressed") : null,
      videoCellRect: cell ? (function () { const r = cell.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; })() : null,
      videoStagePresent: !!stage,
      stageVideoPresent: !!stageVideo,
      videosInDom: Q.qa("video").length,
      audiosCaptured: (window.__audios || []).length,
      lastPlay: lastPlay,
    };
  })()`);
  await page.screenshot(path.join(ctx.outDir, "02-gated-audio.png"));
  const metrics = {
    ...res,
    thresholds: { advance: MEDIA_ADVANCE_MIN },
  };
  obs("2-video-playback", "result", metrics);
  const pass =
    res.downloadsBefore === 0 &&
    res.completedVideoIds.length === 0 &&
    typeof res.src === "string" &&
    res.src.indexOf("/media/video.mp4") >= 0 &&
    res.src.indexOf("/offline/") < 0 &&
    res.advance >= MEDIA_ADVANCE_MIN &&
    res.paused === false &&
    res.readyState >= 2 &&
    res.videoCellPresent === true &&
    res.videoCellPressed === "false" &&
    res.videoStagePresent === false &&
    res.stageVideoPresent === false &&
    res.videosInDom === 0 &&
    res.audiosCaptured >= 1 &&
    !!res.lastPlay &&
    res.lastPlay.source === "youtube" &&
    typeof res.lastPlay.url === "string" &&
    res.lastPlay.url.indexOf("/media/video.mp4") >= 0;
  return {
    id: "2-video-playback",
    name: "YouTube track without downloaded video plays audio-only (video gated off)",
    pass,
    metrics,
    evidence: ["02-gated-audio.png"],
  };
}

async function scenarioOffline(ctx) {
  const { page, obs, origin, outDir } = ctx;
  obs("3-offline-download-play", "start", {});
  await page.setBlockedURLs([]);
  const dlUrl = `${origin}/downloads/${encodeURIComponent(YT_PLAYLIST_ID)}`;
  await page.navigate(dlUrl, { settle: 900 });
  const dlRes = await page.evaluate(`(async () => {
    const Q = window.__QA;
    const sleep = Q.sleep;
    ${PLAY_ROW_HELPER}
    await Q.waitFor(function () { return Q.q(".downloads-page") || Q.q(".dl-row") || Q.q(".dl-state"); }, 20000, "downloads page");
    await Q.waitFor(function () { return Q.qa(".dl-row").length >= 100; }, 25000, "download rows");
    await sleep(900);
    const rows = Q.qa(".dl-row");
    const firstRow = rows[0];
    if (!firstRow) throw new Error("no dl-row");
    const title = Q.text(firstRow.querySelector(".dl-track-title")) || Q.text(firstRow).slice(0, 80);
    const btns = Q.qa("button, [role=button], [aria-label]", firstRow).map(function (b) { return { label: b.getAttribute("aria-label") || Q.text(b).slice(0, 30), tag: b.tagName, cls: String(b.className).slice(0, 60), vis: Q.vis(b) }; });
    const btn = firstRow.querySelector('button[aria-label^="Download"]')
      || firstRow.querySelector('[aria-label^="Download"]')
      || firstRow.querySelector(".dl-glass-row-primary")
      || firstRow.querySelector("button.dl-row-btn.primary")
      || Q.qa("button, [role=button]", firstRow).find(function (b) { return Q.vis(b) && ((b.getAttribute("aria-label") || "").indexOf("Download") >= 0 || /download/i.test(Q.text(b))); });
    if (!btn) throw new Error("no per-row download button; candidates=" + JSON.stringify(btns));
    const label = btn.getAttribute("aria-label") || Q.text(btn) || btn.className;
    const before = Object.keys(window.__mockState.downloads || {}).length;
    const clicks = [];
    const clickRec = function (ev) {
      const t = ev.target;
      clicks.push({ type: ev.type, tag: t && t.tagName, aria: t && t.getAttribute ? t.getAttribute("aria-label") : null, trusted: ev.isTrusted });
    };
    document.addEventListener("pointerdown", clickRec, true);
    document.addEventListener("pointerup", clickRec, true);
    document.addEventListener("click", clickRec, true);
    const btnInfo = {
      tag: btn.tagName,
      disabled: btn.disabled === true || btn.getAttribute("disabled") !== null,
      ariaDisabled: btn.getAttribute("aria-disabled"),
      pointerEvents: getComputedStyle(btn).pointerEvents,
      rect: (function () { const r = btn.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; })(),
      connected: btn.isConnected,
    };
    const switchRow = Q.qa(".dl-switch-row").find(function (r) { return /include music videos/i.test(Q.text(r)); });
    const switchEl = switchRow ? switchRow.querySelector('button[role="switch"]') : Q.q('.dl-switch-row button[role="switch"]');
    const switchBefore = switchEl ? switchEl.getAttribute("aria-checked") : null;
    let switchAfter = switchBefore;
    if (switchEl) {
      qaTap(switchEl);
      const sw0 = Date.now();
      while (Date.now() - sw0 < 3000 && switchEl.getAttribute("aria-checked") !== "true") await sleep(100);
      switchAfter = switchEl.getAttribute("aria-checked");
    }
    qaTap(btn);
    const t0 = Date.now();
    let doneEntry = null;
    let queueSeenAt = null;
    while (Date.now() - t0 < 30000) {
      const m = window.__mockState || {};
      if (queueSeenAt == null && (m.queueCalls || []).length > 0) queueSeenAt = Date.now() - t0;
      const keys = Object.keys(m.downloads || {});
      doneEntry = keys.map(function (k) { return m.downloads[k]; }).find(function (e) { return e && e.status === "completed"; });
      const offlineRow = Q.qa(".dl-row").find(function (r) { return r.classList.contains("is-offline"); });
      if (doneEntry && offlineRow) break;
      if (queueSeenAt != null && Date.now() - t0 > 8000) break;
      await sleep(200);
    }
    document.removeEventListener("pointerdown", clickRec, true);
    document.removeEventListener("pointerup", clickRec, true);
    document.removeEventListener("click", clickRec, true);
    const mock = window.__mockState || {};
    return {
      title: title,
      rowCount: Q.qa(".dl-row").length,
      buttonLabel: label,
      candidates: btns.slice(0, 14),
      downloadsBefore: before,
      doneEntry: doneEntry,
      downloads: JSON.parse(JSON.stringify(mock.downloads || {})),
      queueCalls: JSON.parse(JSON.stringify(mock.queueCalls || [])),
      queueSeenAt: queueSeenAt,
      clicks: clicks,
      btnInfo: btnInfo,
      switchFound: !!switchEl,
      switchBefore: switchBefore,
      switchAfter: switchAfter,
      errorText: Q.text(Q.q(".dl-error") || Q.q("[role=alert]") || Q.q(".dl-state")).slice(0, 200),
      waitMs: Date.now() - t0,
      offlineRowCount: Q.qa(".dl-row.is-offline").length,
      storageInfo: await window.__TAURI_INTERNALS__.invoke("get_storage_info", {}),
    };
  })()`);
  await page.screenshot(path.join(outDir, "03-downloads-offline.png"));
  const entries = dlRes.downloads || {};
  const entryKeys = Object.keys(entries);
  const doneEntry = dlRes.doneEntry || entries[entryKeys[0]] || null;
  if (!doneEntry) throw new Error("download did not complete: " + JSON.stringify({ dlRes: pick(["rowCount", "buttonLabel", "waitMs", "offlineRowCount", "queueCalls", "clicks", "btnInfo", "errorText", "queueSeenAt"], dlRes) }));
  const offlineFileName = doneEntry.file_name;
  const offlinePath = path.join(outDir, "offline", offlineFileName);
  // wait for file on disk
  let fileStat = null;
  for (let i = 0; i < 40; i++) {
    if (fs.existsSync(offlinePath)) {
      fileStat = fs.statSync(offlinePath);
      if (fileStat.size > 500000) break;
    }
    await sleep(150);
  }
  if (!fileStat) throw new Error("offline file not found on disk: " + offlinePath);

  // Block the remote mock media path; offline playback must use /offline/ only.
  const mediaBeforeBlock = currentReqLog.filter((r) => r.path.startsWith("/media/")).length;
  await page.setBlockedURLs([
    `*://127.0.0.1:${ctx.port}/media/*`,
    `*://localhost:${ctx.port}/media/*`,
  ]);

  const plUrl = `${origin}/playlist/${encodeURIComponent(YT_PLAYLIST_ID)}`;
  await page.navigate(plUrl, { settle: 900 });
  const playRes = await page.evaluate(`(async () => {
    const Q = window.__QA;
    const sleep = Q.sleep;
    ${PLAY_ROW_HELPER}
    await Q.waitFor(function () { return Q.q("button.pl-row") || Q.q(".land-row") || Q.q(".land-row-main"); }, 20000, "playlist rows");
    await sleep(600);
    const row = qaPlayRow();
    if (!row) throw new Error("no playable row");
    row.click();
    await sleep(500);
    const openMethod = await qaEnsurePlayer();
    let videoCellClicked = false;
    let videoCellPressedBefore = null;
    let videoCellPressedAfter = null;
    const vc = Q.q(".pill-cell.video-cell");
    if (vc) videoCellPressedBefore = vc.getAttribute("aria-pressed");
    if (!Q.q(".video-stage video")) {
      if (vc) {
        qaTap(vc);
        videoCellClicked = true;
      }
      const tv = Date.now();
      while (Date.now() - tv < 6000 && !Q.q(".video-stage video")) await sleep(150);
    }
    const vcAfter = Q.q(".pill-cell.video-cell");
    if (vcAfter) videoCellPressedAfter = vcAfter.getAttribute("aria-pressed");
    let v = null;
    const t0 = Date.now();
    while (Date.now() - t0 < 20000) {
      v = Q.q(".video-stage video") || Q.q(".player-view video") || Q.q("video");
      if (v && v.error) throw new Error("offline video error " + v.error.code + " " + (v.error.message || ""));
      if (v && v.readyState >= 2 && (v.currentSrc || v.src)) break;
      await sleep(200);
    }
    if (!v) throw new Error("no video element for offline playback");
    const tA = v.currentTime;
    const srcA = v.currentSrc || v.src;
    await sleep(1700);
    const v2 = Q.q(".video-stage video") || Q.q(".player-view video") || Q.q("video");
    const tB = v2 ? v2.currentTime : -1;
    return {
      openMethod: openMethod,
      videoCellClicked: videoCellClicked,
      videoCellPressedBefore: videoCellPressedBefore,
      videoCellPressedAfter: videoCellPressedAfter,
      inStage: !!Q.q(".video-stage video"),
      tA: tA,
      tB: tB,
      advance: tB - tA,
      src: srcA,
      srcNow: v2 ? (v2.currentSrc || v2.src) : "",
      readyState: v2 ? v2.readyState : -1,
      paused: v2 ? v2.paused : null,
      videoWidth: v2 ? v2.videoWidth : 0,
      videoHeight: v2 ? v2.videoHeight : 0,
      error: v2 && v2.error ? { code: v2.error.code, message: v2.error.message } : null,
      downloadKeys: Object.keys((window.__mockState || {}).downloads || {}),
      playCalls: JSON.parse(JSON.stringify(((window.__mockState || {}).playCalls || []).slice(-2))),
    };
  })()`);
  await page.screenshot(path.join(outDir, "03-offline-play.png"));
  const mediaAfter = currentReqLog.filter((r) => r.path.startsWith("/media/")).length;
  const offlineRequests = currentReqLog.filter((r) => r.path.startsWith("/offline/"));
  const offline206 = offlineRequests.filter((r) => r.status === 206 && r.range);
  const metrics = {
    download: {
      title: dlRes.title,
      rowCount: dlRes.rowCount,
      buttonLabel: dlRes.buttonLabel,
      waitMs: dlRes.waitMs,
      offlineRowCount: dlRes.offlineRowCount,
      entry: doneEntry,
      offlineFile: offlinePath,
      offlineFileSize: fileStat.size,
      storageInfo: dlRes.storageInfo,
      switchFound: dlRes.switchFound,
      switchBefore: dlRes.switchBefore,
      switchAfter: dlRes.switchAfter,
      queueIncludeFlags: (dlRes.queueCalls || []).map(function (q) { return q.include_music_videos; }),
    },
    playback: {
      openMethod: playRes.openMethod,
      videoCellClicked: playRes.videoCellClicked,
      videoCellPressedBefore: playRes.videoCellPressedBefore,
      videoCellPressedAfter: playRes.videoCellPressedAfter,
      inStage: playRes.inStage,
      tA: playRes.tA,
      tB: playRes.tB,
      advance: Math.round(playRes.advance * 1000) / 1000,
      src: playRes.src,
      srcNow: playRes.srcNow,
      readyState: playRes.readyState,
      paused: playRes.paused,
      videoWidth: playRes.videoWidth,
      videoHeight: playRes.videoHeight,
      error: playRes.error,
      playCalls: playRes.playCalls,
    },
    server: {
      mediaRequestsBeforeBlock: mediaBeforeBlock,
      mediaRequestsAfterBlock: mediaAfter,
      mediaRequestsDeltaAfterBlock: mediaAfter - mediaBeforeBlock,
      offlineRequestsTotal: offlineRequests.length,
      offline206Count: offline206.length,
      offline206Sample: offline206.slice(0, 4),
    },
  };
  obs("3-offline-download-play", "result", metrics);
  const pass =
    offlineFileName.endsWith(".mp4") &&
    fileStat.size > 100000 &&
    doneEntry.status === "completed" &&
    dlRes.switchFound === true &&
    dlRes.switchBefore === "false" &&
    dlRes.switchAfter === "true" &&
    (dlRes.queueCalls || []).length > 0 &&
    (dlRes.queueCalls || []).every((q) => q.include_music_videos === true) &&
    dlRes.offlineRowCount >= 1 &&
    typeof playRes.src === "string" &&
    playRes.src.indexOf("/offline/") >= 0 &&
    playRes.src.indexOf("/media/") < 0 &&
    playRes.advance >= MEDIA_ADVANCE_MIN &&
    playRes.readyState >= 2 &&
    playRes.videoWidth > 0 &&
    !playRes.error &&
    playRes.inStage === true &&
    playRes.videoCellPressedAfter === "true" &&
    offline206.length >= 1 &&
    mediaAfter - mediaBeforeBlock === 0;
  await page.setBlockedURLs([]);
  return {
    id: "3-offline-download-play",
    name: "Video download + offline playback through local /offline stream proxy",
    pass,
    metrics,
    evidence: ["03-downloads-offline.png", "03-offline-play.png"],
  };
}

async function scenarioLazyArt(ctx) {
  const { page, obs, origin, outDir } = ctx;
  obs("4-downloads-lazy-art", "start", {});
  await page.setBlockedURLs([]);
  const artBeforeDl = currentReqLog.filter((r) => r.path.startsWith("/art/")).length;
  const dlUrl = `${origin}/downloads/${encodeURIComponent(YT_PLAYLIST_ID)}`;
  await page.navigate(dlUrl, { settle: 900 });
  const dm = await page.evaluate(`(async () => {
    const Q = window.__QA;
    const sleep = Q.sleep;
    await Q.waitFor(function () { return Q.q(".downloads-page") && Q.qa(".dl-row").length > 0; }, 25000, "downloads page");
    await Q.waitFor(function () { return Q.qa(".dl-row").length >= 100; }, 25000, "all download rows");
    await sleep(1800);
    const rows = Q.qa(".dl-row");
    const imgs = Q.qa(".dl-row .dl-art img, .dl-row img");
    const inView = imgs.filter(function (i) {
      const r = i.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < window.innerHeight && r.right > 0 && r.left < window.innerWidth;
    });
    let tries = 0;
    while (inView.some(function (i) { return !(i.complete && i.naturalWidth > 0); }) && tries < 30) { await sleep(150); tries++; }
    return {
      route: location.pathname,
      title: Q.text(Q.q("h1.dl-title")),
      subtitle: Q.text(Q.q("p.dl-subtitle")),
      rows: rows.length,
      imgs: imgs.length,
      lazyImgs: imgs.filter(function (i) { return i.getAttribute("loading") === "lazy"; }).length,
      eagerImgs: imgs.filter(function (i) { return i.getAttribute("loading") !== "lazy"; }).length,
      loadedAll: imgs.filter(function (i) { return i.complete && i.naturalWidth > 0; }).length,
      inView: inView.length,
      inViewLoaded: inView.filter(function (i) { return i.complete && i.naturalWidth > 0; }).length,
      sampleSrcs: imgs.slice(0, 3).map(function (i) { return i.getAttribute("src"); }),
    };
  })()`);
  const artDuringDl = currentReqLog.filter((r) => r.path.startsWith("/art/")).length - artBeforeDl;
  await page.screenshot(path.join(outDir, "04-downloads.png"));

  const artBeforeLib = currentReqLog.filter((r) => r.path.startsWith("/art/")).length;
  await page.navigate(`${origin}/library`, { settle: 900 });
  const lib = await page.evaluate(`(async () => {
    const Q = window.__QA;
    const sleep = Q.sleep;
    await Q.waitFor(function () { return Q.q(".entry-row, .entry-chip") || Q.q("span.cover-box img") || Q.q(".new-row"); }, 25000, "library entries");
    await sleep(900);
    const covers = Q.qa("span.cover-box img, .entry-row img, .entry-chip img");
    const visCovers = covers.filter(function (i) {
      const r = i.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < window.innerHeight;
    });
    let tries = 0;
    while (visCovers.some(function (i) { return !(i.complete && i.naturalWidth > 0); }) && tries < 30) { await sleep(150); tries++; }
    return {
      route: location.pathname,
      entries: Q.qa(".entry-row, .entry-chip").length,
      covers: covers.length,
      lazyCovers: covers.filter(function (i) { return i.getAttribute("loading") === "lazy"; }).length,
      visibleCovers: visCovers.length,
      visibleCoversLoaded: visCovers.filter(function (i) { return i.complete && i.naturalWidth > 0; }).length,
      coverInfo: visCovers.slice(0, 5).map(function (i) { return { src: i.getAttribute("src"), nw: i.naturalWidth, complete: i.complete }; }),
      playlistIds: Q.qa("[data-playlist-id]").map(function (e) { return e.getAttribute("data-playlist-id"); }),
    };
  })()`);
  const artDuringLib = currentReqLog.filter((r) => r.path.startsWith("/art/")).length - artBeforeLib;
  await page.screenshot(path.join(outDir, "04-library.png"));
  const metrics = {
    downloads: { ...dm, artRequestsDuringDownloads: artDuringDl },
    library: { ...lib, artRequestsDuringLibrary: artDuringLib },
    thresholds: { maxArtRequestsFractionOfRows: 0.5 },
  };
  obs("4-downloads-lazy-art", "result", metrics);
  const pass =
    dm.rows >= 100 &&
    dm.imgs >= 100 &&
    dm.eagerImgs <= 16 &&
    dm.lazyImgs >= dm.rows - 16 &&
    artDuringDl < dm.rows / 2 &&
    dm.loadedAll < dm.rows &&
    dm.inView > 0 &&
    dm.inViewLoaded === dm.inView &&
    lib.visibleCovers > 0 &&
    lib.visibleCoversLoaded === lib.visibleCovers &&
    lib.entries >= 2;
  return {
    id: "4-downloads-lazy-art",
    name: "Download manager lazy-loads row art; library covers show art",
    pass,
    metrics,
    evidence: ["04-downloads.png", "04-library.png"],
  };
}

const LYRICS_SAMPLE_EXPR = String.raw`(function () {
  const audios = window.__audios || [];
  let audioEl = null;
  for (let i = audios.length - 1; i >= 0; i--) {
    const a = audios[i];
    if (a && (a.currentSrc || a.src)) { audioEl = a; break; }
  }
  const v = document.querySelector(".video-stage video") || document.querySelector(".player-view video") || document.querySelector("video") || audioEl;
  const rows = Array.from(document.querySelectorAll(".lyric-row-view"));
  const row = rows.find(function (r) {
    const d = r.querySelector('[data-copy="dim"]');
    return ((d ? d.textContent : r.textContent) || "").replace(/\s+/g, " ").indexOf("cow") >= 0;
  });
  const activeRow = document.querySelector(".lyric-row-view.active");
  const out = {
    t: v ? Math.round(v.currentTime * 1000) / 1000 : -1,
    paused: v ? v.paused : null,
    rowsCount: rows.length,
    activeRowIdx: activeRow ? Number(activeRow.getAttribute("data-lyric-row")) : -1,
    rowFound: !!row,
    rowActive: row ? row.classList.contains("active") : false,
    rowSung: row ? row.classList.contains("sung") : false,
    scrollTop: (function () {
      const c = document.querySelector(".lyrics-inline") || document.querySelector(".land-lyrics") || document.querySelector(".lyrics-panel");
      return c ? Math.round(c.scrollTop) : -1;
    })(),
  };
  if (row) {
    const litCopy = row.querySelector('[data-copy="lit"]');
    const dimCopy = row.querySelector('[data-copy="dim"]');
    if (!litCopy || !dimCopy) {
      out.error = "missing copies";
      return out;
    }
    // The sweep is applied to individual word/char elements inside the lit copy
    // (per-word mask when static, per-char mask while a word is growing).
    function elementState(el) {
      const cs = getComputedStyle(el);
      const op = parseFloat(cs.opacity || "1");
      const mask = cs.maskImage || cs.webkitMaskImage || "none";
      const r = el.getBoundingClientRect();
      if (!Number.isFinite(op) || op <= 0.01) return { kind: "none" };
      if (!mask || mask === "none") return { kind: "all" };
      const px = mask.match(/-?[\d.]+px/g) || [];
      const b = px.length ? parseFloat(px[0]) : 0;
      const ow = el.offsetWidth || r.width || 1;
      const sx = r.width > 0 ? r.width / ow : 1;
      return { kind: "cut", cut: r.left + b * sx };
    }
    const litWords = {};
    Array.from(litCopy.querySelectorAll(".word")).forEach(function (el) {
      litWords[Number(el.getAttribute("data-wi"))] = el;
    });
    const dimTokens = Array.from(dimCopy.querySelectorAll(".word, .lspace"));
    const dimLeft = dimCopy.getBoundingClientRect().left;
    let fully = 0;
    let partial = 0;
    let maxWi = -1;
    let cutRel = null;
    let maskKind = "none";
    const perChar = [];
    let text = "";
    for (let ti = 0; ti < dimTokens.length; ti++) {
      const tok = dimTokens[ti];
      const isWord = tok.classList.contains("word");
      const wi = isWord ? Number(tok.getAttribute("data-wi")) : -1;
      const litWord = isWord ? litWords[wi] : null;
      const wordState = litWord ? elementState(litWord) : { kind: "none" };
      const litChars = isWord && litWord ? Array.from(litWord.querySelectorAll(".lchar")) : [];
      const byCi = {};
      litChars.forEach(function (el) { byCi[Number(el.getAttribute("data-ci"))] = el; });
      const walker = document.createTreeWalker(tok, NodeFilter.SHOW_TEXT, null);
      let tn = walker.nextNode();
      let ci = 0;
      while (tn) {
        const txt = tn.nodeValue || "";
        for (let k = 0; k < txt.length; k++) {
          const ch = txt[k];
          const range = document.createRange();
          range.setStart(tn, k);
          range.setEnd(tn, k + 1);
          const rr = range.getBoundingClientRect();
          const left = rr.left;
          const right = rr.width > 0 ? rr.right : rr.left;
          if (ch.trim() !== "") {
            let lit = false;
            let partialLit = false;
            let stateKind = wordState.kind;
            if (litChars.length > 0 && byCi[ci]) {
              const cs = elementState(byCi[ci]);
              stateKind = cs.kind;
              if (cs.kind === "all") lit = true;
              else if (cs.kind === "cut") {
                lit = right <= cs.cut + 0.75;
                partialLit = !lit && left < cs.cut;
              }
            } else if (wordState.kind === "all") {
              lit = true;
            } else if (wordState.kind === "cut") {
              lit = right <= wordState.cut + 0.75;
              partialLit = !lit && left < wordState.cut;
            }
            if (stateKind === "all") maskKind = "all";
            else if (stateKind === "cut" && maskKind !== "all") maskKind = "cut";
            if (stateKind === "cut" && cutRel == null && wordState.kind === "cut") {
              cutRel = Math.round((wordState.cut - dimLeft) * 10) / 10;
            }
            text += ch;
            perChar.push(lit ? 1 : 0);
            if (lit) {
              fully++;
              if (wi > maxWi) maxWi = wi;
            } else if (partialLit) {
              partial++;
            }
          }
          ci += 1;
        }
        tn = walker.nextNode();
      }
    }
    out.charTexts = text;
    out.totalChars = perChar.length;
    out.fullyLit = fully;
    out.partialLit = partial;
    out.maxWi = maxWi;
    out.perChar = perChar;
    out.maskKind = maskKind;
    out.cutRel = cutRel;
    const glowChars = Array.from(row.querySelectorAll('[data-copy="glow"] .lchar'));
    let glowFully = 0;
    for (let j = 0; j < glowChars.length; j++) {
      if (parseFloat(getComputedStyle(glowChars[j]).opacity || "0") >= 0.9) glowFully++;
    }
    out.glowFully = glowFully;
  }
  return out;
})()`;

async function scenarioLyrics(ctx) {
  const { page, obs, origin, outDir } = ctx;
  obs("5-lyrics-punctuation", "start", {});
  await page.setBlockedURLs([]);
  const plUrl = `${origin}/playlist/${encodeURIComponent(YT_PLAYLIST_ID)}`;
  await page.navigate(plUrl, { settle: 900 });
  const pre = await page.evaluate(`(async () => {
    const Q = window.__QA;
    const sleep = Q.sleep;
    ${PLAY_ROW_HELPER}
    await Q.waitFor(function () { return Q.q("button.pl-row") || Q.q(".land-row") || Q.q(".land-row-main"); }, 20000, "playlist rows");
    await sleep(600);
    const row = qaPlayRow();
    if (!row) throw new Error("no playable row");
    row.click();
    await sleep(500);
    const openMethod = await qaEnsurePlayer();
    await Q.waitFor(function () {
      const audios = (window.__audios || []).filter(function (a) { return a && (a.currentSrc || a.src) && a.readyState >= 2; });
      return !!Q.q(".video-stage video") || audios.length > 0;
    }, 15000, "media element");
    await Q.waitFor(function () { return Q.qa(".lyric-row-view").length >= 2; }, 15000, "lyric rows");
    await sleep(300);
    const rows = Q.qa(".lyric-row-view").map(function (r) {
      const d = r.querySelector('[data-copy="dim"]');
      return { idx: r.getAttribute("data-lyric-row"), text: Q.text(d || r).slice(0, 60), words: r.querySelectorAll('[data-copy="lit"] .word').length, chars: r.querySelectorAll('[data-copy="lit"] .lchar').length };
    });
    let media = Q.q(".video-stage video") || Q.q(".player-view video") || Q.q("video");
    if (!media) {
      const audios = (window.__audios || []).filter(function (a) { return a && (a.currentSrc || a.src); });
      media = audios.length ? audios[audios.length - 1] : null;
    }
    if (media) {
      try { media.currentTime = 1.6; } catch (e) {}
    }
    await sleep(350);
    return {
      openMethod: openMethod,
      lyricsContainer: Q.q(".lyrics-inline") ? "lyrics-inline" : (Q.q(".land-lyrics") ? "land-lyrics" : "other"),
      rows: rows,
      mediaKind: media ? media.tagName : null,
      videoT: media ? media.currentTime : -1,
      videoPaused: media ? media.paused : null,
      cachedKey: !!localStorage.getItem("divine:lyrics-cache:v4:${FIRST_TRACK_ID}::best"),
      fetchLyricsCalls: ((window.__mockState || {}).fetchLyricsCalls || []).slice(),
    };
  })()`);
  const timeline = [];
  const startedAt = Date.now();
  let midShot = false;
  while (Date.now() - startedAt < 10000) {
    const s = await page.evaluate(LYRICS_SAMPLE_EXPR);
    timeline.push(s);
    if (!midShot && s.rowFound && s.fullyLit > 0 && s.t >= 3.9) {
      midShot = true;
      await page.screenshot(path.join(outDir, "05-lyrics-mid.png"));
    }
    if (s.t >= 9.2) break;
    await sleep(110);
  }
  await page.screenshot(path.join(outDir, "05-lyrics-final.png"));
  const found = timeline.filter((s) => s.rowFound);
  if (!found.length) throw new Error("target lyric row not found; timeline0=" + JSON.stringify(timeline[0]));
  const totalChars = found[0].totalChars;
  const charTexts = found[0].charTexts || "";
  const maxFully = Math.max(...found.map((s) => s.fullyLit || 0));
  const maxWi = Math.max(...found.map((s) => s.maxWi || -1));
  const completeSample = found.find((s) => s.fullyLit === totalChars);
  const firstReveal = found.find((s) => (s.fullyLit || 0) > 0);
  // monotonic check during active playback of the line (ignoring after complete)
  const activeSamples = found.filter((s) => s.rowActive || s.rowSung);
  let maxDrop = 0;
  let prevFully = 0;
  for (const s of activeSamples) {
    if (s.fullyLit < prevFully) maxDrop = Math.max(maxDrop, prevFully - s.fullyLit);
    prevFully = Math.max(prevFully, s.fullyLit);
  }
  // per-char first reveal times (video time)
  const firstRevealByChar = [];
  for (let i = 0; i < totalChars; i++) {
    const s = found.find((x) => Array.isArray(x.perChar) && x.perChar[i] >= 1);
    firstRevealByChar.push(s ? s.t : null);
  }
  const commaIdx = [];
  for (let i = 0; i < charTexts.length; i++) if (charTexts[i] === ",") commaIdx.push(i);
  const commas = commaIdx.map((idx) => ({ idx, char: charTexts[idx], revealedAtT: firstRevealByChar[idx] }));
  let maxCharGap = 0;
  for (let i = 1; i < firstRevealByChar.length; i++) {
    const a = firstRevealByChar[i - 1];
    const b = firstRevealByChar[i];
    if (a != null && b != null && b > a) maxCharGap = Math.max(maxCharGap, b - a);
  }
  const activeRowIdxs = Array.from(new Set(timeline.map((s) => s.activeRowIdx).filter((i) => i >= 0))).sort((a, b) => a - b);
  const scrollTops = timeline.map((s) => s.scrollTop).filter((v) => v >= 0);
  const scrollDelta = scrollTops.length ? Math.max(...scrollTops) - Math.min(...scrollTops) : 0;
  const progressDuration = completeSample && firstReveal ? completeSample.t - firstReveal.t : null;
  const wordIndexesSeen = Array.from(new Set(found.map((s) => s.maxWi).filter((w) => w >= 0))).sort((a, b) => a - b);
  const metrics = {
    pre,
    totalChars,
    charTexts,
    maxFully,
    maxWi,
    wordIndexesSeen,
    maxDrop,
    maxCharGap: Math.round(maxCharGap * 1000) / 1000,
    completeAtT: completeSample ? completeSample.t : null,
    firstRevealAtT: firstReveal ? firstReveal.t : null,
    progressDuration: progressDuration != null ? Math.round(progressDuration * 1000) / 1000 : null,
    commas,
    commaContinuity: commas.length > 0 ? commas.every((c) => c.revealedAtT != null && maxCharGap <= 1.5) : false,
    activeRowIdxs,
    scrollDelta,
    sampleCount: timeline.length,
    timeline: timeline.map((s) => ({
      t: s.t,
      activeRowIdx: s.activeRowIdx,
      rowActive: s.rowActive,
      rowSung: s.rowSung,
      fullyLit: s.fullyLit != null ? s.fullyLit : null,
      partialLit: s.partialLit != null ? s.partialLit : null,
      maxWi: s.maxWi != null ? s.maxWi : null,
      maskKind: s.maskKind || null,
      cutRel: s.cutRel != null ? s.cutRel : null,
      glowFully: s.glowFully != null ? s.glowFully : null,
      scrollTop: s.scrollTop,
    })),
  };
  obs("5-lyrics-punctuation", "result", metrics);
  const pass =
    maxFully === totalChars &&
    totalChars > 0 &&
    completeSample != null &&
    maxDrop <= 1 &&
    (commas.length === 0 || commas.every((c) => c.revealedAtT != null)) &&
    maxCharGap <= 1.5 &&
    progressDuration != null &&
    progressDuration > 0.3 &&
    progressDuration <= 6.5 &&
    maxWi >= 4 &&
    (activeRowIdxs.length >= 2 || scrollDelta > 0);
  return {
    id: "5-lyrics-punctuation",
    name: "Lyrics word highlight advances through commas to final word",
    pass,
    metrics,
    evidence: ["05-lyrics-mid.png", "05-lyrics-final.png"],
  };
}

async function scenarioScrollRestore(ctx) {
  const { page, obs, origin, outDir } = ctx;
  obs("6-playlist-scroll-restore", "start", {});
  await page.setBlockedURLs([]);
  const plUrl = `${origin}/playlist/${encodeURIComponent(YT_PLAYLIST_ID)}`;
  await page.navigate(plUrl, { settle: 1000 });
  const res = await page.evaluate(`(async () => {
    const Q = window.__QA;
    const sleep = Q.sleep;
    ${PLAY_ROW_HELPER}
    await Q.waitFor(function () { return (Q.q("h1.pl-title") || Q.q(".pl-title")) && (Q.q("button.pl-row") || Q.q(".land-row")); }, 25000, "playlist ready");
    await sleep(1300);
    function pickScroller() {
      const cands = [Q.q(".pl-right"), Q.q(".pl-left"), Q.q(".pl-portrait"), Q.q(".content") || Q.q("main")];
      for (let i = 0; i < cands.length; i++) {
        const el = cands[i];
        if (el && Q.vis(el) && el.scrollHeight > el.clientHeight + 200) return el;
      }
      return null;
    }
    const diag = [".pl-right", ".pl-left", ".pl-portrait", ".content"].map(function (s) {
      const e = Q.q(s);
      return s + ":" + (e ? (e.scrollHeight + "/" + e.clientHeight + "/vis=" + Q.vis(e) + "/cls=" + String(e.className).slice(0, 30)) : "missing");
    });
    const scroller = pickScroller();
    if (!scroller) throw new Error("no scrollable playlist scroller; diag=" + diag.join(","));
    const scrollerClass = String(scroller.className);
    const maxScroll = scroller.scrollHeight - scroller.clientHeight;
    const target = Math.min(900, maxScroll);
    scroller.scrollTop = target;
    try { scroller.dispatchEvent(new Event("scroll", { bubbles: true })); } catch (e) {}
    // Wait for layout / scroll anchoring to settle before recording the opened offset.
    let lastTop = -1;
    let stableChecks = 0;
    for (let i = 0; i < 40; i++) {
      await sleep(120);
      const topNow = Math.round(scroller.scrollTop);
      if (topNow === lastTop) stableChecks++;
      else { stableChecks = 0; lastTop = topNow; }
      if (stableChecks >= 6) break;
    }
    const sRect = scroller.getBoundingClientRect();
    let rows = Q.qa("button.pl-row").filter(Q.vis.bind(Q));
    if (!rows.length) rows = Q.qa(".land-row-main").filter(Q.vis.bind(Q));
    if (!rows.length) rows = Q.qa(".land-row").filter(Q.vis.bind(Q));
    const visibleRows = rows.filter(function (r) { const rr = r.getBoundingClientRect(); return rr.top >= sRect.top - 5 && rr.bottom <= sRect.bottom + 5; });
    const row = visibleRows.length ? visibleRows[Math.floor(visibleRows.length / 2)] : rows[Math.min(3, rows.length - 1)];
    if (!row) throw new Error("no row to click; bytes=" + rows.length);
    const rowLabel = row.getAttribute("aria-label") || Q.text(row).slice(0, 90);
    const rowIndex = rows.indexOf(row);
    const topBeforeClick = Math.round(scroller.scrollTop);
    const openEvents = [];
    const openStart = performance.now();
    const contentForOpen = Q.q(".content");
    if (contentForOpen) {
      contentForOpen.addEventListener("scroll", function () {
        const act = Q.q(".pl-actions");
        openEvents.push({
          ms: Math.round(performance.now() - openStart),
          top: Math.round(contentForOpen.scrollTop),
          sh: contentForOpen.scrollHeight,
          actH: act ? Math.round(act.getBoundingClientRect().height) : -1,
          route: location.pathname,
          mini: Q.qa('[aria-label*="Open player"]').length,
        });
      }, { passive: true });
    }
    row.click();
    await sleep(900);
    // Opening playback can reflow the page (mini player / lazy art); the app remembers
    // the content scroll offset at the moment the playlist route is left.
    const savedOffset = Math.round(scroller.scrollTop);
    function layoutProbe() {
      const hero = Q.q(".pl-hero");
      const top = Q.q(".pl-top");
      const rows = Q.qa("button.pl-row");
      const content = Q.q(".content");
      const r0 = rows[0];
      const info = Q.q(".pl-info");
      const title = Q.q(".pl-title");
      const desc = Q.q(".pl-desc");
      const actions = Q.q(".pl-actions");
      const cover = Q.q(".pl-cover");
      const metaEl = Q.q(".pl-meta");
      const h = function (el) { return el ? Math.round(el.getBoundingClientRect().height) : -1; };
      return {
        sh: content ? content.scrollHeight : -1,
        top: content ? Math.round(content.scrollTop) : -1,
        heroH: h(hero),
        topH: h(top),
        rows: rows.length,
        row0H: h(r0),
        row0Top: r0 ? Math.round(r0.getBoundingClientRect().top + scroller.scrollTop) : -1,
        viewH: h(Q.q(".playlist-view")),
        infoH: h(info),
        titleH: h(title),
        titleText: title ? Q.text(title).slice(0, 24) : "",
        descH: h(desc),
        actionsH: h(actions),
        coverH: h(cover),
        metaH: h(metaEl),
        pills: Q.qa(".pl-meta .meta-pill").length,
      };
    }
    const probeBeforeOpen = layoutProbe();
    const openMethod = await qaEnsurePlayer();
    await sleep(800);
    const openEventsSnapshot = openEvents.slice();
    const playerRoute = location.pathname;
    const topOnPlayer = Math.round((Q.q(".content") || scroller).scrollTop);
    let closeMethod = "button";
    const closeBtn = Q.qa('button[aria-label="Close player"]').find(Q.vis.bind(Q));
    const closeTrace = [];
    const closeStart = performance.now();
    const scrollEvents = [];
    const scrollSets = [];
    const contentForEvents = Q.q(".content");
    const stDesc = Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop");
    if (contentForEvents && stDesc && stDesc.set && stDesc.get) {
      Object.defineProperty(contentForEvents, "scrollTop", {
        configurable: true,
        get: function () { return stDesc.get.call(this); },
        set: function (v) {
          scrollSets.push({ ms: Math.round(performance.now() - closeStart), v: Math.round(v) });
          stDesc.set.call(this, v);
        },
      });
    }
    if (contentForEvents) {
      contentForEvents.addEventListener("scroll", function () {
        const act = Q.q(".pl-actions");
        scrollEvents.push({
          ms: Math.round(performance.now() - closeStart),
          top: Math.round(contentForEvents.scrollTop),
          sh: contentForEvents.scrollHeight,
          actH: act ? Math.round(act.getBoundingClientRect().height) : -1,
          route: location.pathname,
        });
      }, { passive: true });
    }
    if (closeBtn) closeBtn.click();
    else {
      closeMethod = "escape";
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true }));
    }
    for (let i = 0; i < 90; i++) {
      await sleep(20);
      const scNow = pickScroller();
      const lp = layoutProbe();
      closeTrace.push({
        ms: Math.round(performance.now() - closeStart),
        path: location.pathname,
        top: scNow ? Math.round(scNow.scrollTop) : -1,
        sh: scNow ? scNow.scrollHeight : 0,
        playerVisible: Q.qa(".player-view").some(Q.vis.bind(Q)),
        heroH: lp.heroH,
        topH: lp.topH,
        rows: lp.rows,
        row0H: lp.row0H,
        row0Top: lp.row0Top,
        viewH: lp.viewH,
        infoH: lp.infoH,
        titleH: lp.titleH,
        titleText: lp.titleText,
        descH: lp.descH,
        actionsH: lp.actionsH,
        coverH: lp.coverH,
        metaH: lp.metaH,
        pills: lp.pills,
      });
      if (location.pathname.indexOf("/playlist/") === 0 && !Q.qa(".player-view").some(Q.vis.bind(Q)) && i >= 25) break;
    }
    await Q.waitFor(function () { return location.pathname.indexOf("/playlist/") === 0 && !Q.qa(".player-view").some(Q.vis.bind(Q)); }, 12000, "return to playlist");
    const routeAfterClose = location.pathname;
    const t0 = Date.now();
    let afterScrollTop = -1;
    let scFinal = null;
    const scrollTrace = [];
    while (Date.now() - t0 < 4500) {
      scFinal = pickScroller() || scroller;
      afterScrollTop = Math.round(scFinal.scrollTop);
      scrollTrace.push({ ms: Date.now() - t0, top: afterScrollTop, sh: scFinal.scrollHeight, active: document.activeElement ? document.activeElement.tagName + ":" + (document.activeElement.getAttribute("aria-label") || "") : null });
      if (scrollTrace.length > 45) scrollTrace.shift();
      if (Math.abs(afterScrollTop - savedOffset) <= 120 && Date.now() - t0 > 1500) break;
      await sleep(150);
    }
    await sleep(400);
    scFinal = pickScroller() || scroller;
    afterScrollTop = Math.round(scFinal.scrollTop);
    scrollTrace.push({ ms: "final", top: afterScrollTop, sh: scFinal.scrollHeight, active: document.activeElement ? document.activeElement.tagName + ":" + (document.activeElement.getAttribute("aria-label") || "") : null });
    const activeRow = Q.qa(".active-track").find(Q.vis.bind(Q)) || Q.q(".active-track");
    const overlay = activeRow ? activeRow.querySelector(".pl-art-active") : null;
    const bars = overlay ? Array.from(overlay.querySelectorAll(".eq-bars.pl-art-bars i, .eq-bars i")) : [];
    const overlayStyle = overlay ? (function () {
      const cs = getComputedStyle(overlay);
      const r = overlay.getBoundingClientRect();
      return { display: cs.display, visibility: cs.visibility, opacity: cs.opacity, bg: cs.backgroundColor, w: Math.round(r.width), h: Math.round(r.height) };
    })() : null;
    const barInfo = bars.map(function (b) {
      const cs = getComputedStyle(b);
      return { animationName: cs.animationName, animationDuration: cs.animationDuration, playState: cs.animationPlayState, transform: cs.transform };
    });
    const t1 = bars.map(function (b) { return getComputedStyle(b).transform; });
    await sleep(450);
    const t2 = bars.map(function (b) { return getComputedStyle(b).transform; });
    let barsMoved = false;
    for (let k = 0; k < t1.length; k++) if (t1[k] !== t2[k]) barsMoved = true;
    // The app restores .content to the saved offset synchronously, but the
    // fluid action bar is a late-mounting React island; its reflow (~90px in
    // portrait) triggers browser scroll anchoring right after the restore frame.
    // Tolerance is two mobile rows (58px each) + reflow slack, and we record the
    // exact programmatic restore target separately from the settled offset.
    const RESTORE_TOLERANCE = 120;
    const restoreSetTarget = scrollSets.length ? scrollSets[0].v : null;
    const restoreSetDelta = restoreSetTarget === null ? null : Math.abs(restoreSetTarget - savedOffset);
    const layoutShiftAfterRestore = Math.abs(afterScrollTop - (restoreSetTarget === null ? afterScrollTop : restoreSetTarget));
    return {
      diag: diag,
      scrollerClass: scrollerClass,
      maxScroll: maxScroll,
      topBeforeClick: topBeforeClick,
      topOnPlayer: topOnPlayer,
      probeBeforeOpen: probeBeforeOpen,
      openEvents: openEventsSnapshot,
      closeTrace: closeTrace,
      scrollEvents: scrollEvents,
      scrollSets: scrollSets,
      savedOffset: savedOffset,
      afterScrollTop: afterScrollTop,
      restoreDelta: afterScrollTop - savedOffset,
      restoreTolerance: RESTORE_TOLERANCE,
      restoreSetTarget: restoreSetTarget,
      restoreSetDelta: restoreSetDelta,
      layoutShiftAfterRestore: layoutShiftAfterRestore,
      restored: Math.abs(afterScrollTop - savedOffset) <= RESTORE_TOLERANCE,
      rowLabel: rowLabel,
      rowIndex: rowIndex,
      openMethod: openMethod,
      playerRoute: playerRoute,
      closeMethod: closeMethod,
      routeAfterClose: routeAfterClose,
      activeRow: !!activeRow,
      activeRowLabel: activeRow ? (activeRow.getAttribute("aria-label") || Q.text(activeRow).slice(0, 90)) : null,
      activeRowVisible: activeRow ? Q.vis(activeRow) : false,
      overlay: !!overlay,
      overlayStyle: overlayStyle,
      bars: bars.length,
      barInfo: barInfo,
      barsMoved: barsMoved,
      barsTransform1: t1,
      barsTransform2: t2,
      scrollTrace: scrollTrace,
    };
  })()`);
  await page.screenshot(path.join(outDir, "06-playlist-restored.png"));
  obs("6-playlist-scroll-restore", "restore-detail", {
    savedOffset: res.savedOffset,
    restoreSetTarget: res.restoreSetTarget,
    restoreSetDelta: res.restoreSetDelta,
    afterScrollTop: res.afterScrollTop,
    restoreDelta: res.restoreDelta,
    restoreTolerance: res.restoreTolerance,
    layoutShiftAfterRestore: res.layoutShiftAfterRestore,
    note: "App restores saved offset synchronously; late React-island action bar reflow can trigger scroll anchoring after the restore frame.",
  });
  obs("6-playlist-scroll-restore", "result", res);
  const barsAnimated =
    res.barsMoved ||
    (res.barInfo || []).some((b) => b.animationName && b.animationName !== "none" && b.animationDuration !== "0s");
  const overlayVisible =
    !!res.overlayStyle &&
    res.overlayStyle.display !== "none" &&
    res.overlayStyle.visibility !== "hidden" &&
    Number(res.overlayStyle.opacity) > 0.05 &&
    res.overlayStyle.w > 0 &&
    res.overlayStyle.h > 0;
  const pass =
    res.savedOffset > 100 &&
    res.restored === true &&
    res.routeAfterClose.indexOf("/playlist/") === 0 &&
    res.activeRow === true &&
    res.overlay === true &&
    overlayVisible &&
    res.bars === 3 &&
    barsAnimated;
  return {
    id: "6-playlist-scroll-restore",
    name: "Playlist scroll restore after player + active row overlay bars",
    pass,
    metrics: res,
    evidence: ["06-playlist-restored.png"],
  };
}

async function scenarioAudioRegression(ctx) {
  const { page, obs, origin, outDir } = ctx;
  obs("7-audio-regression", "start", {});
  await page.setBlockedURLs([]);
  const audioUrl = `${origin}/playlist/${encodeURIComponent(AUDIO_PLAYLIST_ID)}`;
  await page.navigate(audioUrl, { settle: 900 });
  const res = await page.evaluate(`(async () => {
    const Q = window.__QA;
    const sleep = Q.sleep;
    ${PLAY_ROW_HELPER}
    await Q.waitFor(function () { return (Q.q("h1.pl-title") || Q.q(".pl-title")) && (Q.q("button.pl-row") || Q.q(".land-row") || Q.q(".land-row-main")); }, 25000, "audio playlist ready");
    await sleep(700);
    const title = Q.text(Q.q("h1.pl-title"));
    const rowCount = Q.qa("button.pl-row").length + Q.qa(".land-row").length;
    const row = qaPlayRow();
    if (!row) throw new Error("no audio row");
    row.click();
    await sleep(600);
    const openMethod = await qaEnsurePlayer();
    function qaFindAudio() {
      const list = window.__audios || [];
      for (let i = list.length - 1; i >= 0; i--) {
        const a = list[i];
        if (a && (a.currentSrc || a.src)) return a;
      }
      return list.length ? list[list.length - 1] : null;
    }
    let au = null;
    const t0 = Date.now();
    while (Date.now() - t0 < 15000) {
      au = qaFindAudio();
      if (au && au.error) throw new Error("audio error " + au.error.code + " " + (au.error.message || ""));
      if (au && au.readyState >= 2 && (au.currentSrc || au.src)) break;
      await sleep(200);
    }
    if (!au) throw new Error("no captured audio element; audios=" + (window.__audios || []).length);
    const tA = au.currentTime;
    const src = au.currentSrc || au.src;
    await sleep(1700);
    const au2 = qaFindAudio();
    const tB = au2 ? au2.currentTime : -1;
    const stage = Q.q(".video-stage");
    const stageVideo = Q.q(".video-stage video");
    const pv = Q.q(".player-view");
    const pvRect = pv ? pv.getBoundingClientRect() : null;
    const buttons = pv ? Q.qa("button", pv).filter(Q.vis.bind(Q)).map(function (b) { return b.getAttribute("aria-label") || Q.text(b).slice(0, 24) || "btn"; }) : [];
    return {
      title: title,
      rowCount: rowCount,
      openMethod: openMethod,
      route: location.pathname,
      audioCount: (window.__audios || []).length,
      src: src,
      tA: tA,
      tB: tB,
      advance: tB - tA,
      paused: au2 ? au2.paused : null,
      readyState: au2 ? au2.readyState : -1,
      ended: au2 ? au2.ended : null,
      duration: au2 ? au2.duration : null,
      videoStagePresent: !!stage,
      videoStageVisible: stage ? Q.vis(stage) : false,
      stageVideoPresent: !!stageVideo,
      videosInDom: Q.qa("video").length,
      playerRect: pvRect ? { x: Math.round(pvRect.x), y: Math.round(pvRect.y), w: Math.round(pvRect.width), h: Math.round(pvRect.height) } : null,
      viewport: { w: window.innerWidth, h: window.innerHeight },
      buttons: buttons.slice(0, 14),
      playCalls: JSON.parse(JSON.stringify(((window.__mockState || {}).playCalls || []).slice(-2))),
      lyricsRows: Q.qa(".lyric-row-view").length,
    };
  })()`);
  await page.screenshot(path.join(outDir, "07-audio-player.png"));
  const pr = res.playerRect;
  const vp = res.viewport;
  const layoutOk =
    !!pr &&
    pr.w > 100 &&
    pr.h > 100 &&
    pr.x >= -2 &&
    pr.y >= -2 &&
    pr.x + pr.w <= vp.w + 3 &&
    pr.y + pr.h <= vp.h + 3;
  const lastPlay = (res.playCalls || []).slice(-1)[0] || null;
  const metrics = {
    ...res,
    layoutOk,
    thresholds: { advance: MEDIA_ADVANCE_MIN },
  };
  obs("7-audio-regression", "result", metrics);
  const pass =
    typeof res.src === "string" &&
    res.src.indexOf("/media/audio.m4a") >= 0 &&
    res.advance >= MEDIA_ADVANCE_MIN &&
    res.paused === false &&
    res.readyState >= 2 &&
    res.videoStagePresent === false &&
    res.stageVideoPresent === false &&
    res.videosInDom === 0 &&
    layoutOk &&
    res.buttons.length > 0 &&
    !!lastPlay &&
    lastPlay.source === "spotify" &&
    typeof lastPlay.url === "string" &&
    lastPlay.url.indexOf("/media/audio.m4a") >= 0;
  return {
    id: "7-audio-regression",
    name: "Audio playback regression (audio element, no video stage, layout intact)",
    pass,
    metrics,
    evidence: ["07-audio-player.png"],
  };
}

async function scenarioVideoButton(ctx) {
  const { page, obs, origin, outDir } = ctx;
  obs("8-video-button", "start", {});
  await page.setBlockedURLs([]);
  const plUrl = `${origin}/playlist/${encodeURIComponent(YT_PLAYLIST_ID)}`;
  await page.navigate(plUrl, { settle: 900 });
  const res = await page.evaluate(`(async () => {
    const Q = window.__QA;
    const sleep = Q.sleep;
    ${PLAY_ROW_HELPER}
    await Q.waitFor(function () { return Q.qa("button.pl-row, button.land-row-main").length > 0; }, 25000, "playlist rows");
    await sleep(600);
    function findRow(title) {
      const rows = Q.qa("button.pl-row, button.land-row-main");
      for (let i = 0; i < rows.length; i++) {
        const label = rows[i].getAttribute("aria-label") || "";
        if (label.indexOf("Play " + title + " by ") === 0) return rows[i];
      }
      return null;
    }
    const row = findRow("Song 2") || Q.qa("button.pl-row, button.land-row-main")[1] || qaPlayRow();
    if (!row) throw new Error("no playable row");
    row.click();
    await sleep(600);
    const openMethod = await qaEnsurePlayer();
    await Q.waitFor(function () { return Q.qa(".pill-cell.video-cell").some(Q.vis.bind(Q)); }, 12000, "video pill cell");
    await sleep(500);
    const allCells = Q.qa(".pill-cell.video-cell");
    const cell = allCells.find(Q.vis.bind(Q)) || allCells[0];
    const pill = cell ? cell.closest(".pill") : null;
    const like = Q.q(".pill-cell.like-cell");
    const fx = Q.q(".pill-cell.fx-cell");
    function rectOf(el) {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    }
    const cr = cell ? cell.getBoundingClientRect() : null;
    const lr = like ? like.getBoundingClientRect() : null;
    const fr = fx ? fx.getBoundingClientRect() : null;
    function overlaps(a, b) {
      if (!a || !b) return false;
      return a.left < b.right - 0.5 && a.right > b.left + 0.5 && a.top < b.bottom - 0.5 && a.bottom > b.top + 0.5;
    }
    let hit = null;
    let hitOk = false;
    if (cr) {
      const cx = Math.round(cr.left + cr.width / 2);
      const cy = Math.round(cr.top + cr.height / 2);
      hit = document.elementFromPoint(cx, cy);
      hitOk = !!hit && (hit === cell || cell.contains(hit));
    }
    return {
      openMethod: openMethod,
      route: location.pathname,
      rowLabel: row.getAttribute("aria-label") || Q.text(row).slice(0, 80),
      cellCount: allCells.length,
      cellVisible: cell ? Q.vis(cell) : false,
      cellRect: cr ? { x: Math.round(cr.x), y: Math.round(cr.y), w: Math.round(cr.width), h: Math.round(cr.height) } : null,
      pillRect: rectOf(pill) ? { x: rectOf(pill).x, y: rectOf(pill).y, w: rectOf(pill).w, h: rectOf(pill).h } : null,
      insidePill: !!(pill && cell && pill.contains(cell)),
      likeRect: lr ? { x: Math.round(lr.x), y: Math.round(lr.y), w: Math.round(lr.width), h: Math.round(lr.height) } : null,
      fxRect: fr ? { x: Math.round(fr.x), y: Math.round(fr.y), w: Math.round(fr.width), h: Math.round(fr.height) } : null,
      overlapLike: overlaps(cr, lr),
      overlapFx: overlaps(cr, fr),
      hitTag: hit ? hit.tagName : null,
      hitClass: hit && hit.className ? String(hit.className).slice(0, 80) : "",
      hitOk: hitOk,
      ariaLabel: cell ? cell.getAttribute("aria-label") : null,
      ariaPressed: cell ? cell.getAttribute("aria-pressed") : null,
      viewport: { w: window.innerWidth, h: window.innerHeight },
      downloads: Object.keys((window.__mockState || {}).downloads || {}),
      lastPlay: ((window.__mockState || {}).playCalls || []).slice(-1)[0] || null,
    };
  })()`);
  await page.screenshot(path.join(outDir, "08-video-button.png"));
  const vp = res.viewport;
  const cr = res.cellRect;
  const inViewport =
    !!cr &&
    cr.x >= -2 &&
    cr.y >= -2 &&
    cr.x + cr.w <= vp.w + 3 &&
    cr.y + cr.h <= vp.h + 3 &&
    cr.w >= 20 &&
    cr.h >= 20;
  const metrics = { ...res, inViewport };
  obs("8-video-button", "result", metrics);
  const pass =
    res.cellCount >= 1 &&
    res.cellVisible === true &&
    res.insidePill === true &&
    inViewport &&
    res.overlapLike === false &&
    res.overlapFx === false &&
    res.hitOk === true &&
    res.ariaLabel === "Music video" &&
    res.ariaPressed === "false";
  return {
    id: "8-video-button",
    name: "Player tools pill video button visible, hit-testable and inactive for non-downloaded track",
    pass,
    metrics,
    evidence: ["08-video-button.png"],
  };
}

async function scenarioVideoHintRoute(ctx) {
  const { page, obs, origin, outDir } = ctx;
  obs("9-video-hint-route", "start", {});
  await page.setBlockedURLs([]);
  const plUrl = `${origin}/playlist/${encodeURIComponent(YT_PLAYLIST_ID)}`;
  await page.navigate(plUrl, { settle: 900 });
  const clickRes = await page.evaluate(`(async () => {
    const Q = window.__QA;
    const sleep = Q.sleep;
    ${PLAY_ROW_HELPER}
    await Q.waitFor(function () { return Q.qa("button.pl-row, button.land-row-main").length > 0; }, 25000, "playlist rows");
    await sleep(600);
    const rows = Q.qa("button.pl-row, button.land-row-main");
    let row = null;
    for (let i = 0; i < rows.length; i++) {
      const label = rows[i].getAttribute("aria-label") || "";
      if (label.indexOf("Play Song 2 by ") === 0) { row = rows[i]; break; }
    }
    row = row || rows[1] || qaPlayRow();
    if (!row) throw new Error("no playable row");
    row.click();
    await sleep(600);
    await qaEnsurePlayer();
    await Q.waitFor(function () { return Q.qa(".pill-cell.video-cell").some(Q.vis.bind(Q)); }, 12000, "video pill cell");
    await sleep(400);
    const cell = Q.qa(".pill-cell.video-cell").find(Q.vis.bind(Q)) || Q.q(".pill-cell.video-cell");
    if (!cell) throw new Error("no video pill cell");
    const beforeRoute = location.pathname;
    const legacyHint = Q.q(".video-hint");
    function toastInfo() {
      const el = Q.q(".dl-video-notice-toast");
      if (!el || !Q.vis(el)) return null;
      const titleEl = el.querySelector(".dl-video-notice-title");
      const descEl = el.querySelector(".dl-video-notice-desc");
      const actionEl = el.querySelector(".dl-video-notice-action");
      return {
        visible: true,
        text: Q.text(el),
        title: Q.text(titleEl),
        description: Q.text(descEl),
        action: Q.text(actionEl),
        fluid: el.hasAttribute("data-glass-toast"),
      };
    }
    const t0 = performance.now();
    qaTap(cell);
    let toast = null;
    while (performance.now() - t0 < 4000) {
      toast = toastInfo();
      if (toast) { toast.seenAtMs = Math.round(performance.now() - t0); break; }
      await sleep(40);
    }
    const routeAtToast = location.pathname;
    await sleep(2600);
    const after2s = toastInfo();
    let dismissed = false;
    let actionRoute = location.pathname;
    if (after2s) {
      const el = Q.q(".dl-video-notice-toast");
      const actionEl = el ? el.querySelector(".dl-video-notice-action") : null;
      if (actionEl) qaTap(actionEl);
      const t1 = performance.now();
      while (performance.now() - t1 < 3000) {
        if (!toastInfo()) { dismissed = true; break; }
        await sleep(60);
      }
      actionRoute = location.pathname;
    }
    return {
      beforeRoute: beforeRoute,
      routeAtToast: routeAtToast,
      legacyHintPresent: !!legacyHint,
      toast: toast,
      stayedVisibleAfter2s: !!after2s,
      after2sText: after2s ? after2s.text : "",
      dismissedAfterAction: dismissed,
      actionRoute: actionRoute,
    };
  })()`);
  await page.screenshot(path.join(outDir, "09-video-notice.png"));
  const routeRes = await page.evaluate(`(async () => {
    const Q = window.__QA;
    const sleep = Q.sleep;
    const t0 = performance.now();
    while (performance.now() - t0 < 6000) {
      if (location.pathname.indexOf("/downloads/") === 0) break;
      await sleep(60);
    }
    await Q.waitFor(function () { return Q.q(".downloads-page") || Q.qa(".dl-row").length > 0; }, 10000, "downloads page");
    return {
      route: location.pathname,
      elapsedMs: Math.round(performance.now() - t0),
      downloadsPage: !!document.querySelector(".downloads-page"),
      toastAfterRoute: !!document.querySelector(".dl-video-notice-toast"),
    };
  })()`);
  await sleep(500);
  await page.screenshot(path.join(outDir, "09-video-notice-route.png"));
  const expectedPath = `/downloads/${encodeURIComponent(YT_PLAYLIST_ID)}`;
  let decodedRoute = routeRes.route;
  try { decodedRoute = decodeURIComponent(routeRes.route); } catch {}
  const routeOk = routeRes.route === expectedPath || decodedRoute === `/downloads/${YT_PLAYLIST_ID}`;
  const metrics = {
    beforeRoute: clickRes.beforeRoute,
    routeAtToast: clickRes.routeAtToast,
    legacyHintPresent: clickRes.legacyHintPresent,
    toast: clickRes.toast,
    stayedVisibleAfter2s: clickRes.stayedVisibleAfter2s,
    after2sText: clickRes.after2sText,
    dismissedAfterAction: clickRes.dismissedAfterAction,
    actionRoute: clickRes.actionRoute,
    route: routeRes.route,
    expectedPath,
    decodedRoute,
    routeElapsedMs: routeRes.elapsedMs,
    downloadsPage: routeRes.downloadsPage,
    toastAfterRoute: routeRes.toastAfterRoute,
  };
  obs("9-video-hint-route", "result", metrics);
  const toast = clickRes.toast;
  const pass =
    clickRes.legacyHintPresent === false &&
    !!toast &&
    toast.fluid === true &&
    toast.title === "Download a youtube playlist to view music videos" &&
    toast.description === "Open the playlist download manager to save the music video." &&
    toast.action === "Open downloads" &&
    clickRes.stayedVisibleAfter2s === true &&
    clickRes.after2sText === toast.text &&
    clickRes.routeAtToast === clickRes.beforeRoute &&
    clickRes.dismissedAfterAction === true &&
    routeRes.downloadsPage === true &&
    routeOk === true;
  return {
    id: "9-video-hint-route",
    name: "No-download video click shows persistent Fluid toast then opens playlist download manager",
    pass,
    metrics,
    evidence: ["09-video-notice.png", "09-video-notice-route.png"],
  };
}

async function scenarioIncludeMusicVideos(ctx) {
  const { page, obs, origin, outDir } = ctx;
  obs("10-include-music-videos", "start", {});
  await page.setBlockedURLs([]);
  const dlUrl = `${origin}/downloads/${encodeURIComponent(YT_PLAYLIST_ID)}`;
  const plUrl = `${origin}/playlist/${encodeURIComponent(YT_PLAYLIST_ID)}`;
  const rowHelpers = String.raw`
    function findRow(title) {
      const rows = Q.qa(".dl-row");
      for (let i = 0; i < rows.length; i++) {
        const t = Q.text(rows[i].querySelector(".dl-track-title") || rows[i]);
        if (t === title) return rows[i];
      }
      for (let i = 0; i < rows.length; i++) {
        const t = Q.text(rows[i].querySelector(".dl-track-title") || rows[i]);
        if (t.indexOf(title) === 0) return rows[i];
      }
      return null;
    }
    function rowButton(row) {
      return row.querySelector("button[aria-label^=Download]")
        || row.querySelector("[aria-label^=Download]")
        || row.querySelector(".dl-glass-row-primary")
        || row.querySelector("button.dl-row-btn.primary");
    }
  `;

  await page.navigate(dlUrl, { settle: 900 });
  const stage1 = await page.evaluate(`(async () => {
    const Q = window.__QA;
    const sleep = Q.sleep;
    ${PLAY_ROW_HELPER}
    ${rowHelpers}
    await Q.waitFor(function () { return Q.q(".downloads-page") || Q.q(".dl-state"); }, 20000, "downloads page");
    await Q.waitFor(function () { return Q.qa(".dl-row").length >= 3; }, 25000, "download rows");
    await sleep(700);
    const switchRow = Q.qa(".dl-switch-row").find(function (r) { return /include music videos/i.test(Q.text(r)); });
    const switchEl = switchRow ? switchRow.querySelector("button[role=switch]") : Q.q(".dl-switch-row button[role=switch]");
    if (!switchEl) throw new Error("no include music videos switch");
    const switchBefore = switchEl.getAttribute("aria-checked");
    const row2 = findRow("Song 2");
    if (!row2) throw new Error("no Song 2 row");
    const btn2 = rowButton(row2);
    if (!btn2) throw new Error("no Song 2 download button");
    const qBefore = (window.__mockState.queueCalls || []).length;
    qaTap(btn2);
    const t1 = Date.now();
    let entry2 = null;
    while (Date.now() - t1 < 20000) {
      const e = (window.__mockState.downloads || {})["youtube:video:qavid000002"];
      if (e && e.status === "completed") { entry2 = e; break; }
      await sleep(150);
    }
    if (!entry2) throw new Error("Song 2 download did not complete");
    const queueAfterOff = JSON.parse(JSON.stringify(window.__mockState.queueCalls || []));
    return {
      switchBefore: switchBefore,
      entry2: JSON.parse(JSON.stringify(entry2)),
      queueOff: queueAfterOff.slice(qBefore),
    };
  })()`);
  await page.screenshot(path.join(outDir, "10-audio-only-download.png"));

  await page.navigate(plUrl, { settle: 900 });
  const stage2 = await page.evaluate(`(async () => {
    const Q = window.__QA;
    const sleep = Q.sleep;
    ${PLAY_ROW_HELPER}
    await Q.waitFor(function () { return Q.qa("button.pl-row, button.land-row-main").length > 0; }, 25000, "playlist rows");
    await sleep(600);
    const rows = Q.qa("button.pl-row, button.land-row-main");
    let row = null;
    for (let i = 0; i < rows.length; i++) {
      const label = rows[i].getAttribute("aria-label") || "";
      if (label.indexOf("Play Song 2 by ") === 0) { row = rows[i]; break; }
    }
    row = row || rows.find(function (r) { return /Play Song 2/.test(r.getAttribute("aria-label") || ""); });
    if (!row) throw new Error("no Song 2 playable row");
    row.click();
    await sleep(600);
    await qaEnsurePlayer();
    await Q.waitFor(function () { return Q.qa(".pill-cell.video-cell").some(Q.vis.bind(Q)); }, 12000, "video pill cell");
    await sleep(400);
    const cell = Q.qa(".pill-cell.video-cell").find(Q.vis.bind(Q)) || Q.q(".pill-cell.video-cell");
    if (!cell) throw new Error("no video pill cell");
    function toastInfo() {
      const el = Q.q(".dl-video-notice-toast");
      if (!el || !Q.vis(el)) return null;
      const titleEl = el.querySelector(".dl-video-notice-title");
      const descEl = el.querySelector(".dl-video-notice-desc");
      const actionEl = el.querySelector(".dl-video-notice-action");
      return {
        visible: true,
        text: Q.text(el),
        title: Q.text(titleEl),
        description: Q.text(descEl),
        action: Q.text(actionEl),
        fluid: el.hasAttribute("data-glass-toast"),
      };
    }
    const beforeRoute = location.pathname;
    const t0 = performance.now();
    qaTap(cell);
    let toast = null;
    while (performance.now() - t0 < 4000) {
      toast = toastInfo();
      if (toast) { toast.seenAtMs = Math.round(performance.now() - t0); break; }
      await sleep(40);
    }
    const routeAtToast = location.pathname;
    await sleep(2600);
    const after2s = toastInfo();
    let actionRoute = location.pathname;
    let dismissed = false;
    if (after2s) {
      const el = Q.q(".dl-video-notice-toast");
      const actionEl = el ? el.querySelector(".dl-video-notice-action") : null;
      if (actionEl) qaTap(actionEl);
      const t1 = performance.now();
      while (performance.now() - t1 < 3000) {
        if (!toastInfo()) { dismissed = true; break; }
        await sleep(60);
      }
      actionRoute = location.pathname;
    }
    return {
      beforeRoute: beforeRoute,
      toast: toast,
      routeAtToast: routeAtToast,
      stayedVisibleAfter2s: !!after2s,
      actionRoute: actionRoute,
      dismissedAfterAction: dismissed,
    };
  })()`);
  await page.screenshot(path.join(outDir, "10-audio-only-toast.png"));
  await page.evaluate(`(async () => {
    const Q = window.__QA;
    const sleep = Q.sleep;
    const t0 = Date.now();
    while (Date.now() - t0 < 6000 && location.pathname.indexOf("/downloads/") !== 0) await sleep(60);
    await Q.waitFor(function () { return Q.q(".downloads-page") || Q.qa(".dl-row").length > 0; }, 15000, "downloads page");
    await sleep(700);
  })()`);

  const stage3 = await page.evaluate(`(async () => {
    const Q = window.__QA;
    const sleep = Q.sleep;
    ${PLAY_ROW_HELPER}
    ${rowHelpers}
    await Q.waitFor(function () { return Q.qa(".dl-row").length >= 3; }, 25000, "download rows");
    await sleep(700);
    const switchRow = Q.qa(".dl-switch-row").find(function (r) { return /include music videos/i.test(Q.text(r)); });
    const switchEl = switchRow ? switchRow.querySelector("button[role=switch]") : Q.q(".dl-switch-row button[role=switch]");
    if (!switchEl) throw new Error("no include music videos switch");
    const switchBefore = switchEl.getAttribute("aria-checked");
    const qBeforeOn = (window.__mockState.queueCalls || []).length;
    qaTap(switchEl);
    const t2 = Date.now();
    while (Date.now() - t2 < 4000 && switchEl.getAttribute("aria-checked") !== "true") await sleep(80);
    await sleep(300);
    const switchAfter = switchEl.getAttribute("aria-checked");
    const row2AfterToggle = findRow("Song 2");
    if (!row2AfterToggle) throw new Error("no Song 2 row after toggle");
    const upgradeBtn = rowButton(row2AfterToggle);
    const upgradeInfo = {
      offline: row2AfterToggle.classList.contains("is-offline"),
      text: Q.text(row2AfterToggle),
      status: Q.text(row2AfterToggle.querySelector(".dl-status")),
      buttonLabel: upgradeBtn ? (upgradeBtn.getAttribute("aria-label") || Q.text(upgradeBtn)) : "",
    };
    if (!upgradeBtn) throw new Error("no Song 2 upgrade button");
    qaTap(upgradeBtn);
    const tUp = Date.now();
    let upgraded2 = null;
    while (Date.now() - tUp < 20000) {
      const e = (window.__mockState.downloads || {})["youtube:video:qavid000002"];
      if (e && e.status === "completed" && String(e.file_name || "").toLowerCase().endsWith(".mp4") && e.has_video === true) { upgraded2 = e; break; }
      await sleep(150);
    }
    if (!upgraded2) throw new Error("Song 2 upgrade did not complete");
    const row3Now = findRow("Song 3");
    if (!row3Now) throw new Error("no Song 3 row");
    const btn3 = rowButton(row3Now);
    if (!btn3) throw new Error("no Song 3 download button");
    qaTap(btn3);
    const t3 = Date.now();
    let entry3 = null;
    while (Date.now() - t3 < 20000) {
      const e = (window.__mockState.downloads || {})["youtube:video:qavid000003"];
      if (e && e.status === "completed") { entry3 = e; break; }
      await sleep(150);
    }
    if (!entry3) throw new Error("Song 3 download did not complete");
    const queueAfterOn = JSON.parse(JSON.stringify(window.__mockState.queueCalls || []));
    const row2Now = findRow("Song 2") || row2AfterToggle;
    const row3Final = findRow("Song 3") || row3Now;
    const rowStateNow = {};
    Q.qa(".dl-row").slice(0, 4).forEach(function (r) {
      rowStateNow[Q.text(r.querySelector(".dl-track-title") || r)] = {
        offline: r.classList.contains("is-offline"),
        text: Q.text(r).slice(0, 60),
      };
    });
    return {
      switchBefore: switchBefore,
      switchAfter: switchAfter,
      upgradeInfo: upgradeInfo,
      upgraded2: JSON.parse(JSON.stringify(upgraded2)),
      entry3: JSON.parse(JSON.stringify(entry3)),
      queueOn: queueAfterOn.slice(qBeforeOn),
      off2: row2Now.classList.contains("is-offline"),
      off3: row3Final.classList.contains("is-offline"),
      rowStateNow: rowStateNow,
    };
  })()`);
  await page.screenshot(path.join(outDir, "10-include-music-videos.png"));

  const firstQueue = (stage1.queueOff || []).slice(-1)[0] || null;
  const queueOn = stage3.queueOn || [];
  const upgradeQueue = queueOn[0] || null;
  const videoQueue = queueOn[queueOn.length - 1] || null;
  const toast = stage2.toast;
  const metrics = {
    switchBefore: stage1.switchBefore,
    entry2: stage1.entry2,
    queueOff: stage1.queueOff,
    audioOnlyToast: stage2.toast,
    routeAtToast: stage2.routeAtToast,
    stayedVisibleAfter2s: stage2.stayedVisibleAfter2s,
    actionRoute: stage2.actionRoute,
    dismissedAfterAction: stage2.dismissedAfterAction,
    switchAfter: stage3.switchAfter,
    upgradeInfo: stage3.upgradeInfo,
    upgraded2: stage3.upgraded2,
    entry3: stage3.entry3,
    queueOn: queueOn,
    off2: stage3.off2,
    off3: stage3.off3,
    rowStateNow: stage3.rowStateNow,
  };
  obs("10-include-music-videos", "result", metrics);
  const pass =
    stage1.switchBefore === "false" &&
    !!firstQueue &&
    firstQueue.include_music_videos === false &&
    stage1.entry2.status === "completed" &&
    String(stage1.entry2.file_name || "").toLowerCase().endsWith(".m4a") &&
    stage1.entry2.has_video === false &&
    !!toast &&
    toast.fluid === true &&
    toast.title === "This playlist was downloaded as audio only" &&
    toast.description === "Turn on Include music videos and re-download it to watch music videos." &&
    toast.action === "Open downloads" &&
    stage2.routeAtToast === stage2.beforeRoute &&
    stage2.stayedVisibleAfter2s === true &&
    stage2.dismissedAfterAction === true &&
    stage3.switchAfter === "true" &&
    stage3.upgradeInfo.offline === true &&
    stage3.upgradeInfo.status === "Audio only" &&
    /^Download video for Song 2/.test(stage3.upgradeInfo.buttonLabel) &&
    !!stage3.upgraded2 &&
    stage3.upgraded2.status === "completed" &&
    String(stage3.upgraded2.file_name || "").toLowerCase().endsWith(".mp4") &&
    stage3.upgraded2.has_video === true &&
    !!upgradeQueue &&
    upgradeQueue.include_music_videos === true &&
    upgradeQueue.ids && upgradeQueue.ids.indexOf("youtube:video:qavid000002") >= 0 &&
    !!videoQueue &&
    videoQueue.include_music_videos === true &&
    stage3.entry3.status === "completed" &&
    String(stage3.entry3.file_name || "").toLowerCase().endsWith(".mp4") &&
    stage3.off2 === true &&
    stage3.off3 === true;
  return {
    id: "10-include-music-videos",
    name: "Include music videos toggle controls m4a vs mp4 downloads and audio-only re-download",
    pass,
    metrics,
    evidence: ["10-audio-only-download.png", "10-audio-only-toast.png", "10-include-music-videos.png"],
  };
}

async function scenarioDownloadedVideo(ctx) {
  const { page, obs, origin, outDir } = ctx;
  obs("11-downloaded-video-playback", "start", {});
  await page.setBlockedURLs([]);
  const plUrl = `${origin}/playlist/${encodeURIComponent(YT_PLAYLIST_ID)}`;
  await page.navigate(plUrl, { settle: 900 });
  const res = await page.evaluate(`(async () => {
    const Q = window.__QA;
    const sleep = Q.sleep;
    ${PLAY_ROW_HELPER}
    await Q.waitFor(function () { return Q.qa("button.pl-row, button.land-row-main").length > 0; }, 25000, "playlist rows");
    await sleep(600);
    const downloads = (window.__mockState || {}).downloads || {};
    let videoEntry = null;
    const preferred = downloads["youtube:video:qavid000003"];
    if (preferred && preferred.status === "completed" && /\\.mp4$/i.test(String(preferred.file_name || ""))) {
      videoEntry = preferred;
    } else {
      const keys = Object.keys(downloads);
      for (let i = 0; i < keys.length; i++) {
        const e = downloads[keys[i]];
        if (e && e.status === "completed" && /\\.mp4$/i.test(String(e.file_name || "")) && keys[i].indexOf("youtube:video:") === 0) {
          videoEntry = e;
          break;
        }
      }
    }
    const title = videoEntry && videoEntry.title ? videoEntry.title : "Song 1";
    function findRow(t) {
      const rows = Q.qa("button.pl-row, button.land-row-main");
      for (let i = 0; i < rows.length; i++) {
        const label = rows[i].getAttribute("aria-label") || "";
        if (label.indexOf("Play " + t + " by ") === 0) return rows[i];
      }
      return null;
    }
    const row = findRow(title) || qaPlayRow();
    if (!row) throw new Error("no playable row for downloaded video");
    row.click();
    await sleep(600);
    const openMethod = await qaEnsurePlayer();
    let clicked = false;
    if (!Q.q(".video-stage video")) {
      const vc = Q.qa(".pill-cell.video-cell").find(Q.vis.bind(Q));
      if (vc) { qaTap(vc); clicked = true; }
    }
    const tv = Date.now();
    while (Date.now() - tv < 12000 && !Q.q(".video-stage video")) await sleep(150);
    let v = null;
    const t0 = Date.now();
    while (Date.now() - t0 < 20000) {
      v = Q.q(".video-stage video") || Q.q(".player-view video") || Q.q("video");
      if (v && v.error) throw new Error("video error " + v.error.code + " " + (v.error.message || ""));
      if (v && v.readyState >= 2 && (v.currentSrc || v.src)) break;
      await sleep(150);
    }
    if (!v) throw new Error("no video element for downloaded video playback");
    const tA = v.currentTime;
    const srcA = v.currentSrc || v.src;
    await sleep(1700);
    const v2 = Q.q(".video-stage video") || Q.q(".player-view video") || Q.q("video");
    const tB = v2 ? v2.currentTime : -1;
    const vcNow = Q.qa(".pill-cell.video-cell").find(Q.vis.bind(Q)) || Q.q(".pill-cell.video-cell");
    const playCallsBeforeToggle = ((window.__mockState || {}).playCalls || []).length;
    const timeBeforeToggle = v2 ? v2.currentTime : 0;
    if (vcNow) qaTap(vcNow);
    const tOff = Date.now();
    while (Date.now() - tOff < 6000 && Q.q(".video-stage video")) await sleep(100);
    await sleep(350);
    const discVisible = !!Q.qa(".disc-layer .disc-label").find(Q.vis.bind(Q));
    const vcOff = Q.qa(".pill-cell.video-cell").find(Q.vis.bind(Q)) || Q.q(".pill-cell.video-cell");
    const pressedWhileOff = vcOff ? vcOff.getAttribute("aria-pressed") : null;
    if (vcOff) qaTap(vcOff);
    const tOn = Date.now();
    while (Date.now() - tOn < 8000 && !Q.q(".video-stage video")) await sleep(100);
    let vAfter = Q.q(".video-stage video");
    const tOnReady = Date.now();
    while (Date.now() - tOnReady < 12000) {
      vAfter = Q.q(".video-stage video");
      if (vAfter && vAfter.readyState >= 2 && !vAfter.paused) break;
      await sleep(100);
    }
    await sleep(700);
    vAfter = Q.q(".video-stage video");
    const timeAfterToggle = vAfter ? vAfter.currentTime : -1;
    const playCallsAfterToggle = ((window.__mockState || {}).playCalls || []).length;
    const vcOn = Q.qa(".pill-cell.video-cell").find(Q.vis.bind(Q)) || Q.q(".pill-cell.video-cell");
    const stageEl = Q.q(".video-stage");
    const lyricsEl = Q.q(".lyrics-inline");
    const zVideo = stageEl ? parseInt(getComputedStyle(stageEl).zIndex, 10) : 0;
    const zLyrics = lyricsEl ? parseInt(getComputedStyle(lyricsEl).zIndex, 10) : 0;
    const toggle = {
      playCallsBefore: playCallsBeforeToggle,
      playCallsAfter: playCallsAfterToggle,
      restarted: playCallsAfterToggle !== playCallsBeforeToggle,
      discVisibleWhileOff: discVisible,
      pressedWhileOff: pressedWhileOff,
      videoBackInStage: !!vAfter,
      pressedBackOn: vcOn ? vcOn.getAttribute("aria-pressed") : null,
      timeBeforeToggle: timeBeforeToggle,
      timeAfterToggle: timeAfterToggle,
      pausedAfterToggle: vAfter ? vAfter.paused : null,
      srcAfterToggle: vAfter ? (vAfter.currentSrc || vAfter.src) : "",
      zVideo: zVideo,
      zLyrics: zLyrics,
      videoAboveLyrics: !!stageEl && (!lyricsEl || zVideo > zLyrics),
    };
    return {
      title: title,
      videoEntry: videoEntry,
      openMethod: openMethod,
      clicked: clicked,
      inStage: !!Q.q(".video-stage video"),
      src: srcA,
      srcNow: v2 ? (v2.currentSrc || v2.src) : "",
      tA: tA,
      tB: tB,
      advance: tB - tA,
      readyState: v2 ? v2.readyState : -1,
      paused: v2 ? v2.paused : null,
      videoWidth: v2 ? v2.videoWidth : 0,
      videoHeight: v2 ? v2.videoHeight : 0,
      error: v2 && v2.error ? { code: v2.error.code, message: v2.error.message } : null,
      ariaPressed: vcNow ? vcNow.getAttribute("aria-pressed") : null,
      playCalls: JSON.parse(JSON.stringify(((window.__mockState || {}).playCalls || []).slice(-2))),
      toggle: toggle,
    };
  })()`, { timeout: 90000 });
  await page.screenshot(path.join(outDir, "11-downloaded-video-playback.png"));
  const metrics = { ...res, thresholds: { advance: MEDIA_ADVANCE_MIN } };
  obs("11-downloaded-video-playback", "result", metrics);
  const pass =
    !!res.videoEntry &&
    res.videoEntry.status === "completed" &&
    /\.mp4$/i.test(String(res.videoEntry.file_name || "")) &&
    typeof res.src === "string" &&
    res.src.indexOf("/offline/") >= 0 &&
    /\.mp4(?:\?|$)/i.test(res.src) &&
    res.src.indexOf("/media/") < 0 &&
    res.inStage === true &&
    res.readyState >= 2 &&
    res.videoWidth > 0 &&
    res.paused === false &&
    res.advance >= MEDIA_ADVANCE_MIN &&
    !res.error &&
    res.ariaPressed === "true" &&
    res.toggle.restarted === false &&
    res.toggle.discVisibleWhileOff === true &&
    res.toggle.pressedWhileOff === "false" &&
    res.toggle.videoBackInStage === true &&
    res.toggle.pressedBackOn === "true" &&
    res.toggle.pausedAfterToggle === false &&
    res.toggle.timeAfterToggle >= Math.max(0, res.toggle.timeBeforeToggle - 0.25) &&
    res.toggle.videoAboveLyrics === true;
  return {
    id: "11-downloaded-video-playback",
    name: "Downloaded mp4 music video plays from offline source in player video stage",
    pass,
    metrics,
    evidence: ["11-downloaded-video-playback.png"],
  };
}

async function scenarioFluidHitTest(ctx) {
  const { page, obs, origin, outDir } = ctx;
  obs("12-fluid-hit-test", "start", {});
  await page.setBlockedURLs([]);
  async function testPage(label, url, scrollerSelectors, shotName) {
    await page.navigate(url, { settle: 900 });
    const res = await page.evaluate(`(async () => {
      const Q = window.__QA;
      const sleep = Q.sleep;
      const selectors = ${JSON.stringify(scrollerSelectors)};
      await Q.waitFor(function () { return Q.q(".downloads-page") || Q.q("button.pl-row") || Q.q(".pl-left") || Q.q(".pl-portrait"); }, 25000, "page ready");
      await Q.waitFor(function () { return Q.qa("button").length > 3; }, 15000, "page buttons");
      await sleep(900);
      let scroller = null;
      let bestMax = 0;
      for (let i = 0; i < selectors.length; i++) {
        const el = Q.q(selectors[i]);
        if (!el) continue;
        const max = el.scrollHeight - el.clientHeight;
        if (max > bestMax && el.clientHeight > 100) { bestMax = max; scroller = el; }
      }
      const scrollEl = scroller || Q.q("main.content") || document.scrollingElement;
      const maxScroll = Math.max(0, scrollEl.scrollHeight - scrollEl.clientHeight);
      const candidates = [0, Math.min(140, maxScroll), Math.min(320, maxScroll), Math.round(maxScroll * 0.5), Math.round(maxScroll * 0.75), maxScroll];
      const steps = [];
      for (let i = 0; i < candidates.length; i++) {
        if (steps.indexOf(candidates[i]) < 0) steps.push(candidates[i]);
      }
      steps.sort(function (a, b) { return a - b; });
      const controlSel = 'button, [role="button"], [role="switch"], input, select, a[href]';
      function fixedAncestor(el) {
        let n = el;
        while (n && n !== document.body) {
          const p = getComputedStyle(n).position;
          if (p === "fixed" || p === "sticky") return n;
          n = n.parentElement;
        }
        return null;
      }
      const positions = [];
      let totalTested = 0;
      let totalFailed = 0;
      let totalChromeOccluded = 0;
      let glassTested = 0;
      const failures = [];
      const occluded = [];
      for (let si = 0; si < steps.length; si++) {
        const top = steps[si];
        try { scrollEl.scrollTo({ top: top, behavior: "instant" }); } catch (e) { scrollEl.scrollTop = top; }
        await sleep(450);
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const all = Q.qa(controlSel);
        const tested = [];
        for (let i = 0; i < all.length && tested.length < 80; i++) {
          const el = all[i];
          if (!el || !el.isConnected) continue;
          const cs = getComputedStyle(el);
          if (cs.pointerEvents === "none" || cs.visibility === "hidden" || cs.display === "none" || Number(cs.opacity) <= 0.01) continue;
          const r = el.getBoundingClientRect();
          if (r.width < 10 || r.height < 10) continue;
          const left = Math.max(r.left, 0);
          const right = Math.min(r.right, vw);
          const topY = Math.max(r.top, 0);
          const bottom = Math.min(r.bottom, vh);
          if (right - left < 8 || bottom - topY < 8) continue;
          const cx = Math.round((left + right) / 2);
          const cy = Math.round((topY + bottom) / 2);
          if (cx < 1 || cy < 1 || cx >= vw - 1 || cy >= vh - 1) continue;
          const hit = document.elementFromPoint(cx, cy);
          const ok = !!hit && (hit === el || el.contains(hit));
          const inStack = !!el.closest("[data-glass-stack]");
          const isHost = !!el.closest("[data-glass-host]") || !!el.closest("[data-glass-anchor]");
          const fluidClass = /dl-glass|pl-fluid|fluid/i.test(String(el.className || ""));
          const glass = inStack || isHost || fluidClass;
          if (glass) glassTested++;
          const label = el.getAttribute("aria-label") || Q.text(el).slice(0, 30) || String(el.className).slice(0, 30);
          let chromeHit = false;
          if (!ok) {
            const chrome = hit ? fixedAncestor(hit) : null;
            chromeHit = !!chrome;
            const rec = {
              scrollTop: Math.round(top),
              label: label,
              className: String(el.className || "").slice(0, 80),
              cx: cx,
              cy: cy,
              hitTag: hit ? hit.tagName : null,
              hitClass: hit ? String(hit.className || "").slice(0, 80) : "",
              hitText: hit ? Q.text(hit).slice(0, 40) : "",
              inStack: inStack,
              glass: glass,
            };
            if (chrome) {
              rec.chrome = String(chrome.className || chrome.tagName).slice(0, 60);
              occluded.push(rec);
              totalChromeOccluded++;
            } else {
              failures.push(rec);
              totalFailed++;
            }
          }
          tested.push({ ok: ok, glass: glass, chrome: chromeHit });
        }
        totalTested += tested.length;
        positions.push({
          scrollTop: Math.round(top),
          tested: tested.length,
          glass: tested.filter(function (t) { return t.glass; }).length,
          failed: tested.filter(function (t) { return !t.ok && !t.chrome; }).length,
          chromeOccluded: tested.filter(function (t) { return !t.ok && t.chrome; }).length,
        });
      }
      const cls = String(scrollEl.className || "").trim();
      return {
        scroller: scrollEl === document.scrollingElement ? "document.scrollingElement" : (scrollEl.tagName.toLowerCase() + (cls ? "." + cls.split(/\\s+/).slice(0, 2).join(".") : "")),
        maxScroll: Math.round(maxScroll),
        steps: steps,
        positions: positions,
        totalTested: totalTested,
        totalFailed: totalFailed,
        totalChromeOccluded: totalChromeOccluded,
        glassTested: glassTested,
        failures: failures.slice(0, 20),
        occluded: occluded.slice(0, 10),
        viewport: { w: window.innerWidth, h: window.innerHeight },
      };
    })()`);
    await page.screenshot(path.join(outDir, shotName));
    return { label, url, ...res };
  }
  const downloads = await testPage(
    "downloads",
    `${origin}/downloads/${encodeURIComponent(YT_PLAYLIST_ID)}`,
    [".content", ".downloads-page"],
    "12-fluid-hit-test.png",
  );
  const playlist = await testPage(
    "playlist",
    `${origin}/playlist/${encodeURIComponent(YT_PLAYLIST_ID)}`,
    [".pl-left", ".pl-right", ".pl-portrait", ".content"],
    "12-fluid-hit-test-playlist.png",
  );
  const pageOk = (p) =>
    p.maxScroll > 50 &&
    p.positions.length >= 2 &&
    p.positions.every((x) => x.tested >= 1 && x.failed === 0) &&
    p.totalTested >= 5 &&
    p.glassTested >= 1 &&
    p.totalFailed === 0;
  const metrics = {
    downloads: downloads,
    playlist: playlist,
    pagesOk: { downloads: pageOk(downloads), playlist: pageOk(playlist) },
  };
  obs("12-fluid-hit-test", "result", metrics);
  const pass = pageOk(downloads) && pageOk(playlist);
  return {
    id: "12-fluid-hit-test",
    name: "Fluid glass stacks start no overlay that steals pointer hits while scrolling",
    pass,
    metrics,
    evidence: ["12-fluid-hit-test.png", "12-fluid-hit-test-playlist.png"],
  };
}

async function scenarioIdleResume(ctx) {
  const { page, obs, origin, outDir } = ctx;
  obs("13-idle-resume", "start", {});
  await page.setBlockedURLs([]);
  const plUrl = `${origin}/playlist/${encodeURIComponent(AUDIO_PLAYLIST_ID)}`;
  await page.navigate(plUrl, { settle: 900 });
  const res = await page.evaluate(`(async () => {
    const Q = window.__QA;
    const sleep = Q.sleep;
    ${PLAY_ROW_HELPER}
    await Q.waitFor(function () { return Q.qa("button.pl-row").length > 0 || Q.q(".land-row") || Q.q(".land-row-main"); }, 25000, "audio playlist rows");
    await sleep(600);
    window.qaSetNativeSim(true);
    const row = qaPlayRow();
    if (!row) throw new Error("no audio row");
    row.click();
    await sleep(500);
    const openMethod = await qaEnsurePlayer();
    function playBtn() {
      return Q.qa(".ctl-btn.play").find(Q.vis.bind(Q)) || Q.q(".ctl-btn.play");
    }
    function seekNow() {
      const el = Q.q('.arc-hit[role="slider"][aria-label="Seek"]');
      if (!el) return null;
      const n = Number(el.getAttribute("aria-valuenow"));
      return Number.isFinite(n) ? n : null;
    }
    await Q.waitFor(function () {
      const b = playBtn();
      const m = window.__mockState || {};
      const st = (m.playCalls || []).slice(-1)[0];
      return !!b && b.getAttribute("aria-label") === "Pause" && !!st;
    }, 12000, "native playback playing");
    await sleep(1300);
    const beforePause = await window.__TAURI_INTERNALS__.invoke("get_playback_state", {});
    const beforePauseUi = {
      playLabel: playBtn() ? playBtn().getAttribute("aria-label") : null,
      seekNow: seekNow(),
      route: location.pathname,
    };
    const trackId = beforePause && beforePause.track ? beforePause.track.id : null;
    qaTap(playBtn());
    await Q.waitFor(function () {
      const b = playBtn();
      return !!b && b.getAttribute("aria-label") === "Play";
    }, 5000, "paused state");
    await sleep(350);
    const paused = await window.__TAURI_INTERNALS__.invoke("get_playback_state", {});
    const pausedUiSeek = seekNow();
    const pausedAtMock = Number(paused.position_ms) || 0;
    window.__qaSimulateIdle(60000);
    await sleep(700);
    const resumeBefore = (window.__mockState.resumeCalls || []).length;
    const seekBefore = (window.__mockState.seekCalls || []).length;
    qaTap(playBtn());
    let finalState = null;
    let finalSeek = null;
    const t0 = Date.now();
    while (Date.now() - t0 < 9000) {
      const calls = window.__mockState.resumeCalls || [];
      const st = await window.__TAURI_INTERNALS__.invoke("get_playback_state", {});
      const b = playBtn();
      const resumesAfter = calls.slice(resumeBefore);
      const hasStall = resumesAfter.some(function (r) { return r && r.stalled === true; });
      const hasSuccess = resumesAfter.some(function (r) { return r && r.stalled === false; });
      const advanced = Number(st && st.position_ms) > pausedAtMock + 150;
      if (st && st.state === "playing" && hasStall && hasSuccess && advanced && b && b.getAttribute("aria-label") === "Pause") {
        finalState = JSON.parse(JSON.stringify(st));
        finalSeek = seekNow();
        break;
      }
      await sleep(150);
    }
    await sleep(500);
    const endState = await window.__TAURI_INTERNALS__.invoke("get_playback_state", {});
    const endUi = {
      playLabel: playBtn() ? playBtn().getAttribute("aria-label") : null,
      seekNow: seekNow(),
      route: location.pathname,
    };
    const mock = window.__mockState;
    const out = {
      openMethod: openMethod,
      nativeSim: window.__mockInfo().nativeSim,
      beforePause: JSON.parse(JSON.stringify(beforePause)),
      beforePauseUi: beforePauseUi,
      paused: JSON.parse(JSON.stringify(paused)),
      pausedUiSeek: pausedUiSeek,
      pausedAtMock: pausedAtMock,
      trackId: trackId,
      resumeCalls: JSON.parse(JSON.stringify(mock.resumeCalls || [])),
      seeks: JSON.parse(JSON.stringify(mock.seekCalls || [])),
      idleEvents: JSON.parse(JSON.stringify(mock.idleEvents || [])),
      finalState: finalState,
      finalSeek: finalSeek,
      endState: JSON.parse(JSON.stringify(endState)),
      endUi: endUi,
      resumeBefore: resumeBefore,
      seekBefore: seekBefore,
    };
    window.qaSetNativeSim(false);
    return out;
  })()`);
  await page.screenshot(path.join(outDir, "13-idle-resume.png"));
  const resumesAfter = (res.resumeCalls || []).slice(res.resumeBefore);
  const seeksAfter = (res.seeks || []).slice(res.seekBefore);
  const stallIdx = resumesAfter.findIndex((r) => r && r.stalled === true);
  const successIdx = resumesAfter.findIndex((r, i) => i > stallIdx && r && r.stalled === false);
  const retrySeek =
    seeksAfter.find(
      (s) => s && Number(s.ms) >= res.pausedAtMock - 300 && Number(s.ms) <= res.pausedAtMock + 800,
    ) || null;
  const idleEvent =
    (res.idleEvents || []).find(
      (e) => e && e.simulated === true && Number(e.simulatedIdleMs) === 60000,
    ) || null;
  const endState = res.endState || {};
  const endTrackId = endState.track ? endState.track.id : null;
  const metrics = {
    openMethod: res.openMethod,
    route: res.endUi ? res.endUi.route : null,
    beforePause: res.beforePause,
    beforePauseUi: res.beforePauseUi,
    paused: res.paused,
    pausedUiSeek: res.pausedUiSeek,
    pausedAtMock: res.pausedAtMock,
    trackId: res.trackId,
    resumesAfter: resumesAfter,
    seeksAfter: seeksAfter,
    stallIndex: stallIdx,
    successIndex: successIdx,
    retrySeek: retrySeek,
    idleEvents: res.idleEvents,
    finalState: res.finalState,
    finalSeek: res.finalSeek,
    endState: endState,
    endUi: res.endUi,
    idleSimulation: {
      simulated: true,
      simulatedIdleMs: 60000,
      path: "rustNative stalled resume retry",
    },
  };
  obs("13-idle-resume", "result", metrics);
  const pass =
    stallIdx >= 0 &&
    successIdx > stallIdx &&
    !!retrySeek &&
    !!idleEvent &&
    !!endState &&
    Number.isFinite(Number(endState.position_ms)) &&
    Number(endState.position_ms) > res.pausedAtMock - 50 &&
    endState.state === "playing" &&
    (!res.trackId || endTrackId === res.trackId) &&
    !!res.endUi &&
    res.endUi.playLabel === "Pause" &&
    (res.endUi.seekNow == null || res.endUi.seekNow > res.pausedAtMock - 50);
  return {
    id: "13-idle-resume",
    name: "Idle pause then resume recovers via stalled-resume retry without restarting track",
    pass,
    metrics,
    evidence: ["13-idle-resume.png"],
  };
}

// ---------------------------------------------------------------------------
// Per-viewport runner
// ---------------------------------------------------------------------------
function summarizeRequests(reqLog, mockInfo) {
  const artHitsByPath = {};
  let artHitsTotal = 0;
  const mediaRequests = [];
  const offlineRequests = [];
  const downloadPosts = [];
  for (const r of reqLog) {
    if (r.path.startsWith("/art/")) {
      artHitsTotal++;
      artHitsByPath[r.path] = (artHitsByPath[r.path] || 0) + 1;
    } else if (r.path.startsWith("/media/")) {
      mediaRequests.push(r);
    } else if (r.path.startsWith("/offline/")) {
      offlineRequests.push(r);
    } else if (r.path === "/__download") {
      downloadPosts.push(r);
    }
  }
  return {
    artHitsTotal,
    artHitsByPath,
    mediaRequests,
    offlineRequests,
    downloads: downloadPosts,
    mock: {
      unknown: (mockInfo && mockInfo.unknown) || [],
      invokeLog: (mockInfo && mockInfo.invokeLog) || [],
      importCalls: (mockInfo && mockInfo.importCalls) || [],
      playCalls: (mockInfo && mockInfo.playCalls) || [],
      prefetchCalls: (mockInfo && mockInfo.prefetchCalls) || [],
      pageCalls: (mockInfo && mockInfo.pageCalls) || [],
      fetchLyricsCalls: (mockInfo && mockInfo.fetchLyricsCalls) || [],
    },
    requests: reqLog,
  };
}

async function runViewport(cfg, liveBefore) {
  const outDir = path.join(OUT_ROOT, cfg.name);
  fs.mkdirSync(outDir, { recursive: true });
  fs.mkdirSync(path.join(outDir, "offline"), { recursive: true });
  for (const entry of fs.readdirSync(outDir)) {
    if (entry.endsWith(".png")) fs.unlinkSync(path.join(outDir, entry));
  }
  activeOutDir = outDir;
  activeViewportName = cfg.name;
  const reqLog = [];
  currentReqLog = reqLog;
  const observations = [];
  const scenarios = [];
  const mockData = buildMockData(serverUrl);
  const initScript = buildInitScript(mockData);

  const obs = (scenario, event, data) => {
    observations.push({ ts: new Date().toISOString(), viewport: cfg.name, scenario, event, ...(data || {}) });
  };

  const summary = {
    viewport: cfg.name,
    ua: cfg.ua,
    dpr: cfg.dpr,
    width: cfg.width,
    height: cfg.height,
    scenarios,
    overallPass: false,
    liveData: { before: liveBefore, after: null, unchanged: false, guardError: null },
    generatedAt: new Date().toISOString(),
  };
  const writeSummary = () => {
    summary.generatedAt = new Date().toISOString();
    summary.overallPass =
      scenarios.length === 13 &&
      scenarios.every((s) => s.pass) &&
      summary.liveData.unchanged === true &&
      !summary.liveData.guardError &&
      !summary.bootError;
    fs.writeFileSync(path.join(outDir, "summary.json"), JSON.stringify(summary, null, 2));
    fs.writeFileSync(
      path.join(outDir, "observations.jsonl"),
      observations.map((o) => JSON.stringify(o)).join("\n") + (observations.length ? "\n" : ""),
    );
  };

  let page = null;
  let mockInfo = {};
  try {
    page = await launchChromium({
      width: cfg.width,
      height: cfg.height,
      dpr: cfg.dpr,
      mobile: cfg.mobile,
      userAgent: cfg.ua,
      profileDir: path.join("/tmp/opencode", `qa31-${cfg.name}-profile`),
    });
    await page.addInitScript(initScript);
    obs("0-boot", "start", { origin: serverUrl, ua: cfg.ua, dpr: cfg.dpr });
    await page.navigate(`${serverUrl}/library`, { settle: 1200 });

    const defs = [
      { id: "1-import", fn: scenarioImport },
      { id: "2-video-playback", fn: scenarioVideoPlayback },
      { id: "3-offline-download-play", fn: scenarioOffline },
      { id: "4-downloads-lazy-art", fn: scenarioLazyArt },
      { id: "5-lyrics-punctuation", fn: scenarioLyrics },
      { id: "6-playlist-scroll-restore", fn: scenarioScrollRestore },
      { id: "7-audio-regression", fn: scenarioAudioRegression },
      { id: "8-video-button", fn: scenarioVideoButton },
      { id: "9-video-hint-route", fn: scenarioVideoHintRoute },
      { id: "10-include-music-videos", fn: scenarioIncludeMusicVideos },
      { id: "11-downloaded-video-playback", fn: scenarioDownloadedVideo },
      { id: "12-fluid-hit-test", fn: scenarioFluidHitTest },
      { id: "13-idle-resume", fn: scenarioIdleResume },
    ];
    const ctx = { page, obs, cfg, outDir, origin: serverUrl, port: serverPort };
    for (const def of defs) {
      if (onlyScenario && !def.id.startsWith(onlyScenario)) continue;
      let result;
      try {
        obs(def.id, "scenario-start", {});
        result = await def.fn(ctx);
        result.pass = !!result.pass;
      } catch (err) {
        const message = String((err && err.stack) || err);
        obs(def.id, "exception", { error: message });
        let evidence = [];
        try {
          const name = `99-${def.id}-error.png`;
          await page.screenshot(path.join(outDir, name));
          evidence.push(name);
        } catch {
          /* screenshot failure must not mask the scenario error */
        }
        result = {
          id: def.id,
          name: def.id,
          pass: false,
          metrics: { error: message },
          evidence,
        };
      }
      scenarios.push(result);
      obs(def.id, "scenario-end", { pass: result.pass });
      writeSummary();
    }
    try {
      mockInfo = await page.evaluate(
        "(function () { try { return window.__mockInfo ? JSON.parse(JSON.stringify(window.__mockInfo())) : { unknown: window.__unknown || [] }; } catch (e) { return { error: String(e), unknown: [] }; } })()",
      );
    } catch (err) {
      mockInfo = { unknown: [], error: String(err) };
    }
    summary.consoleErrors = page.consoleErrors.slice(-30);
    summary.exceptions = page.exceptions.slice(-30);
  } catch (err) {
    const message = String((err && err.stack) || err);
    obs("0-boot", "fatal", { error: message });
    if (page) {
      try {
        await page.screenshot(path.join(outDir, "99-boot-fatal.png"));
      } catch {
        /* ignore */
      }
    }
    summary.bootError = message;
  } finally {
    if (page) {
      try {
        await page.close();
      } catch {
        /* ignore close errors */
      }
    }
  }

  const liveAfter = snapshotLive();
  const liveGuard = compareLive(liveBefore, liveAfter);
  summary.liveData.after = liveAfter;
  summary.liveData.unchanged = liveGuard.unchanged;
  summary.liveData.guardError = liveGuard.error;
  summary.mock = {
    unknown: (mockInfo && mockInfo.unknown) || [],
    imported: (mockInfo && mockInfo.imported) || {},
    downloads: (mockInfo && mockInfo.downloads) || {},
    importCalls: (mockInfo && mockInfo.importCalls) || [],
    playCalls: (mockInfo && mockInfo.playCalls) || [],
    pageCalls: (mockInfo && mockInfo.pageCalls) || [],
    queueCalls: (mockInfo && mockInfo.queueCalls) || [],
    resumeCalls: (mockInfo && mockInfo.resumeCalls) || [],
    seekCalls: (mockInfo && mockInfo.seekCalls) || [],
    idleEvents: (mockInfo && mockInfo.idleEvents) || [],
  };
  writeSummary();
  const requestsDoc = { viewport: cfg.name, ...summarizeRequests(reqLog, mockInfo) };
  fs.writeFileSync(path.join(outDir, "requests.json"), JSON.stringify(requestsDoc, null, 2));
  return summary;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
async function main() {
  if (!fs.existsSync(BUILD) || !fs.existsSync(path.join(BUILD, "index.html"))) {
    throw new Error("built app missing at " + BUILD);
  }
  if (!fs.existsSync(VIDEO_FIXTURE) || !fs.existsSync(AUDIO_FIXTURE)) {
    throw new Error("media fixtures missing in " + FIXTURES);
  }
  ensureArt();
  fs.mkdirSync(OUT_ROOT, { recursive: true });
  const liveBefore = snapshotLive();
  const server = await startServer();
  console.log(`[qa-3-1] server ${serverUrl} out=${OUT_ROOT}`);
  const results = [];
  try {
    const selected = VIEWPORTS.filter((v) => !onlyViewport || v.name === onlyViewport);
    for (const cfg of selected) {
      console.log(`[qa-3-1] === viewport ${cfg.name} ===`);
      const s = await runViewport(cfg, liveBefore);
      results.push(s);
      console.log(
        `[qa-3-1] ${cfg.name}: overallPass=${s.overallPass} ` +
          s.scenarios.map((x) => `${x.id}=${x.pass ? "PASS" : "FAIL"}`).join(" "),
      );
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
  const liveAfter = snapshotLive();
  const liveGuard = compareLive(liveBefore, liveAfter);
  const viewports = results.map((s) => ({
    viewport: s.viewport,
    overallPass: s.overallPass,
    scenarios: s.scenarios.map((x) => ({ id: x.id, pass: x.pass })),
  }));
  const overallPass =
    liveGuard.unchanged === true &&
    liveGuard.error === null &&
    viewports.length > 0 &&
    viewports.every((v) => v.overallPass === true);
  fs.writeFileSync(
    path.join(OUT_ROOT, "run-summary.json"),
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        liveBefore,
        liveAfter,
        liveUnchanged: liveGuard.unchanged,
        liveGuardError: liveGuard.error,
        overallPass,
        viewports,
      },
      null,
      2,
    ),
  );
  if (overallPass) {
    process.exit(0);
  }
  const reasons = [];
  if (liveGuard.error) reasons.push(`live guard: ${liveGuard.error}`);
  else if (liveGuard.unchanged !== true) reasons.push("live data changed or was not verified");
  if (!viewports.length) reasons.push("no viewports ran");
  for (const v of viewports) {
    if (v.overallPass === true) continue;
    const failed = v.scenarios.filter((s) => !s.pass).map((s) => s.id);
    reasons.push(
      `viewport ${v.viewport}: overallPass=false` +
        (failed.length ? ` (failed scenarios: ${failed.join(", ")})` : " (scenarios incomplete or live/boot check failed)"),
    );
  }
  console.error(`[qa-3-1] FAIL: ${reasons.join("; ")}`);
  process.exit(1);
}

main().catch((err) => {
  console.error("[qa-3-1] fatal:", err && err.stack ? err.stack : err);
  process.exit(1);
});
