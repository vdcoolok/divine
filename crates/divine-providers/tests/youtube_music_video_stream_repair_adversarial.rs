use divine_providers::youtube_music::pick_video_format;
use serde_json::{json, Value};

fn one_format(fmt: Value) -> Value {
    json!({ "streamingData": { "formats": [fmt] } })
}

fn format_with_mime(mime: &str) -> Value {
    json!({
        "itag": 137,
        "mimeType": mime,
        "audioQuality": "AUDIO_QUALITY_LOW",
        "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/video"
    })
}

fn video_only_entry(mime: &str) -> Value {
    json!({
        "itag": 137,
        "mimeType": mime,
        "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/video"
    })
}

#[test]
fn youtube_music_repair_mime_accepts_delimited_mp4_without_mp4a_codec() {
    for mime in [
        "video/mp4",
        "video/mp4; codecs=\"avc1.640028\"",
        "video/mp4 ; codecs=\"avc1.640028\"",
        "video/mp4;",
        "video/mp4 ;",
        "video/mp4;codecs=\"avc1.640028\"",
        "\tvideo/mp4\t; codecs=\"avc1.640028\"",
        " video/mp4 ",
    ] {
        let resp = one_format(format_with_mime(mime));
        let first = pick_video_format(&resp);
        assert_eq!(
            first,
            Some(("https://rr1---sn-4g5e6nsr.googlevideo.com/video".to_string(), None)),
            "mime {mime:?} must be accepted as a delimited video/mp4"
        );
        assert_eq!(first, pick_video_format(&resp), "mime {mime:?} must be deterministic");
    }
}

#[test]
fn youtube_music_repair_mime_rejects_lookalikes_case_variants_and_control_chars() {
    for mime in [
        "video/mp4, codecs=\"avc1.640028\"",
        "video/mp4x",
        "video/mp4x; codecs=\"avc1, mp4a.40.2\"",
        "video/mp4-fake; codecs=\"avc1, mp4a.40.2\"",
        "VIDEO/MP4",
        "Video/Mp4",
        "video/MP4",
        "video/mp4\0",
        "video/mp4\0; codecs=\"avc1, mp4a.40.2\"",
        "\0video/mp4",
        "video/mp4\u{200B}",
        "video/mp4\u{200B}; codecs=\"avc1, mp4a.40.2\"",
        "video/mp4/extra; codecs=\"avc1\"",
        "",
        "   ",
    ] {
        let resp = one_format(format_with_mime(mime));
        assert_eq!(
            pick_video_format(&resp),
            None,
            "mime {mime:?} must be rejected"
        );
    }
}

#[test]
fn youtube_music_repair_mime_trim_leniency_documented_for_newline_and_unicode_whitespace() {
    for mime in [
        "video/mp4\n; x",
        "video/mp4\r\n; x",
        "video/mp4\u{00A0}",
        "video/mp4\u{2003}\u{3000}; codecs=\"avc1\"",
    ] {
        let resp = one_format(format_with_mime(mime));
        let first = pick_video_format(&resp);
        assert_eq!(
            first,
            Some(("https://rr1---sn-4g5e6nsr.googlevideo.com/video".to_string(), None)),
            "mime {mime:?} currently accepted through str::trim unicode whitespace"
        );
        assert_eq!(first, pick_video_format(&resp), "mime {mime:?} must be deterministic");
    }
}

