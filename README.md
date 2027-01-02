<p align="center">
  <img src="apps/web/public/DivineGithubBanner.png" alt="Divine banner" width="100%" />
</p>

<h1 align="center">Divine</h1>

<p align="center">
  <b>All the love for music, in one app.</b><br/>
  YouTube Music, Spotify, and your downloads in a single, native-feeling player.
</p>

<p align="center">
  <a href="https://github.com/vdcoolok/divine/releases/latest"><img src="https://img.shields.io/github/v/release/vdcoolok/divine?style=flat-square&color=7C3AED&label=release" alt="Latest release" /></a>
  <img src="https://img.shields.io/badge/platform-Linux%20%C2%B7%20Windows%20%C2%B7%20macOS%20%C2%B7%20Android%20%C2%B7%20iOS-7C3AED?style=flat-square" alt="Platforms: Linux, Windows, macOS, Android, iOS" />
  <img src="https://img.shields.io/badge/Tauri-2-24C8D8?style=flat-square&logo=tauri&logoColor=white" alt="Tauri 2" />
  <img src="https://img.shields.io/badge/Svelte-5-FF3E00?style=flat-square&logo=svelte&logoColor=white" alt="Svelte 5" />
  <img src="https://img.shields.io/badge/Rust-2024-000000?style=flat-square&logo=rust&logoColor=white" alt="Rust 2024" />
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-LGPL--3.0-2563EB?style=flat-square" alt="LGPL-3.0 license" /></a>
</p>

<p align="center">
  <a href="#install">Install</a> &nbsp;·&nbsp;
  <a href="#features">Features</a> &nbsp;·&nbsp;
  <a href="#screenshots">Screenshots</a> &nbsp;·&nbsp;
  <a href="#build-from-source">Build from source</a> &nbsp;·&nbsp;
  <a href="#scope--known-limits">Scope</a>
</p>

---

## Why Divine

Divine puts every place you listen into one player. Search and play from YouTube Music and Spotify, import your Spotify and YouTube Music playlists, like what you love, and take it all offline — with synced lyrics, a real equalizer, and a mini player that follows you across desktop and mobile. You can also import regular YouTube playlists and single videos, play them in-app, and download them offline as MP4.

It's built on **Tauri 2**, **Svelte 5**, and **Rust**: a small native shell, a fast web UI, and one shared codebase for every platform.

## Features

| | |
|---|---|
| **All your music in one queue** | Sign in to YouTube Music and Spotify, import playlists, and play across sources without switching apps. |
| **YouTube videos** | Import regular YouTube playlists and single videos, play them in-app with a video stage, and download them offline as MP4. Video downloads are muxed MP4 (prefers 360p, audio+video combined); the 96/160/320 kbps quality setting applies to audio tracks. |
| **Offline downloads** | Save individual tracks or an entire playlist at 96, 160, or 320 kbps. Pause, resume, retry, and clear downloads from the built-in manager — downloaded tracks play from disk with no connection. |
| **Lyrics that keep up** | Time-synced lyrics, word-by-word highlighting, per-track offset tuning, and multiple lyric sources. |
| **Real player controls** | 10-band equalizer with 17 presets, tone pad, channel balance, playback speed, 8D audio, queue management, and skip and play controls. |
| **Bit-perfect audio path** | Output device selection, PCM mode and sample-rate policy, USB DAC preference, DSD64–512 playback pipeline, six-stage pipeline inspector, and bit-perfect DSP bypass. |
| **Lyrics engine** | Provider catalog with ordering and enable/disable, syllable-sync preference, word-by-word highlighting, global and per-track offset tuning, translation language, and multiple lyric sources. |
| **Scrobbling and presence** | Last.fm/Libre.fm, ListenBrainz, and Resonance scrobbling with a durable outbox, configurable thresholds, now-playing updates, and Discord Rich Presence previews. |
| **Proxy, addons, and remote libraries** | Stream quality policies, HTTP/HTTPS/SOCKS5 proxy resolution, WebDAV and SMB library settings, validated addon sources, and a resolved source registry. |
| **Backup and restore** | Versioned JSON backup export/import for settings and listening stats with secrets stripped, plus settings-only export and local library/cache controls. |
| **A mini player that stays out of the way** | A bottom pill on mobile, a side rail on desktop: artwork, title, artist, transport controls, and a spinning vinyl disc swap when the track changes. |
| **Adapts to the artwork** | Background palette sampled from the current cover, optional surface blur, reduced-motion mode, and a home layout you can reorder. |
| **Library and listening stats** | Liked songs, playlists, artists, albums, recent history, search, and listening stats in your profile. |
| **Built-in updates** | In-app update checks with direct download and install on Linux AppImage and Android APK builds. |
| **Android TV mode** | Auto-detected 10-foot interface with D-pad spatial focus, remote media keys, on-screen keyboard, and a Leanback launcher banner. |

## Screenshots

<p align="center">
  <img src="docs/screenshots/desktop-home.png" alt="Divine Home on desktop" width="49%" />
  <img src="docs/screenshots/desktop-player-lyrics.png" alt="Divine player with synced lyrics on desktop" width="49%" />
  <img src="docs/screenshots/desktop-library.png" alt="Divine Library on desktop" width="49%" />
  <img src="docs/screenshots/desktop-settings.png" alt="Divine Settings on desktop" width="49%" />
</p>

