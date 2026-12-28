use divine_providers::youtube_music::pick_video_format;
use serde_json::{json, Value};

const URL: &str = "https://rr1---sn-4g5e6nsr.googlevideo.com/repair3";
const ALLOWED_QUALITIES: [&str; 4] = [
    "AUDIO_QUALITY_ULTRALOW",
    "AUDIO_QUALITY_LOW",
    "AUDIO_QUALITY_MEDIUM",
    "AUDIO_QUALITY_HIGH",
];

fn format_pick(entry: Value) -> Option<(String, Option<u64>)> {
    pick_video_format(&json!({ "streamingData": { "formats": [entry] } }))
}

fn quality_pick(quality: &str) -> Option<(String, Option<u64>)> {
    format_pick(json!({
        "itag": 137,
        "mimeType": "video/mp4; codecs=\"avc1.640028\"",
        "audioQuality": quality,
        "url": URL
    }))
}

fn quality_value_pick(quality: Value) -> Option<(String, Option<u64>)> {
    format_pick(json!({
        "itag": 137,
        "mimeType": "video/mp4; codecs=\"avc1.640028\"",
        "audioQuality": quality,
        "url": URL
    }))
}

fn field_pick(key: &str, value: Value) -> Option<(String, Option<u64>)> {
    format_pick(json!({
        "itag": 137,
        "mimeType": "video/mp4; codecs=\"avc1.640028\"",
        "url": URL,
        (key): value
    }))
}

fn normalized_quality(raw: &str) -> String {
    raw.chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .map(|c| c.to_ascii_uppercase())
        .collect()
}

fn reference_accepts(raw: &str) -> bool {
    matches!(
        normalized_quality(raw).as_str(),
        "AUDIOQUALITYULTRALOW" | "AUDIOQUALITYLOW" | "AUDIOQUALITYMEDIUM" | "AUDIOQUALITYHIGH"
    )
}

fn assert_quality_matches_reference(raw: &str) {
    let expected = if reference_accepts(raw) {
        Some((URL.to_string(), None))
    } else {
        None
    };
    let got = quality_pick(raw);
    assert_eq!(
        got, expected,
        "raw quality {raw:?} must follow allow-list normalization"
    );
    assert_eq!(
        got,
        quality_pick(raw),
        "raw quality {raw:?} must be deterministic"
    );
}

#[test]
fn youtube_music_repair3_audio_quality_lookalikes_and_extra_labels_are_rejected() {
    let rejected = [
        "AUDIO_QUALITY_LOW_EXTRA",
        "AUDIOQUALITYLOWX",
        "AUDIOQUALITYLOWEXTRA",
        "AUDIO_QUALITY_HIGHEST",
        "AUDIO_QUALITY_HIGHX",
        "AUDIO_QUALITY_MEDIUM_PLUS",
        "AUDIO_QUALITY_MEDIUM2",
        "AUDIO_QUALITY_ULTRALOWEST",
        "AUDIO_QUALITY_ULTRALOWX",
        "AUDIO_QUALITY_LO",
        "AUDIO_QUALITY_LOWW",
        "XAUDIO_QUALITY_LOW",
        "AUDIO_QUALITY_L0W",
        "AUDIO_QUALITY_LOW_NONE",
        "AUDIO_QUALITY_NONE",
        "AUDIO_QUALITY_NONE_EXTRA",
        "AUDIO_QUALITY_LOW\x00EXTRA",
        "-AUDIO_QUALITY_LOWX",
        "\u{0410}UDIO_QUALITY_LOW",
        "AUDIO_QUALITY_L\u{041E}W",
        "AUDIO_QUALITY_MEDIU\u{041C}",
        "AUDIO_QU\u{0410}LITY_LOW",
        "\u{0391}UDIO_QUALITY_LOW",
        "AUDIO_QU\u{0391}LITY_LOW",
        "AUDIO_QUALITY_\u{041D}IGH",
        "\u{FF21}\u{FF35}\u{FF24}\u{FF29}\u{FF2F}_\u{FF31}\u{FF35}\u{FF21}\u{FF2C}\u{FF29}\u{FF34}\u{FF39}_\u{FF2C}\u{FF2F}\u{FF37}",
        "AUDIO_QUALITY_\u{FF2C}OW",
        "\u{05D0}UDIO_QUALITY_LOW",
        "🔊",
        "\u{200B}",
        "\0",
    ];
    for quality in rejected {
        assert_eq!(
            quality_pick(quality),
            None,
            "malformed/non-allow-list label {quality:?} must be rejected"
        );
    }
}

