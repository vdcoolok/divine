# QA 3.1 — Real-browser QA harness

Verifies YouTube playlist import, in-app video playback, offline MP4 download/playback, and related regressions against the built Divine web bundle in a real Chromium browser driven over the Chrome DevTools Protocol (CDP).

The harness does **not** launch the Tauri backend or make live YouTube/Spotify network calls. It:

- serves `apps/web/build` plus local media/art fixtures from a local HTTP server on `127.0.0.1` (ephemeral port), with byte-range (`206`) support for media and an `offline/` stream endpoint;
- injects a mock Tauri bridge (`window.__TAURI_INTERNALS__`) before app scripts run via `Page.addScriptToEvaluateOnNewDocument`, backed by a 150-track mock YouTube playlist (`youtube:PLDIoUOhQQPlWm_njQtKkNIk5RYSGgzomm`) and a 5-track `spotify:` regression playlist;
- drives Chromium directly from Node (`cdp.mjs`), captures screenshots, and logs DOM observations, console errors, page exceptions, and HTTP requests.

## Prerequisites

1. **Freshly built `apps/web/build` bundle for the exact tested HEAD.** The harness serves `apps/web/build` statically and never builds it; it aborts immediately if `apps/web/build/index.html` is missing. Build from the commit you intend to certify:
   ```sh
   npm --prefix apps/web run build
   ```
2. **Node.js with global `WebSocket`** (Node 22+; `cdp.mjs` uses the unflagged global `WebSocket` and was written for Node 26). No npm dependencies are installed for `qa-3-1.mjs` itself — it only uses Node built-ins.
3. **Chromium at `/usr/bin/chromium`** (hardcoded in `cdp.mjs`). Launched headless (`--headless=new --no-sandbox --disable-dev-shm-usage --disable-gpu --autoplay-policy=no-user-gesture-required --mute-audio`) with CDP debugging.
4. **ImageMagick `convert`** on `PATH` to generate 10 gradient JPEG thumbnails into `apps/web/qa-3-1/art/` (skipped for files that already exist and exceed 500 bytes).
5. **Media fixtures** present at `.swarm/tmp/qa-3-1/fixtures/video.mp4` and `.swarm/tmp/qa-3-1/fixtures/audio.m4a` (resolved from the repo root, not the current directory). Startup fails if either is missing. `video.mp4` is also the payload copied to disk for mock downloads.
6. **`yt-dlp`** installed on `PATH` for validating native YouTube stream resolution outside the mock bridge. The QA harness itself does not invoke `yt-dlp`: in-browser stream URLs come from the mock Tauri bridge and point to local `/media/video.mp4` and `/media/audio.m4a` fixtures.
7. **Optional Xvfb.** Not needed for the default run because Chromium runs with `--headless=new`. Xvfb (or another X server) is only required if you modify the launch flags in `cdp.mjs` to run headed on a machine without a display.

### Isolation of app data

- Chromium runs with a throwaway profile at `/tmp/opencode/qa31-<viewport>-profile`, which `cdp.mjs` deletes and recreates on every viewport run.
- Mock Tauri state (imports, downloads, settings) lives in the page's JS memory, `localStorage`, and `sessionStorage`; downloaded MP4s are written under the QA output directory (`<out>/<viewport>/offline/`), never to a real app data directory.
- If you additionally run a real Tauri binary against the built frontend, isolate it with scratch `XDG_DATA_HOME`, `XDG_CONFIG_HOME`, and `XDG_CACHE_HOME` directories so it never opens the live profile.

## Running

Run from the repository root:

```sh
node apps/web/qa-3-1/qa-3-1.mjs
```

### Options

| Flag | Default | Behavior |
|------|---------|----------|
| `--out <dir>` | `apps/web/qa-3-1/out` | Root output directory. Resolved with `path.resolve(process.cwd(), value)`, so pass an absolute path if running from outside the repo root. |
| `--only mobile\|desktop` | both | Runs only the named viewport (otherwise `mobile` then `desktop`, sequentially). |
| `--scenario <prefix>` | all | Runs only scenario ids starting with the given prefix (for example `--scenario 3-offline` or `--scenario 1-`). |

