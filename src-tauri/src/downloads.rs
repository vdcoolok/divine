//! Offline track downloads: persisted index, background download workers,
//! progress events, and local file resolution for the loopback proxy.

use crate::commands::{
    PlayTrackPayload, requested_quality_is_lossless, resolve_track_stream_with_options,
};
use divine_core::auth::AuthStore;
use divine_core::db::Database;
use divine_core::models::{Track, TrackSource};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet, VecDeque};
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, State};

pub const DOWNLOAD_EVENT_CHANGED: &str = "downloads-changed";
pub const DOWNLOAD_EVENT_PROGRESS: &str = "download-progress";
const MAX_CONCURRENT_DOWNLOADS: usize = 8;
const PROGRESS_INTERVAL: Duration = Duration::from_millis(160);
const FALLBACK_UA: &str = "Mozilla/5.0 (Linux; Android 14; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum DownloadStatus {
    Queued,
    Downloading,
    Paused,
    Completed,
    Failed,
    Cancelled,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DownloadEntry {
    pub track_id: String,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub duration_ms: u32,
    pub thumbnail: Option<String>,
    pub source: TrackSource,
    pub quality: String,
    pub file_name: String,
    pub downloaded: u64,
    pub total: u64,
    pub status: DownloadStatus,
    pub error: Option<String>,
    pub created_at: u64,
}

#[derive(Debug, Clone, Serialize)]
pub struct DownloadProgress {
    pub track_id: String,
    pub status: DownloadStatus,
    pub downloaded: u64,
    pub total: u64,
    pub error: Option<String>,
}

pub struct ResolvedDownload {
    pub url: String,
    pub user_agent: Option<String>,
    pub referer: Option<String>,
    /// Effective quality after provider fallback (e.g. High 320 for a track
    /// that had no Monochrome lossless match).
    pub quality: String,
}

struct DownloadControl {
    cancelled: AtomicBool,
    paused: AtomicBool,
    started: AtomicBool,
    gate: Mutex<()>,
    wake: Condvar,
    generation: u64,
}

impl DownloadControl {
    fn new(generation: u64) -> Self {
        Self {
            cancelled: AtomicBool::new(false),
            paused: AtomicBool::new(false),
            started: AtomicBool::new(false),
            gate: Mutex::new(()),
            wake: Condvar::new(),
            generation,
        }
    }

    fn cancel(&self) {
        let _guard = self.gate.lock().unwrap_or_else(|e| e.into_inner());
        self.cancelled.store(true, Ordering::SeqCst);
        self.wake.notify_all();
    }

    fn pause(&self) {
        let _guard = self.gate.lock().unwrap_or_else(|e| e.into_inner());
        self.paused.store(true, Ordering::SeqCst);
    }

    fn resume(&self) {
        let _guard = self.gate.lock().unwrap_or_else(|e| e.into_inner());
        self.paused.store(false, Ordering::SeqCst);
        self.wake.notify_all();
    }

    fn is_cancelled(&self) -> bool {
        self.cancelled.load(Ordering::SeqCst)
    }

    fn is_paused(&self) -> bool {
        self.paused.load(Ordering::SeqCst)
    }

    fn mark_started(&self) {
        self.started.store(true, Ordering::SeqCst);
    }

    fn is_started(&self) -> bool {
        self.started.load(Ordering::SeqCst)
    }

    /// Blocks while paused. Returns false when the job was cancelled.
    fn wait_while_paused(&self) -> bool {
        if !self.paused.load(Ordering::SeqCst) {
            return !self.is_cancelled();
        }
        let mut guard = self.gate.lock().unwrap_or_else(|e| e.into_inner());
        while self.paused.load(Ordering::SeqCst) && !self.is_cancelled() {
            guard = self.wake.wait(guard).unwrap_or_else(|e| e.into_inner());
        }
        !self.is_cancelled()
    }
}

pub type ResolveFn = Box<dyn FnOnce() -> Result<ResolvedDownload, String> + Send>;

pub struct PendingDownload {
    pub track: Track,
    pub quality: String,
    pub resolve: ResolveFn,
}

struct DownloadJob {
    track_id: String,
    track: Track,
    quality: String,
    control: Arc<DownloadControl>,
    resolve: ResolveFn,
}

struct Inner {
    entries: HashMap<String, DownloadEntry>,
    order: Vec<String>,
    controls: HashMap<String, Arc<DownloadControl>>,
    jobs: VecDeque<DownloadJob>,
    paused_jobs: HashMap<String, DownloadJob>,
    workers: usize,
    next_generation: u64,
}

#[derive(Clone)]
pub struct DownloadManager {
    inner: Arc<Mutex<Inner>>,
    dir: PathBuf,
    client: reqwest::blocking::Client,
}

impl DownloadManager {
    pub fn open(dir: PathBuf) -> Self {
        let _ = fs::create_dir_all(&dir);
        cleanup_partial_files(&dir);

        let mut entries = HashMap::new();
        let mut order = Vec::new();
        let index_path = dir.join("downloads.json");
        if let Ok(raw) = fs::read(&index_path) {
            if let Ok(parsed) = serde_json::from_slice::<Vec<DownloadEntry>>(&raw) {
                for mut entry in parsed {
                    if entry.track_id.trim().is_empty() {
                        continue;
                    }
                    match entry.status {
                        DownloadStatus::Completed => {
                            if !entry.file_name.is_empty() && dir.join(&entry.file_name).is_file() {
                                order.push(entry.track_id.clone());
                                entries.insert(entry.track_id.clone(), entry);
                            }
                        }
                        DownloadStatus::Failed => {
                            order.push(entry.track_id.clone());
                            entries.insert(entry.track_id.clone(), entry);
                        }
                        DownloadStatus::Queued
                        | DownloadStatus::Downloading
                        | DownloadStatus::Paused => {
                            entry.status = DownloadStatus::Failed;
                            entry.error = Some("Interrupted when Divine closed".to_string());
                            order.push(entry.track_id.clone());
                            entries.insert(entry.track_id.clone(), entry);
                        }
                        DownloadStatus::Cancelled => {}
                    }
                }
            }
        }

        prune_unreferenced_files(&dir, &entries);

        let client = reqwest::blocking::Client::builder()
            .connect_timeout(Duration::from_secs(20))
            .timeout(Duration::from_secs(600))
            .redirect(reqwest::redirect::Policy::limited(6))
            .build()
            .unwrap_or_else(|_| reqwest::blocking::Client::new());

        let manager = Self {
            inner: Arc::new(Mutex::new(Inner {
                entries,
                order,
                controls: HashMap::new(),
                jobs: VecDeque::new(),
                paused_jobs: HashMap::new(),
                workers: 0,
                next_generation: 0,
            })),
            dir,
            client,
        };
        manager.persist();
        manager
    }

