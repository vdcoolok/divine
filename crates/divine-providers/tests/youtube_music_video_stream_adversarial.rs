use divine_providers::youtube_music::{pick_video_format, YouTubeMusic};
use serde_json::{json, Value};

fn muxed_entry(url: &str) -> Value {
    json!({
        "itag": 22,
        "mimeType": "video/mp4; codecs=\"avc1.64001F, mp4a.40.2\"",
        "audioQuality": "AUDIO_QUALITY_MEDIUM",
        "bitrate": 1000,
        "url": url
    })
}

#[test]
fn youtube_music_pick_video_format_handles_hostile_roots_and_shapes() {
    let roots = [
        Value::Null,
        json!(true),
        json!(42),
        json!(-1.5),
        json!("streamingData"),
        json!([]),
        json!({}),
        json!({"streamingData": null}),
        json!({"streamingData": "oops"}),
        json!({"streamingData": []}),
        json!({"streamingData": {}}),
        json!({"streamingData": {"formats": null}}),
        json!({"streamingData": {"formats": "not-an-array"}}),
        json!({"streamingData": {"formats": {"0": muxed_entry("https://rr1---sn-4g5e6nsr.googlevideo.com/a")}}}),
        json!({"streamingData": {"formats": 7}}),
        json!({"streamingData": {"formats": []}}),
        json!({"streamingData": {"formats": [null, 1, "x", true, []]}}),
        json!({"streamingData": {"formats": [{"mimeType": null, "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/a"}]}}),
        json!({"streamingData": {"formats": [{"mimeType": 5, "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/a"}]}}),
        json!({"streamingData": {"formats": [{"mimeType": "video/mp4; codecs=\"avc1\"", "url": null, "audioQuality": "AUDIO_QUALITY_LOW"}]}}),
        json!({"streamingData": {"formats": [{"mimeType": "video/mp4; codecs=\"avc1\"", "url": "", "audioQuality": "AUDIO_QUALITY_LOW"}]}}),
        json!({"streamingData": {"formats": [{"mimeType": "video/mp4; codecs=\"avc1\"", "url": 9, "audioQuality": "AUDIO_QUALITY_LOW"}]}}),
        json!({"streamingData": {"formats": [{"itag": 18, "mimeType": "video/mp4; codecs=\"avc1, mp4a.40.2\"", "audioQuality": "AUDIO_QUALITY_LOW", "signatureCipher": "s=abc&url=https://rr1---sn-4g5e6nsr.googlevideo.com/cipher-only"}]}}),
        json!({"streamingData": {"adaptiveFormats": [muxed_entry("https://rr1---sn-4g5e6nsr.googlevideo.com/adaptive")]}}),
    ];
    for (idx, root) in roots.iter().enumerate() {
        let first = pick_video_format(root);
        assert_eq!(first, None, "hostile root #{idx} must yield None");
        assert_eq!(pick_video_format(root), first, "root #{idx} must be deterministic");
    }
    let mixed = json!({"streamingData": {"formats": [
        null,
        7,
        "junk",
        [],
        muxed_entry("https://rr1---sn-4g5e6nsr.googlevideo.com/good")
    ]}});
    assert_eq!(
        pick_video_format(&mixed),
        Some(("https://rr1---sn-4g5e6nsr.googlevideo.com/good".to_string(), None)),
        "malformed sibling entries must not hide a valid muxed format"
    );
}

#[test]
fn youtube_music_pick_video_format_rejects_non_mp4_video_mimes() {
    for mime in [
        "videomp4",
        "ideo/mp4",
        "video/mp5",
        "video/webm; codecs=\"vp9, opus\"",
        "audio/mp4; codecs=\"mp4a.40.2\"",
        "application/octet-stream",
        " Video/mp4; codecs=\"avc1, mp4a\"",
        "",
    ] {
        let resp = json!({
            "streamingData": {"formats": [{
                "itag": 18,
                "mimeType": mime,
                "audioQuality": "AUDIO_QUALITY_LOW",
                "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/a"
            }]}
        });
        assert_eq!(pick_video_format(&resp), None, "mime {mime:?} must be rejected");
    }
}

#[test]
fn youtube_music_pick_video_format_rejects_mime_prefix_lookalikes() {
    for mime in ["video/mp4x", "video/mp4-fake; codecs=\"avc1, mp4a\"", "video/mp4x; codecs=\"avc1, mp4a\""] {
        let resp = json!({
            "streamingData": {"formats": [{
                "itag": 18,
                "mimeType": mime,
                "audioQuality": "AUDIO_QUALITY_LOW",
                "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/a"
            }]}
        });
        assert_eq!(pick_video_format(&resp), None, "mime {mime:?} must be rejected");
    }
}