Exit code is `0` when `overallPass` is true, `1` otherwise. On failure it prints `[qa-3-1] FAIL: ...` to stderr listing the live-guard error, missing viewports, or failing viewport/scenario ids. Fatal startup/runtime errors print `[qa-3-1] fatal: ...` and exit `1`.

> Note on `--scenario`: per-viewport `overallPass` in `summary.json` requires `scenarios.length === 7`, so `--scenario` runs always report `overallPass=false` and exit `1` even when every selected scenario passes. Use `--scenario` for debugging individual scenarios and a full run for pass/fail gating. `--only` can still exit `0` as long as all 7 scenarios pass on each selected viewport and the live-data guard passes.

For a quick console summary of an existing run (reads `apps/web/qa-3-1/out/mobile/summary.json` and `desktop/summary.json` from the current directory):

```sh
node apps/web/qa-3-1/summarize.mjs
```

`summary.json` is authoritative for metrics; `summarize.mjs` prints `pass` reliably but some of its brief-metric field lookups predate the current metric shapes and may print `undefined` for those fields.

## Viewports

Each viewport runs in its own freshly launched Chromium instance with `Emulation.setDeviceMetricsOverride` and `Emulation.setUserAgentOverride`:

| Name | Size | DPR | Mobile flag | User agent / platform |
|------|------|-----|-------------|-----------------------|
| `mobile` | 390×844 | 2 | `mobile: true` | `Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36`, platform `Linux armv8l` |
| `desktop` | 1280×800 | 1 | `mobile: false` | `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36`, platform `Linux x86_64` |

Both viewports use `acceptLanguage: "en-US,en;q=0.9"` and start at `<origin>/library` with `onboarding_done: true`, `show_lyrics: true`, and guest mode seeded.

## Strict live-data guard

The guard hardcodes `/home/vd/.local/share/com.divine.music` and monitors two files: `library.db` and `auth.json`.

- Before starting the HTTP server or any browser, `snapshotLive()` records `present`, `size`, and a SHA-256 hash of each file's contents (or an `error` string such as `"absent"` or the read error message).
- After each viewport finishes, the guard re-reads both files and compares them against the run's initial snapshot; a final comparison also runs after all viewports complete.
- The guard **fails** if either file is **absent**, **unreadable** (missing snapshot or failed read, before or after), or **hash-mismatched** (`sha256` differs between before and after). Size is recorded for inspection, not compared separately.
- Results are stored per viewport under `summary.liveData` (`before`, `after`, `unchanged`, `guardError`) and globally in `run-summary.json` (`liveBefore`, `liveAfter`, `liveUnchanged`, `liveGuardError`). Any guard failure forces `overallPass=false` and exit code `1`.

## Output locations

With the default `--out` (run from repo root):

- `apps/web/qa-3-1/out/mobile/`
- `apps/web/qa-3-1/out/desktop/`
- `apps/web/qa-3-1/out/run-summary.json`

Each viewport directory contains:

- `summary.json` — viewport config, per-scenario `{ id, name, pass, metrics, evidence }`, `overallPass`, `liveData`, `consoleErrors` (last 30), `exceptions` (last 30), `bootError` (if boot threw), and `mock` call logs. Rewritten after every scenario and at the end of the viewport.
  - `overallPass` requires all 7 scenarios present and passing, `liveData.unchanged === true`, no `liveData.guardError`, and no `bootError`. `consoleErrors`, `exceptions`, and `mock.unknown` are recorded for inspection but do not directly gate `overallPass`.