    pub fn list(&self) -> Vec<DownloadEntry> {
        let inner = self.lock();
        inner
            .order
            .iter()
            .filter_map(|id| inner.entries.get(id).cloned())
            .collect()
    }

    pub fn get(&self, track_id: &str) -> Option<DownloadEntry> {
        self.lock().entries.get(track_id).cloned()
    }

    pub fn local_file(&self, track_id: &str) -> Option<PathBuf> {
        let entry = self.get(track_id)?;
        if entry.status != DownloadStatus::Completed || entry.file_name.is_empty() {
            return None;
        }
        let path = self.dir.join(&entry.file_name);
        path.is_file().then_some(path)
    }

    pub fn storage_stats(&self) -> (u64, u64) {
        let inner = self.lock();
        let mut bytes = 0u64;
        let mut count = 0u64;
        for entry in inner.entries.values() {
            if entry.status == DownloadStatus::Completed {
                count += 1;
                bytes = bytes.saturating_add(entry.downloaded);
            }
        }
        (count, bytes)
    }

    pub fn enqueue_batch(&self, app: &AppHandle, items: Vec<PendingDownload>) -> Vec<String> {
        let mut accepted = Vec::new();
        let mut spawn_count = 0usize;
        {
            let mut inner = self.lock();
            let mut new_jobs = 0usize;
            for item in items {
                let PendingDownload {
                    track,
                    quality,
                    resolve,
                } = item;
                let track_id = track.id.trim().to_string();
                if track_id.is_empty() {
                    continue;
                }
                if let Some(existing) = inner.entries.get(&track_id) {
                    if matches!(
                        existing.status,
                        DownloadStatus::Queued
                            | DownloadStatus::Downloading
                            | DownloadStatus::Paused
                            | DownloadStatus::Completed
                    ) {
                        continue;
                    }
                }
                if let Some(old) = inner.controls.remove(&track_id) {
                    old.cancel();
                }
                inner.jobs.retain(|job| job.track_id != track_id);
                inner.paused_jobs.remove(&track_id);
                inner.next_generation = inner.next_generation.saturating_add(1);
                let generation = inner.next_generation;
                let control = Arc::new(DownloadControl::new(generation));
                let entry = DownloadEntry {
                    track_id: track_id.clone(),
                    title: track.title.clone(),
                    artist: track.artist.clone(),
                    album: track.album.clone(),
                    duration_ms: track.duration_ms,
                    thumbnail: track.thumbnail.clone(),
                    source: track.source.clone(),
                    quality: quality.clone(),
                    file_name: String::new(),
                    downloaded: 0,
                    total: 0,
                    status: DownloadStatus::Queued,
                    error: None,
                    created_at: SystemTime::now()
                        .duration_since(UNIX_EPOCH)
                        .map(|d| d.as_millis() as u64)
                        .unwrap_or(0),
                };
                if !inner.entries.contains_key(&track_id) {
                    inner.order.push(track_id.clone());
                }
                inner.entries.insert(track_id.clone(), entry);
                inner.controls.insert(track_id.clone(), control.clone());
                inner.jobs.push_back(DownloadJob {
                    track_id: track_id.clone(),
                    track,
                    quality,
                    control,
                    resolve,
                });
                accepted.push(track_id);
                new_jobs += 1;
            }
            let paused_inflight = inner
                .controls
                .values()
                .filter(|control| control.is_paused() && control.is_started())
                .count();
            let active_workers = inner.workers.saturating_sub(paused_inflight);
            let capacity = MAX_CONCURRENT_DOWNLOADS.saturating_sub(active_workers);
            spawn_count = capacity.min(new_jobs);
            inner.workers = inner.workers.saturating_add(spawn_count);
        }
        if !accepted.is_empty() {
            self.persist();
            self.emit_changed(app);
            for _ in 0..spawn_count {
                self.spawn_worker(app.clone());
            }
        }
        accepted
    }

    pub fn enqueue<F>(
        &self,
        app: &AppHandle,
        track: &Track,
        quality: &str,
        resolve: F,
    ) -> bool
    where
        F: FnOnce() -> Result<ResolvedDownload, String> + Send + 'static,
    {
        let item = PendingDownload {
            track: track.clone(),
            quality: quality.to_string(),
            resolve: Box::new(resolve),
        };
        !self.enqueue_batch(app, vec![item]).is_empty()
    }

    fn spawn_worker(&self, app: AppHandle) {
        let manager = self.clone();
        let worker_app = app.clone();
        let spawned = std::thread::Builder::new()
            .name("divine-download".into())
            .spawn(move || manager.worker_loop(worker_app));
        if spawned.is_err() {
            let mut inner = self.lock();
            inner.workers = inner.workers.saturating_sub(1);
            if inner.workers == 0 {
                let mut jobs: Vec<DownloadJob> = inner.jobs.drain(..).collect();
                jobs.extend(inner.paused_jobs.drain().map(|(_, job)| job));
                drop(inner);
                for job in jobs {
                    let message = "could not start download worker".to_string();
                    self.finish_failed(&app, &job.track_id, &job.control, message);
                }
                self.persist();
                self.emit_changed(&app);
            }
        }
    }

