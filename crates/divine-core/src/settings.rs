//! Settings management with JSON persistence.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;

pub const BACKUP_FORMAT: &str = "divine-backup";
pub const BACKUP_VERSION: u32 = 1;

pub const SECRET_KEYS: &[&str] = &[
    "spotify_access_token",
    "spotify_refresh_token",
    "youtube_music_cookies",
    "lastfm_session_key",
    "lastfm_api_key",
    "lastfm_api_secret",
    "listenbrainz_token",
    "resonance_api_key",
    "discord_token",
    "proxy_password",
    "webdav_password",
    "smb_password",
];

pub const LYRICS_SOURCE_ORDER: &[&str] = &[
    "youtube_music",
    "betterlyrics",
    "youlyplus",
    "simpmusic",
    "lrclib",
    "lrc_red",
    "bini_lyrics",
    "unison",
    "zing",
    "netease",
    "qqmusic",
    "kugou",
    "megalobiz",
    "lyricsovh",
];

const COLOR_PALETTES: &[&str] = &[
    "divine",
    "soft-pink",
    "soft-lavender",
    "soft-mint",
    "soft-peach",
    "soft-sky",
    "rose",
    "coral",
    "red",
    "crimson",
    "rust",
    "orange",
    "amber",
    "gold",
    "yellow",
    "lemon",
    "lime",
    "green",
    "emerald",
    "forest",
    "sage",
    "olive",
    "mint",
    "teal",
    "turquoise",
    "cyan",
    "ice",
    "sky",
    "azure",
    "blue",
    "ocean",
    "indigo",
    "periwinkle",
    "violet",
    "purple",
    "orchid",
    "magenta",
    "fuchsia",
    "plum",
    "peach",
    "apricot",
    "rose-gold",
    "sand",
    "latte",
    "cocoa",
    "tan",
    "slate",
    "graphite",
    "steel",
];

const EQ_PRESETS: &[&str] = &[
    "flat",
    "acoustic",
    "bass_boost",
    "bass_cut",
    "vocal",
    "treble_boost",
    "treble_cut",
    "loudness",
    "spoken_word",
    "electronic",
    "rock",
    "hip_hop",
    "jazz",
    "classical",
    "small_speakers",
    "late_night",
    "custom",
];

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct AddonSource {
    pub id: String,
    pub label: String,
    pub base_url: String,
    pub enabled: bool,
    pub allow_downloads: bool,
    pub check_valid_lossless: bool,
    pub quality: String,
    pub proxy_mode: String,
    pub proxy_url: String,
    pub auth_token: String,
}

impl Default for AddonSource {
    fn default() -> Self {
        Self {
            id: String::new(),
            label: String::new(),
            base_url: String::new(),
            enabled: true,
            allow_downloads: false,
            check_valid_lossless: false,
            quality: "lossless".to_string(),
            proxy_mode: "inherit".to_string(),
            proxy_url: String::new(),
            auth_token: String::new(),
        }
    }
}

fn default_eq_gains() -> Vec<f64> {
    vec![0.0; 10]
}

fn default_lyrics_sources() -> Vec<String> {
    LYRICS_SOURCE_ORDER.iter().map(|id| id.to_string()).collect()
}

fn default_lyrics_order() -> Vec<String> {
    LYRICS_SOURCE_ORDER.iter().map(|id| id.to_string()).collect()
}

fn normalize_key(key: &str) -> String {
    key.chars()
        .filter(|c| *c != '_' && *c != '-' && *c != ' ')
        .flat_map(|c| c.to_lowercase())
        .collect()
}

fn pick_enum(value: &mut String, allowed: &[&str], fallback: &str) {
    if !allowed.iter().any(|a| *a == value.as_str()) {
        *value = fallback.to_string();
    }
}

