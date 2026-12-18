<p align="center">
  <img src="apps/web/public/DivineGithubBanner.png" alt="Divine banner" width="100%" />
</p>

<h1 align="center">Divine</h1>

<p align="center">All the love for music, in one app.</p>

<p align="center">
  <img src="https://img.shields.io/badge/platform-Linux%20%7C%20Windows%20%7C%20macOS%20%7C%20Android%20%7C%20iOS-7C3AED?style=flat-square" alt="Platforms: Linux, Windows, macOS, Android, iOS" />
  <img src="https://img.shields.io/badge/Tauri-2-24C8D8?style=flat-square&logo=tauri&logoColor=white" alt="Tauri 2" />
  <img src="https://img.shields.io/badge/Svelte-5-FF3E00?style=flat-square&logo=svelte&logoColor=white" alt="Svelte 5" />
  <img src="https://img.shields.io/badge/Rust-2024-000000?style=flat-square&logo=rust&logoColor=white" alt="Rust 2024" />
  <img src="https://img.shields.io/badge/version-1.0.0-6D28D9?style=flat-square" alt="Version 1.0.0" />
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-LGPL--3.0-2563EB?style=flat-square" alt="LGPL-3.0 license" /></a>
</p>

## What it is

**One library, wherever you listen.** Divine pulls Spotify, YouTube Music, and local files into a single music player for Linux, Windows, macOS, Android, and iOS. A playlist can move from a studio track to a live cut without leaving the app.

**The player does the quiet work.** Lyrics stay in step with offset control and word-level timing when you want it. The queue prefetches the next track before the current one ends. A 10-band equalizer, playback speed, 8D audio, and a background palette sampled from the current album art sit one tap away.

**Built on a lean stack.** A Svelte 5 and Vite frontend talks to a Rust workspace over Tauri 2 commands, so desktop and mobile share the same library, player, and lyric engine.

## Screenshots

Desktop views:

<p align="center">
  <img src="docs/screenshots/desktop-home.png" alt="Divine Home on desktop" width="49%" />
  <img src="docs/screenshots/desktop-player-lyrics.png" alt="Divine player with synced lyrics on desktop" width="49%" />
</p>
<p align="center">
  <img src="docs/screenshots/desktop-library.png" alt="Divine Library on desktop" width="49%" />
  <img src="docs/screenshots/desktop-settings.png" alt="Divine Settings on desktop" width="49%" />
</p>

Android views:

<p align="center">
  <img src="docs/screenshots/mobile-home.jpg" alt="Divine Home on Android" width="18%" />
  <img src="docs/screenshots/mobile-player-lyrics.jpg" alt="Divine player and lyrics on Android" width="18%" />
  <img src="docs/screenshots/mobile-library-profile.jpg" alt="Divine Library profile on Android" width="18%" />
  <img src="docs/screenshots/mobile-playlist.jpg" alt="Divine playlist view on Android" width="18%" />
  <img src="docs/screenshots/mobile-settings.jpg" alt="Divine Settings on Android" width="18%" />
</p>

## Features

### Playback

Queue handling and audio processing run through a shared Web Audio graph:

- **Queue prefetching**: preloads stream URLs for upcoming tracks so track changes do not wait on the network.
- **Playback speed**: Slowed at 0.85x, Normal at 1x, Sped Up at 1.15x, and Nightcore at 1.3x.
- **8D audio**: applies a moving stereo pan around the listener.
- **Equalizer**: 10 bands from 60 Hz to 16 kHz with presets and manual gain control.
- **Crossfade and gapless playback**: blends the end of one track into the next, or plays consecutive tracks without a gap.
- **Volume normalization**: evens out loudness between tracks.
- **Sleep timer**: stops playback after the selected duration.

### Lyrics

Lyrics come from eight public providers and follow playback in real time:

- **Provider fallback and picker**: queries YouTube Music, SimpMusic, LRCLIB, Zing MP3, NetEase Cloud Music, QQ Music, Kugou Music, and Lyrics.ovh, and lets you choose a source per track.
- **Timing controls**: ships with a 750 ms default offset and shifts lyrics by 0.25 s or 0.5 s in either direction.
- **Word-by-word highlighting**: optional word-level fill, off by default.
- **Reading aids**: active line scaling, RTL script support, instrumental section markers, and configurable alignment, line gap, and weight.

### Library and discovery

Library data, search, and playlists share one SQLite store and a consistent set of views:

- **Home**: hero, playlists, recently played, and featured sections arranged as a bento grid on desktop, with section order, visibility, and span controls under **Settings > Customize**.
- **Search**: finds tracks across connected providers and starts playback from the results.
- **Library**: collects playlists, liked tracks, and account data, with a profile banner that opens listening stats.
- **Playlists**: create, edit, and import playlists, then pin the ones you use most under **Settings > Customize**.

### Appearance

The interface adapts from phone portrait and landscape layouts to fullscreen desktop:

- **Dot Dark theme**: dark palette paired with a blurred dynamic background whose colors are sampled from the current album art.
- **Layout controls**: card size and scale, density, columns, hero and disc sizes, playlist style, and portrait and landscape lyric layouts.
- **Comfort options**: compact mode, mini player, lyrics panel toggle, backdrop blur, background opacity, and reduced motion.
- **Interaction details**: edge-anchored drawers, dock navigation, and overlays that close on Escape.