    fn worker_loop(&self, app: AppHandle) {
        loop {
            let job = {
                let mut inner = self.lock();
                match inner.jobs.pop_front() {
                    Some(job) => job,
                    None => {
                        inner.workers = inner.workers.saturating_sub(1);
                        return;
                    }
                }
            };
            let DownloadJob {
                track_id,
                track,
                quality,
                control,
                resolve,
            } = job;
            let prepared = {
                let mut inner = self.lock();
                if !Self::is_current(&inner, &track_id, &control) {
                    None
                } else if control.is_cancelled() {
                    inner.controls.remove(&track_id);
                    None
                } else if control.is_paused() {
                    inner.paused_jobs.insert(
                        track_id.clone(),
                        DownloadJob {
                            track_id: track_id.clone(),
                            track,
                            quality,
                            control,
                            resolve,
                        },
                    );
                    None
                } else {
                    let status = inner.entries.get(&track_id).map(|entry| entry.status.clone());
                    match status {
                        Some(DownloadStatus::Queued) => {
                            let payload = {
                                let entry = inner.entries.get_mut(&track_id).expect("queued entry");
                                entry.status = DownloadStatus::Downloading;
                                entry.error = None;
                                entry.downloaded = 0;
                                entry.total = 0;
                                DownloadProgress {
                                    track_id: entry.track_id.clone(),
                                    status: entry.status.clone(),
                                    downloaded: 0,
                                    total: 0,
                                    error: None,
                                }
                            };
                            control.mark_started();
                            Some((track, quality, control, resolve, payload))
                        }
                        Some(DownloadStatus::Paused) => {
                            inner.paused_jobs.insert(
                                track_id.clone(),
                                DownloadJob {
                                    track_id: track_id.clone(),
                                    track,
                                    quality,
                                    control,
                                    resolve,
                                },
                            );
                            None
                        }
                        _ => None,
                    }
                }
            };
            let Some((track, quality, control, resolve, payload)) = prepared else {
                continue;
            };
            let _ = app.emit(DOWNLOAD_EVENT_PROGRESS, payload);
            let outcome = self.download_inner(&app, &track, &quality, &control, resolve);
            match outcome {
                WorkerOutcome::Completed => {}
                WorkerOutcome::Cancelled => self.finish_cancelled(&app, &track_id, &control),
                WorkerOutcome::Failed(message) => {
                    if control.is_cancelled() {
                        self.finish_cancelled(&app, &track_id, &control);
                    } else {
                        self.finish_failed(&app, &track_id, &control, message);
                    }
                }
            }
        }
    }

    pub fn cancel(&self, app: &AppHandle, track_id: &str) -> bool {
        let mut changed = false;
        {
            let mut inner = self.lock();
            if let Some(entry) = inner.entries.get_mut(track_id) {
                if matches!(
                    entry.status,
                    DownloadStatus::Queued
                        | DownloadStatus::Downloading
                        | DownloadStatus::Paused
                ) {
                    entry.status = DownloadStatus::Cancelled;
                    entry.error = None;
                    entry.downloaded = 0;
                    changed = true;
                }
            }
            if let Some(control) = inner.controls.remove(track_id) {
                control.cancel();
            }
            inner.jobs.retain(|job| job.track_id != track_id);
            inner.paused_jobs.remove(track_id);
        }
        if changed {
            self.persist();
            self.emit_changed(app);
        }
        changed
    }

    pub fn pause(&self, app: &AppHandle, track_id: &str) -> bool {
        self.pause_many(app, Some(&[track_id.to_string()])) > 0
    }

    pub fn pause_many(&self, app: &AppHandle, track_ids: Option<&[String]>) -> usize {
        let changed = {
            let mut inner = self.lock();
            let ids: Vec<String> = match track_ids {
                Some(ids) => ids.to_vec(),
                None => inner.controls.keys().cloned().collect(),
            };
            let mut changed = 0usize;
            let mut moved_jobs: Vec<DownloadJob> = Vec::new();
            for id in ids {
                let Some(control) = inner.controls.get(&id).cloned() else {
                    continue;
                };
                let Some(status) = inner.entries.get(&id).map(|entry| entry.status.clone()) else {
                    continue;
                };
                if !matches!(status, DownloadStatus::Queued | DownloadStatus::Downloading) {
                    continue;
                }
                control.pause();
                if let Some(entry) = inner.entries.get_mut(&id) {
                    entry.status = DownloadStatus::Paused;
                    entry.error = None;
                }
                changed += 1;
                if status == DownloadStatus::Queued {
                    if let Some(pos) = inner.jobs.iter().position(|job| job.track_id == id) {
                        if let Some(job) = inner.jobs.remove(pos) {
                            moved_jobs.push(job);
                        }
                    }
                }
            }
            for job in moved_jobs {
                inner.paused_jobs.insert(job.track_id.clone(), job);
            }
            changed
        };
        if changed > 0 {
            self.persist();
            self.emit_changed(app);
        }
        changed
    }

    pub fn resume(&self, app: &AppHandle, track_id: &str) -> bool {
        self.resume_many(app, Some(&[track_id.to_string()])) > 0
    }

    pub fn resume_many(&self, app: &AppHandle, track_ids: Option<&[String]>) -> usize {
        let mut spawn_count = 0usize;
        let changed = {
            let mut inner = self.lock();
            let ids: Vec<String> = match track_ids {
                Some(ids) => ids.to_vec(),
                None => inner
                    .entries
                    .iter()
                    .filter(|(_, entry)| entry.status == DownloadStatus::Paused)
                    .map(|(id, _)| id.clone())
                    .collect(),
            };
            let mut changed = 0usize;
            let mut queued_resumed = 0usize;
            for id in ids {
                let Some(control) = inner.controls.get(&id).cloned() else {
                    continue;
                };
                let Some(status) = inner.entries.get(&id).map(|entry| entry.status.clone()) else {
                    continue;
                };
                if status != DownloadStatus::Paused {
                    continue;
                }
                control.resume();
                let started = control.is_started();
                if let Some(entry) = inner.entries.get_mut(&id) {
                    entry.status = if started {
                        DownloadStatus::Downloading
                    } else {
                        DownloadStatus::Queued
                    };
                    entry.error = None;
                }
                if !started {
                    if let Some(job) = inner.paused_jobs.remove(&id) {
                        inner.jobs.push_back(job);
                        queued_resumed += 1;
                    }
                }
                changed += 1;
            }
            if queued_resumed > 0 {
                let paused_inflight = inner
                    .controls
                    .values()
                    .filter(|control| control.is_paused() && control.is_started())
                    .count();
                let active_workers = inner.workers.saturating_sub(paused_inflight);
                let capacity = MAX_CONCURRENT_DOWNLOADS.saturating_sub(active_workers);
                spawn_count = capacity.min(queued_resumed);
                inner.workers = inner.workers.saturating_add(spawn_count);
            }
            changed
        };
        if changed > 0 {
            self.persist();
            self.emit_changed(app);
            for _ in 0..spawn_count {
                self.spawn_worker(app.clone());
            }
        }
        changed
    }

