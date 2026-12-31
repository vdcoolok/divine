//! Native playback engine: Symphonia decode into a ring buffer, cpal output.

use std::collections::VecDeque;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::thread::JoinHandle;
use std::time::Duration;

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{FromSample, SampleFormat, SizedSample, Stream, StreamConfig};

use crate::decoder::Decoder;
use crate::output::{list_output_devices, negotiate_output, NegotiatedOutput};

const CHUNK_FRAMES: usize = 4096;
const RING_TARGET_MS: u64 = 120;

struct BufferState {
    samples: VecDeque<f32>,
    capacity: usize,
    eof: bool,
    generation: u64,
    pending_seek_ms: Option<u64>,
}

struct Shared {
    state: Mutex<BufferState>,
    space_ready: Condvar,
    data_ready: Condvar,
    played_frames: AtomicU64,
    playing: AtomicBool,
    finished: AtomicBool,
    volume_bits: std::sync::atomic::AtomicU32,
    error: Mutex<Option<String>>,
    out_rate: u32,
    out_channels: u16,
}

impl Shared {
    fn volume(&self) -> f32 {
        f32::from_bits(self.volume_bits.load(Ordering::Relaxed))
    }
}

pub struct NativeEngine {
    shared: Arc<Shared>,
    stream: Option<Stream>,
    worker: Option<JoinHandle<()>>,
}

impl NativeEngine {
    pub fn play(
        path: &Path,
        pcm_mode: &str,
        sample_rate_policy: &str,
        bit_perfect_mode: &str,
        convert_for_limited_dac: bool,
        preferred_device: &str,
        prefer_usb_dac: bool,
        volume: f32,
        start_ms: u64,
    ) -> anyhow::Result<Self> {
        let decoder = Decoder::from_file(path)?;
        let source_rate = decoder.sample_rate();
        let source_depth = decoder.bits_per_sample();
        let source_channels = decoder.channels();
        if source_rate == 0 || source_channels == 0 {
            anyhow::bail!("invalid audio stream parameters");
        }

        let host = cpal::default_host();
        let devices = list_output_devices();
        let selected_info = crate::output::choose_device(&devices, preferred_device, prefer_usb_dac)
            .ok_or_else(|| anyhow::anyhow!("no output device available"))?;
        let device = find_device(&host, &selected_info.id, &selected_info.name)?;

        let bit_perfect_requested = bit_perfect_mode != "off";
        let negotiated = negotiate_output(
            selected_info,
            source_rate,
            source_depth,
            pcm_mode,
            sample_rate_policy,
            bit_perfect_requested,
            convert_for_limited_dac,
        );

        let target_format = parse_format(&negotiated.sample_format)?;
        let config = select_stream_config(&device, &negotiated, target_format)?;
        let out_rate = config.sample_rate;
        let out_channels = config.channels;
        let selected_format = config.format;

        let capacity = ((out_rate as u64 * out_channels as u64 * RING_TARGET_MS) / 1000) as usize;
        let shared = Arc::new(Shared {
            state: Mutex::new(BufferState {
                samples: VecDeque::with_capacity(capacity + CHUNK_FRAMES * out_channels as usize),
                capacity: capacity.max(out_channels as usize * 256),
                eof: false,
                generation: 0,
                pending_seek_ms: None,
            }),
            space_ready: Condvar::new(),
            data_ready: Condvar::new(),
            played_frames: AtomicU64::new(frames_for_ms(start_ms, out_rate)),
            playing: AtomicBool::new(true),
            finished: AtomicBool::new(false),
            volume_bits: std::sync::atomic::AtomicU32::new(volume.clamp(0.0, 1.0).to_bits()),
            error: Mutex::new(None),
            out_rate,
            out_channels,
        });

        let stream = build_stream(&device, &config, selected_format, shared.clone())?;

        let worker_shared = shared.clone();
        let source_path = path.to_path_buf();
        let worker = std::thread::Builder::new()
            .name("divine-audio-decode".to_string())
            .spawn(move || {
                decode_worker(
                    decoder,
                    source_path,
                    worker_shared,
                    out_rate,
                    out_channels,
                    source_rate,
                    source_channels,
                    start_ms,
                );
            })?;

        let prefill_deadline = std::time::Instant::now() + Duration::from_millis(800);
        loop {
            let ready = match shared.state.lock() {
                Ok(state) => {
                    state.samples.len() >= state.capacity / 2
                        || state.eof
                        || std::time::Instant::now() >= prefill_deadline
                }
                Err(_) => true,
            };
            if ready {
                break;
            }
            std::thread::sleep(Duration::from_millis(2));
        }
        if let Some(err) = shared.error.lock().ok().and_then(|mut e| e.take()) {
            if let Ok(mut state) = shared.state.lock() {
                state.generation = state.generation.wrapping_add(1);
                state.eof = true;
            }
            shared.space_ready.notify_all();
            shared.data_ready.notify_all();
            let _ = worker.join();
            anyhow::bail!("decode failed: {err}");
        }
        if let Err(err) = stream.play() {
            if let Ok(mut state) = shared.state.lock() {
                state.generation = state.generation.wrapping_add(1);
                state.eof = true;
                state.samples.clear();
            }
            shared.space_ready.notify_all();
            shared.data_ready.notify_all();
            let _ = worker.join();
            return Err(err.into());
        }

        Ok(NativeEngine {
            shared,
            stream: Some(stream),
            worker: Some(worker),
        })
    }

