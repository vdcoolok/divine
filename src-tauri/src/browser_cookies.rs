use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::SystemTime;

use serde_json::Value;

use crate::provider_login::{
    apple_music_payload_from_cookies, google_payload_from_cookies, spotify_payload_from_cookies,
};

static COOKIE_COPY: AtomicU64 = AtomicU64::new(0);

struct Profile {
    path: PathBuf,
    modified: SystemTime,
    kind: StoreKind,
}

enum StoreKind {
    Firefox,
    Chromium {
        root: PathBuf,
        keyring: Vec<&'static str>,
    },
}

pub fn provider_payload(provider: &str) -> Option<Value> {
    let mut profiles = profiles();
    profiles.sort_by(|a, b| b.modified.cmp(&a.modified));
    for profile in profiles {
        let cookies = match &profile.kind {
            StoreKind::Firefox => read_firefox(&profile.path, provider),
            StoreKind::Chromium { root, keyring } => {
                read_chromium(&profile.path, root, keyring, provider)
            }
        };
        if cookies.is_empty() {
            continue;
        }
        let payload = match provider {
            "google" => google_payload_from_cookies(&cookies),
            "spotify" => spotify_payload_from_cookies(&cookies),
            "apple_music" | "apple" => apple_music_payload_from_cookies(&cookies),
            _ => None,
        };
        if payload.is_some() {
            return payload;
        }
    }
    None
}

fn profiles() -> Vec<Profile> {
    let mut out = Vec::new();
    #[cfg(target_os = "linux")]
    {
        if let Some(home) = dirs::home_dir() {
            for root in [
                home.join(".mozilla/firefox"),
                home.join(".librewolf"),
                home.join(".waterfox"),
                home.join(".zen"),
                home.join("snap/firefox/common/.mozilla/firefox"),
                home.join(".var/app/org.mozilla.firefox/.mozilla/firefox"),
            ] {
                add_firefox_profiles(&root, &mut out);
            }
        }
        if let Some(config) = dirs::config_dir() {
            for root in [
                config.join("mozilla/firefox"),
                config.join("librewolf"),
                config.join("waterfox"),
                config.join("zen"),
                config.join("net.mullvad.MullvadBrowser"),
            ] {
                add_firefox_profiles(&root, &mut out);
            }
            let roots: [(&str, &[&'static str]); 7] = [
                ("BraveSoftware/Brave-Browser", &["brave"]),
                ("google-chrome", &["chrome"]),
                ("chromium", &["chromium"]),
                ("microsoft-edge", &["microsoft-edge", "chromium"]),
                ("vivaldi", &["vivaldi", "chrome"]),
                ("opera", &["opera", "chromium"]),
                ("BraveSoftware/Brave-Browser-Beta", &["brave"]),
            ];
            for (dir, keyring) in roots {
                add_chromium_profiles(&config.join(dir), keyring, &mut out);
            }
        }
    }
    #[cfg(target_os = "windows")]
    {
        if let Some(config) = dirs::config_dir() {
            for root in [
                config.join("Mozilla/Firefox/Profiles"),
                config.join("LibreWolf/Profiles"),
                config.join("Waterfox/Profiles"),
            ] {
                add_firefox_profiles(&root, &mut out);
            }
            add_chromium_profiles(
                &config.join("Opera Software/Opera Stable"),
                &[],
                &mut out,
            );
        }
        if let Some(local) = dirs::data_local_dir() {
            let roots: [&str; 6] = [
                "BraveSoftware/Brave-Browser/User Data",
                "Google/Chrome/User Data",
                "Chromium/User Data",
                "Microsoft/Edge/User Data",
                "Vivaldi/User Data",
                "Microsoft/Edge Beta/User Data",
            ];
            for dir in roots {
                add_chromium_profiles(&local.join(dir), &[], &mut out);
            }
        }
    }
    out
}

fn add_firefox_profiles(root: &Path, out: &mut Vec<Profile>) {
    let Ok(entries) = fs::read_dir(root) else {
        return;
    };
    for entry in entries.flatten() {
        let db = entry.path().join("cookies.sqlite");
        if let Some(modified) = modified(&db) {
            out.push(Profile {
                path: db,
                modified,
                kind: StoreKind::Firefox,
            });
        }
    }
}

fn add_chromium_profiles(root: &Path, keyring: &[&'static str], out: &mut Vec<Profile>) {
    let mut dirs = vec![root.to_path_buf()];
    if let Ok(entries) = fs::read_dir(root) {
        for entry in entries.flatten() {
            let name = entry.file_name();
            let name = name.to_string_lossy();
            if (name == "Default" || name.starts_with("Profile ")) && entry.path().is_dir() {
                dirs.push(entry.path());
            }
        }
    }
    for dir in dirs {
        for candidate in [dir.join("Network").join("Cookies"), dir.join("Cookies")] {
            if let Some(modified) = modified(&candidate) {
                out.push(Profile {
                    path: candidate,
                    modified,
                    kind: StoreKind::Chromium {
                        root: root.to_path_buf(),
                        keyring: keyring.to_vec(),
                    },
                });
                break;
            }
        }
    }
}

fn modified(path: &Path) -> Option<SystemTime> {
    fs::metadata(path).ok()?.modified().ok()
}

fn matches_provider(host: &str, provider: &str) -> bool {
    let host = host.trim_start_matches('.').to_ascii_lowercase();
    match provider {
        "google" => {
            host == "google.com"
                || host.ends_with(".google.com")
                || host == "youtube.com"
                || host.ends_with(".youtube.com")
        }
        "spotify" => host == "spotify.com" || host.ends_with(".spotify.com"),
        "apple_music" | "apple" => {
            host == "apple.com" || host.ends_with(".apple.com")
        }
        _ => false,
    }
}

fn read_firefox(path: &Path, provider: &str) -> Vec<(String, String)> {
    let Some(rows) = with_cookie_db(path, |conn| {
        let mut stmt = conn.prepare("SELECT host, name, value FROM moz_cookies")?;
        let mapped = stmt.query_map([], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
            ))
        })?;
        let mut out = Vec::new();
        for row in mapped {
            out.push(row?);
        }
        Ok(out)
    }) else {
        return Vec::new();
    };
    rows.into_iter()
        .filter(|(host, name, value)| {
            !name.is_empty() && !value.is_empty() && matches_provider(host, provider)
        })
        .map(|(_, name, value)| (name, value))
        .collect()
}

