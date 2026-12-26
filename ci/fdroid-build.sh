#!/usr/bin/env bash
# Reproducible F-Droid build for Divine (Android arm64, unsigned release APK).
#
# F-Droid checks out the repository and runs this script from the repo root.
# src-tauri/gen/ is intentionally not committed, so this script initializes the
# Tauri Android project, applies Divine's native customizations, builds the
# frontend, and emits the unsigned release APK at the path declared in the
# fdroiddata metadata.
set -Eeuo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

export PATH="$HOME/.cargo/bin:$PATH"
export CI=1

find_android_sdk() {
  local candidate
  for candidate in "${ANDROID_HOME:-}" "${ANDROID_SDK_ROOT:-}" "/opt/android-sdk" "/usr/local/lib/android/sdk" "/opt/android" "$HOME/Android/sdk"; do
    if [ -n "$candidate" ] && [ -d "$candidate" ]; then
      printf '%s\n' "$candidate"
      return 0
    fi
  done
  return 1
}

find_android_ndk() {
  local candidate
  for candidate in "${ANDROID_NDK_HOME:-}" "${NDK_HOME:-}" "${ANDROID_NDK_ROOT:-}" "${ANDROID_HOME:-}/ndk/27.1.12297006"; do
    if [ -n "$candidate" ] && [ -d "$candidate" ]; then
      printf '%s\n' "$candidate"
      return 0
    fi
  done
  if [ -n "${ANDROID_HOME:-}" ] && [ -d "$ANDROID_HOME/ndk" ]; then
    candidate="$(find "$ANDROID_HOME/ndk" -mindepth 1 -maxdepth 1 -type d -printf '%f\n' | sort -V | tail -1)"
    if [ -n "$candidate" ]; then
      printf '%s\n' "$ANDROID_HOME/ndk/$candidate"
      return 0
    fi
  fi
  return 1
}

if ! cargo tauri --version >/dev/null 2>&1; then
  echo "cargo tauri is required (install tauri-cli 2.13.1 first)" >&2
  exit 1
fi
if ! command -v bun >/dev/null 2>&1; then
  echo "bun is required to build the frontend" >&2
  exit 1
fi

sdk="$(find_android_sdk)" || {
  echo "Android SDK not found; set ANDROID_HOME" >&2
  exit 1
}
export ANDROID_HOME="$sdk"
export ANDROID_SDK_ROOT="$sdk"

# Gradle 9.5 / AGP 9.5 resolves compileSdk 37 from platforms/android-37.0 on
# newer SDK installations; provide the legacy directory name when needed.
if [ -d "$sdk/platforms/android-37.0" ] && [ ! -e "$sdk/platforms/android-37" ]; then
  ln -s android-37.0 "$sdk/platforms/android-37" 2>/dev/null || true
fi

ndk="$(find_android_ndk)" || {
  echo "Android NDK not found; set ANDROID_NDK_HOME or NDK_HOME" >&2
  exit 1
}
export ANDROID_NDK_HOME="$ndk"
export ANDROID_NDK_ROOT="$ndk"
export NDK_HOME="$ndk"

toolchain="$(find "$ndk/toolchains/llvm/prebuilt" -mindepth 1 -maxdepth 1 -type d 2>/dev/null | head -1)"
if [ -z "$toolchain" ]; then
  echo "Android NDK LLVM toolchain not found under $ndk" >&2
  exit 1
fi
export PATH="$toolchain/bin:$PATH"
export CC_aarch64_linux_android=aarch64-linux-android26-clang
export CXX_aarch64_linux_android=aarch64-linux-android26-clang++
export AR_aarch64_linux_android=llvm-ar
export RANLIB_aarch64_linux_android=llvm-ranlib
export CARGO_TARGET_AARCH64_LINUX_ANDROID_LINKER=aarch64-linux-android26-clang
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$ROOT/target}"
sysroot_lib="$toolchain/sysroot/usr/lib/aarch64-linux-android/26"
export RUSTFLAGS="${RUSTFLAGS:-} -C link-arg=-L$sysroot_lib --remap-path-prefix=$HOME=/build --remap-path-prefix=$ROOT=/divine"
export CARGO_PROFILE_RELEASE_LTO="${CARGO_PROFILE_RELEASE_LTO:-false}"
export CARGO_PROFILE_RELEASE_CODEGEN_UNITS="${CARGO_PROFILE_RELEASE_CODEGEN_UNITS:-16}"

# Build the Svelte frontend before Tauri invokes Gradle; the override below
# stops Tauri from rebuilding it a second time.
(cd apps/web && bun install --frozen-lockfile && bun run build)

gen="$ROOT/src-tauri/gen/android"
if [ ! -d "$gen" ]; then
  cargo tauri android init --ci --skip-targets-install
