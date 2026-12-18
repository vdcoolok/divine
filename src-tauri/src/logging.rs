use serde::Serialize;
use std::collections::VecDeque;
use std::sync::{Mutex, OnceLock};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter};

const MAX_LOGS: usize = 4000;

#[derive(Clone, Serialize)]
pub struct NativeLogEntry {
    pub id: u64,
    pub ts: u64,
    pub level: String,
    pub source: String,
    pub message: String,
}

struct LogState {
    next_id: u64,
    entries: VecDeque<NativeLogEntry>,
}

impl LogState {
    fn new() -> Self {
        Self {
            next_id: 1,
            entries: VecDeque::with_capacity(MAX_LOGS),
        }
    }
}

static LOGS: OnceLock<Mutex<LogState>> = OnceLock::new();
static APP_HANDLE: OnceLock<AppHandle> = OnceLock::new();

fn state() -> &'static Mutex<LogState> {
    LOGS.get_or_init(|| Mutex::new(LogState::new()))
}

pub fn init(app: AppHandle) {
    let _ = APP_HANDLE.set(app);
}

pub fn push(level: &str, source: &str, message: impl Into<String>) {
    let entry = {
        let mut guard = state().lock().unwrap_or_else(|e| e.into_inner());
        let id = guard.next_id;
        guard.next_id += 1;
        let ts = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);
        let entry = NativeLogEntry {
            id,
            ts,
            level: level.to_string(),
            source: source.to_string(),
            message: message.into(),
        };
        if guard.entries.len() >= MAX_LOGS {
            guard.entries.pop_front();
        }
        guard.entries.push_back(entry.clone());
        entry
    };
    if let Some(app) = APP_HANDLE.get() {
        let _ = app.emit("divine-log", entry);
    }
}

pub fn snapshot() -> Vec<NativeLogEntry> {
    let guard = state().lock().unwrap_or_else(|e| e.into_inner());
    guard.entries.iter().cloned().collect()
}

pub fn clear() {
    let mut guard = state().lock().unwrap_or_else(|e| e.into_inner());
    guard.entries.clear();
}

#[tauri::command]
pub fn get_native_logs() -> Vec<NativeLogEntry> {
    snapshot()
}

#[tauri::command]
pub fn clear_native_logs() {
    clear();
}