    pub fn position_ms(&self) -> u64 {
        let frames = self.shared.played_frames.load(Ordering::Relaxed);
        frames * 1000 / self.shared.out_rate.max(1) as u64
    }

    pub fn pause(&self) {
        self.shared.playing.store(false, Ordering::SeqCst);
    }

    pub fn resume(&self) -> anyhow::Result<()> {
        if self.stream.is_none() {
            anyhow::bail!("audio stream unavailable");
        }
        let error = self
            .shared
            .error
            .lock()
            .map_err(|_| anyhow::anyhow!("audio error state unavailable"))?;
        if let Some(message) = error.as_ref() {
            anyhow::bail!("{message}");
        }
        drop(error);
        self.shared.playing.store(true, Ordering::SeqCst);
        Ok(())
    }

    pub fn set_volume(&self, volume: f32) {
        self.shared
            .volume_bits
            .store(volume.clamp(0.0, 1.0).to_bits(), Ordering::Relaxed);
    }

    pub fn seek(&self, ms: u64) {
        let target = frames_for_ms(ms, self.shared.out_rate);
        self.shared.played_frames.store(target, Ordering::SeqCst);
        self.shared.finished.store(false, Ordering::SeqCst);
        if let Ok(mut state) = self.shared.state.lock() {
            state.samples.clear();
            state.eof = false;
            state.pending_seek_ms = Some(ms);
            self.shared.data_ready.notify_all();
        }
    }

    pub fn is_finished(&self) -> bool {
        self.shared.finished.load(Ordering::SeqCst)
    }

    pub fn take_error(&self) -> Option<String> {
        self.shared.error.lock().ok().and_then(|mut e| e.take())
    }

    fn shutdown(&mut self) {
        self.shared.playing.store(false, Ordering::SeqCst);
        if let Some(stream) = self.stream.take() {
            let _ = stream.pause();
        }
        if let Ok(mut state) = self.shared.state.lock() {
            state.generation = state.generation.wrapping_add(1);
            state.eof = true;
            state.samples.clear();
        }
        self.shared.space_ready.notify_all();
        self.shared.data_ready.notify_all();
        if let Some(worker) = self.worker.take() {
            let _ = worker.join();
        }
    }
}

impl Drop for NativeEngine {
    fn drop(&mut self) {
        self.shutdown();
    }
}

fn frames_for_ms(ms: u64, rate: u32) -> u64 {
    ms.saturating_mul(rate as u64) / 1000
}

