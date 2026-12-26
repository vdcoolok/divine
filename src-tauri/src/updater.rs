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

const RELEASES_ATOM: &str = "https://github.com/vdcoolok/divine/releases.atom";
const RELEASES_EXPANDED: &str = "https://github.com/vdcoolok/divine/releases/expanded_assets/";
const USER_AGENT: &str = "Divine-Updater/1.0";
const CHECK_INTERVAL: Duration = Duration::from_secs(30);

static CURRENT_DIGEST: Mutex<Option<String>> = Mutex::new(None);

#[derive(Debug, Clone)]
struct CachedRelease {
    atom_etag: Option<String>,
    assets_etag: Option<String>,
    tag: String,
    title: String,
    notes: String,
    published_at: String,
    html_url: String,
    asset_name: Option<String>,
    asset_url: Option<String>,
    asset_size: u64,
    asset_digest: Option<String>,
}

static RELEASE_CACHE: Mutex<Option<CachedRelease>> = Mutex::new(None);

#[derive(Debug, Clone)]
struct ReleaseMeta {
    tag: String,
    title: String,
    notes: String,
    published_at: String,
    html_url: String,
}

#[derive(Debug, Clone)]
struct ReleaseAsset {
    name: String,
    url: String,
    size: u64,
    digest: Option<String>,
}

enum FetchOutcome {
    Modified { text: String, etag: Option<String> },
    NotModified,
}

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

fn cached_release() -> Option<CachedRelease> {
    RELEASE_CACHE
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .clone()
}

fn info_from_release(
    platform: &str,
    current_version: String,
    digest_now: Option<String>,
    release: &CachedRelease,
) -> UpdateInfo {
    let latest_version = release
        .tag
        .trim_start_matches(['v', 'V'])
        .to_string();
    let available = match (release.asset_digest.as_deref(), digest_now.as_deref()) {
        (Some(remote), Some(current)) => {
            release.asset_url.is_some() && normalize_digest(remote) != normalize_digest(current)
        }
        _ => {
            release.asset_url.is_some()
                && !latest_version.is_empty()
                && latest_version != current_version
        }
    };
    UpdateInfo {
        available,
        platform: platform.to_string(),
        current_version,
        current_digest: digest_now,
        latest_version,
        tag: release.tag.clone(),
        title: release.title.clone(),
        notes: release.notes.clone(),
        published_at: release.published_at.clone(),
        html_url: release.html_url.clone(),
        asset_name: release.asset_name.clone(),
        asset_url: release.asset_url.clone(),
        asset_size: release.asset_size,
        asset_digest: release.asset_digest.clone(),
    }
}

fn fetch_text(
    client: &reqwest::blocking::Client,
    url: &str,
    etag: Option<&str>,
    accept: Option<&str>,
) -> Result<FetchOutcome, String> {
    let mut request = client.get(url);
    if let Some(accept) = accept {
        request = request.header("Accept", accept);
    }
    if let Some(etag) = etag {
        request = request.header("If-None-Match", etag);
    }
    let response = request.send().map_err(|e| format!("update check: {e}"))?;
    let status = response.status();
    if status.as_u16() == 304 {
        return Ok(FetchOutcome::NotModified);
    }
    if !status.is_success() {
        return Err(format!("update check returned HTTP {}", status));
    }
    let etag = response
        .headers()
        .get("etag")
        .and_then(|value| value.to_str().ok())
        .map(str::to_string);
    let text = response
        .text()
        .map_err(|e| format!("update response: {e}"))?;
    Ok(FetchOutcome::Modified { text, etag })
}

fn xml_tag(block: &str, tag: &str) -> Option<String> {
    let open = format!("<{tag}");
    let start = block.find(&open)?;
    let after_open = &block[start + open.len()..];
    let gt = after_open.find('>')?;
    let content = &after_open[gt + 1..];
    let close = format!("</{tag}>");
    let end = content.find(&close)?;
    Some(content[..end].trim().to_string())
}

fn attr_value(fragment: &str, attr: &str) -> Option<String> {
    let needle = format!("{attr}=\"");
    let start = fragment.find(&needle)? + needle.len();
    let end = fragment[start..].find('"')? + start;
    Some(fragment[start..end].to_string())
}

