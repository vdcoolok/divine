use serde::{Deserialize, Serialize};
use std::collections::VecDeque;
use std::fs::OpenOptions;
use std::io::Write;
use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager};

const MAX_LOGS: usize = 4000;

#[derive(Clone, Serialize, Deserialize)]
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
    path: Option<PathBuf>,
    disk_lines: usize,
}

impl LogState {
    fn new() -> Self {
        Self {
            next_id: 1,
            entries: VecDeque::with_capacity(MAX_LOGS),
            path: None,
            disk_lines: 0,
        }
    }
}

static LOGS: OnceLock<Mutex<LogState>> = OnceLock::new();
static APP_HANDLE: OnceLock<AppHandle> = OnceLock::new();

fn state() -> &'static Mutex<LogState> {
    LOGS.get_or_init(|| Mutex::new(LogState::new()))
}

fn load_entries(path: &PathBuf) -> Vec<NativeLogEntry> {
    let Ok(content) = std::fs::read_to_string(path) else {
        return Vec::new();
    };
    content
        .lines()
        .filter(|line| !line.trim().is_empty())
        .filter_map(|line| serde_json::from_str::<NativeLogEntry>(line).ok())
        .collect()
}

fn write_entries(path: &PathBuf, entries: &VecDeque<NativeLogEntry>) -> bool {
    let mut content = String::new();
    for entry in entries {
        let Ok(line) = serde_json::to_string(entry) else {
            continue;
        };
        content.push_str(&line);
        content.push('\n');
    }
    let tmp = path.with_extension("jsonl.tmp");
    if std::fs::write(&tmp, content).is_err() {
        return false;
    }
    std::fs::rename(&tmp, path).is_ok()
}

fn compact(guard: &mut LogState) {
    let Some(path) = guard.path.clone() else {
        return;
    };
    if write_entries(&path, &guard.entries) {
        guard.disk_lines = guard.entries.len();
    }
}

pub fn init(app: AppHandle) {
    let _ = APP_HANDLE.set(app.clone());
    let Ok(dir) = app.path().app_data_dir() else {
        return;
    };
    let logs_dir = dir.join("logs");
    if std::fs::create_dir_all(&logs_dir).is_err() {
        return;
    }
    let path = logs_dir.join("native.jsonl");
    let mut restored = load_entries(&path);
    let total_lines = restored.len();
    if restored.len() > MAX_LOGS {
        let keep_from = restored.len() - MAX_LOGS;
        restored.drain(..keep_from);
    }
    let mut guard = state().lock().unwrap_or_else(|e| e.into_inner());
    let max_id = restored.iter().map(|entry| entry.id).max().unwrap_or(0);
    guard.next_id = max_id.saturating_add(1);
    guard.entries = restored.into_iter().collect();
    guard.path = Some(path);
    guard.disk_lines = total_lines;
    if total_lines > MAX_LOGS {
        compact(&mut guard);
    }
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
        if let Some(path) = guard.path.clone() {
            if let Ok(line) = serde_json::to_string(&entry) {
                if let Ok(mut file) = OpenOptions::new().create(true).append(true).open(&path) {
                    if writeln!(file, "{line}").is_ok() {
                        guard.disk_lines += 1;
                    }
                }
            }
            if guard.disk_lines > MAX_LOGS * 2 {
                compact(&mut guard);
            }
        }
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
    guard.disk_lines = 0;
    if let Some(path) = guard.path.clone() {
        let _ = std::fs::write(&path, "");
    }
}

#[tauri::command]
pub fn get_native_logs() -> Vec<NativeLogEntry> {
    snapshot()
}

#[tauri::command]
pub fn clear_native_logs() {
    clear();
}
