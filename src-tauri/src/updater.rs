//! In-app update checks and binary installation for Linux AppImage and Android APK.
//!
//! The GitHub release is authoritative: the updater compares the SHA-256 digest
//! of the installed binary with the current release asset so clobbered release
//! uploads are detected even when the tag/version has not changed.

use serde::Serialize;
use sha2::{Digest, Sha256};
use std::fs::{self, File, OpenOptions};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};

const RELEASE_API: &str = "https://api.github.com/repos/vdcoolok/divine/releases/latest";
const USER_AGENT: &str = "Divine-Updater/1.0";
const CHECK_INTERVAL: Duration = Duration::from_secs(30);

static CURRENT_DIGEST: Mutex<Option<String>> = Mutex::new(None);
static RELEASE_CACHE: Mutex<Option<(String, serde_json::Value)>> = Mutex::new(None);

#[derive(Debug, Clone, Serialize)]
pub struct UpdateInfo {
    pub available: bool,
    pub platform: String,
    pub current_version: String,
    pub current_digest: Option<String>,
    pub latest_version: String,
    pub tag: String,
    pub title: String,
    pub notes: String,
    pub published_at: String,
    pub html_url: String,
    pub asset_name: Option<String>,
    pub asset_url: Option<String>,
    pub asset_size: u64,
    pub asset_digest: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct UpdateProgress {
    pub downloaded: u64,
    pub total: u64,
    pub percent: f64,
}

fn platform() -> &'static str {
    if cfg!(target_os = "android") {
        "android"
    } else if cfg!(target_os = "linux") {
        "linux"
    } else if cfg!(target_os = "ios") {
        "ios"
    } else if cfg!(target_os = "macos") {
        "macos"
    } else if cfg!(target_os = "windows") {
        "windows"
    } else {
        "unknown"
    }
}

fn asset_matches(platform: &str, name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    match platform {
        "android" => lower.ends_with("arm64.apk") || lower.ends_with(".apk"),
        "linux" => lower.ends_with("amd64.appimage") || lower.ends_with(".appimage"),
        _ => false,
    }
}

fn normalize_digest(value: &str) -> String {
    value
        .trim()
        .trim_start_matches("sha256:")
        .to_ascii_lowercase()
}

fn to_hex(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        out.push_str(&format!("{byte:02x}"));
    }
    out
}

fn sha256_file(path: &Path) -> Result<String, String> {
    let mut file =
        File::open(path).map_err(|e| format!("open {}: {e}", path.display()))?;
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 64 * 1024];
    loop {
        let read = file
            .read(&mut buf)
            .map_err(|e| format!("read {}: {e}", path.display()))?;
        if read == 0 {
            break;
        }
        hasher.update(&buf[..read]);
    }
    Ok(to_hex(&hasher.finalize()))
}

fn appimage_path() -> Option<PathBuf> {
    let raw = std::env::var("APPIMAGE").ok()?;
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        None
    } else {
        Some(PathBuf::from(trimmed))
    }
}

fn current_digest(platform: &str, supplied: Option<String>) -> Option<String> {
    match platform {
        "android" => supplied
            .map(|value| normalize_digest(&value))
            .filter(|value| !value.is_empty()),
        "linux" => appimage_path().and_then(|path| sha256_file(&path).ok()),
        _ => None,
    }
}

fn no_update(platform: &str, current_version: String, current_digest: Option<String>) -> UpdateInfo {
    UpdateInfo {
        available: false,
        platform: platform.to_string(),
        current_version,
        current_digest,
        latest_version: String::new(),
        tag: String::new(),
        title: String::new(),
        notes: String::new(),
        published_at: String::new(),
        html_url: String::new(),
        asset_name: None,
        asset_url: None,
        asset_size: 0,
        asset_digest: None,
    }
}

fn remembered_digest(supplied: Option<String>) -> Option<String> {
    let current = supplied
        .map(|value| normalize_digest(&value))
        .filter(|value| !value.is_empty());
    let mut guard = CURRENT_DIGEST.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(value) = &current {
        *guard = Some(value.clone());
    }
    guard.clone()
}

