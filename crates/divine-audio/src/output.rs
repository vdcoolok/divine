//! Output device enumeration and stream configuration negotiation.

use cpal::traits::{DeviceTrait, HostTrait};
use cpal::{SampleFormat, SupportedStreamConfigRange};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct OutputDeviceInfo {
    pub id: String,
    pub name: String,
    pub is_default: bool,
    pub is_usb: bool,
    pub channels: u16,
    pub min_sample_rate: u32,
    pub max_sample_rate: u32,
    pub sample_rates: Vec<u32>,
    pub max_bit_depth: u16,
    pub sample_formats: Vec<String>,
    pub default_sample_rate: u32,
    pub default_bit_depth: u16,
}

impl OutputDeviceInfo {
    pub fn supports_rate(&self, rate: u32) -> bool {
        self.sample_rates.contains(&rate)
            || (rate >= self.min_sample_rate && rate <= self.max_sample_rate)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct NegotiatedOutput {
    pub device_id: String,
    pub device_name: String,
    pub sample_rate: u32,
    pub bit_depth: u16,
    pub channels: u16,
    pub sample_format: String,
    pub pcm_mode: String,
    pub bit_exact: bool,
    pub fallback_reason: Option<String>,
}

fn format_name(format: SampleFormat) -> &'static str {
    match format {
        SampleFormat::I8 => "i8",
        SampleFormat::I16 => "i16",
        SampleFormat::I24 => "i24",
        SampleFormat::I32 => "i32",
        SampleFormat::I64 => "i64",
        SampleFormat::U8 => "u8",
        SampleFormat::U16 => "u16",
        SampleFormat::U24 => "u24",
        SampleFormat::U32 => "u32",
        SampleFormat::U64 => "u64",
        SampleFormat::F32 => "f32",
        SampleFormat::F64 => "f64",
        SampleFormat::DsdU8 => "dsdu8",
        SampleFormat::DsdU16 => "dsdu16",
        SampleFormat::DsdU32 => "dsdu32",
        _ => "unknown",
    }
}

fn bit_depth_for(format: SampleFormat) -> u16 {
    match format_name(format) {
        "i16" | "u16" => 16,
        "i24" | "u24" => 24,
        "i32" | "u32" | "f32" => 32,
        "f64" | "i64" | "u64" => 64,
        _ => 8,
    }
}

pub fn choose_device<'a>(
    devices: &'a [OutputDeviceInfo],
    preferred_id: &str,
    prefer_usb: bool,
) -> Option<&'a OutputDeviceInfo> {
    let preferred = preferred_id.trim();
    if !preferred.is_empty() {
        if let Some(found) = devices
            .iter()
            .find(|d| d.id == preferred || d.name == preferred)
        {
            return Some(found);
        }
    }
    if prefer_usb {
        if let Some(usb) = devices.iter().find(|d| d.is_usb) {
            return Some(usb);
        }
    }
    devices
        .iter()
        .find(|d| d.is_default)
        .or_else(|| devices.first())
}

fn common_rates(ranges: &[SupportedStreamConfigRange]) -> Vec<u32> {
    let mut allowed: Vec<u32> = Vec::new();
    for rate in [44_100u32, 48_000, 88_200, 96_000, 176_400, 192_000, 352_800, 384_000] {
        if ranges
            .iter()
            .any(|r| rate >= r.min_sample_rate() && rate <= r.max_sample_rate())
        {
            allowed.push(rate);
        }
    }
    allowed
}