fn read_chromium(
    path: &Path,
    root: &Path,
    keyring: &[&'static str],
    provider: &str,
) -> Vec<(String, String)> {
    let decryptor = Decryptor::new(root, keyring);
    let Some((meta_version, rows)) = with_cookie_db(path, |conn| {
        let meta_version = conn
            .query_row("SELECT value FROM meta WHERE key = 'version'", [], |row| {
                row.get::<_, String>(0)
            })
            .ok()
            .and_then(|value| value.parse::<i64>().ok())
            .unwrap_or(0);
        let mut stmt =
            conn.prepare("SELECT host_key, name, value, encrypted_value FROM cookies")?;
        let mapped = stmt.query_map([], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, Option<String>>(2)?.unwrap_or_default(),
                row.get::<_, Option<Vec<u8>>>(3)?.unwrap_or_default(),
            ))
        })?;
        let mut out = Vec::new();
        for row in mapped {
            out.push(row?);
        }
        Ok((meta_version, out))
    }) else {
        return Vec::new();
    };
    let mut cookies = Vec::new();
    for (host, name, value, encrypted) in rows {
        if name.is_empty() || !matches_provider(&host, provider) {
            continue;
        }
        let value = if !value.is_empty() {
            value
        } else {
            let Some(value) = decryptor.decrypt(&host, &encrypted, meta_version) else {
                continue;
            };
            value
        };
        if !value.is_empty() {
            cookies.push((name, value));
        }
    }
    cookies
}