    pub fn stop_all(&self, app: &AppHandle) -> usize {
        let count = {
            let mut inner = self.lock();
            let controls: Vec<Arc<DownloadControl>> = inner.controls.drain().map(|(_, c)| c).collect();
            for control in &controls {
                control.cancel();
            }
            inner.jobs.clear();
            inner.paused_jobs.clear();
            let mut count = 0usize;
            for entry in inner.entries.values_mut() {
                if matches!(
                    entry.status,
                    DownloadStatus::Queued
                        | DownloadStatus::Downloading
                        | DownloadStatus::Paused
                ) {
                    entry.status = DownloadStatus::Cancelled;
                    entry.error = None;
                    entry.downloaded = 0;
                    count += 1;
                }
            }
            count
        };
        if count > 0 {
            self.persist();
            self.emit_changed(app);
        }
        count
    }

    pub fn remove(&self, app: &AppHandle, track_id: &str) -> bool {
        let entry = {
            let mut inner = self.lock();
            let entry = inner.entries.remove(track_id);
            inner.order.retain(|id| id != track_id);
            if let Some(control) = inner.controls.remove(track_id) {
                control.cancel();
            }
            inner.jobs.retain(|job| job.track_id != track_id);
            entry
        };
        let Some(entry) = entry else {
            return false;
        };
        if !entry.file_name.is_empty() {
            let _ = fs::remove_file(self.dir.join(&entry.file_name));
        }
        self.persist();
        self.emit_changed(app);
        true
    }

    pub fn remove_all(&self, app: &AppHandle) -> usize {
        let entries: Vec<DownloadEntry> = {
            let mut inner = self.lock();
            for control in inner.controls.values() {
                control.cancel();
            }
            inner.controls.clear();
            inner.jobs.clear();
            inner.paused_jobs.clear();
            inner.order.clear();
            inner.entries.drain().map(|(_, entry)| entry).collect()
        };
        for entry in &entries {
            if !entry.file_name.is_empty() {
                let _ = fs::remove_file(self.dir.join(&entry.file_name));
            }
        }
        cleanup_partial_files(&self.dir);
        self.persist();
        self.emit_changed(app);
        entries.len()
    }

    fn download_inner<F>(
        &self,
        app: &AppHandle,
        track: &Track,
        _quality: &str,
        control: &Arc<DownloadControl>,
        resolve: F,
    ) -> WorkerOutcome
    where
        F: FnOnce() -> Result<ResolvedDownload, String>,
    {
        let track_id = track.id.trim().to_string();
        if !control.wait_while_paused()
            || control.is_cancelled()
            || !self.worker_is_active(&track_id, control)
        {
            return WorkerOutcome::Cancelled;
        }

        let resolved = match resolve() {
            Ok(resolved) => resolved,
            Err(error) => {
                return if control.is_cancelled() {
                    WorkerOutcome::Cancelled
                } else {
                    WorkerOutcome::Failed(error)
                };
            }
        };
        self.update_quality(app, &track_id, control, &resolved.quality);
        if !control.wait_while_paused()
            || control.is_cancelled()
            || !self.worker_is_active(&track_id, control)
        {
            return WorkerOutcome::Cancelled;
        }

        let mut request = self
            .client
            .get(&resolved.url)
            .header(
                reqwest::header::USER_AGENT,
                resolved.user_agent.as_deref().unwrap_or(FALLBACK_UA),
            )
            .header(reqwest::header::ACCEPT, "*/*")
            .header(reqwest::header::ACCEPT_ENCODING, "identity")
            .header(reqwest::header::RANGE, "bytes=0-");
        if let Some(referer) = resolved.referer.as_deref() {
            request = request.header(reqwest::header::REFERER, referer);
        }
        let mut response = match request.send() {
            Ok(response) => response,
            Err(error) => {
                return if control.is_cancelled() {
                    WorkerOutcome::Cancelled
                } else {
                    WorkerOutcome::Failed(format!("download request failed: {error}"))
                };
            }
        };
        let status = response.status();
        if !status.is_success() {
            return WorkerOutcome::Failed(format!("stream returned HTTP {}", status.as_u16()));
        }
        let content_type = response
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("")
            .to_string();
        let total = response
            .headers()
            .get(reqwest::header::CONTENT_RANGE)
            .and_then(|value| value.to_str().ok())
            .and_then(content_range_total)
            .or_else(|| response.content_length())
            .unwrap_or(0);
        let stem = safe_stem(&track_id);
        let generation = control.generation;
        let temp_path = self.dir.join(format!("{stem}-{generation}.part"));
        let _ = fs::remove_file(&temp_path);
        let mut file = match File::create(&temp_path) {
            Ok(file) => file,
            Err(error) => {
                return WorkerOutcome::Failed(format!("could not create download file: {error}"))
            }
        };

        let mut downloaded = 0u64;
        let mut buffer = vec![0u8; 64 * 1024];
        let mut sniff_sample = Vec::with_capacity(32);
        let mut last_emit = Instant::now() - PROGRESS_INTERVAL;
        loop {
            if !control.wait_while_paused()
                || control.is_cancelled()
                || !self.worker_is_active(&track_id, control)
            {
                drop(file);
                let _ = fs::remove_file(&temp_path);
                return WorkerOutcome::Cancelled;
            }
            let read = match response.read(&mut buffer) {
                Ok(0) => break,
                Ok(n) => n,
                Err(error) => {
                    drop(file);
                    let _ = fs::remove_file(&temp_path);
                    return WorkerOutcome::Failed(format!("download stream interrupted: {error}"));
                }
            };
            if let Err(error) = file.write_all(&buffer[..read]) {
                drop(file);
                let _ = fs::remove_file(&temp_path);
                return WorkerOutcome::Failed(format!("could not write download file: {error}"));
            }
            if sniff_sample.len() < 32 {
                let remaining = 32 - sniff_sample.len();
                sniff_sample.extend_from_slice(&buffer[..read.min(remaining)]);
            }
            downloaded = downloaded.saturating_add(read as u64);
            if last_emit.elapsed() >= PROGRESS_INTERVAL {
                self.update_progress(app, &track_id, control, downloaded, total);
                last_emit = Instant::now();
            }
        }
        if let Err(error) = file.flush() {
            drop(file);
            let _ = fs::remove_file(&temp_path);
            return WorkerOutcome::Failed(format!("could not flush download file: {error}"));
        }
        drop(file);

        if downloaded == 0 {
            let _ = fs::remove_file(&temp_path);
            return WorkerOutcome::Failed("stream returned an empty file".to_string());
        }
        if control.is_cancelled() || !self.worker_is_active(&track_id, control) {
            let _ = fs::remove_file(&temp_path);
            return WorkerOutcome::Cancelled;
        }
        let extension = resolve_download_extension(&content_type, &resolved.url, &sniff_sample);
        let file_name = format!("{stem}-{generation}{extension}");
        let final_path = self.dir.join(&file_name);
        if final_path.exists() {
            let _ = fs::remove_file(&final_path);
        }
        if let Err(error) = fs::rename(&temp_path, &final_path) {
            let _ = fs::remove_file(&temp_path);
            return WorkerOutcome::Failed(format!("could not finalize download: {error}"));
        }
        if !self.finish_completed(app, &track_id, control, &file_name, downloaded, total) {
            let _ = fs::remove_file(&final_path);
            return WorkerOutcome::Cancelled;
        }
        WorkerOutcome::Completed
    }