### Sync and data

Accounts, settings, and library state stay in sync across views:

- **Sign-in options**: continue with Google, continue with Spotify, or use guest mode.
- **Provider sync**: connect Spotify and YouTube Music under **Settings > Services**, import playlists, and run manual or automatic sync.
- **Local storage**: interface preferences live in local storage, while the library and settings persist in SQLite.
- **Storage panel**: shows cache size and clears cached data.

### Scope

Divine is a focused player, and a few edges are still open:

- **Spotify streams**: use Spotify preview URLs when available and fall back to a matched YouTube Music stream.
- **Local files**: the provider crate reads local tracks from MP3, FLAC, OGG, WAV, M4A, and AAC files, but the app does not include a folder picker yet.
- **Offline downloads**: download quality and auto-download settings exist in Storage, but downloading tracks for offline use is not implemented.
- **Platform builds**: `./build.sh` builds Linux, Windows, macOS, Android, and iOS locally, running supported targets in parallel and collecting artifacts in `dist/`. Android targets `aarch64`, and the iOS artifact is an unsigned IPA for sideloading and signing with your own Apple ID.

## Get started

### Prerequisites

Install these tools before building from source:

- **Bun**: installs and runs the Svelte frontend.
- **Rust**: a stable toolchain with edition 2024 support.
- **Tauri 2 system dependencies**: the platform packages listed in the Tauri documentation for Linux, Windows, or macOS.
- **Linux AppImage bundling**: `patchelf` on `PATH` so the GStreamer plugins and helpers needed for in-app audio playback are bundled.
- **Android builds**: the Android SDK, NDK, and the `aarch64-linux-android` Rust target.
- **iOS builds**: a macOS host with Xcode, CocoaPods, and the `aarch64-apple-ios` Rust target.

### Run from source

From the repository root:

```bash
(cd apps/web && bun install)
cargo install tauri-cli --version "^2"
cargo tauri dev
```

The Tauri CLI starts the Vite dev server from `apps/web` through the `beforeDevCommand` in `src-tauri/tauri.conf.json`.

### Build for release

Run the local release builder from the repository root:

```bash
./build.sh
```

With no arguments, `./build.sh` detects which targets the current host can build and shows a menu. Pass targets directly to skip the menu, or use `all` to build every supported target:

```bash
./build.sh android
./build.sh android linux
./build.sh all
./build.sh --list
```

Supported targets build in parallel, with per-target logs in `.build-logs/` and artifacts copied to `dist/`. Use `-j 1` or `--no-parallel` to run target builds sequentially.

To keep local builds quick, `./build.sh` skips the frontend build and each target when their inputs are unchanged, reuses the Cargo and Bun caches, uses lld for Linux linking, and compiles with thin LTO and 16 codegen units by default. Pass `--force` to disregard cached stamps or `--full-opt` to use the slower full-LTO release profile.

Target support depends on the host: Linux builds on Linux, Windows builds on Windows, macOS builds on macOS, Android builds on Linux or macOS, and iOS builds on macOS with Xcode. iOS produces an unsigned IPA that AltStore, Sideloadly, or your own Apple ID signing can install.

For a single manual build, compile the frontend and Rust binary directly:

```bash
(cd apps/web && bun run build)
cargo build --release -p divine --features tauri/custom-protocol
```

### Use it

A first session follows this path:

1. Launch Divine and select **Continue as guest**, **Continue with Google**, or **Continue with Spotify**.
2. Pick a track from **Home** or **Search** and start playback.
3. Open the player to adjust lyrics offset, playback speed, 8D audio, equalizer bands, or the sleep timer.
4. Connect accounts and start a sync under **Settings > Services**.

## Configuration

Divine keeps state in three places:

- **Interface preferences**: stored in `localStorage` under `divine.preferences.v1`, covering layout, lyric display, and visual options.
- **Library and settings**: stored in the SQLite database at `~/.local/share/com.divine.music/library.db` on Linux and in the matching app data directory on other platforms.
- **Provider accounts**: authorized through backend login commands in the login screen or under **Settings > Services**.

## Project structure

Workspace layout:

```text
apps/web/                      Svelte 5 frontend built with Vite 6
  src/lib/components/          Home, Library, Player, Settings, Playlist, Search views
  src/lib/player.ts            HTMLAudioElement and Web Audio graph
  src/lib/lyrics.ts            Lyric fetching, parsing, and timing
  src/lib/preferences.ts       Versioned local UI preferences
  src/lib/backgroundPalette.ts Album art color extraction
  public/                      Static assets, including the README banner
crates/divine-core/            SQLite library, models, settings, sync state
crates/divine-audio/           Playback state machine and queue metadata
crates/divine-providers/       Spotify, YouTube Music, local files, lyrics, sync
src-tauri/                     Tauri entrypoint, commands, login, stream proxy
docs/screenshots/              Images used in this README
build.sh                       Local parallel builder for Linux, Windows, macOS, Android, and iOS
```

## License

Divine is released under the GNU Lesser General Public License v3.0 (LGPL-3.0-only). See [LICENSE](LICENSE) for the full text.