fn parse_format(name: &str) -> anyhow::Result<SampleFormat> {
    match name {
        "i16" => Ok(SampleFormat::I16),
        "i24" => Ok(SampleFormat::I24),
        "i32" => Ok(SampleFormat::I32),
        "f32" => Ok(SampleFormat::F32),
        other => anyhow::bail!("unsupported output sample format {other}"),
    }
}

fn find_device(
    host: &cpal::Host,
    id: &str,
    name: &str,
) -> anyhow::Result<cpal::Device> {
    let devices = host
        .output_devices()
        .map_err(|e| anyhow::anyhow!("failed to enumerate output devices: {e}"))?;
    let mut fallback = None;
    for device in devices {
        let device_id = device.id().ok().map(|v| v.to_string());
        let device_name = device.to_string();
        if device_id.as_deref() == Some(id) || device_name == name {
            return Ok(device);
        }
        if fallback.is_none() {
            fallback = Some(device);
        }
    }
    fallback.ok_or_else(|| anyhow::anyhow!("output device {name} not found"))
}

struct SelectedConfig {
    sample_rate: u32,
    channels: u16,
    format: SampleFormat,
}

fn select_stream_config(
    device: &cpal::Device,
    negotiated: &NegotiatedOutput,
    format: SampleFormat,
) -> anyhow::Result<SelectedConfig> {
    let ranges: Vec<cpal::SupportedStreamConfigRange> = device
        .supported_output_configs()
        .map_err(|e| anyhow::anyhow!("failed to query output configs: {e}"))?
        .collect();
    if ranges.is_empty() {
        anyhow::bail!("device exposes no output configs");
    }

    let preferred = ranges
        .iter()
        .find(|r| {
            r.sample_format() == format
                && r.channels() == negotiated.channels
                && negotiated.sample_rate >= r.min_sample_rate()
                && negotiated.sample_rate <= r.max_sample_rate()
        })
        .or_else(|| {
            ranges.iter().find(|r| {
                r.sample_format() == format
                    && negotiated.sample_rate >= r.min_sample_rate()
                    && negotiated.sample_rate <= r.max_sample_rate()
            })
        })
        .cloned();

    let range = match preferred {
        Some(r) => r,
        None => ranges
            .iter()
            .find(|r| {
                negotiated.sample_rate >= r.min_sample_rate()
                    && negotiated.sample_rate <= r.max_sample_rate()
            })
            .cloned()
            .ok_or_else(|| anyhow::anyhow!("no output config supports {} Hz", negotiated.sample_rate))?,
    };

    let sample_rate = negotiated
        .sample_rate
        .clamp(range.min_sample_rate(), range.max_sample_rate());
    let channels = if range.channels() >= negotiated.channels {
        negotiated.channels.max(1).min(range.channels())
    } else {
        range.channels()
    };
    Ok(SelectedConfig {
        sample_rate,
        channels,
        format: range.sample_format(),
    })
}

fn build_stream(
    device: &cpal::Device,
    selected: &SelectedConfig,
    format: SampleFormat,
    shared: Arc<Shared>,
) -> anyhow::Result<Stream> {
    let config = StreamConfig {
        channels: selected.channels,
        sample_rate: selected.sample_rate,
        buffer_size: cpal::BufferSize::Default,
    };
    let err_shared = shared.clone();
    let err_fn = move |err: cpal::Error| {
        if let Ok(mut slot) = err_shared.error.lock() {
            *slot = Some(format!("audio stream error: {err}"));
        }
    };
    match format {
        SampleFormat::I16 => build_typed::<i16>(device, &config, shared, err_fn),
        SampleFormat::I24 => build_typed::<cpal::I24>(device, &config, shared, err_fn),
        SampleFormat::I32 => build_typed::<i32>(device, &config, shared, err_fn),
        SampleFormat::F32 => build_typed::<f32>(device, &config, shared, err_fn),
        other => anyhow::bail!("unsupported stream format {other:?}"),
    }
}

