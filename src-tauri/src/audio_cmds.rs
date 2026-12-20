//! Audio output, pipeline status and DSD probe commands.

use divine_audio::dsd::{probe_dsd, DsdInfo};
use divine_audio::output::{choose_device, list_output_devices, negotiate_output, NegotiatedOutput, OutputDeviceInfo};
use divine_audio::pipeline::{build_pipeline, PipelineRequest, PipelineSnapshot};
use divine_core::settings::{Settings, SettingsState};
use serde::Deserialize;
use std::io::Read;
use tauri::State;

#[derive(Debug, Deserialize, Default)]
#[serde(default)]
pub struct SourceInput {
    pub codec: Option<String>,
    pub sample_rate: Option<u32>,
    pub bit_depth: Option<u16>,
    pub dsd: Option<bool>,
    pub device_id: Option<String>,
    pub software_volume: Option<f64>,
}

fn pipeline_request(settings: &Settings, source: &SourceInput) -> (PipelineRequest, OutputDeviceInfo) {
    let devices = list_output_devices();
    let preferred = source
        .device_id
        .clone()
        .filter(|d| !d.trim().is_empty())
        .unwrap_or_else(|| settings.output_device.clone());
    let device = choose_device(&devices, &preferred, settings.prefer_usb_dac).cloned().unwrap_or(
        OutputDeviceInfo {
            id: String::new(),
            name: "System default".to_string(),
            is_default: true,
            is_usb: false,
            channels: 2,
            min_sample_rate: 44_100,
            max_sample_rate: 48_000,
            sample_rates: vec![44_100, 48_000],
            max_bit_depth: 16,
            sample_formats: vec!["f32".to_string()],
            default_sample_rate: 48_000,
            default_bit_depth: 16,
        },
    );
    let lower = device.name.to_lowercase();
    let direct_capable = lower.contains("hw:") || (lower.contains("usb") && !lower.contains("default"));
    let req = PipelineRequest {
        bit_perfect_mode: settings.bit_perfect_mode.clone(),
        output_pcm_mode: settings.output_pcm_mode.clone(),
        sample_rate_policy: settings.sample_rate_policy.clone(),
        convert_for_limited_dac: settings.convert_for_limited_dac,
        usb_allow_fixed_volume: settings.usb_allow_fixed_volume,
        eq_enabled: settings.eq_enabled,
        normalize_volume: settings.normalize_volume,
        crossfade_seconds: settings.crossfade,
        automix_enabled: settings.automix_enabled,
        playback_speed: settings.playback_speed,
        spatial_audio: settings.spatial_audio,
        balance: settings.balance,
        tone_pad_active: settings.tone_pad_x.abs() > 0.0001 || settings.tone_pad_y.abs() > 0.0001,
        software_volume: source.software_volume.unwrap_or(settings.dac_volume / 100.0),
        source_codec: source.codec.clone().unwrap_or_else(|| "flac".to_string()),
        source_sample_rate: source.sample_rate.unwrap_or(44_100),
        source_bit_depth: source.bit_depth.unwrap_or(16),
        device_max_sample_rate: device.max_sample_rate,
        device_max_bit_depth: device.max_bit_depth,
        device_supports_native_rate: device.supports_rate(source.sample_rate.unwrap_or(44_100)),
        exclusive_available: direct_capable,
        dac_volume_controllable: false,
        dsd: source.dsd.unwrap_or(false),
        bluetooth: lower.contains("bluetooth") || lower.contains("bluez"),
    };
    (req, device)
}

#[tauri::command]
pub fn get_output_devices() -> Vec<OutputDeviceInfo> {
    list_output_devices()
}

#[tauri::command]
pub fn get_audio_pipeline(
    settings: State<'_, SettingsState>,
    source: Option<SourceInput>,
) -> PipelineSnapshot {
    let snapshot = settings.get();
    let (request, _) = pipeline_request(&snapshot, &source.unwrap_or_default());
    build_pipeline(&request)
}

#[tauri::command]
pub fn negotiate_audio_output(
    settings: State<'_, SettingsState>,
    source_sample_rate: Option<u32>,
    source_bit_depth: Option<u16>,
    device_id: Option<String>,
) -> Result<NegotiatedOutput, String> {
    let snapshot = settings.get();
    let devices = list_output_devices();
    let preferred = device_id
        .filter(|d| !d.trim().is_empty())
        .unwrap_or_else(|| snapshot.output_device.clone());
    let device = choose_device(&devices, &preferred, snapshot.prefer_usb_dac)
        .ok_or_else(|| "no audio output device available".to_string())?;
    let bit_perfect_requested = snapshot.bit_perfect_mode != "off";
    Ok(negotiate_output(
        device,
        source_sample_rate.unwrap_or(44_100),
        source_bit_depth.unwrap_or(16),
        &snapshot.output_pcm_mode,
        &snapshot.sample_rate_policy,
        bit_perfect_requested,
        snapshot.convert_for_limited_dac,
    ))
}

#[tauri::command]
pub fn probe_dsd_file(path: String) -> Result<DsdInfo, String> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err("missing file path".to_string());
    }
    let file = std::fs::File::open(trimmed).map_err(|e| e.to_string())?;
    let mut header = Vec::new();
    file.take(1024 * 1024)
        .read_to_end(&mut header)
        .map_err(|e| e.to_string())?;
    probe_dsd(&header)
}