/// Application settings.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct Settings {
    // appearance / existing
    pub theme: String,
    pub bg_blur: String,
    pub reduced_motion: bool,
    pub show_lyrics: bool,
    pub show_mini_player: bool,
    pub compact_mode: bool,
    pub onboarding_done: bool,

    // services / auth
    pub spotify_client_id: Option<String>,
    pub spotify_access_token: Option<String>,
    pub spotify_refresh_token: Option<String>,
    pub youtube_music_cookies: Option<String>,
    pub last_sync: Option<String>,
    pub auto_sync: bool,
    pub import_playlists: bool,

    // playback existing
    pub crossfade: f64,
    pub gapless: bool,
    pub normalize_volume: bool,
    pub default_volume: f64,

    // downloads existing
    pub download_quality: String,
    pub auto_download: bool,
    pub offline_display: String,

    // audio output
    pub bit_perfect_mode: String,
    pub prefer_usb_dac: bool,
    pub output_pcm_mode: String,
    pub dac_volume: f64,
    pub usb_allow_fixed_volume: bool,
    pub convert_for_limited_dac: bool,
    pub sample_rate_policy: String,
    pub dsd_enabled: bool,
    pub output_device: String,

    // playback extensions
    pub loudness_off_on_speaker: bool,
    pub automix_enabled: bool,
    pub automix_art_transition: bool,
    pub automix_mini_art_transition: bool,
    pub automix_performance: String,
    pub loop_mix_transitions: bool,
    pub mix_popup: bool,
    pub karaoke_feature: bool,
    pub karaoke_enabled: bool,
    pub karaoke_vocals: f64,
    pub karaoke_drums: f64,
    pub karaoke_bass: f64,
    pub karaoke_other: f64,
    pub spatial_audio: bool,
    pub spatial_width: f64,
    pub fx8d: bool,
    pub skip_silence: bool,
    pub playback_speed: f64,
    pub sleep_timer_fade: bool,
    pub sleep_timer_fade_seconds: f64,
    pub best_part_button: bool,
    pub version_alignment: bool,
    pub autoplay_similar: bool,
    pub dont_repeat_suggestions: bool,
    pub auto_play_on_bluetooth: bool,
    pub queue_history: bool,
    pub swipe_to_play_next: bool,
    pub haptic_feedback: bool,
    pub stats_for_nerds: bool,
    pub show_total_duration: bool,

    // equalizer
    pub eq_enabled: bool,
    pub eq_mode: String,
    pub eq_gains: Vec<f64>,
    pub eq_preset: String,
    pub tone_pad_x: f64,
    pub tone_pad_y: f64,
    pub tone_pad_bandwidth: String,
    pub balance: f64,

    // lyrics
    pub synced_lyrics: bool,
    pub lyrics_sources: Vec<String>,
    pub lyrics_source_order: Vec<String>,
    pub prioritize_syllable_sync: bool,
    pub lyrics_offset_ms: i64,
    pub lyrics_offsets: HashMap<String, i64>,
    pub lyrics_translation_language: String,
    pub lyrics_blur: bool,
    pub hide_lyrics_preview: bool,
    pub lyrics_share_logo: bool,
    pub background_vocals: bool,
    pub embedded_lyrics: bool,
    pub lyrics_word_by_word: bool,

    // sources & network
    pub stream_quality_wifi: String,
    pub stream_quality_cellular: String,
    pub monochrome_streaming: bool,
    pub youtube_premium_audio: bool,
    pub dolby_atmos: bool,
    pub direct_source_stream: bool,
    pub prefer_music_only: bool,
    pub addon_sources: Vec<AddonSource>,
    pub jiosaavn_enabled: bool,
    pub youtube_music_enabled: bool,
    pub custom_module_url: String,
    pub proxy_enabled: bool,
    pub proxy_protocol: String,
    pub proxy_host: String,
    pub proxy_port: u16,
    pub proxy_username: String,
    pub proxy_password: String,
    pub webdav_url: String,
    pub webdav_username: String,
    pub webdav_password: String,
    pub smb_host: String,
    pub smb_share: String,
    pub smb_path: String,
    pub smb_username: String,
    pub smb_password: String,
    pub stream_upgrade_length_slack_sec: f64,

    // downloads
    pub download_wifi_only: bool,
    pub export_downloads: bool,
    pub sync_downloaded_playlists: bool,
    pub download_liked_songs: bool,
    pub tag_downloads: bool,
    pub download_sort: String,
    pub download_view: String,

    // appearance extensions
    pub theme_mode: String,
    pub color_palette: String,
    pub app_font: String,
    pub player_theme: String,
    pub material_dark: bool,
    pub material_accent: String,
    pub pop_theme: String,
    pub pop_follow_system: bool,
    pub pop_line: String,
    pub pop_shadow: String,
    pub pop_shadow_color: String,
    pub pop_pattern: String,
    pub dock_mode: String,
    pub dock_merged: bool,
    pub restore_last_player_screen: bool,
    pub last_player_screen: String,
    pub reduce_dynamic_blur: bool,
    pub disable_blend_effects: bool,
    pub liquid_glass: bool,
    pub glass_performance: bool,
    pub glass_low_quality: bool,
    pub glass_quick: bool,
    pub progressive_blur: bool,
    pub full_bleed_artwork: bool,
    pub portrait_cover_art: bool,
    pub full_bleed_detail_artwork: bool,
    pub animated_canvas: bool,
    pub disable_artist_video: bool,
    pub canvas_over_cellular: bool,
    pub disable_spotify_canvas: bool,
    pub spotify_canvas_auto_hide: bool,
    pub prioritize_spotify_canvas: bool,
    pub artist_signature_enabled: bool,
    pub artist_signature_url: String,
    pub app_icon: String,
    pub app_language: String,
    pub hide_volume_bar: bool,
    pub hide_player_handle: bool,
    pub hide_status_bar_in_player: bool,
    pub hide_song_status: bool,
    pub keep_screen_on: bool,
    pub show_listen_together_button: bool,

    // home / library / local music
    pub home_show_recents: bool,
    pub home_hide_videos: bool,
    pub home_hide_top_picks: bool,
    pub home_speed_dial: bool,
    pub home_hide_chips: bool,
    pub home_hide_moods: bool,
    pub home_square_video_thumbnails: bool,
    pub local_music_folder: String,
    pub local_use_all_folders: bool,
    pub local_filter_non_music: bool,
    pub local_sort: String,
    pub local_view: String,
    pub library_sort: String,
    pub page_sorts: HashMap<String, String>,
    pub show_cache_folder: bool,
    pub search_history: Vec<String>,

    // accounts / scrobbling / integrations
    pub lastfm_enabled: bool,
    pub lastfm_username: String,
    pub lastfm_session_key: String,
    pub lastfm_api_key: String,
    pub lastfm_api_secret: String,
    pub lastfm_endpoint: String,
    pub lastfm_scrobble_enabled: bool,
    pub lastfm_now_playing: bool,
    pub lastfm_primary_artist_only: bool,
    pub scrobble_min_duration_sec: f64,
    pub scrobble_delay_percent: f64,
    pub scrobble_delay_seconds: f64,
    pub listenbrainz_enabled: bool,
    pub listenbrainz_token: String,
    pub listenbrainz_primary_artist_only: bool,
    pub resonance_enabled: bool,
    pub resonance_server: String,
    pub resonance_username: String,
    pub resonance_api_key: String,
    pub resonance_primary_artist_only: bool,
    pub resonance_threshold_percent: f64,
    pub discord_rpc_enabled: bool,
    pub discord_token: String,
    pub discord_username: String,
    pub discord_use_details: bool,
    pub discord_show_audio_quality: bool,
    pub discord_advanced: bool,
    pub discord_status: String,
    pub discord_activity_type: String,
    pub discord_activity_name: String,
    pub discord_button1_text: String,
    pub discord_button1_visible: bool,
    pub discord_button2_text: String,
    pub discord_button2_visible: bool,
    pub discord_info_dismissed: bool,
    pub listen_together_custom_server: String,
    pub listen_together_use_custom: bool,
    pub replay_genres: bool,

    // backup / cache / performance
    pub backup_frequency: String,
    pub backup_over_cellular: bool,
    pub drive_account: String,
    pub drive_device_id: String,
    pub drive_last_sync: String,
    pub drive_last_error: String,
    pub audio_cache_limit_bytes: u64,
    pub cache_unlimited: bool,
    pub high_performance_mode: bool,
    pub performance_refresh_rate: f64,
    pub stop_on_close: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            theme: "dot".to_string(),
            bg_blur: "medium".to_string(),
            reduced_motion: false,
            show_lyrics: true,
            show_mini_player: true,
            compact_mode: false,
            onboarding_done: false,
            spotify_client_id: None,
            spotify_access_token: None,
            spotify_refresh_token: None,
            youtube_music_cookies: None,
            last_sync: None,
            auto_sync: true,
            import_playlists: true,
            crossfade: 0.0,
            gapless: true,
            normalize_volume: false,
            default_volume: 80.0,
            download_quality: "High (320kbps)".to_string(),
            auto_download: false,
            offline_display: "badges".to_string(),

            bit_perfect_mode: "off".to_string(),
            prefer_usb_dac: false,
            output_pcm_mode: "float_32".to_string(),
            dac_volume: 100.0,
            usb_allow_fixed_volume: false,
            convert_for_limited_dac: false,
            sample_rate_policy: "native".to_string(),
            dsd_enabled: true,
            output_device: String::new(),

            loudness_off_on_speaker: false,
            automix_enabled: false,
            automix_art_transition: true,
            automix_mini_art_transition: true,
            automix_performance: "balanced".to_string(),
            loop_mix_transitions: false,
            mix_popup: false,
            karaoke_feature: false,
            karaoke_enabled: false,
            karaoke_vocals: 1.0,
            karaoke_drums: 1.0,
            karaoke_bass: 1.0,
            karaoke_other: 1.0,
            spatial_audio: false,
            spatial_width: 0.35,
            fx8d: false,
            skip_silence: false,
            playback_speed: 1.0,
            sleep_timer_fade: false,
            sleep_timer_fade_seconds: 5.0,
            best_part_button: true,
            version_alignment: true,
            autoplay_similar: true,
            dont_repeat_suggestions: false,
            auto_play_on_bluetooth: false,
            queue_history: true,
            swipe_to_play_next: false,
            haptic_feedback: true,
            stats_for_nerds: false,
            show_total_duration: true,

            eq_enabled: true,
            eq_mode: "manual".to_string(),
            eq_gains: default_eq_gains(),
            eq_preset: "flat".to_string(),
            tone_pad_x: 0.0,
            tone_pad_y: 0.0,
            tone_pad_bandwidth: "broad".to_string(),
            balance: 0.0,

            synced_lyrics: true,
            lyrics_sources: default_lyrics_sources(),
            lyrics_source_order: default_lyrics_order(),
            prioritize_syllable_sync: true,
            lyrics_offset_ms: 0,
            lyrics_offsets: HashMap::new(),
            lyrics_translation_language: String::new(),
            lyrics_blur: true,
            hide_lyrics_preview: false,
            lyrics_share_logo: true,
            background_vocals: true,
            embedded_lyrics: true,
            lyrics_word_by_word: true,

            stream_quality_wifi: "lossless".to_string(),
            stream_quality_cellular: "lossless".to_string(),
            monochrome_streaming: true,
            youtube_premium_audio: false,
            dolby_atmos: false,
            direct_source_stream: true,
            prefer_music_only: false,
            addon_sources: Vec::new(),
            jiosaavn_enabled: false,
            youtube_music_enabled: true,
            custom_module_url: String::new(),
            proxy_enabled: false,
            proxy_protocol: "http".to_string(),
            proxy_host: String::new(),
            proxy_port: 0,
            proxy_username: String::new(),
            proxy_password: String::new(),
            webdav_url: String::new(),
            webdav_username: String::new(),
            webdav_password: String::new(),
            smb_host: String::new(),
            smb_share: String::new(),
            smb_path: String::new(),
            smb_username: String::new(),
            smb_password: String::new(),
            stream_upgrade_length_slack_sec: 5.0,

            download_wifi_only: true,
            export_downloads: false,
            sync_downloaded_playlists: false,
            download_liked_songs: false,
            tag_downloads: true,
            download_sort: "title_asc".to_string(),
            download_view: "list".to_string(),

            theme_mode: "system".to_string(),
            color_palette: "divine".to_string(),
            app_font: "default".to_string(),
            player_theme: "default".to_string(),
            material_dark: false,
            material_accent: "green".to_string(),
            pop_theme: "paper".to_string(),
            pop_follow_system: false,
            pop_line: "bold".to_string(),
            pop_shadow: "short".to_string(),
            pop_shadow_color: "ink".to_string(),
            pop_pattern: "plain".to_string(),
            dock_mode: "divine".to_string(),
            dock_merged: false,
            restore_last_player_screen: true,
            last_player_screen: "main".to_string(),
            reduce_dynamic_blur: false,
            disable_blend_effects: false,
            liquid_glass: false,
            glass_performance: false,
            glass_low_quality: false,
            glass_quick: false,
            progressive_blur: false,
            full_bleed_artwork: false,
            portrait_cover_art: false,
            full_bleed_detail_artwork: false,
            animated_canvas: true,
            disable_artist_video: false,
            canvas_over_cellular: false,
            disable_spotify_canvas: false,
            spotify_canvas_auto_hide: true,
            prioritize_spotify_canvas: false,
            artist_signature_enabled: false,
            artist_signature_url: String::new(),
            app_icon: "default".to_string(),
            app_language: String::new(),
            hide_volume_bar: false,
            hide_player_handle: false,
            hide_status_bar_in_player: false,
            hide_song_status: false,
            keep_screen_on: false,
            show_listen_together_button: true,

            home_show_recents: true,
            home_hide_videos: false,
            home_hide_top_picks: false,
            home_speed_dial: false,
            home_hide_chips: false,
            home_hide_moods: false,
            home_square_video_thumbnails: false,
            local_music_folder: String::new(),
            local_use_all_folders: false,
            local_filter_non_music: true,
            local_sort: "title_asc".to_string(),
            local_view: "list".to_string(),
            library_sort: "compact".to_string(),
            page_sorts: HashMap::new(),
            show_cache_folder: false,
            search_history: Vec::new(),

            lastfm_enabled: false,
            lastfm_username: String::new(),
            lastfm_session_key: String::new(),
            lastfm_api_key: String::new(),
            lastfm_api_secret: String::new(),
            lastfm_endpoint: "https://ws.audioscrobbler.com/2.0/".to_string(),
            lastfm_scrobble_enabled: true,
            lastfm_now_playing: true,
            lastfm_primary_artist_only: false,
            scrobble_min_duration_sec: 30.0,
            scrobble_delay_percent: 0.5,
            scrobble_delay_seconds: 180.0,
            listenbrainz_enabled: false,
            listenbrainz_token: String::new(),
            listenbrainz_primary_artist_only: false,
            resonance_enabled: false,
            resonance_server: String::new(),
            resonance_username: String::new(),
            resonance_api_key: String::new(),
            resonance_primary_artist_only: false,
            resonance_threshold_percent: 45.0,
            discord_rpc_enabled: false,
            discord_token: String::new(),
            discord_username: String::new(),
            discord_use_details: false,
            discord_show_audio_quality: true,
            discord_advanced: false,
            discord_status: "online".to_string(),
            discord_activity_type: "listening".to_string(),
            discord_activity_name: String::new(),
            discord_button1_text: String::new(),
            discord_button1_visible: false,
            discord_button2_text: String::new(),
            discord_button2_visible: false,
            discord_info_dismissed: false,
            listen_together_custom_server: String::new(),
            listen_together_use_custom: false,
            replay_genres: true,

            backup_frequency: "off".to_string(),
            backup_over_cellular: false,
            drive_account: String::new(),
            drive_device_id: String::new(),
            drive_last_sync: String::new(),
            drive_last_error: String::new(),
            audio_cache_limit_bytes: 2 * 1024 * 1024 * 1024,
            cache_unlimited: false,
            high_performance_mode: false,
            performance_refresh_rate: 0.0,
            stop_on_close: true,
        }
    }
}