fn build_typed<T>(
    device: &cpal::Device,
    config: &StreamConfig,
    shared: Arc<Shared>,
    err_fn: impl FnMut(cpal::Error) + Send + 'static,
) -> anyhow::Result<Stream>
where
    T: SizedSample + FromSample<f32>,
{
    let stream = device.build_output_stream::<T, _, _>(
        config.clone(),
        move |output: &mut [T], _| render_callback(output, &shared),
        err_fn,
        Some(Duration::from_millis(500)),
    )?;
    Ok(stream)
}

fn render_callback<T>(output: &mut [T], shared: &Shared)
where
    T: SizedSample + FromSample<f32>,
{
    if !shared.playing.load(Ordering::SeqCst) {
        output.fill(T::EQUILIBRIUM);
        return;
    }
    let channels = shared.out_channels.max(1) as usize;
    let frames = output.len() / channels;
    let mut state = match shared.state.lock() {
        Ok(s) => s,
        Err(_) => {
            output.fill(T::EQUILIBRIUM);
            return;
        }
    };
    let available_frames = state.samples.len() / channels;
    if state.eof && available_frames == 0 {
        drop(state);
        output.fill(T::EQUILIBRIUM);
        shared.finished.store(true, Ordering::SeqCst);
        return;
    }
    let volume = shared.volume();
    let unity = (volume - 1.0).abs() < f32::EPSILON;
    let frames_to_copy = frames.min(available_frames);
    for frame in 0..frames_to_copy {
        let base = frame * channels;
        for ch in 0..channels {
            let sample = state.samples.pop_front().unwrap_or(0.0);
            let scaled = if unity { sample } else { sample * volume };
            output[base + ch] = T::from_sample(scaled.clamp(-1.0, 1.0));
        }
    }
    for value in output.iter_mut().skip(frames_to_copy * channels) {
        *value = T::EQUILIBRIUM;
    }
    let eof = state.eof;
    let drained = state.samples.is_empty();
    drop(state);
    shared.played_frames.fetch_add(frames_to_copy as u64, Ordering::Relaxed);
    shared.space_ready.notify_one();
    if eof && drained {
        shared.finished.store(true, Ordering::SeqCst);
    }
}

#[allow(clippy::too_many_arguments)]
fn decode_worker(
    mut decoder: Decoder,
    _path: PathBuf,
    shared: Arc<Shared>,
    out_rate: u32,
    out_channels: u16,
    source_rate: u32,
    source_channels: u16,
    start_ms: u64,
) {
    let generation = match shared.state.lock() {
        Ok(s) => s.generation,
        Err(_) => return,
    };
    let frame_size = source_channels as usize;
    let scratch_frames = CHUNK_FRAMES * 4;
    let mut source_buf = vec![0.0f32; scratch_frames * frame_size];
    let ratio = out_rate as f64 / source_rate as f64;
    let mut converter = ChannelConverter::new(source_channels, out_channels);
    let mut resampler = Resampler::new(ratio, out_channels);

    if start_ms > 0 {
        if let Err(e) = decoder.seek(start_ms) {
            if let Ok(mut slot) = shared.error.lock() {
                *slot = Some(e.to_string());
            }
        }
    }

    loop {
        {
            let mut state = match shared.state.lock() {
                Ok(s) => s,
                Err(_) => return,
            };
            if state.generation != generation {
                return;
            }
            if let Some(seek_ms) = state.pending_seek_ms.take() {
                state.samples.clear();
                drop(state);
                if let Err(e) = decoder.seek(seek_ms) {
                    if let Ok(mut slot) = shared.error.lock() {
                        *slot = Some(e.to_string());
                    }
                    break;
                }
                resampler.reset();
                shared
                    .played_frames
                    .store(frames_for_ms(seek_ms, out_rate), Ordering::SeqCst);
                shared.space_ready.notify_all();
                continue;
            }
            if state.samples.len() >= state.capacity {
                let _ = shared.space_ready.wait_timeout(state, Duration::from_millis(20));
                continue;
            }
        }

        let decoded_frames = match decoder.decode_frames(&mut source_buf) {
            Ok(0) => {
                let tail = resampler.flush();
                if !tail.is_empty() {
                    push_samples(&shared, &tail, generation);
                }
                {
                    let mut state = match shared.state.lock() {
                        Ok(s) => s,
                        Err(_) => return,
                    };
                    if state.generation != generation {
                        return;
                    }
                    state.eof = true;
                    shared.data_ready.notify_all();
                    loop {
                        if state.generation != generation {
                            return;
                        }
                        if state.pending_seek_ms.is_some() {
                            break;
                        }
                        let (guard, _) = match shared
                            .data_ready
                            .wait_timeout(state, Duration::from_millis(50))
                        {
                            Ok(v) => v,
                            Err(_) => return,
                        };
                        state = guard;
                    }
                }
                continue;
            }
            Ok(n) => n,
            Err(e) => {
                if let Ok(mut slot) = shared.error.lock() {
                    *slot = Some(e.to_string());
                }
                if let Ok(mut state) = shared.state.lock() {
                    if state.generation == generation {
                        state.eof = true;
                    }
                }
                shared.data_ready.notify_all();
                return;
            }
        };

        let converted = converter.convert(&source_buf[..decoded_frames * frame_size]);
        let resampled = resampler.process(&converted);
        if !push_samples(&shared, &resampled, generation) {
            return;
        }
    }
}

