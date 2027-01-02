#!/usr/bin/env bash
set -Eeuo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT"

DIST="$ROOT/dist"
LOGDIR="$ROOT/.build-logs"
STAMPDIR="$LOGDIR/stamps"
TAURI_OVERRIDE="$LOGDIR/tauri-no-frontend.json"
CARGO_TARGET="${CARGO_TARGET_DIR:-$ROOT/target}"
ALL_TARGETS=(android linux ios macos windows)
MENU_TARGETS=(android linux ios macos windows)
REASON=""
TARGET="${TARGET:-}"
FORCE=0
FULL_OPT=0
CARGO_XWIN_BIN=""
WINDOWS_NSIS_BIN=""

IS_TTY=0
if [ -t 1 ] && [ "${TERM:-dumb}" != "dumb" ]; then
  IS_TTY=1
fi

if [ "$IS_TTY" = "1" ]; then
  C_RESET=$'\033[0m'
  C_BOLD=$'\033[1m'
  C_DIM=$'\033[2m'
  C_RED=$'\033[31m'
  C_GREEN=$'\033[32m'
  C_YELLOW=$'\033[33m'
  C_BLUE=$'\033[34m'
  C_MAGENTA=$'\033[35m'
  C_CYAN=$'\033[36m'
  C_GRAY=$'\033[90m'
  C_BRED=$'\033[91m'
  C_BGREEN=$'\033[92m'
  C_BYELLOW=$'\033[93m'
  C_BCYAN=$'\033[96m'
else
  C_RESET=""
  C_BOLD=""
  C_DIM=""
  C_RED=""
  C_GREEN=""
  C_YELLOW=""
  C_BLUE=""
  C_MAGENTA=""
  C_CYAN=""
  C_GRAY=""
  C_BRED=""
  C_BGREEN=""
  C_BYELLOW=""
  C_BCYAN=""
fi

export CARGO_TERM_PROGRESS_WHEN="${CARGO_TERM_PROGRESS_WHEN:-always}"
export CARGO_TERM_PROGRESS_INTERVAL="${CARGO_TERM_PROGRESS_INTERVAL:-0.5}"
export CARGO_TERM_PROGRESS_WIDTH="${CARGO_TERM_PROGRESS_WIDTH:-40}"

TUI_ACTIVE=0
T_START=0
FRONT_PID=""
declare -A PIDS=()

cleanup_screen() {
  if [ "$TUI_ACTIVE" = "1" ]; then
    printf '\033[?25h\033[?1049l'
    TUI_ACTIVE=0
  fi
}

fmt_duration() {
  local s="$1"
  [ "$s" -lt 0 ] && s=0
  if [ "$s" -lt 60 ]; then
    printf '%ds' "$s"
  elif [ "$s" -lt 3600 ]; then
    printf '%dm %02ds' $((s / 60)) $((s % 60))
  else
    printf '%dh %02dm' $((s / 3600)) $(((s % 3600) / 60))
  fi
}

render_bar() {
  local pct="$1" width="$2" color="$3"
  [ "$pct" -lt 0 ] && pct=0
  [ "$pct" -gt 100 ] && pct=100
  local eighths=$((pct * width * 8 / 100))
  local full=$((eighths / 8))
  local rem=$((eighths % 8))
  local filled="" empty="" i=0
  while [ "$i" -lt "$full" ]; do
    filled+="█"
    i=$((i + 1))
  done
  if [ "$rem" -gt 0 ] && [ "$full" -lt "$width" ]; then
    case "$rem" in
      1) filled+="▏" ;;
      2) filled+="▎" ;;
      3) filled+="▍" ;;
      4) filled+="▌" ;;
      5) filled+="▋" ;;
      6) filled+="▊" ;;
      7) filled+="▉" ;;
    esac
    full=$((full + 1))
  fi
  i="$full"
  while [ "$i" -lt "$width" ]; do
    empty+="░"
    i=$((i + 1))
  done
  printf '%s%s%s%s%s' "$color" "$filled" "$C_DIM" "$empty" "$C_RESET"
}

truncate_text() {
  local text="$1" max="$2"
  if [ "$max" -le 0 ]; then
    return 0
  fi
  if [ "${#text}" -gt "$max" ]; then
    printf '%s…' "${text:0:$((max - 1))}"
  else
    printf '%s' "$text"
  fi
}

on_interrupt() {
  local t pid
  if [ -n "${FRONT_PID:-}" ]; then
    kill "$FRONT_PID" 2>/dev/null || true
  fi
  if [ "${#PIDS[@]}" -gt 0 ]; then
    for t in "${!PIDS[@]}"; do
      pid="${PIDS[$t]:-}"
      [ -n "$pid" ] && kill "$pid" 2>/dev/null || true
    done
  fi
  exit 130
}

trap cleanup_screen EXIT
trap on_interrupt INT TERM

if [ -n "${RUSTC_WRAPPER:-}" ]; then
  :
elif command -v sccache >/dev/null 2>&1; then
  export RUSTC_WRAPPER="sccache"
fi

if command -v sha256sum >/dev/null 2>&1; then
  HASH_KIND="sha256sum"
elif command -v shasum >/dev/null 2>&1; then
  HASH_KIND="shasum"
else
  HASH_KIND="cksum"
fi

usage() {
  cat <<'EOF'
Usage: ./build.sh [targets...]

Targets:
  android   Android APK for phones and Android TV (debug-signed, sideloadable)
  linux     Linux AppImage and .deb
  ios       Unsigned iOS IPA for AltStore / Sideloadly (macOS host only)
  macos     macOS .dmg (macOS host only)
  windows   Windows NSIS installer (native on Windows, cross-compiled on Linux)
  all       Every target; unsupported targets are reported and skipped

With no arguments, an interactive menu is shown. In a non-interactive shell,
every target supported by the current host is built.

Options:
  --list        Show targets and host support, then exit
  -j, --jobs N  Maximum concurrent target jobs (default: all selected)
  --no-parallel Build targets sequentially
  --force       Ignore cached build stamps and rebuild selected targets
  --full-opt    Use the full LTO release profile (slower builds, maximum optimization)
  -h, --help    Show this help

Artifacts are written to dist/. Per-target logs are written to .build-logs/.
Unchanged targets and frontend assets are skipped automatically. Local builds use
thin LTO and parallel codegen for faster compiling; lld is used when available.
EOF
}

host_os() {
  case "$(uname -s)" in
    Linux*) echo "linux" ;;
    Darwin*) echo "macos" ;;
    MINGW*|MSYS*|CYGWIN*) echo "windows" ;;
    *) uname -s | tr '[:upper:]' '[:lower:]' ;;
  esac
}

find_sdkmanager() {
  local sdk="$1"
  if [ -n "$sdk" ] && [ -d "$sdk/cmdline-tools" ]; then
    find "$sdk/cmdline-tools" -name sdkmanager -type f 2>/dev/null | sort -V | tail -1
    return
  fi
  command -v sdkmanager 2>/dev/null || true
}

find_android_sdk() {
  local candidate
  for candidate in "${ANDROID_HOME:-}" "${ANDROID_SDK_ROOT:-}" "$HOME/Android/sdk" "$HOME/Library/Android/sdk" "/usr/local/lib/android/sdk" "/opt/android-sdk"; do
    if [ -n "$candidate" ] && [ -d "$candidate" ]; then
      printf '%s\n' "$candidate"
      return 0
    fi
  done
  return 1
}

find_ndk_bin() {
  local ndk="$1"
  if [ -d "$ndk/toolchains/llvm/prebuilt" ]; then
    find "$ndk/toolchains/llvm/prebuilt" -maxdepth 1 -mindepth 1 -type d | head -1
  fi
}

has_linux_deps() {
  command -v pkg-config >/dev/null 2>&1 || return 1
  pkg-config --exists webkit2gtk-4.1 gtk+-3.0 javascriptcoregtk-4.1 libsoup-3.0 alsa 2>/dev/null
}

