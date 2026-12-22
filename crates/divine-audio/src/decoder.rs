//! Audio decoding using symphonia.

use std::fs::File;
use std::io::Cursor;
use std::path::Path;

use once_cell::sync::Lazy;
use symphonia::core::codecs::audio::well_known::CODEC_ID_ALAC;
use symphonia::core::codecs::audio::AudioDecoderOptions;
use symphonia::core::formats::probe::Hint;
use symphonia::core::formats::{FormatOptions, FormatReader, SeekMode, SeekTo};
use symphonia::core::io::{MediaSource, MediaSourceStream};
use symphonia::core::meta::MetadataOptions;
use symphonia::core::units::Time;
use symphonia::default::{get_codecs, get_probe};

static CODECS: Lazy<&symphonia::core::codecs::registry::CodecRegistry> =
    Lazy::new(|| get_codecs());

pub struct Decoder {
    format: Box<dyn FormatReader>,
    track_id: u32,
    decoder: Box<dyn symphonia::core::codecs::audio::AudioDecoder>,
    sample_rate: u32,
    channels: u16,
    bits_per_sample: u16,
    pending: Vec<f32>,
    pending_pos: usize,
}

fn alac_bit_depth(extra: Option<&[u8]>) -> Option<u16> {
    let mut buf = extra?;
    if buf.len() >= 12 && &buf[4..8] == b"frma" {
        buf = &buf[12..];
    }
    if buf.len() >= 12 && &buf[4..8] == b"alac" {
        buf = &buf[12..];
    }
    let depth = *buf.get(5)?;
    (1..=32).contains(&depth).then_some(u16::from(depth))
}

impl Decoder {
    pub fn new(data: Vec<u8>) -> anyhow::Result<Self> {
        Self::from_source(Box::new(Cursor::new(data)), None)
    }

    pub fn from_file(path: &Path) -> anyhow::Result<Self> {
        let file = File::open(path)
            .map_err(|e| anyhow::anyhow!("open {}: {e}", path.display()))?;
        Self::from_source(Box::new(file), Some(path))
    }

    fn from_source(source: Box<dyn MediaSource>, path: Option<&Path>) -> anyhow::Result<Self> {
        let mss = MediaSourceStream::new(source, Default::default());
        let mut hint = Hint::new();
        if let Some(path) = path {
            if let Some(ext) = path.extension().and_then(|e| e.to_str()) {
                hint.with_extension(ext);
            }
        }
        let format_opts = FormatOptions::default();
        let metadata_opts = MetadataOptions::default();
        let format = get_probe()
            .probe(&hint, mss, format_opts, metadata_opts)
            .map_err(|e| anyhow::anyhow!("probe failed: {e}"))?;

        let track_id = format
            .tracks()
            .iter()
            .find(|t| t.codec_params.is_some())
            .map(|t| t.id)
            .ok_or_else(|| anyhow::anyhow!("no audio track found"))?;

        let codec_params = format
            .tracks()
            .iter()
            .find(|t| t.id == track_id)
            .and_then(|t| t.codec_params.clone())
            .ok_or_else(|| anyhow::anyhow!("no codec params"))?;

        let audio_params = codec_params
            .audio()
            .ok_or_else(|| anyhow::anyhow!("not an audio track"))?;

        let sample_rate = audio_params
            .sample_rate
            .ok_or_else(|| anyhow::anyhow!("no sample rate"))?;
        let channels = audio_params
            .channels
            .as_ref()
            .ok_or_else(|| anyhow::anyhow!("no channels"))?
            .count() as u16;
        let codec_id = audio_params.codec;
        let bits_per_sample = audio_params
            .bits_per_sample
            .or(audio_params.bits_per_coded_sample)
            .map(|b| b as u16)
            .or_else(|| {
                if codec_id == CODEC_ID_ALAC {
                    alac_bit_depth(audio_params.extra_data.as_deref())
                } else {
                    None
                }
            })
            .unwrap_or(16)
            .clamp(8, 32);
        let registered = (*CODECS)
            .get_audio_decoder(codec_id.into())
            .ok_or_else(|| anyhow::anyhow!("no decoder for codec"))?;

        let decoder = (registered.factory)(audio_params, &AudioDecoderOptions::default())?;

        Ok(Decoder {
            format,
            track_id,
            decoder,
            sample_rate,
            channels,
            bits_per_sample,
            pending: Vec::new(),
            pending_pos: 0,
        })
    }