fn push_samples(shared: &Arc<Shared>, samples: &[f32], generation: u64) -> bool {
    if samples.is_empty() {
        return true;
    }
    let mut offset = 0usize;
    while offset < samples.len() {
        let mut state = match shared.state.lock() {
            Ok(s) => s,
            Err(_) => return false,
        };
        if state.generation != generation {
            return false;
        }
        let room = state.capacity.saturating_sub(state.samples.len());
        let take = room.min(samples.len() - offset);
        if take > 0 {
            state.samples.extend(&samples[offset..offset + take]);
            offset += take;
        }
        drop(state);
        shared.data_ready.notify_all();
        if offset >= samples.len() {
            return true;
        }
        let state = match shared.state.lock() {
            Ok(s) => s,
            Err(_) => return false,
        };
        let _ = shared.space_ready.wait_timeout(state, Duration::from_millis(20));
    }
    true
}

struct ChannelConverter {
    source_channels: u16,
    target_channels: u16,
}

impl ChannelConverter {
    fn new(source_channels: u16, target_channels: u16) -> Self {
        Self {
            source_channels,
            target_channels,
        }
    }

    fn convert(&mut self, input: &[f32]) -> Vec<f32> {
        let src = self.source_channels as usize;
        let dst = self.target_channels as usize;
        if src == dst {
            return input.to_vec();
        }
        let frames = input.len() / src;
        let mut out = vec![0.0f32; frames * dst];
        for frame in 0..frames {
            let src_base = frame * src;
            let dst_base = frame * dst;
            if src == 1 && dst >= 2 {
                let mono = input[src_base];
                for ch in 0..dst {
                    out[dst_base + ch] = mono;
                }
            } else if src >= 2 && dst == 1 {
                let mut sum = 0.0;
                for ch in 0..src {
                    sum += input[src_base + ch];
                }
                out[dst_base] = sum / src as f32;
            } else {
                for ch in 0..dst.min(src) {
                    out[dst_base + ch] = input[src_base + ch];
                }
            }
        }
        out
    }
}

struct Resampler {
    ratio: f64,
    channels: usize,
    position: f64,
    has_prev: bool,
    prev: Vec<f32>,
}

impl Resampler {
    fn new(ratio: f64, channels: u16) -> Self {
        let channels = channels.max(1) as usize;
        Self {
            ratio,
            channels,
            position: 0.0,
            has_prev: false,
            prev: vec![0.0; channels],
        }
    }

    fn reset(&mut self) {
        self.position = 0.0;
        self.has_prev = false;
        self.prev.fill(0.0);
    }