    fn is_current(inner: &Inner, track_id: &str, control: &Arc<DownloadControl>) -> bool {
        inner
            .controls
            .get(track_id)
            .map(|current| Arc::ptr_eq(current, control))
            .unwrap_or(false)
    }

    fn job_is_current_queued(&self, track_id: &str, control: &Arc<DownloadControl>) -> bool {
        let inner = self.lock();
        Self::is_current(&inner, track_id, control)
            && inner
                .entries
                .get(track_id)
                .map(|entry| entry.status == DownloadStatus::Queued)
                .unwrap_or(false)
    }

    fn worker_is_active(&self, track_id: &str, control: &Arc<DownloadControl>) -> bool {
        let inner = self.lock();
        Self::is_current(&inner, track_id, control)
            && inner
                .entries
                .get(track_id)
                .map(|entry| {
                    matches!(
                        entry.status,
                        DownloadStatus::Queued
                            | DownloadStatus::Downloading
                            | DownloadStatus::Paused
                    )
                })
                .unwrap_or(false)
    }

    fn update_quality(
        &self,
        app: &AppHandle,
        track_id: &str,
        control: &Arc<DownloadControl>,
        quality: &str,
    ) {
        let changed = {
            let mut inner = self.lock();
            if !Self::is_current(&inner, track_id, control) {
                return;
            }
            match inner.entries.get_mut(track_id) {
                Some(entry) if entry.quality != quality => {
                    entry.quality = quality.to_string();
                    true
                }
                _ => false,
            }
        };
        if changed {
            self.persist();
            self.emit_changed(app);
        }
    }

    fn update_progress(
        &self,
        app: &AppHandle,
        track_id: &str,
        control: &Arc<DownloadControl>,
        downloaded: u64,
        total: u64,
    ) {
        let payload = {
            let mut inner = self.lock();
            if !Self::is_current(&inner, track_id, control) {
                return;
            }
            let Some(entry) = inner.entries.get_mut(track_id) else {
                return;
            };
            if entry.status != DownloadStatus::Downloading {
                return;
            }
            entry.downloaded = downloaded;
            if total > 0 {
                entry.total = total;
            }
            DownloadProgress {
                track_id: entry.track_id.clone(),
                status: entry.status.clone(),
                downloaded: entry.downloaded,
                total: entry.total,
                error: entry.error.clone(),
            }
        };
        let _ = app.emit(DOWNLOAD_EVENT_PROGRESS, payload);
    }

    fn finish_completed(
        &self,
        app: &AppHandle,
        track_id: &str,
        control: &Arc<DownloadControl>,
        file_name: &str,
        bytes: u64,
        total: u64,
    ) -> bool {
        let payload = {
            let mut inner = self.lock();
            let mut payload = None;
            if Self::is_current(&inner, track_id, control) {
                if let Some(entry) = inner.entries.get_mut(track_id) {
                    if matches!(
                        entry.status,
                        DownloadStatus::Queued
                            | DownloadStatus::Downloading
                            | DownloadStatus::Paused
                    ) {
                        entry.status = DownloadStatus::Completed;
                        entry.file_name = file_name.to_string();
                        entry.downloaded = bytes;
                        entry.total = total.max(bytes);
                        entry.error = None;
                        payload = Some(DownloadProgress {
                            track_id: entry.track_id.clone(),
                            status: entry.status.clone(),
                            downloaded: entry.downloaded,
                            total: entry.total,
                            error: entry.error.clone(),
                        });
                    }
                }
                inner.controls.remove(track_id);
            }
            payload
        };
        let Some(payload) = payload else {
            return false;
        };
        self.persist();
        let _ = app.emit(DOWNLOAD_EVENT_PROGRESS, payload);
        self.emit_changed(app);
        true
    }

    fn finish_failed(
        &self,
        app: &AppHandle,
        track_id: &str,
        control: &Arc<DownloadControl>,
        error: String,
    ) {
        let payload = {
            let mut inner = self.lock();
            let mut payload = None;
            if Self::is_current(&inner, track_id, control) {
                if let Some(entry) = inner.entries.get_mut(track_id) {
                    if entry.status != DownloadStatus::Cancelled {
                        entry.status = DownloadStatus::Failed;
                        entry.error = Some(error);
                        entry.downloaded = 0;
                        payload = Some(DownloadProgress {
                            track_id: entry.track_id.clone(),
                            status: entry.status.clone(),
                            downloaded: entry.downloaded,
                            total: entry.total,
                            error: entry.error.clone(),
                        });
                    }
                }
                inner.controls.remove(track_id);
            }
            payload
        };
        if let Some(payload) = payload {
            self.persist();
            let _ = app.emit(DOWNLOAD_EVENT_PROGRESS, payload);
            self.emit_changed(app);
        }
    }