#[test]
fn youtube_music_repair3_audio_quality_decorated_allowed_labels_are_normalized_leniency() {
    let accepted = [
        "AUDIO_QUALITY_ULTRALOW",
        "AUDIO_QUALITY_LOW",
        "AUDIO_QUALITY_MEDIUM",
        "AUDIO_QUALITY_HIGH",
        "audio_quality_low",
        "Audio_Quality_High",
        "AUDIOQUALITYLOW",
        "AUDIO QUALITY HIGH",
        "A-U-D-I-O-QUALITY-ULTRALOW",
        " AUDIO_QUALITY_MEDIUM ",
        "AUDIO\x00_QUALITY_LOW",
        "AUDIO_QUALITY_LOW\u{200B}",
        "AUDIO\nQUALITY\tHIGH",
        "AUDIO_QUALITY_\x1bMEDIUM",
        "A\u{200B}UDIO_QUALITY_ULTRALOW",
        "AUDIO_QUALITY_LOW\u{0301}",
        "AUDIO_\u{0410}QUALITY_LOW",
        "AUDIO_QUALITY_LOW\u{FF21}",
        "AUDIO_QUALITY_LOW\u{200B}\u{200C}\u{FEFF}",
        "\u{200B}AUDIO_QUALITY_ULTRALOW",
        "AUDIO_QUALITY_HIGH\u{2170}",
    ];
    for quality in accepted {
        assert_eq!(
            quality_pick(quality),
            Some((URL.to_string(), None)),
            "allowed label with stripped decoration {quality:?} normalizes to an allow-listed label"
        );
        assert_eq!(quality_pick(quality), quality_pick(quality));
    }

    let huge_control = format!("AUDIO{}_QUALITY_LOW", "\0".repeat(100_000));
    assert_eq!(quality_pick(&huge_control), Some((URL.to_string(), None)));

    let huge_zero_width = format!("AUDIO_QUALITY_{}HIGH", "\u{200B}".repeat(50_000));
    assert_eq!(quality_pick(&huge_zero_width), Some((URL.to_string(), None)));

    let huge_punctuation = format!(
        "{}AUDIO_QUALITY_MEDIUM{}",
        "!".repeat(50_000),
        "!".repeat(50_000)
    );
    let first = quality_pick(&huge_punctuation);
    assert_eq!(first, Some((URL.to_string(), None)));
    assert_eq!(first, quality_pick(&huge_punctuation));
}

#[test]
fn youtube_music_repair3_audio_quality_empty_and_non_string_values_are_rejected() {
    for quality in [
        "",
        " ",
        "\t\n\r",
        "\u{00A0}",
        "\u{2003}\u{3000}",
        "\u{200B}",
        "\u{200B}\u{200C}\u{FEFF}",
        "\0",
        "\u{0001}",
        "!!!",
        "\u{FF01}\u{FF01}",
        "-_.-",
    ] {
        assert_eq!(
            quality_pick(quality),
            None,
            "blank/empty normalization {quality:?} must be rejected"
        );
    }

    for quality in [
        json!(0),
        json!(1),
        json!(-1),
        json!(1.5),
        json!(1e300),
        json!(true),
        json!(false),
        json!(null),
        json!([]),
        json!(["AUDIO_QUALITY_LOW"]),
        json!({}),
        json!({"audioQuality": "AUDIO_QUALITY_LOW"}),
    ] {
        let first = quality_value_pick(quality.clone());
        assert_eq!(
            first, None,
            "non-string audioQuality {quality} must be rejected"
        );
        assert_eq!(first, quality_value_pick(quality));
    }

    let with_zero_channels = format_pick(json!({
        "itag": 137,
        "mimeType": "video/mp4; codecs=\"avc1.640028\"",
        "audioQuality": ["AUDIO_QUALITY_LOW"],
        "audioChannels": 0,
        "url": URL
    }));
    assert_eq!(with_zero_channels, None);
}

