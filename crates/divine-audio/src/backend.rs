//! Cross-platform audio output backend using cpal.

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{SampleRate, Stream};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

/// Audio output backend using cpal.
pub struct AudioBackend {
    stream: Option<Stream>,
    sample_rate: SampleRate,
    channels: u16,
    running: Arc<AtomicBool>,
}

impl AudioBackend {
    pub fn new() -> anyhow::Result<Self> {
        let host = cpal::default_host();
        let device = host
            .default_output_device()
            .ok_or_else(|| anyhow::anyhow!("no default output device"))?;
        let config = device.default_output_config()?;
        let sample_rate = config.sample_rate();
        let channels = config.channels();

        Ok(AudioBackend {
            stream: None,
            sample_rate,
            channels,
            running: Arc::new(AtomicBool::new(false)),
        })
    }

    pub fn sample_rate(&self) -> SampleRate {
        self.sample_rate
    }

    pub fn channels(&self) -> u16 {
        self.channels
    }

    pub fn start<F>(&mut self, mut callback: F) -> anyhow::Result<()>
    where
        F: FnMut(&mut [f32]) + Send + 'static,
    {
        let host = cpal::default_host();
        let device = host
            .default_output_device()
            .ok_or_else(|| anyhow::anyhow!("no default output device"))?;
        let config = device.default_output_config()?;

        let stream = device.build_output_stream(
            config.into(),
            move |data: &mut [f32], _: &cpal::OutputCallbackInfo| {
                callback(data);
            },
            |err| eprintln!("audio stream error: {}", err),
            None,
        )?;

        stream.play()?;
        self.running.store(true, Ordering::SeqCst);
        self.stream = Some(stream);
        Ok(())
    }

    pub fn stop(&mut self) {
        if let Some(stream) = self.stream.take() {
            let _ = stream.pause();
        }
        self.running.store(false, Ordering::SeqCst);
    }

    pub fn is_running(&self) -> bool {
        self.running.load(Ordering::SeqCst)
    }
}

impl Default for AudioBackend {
    fn default() -> Self {
        Self::new().expect("failed to create audio backend")
    }
}