#[test]
fn youtube_music_pick_video_format_rejects_null_or_object_audio_indicators() {
    let variants = [
        json!({"audioChannels": null}),
        json!({"audioSampleRate": null}),
        json!({"audioChannels": {}}),
        json!({"audioSampleRate": []}),
        json!({"audioQuality": null}),
        json!({"audioQuality": {"nested": true}}),
    ];
    for (idx, extra) in variants.iter().enumerate() {
        let mut fmt = json!({
            "itag": 137,
            "mimeType": "video/mp4; codecs=\"avc1.640028\"",
            "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/video-only"
        });
        for (key, value) in extra.as_object().unwrap() {
            fmt.as_object_mut().unwrap().insert(key.clone(), value.clone());
        }
        let resp = json!({"streamingData": {"formats": [fmt]}});
        assert_eq!(
            pick_video_format(&resp),
            None,
            "video-only format with malformed audio indicator #{idx} must be rejected"
        );
    }
}

#[test]
fn youtube_music_pick_video_format_prefers_itag_18_and_is_order_independent() {
    let high = json!({
        "itag": 22,
        "mimeType": "video/mp4; codecs=\"avc1.64001F, mp4a.40.2\"",
        "audioQuality": "AUDIO_QUALITY_MEDIUM",
        "bitrate": 9_000_000,
        "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/itag22"
    });
    let eighteen = json!({
        "itag": 18,
        "mimeType": "video/mp4; codecs=\"avc1.42001E, mp4a.40.2\"",
        "audioQuality": "AUDIO_QUALITY_LOW",
        "bitrate": 1,
        "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/itag18"
    });
    for order in [[high.clone(), eighteen.clone()], [eighteen.clone(), high.clone()]] {
        let resp = json!({"streamingData": {"formats": order}});
        assert_eq!(
            pick_video_format(&resp),
            Some(("https://rr1---sn-4g5e6nsr.googlevideo.com/itag18".to_string(), None))
        );
    }
    let dup = json!({"streamingData": {"formats": [
        {"itag": 18, "mimeType": "video/mp4; codecs=\"avc1, mp4a.40.2\"", "audioQuality": "AUDIO_QUALITY_LOW", "bitrate": 5, "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/first"},
        {"itag": 18, "mimeType": "video/mp4; codecs=\"avc1, mp4a.40.2\"", "audioQuality": "AUDIO_QUALITY_LOW", "bitrate": 5, "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/second"}
    ]}});
    assert_eq!(
        pick_video_format(&dup),
        Some(("https://rr1---sn-4g5e6nsr.googlevideo.com/first".to_string(), None))
    );
    let ordered = json!({"streamingData": {"formats": [
        {"itag": 22, "mimeType": "video/mp4; codecs=\"avc1, mp4a.40.2\"", "audioQuality": "AUDIO_QUALITY_MEDIUM", "bitrate": 100, "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/low"},
        {"itag": 22, "mimeType": "video/mp4; codecs=\"avc1, mp4a.40.2\"", "audioQuality": "AUDIO_QUALITY_MEDIUM", "bitrate": 200, "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/high"}
    ]}});
    assert_eq!(
        pick_video_format(&ordered),
        Some(("https://rr1---sn-4g5e6nsr.googlevideo.com/high".to_string(), None))
    );
}

#[test]
fn youtube_music_pick_video_format_handles_odd_numeric_fields() {
    let resp = json!({"streamingData": {"formats": [
        {"itag": -18, "mimeType": "video/mp4; codecs=\"avc1, mp4a.40.2\"", "audioQuality": "AUDIO_QUALITY_LOW", "bitrate": 10, "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/neg-itag"},
        {"itag": "18", "mimeType": "video/mp4; codecs=\"avc1, mp4a.40.2\"", "audioQuality": "AUDIO_QUALITY_LOW", "bitrate": 20, "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/string-itag"},
        {"itag": 18.0, "mimeType": "video/mp4; codecs=\"avc1, mp4a.40.2\"", "audioQuality": "AUDIO_QUALITY_LOW", "bitrate": 30, "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/float-itag"}
    ]}});
    assert_eq!(
        pick_video_format(&resp),
        Some(("https://rr1---sn-4g5e6nsr.googlevideo.com/float-itag".to_string(), None)),
        "non-u64 itag values are not itag 18 and compare by bitrate"
    );
    let resp = json!({"streamingData": {"formats": [
        {"itag": 22, "mimeType": "video/mp4; codecs=\"avc1, mp4a.40.2\"", "audioQuality": "AUDIO_QUALITY_MEDIUM", "bitrate": -5, "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/neg-bitrate"},
        {"itag": 22, "mimeType": "video/mp4; codecs=\"avc1, mp4a.40.2\"", "audioQuality": "AUDIO_QUALITY_MEDIUM", "bitrate": 3.5, "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/float-bitrate"},
        {"itag": 22, "mimeType": "video/mp4; codecs=\"avc1, mp4a.40.2\"", "audioQuality": "AUDIO_QUALITY_MEDIUM", "bitrate": "999", "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/string-bitrate"}
    ]}});
    assert_eq!(
        pick_video_format(&resp),
        Some(("https://rr1---sn-4g5e6nsr.googlevideo.com/neg-bitrate".to_string(), None)),
        "non-u64 bitrates collapse to 0 and the first entry wins ties"
    );
    let huge = serde_json::from_str::<Value>(r#"{
        "streamingData": {"formats": [
            {"itag": 22, "mimeType": "video/mp4; codecs=\"avc1, mp4a.40.2\"", "audioQuality": "AUDIO_QUALITY_MEDIUM", "bitrate": 18446744073709551616, "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/overflow-bitrate"},
            {"itag": 22, "mimeType": "video/mp4; codecs=\"avc1, mp4a.40.2\"", "audioQuality": "AUDIO_QUALITY_MEDIUM", "bitrate": 7, "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/normal-bitrate"}
        ]}
    }"#).unwrap();
    assert_eq!(
        pick_video_format(&huge),
        Some(("https://rr1---sn-4g5e6nsr.googlevideo.com/normal-bitrate".to_string(), None)),
        "overflowing bitrate is not a u64 and must not beat a valid bitrate"
    );
}