    pub fn sample_rate(&self) -> u32 {
        self.sample_rate
    }

    pub fn channels(&self) -> u16 {
        self.channels
    }

    pub fn bits_per_sample(&self) -> u16 {
        self.bits_per_sample
    }

    /// Decode the next packets into interleaved f32 samples at the source rate.
    /// Returns the number of frames written, or 0 at end of stream.
    pub fn decode_frames(&mut self, output: &mut [f32]) -> anyhow::Result<usize> {
        let frame_size = self.channels as usize;
        if frame_size == 0 {
            return Ok(0);
        }
        let max_frames = output.len() / frame_size;
        let mut frames_written = 0usize;

        if self.pending_pos < self.pending.len() {
            let pending_frames = (self.pending.len() - self.pending_pos) / frame_size;
            let take_frames = pending_frames.min(max_frames);
            if take_frames > 0 {
                let start = self.pending_pos;
                let end = start + take_frames * frame_size;
                output[..take_frames * frame_size]
                    .copy_from_slice(&self.pending[start..end]);
                self.pending_pos = end;
                frames_written += take_frames;
            }
            if self.pending_pos >= self.pending.len() {
                self.pending.clear();
                self.pending_pos = 0;
            }
        }

        while frames_written < max_frames {
            let packet = match self.format.next_packet() {
                Ok(Some(p)) => p,
                Ok(None) => break,
                Err(e) => return Err(anyhow::anyhow!("format error: {e}")),
            };
            if packet.track_id != self.track_id {
                continue;
            }
            let decoded = self.decoder.decode(&packet)?;
            let decoded_frames = decoded.frames();
            if decoded_frames == 0 {
                continue;
            }
            let decoded_channels = decoded.spec().channels().count();
            if decoded_channels != frame_size {
                return Err(anyhow::anyhow!(
                    "decoded channel count {decoded_channels} does not match stream channel count {frame_size}"
                ));
            }
            let total_samples = decoded_frames * frame_size;
            let remaining_frames = max_frames - frames_written;
            if decoded_frames <= remaining_frames {
                let start = frames_written * frame_size;
                let end = start + total_samples;
                decoded.copy_to_slice_interleaved(&mut output[start..end]);
                frames_written += decoded_frames;
            } else {
                self.pending.resize(total_samples, 0.0);
                decoded.copy_to_slice_interleaved(&mut self.pending);
                let take_frames = remaining_frames;
                let start = frames_written * frame_size;
                output[start..start + take_frames * frame_size]
                    .copy_from_slice(&self.pending[..take_frames * frame_size]);
                self.pending_pos = take_frames * frame_size;
                frames_written += take_frames;
            }
        }

        Ok(frames_written)
    }

    pub fn seek(&mut self, ms: u64) -> anyhow::Result<()> {
        let secs = ms as f64 / 1000.0;
        let time = Time::try_from_secs_f64(secs)
            .ok_or_else(|| anyhow::anyhow!("invalid seek time {ms}ms"))?;
        self.format
            .seek(
                SeekMode::Accurate,
                SeekTo::Time {
                    time,
                    track_id: Some(self.track_id),
                },
            )
            .map_err(|e| anyhow::anyhow!("seek failed: {e}"))?;
        self.decoder.reset();
        self.pending.clear();
        self.pending_pos = 0;
        Ok(())
    }

    pub fn reset(&mut self) -> anyhow::Result<()> {
        self.decoder.reset();
        self.pending.clear();
        self.pending_pos = 0;
        Ok(())
    }
}