fn html_unescape(input: &str) -> String {
    input
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&apos;", "'")
        .replace("&amp;", "&")
}

fn parse_atom_feed(xml: &str) -> Result<ReleaseMeta, String> {
    let entry_start = xml
        .find("<entry>")
        .ok_or_else(|| "update feed has no release entry".to_string())?;
    let entry = &xml[entry_start..];
    let entry_end = entry
        .find("</entry>")
        .ok_or_else(|| "update feed release entry is truncated".to_string())?;
    let entry = &entry[..entry_end];
    let link_start = entry
        .find("<link ")
        .ok_or_else(|| "update feed entry has no link".to_string())?;
    let link_rest = &entry[link_start + 6..];
    let link_end = link_rest.find('>').unwrap_or(link_rest.len());
    let link_tag = &link_rest[..link_end];
    let html_url = attr_value(link_tag, "href")
        .ok_or_else(|| "update feed entry link has no href".to_string())?;
    let tag = html_url
        .split("/releases/tag/")
        .nth(1)
        .unwrap_or("")
        .trim()
        .to_string();
    if tag.is_empty() {
        return Err("update feed entry tag is missing".to_string());
    }
    let title = xml_tag(entry, "title")
        .map(|value| html_unescape(&value))
        .filter(|value| !value.trim().is_empty())
        .unwrap_or_else(|| tag.clone());
    let notes = xml_tag(entry, "content")
        .map(|value| html_unescape(&value))
        .unwrap_or_default();
    let published_at = xml_tag(entry, "updated").unwrap_or_default();
    Ok(ReleaseMeta {
        tag,
        title,
        notes,
        published_at,
        html_url,
    })
}

fn find_sha256(block: &str) -> Option<String> {
    let mut search_from = 0;
    while let Some(pos) = block[search_from..].find("sha256:") {
        let start = search_from + pos + 7;
        let end = start + 64;
        if block.len() >= end {
            let candidate = &block.as_bytes()[start..end];
            if candidate.iter().all(u8::is_ascii_hexdigit) {
                return Some(block[start..end].to_ascii_lowercase());
            }
        }
        search_from = start;
    }
    None
}

fn find_size(block: &str) -> u64 {
    for (unit, multiplier) in [("GB", 1e9_f64), ("MB", 1e6_f64), ("KB", 1e3_f64), ("Bytes", 1.0_f64)] {
        let needle = format!(" {unit}<");
        for (pos, _) in block.match_indices(&needle) {
            let before = &block[..pos];
            let start = before
                .rfind(|c: char| !(c.is_ascii_digit() || c == '.'))
                .map(|index| index + 1)
                .unwrap_or(0);
            if let Ok(value) = before[start..].parse::<f64>() {
                return (value * multiplier).round() as u64;
            }
        }
    }
    0
}