impl Settings {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn is_spotify_authenticated(&self) -> bool {
        self.spotify_access_token.is_some()
    }

    pub fn is_youtube_music_authenticated(&self) -> bool {
        self.youtube_music_cookies.is_some()
    }

    pub fn sanitize(&mut self) {
        self.crossfade = clamp(self.crossfade, 0.0, 12.0);
        self.default_volume = clamp(self.default_volume, 0.0, 100.0);
        pick_enum(&mut self.offline_display, &["badges", "subtle", "hidden"], "badges");

        pick_enum(&mut self.bit_perfect_mode, &["off", "usb_direct", "dap_exclusive", "usb_android"], "off");
        pick_enum(&mut self.output_pcm_mode, &["pcm_16", "float_32"], "float_32");
        pick_enum(&mut self.sample_rate_policy, &["native", "device"], "native");
        self.dac_volume = clamp(self.dac_volume, 0.0, 100.0);

        pick_enum(&mut self.automix_performance, &["efficient", "balanced", "performance"], "balanced");
        for stem in [
            &mut self.karaoke_vocals,
            &mut self.karaoke_drums,
            &mut self.karaoke_bass,
            &mut self.karaoke_other,
        ] {
            *stem = clamp(*stem, 0.0, 1.0);
        }
        self.spatial_width = clamp(self.spatial_width, 0.0, 1.0);
        self.playback_speed = clamp(self.playback_speed, 0.25, 4.0);
        self.sleep_timer_fade_seconds = clamp(self.sleep_timer_fade_seconds, 0.5, 30.0);

        if self.eq_gains.len() != 10 {
            self.eq_gains = default_eq_gains();
        }
        for gain in &mut self.eq_gains {
            *gain = clamp(*gain, -12.0, 12.0);
        }
        pick_enum(&mut self.eq_mode, &["dynamic", "manual"], "manual");
        pick_enum(&mut self.eq_preset, EQ_PRESETS, "flat");
        self.tone_pad_x = clamp(self.tone_pad_x, -5.0, 5.0);
        self.tone_pad_y = clamp(self.tone_pad_y, -5.0, 5.0);
        pick_enum(&mut self.tone_pad_bandwidth, &["broad", "focused"], "broad");
        self.balance = clamp(self.balance, -1.0, 1.0);

        let valid_lyrics: Vec<&str> = LYRICS_SOURCE_ORDER.to_vec();
        self.lyrics_sources.retain(|s| valid_lyrics.contains(&s.as_str()));
        let mut seen = Vec::new();
        self.lyrics_sources.retain(|s| {
            if seen.contains(s) {
                false
            } else {
                seen.push(s.clone());
                true
            }
        });
        let mut order = Vec::new();
        for id in &self.lyrics_source_order {
            if valid_lyrics.contains(&id.as_str()) && !order.contains(id) {
                order.push(id.clone());
            }
        }
        for id in &valid_lyrics {
            if !order.iter().any(|o| o == id) {
                order.push((*id).to_string());
            }
        }
        self.lyrics_source_order = order;
        self.lyrics_offset_ms = self.lyrics_offset_ms.clamp(-30_000, 30_000);
        for offset in self.lyrics_offsets.values_mut() {
            *offset = (*offset).clamp(-30_000, 30_000);
        }

        pick_enum(&mut self.stream_quality_wifi, &["low", "medium", "high", "lossless"], "lossless");
        pick_enum(&mut self.stream_quality_cellular, &["low", "medium", "high", "lossless"], "lossless");
        pick_enum(&mut self.proxy_protocol, &["http", "https", "socks5"], "http");
        for addon in &mut self.addon_sources {
            pick_enum(&mut addon.proxy_mode, &["inherit", "direct", "custom"], "inherit");
            pick_enum(&mut addon.quality, &["low", "medium", "high", "lossless"], "lossless");
        }
        self.stream_upgrade_length_slack_sec = clamp(self.stream_upgrade_length_slack_sec, 0.0, 30.0);

        pick_enum(&mut self.download_sort, &["title_asc", "title_desc", "date_added", "date_modified"], "title_asc");
        pick_enum(&mut self.download_view, &["list", "grid"], "list");

        pick_enum(&mut self.theme, &["dot", "material", "pop", "fluid"], "dot");
        pick_enum(&mut self.theme_mode, &["system", "light", "dark"], "system");
        pick_enum(&mut self.color_palette, COLOR_PALETTES, "divine");
        pick_enum(&mut self.app_font, &["default", "legacy"], "default");
        self.player_theme = "default".to_string();
        pick_enum(
            &mut self.material_accent,
            &["green", "blue", "purple", "pink", "red", "orange", "yellow", "teal", "mono"],
            "green",
        );
        pick_enum(
            &mut self.pop_theme,
            &["paper", "lilac", "lemon", "bubblegum", "sky", "mint", "night", "grape"],
            "paper",
        );
        pick_enum(&mut self.pop_line, &["thin", "bold", "chunky"], "bold");
        pick_enum(&mut self.pop_shadow, &["none", "short", "long"], "short");
        pick_enum(&mut self.pop_shadow_color, &["ink", "accent"], "ink");
        pick_enum(&mut self.pop_pattern, &["plain", "dots", "grid"], "plain");
        if self.dock_mode == "zyx" {
            self.dock_mode = "divine".to_string();
        }
        if self.dock_mode == "bitchord" {
            self.dock_mode = "liquid_glass".to_string();
        }
        pick_enum(&mut self.dock_mode, &["apple", "liquid_glass", "divine", "bar"], "divine");
        if self.dock_mode != "bar" {
            self.dock_merged = false;
        }
        pick_enum(&mut self.last_player_screen, &["main", "lyrics", "queue"], "main");

        pick_enum(&mut self.local_sort, &["title_asc", "title_desc", "date_added", "date_modified"], "title_asc");
        pick_enum(&mut self.local_view, &["list", "grid"], "list");
        pick_enum(&mut self.library_sort, &["compact", "tracks"], "compact");
        self.search_history.truncate(30);

        self.scrobble_min_duration_sec = clamp(self.scrobble_min_duration_sec, 0.0, 3600.0);
        self.scrobble_delay_percent = clamp(self.scrobble_delay_percent, 0.0, 1.0);
        self.scrobble_delay_seconds = clamp(self.scrobble_delay_seconds, 0.0, 7200.0);
        self.resonance_threshold_percent = clamp(self.resonance_threshold_percent, 0.0, 100.0);
        if self.lastfm_endpoint.trim().is_empty() {
            self.lastfm_endpoint = "https://ws.audioscrobbler.com/2.0/".to_string();
        }
        pick_enum(&mut self.discord_status, &["online", "idle", "dnd", "invisible"], "online");
        pick_enum(&mut self.discord_activity_type, &["listening", "playing", "watching", "competing"], "listening");

        pick_enum(&mut self.backup_frequency, &["off", "daily", "weekly", "monthly"], "off");
        if self.audio_cache_limit_bytes < 16 * 1024 * 1024 {
            self.audio_cache_limit_bytes = 2 * 1024 * 1024 * 1024;
        }
        self.performance_refresh_rate = clamp(self.performance_refresh_rate, 0.0, 240.0);
    }