fn with_cookie_db<T>(
    path: &Path,
    read: impl FnOnce(&rusqlite::Connection) -> rusqlite::Result<T>,
) -> Option<T> {
    let id = COOKIE_COPY.fetch_add(1, Ordering::Relaxed);
    let tmp = std::env::temp_dir().join(format!(
        "divine-cookies-{}-{id}.sqlite",
        std::process::id()
    ));
    fs::copy(path, &tmp).ok()?;
    for suffix in ["-wal", "-shm"] {
        let src = suffixed(path, suffix);
        if src.is_file() {
            let _ = fs::copy(&src, suffixed(&tmp, suffix));
        }
    }
    let result = rusqlite::Connection::open(&tmp)
        .ok()
        .and_then(|conn| read(&conn).ok());
    let _ = fs::remove_file(&tmp);
    for suffix in ["-wal", "-shm", "-journal"] {
        let _ = fs::remove_file(suffixed(&tmp, suffix));
    }
    result
}

fn suffixed(path: &Path, suffix: &str) -> PathBuf {
    let mut value = path.as_os_str().to_os_string();
    value.push(suffix);
    PathBuf::from(value)
}

#[cfg(target_os = "linux")]
use aes::cipher::{generic_array::GenericArray, BlockDecrypt, KeyInit};
#[cfg(target_os = "linux")]
use hmac::{Hmac, Mac};
#[cfg(target_os = "linux")]
use sha1::Sha1;
#[cfg(target_os = "linux")]
use std::collections::HashMap;
#[cfg(target_os = "linux")]
use std::sync::{Mutex, OnceLock};

#[cfg(target_os = "linux")]
struct Decryptor {
    keys: Vec<[u8; 16]>,
}