fi

mkdir -p \
  "$gen/app/src/main/java/com/divine/music" \
  "$gen/app/src/main/res/xml" \
  "$gen/app/src/main/res/drawable"

for kt in "$ROOT"/src-tauri/android/*.kt; do
  [ -f "$kt" ] || continue
  cp "$kt" "$gen/app/src/main/java/com/divine/music/$(basename "$kt")"
done
for xml in "$ROOT"/src-tauri/android/res/xml/*.xml; do
  [ -f "$xml" ] || continue
  cp "$xml" "$gen/app/src/main/res/xml/$(basename "$xml")"
done
for drawable in "$ROOT"/src-tauri/android/res/drawable/*; do
  [ -f "$drawable" ] || continue
  cp "$drawable" "$gen/app/src/main/res/drawable/$(basename "$drawable")"
done

icon_tmp="$(mktemp "${TMPDIR:-/tmp}/divine-icon.XXXXXX.png")"
cp "$ROOT/src-tauri/icons/icon.png" "$icon_tmp"
cargo tauri icon "$icon_tmp" >/dev/null
rm -f "$icon_tmp"

python3 - "$gen/app/src/main/AndroidManifest.xml" <<'PY'
from pathlib import Path
import re
import sys

manifest = Path(sys.argv[1])
text = manifest.read_text()
original = text

# F-Droid builds must not install downloaded APKs themselves; updates come from F-Droid.
text = re.sub(
    r'\s*<uses-permission\b[^>]*android:name="android\.permission\.REQUEST_INSTALL_PACKAGES"[^>]*/>',
    '',
    text,
)
text = re.sub(r'android:usesCleartextTraffic="[^"]*"', 'android:usesCleartextTraffic="true"', text)
if "android:networkSecurityConfig" not in text:
    text = re.sub(
        r"<application\b",
        '<application\n        android:networkSecurityConfig="@xml/network_security_config"',
        text,
        count=1,
    )

internet = '<uses-permission android:name="android.permission.INTERNET" />'
for perm in (
    "android.permission.POST_NOTIFICATIONS",
    "android.permission.FOREGROUND_SERVICE",
    "android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK",
    "android.permission.WAKE_LOCK",
):
    if perm not in text:
        text = text.replace(
            internet,
            internet + f'\n    <uses-permission android:name="{perm}" />',
            1,
        )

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

gradle_file="$gen/app/build.gradle.kts"
if [ -f "$gradle_file" ]; then
  python3 - "$gradle_file" <<'PY'
from pathlib import Path
import sys

path = Path(sys.argv[1])
text = path.read_text()
deps = [
    'implementation("androidx.media3:media3-exoplayer:1.9.1")',
    'implementation("androidx.media3:media3-session:1.9.1")',
]
missing = [dep for dep in deps if dep not in text]
if missing:
    anchor = '    implementation("androidx.lifecycle:lifecycle-process:2.10.0")'
    if anchor in text:
        text = text.replace(anchor, anchor + "\n" + "\n".join("    " + dep for dep in missing), 1)
    else:
        idx = text.rfind('}')
        text = text[:idx] + "\n" + "\n".join("    " + dep for dep in missing) + "\n" + text[idx:]
    path.write_text(text)
PY
fi

gradle_props="$gen/gradle.properties"
if [ -f "$gradle_props" ]; then
  for prop in "org.gradle.parallel=true" "org.gradle.caching=true" "org.gradle.daemon=false"; do
    if ! grep -q "^${prop%%=*}=" "$gradle_props" 2>/dev/null; then
      printf '%s\n' "$prop" >> "$gradle_props"
    fi
  done
  sed -i 's/^org\.gradle\.daemon=true$/org.gradle.daemon=false/' "$gradle_props"
fi

override="$(mktemp "${TMPDIR:-/tmp}/divine-tauri.XXXXXX.json")"
trap 'rm -f "$override"' EXIT
printf '{"build":{"beforeBuildCommand":""}}\n' > "$override"

cargo tauri android build \
  --target aarch64 \
  --apk \
  --ci \
  --features fdroid \
  --config "$override" \
  -- --locked

apk="$ROOT/src-tauri/gen/android/app/build/outputs/apk/universal/release/app-universal-release-unsigned.apk"
if [ ! -f "$apk" ]; then
  apk="$(find "$ROOT/src-tauri/gen/android/app/build/outputs/apk" -name '*-unsigned.apk' -type f | head -1 || true)"
fi
if [ -z "$apk" ] || [ ! -f "$apk" ]; then
  echo "F-Droid build did not produce an unsigned APK" >&2
  exit 1
fi
printf '%s\n' "$apk"