#[test]
fn youtube_music_repair_mime_codec_fallback_accepts_mp4a_codec_and_parameter_occurrence() {
    let codec_only = one_format(video_only_entry("video/mp4; codecs=\"mp4a.40.2\""));
    assert_eq!(
        pick_video_format(&codec_only),
        Some(("https://rr1---sn-4g5e6nsr.googlevideo.com/video".to_string(), None)),
        "mp4a inside codecs must count as audio evidence"
    );

    let parameter_note = one_format(video_only_entry(
        "video/mp4; codecs=\"avc1\"; note=\"mp4a\"",
    ));
    assert_eq!(
        pick_video_format(&parameter_note),
        Some(("https://rr1---sn-4g5e6nsr.googlevideo.com/video".to_string(), None)),
        "parameter occurrence of mp4a is accepted by the substring fallback"
    );

    let none_label_with_mp4a = one_format(json!({
        "itag": 18,
        "mimeType": "video/mp4; codecs=\"avc1, mp4a.40.2\"",
        "audioQuality": "AUDIO_QUALITY_NONE",
        "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/itag18"
    }));
    assert_eq!(
        pick_video_format(&none_label_with_mp4a),
        Some(("https://rr1---sn-4g5e6nsr.googlevideo.com/itag18".to_string(), None)),
        "mp4a codec overrides an AUDIO_QUALITY_NONE label"
    );

    let none_label_no_mp4a = one_format(json!({
        "itag": 18,
        "mimeType": "video/mp4; codecs=\"avc1.42001E\"",
        "audioQuality": "AUDIO_QUALITY_NONE",
        "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/video-only"
    }));
    assert_eq!(pick_video_format(&none_label_no_mp4a), None);
}

#[test]
fn youtube_music_repair_mime_extremely_long_inputs_are_bounded_and_deterministic() {
    let huge_parameter = format!("video/mp4; codecs=\"avc1\"; pad={}", "a".repeat(100_000));
    let resp = one_format(format_with_mime(&huge_parameter));
    let first = pick_video_format(&resp);
    assert_eq!(first, Some(("https://rr1---sn-4g5e6nsr.googlevideo.com/video".to_string(), None)));
    assert_eq!(first, pick_video_format(&resp));

    let huge_invalid = format!("video/mp4{}", "x".repeat(100_000));
    assert_eq!(pick_video_format(&one_format(format_with_mime(&huge_invalid))), None);

    let mut embedded_mp4a = String::from("video/mp4; codecs=\"avc1\"; pad=");
    embedded_mp4a.push_str(&"b".repeat(50_000));
    embedded_mp4a.push_str("mp4a");
    assert_eq!(
        pick_video_format(&one_format(video_only_entry(&embedded_mp4a))),
        Some(("https://rr1---sn-4g5e6nsr.googlevideo.com/video".to_string(), None)),
        "mp4a substring fallback scans the entire mime value"
    );
}

#[test]
fn youtube_music_repair_audio_channels_and_samplerate_require_positive_integer_semantics() {
    let mut mismatches = Vec::new();
    let bad_numbers = [-1i64, 0, -999];
    for key in ["audioChannels", "audioSampleRate"] {
        for value in bad_numbers {
            let resp = one_format(json!({
                "itag": 137,
                "mimeType": "video/mp4; codecs=\"avc1.640028\"",
                "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/video-only",
                (key): value
            }));
            let got = pick_video_format(&resp);
            if got.is_some() {
                mismatches.push(format!("{key}={value} accepted as audio evidence"));
            }
        }
        for value in [0.0f64, 1.5, -2.5] {
            let resp = one_format(json!({
                "itag": 137,
                "mimeType": "video/mp4; codecs=\"avc1.640028\"",
                "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/video-only",
                (key): value
            }));
            let got = pick_video_format(&resp);
            if got.is_some() {
                mismatches.push(format!("{key}={value} (float) accepted as audio evidence"));
            }
        }
        for value in [
            json!(true),
            json!(false),
            json!(null),
            json!(""),
            json!("   "),
            json!("\t\n"),
            json!("\u{00A0}"),
            json!({}),
            json!([]),
        ] {
            let resp = one_format(json!({
                "itag": 137,
                "mimeType": "video/mp4; codecs=\"avc1.640028\"",
                "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/video-only",
                (key): value
            }));
            let got = pick_video_format(&resp);
            if got.is_some() {
                mismatches.push(format!("{key}={value} accepted as audio evidence"));
            }
        }
        for value in [json!(1), json!(2), json!(44100), json!("44100")] {
            let resp = one_format(json!({
                "itag": 137,
                "mimeType": "video/mp4; codecs=\"avc1.640028\"",
                "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/video-only",
                (key): value.clone()
            }));
            let got = pick_video_format(&resp);
            if got != Some(("https://rr1---sn-4g5e6nsr.googlevideo.com/video-only".to_string(), None)) {
                mismatches.push(format!("{key}={value} rejected as audio evidence"));
            }
        }
    }
    assert!(
        mismatches.is_empty(),
        "audio channel/sample-rate boundary violations:\n{}",
        mismatches.join("\n")
    );
}