fn parse_expanded_assets(html: &str, tag: &str, platform: &str) -> Option<ReleaseAsset> {
    let marker = format!("/releases/download/{tag}/");
    let mut search_from = 0;
    while let Some(relative) = html[search_from..].find(&marker) {
        let marker_pos = search_from + relative;
        let href_prefix = html[..marker_pos].rfind("href=\"")?;
        let href_start = href_prefix + 6;
        let href_end = html[href_start..].find('"')? + href_start;
        let href = &html[href_start..href_end];
        if !href.contains(&marker) {
            search_from = marker_pos + marker.len();
            continue;
        }
        let name = href.rsplit('/').next().unwrap_or("").to_string();
        let block_end = html[href_end..]
            .find("/releases/download/")
            .map(|index| href_end + index)
            .unwrap_or(html.len());
        if asset_matches(platform, &name) {
            let block = &html[href_end..block_end];
            let url = if href.starts_with("http") {
                href.to_string()
            } else {
                format!("https://github.com{href}")
            };
            return Some(ReleaseAsset {
                name,
                url,
                size: find_size(block),
                digest: find_sha256(block),
            });
        }
        search_from = block_end.max(marker_pos + marker.len());
    }
    None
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
    let cached = cached_release();
    let atom_etag = cached.as_ref().and_then(|c| c.atom_etag.as_deref());
    let atom_outcome = fetch_text(&client, RELEASES_ATOM, atom_etag, Some("application/atom+xml"))?;
    let (meta, atom_etag_out) = match atom_outcome {
        FetchOutcome::NotModified => {
            let cached = cached
                .clone()
                .ok_or_else(|| "update feed returned HTTP 304 without cache".to_string())?;
            let meta = ReleaseMeta {
                tag: cached.tag,
                title: cached.title,
                notes: cached.notes,
                published_at: cached.published_at,
                html_url: cached.html_url,
            };
            (meta, cached.atom_etag)
        }
        FetchOutcome::Modified { text, etag } => (parse_atom_feed(&text)?, etag),
    };

    let same_tag = cached.as_ref().map(|c| c.tag == meta.tag).unwrap_or(false);
    let assets_etag = if same_tag {
        cached.as_ref().and_then(|c| c.assets_etag.as_deref())
    } else {
        None
    };
    let assets_url = format!("{RELEASES_EXPANDED}{}", meta.tag);
    let assets_outcome = fetch_text(&client, &assets_url, assets_etag, Some("text/html"))?;
    let (asset, assets_etag_out) = match assets_outcome {
        FetchOutcome::NotModified => {
            let cached = cached
                .clone()
                .ok_or_else(|| "release assets returned HTTP 304 without cache".to_string())?;
            let asset = cached
                .asset_name
                .zip(cached.asset_url)
                .map(|(name, url)| ReleaseAsset {
                    name,
                    url,
                    size: cached.asset_size,
                    digest: cached.asset_digest,
                });
            (asset, cached.assets_etag)
        }
        FetchOutcome::Modified { text, etag } => {
            (parse_expanded_assets(&text, &meta.tag, platform), etag)
        }
    };

    let release = CachedRelease {
        atom_etag: atom_etag_out,
        assets_etag: assets_etag_out,
        tag: meta.tag,
        title: meta.title,
        notes: meta.notes,
        published_at: meta.published_at,
        html_url: meta.html_url,
        asset_name: asset.as_ref().map(|a| a.name.clone()),
        asset_url: asset.as_ref().map(|a| a.url.clone()),
        asset_size: asset.as_ref().map(|a| a.size).unwrap_or(0),
        asset_digest: asset.as_ref().and_then(|a| a.digest.clone()),
    };
    let info = info_from_release(platform, current_version, digest_now, &release);
    *RELEASE_CACHE.lock().unwrap_or_else(|e| e.into_inner()) = Some(release);
    Ok(info)
}

#[tauri::command]
pub async fn check_for_update(
    app: AppHandle,
    current_digest: Option<String>,
) -> Result<UpdateInfo, String> {
    if cfg!(feature = "fdroid") {
        return Ok(no_update(
            platform(),
            app.package_info().version.to_string(),
            None,
        ));
    }
    let digest = remembered_digest(current_digest);
    let platform = platform();
    let current_version = app.package_info().version.to_string();
    let handle = app.clone();
    let task_digest = digest.clone();
    let task = tauri::async_runtime::spawn_blocking(move || check_sync(&handle, task_digest)).await;
    match task {
        Ok(Ok(info)) => Ok(info),
        _ => {
            let cached = cached_release();
            match cached {
                Some(release) => Ok(info_from_release(
                    platform,
                    current_version,
                    digest,
                    &release,
                )),
                None => Ok(no_update(platform, current_version, digest)),
            }
        }
    }
}

pub fn start_background_checks(app: AppHandle) {
    if cfg!(feature = "fdroid") {
        return;
    }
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
    if cfg!(feature = "fdroid") {
        return Err("Updates are managed by F-Droid in this build.".to_string());
    }
    let handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || download_sync(&handle, &url, digest.as_deref()))
        .await
        .map_err(|e| format!("update download task failed: {e}"))?
}

#[tauri::command]
pub fn apply_update(app: AppHandle, path: String) -> Result<(), String> {
    if cfg!(feature = "fdroid") {
        return Err("Updates are managed by F-Droid in this build.".to_string());
    }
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
