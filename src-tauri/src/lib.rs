//! Divine library entry point. Shared by the desktop binary (`main.rs`) and
//! the Android JNI entry (`#[tauri::mobile_entry_point]`).

use divine_core::auth::AuthStore;
use divine_core::db::Database;
use divine_core::settings::SettingsState;
use std::sync::{Arc, Mutex};
use tauri::Manager;

mod audio_cmds;
mod backup;
mod commands;
mod downloads;
mod integration_cmds;
mod lyrics_cmds;
mod logging;
mod playlist_tools;
mod profile;
mod provider_login;
#[cfg(any(target_os = "linux", target_os = "windows"))]
mod browser_cookies;
mod scrobble_cmds;
mod signin_browsers;
mod stream_proxy;
mod updater;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_store::Builder::new().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_shell::init())
        .setup(|app| {
            logging::init(app.handle().clone());
            logging::push(
                "info",
                "Divine",
                format!(
                    "App started · v{} · {} {} · {}",
                    app.package_info().version,
                    std::env::consts::OS,
                    std::env::consts::ARCH,
                    std::env::consts::FAMILY
                ),
            );

            let data_dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&data_dir)?;

            let db = Database::open_at(data_dir.join("library.db"))
                .expect("failed to open database");
            app.manage(db.clone());
            profile::kick_hydration(db, app.handle().clone());

            app.manage(SettingsState::open(data_dir.join("settings.json")));
            app.manage(downloads::DownloadManager::open(data_dir.join("downloads")));

            let auth = Arc::new(AuthStore::open(data_dir.join("auth.json")));
            app.manage(auth);

            app.manage(Arc::new(
                divine_providers::monochrome::MonochromeSessionStore::open(
                    data_dir.join("monochrome-session.json"),
                ),
            ));

            app.manage(commands::AudioPlayerState {
                player: Arc::new(Mutex::new(divine_audio::player::Player::new())),
            });

            app.manage(stream_proxy::StreamProxy::start());
            app.manage(scrobble_cmds::ScrobbleState {
                outbox: Arc::new(divine_core::scrobble::ScrobbleOutbox::open(
                    data_dir.join("scrobble-outbox.json"),
                )),
            });
            updater::start_background_checks(app.handle().clone());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_settings,
            commands::set_setting,
            commands::reset_settings,
            commands::get_auth_status,
            commands::complete_google_login,
            commands::complete_spotify_login,
            commands::complete_apple_music_login,
            provider_login::list_signin_browsers,
            provider_login::open_provider_login,
            provider_login::poll_provider_login,
            commands::logout,
            commands::play_track,
            commands::prefetch_track_stream,
            commands::pause_track,
            commands::resume_track,
            commands::stop_track,
            commands::get_playback_state,
            commands::proxy_image_url,
            commands::set_volume,
            commands::seek,
            commands::fetch_lyrics,
            commands::fetch_lyrics_provider,
            commands::fetch_lyrics_options,
            commands::get_monochrome_session_status,
            commands::exchange_monochrome_token,
            commands::clear_monochrome_session,
            commands::search_tracks,
            commands::get_library,
            commands::get_playlists,
            commands::browse,
            commands::get_playlist_tracks,
            commands::import_playlist,
            commands::update_playlist_details,
            commands::delete_playlist,
            commands::get_artists,
            commands::search_monochrome_catalog,
            commands::search_artists,
            commands::get_artist_details,
            commands::get_album_details,
            commands::remove_track_from_playlist,
            commands::add_tracks_to_playlist,
            playlist_tools::create_playlist,
            playlist_tools::pick_local_audio_files,
            playlist_tools::pick_audio_folder,
            playlist_tools::pick_playlist_file,
            playlist_tools::import_m3u_playlist,
            playlist_tools::add_local_files,
            playlist_tools::import_m3u_into_playlist,
            playlist_tools::clone_playlist,
            playlist_tools::merge_playlists,
            playlist_tools::set_playlist_track_order,
            playlist_tools::shuffle_playlist,
            commands::get_albums,
            commands::get_recent_tracks,
            commands::get_liked_tracks,
            commands::set_liked,
            commands::sync_providers,
            commands::get_sync_state,
            commands::get_storage_info,
            commands::clear_cache,
            commands::clear_downloads,
            commands::reset_app_data,
            downloads::get_downloads,
            downloads::queue_downloads,
            downloads::pause_download,
            downloads::resume_download,
            downloads::pause_all_downloads,
            downloads::resume_all_downloads,
            downloads::stop_all_downloads,
            downloads::cancel_download,
            downloads::remove_download,
            downloads::export_downloads,
            downloads::list_export_files,
            downloads::open_folder,
            profile::get_listening_stats,
            profile::get_day_plays,
            profile::record_listen,
            profile::update_listen,
            profile::get_playlist_tracks_page,
            profile::get_radio_tracks,
            profile::get_radio_continuation,
            logging::get_native_logs,
            logging::clear_native_logs,
            updater::check_for_update,
            updater::download_update,
            updater::apply_update,
            audio_cmds::get_output_devices,
            audio_cmds::get_audio_pipeline,
            audio_cmds::negotiate_audio_output,
            audio_cmds::probe_dsd_file,
            backup::export_backup,
            backup::import_backup,
            backup::export_settings_only,
            backup::import_settings_only,
            lyrics_cmds::get_lyrics_providers,
            lyrics_cmds::fetch_lyrics_configured,
            scrobble_cmds::get_scrobble_outbox,
            scrobble_cmds::clear_scrobble_outbox,
            scrobble_cmds::scrobble_now_playing,
            scrobble_cmds::scrobble_track,
            scrobble_cmds::flush_scrobble_outbox,
            integration_cmds::get_source_registry,
            integration_cmds::get_effective_proxy,
            integration_cmds::validate_addon,
            integration_cmds::build_discord_presence,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