#[test]
fn youtube_music_repair_long_audio_indicator_strings_are_bounded_and_deterministic() {
    let long = "9".repeat(100_000);
    for key in ["audioChannels", "audioSampleRate"] {
        let resp = one_format(json!({
            "itag": 137,
            "mimeType": "video/mp4; codecs=\"avc1.640028\"",
            "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/video-only",
            (key): long.as_str()
        }));
        let first = pick_video_format(&resp);
        assert_eq!(
            first,
            Some(("https://rr1---sn-4g5e6nsr.googlevideo.com/video-only".to_string(), None)),
            "non-empty long {key} is currently accepted without panic"
        );
        assert_eq!(first, pick_video_format(&resp), "long {key} deterministic");
    }

    let quality_resp = one_format(json!({
        "itag": 137,
        "mimeType": "video/mp4; codecs=\"avc1.640028\"",
        "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/video-only",
        "audioQuality": long.as_str()
    }));
    let quality_first = pick_video_format(&quality_resp);
    assert_eq!(
        quality_first,
        None,
        "long audioQuality is not an allow-listed label"
    );
    assert_eq!(
        quality_first,
        pick_video_format(&quality_resp),
        "long audioQuality deterministic"
    );
}

#[test]
fn youtube_music_repair_audio_quality_none_variants_and_whitespace_are_rejected() {
    let malformed_none = [
        "AUDIO_QUALITY_NONE",
        "audio_quality_none",
        "Audio_Quality_None",
        "NONE",
        "none",
        "AUDIO_QUALITY_NONE ",
        " AUDIO_QUALITY_NONE",
        " ",
        "\t\n",
        "\u{00A0}",
        "AUDIO_QUALITY_NONE\u{200B}",
    ];
    let mut mismatches = Vec::new();
    for quality in malformed_none {
        let resp = one_format(json!({
            "itag": 137,
            "mimeType": "video/mp4; codecs=\"avc1.640028\"",
            "audioQuality": quality,
            "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/video-only"
        }));
        let got = pick_video_format(&resp);
        if got.is_some() {
            mismatches.push(format!("audioQuality={quality:?} accepted as audio evidence"));
        }
    }
    for quality in ["AUDIO_QUALITY_LOW", "AUDIO_QUALITY_MEDIUM", "AUDIO_QUALITY_HIGH"] {
        let resp = one_format(json!({
            "itag": 137,
            "mimeType": "video/mp4; codecs=\"avc1.640028\"",
            "audioQuality": quality,
            "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/video-only"
        }));
        let got = pick_video_format(&resp);
        if got != Some(("https://rr1---sn-4g5e6nsr.googlevideo.com/video-only".to_string(), None)) {
            mismatches.push(format!("audioQuality={quality:?} rejected"));
        }
    }
    for quality in [json!(0), json!(1), json!(true), json!(false), json!(null), json!([]), json!({})] {
        let resp = one_format(json!({
            "itag": 137,
            "mimeType": "video/mp4; codecs=\"avc1.640028\"",
            "audioQuality": quality.clone(),
            "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/video-only"
        }));
        let got = pick_video_format(&resp);
        if got.is_some() {
            mismatches.push(format!("non-string audioQuality={quality} accepted"));
        }
    }
    assert!(
        mismatches.is_empty(),
        "audio quality boundary violations:\n{}",
        mismatches.join("\n")
    );
}