    pub fn load(path: &std::path::Path) -> Self {
        let mut settings = crate::auth::load_json::<Settings>(path);
        settings.sanitize();
        settings
    }

    pub fn save(&self, path: &std::path::Path) -> std::io::Result<()> {
        crate::auth::save_json(path, self)
    }

    /// Apply a key/value pair. Accepts both camelCase (frontend) and snake_case.
    pub fn set(&mut self, key: &str, value: &Value) -> bool {
        let Ok(Value::Object(mut map)) = serde_json::to_value(&*self) else {
            return false;
        };
        let wanted = normalize_key(key);
        let Some(field) = map.keys().find(|k| normalize_key(k) == wanted).cloned() else {
            return false;
        };
        map.insert(field, value.clone());
        match serde_json::from_value::<Settings>(Value::Object(map)) {
            Ok(mut next) => {
                next.sanitize();
                // Widening above zero implies spatial processing is on; keep the
                // enable flag in the same persisted snapshot so the pair cannot
                // land as width-without-spatial on reload.
                if wanted == normalize_key("spatial_width") && next.spatial_width > 0.0 {
                    next.spatial_audio = true;
                }
                *self = next;
                true
            }
            Err(_) => false,
        }
    }

    pub fn export_settings(&self) -> Value {
        let mut value = serde_json::to_value(self).unwrap_or(Value::Null);
        if let Some(obj) = value.as_object_mut() {
            for key in SECRET_KEYS {
                obj.remove(*key);
            }
            if let Some(addons) = obj.get_mut("addon_sources").and_then(|v| v.as_array_mut()) {
                for addon in addons {
                    if let Some(entry) = addon.as_object_mut() {
                        entry.insert("auth_token".to_string(), Value::String(String::new()));
                    }
                }
            }
        }
        value
    }