    fn process(&mut self, input: &[f32]) -> Vec<f32> {
        if (self.ratio - 1.0).abs() < 1e-9 {
            return input.to_vec();
        }
        let channels = self.channels;
        let input_frames = input.len() / channels;
        if input_frames == 0 {
            return Vec::new();
        }
        let prev_frames = usize::from(self.has_prev);
        let total_frames = prev_frames + input_frames;
        let mut frames = Vec::with_capacity(total_frames * channels);
        if self.has_prev {
            frames.extend_from_slice(&self.prev);
        }
        frames.extend_from_slice(input);

        let mut out_frames =
            ((total_frames as f64 - self.position) / self.ratio).ceil().max(0.0) as usize;
        out_frames = out_frames.min(total_frames + 1);
        let mut out = Vec::with_capacity(out_frames * channels);
        let mut pos = self.position;
        while pos + 1.0 < total_frames as f64 {
            let idx = pos.floor() as usize;
            let frac = (pos - idx as f64) as f32;
            let a_base = idx * channels;
            let b_base = (idx + 1) * channels;
            for ch in 0..channels {
                let a = frames[a_base + ch];
                let b = frames[b_base + ch];
                out.push(a + (b - a) * frac);
            }
            pos += self.ratio;
        }

        self.prev.copy_from_slice(&frames[(total_frames - 1) * channels..total_frames * channels]);
        self.has_prev = true;
        self.position = (pos - (total_frames as f64 - 1.0)).max(0.0);
        out
    }

    fn flush(&mut self) -> Vec<f32> {
        if (self.ratio - 1.0).abs() < 1e-9 || !self.has_prev || self.position > 0.0 {
            return Vec::new();
        }
        let mut out = Vec::with_capacity(self.channels);
        out.extend_from_slice(&self.prev);
        self.position = 1.0;
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn channel_converter_upmixes_mono_and_downmixes_stereo() {
        let mut up = ChannelConverter::new(1, 2);
        let out = up.convert(&[0.5, -0.25]);
        assert_eq!(out, vec![0.5, 0.5, -0.25, -0.25]);

        let mut down = ChannelConverter::new(2, 1);
        let out = down.convert(&[1.0, 0.0, 0.5, 0.5]);
        assert_eq!(out, vec![0.5, 0.5]);
    }

    #[test]
    fn resampler_preserves_unit_rate() {
        let mut r = Resampler::new(1.0, 2);
        let input = vec![0.1, 0.2, 0.3, 0.4];
        assert_eq!(r.process(&input), input);
    }

    fn test_shared(samples: Vec<f32>, playing: bool) -> Arc<Shared> {
        Arc::new(Shared {
            state: Mutex::new(BufferState {
                samples: VecDeque::from(samples),
                capacity: 1024,
                eof: false,
                generation: 0,
                pending_seek_ms: None,
            }),
            space_ready: Condvar::new(),
            data_ready: Condvar::new(),
            played_frames: AtomicU64::new(0),
            playing: AtomicBool::new(playing),
            finished: AtomicBool::new(false),
            volume_bits: std::sync::atomic::AtomicU32::new(1.0f32.to_bits()),
            error: Mutex::new(None),
            out_rate: 48_000,
            out_channels: 2,
        })
    }

    #[test]
    fn render_callback_gates_on_playing_without_consuming_samples() {
        let shared = test_shared(vec![0.5, -0.5, 0.25, -0.25], false);
        let mut output = [1.0f32; 4];

        render_callback(&mut output, &shared);
        assert_eq!(output, [0.0, 0.0, 0.0, 0.0]);
        assert_eq!(shared.state.lock().unwrap().samples.len(), 4);
        assert_eq!(shared.played_frames.load(Ordering::SeqCst), 0);
        assert!(!shared.finished.load(Ordering::SeqCst));

        shared.playing.store(true, Ordering::SeqCst);
        render_callback(&mut output, &shared);
        assert_eq!(output, [0.5, -0.5, 0.25, -0.25]);
        assert!(shared.state.lock().unwrap().samples.is_empty());
        assert_eq!(shared.played_frames.load(Ordering::SeqCst), 2);
    }
}
