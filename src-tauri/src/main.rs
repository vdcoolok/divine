//! Tauri application entry point for Divine.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use divine_core::db::Database;
use divine_core::settings::Settings;
use divine_providers::sync::Sync;
use tauri::Manager;

mod commands;

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_store::Builder::new().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_shell::init())
        .setup(|app| {
            // Initialize database
            let db = Database::open().expect("failed to open database");
            app.manage(db);

            // Initialize settings
            let settings = Settings::new();
            app.manage(settings);

            // Initialize audio player state
            let audio_player = commands::AudioPlayerState {
                player: std::sync::Mutex::new(divine_audio::player::Player::new()),
            };
            app.manage(audio_player);

            // Initialize sync
            let sync = Sync::new();
            app.manage(sync);

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_settings,
            commands::set_setting,
            commands::play_track,
            commands::pause_track,
            commands::resume_track,
            commands::stop_track,
            commands::get_playback_state,
            commands::search_tracks,
            commands::get_library,
            commands::get_playlists,
            commands::browse,
            commands::connect_spotify,
            commands::connect_youtube_music,
            commands::import_playlist,
            commands::sync_providers,
            commands::get_sync_state,
            commands::set_volume,
            commands::seek,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