#[cfg(target_os = "linux")]
impl Decryptor {
    fn new(_root: &Path, keyring: &[&'static str]) -> Self {
        let mut keys = Vec::new();
        if let Some(secret) = keyring_secret(keyring) {
            keys.push(derive_linux_key(&secret));
        }
        keys.push(derive_linux_key(b"peanuts"));
        keys.push(derive_linux_key(b""));
        Self { keys }
    }

    fn decrypt(&self, _host: &str, encrypted: &[u8], meta_version: i64) -> Option<String> {
        if encrypted.len() < 3 {
            return None;
        }
        let version = &encrypted[..3];
        if version != b"v10" && version != b"v11" {
            return None;
        }
        let ciphertext = &encrypted[3..];
        for key in &self.keys {
            let Some(mut plain) = aes_cbc_decrypt(key, ciphertext) else {
                continue;
            };
            if meta_version >= 24 {
                if plain.len() < 32 {
                    continue;
                }
                plain.drain(..32);
            }
            if let Ok(text) = String::from_utf8(plain) {
                return Some(text);
            }
        }
        None
    }
}

#[cfg(target_os = "linux")]
fn derive_linux_key(password: &[u8]) -> [u8; 16] {
    let Ok(mut mac) = <Hmac<Sha1> as Mac>::new_from_slice(password) else {
        return [0; 16];
    };
    mac.update(b"saltysalt");
    mac.update(&[0, 0, 0, 1]);
    let result = mac.finalize().into_bytes();
    let mut key = [0u8; 16];
    key.copy_from_slice(&result[..16]);
    key
}

#[cfg(target_os = "linux")]
fn keyring_secret(attrs: &[&'static str]) -> Option<Vec<u8>> {
    static CACHE: OnceLock<Mutex<HashMap<String, Option<Vec<u8>>>>> = OnceLock::new();
    let key = attrs.join(",");
    let cache = CACHE.get_or_init(|| Mutex::new(HashMap::new()));
    if let Ok(guard) = cache.lock() {
        if let Some(found) = guard.get(&key) {
            return found.clone();
        }
    }
    let mut found = None;
    for attr in attrs {
        let Ok(output) = std::process::Command::new("secret-tool")
            .args(["search", "--all", "application", attr])
            .output()
        else {
            continue;
        };
        if !output.status.success() {
            continue;
        }
        let text = String::from_utf8_lossy(&output.stdout);
        for line in text.lines() {
            if let Some(secret) = line.trim().strip_prefix("secret = ") {
                let value = secret.trim();
                if !value.is_empty() {
                    found = Some(value.as_bytes().to_vec());
                    break;
                }
            }
        }
        if found.is_some() {
            break;
        }
    }
    if let Ok(mut guard) = cache.lock() {
        guard.insert(key, found.clone());
    }
    found
}

#[cfg(target_os = "linux")]
fn aes_cbc_decrypt(key: &[u8; 16], ciphertext: &[u8]) -> Option<Vec<u8>> {
    if ciphertext.is_empty() || ciphertext.len() % 16 != 0 {
        return None;
    }
    let cipher = aes::Aes128::new(GenericArray::from_slice(key));
    let mut previous = [b' '; 16];
    let mut out = Vec::with_capacity(ciphertext.len());
    for chunk in ciphertext.chunks_exact(16) {
        let mut block = GenericArray::clone_from_slice(chunk);
        cipher.decrypt_block(&mut block);
        for i in 0..16 {
            out.push(block[i] ^ previous[i]);
        }
        previous.copy_from_slice(chunk);
    }
    let pad = *out.last()? as usize;
    if pad == 0 || pad > 16 || pad > out.len() {
        return None;
    }
    if !out[out.len() - pad..].iter().all(|&b| b == pad as u8) {
        return None;
    }
    out.truncate(out.len() - pad);
    Some(out)
}

#[cfg(target_os = "windows")]
struct Decryptor {
    key: Option<[u8; 32]>,
}

#[cfg(target_os = "windows")]
impl Decryptor {
    fn new(root: &Path, _keyring: &[&'static str]) -> Self {
        Self {
            key: windows_v10_key(root),
        }
    }

    fn decrypt(&self, _host: &str, encrypted: &[u8], meta_version: i64) -> Option<String> {
        let mut plain = if let Some(payload) = encrypted.strip_prefix(b"v10") {
            let key = self.key.as_ref()?;
            if payload.len() < 28 {
                return None;
            }
            let (nonce, rest) = payload.split_at(12);
            use aes_gcm::aead::Aead;
            use aes_gcm::{Aes256Gcm, KeyInit, Nonce};
            let cipher = Aes256Gcm::new_from_slice(key).ok()?;
            cipher.decrypt(Nonce::from_slice(nonce), rest).ok()?
        } else if encrypted.starts_with(b"v20") {
            return None;
        } else {
            dpapi_unprotect(encrypted)?
        };
        if meta_version >= 24 {
            if plain.len() < 32 {
                return None;
            }
            plain.drain(..32);
        }
        String::from_utf8(plain).ok()
    }
}

#[cfg(target_os = "windows")]
fn windows_v10_key(root: &Path) -> Option<[u8; 32]> {
    let raw = fs::read(root.join("Local State")).ok()?;
    let state: Value = serde_json::from_slice(&raw).ok()?;
    let encoded = state.get("os_crypt")?.get("encrypted_key")?.as_str()?;
    use base64::Engine as _;
    let decoded = base64::engine::general_purpose::STANDARD
        .decode(encoded)
        .ok()?;
    let blob = decoded.strip_prefix(b"DPAPI")?;
    let key = dpapi_unprotect(blob)?;
    key.try_into().ok()
}

#[cfg(target_os = "windows")]
fn dpapi_unprotect(data: &[u8]) -> Option<Vec<u8>> {
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Cryptography::{CryptUnprotectData, CRYPT_INTEGER_BLOB};
    if data.is_empty() {
        return None;
    }
    let mut input = CRYPT_INTEGER_BLOB {
        cbData: data.len() as u32,
        pbData: data.as_ptr() as *mut u8,
    };
    let mut output = CRYPT_INTEGER_BLOB {
        cbData: 0,
        pbData: std::ptr::null_mut(),
    };
    unsafe {
        let ok = CryptUnprotectData(
            &input,
            std::ptr::null_mut(),
            std::ptr::null(),
            std::ptr::null(),
            std::ptr::null(),
            0,
            &mut output,
        );
        if ok == 0 {
            return None;
        }
        let out = std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec();
        LocalFree(output.pbData as _);
        Some(out)
    }
}