- `observations.jsonl` — timestamped JSON lines for boot, scenario start/end, result payloads, and exceptions (plus a `restore-detail` trace for scroll restore).
- `requests.json` — full HTTP request log with Range headers and status codes, plus grouped `mediaRequests`, `offlineRequests`, `downloads`, art hit counts, and mock invoke summaries.
- `offline/` — MP4 files written by the mock download endpoint (`POST /__download` copies the `video.mp4` fixture here with a sanitized title-based name). Served back to the app under `/offline/<file>`.
- Screenshots:
  - `01-import-playlist.png`
  - `02-video-a.png`, `02-video-b.png`
  - `03-downloads-offline.png`, `03-offline-play.png`
  - `04-downloads.png`, `04-library.png`
  - `05-lyrics-mid.png` (only captured if the mid-sweep condition is reached), `05-lyrics-final.png`
  - `06-playlist-restored.png`
  - `07-audio-player.png`
  - `99-<scenario-id>-error.png` on a scenario exception, or `99-boot-fatal.png` on boot failure.

Existing `*.png` files directly inside a viewport directory are deleted when that viewport starts; `offline/`, `summary.json`, and other files are overwritten or left in place.

`run-summary.json` at the root of `--out` contains `generatedAt`, `liveBefore`, `liveAfter`, `liveUnchanged`, `liveGuardError`, `overallPass`, and `viewports` (`{ viewport, overallPass, scenarios: [{ id, pass }] }` for each executed viewport).

## What it verifies

Each scenario catches exceptions, records an error screenshot, marks `pass: false`, and lets the remaining scenarios continue.

### Seven scenarios per viewport

| ID | Name | Pass criteria |
|----|------|---------------|
| `1-import` | YouTube playlist import via UI | Opens the Add playlist dialog, selects the `YouTube` tab, submits the YouTube playlist URL (`https://youtube.com/playlist?list=PLDIoUOhQQPlWm_njQtKkNIk5RYSGgzomm&si=abc123`), navigates to `/playlist/youtube:PLDIoUOhQQPlWm_njQtKkNIk5RYSGgzomm`, shows title containing `Songs 2027`, owner `Chillax`, a `YouTube` label, ≥100 rendered rows, ≥1 loaded visible row art, 0 broken visible row arts, and an `import_playlist` call for the YouTube playlist id. |
| `2-video-playback` | YouTube video playback renders frames in video stage | Clicks the first row and opens `/player`. Video element is inside `.video-stage`, `readyState >= 2`, dimensions > 0, not paused, `src` contains `/media/video.mp4`, `currentTime` advances by ≥0.5s over the 1.5s sample interval, mean luma >10 in both 64×36 canvas samples, and frame mean-abs-diff >0.5 between samples. |
| `3-offline-download-play` | Video download + offline playback through local /offline stream proxy | On the download manager, queues a row download and waits for a `completed` entry, an `.is-offline` row, and an `.mp4` file >100 KB on disk under `<out>/<viewport>/offline/`. Then blocks `/media/*` via CDP `Network.setBlockedURLs`, replays the track, and requires playback from `/offline/` with `advance >= 0.5`, `readyState >= 2`, `videoWidth > 0`, no media error, ≥1 Range `206` response from `/offline/`, and zero new `/media/` requests. |
| `4-downloads-lazy-art` | Download manager lazy-loads row art; library covers show art | Download manager renders ≥100 rows/images with all images start lazy; the Fluid page-snapshot band may eager-load up to 16 visible images while off-screen images stay lazy, art HTTP requests during the page `< rows / 2`, fewer images loaded than total rows, and all in-view images loaded. Library renders ≥2 entries and all visible covers loaded. |
| `5-lyrics-punctuation` | Lyrics word highlight advances through commas to final word | Plays the first track (with pre-seeded word-by-word lyrics cache containing `"Now, now, cow, now, now"`), seeks video to 1.6s, samples the active line's lit/dim/glow masks for up to 10s, and requires all non-whitespace chars fully lit (`maxFully === totalChars`), active-line reveal never dropping by >1, every comma revealed, max gap between consecutive char reveals ≤1.5s, progress duration between 0.3s and 6.5s, reaching word index ≥4, and either ≥2 distinct active lyric row indices or nonzero lyric scroll movement. |
| `6-playlist-scroll-restore` | Playlist scroll restore after player + active row overlay bars | Scrolls the playlist scroller to `min(900, maxScroll)` and waits for scroll anchoring to settle, clicks a visible row, opens and closes the player back to `/playlist/...`, and requires `savedOffset > 100`, settled scroll within 120px of `savedOffset` (tolerance accounts for post-restore fluid action-bar reflow/scroll anchoring; exact restore target is recorded separately in `metrics.restoreSetTarget`), an `.active-track` row with a visible `.pl-art-active` overlay, and exactly 3 equalizer bars that animate (non-`none` animation name/duration or changing transforms). |
| `7-audio-regression` | Audio playback regression (audio element, no video stage, layout intact) | Plays the `spotify:` audio regression playlist and verifies playback goes through a captured `new Audio()` element (hooked `window.Audio`), `src` contains `/media/audio.m4a`, `currentTime` advances ≥0.5s, `paused === false`, `readyState >= 2`, no `.video-stage` or `.video-stage video` or any `<video>` in the DOM, `.player-view` rect fits inside the viewport (within 2–3px slack) with visible buttons, and the last `play_track` call had `source === "spotify"` with a `/media/audio.m4a` URL. |