host_supports() {
  local target="$1"
  local os
  os="$(host_os)"
  REASON=""
  case "$target" in
    android)
      if [ "$os" != "linux" ] && [ "$os" != "macos" ]; then
        REASON="requires a Linux or macOS host"
        return 1
      fi
      for tool in bun cargo java; do
        if ! command -v "$tool" >/dev/null 2>&1; then
          REASON="missing $tool"
          return 1
        fi
      done
      local sdk
      if ! sdk="$(find_android_sdk)"; then
        REASON="Android SDK not found (set ANDROID_HOME); install cmdline-tools, platform-tools, NDK 27.1.12297006"
        return 1
      fi
      local sdkmanager
      sdkmanager="$(find_sdkmanager "$sdk")"
      local missing=0
      [ -d "$sdk/platforms/android-37.0" ] || missing=1
      [ -d "$sdk/build-tools/37.0.0" ] || missing=1
      [ -d "$sdk/ndk/27.1.12297006" ] || [ -n "${ANDROID_NDK_HOME:-}" ] || missing=1
      [ -d "$sdk/platform-tools" ] || missing=1
      if [ "$missing" = "1" ] && [ -z "$sdkmanager" ]; then
        REASON="Android SDK packages missing and sdkmanager not found in $sdk"
        return 1
      fi
      return 0
      ;;
    linux)
      if [ "$os" != "linux" ]; then
        REASON="requires a Linux host"
        return 1
      fi
      for tool in bun cargo pkg-config; do
        if ! command -v "$tool" >/dev/null 2>&1; then
          REASON="missing $tool"
          return 1
        fi
      done
      if ! command -v patchelf >/dev/null 2>&1; then
        REASON="missing patchelf (needed to bundle GStreamer plugins into the AppImage)"
        return 1
      fi
      if ! has_linux_deps; then
        REASON="missing Tauri Linux libraries (install libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev libasound2-dev libssl-dev libxdo-dev patchelf)"
        return 1
      fi
      return 0
      ;;
    ios)
      if [ "$os" != "macos" ]; then
        REASON="requires a macOS host with Xcode (build on a Mac and sideload the unsigned IPA with AltStore or Sideloadly)"
        return 1
      fi
      for tool in bun cargo xcodebuild; do
        if ! command -v "$tool" >/dev/null 2>&1; then
          REASON="missing $tool"
          return 1
        fi
      done
      if ! command -v pod >/dev/null 2>&1 || ! command -v xcodegen >/dev/null 2>&1; then
        if ! command -v brew >/dev/null 2>&1; then
          REASON="missing CocoaPods/xcodegen and Homebrew is not available"
          return 1
        fi
      fi
      return 0
      ;;
    macos)
      if [ "$os" != "macos" ]; then
        REASON="requires a macOS host with Xcode"
        return 1
      fi
      for tool in bun cargo xcodebuild; do
        if ! command -v "$tool" >/dev/null 2>&1; then
          REASON="missing $tool"
          return 1
        fi
      done
      return 0
      ;;
    windows)
      for tool in bun cargo; do
        if ! command -v "$tool" >/dev/null 2>&1; then
          REASON="missing $tool"
          return 1
        fi
      done
      if [ "$os" = "windows" ]; then
        return 0
      fi
      if [ "$os" != "linux" ]; then
        REASON="requires a Windows host or Linux for cross-compilation"
        return 1
      fi
      for tool in rustup python3; do
        if ! command -v "$tool" >/dev/null 2>&1; then
          REASON="missing $tool (needed for Windows cross-compilation)"
          return 1
        fi
      done
      if ! command -v makensis >/dev/null 2>&1; then
        if ! command -v wine >/dev/null 2>&1; then
          REASON="missing makensis or wine (needed to package the NSIS installer)"
          return 1
        fi
        if ! command -v curl >/dev/null 2>&1 && ! command -v wget >/dev/null 2>&1; then
          REASON="missing curl or wget (needed to download NSIS)"
          return 1
        fi
        if ! command -v unzip >/dev/null 2>&1 && ! command -v bsdtar >/dev/null 2>&1; then
          REASON="missing unzip or bsdtar (needed to extract NSIS)"
          return 1
        fi
      fi
      return 0
      ;;
    *)
      REASON="unknown target"
      return 1
      ;;
  esac
}

hash_stream() {
  case "$HASH_KIND" in
    sha256sum) sha256sum | awk '{print $1}' ;;
    shasum) shasum -a 256 | awk '{print $1}' ;;
    *) cksum | awk '{print $1 "-" $2}' ;;
  esac
}

file_hash() {
  case "$HASH_KIND" in
    sha256sum) sha256sum "$1" | awk '{print $1}' ;;
    shasum) shasum -a 256 "$1" | awk '{print $1}' ;;
    *) cksum "$1" | awk '{print $1 "-" $2}' ;;
  esac
}

hash_string() {
  printf '%s' "$1" | hash_stream
}

inputs_fingerprint() {
  local existing=()
  local path
  for path in "$@"; do
    [ -e "$path" ] && existing+=("$path")
  done
  if [ "${#existing[@]}" -eq 0 ]; then
    hash_string ""
    return
  fi
  find "${existing[@]}" -type f 2>/dev/null | LC_ALL=C sort | while IFS= read -r file; do
    printf '%s\n' "${file#$ROOT/}"
    file_hash "$file"
  done | hash_stream
}

frontend_paths() {
  printf '%s\n' \
    "$ROOT/apps/web/src" \
    "$ROOT/apps/web/public" \
    "$ROOT/apps/web/index.html" \
    "$ROOT/apps/web/package.json" \
    "$ROOT/apps/web/bun.lock" \
    "$ROOT/apps/web/vite.config.js" \
    "$ROOT/apps/web/vite.config.ts" \
    "$ROOT/apps/web/svelte.config.js"
}

source_paths() {
  printf '%s\n' \
    "$ROOT/Cargo.toml" \
    "$ROOT/Cargo.lock" \
    "$ROOT/crates" \
    "$ROOT/src-tauri/Cargo.toml" \
    "$ROOT/src-tauri/build.rs" \
    "$ROOT/src-tauri/tauri.conf.json" \
    "$ROOT/src-tauri/src" \
    "$ROOT/src-tauri/icons" \
    "$ROOT/src-tauri/android" \
    "$ROOT/src-tauri/capabilities" \
    "$ROOT/src-tauri/gen/android/app/build.gradle.kts" \
    "$ROOT/src-tauri/gen/android/build.gradle.kts" \
    "$ROOT/build.sh" \
    "$ROOT/apps/web/src" \
    "$ROOT/apps/web/public" \
    "$ROOT/apps/web/index.html" \
    "$ROOT/apps/web/package.json" \
    "$ROOT/apps/web/bun.lock" \
    "$ROOT/apps/web/vite.config.js" \
    "$ROOT/apps/web/vite.config.ts" \
    "$ROOT/apps/web/svelte.config.js"
}

compute_source_hash() {
  local paths=()
  local path
  while IFS= read -r path; do
    paths+=("$path")
  done < <(source_paths)
  inputs_fingerprint "${paths[@]}"
}

compute_frontend_hash() {
  local paths=()
  local path
  while IFS= read -r path; do
    paths+=("$path")
  done < <(frontend_paths)
  inputs_fingerprint "${paths[@]}"
}

target_cache_hash() {
  local target="$1"
  hash_string "${BASE_HASH}:${target}:opt${FULL_OPT}"
}

