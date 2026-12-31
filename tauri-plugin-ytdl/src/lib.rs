use tauri::{Manager, Runtime, plugin::{Builder, TauriPlugin}};

#[cfg(desktop)]
mod desktop;
#[cfg(mobile)]
mod mobile;

#[cfg(desktop)]
pub use desktop::{Ytdl, cancel_download, download_mp4};
#[cfg(mobile)]
pub use mobile::{Ytdl, cancel_download, download_mp4};

#[derive(Debug)]
pub enum Error {
    #[cfg(mobile)]
    PluginInvoke(tauri::plugin::mobile::PluginInvokeError),
    UnsupportedPlatform,
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            #[cfg(mobile)]
            Self::PluginInvoke(error) => write!(f, "{error}"),
            Self::UnsupportedPlatform => {
                write!(f, "YouTube downloads are only supported on Android")
            }
        }
    }
}

impl std::error::Error for Error {}

#[cfg(mobile)]
impl From<tauri::plugin::mobile::PluginInvokeError> for Error {
    fn from(error: tauri::plugin::mobile::PluginInvokeError) -> Self {
        Self::PluginInvoke(error)
    }
}

pub type Result<T> = std::result::Result<T, Error>;

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("ytdl")
        .setup(|app, api| {
            #[cfg(mobile)]
            let ytdl = mobile::init(app, api)?;
            #[cfg(desktop)]
            let ytdl = desktop::init(app, api)?;
            app.manage(ytdl);
            Ok(())
        })
        .build()
}
