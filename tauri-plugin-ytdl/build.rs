const COMMANDS: &[&str] = &["download_mp4", "cancel_download"];

fn main() {
    if std::env::var_os("DOCS_RS").is_some() {
        return;
    }
    tauri_plugin::Builder::new(COMMANDS)
        .android_path("android")
        .ios_path("ios")
        .try_build()
        .unwrap();
}