fn check_sync(app: &AppHandle, supplied_digest: Option<String>) -> Result<UpdateInfo, String> {
    let platform = platform();
    let current_version = app.package_info().version.to_string();
    if platform != "linux" && platform != "android" {
        return Ok(no_update(platform, current_version, None));
    }
    let digest_now = current_digest(platform, supplied_digest);
    if platform == "linux" && digest_now.is_none() {
        // Only the AppImage carries APPIMAGE and can replace itself in place.
        return Ok(no_update(platform, current_version, None));
    }

    let client = reqwest::blocking::Client::builder()
        .user_agent(USER_AGENT)
        .timeout(Duration::from_secs(25))
        .build()
        .map_err(|e| format!("update client: {e}"))?;
    let cached_release = RELEASE_CACHE
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .clone();
    let mut request = client
        .get(RELEASE_API)
        .header("Accept", "application/vnd.github+json")
        .header("X-GitHub-Api-Version", "2022-11-28");
    if let Some((etag, _)) = &cached_release {
        request = request.header("If-None-Match", etag.as_str());
    }
    let response = request
        .send()
        .map_err(|e| format!("update check: {e}"))?;
    let release: serde_json::Value = if response.status().as_u16() == 304 {
        cached_release
            .map(|(_, release)| release)
            .ok_or_else(|| "update check returned HTTP 304 without a cached release".to_string())?
    } else {
        if !response.status().is_success() {
            return Err(format!("update check returned HTTP {}", response.status()));
        }
        let etag = response
            .headers()
            .get("etag")
            .and_then(|value| value.to_str().ok())
            .map(str::to_string);
        let release: serde_json::Value = response
            .json()
            .map_err(|e| format!("update response: {e}"))?;
        if let Some(etag) = etag {
            *RELEASE_CACHE.lock().unwrap_or_else(|e| e.into_inner()) =
                Some((etag, release.clone()));
        }
        release
    };

    let tag = release
        .get("tag_name")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let latest_version = tag.trim_start_matches(['v', 'V']).to_string();
    let title = release
        .get("name")
        .and_then(|v| v.as_str())
        .filter(|v| !v.trim().is_empty())
        .unwrap_or(&tag)
        .to_string();
    let notes = release
        .get("body")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let published_at = release
        .get("published_at")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let html_url = release
        .get("html_url")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();

    let asset = release
        .get("assets")
        .and_then(|v| v.as_array())
        .and_then(|assets| {
            assets.iter().find(|asset| {
                asset
                    .get("name")
                    .and_then(|v| v.as_str())
                    .map(|name| asset_matches(platform, name))
                    .unwrap_or(false)
            })
        });

    let Some(asset) = asset else {
        return Ok(UpdateInfo {
            available: false,
            platform: platform.to_string(),
            current_version,
            current_digest: digest_now,
            latest_version,
            tag,
            title,
            notes,
            published_at,
            html_url,
            asset_name: None,
            asset_url: None,
            asset_size: 0,
            asset_digest: None,
        });
    };

    let asset_name = asset
        .get("name")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let asset_url = asset
        .get("browser_download_url")
        .and_then(|v| v.as_str())
        .map(|v| v.to_string());
    let asset_size = asset.get("size").and_then(|v| v.as_u64()).unwrap_or(0);
    let asset_digest = asset
        .get("digest")
        .and_then(|v| v.as_str())
        .map(normalize_digest)
        .filter(|v| !v.is_empty());

    let available = match (asset_digest.as_deref(), digest_now.as_deref()) {
        (Some(remote), Some(current)) => remote != current,
        _ => !latest_version.is_empty() && latest_version != current_version,
    };

    Ok(UpdateInfo {
        available,
        platform: platform.to_string(),
        current_version,
        current_digest: digest_now,
        latest_version,
        tag,
        title,
        notes,
        published_at,
        html_url,
        asset_name: Some(asset_name),
        asset_url,
        asset_size,
        asset_digest,
    })
}

#[tauri::command]
pub async fn check_for_update(
    app: AppHandle,
    current_digest: Option<String>,
) -> Result<UpdateInfo, String> {
    let digest = remembered_digest(current_digest);
    let handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || check_sync(&handle, digest))
        .await
        .map_err(|e| format!("update check task failed: {e}"))?
}

pub fn start_background_checks(app: AppHandle) {
    let platform_name = platform();
    if platform_name != "linux" && platform_name != "android" {
        return;
    }
    std::thread::spawn(move || loop {
        std::thread::sleep(CHECK_INTERVAL);
        let digest = CURRENT_DIGEST
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clone();
        if platform_name == "android" && digest.is_none() {
            continue;
        }
        if let Ok(info) = check_sync(&app, digest) {
            let _ = app.emit("update-check-result", info);
        }
    });
}

fn download_destination(app: &AppHandle) -> Result<PathBuf, String> {
    if cfg!(target_os = "linux") {
        let target = appimage_path().ok_or_else(|| {
            "Auto-update requires the AppImage build. Download the latest package from releases."
                .to_string()
        })?;
        let parent = target
            .parent()
            .filter(|p| !p.as_os_str().is_empty())
            .map(|p| p.to_path_buf())
            .unwrap_or_else(|| PathBuf::from("."));
        let name = target
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("Divine.AppImage");
        Ok(parent.join(format!(".{name}.update")))
    } else {
        let dir = app
            .path()
            .app_cache_dir()
            .map_err(|e| format!("cache dir: {e}"))?;
        fs::create_dir_all(&dir).map_err(|e| format!("create cache dir: {e}"))?;
        Ok(dir.join("divine-update.apk"))
    }
}

