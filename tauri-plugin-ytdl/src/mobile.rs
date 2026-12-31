#[cfg(target_os = "android")]
mod android {
    use serde::{Deserialize, Serialize, de::DeserializeOwned};
    use tauri::{
        AppHandle, Manager, Runtime,
        ipc::Channel,
        plugin::{PluginApi, PluginHandle},
    };

    use crate::Result;

    const PLUGIN_IDENTIFIER: &str = "app.tauri.ytdl";

    #[derive(Debug)]
    pub struct Ytdl<R: Runtime>(PluginHandle<R>);

    impl<R: Runtime> Clone for Ytdl<R> {
        fn clone(&self) -> Self {
            Self(self.0.clone())
        }
    }

    pub fn init<R: Runtime, C: DeserializeOwned>(
        _app: &AppHandle<R>,
        api: PluginApi<R, C>,
    ) -> Result<Ytdl<R>> {
        let handle = api.register_android_plugin(PLUGIN_IDENTIFIER, "YtdlPlugin")?;
        Ok(Ytdl(handle))
    }

    #[derive(Serialize)]
    #[serde(rename_all = "camelCase")]
    struct DownloadPayload {
        url: String,
        output_path: String,
        process_id: String,
        on_progress: Channel<serde_json::Value>,
    }

    #[derive(Serialize)]
    #[serde(rename_all = "camelCase")]
    struct CancelPayload {
        process_id: String,
    }

    #[derive(Deserialize)]
    struct DownloadResponse {
        path: String,
    }

    impl<R: Runtime> Ytdl<R> {
        pub fn download_mp4(
            &self,
            url: String,
            output_path: String,
            process_id: String,
            on_progress: Channel<serde_json::Value>,
        ) -> Result<String> {
            let response: DownloadResponse = self.0.run_mobile_plugin(
                "downloadMp4",
                DownloadPayload {
                    url,
                    output_path,
                    process_id,
                    on_progress,
                },
            )?;
            Ok(response.path)
        }

        pub fn cancel_download(&self, process_id: String) -> Result<()> {
            let _: serde_json::Value = self.0.run_mobile_plugin(
                "cancelDownload",
                CancelPayload { process_id },
            )?;
            Ok(())
        }
    }

    pub fn download_mp4<R: Runtime>(
        app: &AppHandle<R>,
        url: String,
        output_path: String,
        process_id: String,
        on_progress: Channel<serde_json::Value>,
    ) -> Result<String> {
        app.state::<Ytdl<R>>()
            .download_mp4(url, output_path, process_id, on_progress)
    }

    pub fn cancel_download<R: Runtime>(app: &AppHandle<R>, process_id: String) -> Result<()> {
        app.state::<Ytdl<R>>().cancel_download(process_id)
    }
}

#[cfg(target_os = "ios")]
mod ios {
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
}

#[cfg(target_os = "android")]
pub use android::{Ytdl, cancel_download, download_mp4, init};
#[cfg(target_os = "ios")]
pub use ios::{Ytdl, cancel_download, download_mp4, init};