#[test]
fn youtube_music_repair_audio_and_mime_evidence_combine_and_select_deterministically() {
    let resp = json!({
        "streamingData": {
            "formats": [
                {
                    "itag": 137,
                    "mimeType": "video/mp4; codecs=\"avc1.640028\"",
                    "audioQuality": "AUDIO_QUALITY_NONE",
                    "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/video-only"
                },
                {
                    "itag": 137,
                    "mimeType": "video/mp4; codecs=\"avc1.640028\"",
                    "audioChannels": 2,
                    "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/channels"
                },
                {
                    "itag": 140,
                    "mimeType": "audio/mp4; codecs=\"mp4a.40.2\"",
                    "audioQuality": "AUDIO_QUALITY_MEDIUM",
                    "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/audio-only"
                },
                {
                    "itag": 18,
                    "mimeType": "video/mp4; codecs=\"avc1.42001E, mp4a.40.2\"",
                    "audioQuality": "AUDIO_QUALITY_LOW",
                    "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/itag18"
                }
            ]
        }
    });
    let first = pick_video_format(&resp);
    assert_eq!(
        first,
        Some(("https://rr1---sn-4g5e6nsr.googlevideo.com/itag18".to_string(), None)),
        "first invalid entry must be skipped and itag 18 preferred"
    );
    for _ in 0..10 {
        assert_eq!(pick_video_format(&resp), first, "repeated calls must match");
    }

    let reversed = json!({
        "streamingData": {
            "formats": [
                {
                    "itag": 18,
                    "mimeType": "video/mp4; codecs=\"avc1.42001E, mp4a.40.2\"",
                    "audioQuality": "AUDIO_QUALITY_LOW",
                    "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/itag18"
                },
                {
                    "itag": 137,
                    "mimeType": "video/mp4; codecs=\"avc1.640028\"",
                    "audioQuality": "AUDIO_QUALITY_NONE",
                    "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/video-only"
                }
            ]
        }
    });
    assert_eq!(pick_video_format(&reversed), first);

    let none_label_with_channels = one_format(json!({
        "itag": 137,
        "mimeType": "video/mp4; codecs=\"avc1.640028\"",
        "audioQuality": "AUDIO_QUALITY_NONE",
        "audioChannels": 2,
        "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/channels"
    }));
    assert_eq!(
        pick_video_format(&none_label_with_channels),
        Some(("https://rr1---sn-4g5e6nsr.googlevideo.com/channels".to_string(), None)),
        "valid audioChannels overrides AUDIO_QUALITY_NONE"
    );
}

#[test]
fn youtube_music_repair_type_confusion_shapes_do_not_panic() {
    let hostile = [
        json!({"mimeType": ["video/mp4"], "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/a"}),
        json!({"mimeType": {"value": "video/mp4"}, "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/a"}),
        json!({"mimeType": 5, "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/a"}),
        json!({"mimeType": null, "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/a"}),
        json!({"mimeType": "video/mp4; codecs=\"avc1, mp4a.40.2\"", "url": ["https://rr1---sn-4g5e6nsr.googlevideo.com/a"]}),
        json!({"mimeType": "video/mp4; codecs=\"avc1, mp4a.40.2\"", "url": {"href": "https://rr1---sn-4g5e6nsr.googlevideo.com/a"}}),
        json!({"mimeType": "video/mp4; codecs=\"avc1, mp4a.40.2\"", "url": 42}),
        json!({"mimeType": "video/mp4; codecs=\"avc1, mp4a.40.2\"", "url": null}),
        json!({"mimeType": "video/mp4", "audioQuality": "AUDIO_QUALITY_LOW", "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/a", "itag": 1e300}),
        json!({"mimeType": "video/mp4", "audioQuality": "AUDIO_QUALITY_LOW", "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/a", "itag": -1, "bitrate": 1e300}),
        json!({"mimeType": "video/mp4", "audioQuality": "AUDIO_QUALITY_LOW", "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/a", "bitrate": "not-a-number"}),
        json!({"mimeType": "video/mp4", "audioQuality": "AUDIO_QUALITY_LOW", "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/a", "contentLength": "999999999999999999999999999"}),
    ];
    for (idx, entry) in hostile.iter().enumerate() {
        let resp = one_format(entry.clone());
        let first = pick_video_format(&resp);
        assert_eq!(first, pick_video_format(&resp), "entry #{idx} deterministic");
    }
    assert_eq!(
        pick_video_format(&one_format(json!({
            "mimeType": "video/mp4; codecs=\"avc1, mp4a.40.2\"",
            "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/ok",
            "contentLength": "999999999999999999999999999"
        }))),
        Some(("https://rr1---sn-4g5e6nsr.googlevideo.com/ok".to_string(), None))
    );
}