    fn finish_cancelled(
        &self,
        app: &AppHandle,
        track_id: &str,
        control: &Arc<DownloadControl>,
    ) {
        let payload = {
            let mut inner = self.lock();
            let mut payload = None;
            if Self::is_current(&inner, track_id, control) {
                if let Some(entry) = inner.entries.get_mut(track_id) {
                    if matches!(
                        entry.status,
                        DownloadStatus::Queued
                            | DownloadStatus::Downloading
                            | DownloadStatus::Paused
                    ) {
                        entry.status = DownloadStatus::Cancelled;
                        entry.error = None;
                        payload = Some(DownloadProgress {
                            track_id: entry.track_id.clone(),
                            status: entry.status.clone(),
                            downloaded: entry.downloaded,
                            total: entry.total,
                            error: entry.error.clone(),
                        });
                    }
                }
                inner.controls.remove(track_id);
            }
            payload
        };
        if let Some(payload) = payload {
            self.persist();
            let _ = app.emit(DOWNLOAD_EVENT_PROGRESS, payload);
            self.emit_changed(app);
        }
    }

    fn emit_changed(&self, app: &AppHandle) {
        let _ = app.emit(DOWNLOAD_EVENT_CHANGED, self.list());
    }

    fn persist(&self) {
        let entries = self.list();
        let path = self.dir.join("downloads.json");
        let temp = self.dir.join("downloads.json.tmp");
        let Ok(json) = serde_json::to_vec_pretty(&entries) else {
            return;
        };
        if fs::write(&temp, json).is_ok() {
            let _ = fs::rename(&temp, &path);
        }
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, Inner> {
        self.inner.lock().unwrap_or_else(|e| e.into_inner())
    }
}

enum WorkerOutcome {
    Completed,
    Cancelled,
    Failed(String),
}

fn cleanup_partial_files(dir: &Path) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name();
        let name = name.to_string_lossy();
        if name.ends_with(".part") || name == "downloads.json.tmp" {
            let _ = fs::remove_file(entry.path());
        }
    }
}

fn prune_unreferenced_files(dir: &Path, entries: &HashMap<String, DownloadEntry>) {
    let referenced: HashSet<&str> = entries
        .values()
        .filter(|entry| !entry.file_name.is_empty())
        .map(|entry| entry.file_name.as_str())
        .collect();
    let Ok(read_dir) = fs::read_dir(dir) else {
        return;
    };
    for entry in read_dir.flatten() {
        let name = entry.file_name();
        let name = name.to_string_lossy();
        if name == "downloads.json" || name == "downloads.json.tmp" || name.ends_with(".part") {
            continue;
        }
        if !referenced.contains(name.as_ref()) {
            let _ = fs::remove_file(entry.path());
        }
    }
}

fn safe_stem(track_id: &str) -> String {
    let raw: String = track_id
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect();
    let trimmed: String = raw.chars().take(72).collect();
    let mut hasher = Sha256::new();
    hasher.update(track_id.as_bytes());
    let digest = hasher.finalize();
    let hash = format!(
        "{:02x}{:02x}{:02x}{:02x}",
        digest[0], digest[1], digest[2], digest[3]
    );
    format!("{trimmed}-{hash}")
}

fn content_range_total(value: &str) -> Option<u64> {
    let (_, total) = value.trim().rsplit_once('/')?;
    total.trim().parse::<u64>().ok()
}

fn extension_for_content_type(content_type: &str) -> Option<&'static str> {
    let lower = content_type.to_ascii_lowercase();
    let base = lower.split(';').next().unwrap_or("").trim();
    let exact = match base {
        "audio/mpeg" | "audio/mp3" | "audio/mpeg3" | "audio/x-mpeg" | "audio/x-mp3" | "audio/mpg" => Some(".mp3"),
        "audio/mp4" | "audio/x-m4a" | "audio/m4a" | "video/mp4" => Some(".m4a"),
        "audio/x-m4b" | "audio/m4b" | "audio/mp4b" => Some(".m4b"),
        "audio/ogg" | "application/ogg" | "audio/vorbis" => Some(".ogg"),
        "audio/opus" => Some(".opus"),
        "audio/webm" | "video/webm" | "audio/x-webm" => Some(".webm"),
        "audio/flac" | "audio/x-flac" => Some(".flac"),
        "audio/wav" | "audio/x-wav" | "audio/wave" | "audio/vnd.wave" => Some(".wav"),
        "audio/aac" | "audio/aacp" | "audio/x-aac" => Some(".aac"),
        "audio/3gpp" | "video/3gpp" | "audio/3gp" => Some(".3gp"),
        "audio/amr" | "audio/amr-wb" => Some(".amr"),
        "audio/aiff" | "audio/x-aiff" => Some(".aiff"),
        "audio/x-matroska" | "audio/matroska" => Some(".mka"),
        _ => None,
    };
    if exact.is_some() {
        return exact;
    }
    if lower.contains("webm") {
        Some(".webm")
    } else if lower.contains("mpeg") || lower.contains("mp3") {
        Some(".mp3")
    } else if lower.contains("flac") {
        Some(".flac")
    } else if lower.contains("wav") {
        Some(".wav")
    } else if lower.contains("aac") {
        Some(".aac")
    } else if lower.contains("ogg") {
        Some(".ogg")
    } else if lower.contains("opus") {
        Some(".opus")
    } else if lower.contains("m4b") {
        Some(".m4b")
    } else if lower.contains("mp4") || lower.contains("m4a") {
        Some(".m4a")
    } else if lower.contains("3gp") {
        Some(".3gp")
    } else {
        None
    }
}

fn is_generic_content_type(content_type: &str) -> bool {
    let base = content_type
        .split(';')
        .next()
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase();
    base.is_empty()
        || matches!(
            base.as_str(),
            "application/octet-stream"
                | "binary/octet-stream"
                | "application/unknown"
                | "application/x-download"
                | "application/binary"
                | "application/force-download"
                | "application/zip"
                | "text/plain"
        )
}

fn extension_for_url(url: &str) -> Option<&'static str> {
    let no_fragment = url.split('#').next().unwrap_or(url);
    let no_query = no_fragment.split('?').next().unwrap_or(no_fragment);
    let segment = no_query.rsplit('/').next().unwrap_or(no_query);
    let (_, ext) = segment.rsplit_once('.')?;
    match ext.to_ascii_lowercase().as_str() {
        "mp3" => Some(".mp3"),
        "m4a" | "mp4" => Some(".m4a"),
        "m4b" => Some(".m4b"),
        "flac" => Some(".flac"),
        "wav" | "wave" => Some(".wav"),
        "aac" => Some(".aac"),
        "ogg" | "oga" => Some(".ogg"),
        "opus" => Some(".opus"),
        "webm" | "weba" => Some(".webm"),
        "3gp" | "3gpp" => Some(".3gp"),
        "amr" => Some(".amr"),
        "mka" => Some(".mka"),
        "aif" | "aiff" => Some(".aiff"),
        _ => None,
    }
}

