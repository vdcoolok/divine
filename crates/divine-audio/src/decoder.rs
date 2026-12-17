//! Audio decoding using symphonia.

use symphonia::core::audio::GenericAudioBufferRef;
use symphonia::core::codecs::audio::AudioDecoderOptions;
use symphonia::core::formats::{FormatOptions, FormatReader};
use symphonia::core::formats::probe::Hint;
use symphonia::core::io::MediaSourceStream;
use symphonia::core::meta::MetadataOptions;
use symphonia::default::{get_codecs, get_probe};
use std::io::Cursor;
use once_cell::sync::Lazy;

static CODECS: Lazy<&symphonia::core::codecs::registry::CodecRegistry> =
    Lazy::new(|| get_codecs());

/// Decode audio bytes into PCM f32 samples.
pub struct Decoder {
    format: Box<dyn FormatReader>,
    track_id: u32,
    decoder: Box<dyn symphonia::core::codecs::audio::AudioDecoder>,
    sample_rate: u32,
    channels: u16,
}

impl Decoder {
    pub fn new(data: Vec<u8>) -> anyhow::Result<Self> {
        let cursor = Cursor::new(data);
        let mss = MediaSourceStream::new(Box::new(cursor), Default::default());
        let hint = Hint::new();
        let format_opts = FormatOptions::default();
        let metadata_opts = MetadataOptions::default();
        let format = get_probe()
            .probe(&hint, mss, format_opts, metadata_opts)
            .map_err(|e| anyhow::anyhow!("probe failed: {}", e))?;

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
            .map(|t| t.codec_params.clone())
            .flatten()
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
        let registry: &symphonia::core::codecs::registry::CodecRegistry = &*CODECS;
        let registered = registry
            .get_audio_decoder(codec_id.into())
            .ok_or_else(|| anyhow::anyhow!("no decoder for codec"))?;

        let decoder = (registered.factory)(audio_params, &AudioDecoderOptions::default())?;

        Ok(Decoder {
            format,
            track_id,
            decoder,
            sample_rate,
            channels,
        })
    }

    pub fn sample_rate(&self) -> u32 {
        self.sample_rate
    }

    pub fn channels(&self) -> u16 {
        self.channels
    }

    /// Decode the next packet of PCM samples into the provided buffer.
    /// Returns the number of frames decoded, or 0 if done.
    pub fn decode_frames(&mut self, output: &mut [f32]) -> anyhow::Result<usize> {
        let frame_size = self.channels as usize;
        let mut frames_decoded = 0;

        while frames_decoded < output.len() / frame_size {
            let packet = match self.format.next_packet() {
                Ok(Some(p)) => p,
                Ok(None) => break,
                Err(e) => return Err(anyhow::anyhow!("format error: {}", e)),
            };

            if packet.track_id != self.track_id {
                continue;
            }

            let decoded: GenericAudioBufferRef = self.decoder.decode(&packet)?;

            let frame_capacity = output.len() - frames_decoded * frame_size;
            let mut buf: Vec<f32> = vec![0.0; decoded.frames() * frame_size];
            decoded.copy_to_slice_interleaved(&mut buf);

            let to_copy = buf.len().min(frame_capacity);
            output[frames_decoded * frame_size..frames_decoded * frame_size + to_copy]
                .copy_from_slice(&buf[..to_copy]);

            frames_decoded += to_copy / frame_size;
        }

        Ok(frames_decoded)
    }

    pub fn reset(&mut self) -> anyhow::Result<()> {
        self.decoder.reset();
        Ok(())
    }
}