#[test]
fn youtube_music_pick_video_format_parses_only_strict_u64_string_content_length() {
    let cases: [(&str, Option<u64>); 7] = [
        ("5678", Some(5678)),
        ("0", Some(0)),
        ("18446744073709551615", Some(u64::MAX)),
        ("18446744073709551616", None),
        ("-1", None),
        ("12.5", None),
        ("12abc", None),
    ];
    for (raw, expected) in cases {
        let resp = json!({"streamingData": {"formats": [
            muxed_entry("https://rr1---sn-4g5e6nsr.googlevideo.com/a"),
            {
                "itag": 18,
                "mimeType": "video/mp4; codecs=\"avc1, mp4a.40.2\"",
                "audioQuality": "AUDIO_QUALITY_LOW",
                "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/b",
                "contentLength": raw
            }
        ]}});
        assert_eq!(
            pick_video_format(&resp),
            Some(("https://rr1---sn-4g5e6nsr.googlevideo.com/b".to_string(), expected)),
            "contentLength {raw:?}"
        );
    }
    let numeric = json!({"streamingData": {"formats": [
        {
            "itag": 18,
            "mimeType": "video/mp4; codecs=\"avc1, mp4a.40.2\"",
            "audioQuality": "AUDIO_QUALITY_LOW",
            "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/numeric",
            "contentLength": 1234
        }
    ]}});
    assert_eq!(
        pick_video_format(&numeric),
        Some(("https://rr1---sn-4g5e6nsr.googlevideo.com/numeric".to_string(), None)),
        "numeric contentLength is not a string and is dropped"
    );
}

#[test]
fn youtube_music_pick_video_format_scans_large_format_lists() {
    let mut formats = Vec::with_capacity(2000);
    for i in 0..1999 {
        formats.push(json!({
            "itag": 137,
            "mimeType": "video/mp4; codecs=\"avc1.640028\"",
            "url": format!("https://rr1---sn-4g5e6nsr.googlevideo.com/video-only-{i}")
        }));
    }
    formats.push(json!({
        "itag": 18,
        "mimeType": "video/mp4; codecs=\"avc1, mp4a.40.2\"",
        "audioQuality": "AUDIO_QUALITY_LOW",
        "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/muxed",
        "contentLength": "42"
    }));
    let resp = json!({"streamingData": {"formats": formats}});
    assert_eq!(
        pick_video_format(&resp),
        Some(("https://rr1---sn-4g5e6nsr.googlevideo.com/muxed".to_string(), Some(42)))
    );
}

#[test]
fn youtube_music_video_stream_id_guards_reject_empty_ids_without_network() {
    let client = YouTubeMusic::anonymous();
    for id in [
        "youtube:",
        "youtube:   ",
        "youtube:\t\n\r",
        "youtube:\u{00A0}",
        "youtube:\u{3000}",
        "",
        " ",
        "\t\n",
        "\u{00A0}",
        "\u{3000}",
        "\u{2000}\u{2003}\u{0085}",
    ] {
        let err = client
            .get_video_stream(id)
            .err()
            .expect("empty video id must be rejected");
        assert_eq!(err.to_string(), "missing YouTube video id", "id {id:?}");
        let audio_err = client
            .get_youtube_audio_stream_with_quality(id, None)
            .err()
            .expect("empty video id must be rejected");
        assert_eq!(
            audio_err.to_string(),
            "missing YouTube video id",
            "audio id {id:?}"
        );
    }
}