#[test]
fn youtube_music_repair3_audio_quality_oversized_and_patterned_inputs_are_bounded() {
    let huge = [
        "A".repeat(100_000),
        format!("{}X", "AUDIO_QUALITY_LOW".repeat(1_000)),
        format!("AUDIOQUALITYLOW{}", "X".repeat(100_000)),
        format!("{}{}", "x".repeat(50_000), "AUDIO_QUALITY_HIGH"),
        format!("AUDIO_QUALITY_HIGH{}", "x".repeat(50_000)),
        "\u{FF21}".repeat(100_000),
        "\u{200B}".repeat(100_000),
        "🔊".repeat(50_000),
    ];
    for quality in huge {
        let first = quality_pick(&quality);
        assert_eq!(
            first, None,
            "oversized/patterned audioQuality must be rejected"
        );
        assert_eq!(
            first,
            quality_pick(&quality),
            "oversized audioQuality deterministic"
        );
    }
}

#[test]
fn youtube_music_repair3_allowed_quality_still_requires_valid_url_and_mp4_mime() {
    for quality in ALLOWED_QUALITIES {
        let missing_url = format_pick(json!({
            "itag": 137,
            "mimeType": "video/mp4; codecs=\"avc1.640028\"",
            "audioQuality": quality
        }));
        assert_eq!(missing_url, None, "{quality} without url must be rejected");

        for url in [
            json!(null),
            json!(42),
            json!([]),
            json!({"href": URL}),
            json!(""),
        ] {
            let got = format_pick(json!({
                "itag": 137,
                "mimeType": "video/mp4; codecs=\"avc1.640028\"",
                "audioQuality": quality,
                "url": url
            }));
            assert_eq!(
                got, None,
                "{quality} with malformed url {url} must be rejected"
            );
        }

        for mime in [
            "audio/mp4; codecs=\"mp4a.40.2\"",
            "video/webm; codecs=\"vp9\"",
            "video/mp4x",
            "video/mp4\0",
            "VIDEO/MP4",
            "",
        ] {
            let got = format_pick(json!({
                "itag": 137,
                "mimeType": mime,
                "audioQuality": quality,
                "url": URL
            }));
            assert_eq!(
                got, None,
                "{quality} with mime {mime:?} must be rejected"
            );
        }

        let missing_mime = format_pick(json!({
            "itag": 137,
            "audioQuality": quality,
            "url": URL
        }));
        assert_eq!(
            missing_mime, None,
            "{quality} without mimeType must be rejected"
        );

        for mime in ["video/mp4", "video/mp4; codecs=\"avc1.640028\""] {
            let got = format_pick(json!({
                "itag": 137,
                "mimeType": mime,
                "audioQuality": quality,
                "url": URL
            }));
            assert_eq!(
                got,
                Some((URL.to_string(), None)),
                "{quality} with valid mime {mime:?} must be accepted"
            );
        }
    }
}

#[test]
fn youtube_music_repair3_audio_channels_and_samplerate_numeric_boundaries() {
    let overflow: Value =
        serde_json::from_str("18446744073709551616").expect("overflow integer parses as f64");
    for key in ["audioChannels", "audioSampleRate"] {
        for value in [json!(1), json!(2), json!(44100), json!(u64::MAX), json!(i64::MAX)] {
            assert_eq!(
                field_pick(key, value.clone()),
                Some((URL.to_string(), None)),
                "{key}={value} positive integer must be accepted"
            );
        }
        for value in [
            json!(0),
            json!(-0),
            json!(-1),
            json!(-999),
            json!(i64::MIN),
            json!(0.0),
            json!(-0.0),
            json!(1.0),
            json!(1.5),
            json!(-2.5),
            json!(1e300),
            json!(-1e300),
            overflow.clone(),
        ] {
            let first = field_pick(key, value.clone());
            assert_eq!(
                first, None,
                "{key}={value} must not count as positive integer audio evidence"
            );
            assert_eq!(first, field_pick(key, value));
        }
    }
}