fn sniff_audio_extension(bytes: &[u8]) -> Option<&'static str> {
    if bytes.len() >= 12 && &bytes[4..8] == b"ftyp" {
        return Some(".m4a");
    }
    if bytes.starts_with(&[0x1A, 0x45, 0xDF, 0xA3]) {
        return Some(".webm");
    }
    if bytes.starts_with(b"OggS") {
        return Some(".ogg");
    }
    if bytes.len() >= 12 && bytes.starts_with(b"RIFF") && &bytes[8..12] == b"WAVE" {
        return Some(".wav");
    }
    if bytes.starts_with(b"fLaC") {
        return Some(".flac");
    }
    if bytes.starts_with(b"ID3") {
        return Some(".mp3");
    }
    if bytes.starts_with(b"ADIF") {
        return Some(".aac");
    }
    if bytes.len() >= 2 && bytes[0] == 0xFF && (bytes[1] & 0xE0) == 0xE0 {
        let layer = (bytes[1] >> 1) & 0x03;
        if layer == 0 {
            return Some(".aac");
        }
        return Some(".mp3");
    }
    None
}

fn resolve_download_extension(content_type: &str, url: &str, sample: &[u8]) -> &'static str {
    if !is_generic_content_type(content_type) {
        if let Some(ext) = extension_for_content_type(content_type) {
            return ext;
        }
    }
    if let Some(ext) = sniff_audio_extension(sample) {
        return ext;
    }
    if let Some(ext) = extension_for_url(url) {
        return ext;
    }
    if let Some(ext) = extension_for_content_type(content_type) {
        return ext;
    }
    ".m4a"
}


#[derive(Debug, Deserialize)]
pub struct QueueDownloadsPayload {
    pub tracks: Vec<PlayTrackPayload>,
    #[serde(default)]
    pub quality: Option<String>,
}

#[tauri::command]
pub fn get_downloads(downloads: State<'_, DownloadManager>) -> Vec<DownloadEntry> {
    downloads.list()
}

#[tauri::command]
pub fn queue_downloads(
    app: AppHandle,
    downloads: State<'_, DownloadManager>,
    db: State<'_, Database>,
    auth: State<'_, Arc<AuthStore>>,
    monochrome: State<'_, Arc<divine_providers::monochrome::MonochromeSessionStore>>,
    payload: QueueDownloadsPayload,
) -> Result<Vec<String>, String> {
    let manager = downloads.inner().clone();
    let db = db.inner().clone();
    let auth = auth.inner().clone();
    let monochrome_store = monochrome.inner().clone();
    let quality = payload
        .quality
        .filter(|q| !q.trim().is_empty())
        .unwrap_or_else(|| "High (320kbps)".to_string());
    let mut pending = Vec::new();
    for item in payload.tracks {
        if item.track_id.trim().is_empty() {
            continue;
        }
        let source = TrackSource::from_str_loose(&item.source);
        if source == TrackSource::Local {
            continue;
        }
        let track = Track {
            id: item.track_id.trim().to_string(),
            title: item.title,
            artist: item.artist,
            album: item.album,
            duration_ms: item.duration_ms,
            thumbnail: item.thumbnail,
            color: None,
            source: source.clone(),
            stream_url: None,
        };
        let resolve_track = track.clone();
        let resolve_db = db.clone();
        let resolve_auth = auth.clone();
        let resolve_monochrome = monochrome_store.clone();
        let resolve_quality = quality.clone();
        let prefer_monochrome = requested_quality_is_lossless(Some(&resolve_quality));
        let resolve = Box::new(move || {
            let stream = resolve_track_stream_with_options(
                &resolve_track.source,
                &resolve_track,
                &resolve_db,
                &resolve_auth,
                &resolve_monochrome,
                Some(&resolve_quality),
                prefer_monochrome,
            )?;
            Ok(ResolvedDownload {
                url: stream.url,
                user_agent: stream.user_agent,
                referer: stream.referer,
                quality: stream.quality,
            })
        });
        pending.push(PendingDownload {
            track,
            quality: quality.clone(),
            resolve,
        });
    }
    Ok(manager.enqueue_batch(&app, pending))
}

#[tauri::command]
pub fn pause_download(
    app: AppHandle,
    downloads: State<'_, DownloadManager>,
    track_id: String,
) -> bool {
    downloads.pause(&app, &track_id)
}

#[tauri::command]
pub fn resume_download(
    app: AppHandle,
    downloads: State<'_, DownloadManager>,
    track_id: String,
) -> bool {
    downloads.resume(&app, &track_id)
}

#[tauri::command]
pub fn pause_all_downloads(
    app: AppHandle,
    downloads: State<'_, DownloadManager>,
) -> usize {
    downloads.pause_many(&app, None)
}

#[tauri::command]
pub fn resume_all_downloads(
    app: AppHandle,
    downloads: State<'_, DownloadManager>,
) -> usize {
    downloads.resume_many(&app, None)
}

#[tauri::command]
pub fn stop_all_downloads(
    app: AppHandle,
    downloads: State<'_, DownloadManager>,
) -> usize {
    downloads.stop_all(&app)
}

#[tauri::command]
pub fn cancel_download(
    app: AppHandle,
    downloads: State<'_, DownloadManager>,
    track_id: String,
) -> bool {
    downloads.cancel(&app, &track_id)
}

