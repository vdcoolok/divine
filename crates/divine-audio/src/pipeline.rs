//! Audio output pipeline model and bit-perfect decision logic.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct PipelineStage {
    pub id: String,
    pub label: String,
    pub status: String,
    pub detail: String,
}

impl PipelineStage {
    fn new(id: &str, label: &str, status: &str, detail: &str) -> Self {
        Self {
            id: id.to_string(),
            label: label.to_string(),
            status: status.to_string(),
            detail: detail.to_string(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct PipelineSnapshot {
    pub source: PipelineStage,
    pub decoder: PipelineStage,
    pub dsp: Vec<PipelineStage>,
    pub route: PipelineStage,
    pub output: PipelineStage,
    pub system: PipelineStage,
    pub bit_exact: bool,
    pub direct_transport: bool,
    pub altering_stage: Option<String>,
    pub fallback_reason: Option<String>,
    pub source_sample_rate: u32,
    pub source_bit_depth: u16,
    pub negotiated_sample_rate: u32,
    pub negotiated_bit_depth: u16,
    pub pcm_mode: String,
    pub bit_perfect_mode: String,
    pub dsd: bool,
    pub status_line: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct PipelineRequest {
    pub bit_perfect_mode: String,
    pub output_pcm_mode: String,
    pub sample_rate_policy: String,
    pub convert_for_limited_dac: bool,
    pub usb_allow_fixed_volume: bool,
    pub eq_enabled: bool,
    pub normalize_volume: bool,
    pub crossfade_seconds: f64,
    pub automix_enabled: bool,
    pub playback_speed: f64,
    pub spatial_audio: bool,
    pub balance: f64,
    pub tone_pad_active: bool,
    pub software_volume: f64,
    pub source_codec: String,
    pub source_sample_rate: u32,
    pub source_bit_depth: u16,
    pub device_max_sample_rate: u32,
    pub device_max_bit_depth: u16,
    pub device_supports_native_rate: bool,
    pub exclusive_available: bool,
    pub dac_volume_controllable: bool,
    pub dsd: bool,
    pub bluetooth: bool,
}

impl Default for PipelineRequest {
    fn default() -> Self {
        Self {
            bit_perfect_mode: "off".to_string(),
            output_pcm_mode: "float_32".to_string(),
            sample_rate_policy: "native".to_string(),
            convert_for_limited_dac: false,
            usb_allow_fixed_volume: false,
            eq_enabled: false,
            normalize_volume: false,
            crossfade_seconds: 0.0,
            automix_enabled: false,
            playback_speed: 1.0,
            spatial_audio: false,
            balance: 0.0,
            tone_pad_active: false,
            software_volume: 1.0,
            source_codec: "flac".to_string(),
            source_sample_rate: 44_100,
            source_bit_depth: 16,
            device_max_sample_rate: 48_000,
            device_max_bit_depth: 24,
            device_supports_native_rate: false,
            exclusive_available: false,
            dac_volume_controllable: false,
            dsd: false,
            bluetooth: false,
        }
    }
}

fn active_dsp(req: &PipelineRequest, bit_perfect: bool) -> Vec<PipelineStage> {
    let bypass = |active: bool| {
        if bit_perfect {
            "bypassed"
        } else if active {
            "active"
        } else {
            "idle"
        }
    };
    vec![
        PipelineStage::new(
            "equalizer",
            "Equalizer",
            bypass(req.eq_enabled || req.tone_pad_active),
            if bit_perfect {
                "Bypassed in bit-perfect mode"
            } else if req.eq_enabled || req.tone_pad_active {
                "Filter graph active"
            } else {
                "Flat"
            },
        ),
        PipelineStage::new(
            "loudness",
            "Loudness normalization",
            bypass(req.normalize_volume),
            if bit_perfect {
                "Bypassed in bit-perfect mode"
            } else if req.normalize_volume {
                "Gain applied"
            } else {
                "Off"
            },
        ),
        PipelineStage::new(
            "crossfade",
            "Crossfade",
            bypass(req.crossfade_seconds > 0.0),
            if bit_perfect {
                "Bypassed in bit-perfect mode"
            } else if req.crossfade_seconds > 0.0 {
                "Fade between tracks"
            } else {
                "Off"
            },
        ),
        PipelineStage::new(
            "automix",
            "Automix",
            bypass(req.automix_enabled),
            if bit_perfect {
                "Bypassed in bit-perfect mode"
            } else if req.automix_enabled {
                "Smart transition active"
            } else {
                "Off"
            },
        ),
        PipelineStage::new(
            "speed",
            "Playback speed",
            bypass((req.playback_speed - 1.0).abs() > 0.0001),
            if bit_perfect {
                "Bypassed in bit-perfect mode"
            } else if (req.playback_speed - 1.0).abs() > 0.0001 {
                "Resampling by speed"
            } else {
                "1.0x"
            },
        ),
        PipelineStage::new(
            "spatial",
            "Spatial audio",
            bypass(req.spatial_audio),
            if bit_perfect {
                "Bypassed in bit-perfect mode"
            } else if req.spatial_audio {
                "Widening active"
            } else {
                "Off"
            },
        ),
        PipelineStage::new(
            "balance",
            "Balance",
            bypass(req.balance.abs() > 0.0001),
            if bit_perfect {
                "Bypassed in bit-perfect mode"
            } else if req.balance.abs() > 0.0001 {
                "Channel trim applied"
            } else {
                "Center"
            },
        ),
    ]
}

fn first_active_dsp(stages: &[PipelineStage]) -> Option<String> {
    stages
        .iter()
        .find(|stage| stage.status == "active")
        .map(|stage| stage.label.clone())
}

pub fn build_pipeline(req: &PipelineRequest) -> PipelineSnapshot {
    let mode = req.bit_perfect_mode.as_str();
    let bit_perfect_requested = matches!(mode, "usb_direct" | "dap_exclusive" | "usb_android");
    let mut fallback_reason: Option<String> = None;

    let route_label = match mode {
        "usb_direct" => "USB Audio Class direct",
        "dap_exclusive" => "AAudio exclusive",
        "usb_android" => "Android bit-perfect mixer",
        _ => "System audio mixer",
    };
    let mut direct_transport = bit_perfect_requested && req.exclusive_available;
    if bit_perfect_requested && !req.exclusive_available {
        let reason = match mode {
            "usb_direct" => "No USB DAC available for direct USB transport",
            "dap_exclusive" => "Exclusive output not available on this device",
            _ => "Bit-perfect mixer unavailable on this Android version",
        };
        fallback_reason = Some(reason.to_string());
    }
    if bit_perfect_requested && req.bluetooth {
        direct_transport = false;
        fallback_reason = Some("Bluetooth routes through the system codec".to_string());
    }

    let source_rate = req.source_sample_rate.max(1);
    let source_depth = req.source_bit_depth.max(1);
    let device_rate = req.device_max_sample_rate.max(1);
    let want_native_rate = req.sample_rate_policy == "native";

    let mut negotiated_rate = if want_native_rate { source_rate } else { device_rate };
    let mut resampled = false;
    let mut dac_limited: Option<String> = None;

    if bit_perfect_requested && direct_transport && want_native_rate && !req.device_supports_native_rate {
        if req.convert_for_limited_dac {
            negotiated_rate = device_rate;
            resampled = source_rate != device_rate;
            dac_limited = Some(format!(
                "Converted to DAC maximum {device_rate} Hz"
            ));
        } else {
            direct_transport = false;
            fallback_reason = Some(format!(
                "DAC cannot take {source_rate} Hz; enable Convert for limited DAC to allow conversion"
            ));
            negotiated_rate = source_rate;
        }
    }
    if !direct_transport {
        if negotiated_rate != device_rate {
            negotiated_rate = device_rate;
        }
        resampled = source_rate != negotiated_rate;
    } else if want_native_rate && req.device_supports_native_rate {
        resampled = false;
    }

    let pcm_16 = req.output_pcm_mode == "pcm_16";
    let negotiated_depth = if pcm_16 {
        16
    } else {
        req.device_max_bit_depth.max(16).min(32)
    };
    let depth_limited = if pcm_16 {
        source_depth > 16
    } else {
        source_depth > 24
    };

    let dsp = active_dsp(req, bit_perfect_requested);
    let mut altering_stage: Option<String> = None;
    let mut bit_exact = false;

    if bit_perfect_requested && direct_transport {
        if depth_limited {
            altering_stage = Some("Output PCM precision".to_string());
        } else if resampled {
            altering_stage = Some("Device conversion".to_string());
        } else {
            bit_exact = true;
        }
    } else if req.eq_enabled
        || req.normalize_volume
        || req.crossfade_seconds > 0.0
        || req.automix_enabled
        || (req.playback_speed - 1.0).abs() > 0.0001
        || req.spatial_audio
        || req.balance.abs() > 0.0001
    {
        altering_stage = first_active_dsp(&dsp);
    } else if resampled {
        altering_stage = Some("Resampler (system mixer)".to_string());
    } else {
        altering_stage = Some("System audio mixer".to_string());
    }

    let volume_detail = if bit_perfect_requested && direct_transport {
        if req.dac_volume_controllable {
            "DAC hardware volume".to_string()
        } else if req.usb_allow_fixed_volume {
            "Fixed full-scale output".to_string()
        } else {
            altering_stage = altering_stage.or_else(|| Some("Software volume".to_string()));
            bit_exact = false;
            "Software volume (DAC has no hardware control)".to_string()
        }
    } else if (req.software_volume - 1.0).abs() > 0.0001 {
        format!("Software volume {:.0}%", req.software_volume * 100.0)
    } else {
        "Unity gain".to_string()
    };

    let source = PipelineStage::new(
        "source",
        "Source",
        "ready",
        &format!(
            "{} · {} Hz · {}-bit{}",
            req.source_codec.to_uppercase(),
            source_rate,
            source_depth,
            if req.dsd { " · DSD" } else { "" }
        ),
    );
    let decoder = PipelineStage::new(
        "decoder",
        "Decoder",
        "ready",
        if req.dsd {
            "Native DSD decimation to 176400 Hz float PCM"
        } else {
            "Lossless decode"
        },
    );
    let route = PipelineStage::new(
        "route",
        "Route",
        if direct_transport { "direct" } else { "mixed" },
        route_label,
    );
    let output = PipelineStage::new(
        "output",
        "Output",
        if bit_exact { "bit_exact" } else { "altered" },
        &format!(
            "{} Hz · {}-bit · {} · {}",
            negotiated_rate,
            negotiated_depth,
            if pcm_16 { "PCM 16-bit" } else { "Float 32-bit" },
            volume_detail
        ),
    );
    let system = PipelineStage::new(
        "system",
        "System",
        if direct_transport { "bypassed" } else { "active" },
        if direct_transport {
            "Direct transport bypasses OS mixer"
        } else {
            "Shared with OS audio server"
        },
    );

    let status_line = if bit_exact {
        format!(
            "Bit-perfect · {} Hz · {}-bit · {}",
            negotiated_rate, negotiated_depth, route_label
        )
    } else if let Some(stage) = &altering_stage {
        format!("Mixed output · {stage} altering samples")
    } else {
        "Mixed output".to_string()
    };

    PipelineSnapshot {
        source,
        decoder,
        dsp,
        route,
        output,
        system,
        bit_exact,
        direct_transport,
        altering_stage,
        fallback_reason: dac_limited.or(fallback_reason),
        source_sample_rate: source_rate,
        source_bit_depth: source_depth,
        negotiated_sample_rate: negotiated_rate,
        negotiated_bit_depth: negotiated_depth,
        pcm_mode: req.output_pcm_mode.clone(),
        bit_perfect_mode: mode.to_string(),
        dsd: req.dsd,
        status_line,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mixed_output_names_the_first_altering_stage() {
        let req = PipelineRequest {
            eq_enabled: true,
            normalize_volume: true,
            ..Default::default()
        };
        let snap = build_pipeline(&req);
        assert!(!snap.bit_exact);
        assert!(!snap.direct_transport);
        assert_eq!(snap.altering_stage.as_deref(), Some("Equalizer"));
        assert_eq!(snap.dsp[0].status, "active");
        assert_eq!(snap.route.status, "mixed");
    }

    #[test]
    fn bit_perfect_bypasses_every_dsp_stage() {
        let req = PipelineRequest {
            bit_perfect_mode: "usb_direct".to_string(),
            eq_enabled: true,
            normalize_volume: true,
            crossfade_seconds: 6.0,
            automix_enabled: true,
            playback_speed: 1.2,
            spatial_audio: true,
            balance: 0.4,
            exclusive_available: true,
            device_supports_native_rate: true,
            dac_volume_controllable: true,
            source_sample_rate: 96_000,
            source_bit_depth: 24,
            device_max_sample_rate: 96_000,
            device_max_bit_depth: 24,
            ..Default::default()
        };
        let snap = build_pipeline(&req);
        assert!(snap.bit_exact);
        assert!(snap.direct_transport);
        assert_eq!(snap.altering_stage, None);
        assert!(snap.dsp.iter().all(|s| s.status == "bypassed"));
        assert_eq!(snap.negotiated_sample_rate, 96_000);
        assert_eq!(snap.system.status, "bypassed");
    }

    #[test]
    fn limited_dac_without_convert_falls_back_to_mixed() {
        let req = PipelineRequest {
            bit_perfect_mode: "usb_direct".to_string(),
            exclusive_available: true,
            device_supports_native_rate: false,
            convert_for_limited_dac: false,
            source_sample_rate: 96_000,
            device_max_sample_rate: 48_000,
            ..Default::default()
        };
        let snap = build_pipeline(&req);
        assert!(!snap.direct_transport);
        assert!(!snap.bit_exact);
        assert!(snap.fallback_reason.as_deref().unwrap_or("").contains("Convert"));
    }

    #[test]
    fn limited_dac_with_convert_reports_device_rate() {
        let req = PipelineRequest {
            bit_perfect_mode: "dap_exclusive".to_string(),
            exclusive_available: true,
            device_supports_native_rate: false,
            convert_for_limited_dac: true,
            source_sample_rate: 96_000,
            device_max_sample_rate: 48_000,
            dac_volume_controllable: true,
            ..Default::default()
        };
        let snap = build_pipeline(&req);
        assert!(snap.direct_transport);
        assert_eq!(snap.negotiated_sample_rate, 48_000);
        assert_eq!(snap.altering_stage.as_deref(), Some("Device conversion"));
        assert!(!snap.bit_exact);
        assert!(snap.fallback_reason.as_deref().unwrap_or("").contains("48000"));
    }

    #[test]
    fn missing_exclusive_route_falls_back() {
        let req = PipelineRequest {
            bit_perfect_mode: "usb_android".to_string(),
            exclusive_available: false,
            ..Default::default()
        };
        let snap = build_pipeline(&req);
        assert!(!snap.direct_transport);
        assert!(snap.fallback_reason.is_some());
        assert!(!snap.bit_exact);
    }

    #[test]
    fn pcm16_truncation_is_reported_as_altering() {
        let req = PipelineRequest {
            bit_perfect_mode: "usb_direct".to_string(),
            exclusive_available: true,
            device_supports_native_rate: true,
            output_pcm_mode: "pcm_16".to_string(),
            source_bit_depth: 24,
            dac_volume_controllable: true,
            ..Default::default()
        };
        let snap = build_pipeline(&req);
        assert_eq!(snap.negotiated_bit_depth, 16);
        assert_eq!(snap.altering_stage.as_deref(), Some("Output PCM precision"));
        assert!(!snap.bit_exact);
    }

    #[test]
    fn fixed_volume_dac_is_allowed_with_opt_in() {
        let req = PipelineRequest {
            bit_perfect_mode: "usb_direct".to_string(),
            exclusive_available: true,
            device_supports_native_rate: true,
            dac_volume_controllable: false,
            usb_allow_fixed_volume: false,
            ..Default::default()
        };
        let snap = build_pipeline(&req);
        assert!(!snap.bit_exact);
        assert_eq!(snap.altering_stage.as_deref(), Some("Software volume"));

        let allowed = build_pipeline(&PipelineRequest {
            usb_allow_fixed_volume: true,
            ..req
        });
        assert!(allowed.bit_exact);
        assert_eq!(allowed.altering_stage, None);
    }

    #[test]
    fn bluetooth_breaks_direct_transport() {
        let req = PipelineRequest {
            bit_perfect_mode: "usb_direct".to_string(),
            exclusive_available: true,
            device_supports_native_rate: true,
            bluetooth: true,
            ..Default::default()
        };
        let snap = build_pipeline(&req);
        assert!(!snap.direct_transport);
        assert!(snap.fallback_reason.as_deref().unwrap_or("").contains("Bluetooth"));
    }

    #[test]
    fn direct_bit_perfect_ignores_device_rate_cap_from_system_policy() {
        let req = PipelineRequest {
            bit_perfect_mode: "usb_android".to_string(),
            exclusive_available: true,
            device_supports_native_rate: true,
            source_sample_rate: 44_100,
            device_max_sample_rate: 48_000,
            dac_volume_controllable: true,
            ..Default::default()
        };
        let snap = build_pipeline(&req);
        assert_eq!(snap.negotiated_sample_rate, 44_100);
        assert!(snap.bit_exact);
    }
}
