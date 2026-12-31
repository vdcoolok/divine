use serde::de::DeserializeOwned;
use tauri::{AppHandle, Runtime, ipc::Channel, plugin::PluginApi};

use crate::{Error, Result};

#[derive(Debug)]
pub struct Ytdl<R: Runtime>(std::marker::PhantomData<fn() -> R>);

impl<R: Runtime> Clone for Ytdl<R> {
    fn clone(&self) -> Self {
        Self(std::marker::PhantomData)
    }
}

pub fn init<R: Runtime, C: DeserializeOwned>(
    _app: &AppHandle<R>,
    _api: PluginApi<R, C>,
) -> Result<Ytdl<R>> {
    Ok(Ytdl(std::marker::PhantomData))
}

pub fn download_mp4<R: Runtime>(
    _app: &AppHandle<R>,
    _url: String,
    _output_path: String,
    _process_id: String,
    _on_progress: Channel<serde_json::Value>,
) -> Result<String> {
    Err(Error::UnsupportedPlatform)
}

pub fn cancel_download<R: Runtime>(_app: &AppHandle<R>, _process_id: String) -> Result<()> {
    Err(Error::UnsupportedPlatform)
}