    pub fn import_settings(&mut self, incoming: &Value) -> Result<(), String> {
        let Some(incoming_map) = incoming.as_object() else {
            return Err("settings backup must be an object".to_string());
        };
        let Ok(Value::Object(mut candidate)) = serde_json::to_value(&*self) else {
            return Err("could not serialize current settings".to_string());
        };
        let mut applied = 0usize;
        for (key, value) in incoming_map {
            if SECRET_KEYS.contains(&key.as_str()) {
                continue;
            }
            let normalized = normalize_key(key);
            if let Some(field) = candidate.keys().find(|k| normalize_key(k) == normalized).cloned() {
                candidate.insert(field, value.clone());
                applied += 1;
            }
        }
        if applied == 0 {
            return Err("no recognized settings in backup".to_string());
        }
        let mut next: Settings = serde_json::from_value(Value::Object(candidate))
            .map_err(|e| format!("invalid settings backup: {e}"))?;
        next.sanitize();
        let existing_tokens: HashMap<String, String> = self
            .addon_sources
            .iter()
            .filter(|a| !a.auth_token.is_empty())
            .map(|a| (a.id.clone(), a.auth_token.clone()))
            .collect();
        for addon in &mut next.addon_sources {
            if addon.auth_token.is_empty() {
                if let Some(token) = existing_tokens.get(&addon.id) {
                    addon.auth_token = token.clone();
                }
            }
        }
        *self = next;
        Ok(())
    }
}

