use divine_providers::youtube_music::YouTubeMusic;

#[test]
fn youtube_music_playlist_id_guards_reject_empty_ids_without_network() {
    let client = YouTubeMusic::anonymous();
    for id in [
        "youtube:VL",
        "VL",
        "youtube:",
        "  ",
        "",
        "youtube:VL   ",
        "youtube:  ",
    ] {
        let err = client
            .youtube_playlist_first_page(id)
            .err()
            .expect("empty playlist id must be rejected");
        assert_eq!(err.to_string(), "missing YouTube playlist id");

        let err = client
            .youtube_playlist_bundle(id)
            .err()
            .expect("empty playlist bundle id must be rejected");
        assert_eq!(err.to_string(), "missing YouTube playlist id");
    }
}

#[test]
fn youtube_music_video_id_guards_reject_empty_ids_without_network() {
    let client = YouTubeMusic::anonymous();
    for id in [
        "youtube:video:",
        "video:",
        "youtube:",
        "",
        "  ",
        "youtube:video:   ",
        "youtube:  ",
    ] {
        let err = client
            .youtube_video_playlist(id)
            .err()
            .expect("empty video id must be rejected");
        assert_eq!(err.to_string(), "missing YouTube video id");
    }
}

#[test]
fn youtube_music_empty_continuation_returns_empty_page() {
    let client = YouTubeMusic::anonymous();
    for token in ["", "   ", "\t\n"] {
        let (tracks, next) = client
            .youtube_playlist_more(token)
            .expect("empty continuation must be a no-op");
        assert_eq!(tracks.len(), 0);
        assert_eq!(next, None);
    }
}