#[test]
fn youtube_music_repair3_audio_channels_and_samplerate_string_and_type_confusion() {
    let long = "9".repeat(100_000);
    let accepted_strings = [
        json!("44100"),
        json!("0"),
        json!(" -1 "),
        json!("abc"),
        json!("  x  "),
        json!("\u{200B}"),
        json!("\0"),
        json!("\u{0001}"),
        json!("\u{FEFF}"),
        json!("\u{0661}\u{0662}\u{0663}"),
    ];
    let rejected_strings = [
        json!(""),
        json!(" "),
        json!("\t\n\r"),
        json!("\u{00A0}"),
        json!("\u{2003}\u{3000}"),
        json!("\u{0085}"),
        json!("\u{2028}"),
        json!("\u{2029}"),
        json!("\u{1680}"),
    ];
    let rejected_shapes = [
        json!(null),
        json!(true),
        json!(false),
        json!({}),
        json!({"value": 2}),
        json!([]),
        json!([2]),
        json!(["2"]),
        json!([{"n": 2}]),
    ];
    for key in ["audioChannels", "audioSampleRate"] {
        for value in &accepted_strings {
            assert_eq!(
                field_pick(key, value.clone()),
                Some((URL.to_string(), None)),
                "{key}={value} non-empty trimmed string accepted"
            );
        }
        assert_eq!(
            field_pick(key, json!(long.as_str())),
            Some((URL.to_string(), None)),
            "{key} huge digit string accepted without panic"
        );
        assert_eq!(
            field_pick(key, json!(long.as_str())),
            field_pick(key, json!(long.as_str()))
        );
        for value in &rejected_strings {
            assert_eq!(
                field_pick(key, value.clone()),
                None,
                "{key}={value} whitespace-only string must be rejected"
            );
        }
        for value in &rejected_shapes {
            let first = field_pick(key, value.clone());
            assert_eq!(
                first, None,
                "{key}={value} non-string/non-number shape must be rejected"
            );
            assert_eq!(first, field_pick(key, value.clone()));
        }
    }
}

#[test]
fn youtube_music_repair3_allowed_quality_itag18_preference_and_ordering() {
    let high = json!({
        "itag": 22,
        "mimeType": "video/mp4; codecs=\"avc1.64001F\"",
        "audioQuality": "AUDIO_QUALITY_HIGH",
        "bitrate": 9_000_000,
        "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/itag22"
    });
    let eighteen = json!({
        "itag": 18,
        "mimeType": "video/mp4; codecs=\"avc1.42001E\"",
        "audioQuality": "AUDIO_QUALITY_ULTRALOW",
        "bitrate": 1,
        "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/itag18"
    });
    for order in [
        vec![high.clone(), eighteen.clone()],
        vec![eighteen.clone(), high.clone()],
    ] {
        let resp = json!({ "streamingData": { "formats": order } });
        let first = pick_video_format(&resp);
        assert_eq!(first, Some(("https://rr1---sn-4g5e6nsr.googlevideo.com/itag18".to_string(), None)));
        for _ in 0..5 {
            assert_eq!(pick_video_format(&resp), first);
        }
    }

    let malformed_eighteen = format_pick(json!({
        "itag": 18,
        "mimeType": "video/mp4; codecs=\"avc1.42001E\"",
        "audioQuality": "AUDIO_QUALITY_LOW_EXTRA",
        "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/bad-itag18"
    }));
    assert_eq!(
        malformed_eighteen, None,
        "itag 18 with non-allow-listed label and no other audio evidence must be rejected"
    );

    let mixed = json!({ "streamingData": { "formats": [
        {
            "itag": 18,
            "mimeType": "video/mp4; codecs=\"avc1.42001E\"",
            "audioQuality": "AUDIO_QUALITY_LOW_EXTRA",
            "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/bad-itag18"
        },
        {
            "itag": 22,
            "mimeType": "video/mp4; codecs=\"avc1.64001F\"",
            "audioQuality": "AUDIO_QUALITY_LOW",
            "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/good-itag22"
        }
    ] } });
    assert_eq!(
        pick_video_format(&mixed),
        Some(("https://rr1---sn-4g5e6nsr.googlevideo.com/good-itag22".to_string(), None)),
        "malformed itag 18 label must not shadow a valid muxed format"
    );

    let eighteen_with_channels = format_pick(json!({
        "itag": 18,
        "mimeType": "video/mp4; codecs=\"avc1.42001E\"",
        "audioQuality": "AUDIO_QUALITY_NONE",
        "audioChannels": 2,
        "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/itag18-channels"
    }));
    assert_eq!(
        eighteen_with_channels,
        Some(("https://rr1---sn-4g5e6nsr.googlevideo.com/itag18-channels".to_string(), None)),
        "itag 18 with AUDIO_QUALITY_NONE but positive audioChannels remains selectable"
    );

    let eighteen_none_zero = format_pick(json!({
        "itag": 18,
        "mimeType": "video/mp4; codecs=\"avc1.42001E\"",
        "audioQuality": "AUDIO_QUALITY_NONE",
        "audioChannels": 0,
        "url": "https://rr1---sn-4g5e6nsr.googlevideo.com/itag18-none"
    }));
    assert_eq!(eighteen_none_zero, None);
}