### Nine targeted checks covered by the run

Alongside the scenario-level gates above, these nine targeted assertions are checked inside the scenarios and recorded in `summary.json` / `requests.json`:

1. **YouTube source & owner labeling on import** — playlist view text matches `/YouTube/i` and contains `Chillax`, and decoded route matches `/playlist/<youtube playlist id>` (`1-import`).
2. **Zero broken visible row artwork after import** — visible row `img` elements that have completed loading have `naturalWidth > 0` (`brokenVisibleRowArts === 0`), with at least one loaded visible thumbnail (`1-import`).
3. **Real changing video pixels, not a blank or frozen frame** — both frame samples exceed the luma floor (`meanLuma > 10`) and consecutive samples differ (`frameMeanAbsDiff > 0.5`), inside `.video-stage` (`2-video-playback`).
4. **Offline playback network isolation under blocked remote streams** — with `*://127.0.0.1:<port>/media/*` and `*://localhost:<port>/media/*` blocked in Chromium, playback still advances from `/offline/` URLs, served via HTTP `206` partial-content Range responses, with `mediaRequestsDeltaAfterBlock === 0` (`3-offline-download-play`, `metrics.server` and `requests.json`).
5. **Download-manager art request budget** — `/art/` request count during the download-manager visit is strictly below half the rendered row count (`artDuringDl < dm.rows / 2`), proving off-screen rows did not all fetch art (`4-downloads-lazy-art`).
6. **Library cover continuity after visiting downloads** — navigating to `/library` still renders ≥2 entries (`library.entries`) and loads all visible cover images (`visibleCoversLoaded === visibleCovers`) (`4-downloads-lazy-art`).
7. **Comma and punctuation lyric sweep continuity** — commas in `"Now, now, cow, now, now"` are never skipped or left permanently unlit: every comma's first reveal time is non-null (`commaContinuity` true), `maxCharGap <= 1.5s`, and `maxDrop <= 1` across active/sung samples (`5-lyrics-punctuation`, `metrics.commas`, `metrics.maxCharGap`, `metrics.maxDrop`).
8. **Programmatic restore target vs settled offset trace** — the first programmatic `scrollTop` assignment on `.content` during player close (`metrics.restoreSetTarget`, `metrics.restoreSetDelta`) and any subsequent layout shift (`metrics.layoutShiftAfterRestore`) are captured in `summary.json` and `observations.jsonl` (`6-playlist-scroll-restore`), so restore failures can be distinguished from post-restore reflow.
9. **Non-YouTube playback routing isolation** — the audio regression scenario asserts `playCalls` last entry routes to `/media/audio.m4a` with `source: "spotify"` and `mock.unknown` records any Tauri commands the mock bridge did not recognize (recorded in `summary.mock.unknown` and `requests.json` `mock.unknown`) (`7-audio-regression`).