<p align="center">
  <img src="docs/screenshots/mobile-home.jpg" alt="Divine Home on Android" width="18%" />
  <img src="docs/screenshots/mobile-player-lyrics.jpg" alt="Divine player and lyrics on Android" width="18%" />
  <img src="docs/screenshots/mobile-library-profile.jpg" alt="Divine Library profile on Android" width="18%" />
  <img src="docs/screenshots/mobile-playlist.jpg" alt="Divine playlist view on Android" width="18%" />
  <img src="docs/screenshots/mobile-settings.jpg" alt="Divine Settings on Android" width="18%" />
</p>

## Install

Grab the latest build from **[Releases](https://github.com/vdcoolok/divine/releases/latest)**.

| Platform | Format |
|---|---|
| **Linux** | `.AppImage` (portable) or `.deb` |
| **Windows** | NSIS `.exe` installer |
| **Android** | `Divine-Android.apk` (arm64 phones) and `Divine-Android-TV.apk` (arm64 + armv7 Android TV), sideloadable |
| **macOS** | `.dmg` |
| **iOS** | Unsigned `.ipa` — sideload or sign with your own Apple ID |

## Build from source

### Prerequisites

- **Bun** — installs and builds the Svelte frontend.
- **Rust** — stable toolchain with edition 2024 support.
- **Tauri 2 system dependencies** for your platform.
- **Linux AppImage** — `patchelf` on `PATH` so the GStreamer plugins and helpers used for in-app audio playback are bundled.
- **Android** — Android SDK, NDK, and the `aarch64-linux-android` and `armv7-linux-androideabi` Rust targets.
- **iOS** — macOS with Xcode, CocoaPods, and the `aarch64-apple-ios` Rust target.

### Run in development

```bash
(cd apps/web && bun install)
cargo install tauri-cli --version "^2"
cargo tauri dev
```

The Tauri CLI starts Vite from `apps/web` through `beforeDevCommand` in `src-tauri/tauri.conf.json`.

### Build a release

```bash
./build.sh               # menu of targets supported by this host
./build.sh android linux # build specific targets
./build.sh all           # everything this host can build
./build.sh --list        # show targets and host support
```

Artifacts land in `dist/`, per-target logs in `.build-logs/`. Targets build in parallel by default (`-j 1` or `--no-parallel` to serialize). Unchanged frontend and target inputs are skipped via build stamps; `--force` rebuilds everything and `--full-opt` switches to the full-LTO profile.

Host support: Linux and Android build on Linux, Windows builds natively or cross-compiles from Linux via `cargo-xwin` + NSIS under Wine (installed automatically), macOS builds on macOS, and iOS builds on macOS with Xcode.

Single manual build:

```bash
(cd apps/web && bun run build)
cargo build --release -p divine --features tauri/custom-protocol
```

## Live YouTube video playback

Live YouTube video playback uses the `yt-dlp` CLI. Divine looks for it in this order:

1. The `DIVINE_YTDLP` environment variable, pointing at a `yt-dlp` executable.
2. A `yt-dlp` binary (`yt-dlp.exe` on Windows) placed beside the Divine executable.
3. `yt-dlp` on `PATH`.

Install commands per platform:

```bash
# Linux and macOS
pipx install yt-dlp        # or: pip install yt-dlp

# macOS (Homebrew)
brew install yt-dlp

# Windows
winget install yt-dlp      # or: choco install yt-dlp
scoop install yt-dlp
```

On Android, YouTube tracks stream audio in-app through the same YouTube audio resolver as YouTube Music, and offline MP4 downloads run on-device through the bundled local downloader (`youtubedl-android` with FFmpeg). Android has no live in-app video playback: download a YouTube video track to watch it offline. The `yt-dlp` lookup above applies to desktop live playback.

Without yt-dlp — or if yt-dlp fails or its returned URL fails probing — Divine falls back to its built-in InnerTube resolver and then to the YouTube audio stream, so playback continues audio-only even when video resolution fails. Live video playback is therefore not guaranteed without yt-dlp.

## Scope & known limits

- **Spotify streams** use Spotify preview URLs when available and fall back to a matched YouTube Music stream.
- **YouTube videos** import from regular YouTube playlists or single video links/IDs (`youtube:`), play in-app with a video stage, and download offline as muxed MP4 (prefers 360p, audio+video combined). Live video playback relies on `yt-dlp`; without it Divine falls back to the InnerTube resolver and then to the audio stream — see [Live YouTube video playback](#live-youtube-video-playback). The 96/160/320 kbps quality setting applies to audio tracks.
- **Android downloads**: YouTube tracks stream audio in-app and download offline as MP4 using the bundled local downloader (`youtubedl-android` with FFmpeg). Android has no live in-app video stage — download a video track to watch it offline.
- **Local files**: the local provider crate scans MP3, FLAC, OGG, WAV, M4A, and AAC directories, but the app does not expose a folder picker yet.
- **iOS builds** are unsigned IPAs; signing is up to you (AltStore, Sideloadly, or your Apple ID).

## Contributing

PRs and issues are welcome. I'm an active developer — expect a reply within a couple of hours. :]

## License

Divine is released under the **GNU Lesser General Public License v3.0** (LGPL-3.0-only). See [LICENSE](LICENSE) for the full text.

Android builds bundle `youtubedl-android` 0.17.2 (library and FFmpeg), which is licensed under GPL-3.0.