#[test]
fn youtube_music_repair3_non_object_entries_and_evidence_combinations() {
    let valid = json!({
        "itag": 137,
        "mimeType": "video/mp4; codecs=\"avc1.640028\"",
        "audioQuality": "AUDIO_QUALITY_MEDIUM",
        "url": URL
    });
    let many_non_objects = json!({
        "streamingData": {
            "formats": [
                null,
                5,
                1.5,
                true,
                "video/mp4",
                [],
                [valid.clone()],
                {},
                {"mimeType": "video/mp4", "audioQuality": "AUDIO_QUALITY_HIGH"},
                {"mimeType": "audio/mp4; codecs=\"mp4a.40.2\"", "audioQuality": "AUDIO_QUALITY_HIGH", "url": URL},
                valid
            ]
        }
    });
    let first = pick_video_format(&many_non_objects);
    assert_eq!(first, Some((URL.to_string(), None)));
    assert_eq!(first, pick_video_format(&many_non_objects));

    let only_non_objects = json!({
        "streamingData": {
            "formats": [null, 5, "video/mp4", [], [1], {}, true]
        }
    });
    assert_eq!(pick_video_format(&only_non_objects), None);

    let allowed_with_zero_channels = format_pick(json!({
        "itag": 137,
        "mimeType": "video/mp4; codecs=\"avc1.640028\"",
        "audioQuality": "AUDIO_QUALITY_HIGH",
        "audioChannels": 0,
        "audioSampleRate": 0,
        "url": URL
    }));
    assert_eq!(
        allowed_with_zero_channels,
        Some((URL.to_string(), None)),
        "allow-listed audioQuality outweighs zero numeric channels"
    );

    let malformed_with_zero_channels = format_pick(json!({
        "itag": 137,
        "mimeType": "video/mp4; codecs=\"avc1.640028\"",
        "audioQuality": "AUDIO_QUALITY_HIGHEST",
        "audioChannels": 0,
        "audioSampleRate": 0,
        "url": URL
    }));
    assert_eq!(malformed_with_zero_channels, None);

    let nested_channels = format_pick(json!({
        "itag": 137,
        "mimeType": "video/mp4; codecs=\"avc1.640028\"",
        "audioChannels": {"value": 2},
        "audioSampleRate": [44100],
        "url": URL
    }));
    assert_eq!(nested_channels, None);
}

#[test]
fn youtube_music_repair3_quality_allowlist_invariant_over_decorations_and_substitutions() {
    let bases = [
        "AUDIO_QUALITY_ULTRALOW",
        "AUDIO_QUALITY_LOW",
        "AUDIO_QUALITY_MEDIUM",
        "AUDIO_QUALITY_HIGH",
        "AUDIO_QUALITY_NONE",
        "AUDIO_QUALITY_LOW_EXTRA",
        "NONE",
        "",
    ];
    let decorations = [
        "_", "-", " ", "\t", "\n", "\r", "\0", "\u{00A0}", "\u{200B}", "\u{0301}", "!", ".", "/",
        "\u{0410}", "é", "⚡", "\u{FF21}",
    ];
    for base in bases {
        for (pos, _) in base
            .char_indices()
            .chain(std::iter::once((base.len(), ' ')))
        {
            for deco in decorations {
                let mut raw = String::with_capacity(base.len() + deco.len());
                raw.push_str(&base[..pos]);
                raw.push_str(deco);
                raw.push_str(&base[pos..]);
                assert_quality_matches_reference(&raw);
            }
        }
        assert_quality_matches_reference(&base.to_ascii_lowercase());
        assert_quality_matches_reference(&format!("X{base}"));
        assert_quality_matches_reference(&format!("{base}X"));
        assert_quality_matches_reference(&format!("2{base}3"));
    }

    for base in ALLOWED_QUALITIES {
        let chars: Vec<char> = base.chars().collect();
        for idx in 0..chars.len() {
            for replacement in ['é', '\u{0410}', '\u{0391}', '\u{FF21}', '🔊', '\0'] {
                let mut altered: Vec<char> = chars.clone();
                altered[idx] = replacement;
                let raw: String = altered.into_iter().collect();
                assert_quality_matches_reference(&raw);
            }
        }
        assert_quality_matches_reference(&base.chars().rev().collect::<String>());
    }
}