fn device_info(device: &cpal::Device, is_default: bool) -> Option<OutputDeviceInfo> {
    let name = device.to_string();
    let id = device
        .id()
        .map(|id| id.to_string())
        .unwrap_or_else(|_| name.clone());
    let ranges: Vec<SupportedStreamConfigRange> = device
        .supported_output_configs()
        .ok()?
        .collect();
    if ranges.is_empty() {
        return None;
    }
    let min_sample_rate = ranges
        .iter()
        .map(|r| r.min_sample_rate())
        .min()
        .unwrap_or(48_000);
    let max_sample_rate = ranges
        .iter()
        .map(|r| r.max_sample_rate())
        .max()
        .unwrap_or(48_000);
    let channels = ranges
        .iter()
        .map(|r| r.channels())
        .filter(|c| *c >= 2)
        .min()
        .unwrap_or_else(|| ranges.iter().map(|r| r.channels()).max().unwrap_or(2));
    let mut formats: Vec<String> = Vec::new();
    let mut max_bit_depth = 16u16;
    for range in &ranges {
        let format = range.sample_format();
        let label = format_name(format).to_string();
        if !formats.contains(&label) {
            formats.push(label);
        }
        max_bit_depth = max_bit_depth.max(bit_depth_for(format));
    }
    let (default_sample_rate, default_bit_depth) = device
        .default_output_config()
        .map(|c| (c.sample_rate(), bit_depth_for(c.sample_format())))
        .unwrap_or((48_000, max_bit_depth.min(16)));
    let lower = name.to_lowercase();
    let is_usb = lower.contains("usb") || lower.contains("dac") || lower.contains("external");
    Some(OutputDeviceInfo {
        id,
        name,
        is_default,
        is_usb,
        channels,
        min_sample_rate,
        max_sample_rate,
        sample_rates: common_rates(&ranges),
        max_bit_depth,
        sample_formats: formats,
        default_sample_rate,
        default_bit_depth,
    })
}

pub fn list_output_devices() -> Vec<OutputDeviceInfo> {
    let host = cpal::default_host();
    let default_id = host
        .default_output_device()
        .and_then(|d| d.id().ok().map(|id| id.to_string()));
    let Ok(devices) = host.output_devices() else {
        return Vec::new();
    };
    devices
        .filter_map(|device| {
            let id = device.id().ok().map(|id| id.to_string());
            let is_default = match (&default_id, &id) {
                (Some(want), Some(have)) => want == have,
                _ => false,
            };
            device_info(&device, is_default)
        })
        .collect()
}