fn clamp(value: f64, min: f64, max: f64) -> f64 {
    if !value.is_finite() {
        return min;
    }
    value.clamp(min, max)
}

pub struct SettingsState {
    inner: Mutex<Settings>,
    path: PathBuf,
}

impl SettingsState {
    pub fn open(path: PathBuf) -> Self {
        let settings = Settings::load(&path);
        Self {
            inner: Mutex::new(settings),
            path,
        }
    }

    pub fn get(&self) -> Settings {
        self.inner.lock().map(|g| g.clone()).unwrap_or_default()
    }

    pub fn set(&self, key: &str, value: &serde_json::Value) -> Result<Settings, String> {
        let next = {
            let mut guard = self.inner.lock().map_err(|e| e.to_string())?;
            if !guard.set(key, value) {
                return Err(format!("unknown setting: {key}"));
            }
            guard.clone()
        };
        next.save(&self.path).map_err(|e| e.to_string())?;
        Ok(next)
    }

    pub fn reset(&self) -> Result<Settings, String> {
        let next = Settings::new();
        next.save(&self.path).map_err(|e| e.to_string())?;
        let mut guard = self.inner.lock().map_err(|e| e.to_string())?;
        *guard = next.clone();
        Ok(next)
    }

    pub fn export(&self) -> Settings {
        self.get()
    }

    pub fn import_into(&self, incoming: &Value) -> Result<Settings, String> {
        let next = {
            let mut guard = self.inner.lock().map_err(|e| e.to_string())?;
            guard.import_settings(incoming)?;
            guard.clone()
        };
        next.save(&self.path).map_err(|e| e.to_string())?;
        self.inner
            .lock()
            .map_err(|e| e.to_string())
            .map(|mut g| {
                *g = next.clone();
                next
            })
    }
}

/// Serialized settings as key-value map for Tauri Store.
pub fn settings_to_map(settings: &Settings) -> HashMap<String, Value> {
    serde_json::to_value(settings)
        .ok()
        .and_then(|v| v.as_object().cloned())
        .map(|obj| obj.into_iter().collect())
        .unwrap_or_default()
}