#[tauri::command]
pub fn remove_download(
    app: AppHandle,
    downloads: State<'_, DownloadManager>,
    track_id: String,
) -> bool {
    downloads.remove(&app, &track_id)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entry(track_id: &str, file_name: &str, status: DownloadStatus) -> DownloadEntry {
        DownloadEntry {
            track_id: track_id.to_string(),
            title: "Title".to_string(),
            artist: "Artist".to_string(),
            album: "Album".to_string(),
            duration_ms: 120_000,
            thumbnail: None,
            source: TrackSource::YouTubeMusic,
            quality: "High (320kbps)".to_string(),
            file_name: file_name.to_string(),
            downloaded: if file_name.is_empty() { 0 } else { 1024 },
            total: if file_name.is_empty() { 0 } else { 1024 },
            status,
            error: None,
            created_at: 1,
        }
    }

    fn temp_dir(tag: &str) -> PathBuf {
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let dir = std::env::temp_dir().join(format!(
            "divine-downloads-{tag}-{}-{stamp}",
            std::process::id()
        ));
        fs::create_dir_all(&dir).expect("create temp dir");
        dir
    }

    #[test]
    fn safe_stem_keeps_safe_chars_and_is_bounded() {
        let stem = safe_stem("ytmusic:abc-123_XYZ");
        assert!(stem.starts_with("ytmusic_abc-123_XYZ-"), "{stem}");
        let hash = stem.rsplit_once('-').map(|(_, suffix)| suffix).unwrap_or("");
        assert_eq!(hash.len(), 8);
        assert!(hash.chars().all(|c| c.is_ascii_hexdigit()));
        assert_ne!(safe_stem("a/b"), safe_stem("a:b"));

        let long = safe_stem(&"q".repeat(300));
        assert!(long.len() < 90, "{}", long.len());
    }

    #[test]
    fn extension_matches_content_type() {
        assert_eq!(extension_for_content_type("audio/webm; codecs=opus"), Some(".webm"));
        assert_eq!(extension_for_content_type("audio/mpeg"), Some(".mp3"));
        assert_eq!(extension_for_content_type("audio/ogg"), Some(".ogg"));
        assert_eq!(extension_for_content_type("audio/mp4"), Some(".m4a"));
        assert_eq!(extension_for_content_type("audio/x-m4a"), Some(".m4a"));
        assert_eq!(extension_for_content_type("audio/x-m4b"), Some(".m4b"));
        assert_eq!(extension_for_content_type("audio/flac"), Some(".flac"));
        assert_eq!(extension_for_content_type("audio/x-wav"), Some(".wav"));
        assert_eq!(extension_for_content_type("audio/aac"), Some(".aac"));
        assert_eq!(extension_for_content_type("audio/opus"), Some(".opus"));
        assert_eq!(extension_for_content_type("audio/3gpp"), Some(".3gp"));
        assert_eq!(extension_for_content_type("application/octet-stream"), None);
        assert_eq!(extension_for_content_type(""), None);
    }

    #[test]
    fn resolves_extension_from_url_and_magic_bytes() {
        assert_eq!(extension_for_url("https://cdn.example/track.flac?token=1"), Some(".flac"));
        assert_eq!(extension_for_url("https://cdn.example/stream?id=42"), None);
        assert_eq!(
            resolve_download_extension("application/octet-stream", "https://cdn.example/a.m4b", b""),
            ".m4b"
        );
        assert_eq!(
            resolve_download_extension("audio/ogg; codecs=opus", "https://cdn.example/blob", b""),
            ".ogg"
        );
        assert_eq!(
            resolve_download_extension("application/octet-stream", "https://cdn.example/blob", b"\x00\x00\x00\x20ftypM4A "),
            ".m4a"
        );
        assert_eq!(
            resolve_download_extension("", "https://cdn.example/blob", b"\x1a\x45\xdf\xa3webm"),
            ".webm"
        );
        assert_eq!(
            resolve_download_extension("", "https://cdn.example/blob", b"OggS\x00\x02"),
            ".ogg"
        );
        assert_eq!(
            resolve_download_extension("", "https://cdn.example/blob", b"RIFF\x24\x00\x00\x00WAVEfmt "),
            ".wav"
        );
        assert_eq!(
            resolve_download_extension("", "https://cdn.example/blob", b"fLaC\x00\x00\x00\x22"),
            ".flac"
        );
        assert_eq!(
            resolve_download_extension("", "https://cdn.example/blob", b"ID3\x04\x00\x00"),
            ".mp3"
        );
        assert_eq!(
            resolve_download_extension("", "https://cdn.example/blob", b"\xff\xfb\x90\x64"),
            ".mp3"
        );
        assert_eq!(
            resolve_download_extension("", "https://cdn.example/blob", b"\xff\xf1\x50\x80"),
            ".aac"
        );
        assert_eq!(
            resolve_download_extension("application/octet-stream", "https://cdn.example/blob", b"nope"),
            ".m4a"
        );
    }

    #[test]
    fn open_restores_completed_and_prunes_stale_files() {
        let dir = temp_dir("open");
        let completed = entry("t-completed", "song-file.m4a", DownloadStatus::Completed);
        let missing = entry("t-missing", "gone.m4a", DownloadStatus::Completed);
        let downloading = entry("t-interrupted", "", DownloadStatus::Downloading);
        let cancelled = entry("t-cancelled", "", DownloadStatus::Cancelled);
        fs::write(dir.join("song-file.m4a"), b"audio-bytes").expect("write audio");
        fs::write(dir.join("orphan.m4a"), b"orphan").expect("write orphan");
        fs::write(dir.join("stale.part"), b"partial").expect("write partial");
        let entries = vec![completed, missing, downloading, cancelled];
        fs::write(
            dir.join("downloads.json"),
            serde_json::to_vec(&entries).expect("serialize index"),
        )
        .expect("write index");

        let manager = DownloadManager::open(dir.clone());
        let listed = manager.list();
        assert_eq!(listed.len(), 2, "{listed:?}");
        let restored = manager.get("t-completed").expect("completed entry");
        assert_eq!(restored.status, DownloadStatus::Completed);
        assert_eq!(manager.local_file("t-completed"), Some(dir.join("song-file.m4a")));
        let interrupted = manager.get("t-interrupted").expect("interrupted entry");
        assert_eq!(interrupted.status, DownloadStatus::Failed);
        assert_eq!(
            interrupted.error.as_deref(),
            Some("Interrupted when Divine closed")
        );
        assert!(manager.get("t-missing").is_none());
        assert!(manager.get("t-cancelled").is_none());
        assert!(!dir.join("orphan.m4a").exists());
        assert!(!dir.join("stale.part").exists());
        assert!(dir.join("song-file.m4a").exists());
        assert_eq!(manager.storage_stats(), (1, 1024));

        let _ = fs::remove_dir_all(&dir);
    }
}