pub fn negotiate_output(
    device: &OutputDeviceInfo,
    source_rate: u32,
    source_depth: u16,
    pcm_mode: &str,
    sample_rate_policy: &str,
    bit_perfect_requested: bool,
    convert_for_limited_dac: bool,
) -> NegotiatedOutput {
    let source_rate = source_rate.max(1);
    let source_depth = source_depth.max(1);
    let native_rate_supported = device.supports_rate(source_rate);
    let mut fallback_reason: Option<String> = None;
    let want_native = sample_rate_policy == "native";

    let rate = if want_native {
        if native_rate_supported {
            source_rate
        } else if bit_perfect_requested && !convert_for_limited_dac {
            fallback_reason = Some(format!(
                "Device does not support {source_rate} Hz; enable conversion for a limited DAC"
            ));
            device.default_sample_rate.max(1)
        } else {
            fallback_reason = Some(format!(
                "Resampled from {source_rate} Hz to {} Hz",
                device.default_sample_rate.max(1)
            ));
            device.default_sample_rate.max(1)
        }
    } else {
        device.default_sample_rate.max(1)
    };
    if rate != source_rate && fallback_reason.is_none() {
        fallback_reason = Some(format!(
            "Resampled from {source_rate} Hz to {rate} Hz"
        ));
    }

    let desired_depth = if pcm_mode == "pcm_16" { 16 } else { 24 };
    let bit_depth = desired_depth.min(device.max_bit_depth.max(16));
    let sample_format = if pcm_mode == "pcm_16" {
        if device.sample_formats.iter().any(|f| f == "i16") {
            "i16"
        } else {
            "f32"
        }
    } else if bit_perfect_requested && device.sample_formats.iter().any(|f| f == "i32") {
        "i32"
    } else if device.sample_formats.iter().any(|f| f == "f32") {
        "f32"
    } else if device.sample_formats.iter().any(|f| f == "i32") {
        "i32"
    } else {
        device
            .sample_formats
            .first()
            .map(|s| s.as_str())
            .unwrap_or("f32")
    };
    let bit_exact = rate == source_rate
        && bit_depth >= source_depth.min(24)
        && !matches!(sample_format, "f32")
        && source_depth <= 24;

    NegotiatedOutput {
        device_id: device.id.clone(),
        device_name: device.name.clone(),
        sample_rate: rate,
        bit_depth,
        channels: device.channels.max(1),
        sample_format: sample_format.to_string(),
        pcm_mode: pcm_mode.to_string(),
        bit_exact,
        fallback_reason,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn device(name: &str, is_usb: bool, is_default: bool, formats: &[&str]) -> OutputDeviceInfo {
        OutputDeviceInfo {
            id: format!("id-{name}"),
            name: name.to_string(),
            is_default,
            is_usb,
            channels: 2,
            min_sample_rate: 44_100,
            max_sample_rate: 192_000,
            sample_rates: vec![44_100, 48_000, 96_000, 192_000],
            max_bit_depth: 24,
            sample_formats: formats.iter().map(|s| s.to_string()).collect(),
            default_sample_rate: 48_000,
            default_bit_depth: 24,
        }
    }

    #[test]
    fn preferred_device_wins_then_usb_then_default() {
        let devices = vec![
            device("Speakers", false, true, &["f32"]),
            device("USB DAC", true, false, &["i32"]),
        ];
        assert_eq!(
            choose_device(&devices, "id-USB DAC", true).unwrap().name,
            "USB DAC"
        );
        assert_eq!(
            choose_device(&devices, "missing", true).unwrap().name,
            "USB DAC"
        );
        assert_eq!(
            choose_device(&devices, "", false).unwrap().name,
            "Speakers"
        );
        assert!(choose_device(&[], "", true).is_none());
    }

    #[test]
    fn native_rate_negotiation_prefers_source_rate_and_integer_format() {
        let dev = device("USB DAC", true, false, &["i32", "f32"]);
        let out = negotiate_output(&dev, 96_000, 24, "float_32", "native", true, false);
        assert_eq!(out.sample_rate, 96_000);
        assert_eq!(out.bit_depth, 24);
        assert_eq!(out.sample_format, "i32");
        assert!(out.bit_exact);
        assert!(out.fallback_reason.is_none());
    }

    #[test]
    fn unsupported_native_rate_needs_convert_flag_for_bit_perfect() {
        let mut dev = device("USB DAC", true, false, &["i32"]);
        dev.sample_rates = vec![48_000];
        dev.default_sample_rate = 48_000;
        dev.min_sample_rate = 48_000;
        dev.max_sample_rate = 48_000;
        let limit = negotiate_output(&dev, 96_000, 24, "float_32", "native", true, false);
        assert_eq!(limit.sample_rate, 48_000);
        assert!(!limit.bit_exact);
        assert!(limit.fallback_reason.is_some());

        let converted = negotiate_output(&dev, 96_000, 24, "float_32", "native", true, true);
        assert_eq!(converted.sample_rate, 48_000);
        assert!(converted.fallback_reason.is_some());
    }

    #[test]
    fn pcm16_mode_selects_i16_and_flag_for_bit_perfect() {
        let dev = device("USB DAC", true, false, &["i16", "f32"]);
        let mut out = negotiate_output(&dev, 44_100, 16, "pcm_16", "native", true, false);
        assert_eq!(out.sample_format, "i16");
        assert_eq!(out.bit_depth, 16);
        assert!(out.bit_exact);
        out = negotiate_output(&dev, 44_100, 24, "pcm_16", "native", true, false);
        assert_eq!(out.bit_depth, 16);
        assert!(!out.bit_exact);
    }

    #[test]
    fn device_policy_resamples_to_default_rate() {
        let dev = device("Speakers", false, true, &["f32"]);
        let out = negotiate_output(&dev, 44_100, 16, "float_32", "device", false, false);
        assert_eq!(out.sample_rate, 48_000);
        assert!(!out.bit_exact);
        assert!(out.fallback_reason.is_some());
    }

    #[test]
    fn sample_rate_check_uses_min_max_bounds() {
        let mut dev = device("Speakers", false, true, &["f32"]);
        dev.sample_rates = vec![];
        assert!(dev.supports_rate(44_100));
        assert!(dev.supports_rate(192_000));
    }
}