pub fn settings_from_map(map: &HashMap<String, Value>) -> Settings {
    let mut settings = Settings::new();
    for (key, value) in map {
        settings.set(key, value);
    }
    settings
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalize_volume_defaults_off_for_direct_playback() {
        assert!(!Settings::new().normalize_volume);
        let mut settings = Settings::new();
        settings.sanitize();
        assert!(!settings.normalize_volume);
        assert!(settings.set("normalizeVolume", &serde_json::json!(true)));
        assert!(settings.normalize_volume);
    }

    #[test]
    fn offline_display_accepts_only_known_modes() {
        let mut settings = Settings::new();
        assert_eq!(settings.offline_display, "badges");

        assert!(settings.set("offlineDisplay", &serde_json::json!("subtle")));
        assert_eq!(settings.offline_display, "subtle");

        assert!(settings.set("offline_display", &serde_json::json!("hidden")));
        assert_eq!(settings.offline_display, "hidden");

        assert!(settings.set("offline_display", &serde_json::json!("nonsense")));
        assert_eq!(settings.offline_display, "badges");

        assert!(!settings.set("offline_display", &serde_json::json!(42)));
        assert_eq!(settings.offline_display, "badges");
    }

    #[test]
    fn offline_display_round_trips_through_settings_map() {
        let mut settings = Settings::new();
        settings.set("offline_display", &serde_json::json!("subtle"));
        let map = settings_to_map(&settings);
        assert_eq!(map.get("offline_display"), Some(&serde_json::json!("subtle")));

        let restored = settings_from_map(&map);
        assert_eq!(restored.offline_display, "subtle");
    }

    #[test]
    fn new_settings_round_trip_camel_case_and_clamp() {
        let mut settings = Settings::new();
        assert!(settings.set("bitPerfectMode", &serde_json::json!("dap_exclusive")));
        assert_eq!(settings.bit_perfect_mode, "dap_exclusive");
        assert!(settings.set("bit_perfect_mode", &serde_json::json!("garbage")));
        assert_eq!(settings.bit_perfect_mode, "off");

        assert!(settings.set("eqGains", &serde_json::json!([1, 2, 3, 4, 5, 6, 7, 8, 9, 99])));
        assert_eq!(settings.eq_gains[9], 12.0);
        assert!(settings.set("balance", &serde_json::json!(4.0)));
        assert_eq!(settings.balance, 1.0);
        assert!(settings.set("tonePadX", &serde_json::json!(-9)));
        assert_eq!(settings.tone_pad_x, -5.0);
        assert!(settings.set("scrobbleDelayPercent", &serde_json::json!(0.75)));
        assert_eq!(settings.scrobble_delay_percent, 0.75);
        assert!(settings.set("resonanceThresholdPercent", &serde_json::json!(120)));
        assert_eq!(settings.resonance_threshold_percent, 100.0);
        assert!(settings.set("playbackSpeed", &serde_json::json!(1.5)));
        assert_eq!(settings.playback_speed, 1.5);
        assert!(!settings.set("noSuchSetting", &serde_json::json!(true)));
        assert!(!settings.set("eqGains", &serde_json::json!("not-an-array")));
    }

    #[test]
    fn legacy_settings_file_keeps_existing_values_and_gets_new_defaults() {
        let legacy = serde_json::json!({
            "theme": "dot",
            "crossfade": 4.0,
            "download_quality": "High (320kbps)"
        });
        let mut settings: Settings = serde_json::from_value(legacy).expect("legacy parse");
        settings.sanitize();
        assert_eq!(settings.theme, "dot");
        assert_eq!(settings.crossfade, 4.0);
        assert_eq!(settings.download_quality, "High (320kbps)");
        assert_eq!(settings.bit_perfect_mode, "off");
        assert_eq!(settings.eq_gains.len(), 10);
        assert_eq!(settings.lyrics_sources, default_lyrics_sources());
        assert_eq!(settings.lyrics_sources.len(), LYRICS_SOURCE_ORDER.len());
        assert!(settings.direct_source_stream);
        assert_eq!(settings.stream_quality_wifi, "lossless");
        assert_eq!(settings.audio_cache_limit_bytes, 2 * 1024 * 1024 * 1024);
    }

    #[test]
    fn default_lyrics_sources_enable_all_providers() {
        let settings = Settings::new();
        let expected: Vec<String> = LYRICS_SOURCE_ORDER.iter().map(|id| id.to_string()).collect();
        assert_eq!(settings.lyrics_sources, expected);
        assert_eq!(settings.lyrics_source_order, expected);
        assert_eq!(settings.lyrics_sources.len(), LYRICS_SOURCE_ORDER.len());
        for id in [
            "zing",
            "netease",
            "qqmusic",
            "lyricsovh",
            "simpmusic",
            "betterlyrics",
            "youlyplus",
            "lrc_red",
            "bini_lyrics",
            "unison",
            "megalobiz",
        ] {
            assert!(settings.lyrics_sources.iter().any(|s| s == id));
        }
    }

    #[test]
    fn lyrics_sources_and_order_are_sanitized() {
        let mut settings = Settings::new();
        assert!(settings.set(
            "lyricsSources",
            &serde_json::json!(["lrclib", "bogus", "lrclib", "kugou"])
        ));
        assert_eq!(settings.lyrics_sources, vec!["lrclib", "kugou"]);
        assert_eq!(settings.lyrics_source_order, default_lyrics_order());
        assert_eq!(settings.lyrics_source_order.len(), LYRICS_SOURCE_ORDER.len());
        assert_eq!(settings.lyrics_source_order[0], "youtube_music");

        assert!(settings.set(
            "lyricsSourceOrder",
            &serde_json::json!(["zing", "bogus", "zing", "lrclib"])
        ));
        assert_eq!(
            settings.lyrics_source_order,
            vec![
                "zing",
                "lrclib",
                "youtube_music",
                "betterlyrics",
                "youlyplus",
                "simpmusic",
                "lrc_red",
                "bini_lyrics",
                "unison",
                "netease",
                "qqmusic",
                "kugou",
                "megalobiz",
                "lyricsovh",
            ]
        );
    }

    #[test]
    fn legacy_lyrics_sources_sanitize_to_full_catalog_order() {
        let legacy = serde_json::json!({
            "lyrics_sources": [
                "lrc_red",
                "bini_lyrics",
                "youtube_music",
                "kugou",
                "lrclib",
                "simpmusic",
                "megalobiz"
            ],
            "lyrics_source_order": [
                "lrc_red",
                "youtube_music",
                "kugou",
                "lrclib",
                "simpmusic",
                "megalobiz",
                "genius",
                "unison"
            ]
        });
        let mut settings: Settings = serde_json::from_value(legacy).expect("legacy parse");
        settings.sanitize();
        assert_eq!(
            settings.lyrics_sources,
            vec![
                "lrc_red",
                "bini_lyrics",
                "youtube_music",
                "kugou",
                "lrclib",
                "simpmusic",
                "megalobiz",
            ]
        );
        assert_eq!(
            settings.lyrics_source_order,
            vec![
                "lrc_red",
                "youtube_music",
                "kugou",
                "lrclib",
                "simpmusic",
                "megalobiz",
                "unison",
                "betterlyrics",
                "youlyplus",
                "bini_lyrics",
                "zing",
                "netease",
                "qqmusic",
                "lyricsovh",
            ]
        );
    }

    #[test]
    fn lyrics_sources_and_order_round_trip_through_settings_map() {
        let reversed: Vec<String> = LYRICS_SOURCE_ORDER.iter().rev().map(|id| id.to_string()).collect();
        let mut settings = Settings::new();
        assert!(settings.set("lyricsSources", &serde_json::json!(["lyricsovh", "zing"])));
        assert!(settings.set("lyricsSourceOrder", &serde_json::json!(reversed)));
        let map = settings_to_map(&settings);
        let restored = settings_from_map(&map);
        assert_eq!(restored.lyrics_sources, vec!["lyricsovh", "zing"]);
        assert_eq!(restored.lyrics_source_order, reversed);
    }

    #[test]
    fn backup_export_drops_secrets_and_import_preserves_them() {
        let mut source = Settings::new();
        source.set("lastfmSessionKey", &serde_json::json!("session-secret"));
        source.set("lastfmUsername", &serde_json::json!("listener"));
        source.set("proxyPassword", &serde_json::json!("proxy-secret"));
        source.set("discordToken", &serde_json::json!("discord-secret"));
        source.set(
            "addonSources",
            &serde_json::json!([{
                "id": "addon-1",
                "label": "Home",
                "base_url": "https://example.test",
                "enabled": true,
                "auth_token": "addon-secret"
            }]),
        );

        let exported = source.export_settings();
        let obj = exported.as_object().expect("export object");
        assert!(!obj.contains_key("lastfm_session_key"));
        assert!(!obj.contains_key("proxy_password"));
        assert!(!obj.contains_key("discord_token"));
        assert_eq!(obj["lastfm_username"], serde_json::json!("listener"));
        assert_eq!(obj["addon_sources"][0]["auth_token"], serde_json::json!(""));

        let mut target = Settings::new();
        target.set("lastfmSessionKey", &serde_json::json!("keep-me"));
        target.set("proxyPassword", &serde_json::json!("keep-proxy"));
        target.set(
            "addonSources",
            &serde_json::json!([{
                "id": "addon-1",
                "label": "Old",
                "base_url": "https://old.test",
                "auth_token": "keep-addon"
            }]),
        );

        target.import_settings(&exported).expect("import");
        assert_eq!(target.lastfm_username, "listener");
        assert_eq!(target.lastfm_session_key, "keep-me");
        assert_eq!(target.proxy_password, "keep-proxy");
        assert_eq!(target.addon_sources[0].label, "Home");
        assert_eq!(target.addon_sources[0].auth_token, "keep-addon");
        assert_eq!(source.eq_gains, target.eq_gains);
    }

    #[test]
    fn import_rejects_non_object_and_bad_types() {
        let mut settings = Settings::new();
        assert!(settings.import_settings(&serde_json::json!([1, 2, 3])).is_err());
        assert!(settings.import_settings(&serde_json::json!({"unknown": true})).is_err());
        assert!(settings.import_settings(&serde_json::json!({"crossfade": "loud"})).is_err());
        assert_eq!(settings.crossfade, 0.0);
    }

    #[test]
    fn dock_mode_migrates_legacy_names() {
        let mut settings = Settings::new();
        settings.dock_mode = "zyx".to_string();
        settings.sanitize();
        assert_eq!(settings.dock_mode, "divine");

        let mut settings = Settings::new();
        settings.dock_mode = "bitchord".to_string();
        settings.sanitize();
        assert_eq!(settings.dock_mode, "liquid_glass");
    }

    #[test]
    fn dock_mode_accepts_apple_and_liquid_glass() {
        for mode in ["apple", "liquid_glass", "divine", "bar"] {
            let mut settings = Settings::new();
            settings.dock_mode = mode.to_string();
            settings.sanitize();
            assert_eq!(settings.dock_mode, mode);
        }
        let mut settings = Settings::new();
        settings.dock_mode = "unknown".to_string();
        settings.sanitize();
        assert_eq!(settings.dock_mode, "divine");
        assert_eq!(Settings::new().dock_mode, "divine");
    }

    #[test]
    fn color_palette_accepts_every_frontend_palette() {
        for palette in COLOR_PALETTES {
            let mut settings = Settings::new();
            assert!(
                settings.set("color_palette", &serde_json::json!(palette)),
                "rejected {palette}"
            );
            assert_eq!(settings.color_palette, *palette);
        }
        let mut settings = Settings::new();
        assert!(settings.set("color_palette", &serde_json::json!("not-a-palette")));
        assert_eq!(settings.color_palette, "divine");
    }

    #[test]
    fn monochrome_streaming_setting_round_trips() {
        let mut settings = Settings::new();
        assert!(settings.monochrome_streaming);
        assert!(settings.set("monochromeStreaming", &serde_json::json!(false)));
        assert!(!settings.monochrome_streaming);
        assert!(!settings.set("monochromeStreaming", &serde_json::json!("yes")));
        assert!(!settings.monochrome_streaming);
        let restored = settings_from_map(&settings_to_map(&settings));
        assert!(!restored.monochrome_streaming);
    }

    #[test]
    fn eq_preset_rejects_unknown_values() {
        let mut settings = Settings::new();
        assert!(settings.set("eqPreset", &serde_json::json!("jazz")));
        assert_eq!(settings.eq_preset, "jazz");
        assert!(settings.set("eqPreset", &serde_json::json!("vaporwave")));
        assert_eq!(settings.eq_preset, "flat");
    }
}