#[cfg(test)]
mod tests {
    use super::*;
    use std::process::Command;

    fn make_flac(path: &Path, rate: u32, depth: &str) -> bool {
        Command::new("ffmpeg")
            .args([
                "-v",
                "error",
                "-f",
                "lavfi",
                "-i",
                &format!("sine=frequency=440:sample_rate={rate}:duration=0.5"),
                "-c:a",
                "flac",
                "-sample_fmt",
                depth,
                "-y",
            ])
            .arg(path)
            .status()
            .map(|s| s.success())
            .unwrap_or(false)
    }

    #[test]
    fn decodes_flac_native_rate_depth_and_seeks() {
        let path = std::env::temp_dir().join(format!(
            "divine-audio-test-{}-{}.flac",
            std::process::id(),
            rate_seed()
        ));
        if !make_flac(&path, 96_000, "s32") {
            return;
        }
        let mut decoder = Decoder::from_file(&path).expect("open flac");
        assert_eq!(decoder.sample_rate(), 96_000);
        assert_eq!(decoder.bits_per_sample(), 24);
        assert_eq!(decoder.channels(), 1);
        let mut buf = vec![0.0f32; 4096];
        let frames = decoder.decode_frames(&mut buf).expect("decode");
        assert!(frames > 0);
        assert!(buf[..frames].iter().any(|s| s.abs() > 0.01));
        decoder.seek(100).expect("seek");
        let frames = decoder.decode_frames(&mut buf).expect("decode after seek");
        assert!(frames > 0);
        let _ = std::fs::remove_file(&path);
    }


    #[test]
    fn decodes_alac_in_m4a_at_native_rate_depth() {
        let path = std::env::temp_dir().join(format!(
            "divine-audio-test-{}-{}.m4a",
            std::process::id(),
            rate_seed()
        ));
        let ok = Command::new("ffmpeg")
            .args([
                "-v",
                "error",
                "-f",
                "lavfi",
                "-i",
                "sine=frequency=440:sample_rate=96000:duration=0.5",
                "-c:a",
                "alac",
                "-sample_fmt",
                "s32p",
                "-y",
            ])
            .arg(&path)
            .status()
            .map(|s| s.success())
            .unwrap_or(false);
        if !ok {
            return;
        }
        let mut decoder = Decoder::from_file(&path).expect("open alac");
        assert_eq!(decoder.sample_rate(), 96_000);
        assert_eq!(decoder.bits_per_sample(), 24);
        assert_eq!(decoder.channels(), 1);
        let mut buf = vec![0.0f32; 4096];
        let frames = decoder.decode_frames(&mut buf).expect("decode alac");
        assert!(frames > 0);
        assert!(buf[..frames].iter().any(|s| s.abs() > 0.01));
        decoder.seek(100).expect("seek alac");
        let frames = decoder.decode_frames(&mut buf).expect("decode after seek");
        assert!(frames > 0);
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn decodes_flac_with_small_output_buffer() {
        let path = std::env::temp_dir().join(format!(
            "divine-audio-test-small-{}-{}.flac",
            std::process::id(),
            rate_seed()
        ));
        if !make_flac(&path, 44_100, "s16") {
            return;
        }
        let mut decoder = Decoder::from_file(&path).expect("open flac");
        assert_eq!(decoder.channels(), 1);
        let mut buf = vec![0.0f32; 37];
        let mut total_frames = 0usize;
        loop {
            let frames = decoder.decode_frames(&mut buf).expect("decode small buffer");
            if frames == 0 {
                break;
            }
            assert!(frames <= 37);
            total_frames += frames;
        }
        assert!(total_frames > 20_000, "decoded {total_frames} frames");
        decoder.seek(100).expect("seek small buffer");
        let frames = decoder.decode_frames(&mut buf).expect("decode after seek small buffer");
        assert!(frames > 0);
        let _ = std::fs::remove_file(&path);
    }

    fn rate_seed() -> u128 {
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0)
    }
}