fn download_sync(
    app: &AppHandle,
    url: &str,
    digest: Option<&str>,
) -> Result<String, String> {
    let destination = download_destination(app)?;
    if destination.exists() {
        let _ = fs::remove_file(&destination);
    }

    let client = reqwest::blocking::Client::builder()
        .user_agent(USER_AGENT)
        .timeout(Duration::from_secs(900))
        .redirect(reqwest::redirect::Policy::limited(10))
        .build()
        .map_err(|e| format!("download client: {e}"))?;
    let mut response = client
        .get(url)
        .send()
        .map_err(|e| format!("download request: {e}"))?;
    if !response.status().is_success() {
        return Err(format!("download returned HTTP {}", response.status()));
    }

    let total = response.content_length().unwrap_or(0);
    let mut file = OpenOptions::new()
        .create(true)
        .write(true)
        .truncate(true)
        .open(&destination)
        .map_err(|e| format!("open {}: {e}", destination.display()))?;

    let mut hasher = Sha256::new();
    let mut buf = [0u8; 64 * 1024];
    let mut downloaded: u64 = 0;
    let mut last_emit: Option<Instant> = None;

    let result: Result<(), String> = (|| {
        loop {
            let read = response
                .read(&mut buf)
                .map_err(|e| format!("download read: {e}"))?;
            if read == 0 {
                break;
            }
            file.write_all(&buf[..read])
                .map_err(|e| format!("write update: {e}"))?;
            hasher.update(&buf[..read]);
            downloaded += read as u64;
            let should_emit = last_emit
                .map(|at| at.elapsed() >= Duration::from_millis(120))
                .unwrap_or(true);
            if should_emit {
                last_emit = Some(Instant::now());
                let percent = if total > 0 {
                    ((downloaded as f64 / total as f64) * 100.0).clamp(0.0, 100.0)
                } else {
                    0.0
                };
                let _ = app.emit(
                    "update-progress",
                    UpdateProgress {
                        downloaded,
                        total,
                        percent,
                    },
                );
            }
        }
        file.flush().map_err(|e| format!("flush update: {e}"))?;
        let _ = file.sync_all();
        Ok(())
    })();
    drop(file);

    if let Err(err) = result {
        let _ = fs::remove_file(&destination);
        return Err(err);
    }

    let actual = to_hex(&hasher.finalize());
    if let Some(expected) = digest {
        let expected = normalize_digest(expected);
        if !expected.is_empty() && expected != actual {
            let _ = fs::remove_file(&destination);
            return Err("Downloaded update failed checksum verification".to_string());
        }
    }

    let percent = if total > 0 { 100.0 } else { 0.0 };
    let _ = app.emit(
        "update-progress",
        UpdateProgress {
            downloaded,
            total,
            percent,
        },
    );

    #[cfg(unix)]
    if cfg!(target_os = "linux") {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(&destination, fs::Permissions::from_mode(0o755))
            .map_err(|e| format!("chmod update: {e}"))?;
    }

    Ok(destination.to_string_lossy().to_string())
}

#[tauri::command]
pub async fn download_update(
    app: AppHandle,
    url: String,
    digest: Option<String>,
) -> Result<String, String> {
    let handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || download_sync(&handle, &url, digest.as_deref()))
        .await
        .map_err(|e| format!("update download task failed: {e}"))?
}

#[tauri::command]
pub fn apply_update(app: AppHandle, path: String) -> Result<(), String> {
    #[cfg(target_os = "linux")]
    {
        let target = appimage_path().ok_or_else(|| {
            "Auto-update requires the AppImage build. Download the latest package from releases."
                .to_string()
        })?;
        let staged = PathBuf::from(&path);
        if !staged.is_file() {
            return Err(format!("Downloaded update not found: {}", staged.display()));
        }
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&staged, fs::Permissions::from_mode(0o755))
                .map_err(|e| format!("chmod update: {e}"))?;
        }
        if let Some(parent) = target.parent().filter(|p| !p.as_os_str().is_empty()) {
            if !parent.exists() {
                fs::create_dir_all(parent).map_err(|e| format!("create {}: {e}", parent.display()))?;
            }
        }
        fs::rename(&staged, &target)
            .map_err(|e| format!("replace {}: {e}", target.display()))?;
        let mut command = std::process::Command::new(&target);
        command
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null());
        command
            .spawn()
            .map_err(|e| format!("restart {}: {e}", target.display()))?;
        app.exit(0);
        Ok(())
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = (app, path);
        Err("In-place update install is only supported on Linux".to_string())
    }
}