artifact_exists() {
  local target="$1"
  case "$target" in
    android)
      [ -f "$DIST/Divine-Android.apk" ] && [ -f "$DIST/Divine-Android-TV.apk" ] && [ -f "$ROOT/src-tauri/gen/android/app/build.gradle.kts" ]
      ;;
    linux)
      local has_appimage=0 has_deb=0 f
      for f in "$DIST"/*.AppImage; do [ -f "$f" ] && has_appimage=1; done
      for f in "$DIST"/*.deb; do [ -f "$f" ] && has_deb=1; done
      [ "$has_appimage" = "1" ] && [ "$has_deb" = "1" ]
      ;;
    ios)
      [ -f "$DIST/Divine-unsigned.ipa" ]
      ;;
    macos)
      local f found=0
      for f in "$DIST"/*.dmg; do [ -f "$f" ] && found=1; done
      [ "$found" = "1" ]
      ;;
    windows)
      local f found=0
      for f in "$DIST"/*.exe; do [ -f "$f" ] && found=1; done
      [ "$found" = "1" ]
      ;;
    *) return 1 ;;
  esac
}

ensure_tauri_cli() {
  if cargo tauri --version >/dev/null 2>&1; then
    return 0
  fi
  echo "Installing Tauri CLI (cargo-tauri ^2)…"
  cargo install tauri-cli --version "^2" --locked
}

prepare_frontend() {
  ensure_tauri_cli
  local web="$ROOT/apps/web"
  local stamp="$LOGDIR/frontend.sha"
  local frontend_hash
  frontend_hash="$(compute_frontend_hash)"
  mkdir -p "$LOGDIR" "$DIST" "$STAMPDIR"
  if [ ! -d "$web/node_modules" ] || [ "$web/bun.lock" -nt "$web/node_modules/.bin/vite" ]; then
    (cd "$web" && bun install --frozen-lockfile)
  fi
  if [ "$FORCE" != "1" ] && [ -f "$web/build/index.html" ] && [ -f "$stamp" ] && [ "$(cat "$stamp" 2>/dev/null)" = "$frontend_hash" ]; then
    echo "Frontend unchanged; skipping build."
  else
    (cd "$web" && bun run build)
    printf '%s\n' "$frontend_hash" > "$stamp"
  fi
  printf '{"build":{"beforeBuildCommand":""}}\n' > "$TAURI_OVERRIDE"
}

prepare_android_sdk() {
  local sdk="$1"
  local sdkmanager
  sdkmanager="$(find_sdkmanager "$sdk")"
  local missing=0
  [ -d "$sdk/platforms/android-37.0" ] || missing=1
  [ -d "$sdk/build-tools/37.0.0" ] || missing=1
  [ -d "$sdk/ndk/27.1.12297006" ] || [ -n "${ANDROID_NDK_HOME:-}" ] || missing=1
  [ -d "$sdk/platform-tools" ] || missing=1
  if [ "$missing" = "1" ]; then
    if [ -z "$sdkmanager" ]; then
      echo "Android SDK packages missing and sdkmanager not found in $sdk" >&2
      return 1
    fi
    echo "Installing Android SDK packages…"
    yes | "$sdkmanager" --licenses >/dev/null 2>&1 || true
    "$sdkmanager" --install "platforms;android-37.0" "build-tools;37.0.0" "ndk;27.1.12297006" "platform-tools"
  fi
}

ensure_rust_target() {
  local triple="$1"
  if command -v rustup >/dev/null 2>&1; then
    if ! rustup target list --installed 2>/dev/null | grep -qx "$triple"; then
      rustup target add "$triple"
    fi
  fi
}

build_android() {
  local sdk ndk
  sdk="$(find_android_sdk)"
  export ANDROID_HOME="$sdk"
  export ANDROID_SDK_ROOT="$sdk"
  prepare_android_sdk "$sdk"
  ndk="${ANDROID_NDK_HOME:-$sdk/ndk/27.1.12297006}"
  if [ ! -d "$ndk" ]; then
    ndk="$sdk/ndk/27.1.12297006"
  fi
  export ANDROID_NDK_HOME="$ndk"
  export NDK_HOME="$ndk"
  ensure_rust_target "aarch64-linux-android"
  ensure_rust_target "armv7-linux-androideabi"

  local gen="$ROOT/src-tauri/gen/android"
  if [ ! -d "$gen" ]; then
    (cd "$ROOT" && cargo tauri android init --ci --skip-targets-install)
  fi
  mkdir -p "$gen/app/src/main/java/com/divine/music" "$gen/app/src/main/res/xml" "$gen/app/src/main/res/drawable"
  local kt
  for kt in "$ROOT"/src-tauri/android/*.kt; do
    [ -f "$kt" ] || continue
    local kt_dst="$gen/app/src/main/java/com/divine/music/$(basename "$kt")"
    if [ ! -f "$kt_dst" ] || ! cmp -s "$kt" "$kt_dst"; then
      cp "$kt" "$kt_dst"
    fi
  done
  local res_file
  while IFS= read -r -d '' res_file; do
    local res_rel="${res_file#"$ROOT/src-tauri/android/res/"}"
    local res_dst="$gen/app/src/main/res/$res_rel"
    mkdir -p "$(dirname "$res_dst")"
    if [ ! -f "$res_dst" ] || ! cmp -s "$res_file" "$res_dst"; then
      cp "$res_file" "$res_dst"
    fi
  done < <(find "$ROOT/src-tauri/android/res" -type f -print0)
  python3 - "$gen/app/src/main/AndroidManifest.xml" <<'PY'
from pathlib import Path
import re
import sys

manifest = Path(sys.argv[1])
text = manifest.read_text()
original = text
text = re.sub(r'android:usesCleartextTraffic="[^"]*"', 'android:usesCleartextTraffic="true"', text)
if "android:networkSecurityConfig" not in text:
    text = re.sub(
        r"<application\b",
        '<application\n        android:networkSecurityConfig="@xml/network_security_config"',
        text,
        count=1,
    )
if "android:extractNativeLibs" not in text:
    text = re.sub(
        r"<application\b",
        '<application\n        android:extractNativeLibs="true"',
        text,
        count=1,
    )
if "android.software.leanback" not in text:
    text = text.replace(
        "<application",
        '    <uses-feature android:name="android.software.leanback" android:required="false" />\n\n    <application',
        1,
    )
if "android.hardware.touchscreen" not in text:
    text = text.replace(
        '<uses-feature android:name="android.software.leanback" android:required="false" />',
        '<uses-feature android:name="android.software.leanback" android:required="false" />\n'
        '    <uses-feature android:name="android.hardware.touchscreen" android:required="false" />',
        1,
    )
if "android.hardware.gamepad" not in text:
    text = text.replace(
        '<uses-feature android:name="android.hardware.touchscreen" android:required="false" />',
        '<uses-feature android:name="android.hardware.touchscreen" android:required="false" />\n'
        '    <uses-feature android:name="android.hardware.gamepad" android:required="false" />',
        1,
    )
if "LEANBACK_LAUNCHER" not in text:
    text = text.replace(
        '<category android:name="android.intent.category.LAUNCHER" />',
        '<category android:name="android.intent.category.LAUNCHER" />\n'
        '                <category android:name="android.intent.category.LEANBACK_LAUNCHER" />',
        1,
    )
if "android:banner" not in text:
    if "<application\n" in text:
        text = text.replace(
            "<application\n",
            '<application\n        android:banner="@drawable/tv_banner"\n',
            1,
        )
    else:
        text = re.sub(
            r"<application\b",
            '<application\n        android:banner="@drawable/tv_banner"',
            text,
            count=1,
        )
if "android.permission.REQUEST_INSTALL_PACKAGES" not in text:
    text = text.replace(
        '<uses-permission android:name="android.permission.INTERNET" />',
        '<uses-permission android:name="android.permission.INTERNET" />\n    <uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />',
        1,
    )
if "android.permission.POST_NOTIFICATIONS" not in text:
    text = text.replace(
        '<uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />',
        '<uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />\n    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />',
        1,
    ) if 'REQUEST_INSTALL_PACKAGES' in text else text
if "android.permission.FOREGROUND_SERVICE" not in text:
    perms = (
        '<uses-permission android:name="android.permission.FOREGROUND_SERVICE" />\n'
        '    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK" />\n'
        '    <uses-permission android:name="android.permission.WAKE_LOCK" />\n'
    )
    text = text.replace(
        '<uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />',
        '<uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />\n    ' + perms.rstrip('\n'),
        1,
    ) if 'REQUEST_INSTALL_PACKAGES' in text else text
if 'android:name=".PlaybackService"' not in text:
    service = (
        '        <service\n'
        '            android:name=".PlaybackService"\n'
        '            android:exported="false"\n'
        '            android:foregroundServiceType="mediaPlayback">\n'
        '            <intent-filter>\n'
        '                <action android:name="androidx.media3.session.MediaSessionService" />\n'
        '            </intent-filter>\n'
        '        </service>\n\n'
    )
    idx = text.rfind('    </application>')
    if idx != -1:
        text = text[:idx] + service + text[idx:]
text = re.sub(
    r'\s*<receiver\b[^>]*android:name="\.UpdateRestartReceiver".*?</receiver>',
    '',
    text,
    flags=re.S,
)
if text != original:
    manifest.write_text(text)
PY
  local gradle_file="$gen/app/build.gradle.kts"
  if [ -f "$gradle_file" ]; then
    python3 - "$gradle_file" <<'PY'
from pathlib import Path
import sys

path = Path(sys.argv[1])
text = path.read_text()
original = text
deps = [
    'implementation("androidx.media3:media3-exoplayer:1.9.1")',
    'implementation("androidx.media3:media3-session:1.9.1")',
]
missing = [d for d in deps if d not in text]
if missing:
    anchor = '    implementation("androidx.lifecycle:lifecycle-process:2.10.0")'
    if anchor in text:
        text = text.replace(anchor, anchor + "\n" + "\n".join("    " + d for d in missing), 1)
    else:
        idx = text.rfind('}')
        text = text[:idx] + "\n" + "\n".join("    " + d for d in missing) + "\n" + text[idx:]
if "useLegacyPackaging" not in text:
    packaging = "    packaging {\n        jniLibs.useLegacyPackaging = true\n    }\n"
    anchor = "    buildFeatures {"
    if anchor in text:
        text = text.replace(anchor, packaging + anchor, 1)
    else:
        idx = text.rfind("\n}")
        text = text[:idx] + "\n" + packaging + text[idx:]
if text != original:
    path.write_text(text)
PY
  fi
  local gradle_props="$gen/gradle.properties"
  if [ -f "$gradle_props" ]; then
    local prop
    for prop in "org.gradle.parallel=true" "org.gradle.caching=true" "org.gradle.daemon=true"; do
      if ! grep -q "^${prop%%=*}=" "$gradle_props" 2>/dev/null; then
        printf '%s\n' "$prop" >> "$gradle_props"
      fi
    done
  fi
  mkdir -p "$LOGDIR"
  local icon_tmp="$LOGDIR/divine-icon.png"
  local icon_stamp="$LOGDIR/android-icon.sha"
  local icon_hash
  icon_hash="$(file_hash "$ROOT/src-tauri/icons/icon.png")"
  if [ "$FORCE" = "1" ] || [ ! -f "$icon_stamp" ] || [ "$(cat "$icon_stamp" 2>/dev/null)" != "$icon_hash" ] || [ ! -f "$gen/app/src/main/res/mipmap-xxxhdpi/ic_launcher.png" ]; then
    cp "$ROOT/src-tauri/icons/icon.png" "$icon_tmp"
    (cd "$ROOT" && cargo tauri icon "$icon_tmp")
    printf '%s\n' "$icon_hash" > "$icon_stamp"
  fi

  local toolchain
  toolchain="$(find_ndk_bin "$ndk")"
  if [ -z "$toolchain" ]; then
    echo "Android NDK LLVM toolchain not found under $ndk" >&2
    return 1
  fi
  export PATH="$toolchain/bin:$PATH"
  export CC_aarch64_linux_android=aarch64-linux-android26-clang
  export CXX_aarch64_linux_android=aarch64-linux-android26-clang++
  export AR_aarch64_linux_android=llvm-ar
  export RANLIB_aarch64_linux_android=llvm-ranlib
  export CARGO_TARGET_AARCH64_LINUX_ANDROID_LINKER=aarch64-linux-android26-clang
  export CC_armv7_linux_androideabi=armv7a-linux-androideabi26-clang
  export CXX_armv7_linux_androideabi=armv7a-linux-androideabi26-clang++
  export AR_armv7_linux_androideabi=llvm-ar
  export RANLIB_armv7_linux_androideabi=llvm-ranlib
  export CARGO_TARGET_ARMV7_LINUX_ANDROIDEABI_LINKER=armv7a-linux-androideabi26-clang
  local sysroot_lib="$toolchain/sysroot/usr/lib/aarch64-linux-android/26"
  local sysroot_lib_armv7="$toolchain/sysroot/usr/lib/arm-linux-androideabi/26"
  local android_rustflags="${RUSTFLAGS:-}"
  export CARGO_TARGET_AARCH64_LINUX_ANDROID_RUSTFLAGS="$android_rustflags -C link-arg=-L$sysroot_lib"
  export CARGO_TARGET_ARMV7_LINUX_ANDROIDEABI_RUSTFLAGS="$android_rustflags -C link-arg=-L$sysroot_lib_armv7"
  export CARGO_TARGET_DIR="$CARGO_TARGET"

  local apk_dir="$ROOT/src-tauri/gen/android/app/build/outputs/apk"
  local jni_dir="$gen/app/src/main/jniLibs"
  local phone_stage="$LOGDIR/divine-phone-unsigned.apk"
  local tv_stage="$LOGDIR/divine-tv-unsigned.apk"

  # Tauri's Android build symlinks each requested target into jniLibs and does not
  # clear ABIs left by an earlier invocation. Start the phone build from a clean
  # native-library directory so it only contains arm64-v8a.
  rm -rf "$jni_dir" "$apk_dir" "$phone_stage" "$tv_stage"
  (cd "$ROOT" && cargo tauri android build --target aarch64 --apk --ci --config "$TAURI_OVERRIDE")
  local phone_apk
  phone_apk="$(find "$apk_dir" -name '*-unsigned.apk' -type f | head -1)"
  if [ -z "$phone_apk" ]; then
    echo "No Android phone APK produced" >&2
    return 1
  fi
  cp "$phone_apk" "$phone_stage"
  phone_apk="$phone_stage"

  # Both builds write the same universal/release output path, so the phone APK
  # was staged above. Clear stale jniLibs before building the dual-ABI TV APK.
  rm -rf "$jni_dir" "$apk_dir"
  (cd "$ROOT" && cargo tauri android build --target aarch64 --target armv7 --apk --ci --config "$TAURI_OVERRIDE")
  local tv_apk
  tv_apk="$(find "$apk_dir" -path '*universal*' -name '*-unsigned.apk' -type f | head -1)"
  if [ -z "$tv_apk" ]; then
    tv_apk="$(find "$apk_dir" -name '*-unsigned.apk' -type f | head -1)"
  fi
  if [ -z "$tv_apk" ]; then
    echo "No Android TV APK produced" >&2
    return 1
  fi
  cp "$tv_apk" "$tv_stage"
  tv_apk="$tv_stage"
  local phone_abis tv_abis
  phone_abis="$(unzip -Z1 "$phone_apk" 2>/dev/null | grep -E '^lib/[^/]+/' | cut -d/ -f2 | sort -u | tr '\n' ' ')"
  tv_abis="$(unzip -Z1 "$tv_apk" 2>/dev/null | grep -E '^lib/[^/]+/' | cut -d/ -f2 | sort -u | tr '\n' ' ')"
  echo "Phone APK ABIs: $phone_abis"
  echo "TV APK ABIs: $tv_abis"
  case "$phone_abis" in
    *arm64-v8a*) ;;
    *) echo "Phone APK is missing arm64-v8a native libraries" >&2; return 1 ;;
  esac
  case "$phone_abis" in
    *armeabi-v7a*) echo "Phone APK unexpectedly includes armeabi-v7a native libraries" >&2; return 1 ;;
  esac
  case "$tv_abis" in
    *arm64-v8a*) ;;
    *) echo "TV APK is missing arm64-v8a native libraries" >&2; return 1 ;;
  esac
  case "$tv_abis" in
    *armeabi-v7a*) ;;
    *) echo "TV APK is missing armeabi-v7a native libraries" >&2; return 1 ;;
  esac
  local bt
  bt="$(ls -d "$sdk"/build-tools/* 2>/dev/null | sort -V | tail -1)"
  if [ -z "$bt" ]; then
    echo "Android build-tools not found in $sdk/build-tools" >&2
    return 1
  fi
  local keystore="$HOME/.android/debug.keystore"
  mkdir -p "$HOME/.android"
  if [ ! -f "$keystore" ]; then
    keytool -genkeypair \
      -keystore "$keystore" \
      -storepass android \
      -alias androiddebugkey \
      -keypass android \
      -dname "CN=Android Debug,O=Android,C=US" \
      -keyalg RSA \
      -keysize 2048 \
      -validity 10000 >/dev/null 2>&1
  fi
  mkdir -p "$DIST"
  local output input
  for output in Divine-Android.apk Divine-Android-TV.apk; do
    if [ "$output" = "Divine-Android.apk" ]; then
      input="$phone_apk"
    else
      input="$tv_apk"
    fi
    "$bt/zipalign" -f -p 4 "$input" "$LOGDIR/divine-aligned.apk"
    "$bt/apksigner" sign \
      --ks "$keystore" \
      --ks-pass pass:android \
      --key-pass pass:android \
      --out "$DIST/$output" \
      "$LOGDIR/divine-aligned.apk"
    ls -lh "$DIST/$output"
  done
}

build_linux() {
  export CARGO_TARGET_DIR="$CARGO_TARGET"
  if command -v ld.lld >/dev/null 2>&1 && [[ "${RUSTFLAGS:-}" != *fuse-ld=lld* ]]; then
    export RUSTFLAGS="${RUSTFLAGS:-} -C link-arg=-fuse-ld=lld"
  fi
  local arch gst_dir gst_real_dir helper_dir helper_real_dir
  arch="$(uname -m)"
  gst_real_dir="${GSTREAMER_PLUGINS_DIR:-}"
  if [ -z "$gst_real_dir" ]; then
    for gst_dir in "/usr/lib/${arch}-linux-gnu/gstreamer-1.0" "/usr/lib64/gstreamer-1.0" "/usr/lib/gstreamer-1.0"; do
      if [ -d "$gst_dir" ]; then
        gst_real_dir="$gst_dir"
        break
      fi
    done
  fi
  helper_real_dir="${GSTREAMER_HELPERS_DIR:-}"
  if [ -z "$helper_real_dir" ]; then
    for helper_dir in "/usr/lib/${arch}-linux-gnu/gstreamer1.0/gstreamer-1.0" "/usr/lib64/gstreamer1.0/gstreamer-1.0" "/usr/lib/gstreamer1.0/gstreamer-1.0" "${gst_real_dir:-/nonexistent}"; do
      if [ -f "$helper_dir/gst-plugin-scanner" ]; then
        helper_real_dir="$helper_dir"
        break
      fi
    done
  fi
  if [ -n "$gst_real_dir" ] && [ -d "$gst_real_dir" ]; then
    local stage_plugins="$LOGDIR/gst-plugins"
    rm -rf "$stage_plugins"
    mkdir -p "$stage_plugins"
    local name copied=0
    for name in \
      libgstcoreelements.so libgstplayback.so libgsttypefindfunctions.so \
      libgstautodetect.so libgstautoconvert.so libgstaudioconvert.so \
      libgstaudioresample.so libgstaudiorate.so libgstaudiobuffersplit.so \
      libgstaudioparsers.so libgstrawparse.so libgstvolume.so libgstapp.so \
      libgstaudiofx.so libgstdeinterlace.so libgstinterleave.so \
      libgstdebugutilsbad.so libgstvideoconvertscale.so libgstvideorate.so \
      libgstpulseaudio.so libgstpipewire.so libgstalsa.so \
      libgstisomp4.so libgstmatroska.so libgstogg.so libgstopus.so \
      libgstopusparse.so libgstvorbis.so libgstmpg123.so libgstwavparse.so \
      libgstflac.so libgstlibav.so libgstsoup.so libgstgio.so \
      libgstid3demux.so libgstid3tag.so libgsttaglib.so libgstpbtypes.so; do
      if [ -f "$gst_real_dir/$name" ]; then
        ln -sf "$gst_real_dir/$name" "$stage_plugins/$name"
        copied=$((copied + 1))
      fi
    done
    if [ "$copied" -gt 0 ]; then
      export GSTREAMER_PLUGINS_DIR="$stage_plugins"
    else
      export GSTREAMER_PLUGINS_DIR="$gst_real_dir"
    fi
  fi
  if [ -n "$helper_real_dir" ] && [ -d "$helper_real_dir" ]; then
    local stage_helpers="$LOGDIR/gst-helpers"
    rm -rf "$stage_helpers"
    mkdir -p "$stage_helpers"
    local helper copied_helpers=0
    for helper in gst-plugin-scanner gst-ptp-helper; do
      if [ -f "$helper_real_dir/$helper" ]; then
        ln -sf "$helper_real_dir/$helper" "$stage_helpers/$helper"
        copied_helpers=$((copied_helpers + 1))
      fi
    done
    if [ "$copied_helpers" -gt 0 ]; then
      export GSTREAMER_HELPERS_DIR="$stage_helpers"
    fi
  fi
  rm -rf "$CARGO_TARGET/release/bundle/appimage" "$CARGO_TARGET/release/bundle/deb"
  (cd "$ROOT" && cargo tauri build --bundles appimage,deb --config "$TAURI_OVERRIDE")
  mkdir -p "$DIST"
  local found=0
  for f in "$CARGO_TARGET"/release/bundle/appimage/*.AppImage "$CARGO_TARGET"/release/bundle/deb/*.deb; do
    if [ -f "$f" ]; then
      local name tmp
      name="$(basename "$f")"
      tmp="$DIST/.$name.tmp.$$"
      cp "$f" "$tmp"
      mv -f "$tmp" "$DIST/$name"
      found=1
    fi
  done
  if [ "$found" = "0" ]; then
    echo "No Linux bundles produced under $CARGO_TARGET/release/bundle" >&2
    return 1
  fi
  ls -lh "$DIST"/*.AppImage "$DIST"/*.deb 2>/dev/null || true
}

build_ios() {
  if ! command -v pod >/dev/null 2>&1; then
    HOMEBREW_NO_AUTO_UPDATE=1 brew install cocoapods
  fi
  if ! command -v xcodegen >/dev/null 2>&1; then
    HOMEBREW_NO_AUTO_UPDATE=1 brew install xcodegen
  fi
  ensure_rust_target "aarch64-apple-ios"
  local gen="$ROOT/src-tauri/gen/apple"
  if [ ! -d "$gen" ]; then
    (cd "$ROOT" && cargo tauri ios init --ci --skip-targets-install)
  fi
  local plist
  plist="$(find "$gen" -name Info.plist -not -path '*/Pods/*' -not -path '*/build/*' -type f | head -1)"
  if [ -n "$plist" ]; then
    python3 - "$plist" <<'PY'
import plistlib
import sys

path = sys.argv[1]
with open(path, "rb") as fh:
    data = plistlib.load(fh)
changed = False
for key in ("UIFileSharingEnabled", "LSSupportsOpeningDocumentsInPlace"):
    if data.get(key) is not True:
        data[key] = True
        changed = True
if changed:
    with open(path, "wb") as fh:
        plistlib.dump(data, fh)
PY
  fi
  export CARGO_TARGET_DIR="$CARGO_TARGET"
  (cd "$ROOT" && cargo tauri ios build --ci --no-sign --target aarch64 --config "$TAURI_OVERRIDE")
  local ipa
  ipa="$(find "$gen" -name '*.ipa' -type f | head -1)"
  if [ -z "$ipa" ]; then
    echo "No iOS IPA produced under $gen" >&2
    return 1
  fi
  mkdir -p "$DIST"
  cp "$ipa" "$DIST/Divine-unsigned.ipa"
  ls -lh "$DIST/Divine-unsigned.ipa"
}

build_macos() {
  export CARGO_TARGET_DIR="$CARGO_TARGET"
  local target="${MACOS_TARGET:-}"
  local bundle_dir="$CARGO_TARGET/release/bundle/dmg"
  local -a args=(--bundles dmg --config "$TAURI_OVERRIDE")
  if [ -n "$target" ]; then
    if [ "$target" = "universal-apple-darwin" ]; then
      ensure_rust_target "aarch64-apple-darwin"
      ensure_rust_target "x86_64-apple-darwin"
    fi
    args+=(--target "$target")
    bundle_dir="$CARGO_TARGET/$target/release/bundle/dmg"
  fi
  rm -rf "$bundle_dir"
  (cd "$ROOT" && cargo tauri build "${args[@]}")
  mkdir -p "$DIST"
  local found=0 f
  for f in "$bundle_dir"/*.dmg; do
    if [ -f "$f" ]; then
      cp "$f" "$DIST/"
      found=1
    fi
  done
  if [ "$found" = "0" ]; then
    echo "No macOS DMG produced under $bundle_dir" >&2
    return 1
  fi
  ls -lh "$DIST"/*.dmg
}

ensure_cargo_xwin() {
  CARGO_XWIN_BIN="$(command -v cargo-xwin 2>/dev/null || true)"
  if [ -n "$CARGO_XWIN_BIN" ]; then
    return 0
  fi
  echo "Installing cargo-xwin for Windows cross-compilation…"
  cargo install cargo-xwin --locked
  CARGO_XWIN_BIN="$(command -v cargo-xwin 2>/dev/null || true)"
  if [ -z "$CARGO_XWIN_BIN" ] && [ -x "${CARGO_HOME:-$HOME/.cargo}/bin/cargo-xwin" ]; then
    CARGO_XWIN_BIN="${CARGO_HOME:-$HOME/.cargo}/bin/cargo-xwin"
  fi
  if [ -z "$CARGO_XWIN_BIN" ]; then
    echo "cargo-xwin installed but not found on PATH" >&2
    return 1
  fi
}

prepare_windows_nsis() {
  WINDOWS_NSIS_BIN=""
  if command -v makensis >/dev/null 2>&1; then
    return 0
  fi
  local tools="$LOGDIR/windows-nsis"
  local nsis_dir="$tools/nsis-3.13"
  local exe="$nsis_dir/makensis.exe"
  local zip="$tools/nsis-3.13.zip"
  local bin="$tools/bin"
  mkdir -p "$tools" "$bin"
  if [ ! -f "$exe" ]; then
    echo "Downloading NSIS 3.13 for Windows cross-packaging…"
    local url="https://github.com/tauri-apps/binary-releases/releases/download/nsis-3.13/nsis-3.13.zip"
    if command -v curl >/dev/null 2>&1; then
      curl -fL --retry 3 -o "$zip" "$url"
    else
      wget -O "$zip" "$url"
    fi
    local sha1
    if command -v sha1sum >/dev/null 2>&1; then
      sha1="$(sha1sum "$zip" | awk '{print tolower($1)}')"
    else
      sha1="$(shasum -a 1 "$zip" | awk '{print tolower($1)}')"
    fi
    if [ "$sha1" != "db14f8af2ea346b786c6ae19343f61aaf5e09b8e" ]; then
      rm -f "$zip"
      echo "NSIS download checksum mismatch" >&2
      return 1
    fi
    rm -rf "$nsis_dir"
    if command -v unzip >/dev/null 2>&1; then
      unzip -q "$zip" -d "$tools"
    else
      bsdtar -xf "$zip" -C "$tools"
    fi
    rm -f "$zip"
  fi
  if [ ! -f "$exe" ]; then
    echo "NSIS extraction failed: $exe missing" >&2
    return 1
  fi
  cat > "$bin/makensis" <<'WRAPPER'
#!/usr/bin/env bash
set -euo pipefail
tools="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
args=()
for arg in "$@"; do
  if [[ "$arg" == *.nsi && -f "$arg" ]]; then
    python3 - "$arg" <<'NSIS_PATH_FIX'
import os
import re
import sys
from pathlib import Path

path = Path(sys.argv[1])
text = path.read_text()

def to_windows(match):
    unix_path = "/" + match.group(1)
    if not os.path.exists(unix_path):
        return match.group(0)
    return '"Z:' + unix_path.replace("/", chr(92)) + '"'

path.write_text(re.sub(r'"/([^"]*)"', to_windows, text))
NSIS_PATH_FIX
  fi
  if [[ "$arg" == /* ]]; then
    arg="$(WINEDEBUG=-all winepath -w "$arg" 2>/dev/null)"
  fi
  args+=("$arg")
done
exec env WINEDEBUG="${WINEDEBUG:--all}" wine "$tools/nsis-3.13/makensis.exe" "${args[@]}"
WRAPPER
  chmod +x "$bin/makensis"
  WINDOWS_NSIS_BIN="$bin"
}

build_windows() {
  export CARGO_TARGET_DIR="$CARGO_TARGET"
  local bundle_dir
  if [ "$(host_os)" = "windows" ]; then
    rm -rf "$CARGO_TARGET/release/bundle/nsis"
    (cd "$ROOT" && cargo tauri build --bundles nsis --config "$TAURI_OVERRIDE")
    bundle_dir="$CARGO_TARGET/release/bundle/nsis"
  else
    local target="x86_64-pc-windows-msvc"
    ensure_rust_target "$target"
    ensure_cargo_xwin
    prepare_windows_nsis
    rm -rf "$CARGO_TARGET/$target/release/bundle/nsis"
    local build_path="$PATH"
    if [ -n "$WINDOWS_NSIS_BIN" ]; then
      build_path="$WINDOWS_NSIS_BIN:$build_path"
    fi
    (
      cd "$ROOT"
      PATH="$build_path" cargo tauri build \
        --runner "$CARGO_XWIN_BIN" \
        --target "$target" \
        --bundles nsis \
        --no-sign \
        --ci \
        --config "$TAURI_OVERRIDE"
    )
    bundle_dir="$CARGO_TARGET/$target/release/bundle/nsis"
  fi
  mkdir -p "$DIST"
  local found=0 f
  for f in "$bundle_dir"/*.exe; do
    if [ -f "$f" ]; then
      cp "$f" "$DIST/"
      found=1
    fi
  done
  if [ "$found" = "0" ]; then
    echo "No Windows installer produced under $bundle_dir" >&2
    return 1
  fi
  ls -lh "$DIST"/*.exe
}

run_target() {
  local target="$1"
  case "$target" in
    android) build_android ;;
    linux) build_linux ;;
    ios) build_ios ;;
    macos) build_macos ;;
    windows) build_windows ;;
    *) echo "Unknown target: $target" >&2; return 1 ;;
  esac
}

target_number_to_name() {
  case "$1" in
    1) echo android ;;
    2) echo linux ;;
    3) echo ios ;;
    4) echo macos ;;
    5) echo windows ;;
    *) echo "" ;;
  esac
}

show_targets() {
  local i=1
  for t in "${MENU_TARGETS[@]}"; do
    if host_supports "$t"; then
      printf '  %s%d%s  %s%-8s%s  %sready%s\n' "$C_BCYAN" "$i" "$C_RESET" "$C_BOLD" "$t" "$C_RESET" "$C_GREEN" "$C_RESET"
    else
      printf '  %s%d%s  %-8s  %s%s%s (%s)\n' "$C_GRAY" "$i" "$C_RESET" "$t" "$C_GRAY" "unavailable" "$C_RESET" "$REASON"
    fi
    i=$((i + 1))
  done
}

SELECTED=()
SEEN_ARGS=0
JOBS=""
NO_PARALLEL=0

add_target() {
  local t="$1"
  local existing
  for existing in "${SELECTED[@]:-}"; do
    [ "$existing" = "$t" ] && return 0
  done
  SELECTED+=("$t")
}

parse_token() {
  local raw="$1"
  local token
  token="$(printf '%s' "$raw" | tr '[:upper:]' '[:lower:]' | xargs)"
  [ -z "$token" ] && return 0
  case "$token" in
    all)
      for t in "${ALL_TARGETS[@]}"; do add_target "$t"; done
      ;;
    android|linux|ios|macos|windows)
      add_target "$token"
      ;;
    1|2|3|4|5)
      add_target "$(target_number_to_name "$token")"
      ;;
    *)
      echo "Unknown target: $raw" >&2
      exit 2
      ;;
  esac
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    -h|--help)
      usage
      exit 0
      ;;
    --list)
      show_targets
      exit 0
      ;;
    -j|--jobs)
      shift
      if [ "$#" -eq 0 ]; then
        echo "Missing value for --jobs" >&2
        exit 2
      fi
      JOBS="$1"
      ;;
    --jobs=*)
      JOBS="${1#*=}"
      ;;
    --no-parallel)
      NO_PARALLEL=1
      ;;
    --force)
      FORCE=1
      ;;
    --full-opt)
      FULL_OPT=1
      ;;
    --*)
      echo "Unknown option: $1" >&2
      usage >&2
      exit 2
      ;;
    *)
      SEEN_ARGS=1
      local_ifs="$IFS"
      IFS=','
      for part in $1; do
        IFS="$local_ifs"
        parse_token "$part"
      done
      IFS="$local_ifs"
      ;;
  esac
  shift
done

if [ -n "$JOBS" ]; then
  case "$JOBS" in
    *[!0-9]*|"")
      echo "Invalid --jobs value: $JOBS" >&2
      exit 2
      ;;
  esac
  if [ "$JOBS" -lt 1 ]; then
    echo "Invalid --jobs value: $JOBS" >&2
    exit 2
  fi
fi

if [ "$SEEN_ARGS" = "0" ] && [ "${#SELECTED[@]}" -eq 0 ]; then
  if [ -t 0 ]; then
    printf '\n  %sDivine build%s  %sselect targets%s\n\n' "$C_BOLD$C_CYAN" "$C_RESET" "$C_DIM" "$C_RESET"
    show_targets
    printf '\n  %sTargets [1,2 / all / Enter = all ready]:%s ' "$C_BOLD" "$C_RESET"
    read -r selection || selection=""
    if [ -z "$selection" ]; then
      for t in "${MENU_TARGETS[@]}"; do
        if host_supports "$t"; then add_target "$t"; fi
      done
    else
      old_ifs="$IFS"
      IFS=', '
      for part in $selection; do
        IFS="$old_ifs"
        if [ "$part" = "all" ]; then
          for t in "${ALL_TARGETS[@]}"; do add_target "$t"; done
        else
          parse_token "$part"
        fi
      done
      IFS="$old_ifs"
    fi
  else
    for t in "${MENU_TARGETS[@]}"; do
      if host_supports "$t"; then add_target "$t"; fi
    done
  fi
fi

if [ "${#SELECTED[@]}" -eq 0 ]; then
  echo "No targets selected." >&2
  exit 2
fi

if [ "$FULL_OPT" != "1" ]; then
  export CARGO_PROFILE_RELEASE_LTO="${CARGO_PROFILE_RELEASE_LTO:-thin}"
  export CARGO_PROFILE_RELEASE_CODEGEN_UNITS="${CARGO_PROFILE_RELEASE_CODEGEN_UNITS:-16}"
fi

mkdir -p "$LOGDIR" "$DIST" "$STAMPDIR"

READY=()
SKIPPED=()
for t in "${SELECTED[@]}"; do
  if host_supports "$t"; then
    READY+=("$t")
  else
    SKIPPED+=("$t")
    printf '[skip] %-8s %s\n' "$t" "$REASON"
  fi
done

if [ "${#READY[@]}" -eq 0 ]; then
  echo "None of the selected targets can build on this host." >&2
  exit 1
fi

BASE_HASH="$(compute_source_hash)"
declare -A TARGET_HASH=()
declare -A STATUS=()
declare -A LOGS=()
declare -A START_TS=()
declare -A END_TS=()
declare -A PROG=()
declare -A PHASE=()
declare -A DETAIL=()
PENDING=()
CACHED=()

for t in "${READY[@]}"; do
  cache_hash="$(target_cache_hash "$t")"
  TARGET_HASH["$t"]="$cache_hash"
  stamp="$STAMPDIR/$t.sha"
  if [ "$FORCE" != "1" ] && [ -f "$stamp" ] && [ "$(cat "$stamp" 2>/dev/null)" = "$cache_hash" ] && artifact_exists "$t"; then
    CACHED+=("$t")
    STATUS["$t"]="cached"
    LOGS["$t"]="$LOGDIR/$t.log"
    PROG["$t"]=100
    PHASE["$t"]="cached"
    DETAIL["$t"]=""
    if [ "$IS_TTY" != "1" ]; then
      printf '[cached] %-8s up to date\n' "$t"
    fi
  else
    PENDING+=("$t")
    STATUS["$t"]="queued"
    PROG["$t"]=0
    PHASE["$t"]="queued"
    DETAIL["$t"]=""
  fi
done

compute_progress() {
  local t="$1"
  local st="${STATUS[$t]:-queued}"
  local log="${LOGS[$t]:-}"
  case "$st" in
    cached)
      PROG["$t"]=100
      PHASE["$t"]="cached"
      return 0
      ;;
    ok)
      PROG["$t"]=100
      PHASE["$t"]="done"
      return 0
      ;;
    queued)
      PROG["$t"]=0
      PHASE["$t"]="queued"
      DETAIL["$t"]=""
      return 0
      ;;
    failed)
      PROG["$t"]="${PROG[$t]:-0}"
      PHASE["$t"]="failed"
      return 0
      ;;
  esac

  local cand="${PROG[$t]:-0}"
  local phase="${PHASE[$t]:-working}"
  local detail="${DETAIL[$t]:-}"
  local out=""
  if [ -n "$log" ] && [ -f "$log" ]; then
    out="$(tail -c 32768 "$log" 2>/dev/null | tr '\r' '\n' | awk '
      {
        clean=$0
        gsub(/\033\[[0-9;?]*[A-Za-z]/,"",clean)
        sub(/^[[:space:]]+/,"",clean)
        sub(/[[:space:]]+$/,"",clean)
        if (clean ~ /Building \[[^]]*\] *[0-9]+\/[0-9]+/) {
          match(clean, /[0-9]+\/[0-9]+/)
          s=substr(clean,RSTART,RLENGTH)
          split(s,a,"/")
          cnum=a[1]
          cden=a[2]
          has=1
        }
        if (clean ~ /Compiling /) compilings++
        if (clean ~ /Finished /) finished=1
        if (clean ~ /Bundling /) bundlings++
        if (clean ~ /^> Task /) tasks++
        if (clean ~ /BUILD SUCCESSFUL/) gradle_ok=1
        if (clean ~ /CompileSwift|SwiftCompile|CompileC|^Ld |xcodebuild/) xcode++
        if (clean ~ /built in|✓ built/) vite_done=1
        if (clean ~ /vite/) vite_seen=1
        if (clean != "" && clean !~ /^Building \[/) last=clean
      }
      END {
        printf "%d %d %d %d %d %d %d %d %d %d %d\n%s\n", cnum+0, cden+0, has+0, compilings+0, finished+0, bundlings+0, tasks+0, gradle_ok+0, xcode+0, vite_done+0, vite_seen+0, last
      }')" || out=""
  fi

  if [ -n "$out" ]; then
    local metrics="${out%%$'\n'*}"
    local lastline=""
    if [ "$out" != "$metrics" ]; then
      lastline="${out#*$'\n'}"
    fi
    local cnum=0 cden=0 has=0 compilings=0 finished=0 bundlings=0 tasks=0 gradle_ok=0 xcode=0 vite_done=0 vite_seen=0
    read -r cnum cden has compilings finished bundlings tasks gradle_ok xcode vite_done vite_seen <<< "$metrics"
    if [ -n "$lastline" ]; then
      detail="$lastline"
    fi
    local frac=0
    if [ "${cden:-0}" -gt 0 ]; then
      frac=$((cnum * 1000 / cden))
    fi
    local p=0 n=0 b=0

    case "$t" in
      frontend)
        if [ "$vite_done" = "1" ]; then
          p=93
          phase="finalizing"
        elif [ "$vite_seen" = "1" ]; then
          p=55
          phase="vite build"
        else
          p=12
          phase="deps + build"
        fi
        [ "$p" -gt "$cand" ] && cand=$p
        ;;
      linux)
        if [ "$bundlings" -gt 0 ]; then
          phase="bundling"
          b="$bundlings"
          [ "$b" -gt 2 ] && b=2
          p=$((88 + 5 * b))
          [ "$p" -gt "$cand" ] && cand=$p
        elif [ "$finished" = "1" ] || [ "$has" = "1" ] || [ "$compilings" -gt 0 ]; then
          phase="compiling"
          if [ "$finished" = "1" ]; then
            p=88
          else
            p=$((3 + (85 * frac) / 1000))
            [ "$p" -lt 3 ] && p=3
          fi
          [ "$p" -gt "$cand" ] && cand=$p
        else
          phase="preparing"
          [ "$cand" -lt 1 ] && cand=1
        fi
        ;;
      android)
        if [ "$tasks" -gt 0 ] || [ "$gradle_ok" = "1" ]; then
          phase="gradle"
          if [ "$gradle_ok" = "1" ]; then
            p=93
          else
            n="$tasks"
            [ "$n" -gt 500 ] && n=500
            p=$((65 + (27 * n) / (n + 60)))
          fi
          [ "$p" -gt "$cand" ] && cand=$p
        elif [ "$finished" = "1" ] || [ "$has" = "1" ] || [ "$compilings" -gt 0 ]; then
          phase="compiling android"
          if [ "$finished" = "1" ]; then
            p=65
          else
            p=$((5 + (60 * frac) / 1000))
            [ "$p" -lt 5 ] && p=5
          fi
          [ "$p" -gt "$cand" ] && cand=$p
        else
          phase="preparing sdk"
          [ "$cand" -lt 1 ] && cand=1
        fi
        ;;
      windows)
        if [ "$bundlings" -gt 0 ]; then
          phase="packaging installer"
          p=98
          [ "$p" -gt "$cand" ] && cand=$p
        elif [ "$finished" = "1" ] || [ "$has" = "1" ] || [ "$compilings" -gt 0 ]; then
          phase="compiling windows"
          if [ "$finished" = "1" ]; then
            p=86
          else
            p=$((3 + (83 * frac) / 1000))
            [ "$p" -lt 3 ] && p=3
          fi
          [ "$p" -gt "$cand" ] && cand=$p
        else
          phase="preparing"
          [ "$cand" -lt 1 ] && cand=1
        fi
        ;;
      ios)
        if [ "$xcode" -gt 0 ]; then
          phase="xcodebuild"
          n="$xcode"
          [ "$n" -gt 300 ] && n=300
          p=$((70 + (24 * n) / (n + 50)))
          [ "$p" -gt "$cand" ] && cand=$p
        elif [ "$finished" = "1" ] || [ "$has" = "1" ] || [ "$compilings" -gt 0 ]; then
          phase="compiling ios"
          if [ "$finished" = "1" ]; then
            p=70
          else
            p=$((5 + (65 * frac) / 1000))
            [ "$p" -lt 5 ] && p=5
          fi
          [ "$p" -gt "$cand" ] && cand=$p
        else
          phase="preparing"
          [ "$cand" -lt 1 ] && cand=1
        fi
        ;;
      macos)
        if [ "$bundlings" -gt 0 ]; then
          phase="bundling dmg"
          p=98
          [ "$p" -gt "$cand" ] && cand=$p
        elif [ "$finished" = "1" ] || [ "$has" = "1" ] || [ "$compilings" -gt 0 ]; then
          phase="compiling macos"
          if [ "$finished" = "1" ]; then
            p=80
          else
            p=$((3 + (77 * frac) / 1000))
            [ "$p" -lt 3 ] && p=3
          fi
          [ "$p" -gt "$cand" ] && cand=$p
        else
          phase="preparing"
          [ "$cand" -lt 1 ] && cand=1
        fi
        ;;
    esac
  fi

  [ "$cand" -gt 99 ] && cand=99
  local prev="${PROG[$t]:-0}"
  [ "$cand" -lt "$prev" ] && cand="$prev"
  PROG["$t"]=$cand
  PHASE["$t"]=$phase
  DETAIL["$t"]=$detail
}

render_tui() {
  local cols=100
  cols="$(tput cols 2>/dev/null || printf '100')"
  if ! [ "$cols" -ge 60 ] 2>/dev/null; then
    cols=60
  fi
  local barw=$((cols - 52))
  [ "$barw" -lt 12 ] && barw=12
  [ "$barw" -gt 36 ] && barw=36
  local ow=$((barw + 6))
  [ "$ow" -gt 44 ] && ow=44
  local now=0 elapsed=0
  now="$(date +%s)"
  elapsed=$((now - T_START))
  local overall=0
  local total=0 count=0 t st pct
  for t in "${ORDER[@]}"; do
    compute_progress "$t"
    st="${STATUS[$t]:-queued}"
    if [ "$st" != "cached" ]; then
      total=$((total + ${PROG[$t]:-0}))
      count=$((count + 1))
    fi
  done
  if [ "$count" -gt 0 ]; then
    overall=$((total / count))
  else
    overall=100
  fi
  local parallel_label="sequential"
  if [ "$MAX_JOBS" -gt 1 ]; then
    parallel_label="${MAX_JOBS} parallel"
  fi
  local frame=$'\033[H'
  frame+="  ${C_BOLD}${C_BCYAN}DIVINE BUILD${C_RESET}   ${C_DIM}$(host_os) · ${#READY[@]} target(s) · ${parallel_label} · $(fmt_duration "$elapsed")${C_RESET}"$'\033[K\n'
  frame+="  ${C_GRAY}$(printf '%*s' "$((cols - 4))" '' | tr ' ' '─')${C_RESET}"$'\033[K\n'
  frame+="  ${C_BOLD}OVERALL${C_RESET}  $(render_bar "$overall" "$ow" "$C_BGREEN")  ${C_BOLD}$(printf '%3d' "$overall")%${C_RESET}"$'\033[K\n\n'

  local glyph="" color="" name_color="" bar_color="" phase=""
  for t in "${ORDER[@]}"; do
    st="${STATUS[$t]:-queued}"
    pct="${PROG[$t]:-0}"
    phase="${PHASE[$t]:-queued}"
    case "$st" in
      running)
        glyph="●"
        color="$C_BCYAN"
        name_color="$C_BOLD"
        bar_color="$C_BCYAN"
        ;;
      ok)
        glyph="✓"
        color="$C_BGREEN"
        name_color="$C_BOLD"
        bar_color="$C_BGREEN"
        ;;
      failed)
        glyph="✗"
        color="$C_BRED"
        name_color="$C_BRED"
        bar_color="$C_BRED"
        ;;
      cached)
        glyph="◆"
        color="$C_MAGENTA"
        name_color="$C_BOLD"
        bar_color="$C_MAGENTA"
        ;;
      *)
        glyph="○"
        color="$C_GRAY"
        name_color="$C_GRAY"
        bar_color="$C_GRAY"
        ;;
    esac
    local name_pad
    name_pad="$(printf '%-9s' "$t")"
    local pct_pad
    pct_pad="$(printf '%3d' "$pct")"
    local row="  ${color}${glyph}${C_RESET} ${name_color}${name_pad}${C_RESET} $(render_bar "$pct" "$barw" "$bar_color") ${C_BOLD}${pct_pad}%${C_RESET}  ${C_DIM}${phase}${C_RESET}"
    frame+="${row}"$'\033[K\n'
    local detail="${DETAIL[$t]:-}"
    if [ -n "$detail" ] && { [ "$st" = "running" ] || [ "$st" = "failed" ]; }; then
      local dcolor="$C_DIM"
      [ "$st" = "failed" ] && dcolor="$C_RED"
      local shown
      shown="$(truncate_text "$detail" "$((cols - 10))")"
      frame+="      ${dcolor}${shown}${C_RESET}"$'\033[K\n'
    fi
  done
  frame+=$'\n'"  ${C_DIM}logs: .build-logs/${C_RESET}"$'\033[K\n'
  printf '%s\033[J' "$frame"
}

start_target() {
  local t="$1"
  local log="$LOGDIR/$t.log"
  LOGS["$t"]="$log"
  : > "$log"
  ( set -o pipefail; run_target "$t" ) > "$log" 2>&1 &
  PIDS["$t"]=$!
}

MAX_JOBS=1
if [ "${#PENDING[@]}" -gt 0 ]; then
  if [ "$NO_PARALLEL" = "1" ]; then
    MAX_JOBS=1
  elif [ -n "$JOBS" ]; then
    MAX_JOBS="$JOBS"
  else
    MAX_JOBS="${#PENDING[@]}"
  fi
fi

ORDER=()
FRONT_NEEDED=0
if [ "${#PENDING[@]}" -gt 0 ]; then
  FRONT_NEEDED=1
  ORDER+=("frontend")
fi
for t in "${READY[@]}"; do
  ORDER+=("$t")
done

T_START="$(date +%s)"
if [ "$IS_TTY" = "1" ] && [ "${#PENDING[@]}" -gt 0 ]; then
  printf '\033[?1049h\033[?25l\033[2J\033[H'
  TUI_ACTIVE=1
fi

if [ "${#PENDING[@]}" -gt 0 ]; then
  STATUS["frontend"]="running"
  LOGS["frontend"]="$LOGDIR/frontend.log"
  : > "${LOGS[frontend]}"
  START_TS["frontend"]="$(date +%s)"
  ( set -o pipefail; prepare_frontend ) > "${LOGS[frontend]}" 2>&1 &
  FRONT_PID=$!
  if [ "$IS_TTY" = "1" ]; then
    while kill -0 "$FRONT_PID" 2>/dev/null; do
      render_tui
      sleep 0.2
    done
    if wait "$FRONT_PID"; then
      STATUS["frontend"]="ok"
    else
      STATUS["frontend"]="failed"
    fi
    END_TS["frontend"]="$(date +%s)"
    if [ "${STATUS[frontend]}" != "ok" ]; then
      cleanup_screen
      printf '%s[fail]%s frontend build (see %s)\n' "$C_RED" "$C_RESET" "${LOGS[frontend]}" >&2
      tail -n 60 "${LOGS[frontend]}" >&2 || true
      exit 1
    fi
  else
    if wait "$FRONT_PID"; then
      STATUS["frontend"]="ok"
    else
      STATUS["frontend"]="failed"
    fi
    END_TS["frontend"]="$(date +%s)"
    if [ "${STATUS[frontend]}" != "ok" ]; then
      echo "[fail] frontend build (see ${LOGS[frontend]})" >&2
      tail -n 60 "${LOGS[frontend]}" >&2 || true
      exit 1
    fi
    echo "[ok]   frontend"
  fi
  FRONT_PID=""
fi

if [ "${#PENDING[@]}" -gt 0 ]; then
  queue=("${PENDING[@]}")
  next_idx=0
  running=0
  while :; do
    while [ "$running" -lt "$MAX_JOBS" ] && [ "$next_idx" -lt "${#queue[@]}" ]; do
      t="${queue[$next_idx]}"
      next_idx=$((next_idx + 1))
      start_target "$t"
      STATUS["$t"]="running"
      START_TS["$t"]="$(date +%s)"
      PHASE["$t"]="starting"
      running=$((running + 1))
      if [ "$IS_TTY" != "1" ]; then
        echo "Building $t…"
      fi
    done
    for t in "${PENDING[@]}"; do
      if [ "${STATUS[$t]:-}" = "running" ]; then
        pid="${PIDS[$t]:-}"
        if [ -n "$pid" ] && ! kill -0 "$pid" 2>/dev/null; then
          if wait "$pid" 2>/dev/null; then
            STATUS["$t"]="ok"
          else
            STATUS["$t"]="failed"
          fi
          END_TS["$t"]="$(date +%s)"
          running=$((running - 1))
          if [ "$IS_TTY" != "1" ]; then
            if [ "${STATUS[$t]}" = "ok" ]; then
              echo "[ok]   $t"
            else
              echo "[fail] $t (see ${LOGS[$t]})"
            fi
          fi
        fi
      fi
    done
    if [ "$running" -eq 0 ] && [ "$next_idx" -ge "${#queue[@]}" ]; then
      break
    fi
    if [ "$IS_TTY" = "1" ]; then
      render_tui
      sleep 0.2
    else
      sleep 0.15
    fi
  done
  for t in "${PENDING[@]}"; do
    if [ "${STATUS[$t]}" = "ok" ]; then
      printf '%s\n' "${TARGET_HASH[$t]}" > "$STAMPDIR/$t.sha"
    fi
  done
fi

cleanup_screen
echo
printf '%sBuild summary%s\n' "$C_BOLD" "$C_RESET"
FAILED=0
for t in "${READY[@]}"; do
  case "${STATUS[$t]:-failed}" in
    ok)
      dur=0
      if [ -n "${START_TS[$t]:-}" ]; then
        dur=$(( ${END_TS[$t]:-${START_TS[$t]}} - START_TS[$t] ))
      fi
      printf '  %s✓%s %-8s %sok%s  %s\t%s\n' "$C_BGREEN" "$C_RESET" "$t" "$C_GREEN" "$C_RESET" "$(fmt_duration "$dur")" "${LOGS[$t]}"
      ;;
    cached)
      printf '  %s◆%s %-8s %scached%s\n' "$C_MAGENTA" "$C_RESET" "$t" "$C_DIM" "$C_RESET"
      ;;
    *)
      printf '  %s✗%s %-8s %sfailed%s\t%s\n' "$C_BRED" "$C_RESET" "$t" "$C_RED" "$C_RESET" "${LOGS[$t]:-}"
      FAILED=1
      ;;
  esac
done
for t in "${SKIPPED[@]}"; do
  printf '  %s–%s %-8s %sskipped%s\n' "$C_GRAY" "$C_RESET" "$t" "$C_DIM" "$C_RESET"
done

for t in "${PENDING[@]}"; do
  if [ "${STATUS[$t]:-}" = "failed" ]; then
    echo
    printf '%s--- %s (last 50 lines) ---%s\n' "$C_RED" "${LOGS[$t]}" "$C_RESET"
    tail -n 50 "${LOGS[$t]}" || true
  fi
done

if [ -d "$DIST" ]; then
  echo
  printf '%sArtifacts in dist/%s\n' "$C_BOLD" "$C_RESET"
  ls -lh "$DIST" | sed '1d' || true
fi

exit "$FAILED"
