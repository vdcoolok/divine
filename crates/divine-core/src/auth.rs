//! Persistent provider authentication state (cookies, tokens, profile).

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct AuthState {
    pub youtube_cookies: Option<String>,
    pub youtube_visitor_data: Option<String>,
    pub youtube_data_sync_id: Option<String>,
    pub youtube_account_name: Option<String>,
    pub youtube_account_thumbnail: Option<String>,

    pub spotify_sp_dc: Option<String>,
    pub spotify_sp_key: Option<String>,
    pub spotify_access_token: Option<String>,
    pub spotify_token_expires_at: Option<i64>,
    pub spotify_client_id: Option<String>,
    pub spotify_account_name: Option<String>,
    pub spotify_account_thumbnail: Option<String>,
    pub spotify_account_id: Option<String>,
}

impl AuthState {
    pub fn youtube_connected(&self) -> bool {
        self.youtube_cookies
            .as_deref()
            .map(|c| {
                (c.contains("SAPISID=")
                    || c.contains("__Secure-3PAPISID=")
                    || c.contains("__Secure-1PAPISID="))
                    && c.contains("LOGIN_INFO=")
            })
            .unwrap_or(false)
    }

    pub fn spotify_connected(&self) -> bool {
        self.spotify_sp_dc.as_deref().map(|s| !s.is_empty()).unwrap_or(false)
    }
}

/// Thread-safe auth store persisted as JSON next to the database.
#[derive(Debug)]
pub struct AuthStore {
    path: PathBuf,
    state: Mutex<AuthState>,
}

impl AuthStore {
    pub fn open(path: PathBuf) -> Self {
        let state = fs::read_to_string(&path)
            .ok()
            .and_then(|raw| serde_json::from_str::<AuthState>(&raw).ok())
            .unwrap_or_default();
        Self {
            path,
            state: Mutex::new(state),
        }
    }

    pub fn snapshot(&self) -> AuthState {
        self.state.lock().map(|g| g.clone()).unwrap_or_default()
    }

    pub fn update<F: FnOnce(&mut AuthState)>(&self, f: F) -> AuthState {
        let next = {
            let mut guard = self.state.lock().unwrap_or_else(|e| e.into_inner());
            f(&mut guard);
            guard.clone()
        };
        let _ = save_json(&self.path, &next);
        next
    }

    pub fn clear(&self) -> AuthState {
        self.update(|s| *s = AuthState::default())
    }

    pub fn path(&self) -> &Path {
        &self.path
    }
}

pub fn save_json<T: Serialize>(path: &Path, value: &T) -> std::io::Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let tmp = path.with_extension("json.tmp");
    let data = serde_json::to_vec_pretty(value)
        .map_err(|e| std::io::Error::new(std::io::ErrorKind::InvalidData, e))?;
    fs::write(&tmp, data)?;
    fs::rename(&tmp, path)?;
    Ok(())
}

pub fn load_json<T: for<'de> Deserialize<'de> + Default>(path: &Path) -> T {
    fs::read_to_string(path)
        .ok()
        .and_then(|raw| serde_json::from_str::<T>(&raw).ok())
        .unwrap_or_default()
}
