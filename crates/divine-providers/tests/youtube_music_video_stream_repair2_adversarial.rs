use divine_providers::youtube_music::pick_video_format;
use serde_json::{json, Value};

const URL: &str = "https://example/repair2";

fn quality_pick(quality: &str) -> Option<(String, Option<u64>)> {
    pick_video_format(&json!({
        "streamingData": {
            "formats": [{
                "itag": 137,
                "mimeType": "video/mp4; codecs=\"avc1.640028\"",
                "audioQuality": quality,
                "url": URL
            }]
        }
    }))
}

fn field_pick(key: &str, value: Value) -> Option<(String, Option<u64>)> {
    pick_video_format(&json!({
        "streamingData": {
            "formats": [{
                "itag": 137,
                "mimeType": "video/mp4; codecs=\"avc1.640028\"",
                "url": URL,
                (key): value
            }]
        }
    }))
}

fn both_pick(entry: Value) -> Option<(String, Option<u64>)> {
    pick_video_format(&json!({ "streamingData": { "formats": [entry] } }))
}

#[test]
fn youtube_music_repair2_audio_quality_accepts_known_and_mixed_case_labels() {
    for quality in [
        "AUDIO_QUALITY_LOW",
        "AUDIO_QUALITY_MEDIUM",
        "AUDIO_QUALITY_HIGH",
        "AUDIO_QUALITY_ULTRALOW",
        "audio_quality_low",
        "Audio_Quality_Medium",
        "Audio_Quality_High",
        "Audio_Quality_UltraLow",
        "AUDIO\x00_QUALITY_LOW",
        "AUDIO_QUALITY_LOW\u{200B}",
        " AUDIO_QUALITY_LOW ",
    ] {
        assert_eq!(
            quality_pick(quality),
            Some((URL.to_string(), None)),
            "quality {quality:?} must normalize to an accepted audio label"
        );
        assert_eq!(
            quality_pick(quality),
            quality_pick(quality),
            "quality {quality:?} must be deterministic"
        );
    }
}

#[test]
fn youtube_music_repair2_audio_quality_rejects_none_after_normalization() {
    for quality in [
        "AUDIO_QUALITY_NONE",
        "NONE",
        "none",
        "None",
        "Audio_Quality_None",
        "AUDIO\u{200B}_QUALITY_NONE",
        "AUDIO\x00_QUALITY_NONE",
        "AUDIO_QUALITY_NONE\u{200B}",
        "N.O.N.E",
        "N O N E",
        "N-O-N-E",
        "NONE!",
        "\u{FF2E}\u{FF2F}\u{FF2E}\u{FF25}",
        "\u{200B}",
        "\u{00A0}",
        "   ",
        "\t\n",
        "!!!",
        "\u{FF01}\u{FF01}",
    ] {
        assert_eq!(
            quality_pick(quality),
            None,
            "quality {quality:?} must normalize to NONE/empty and be rejected"
        );
    }

    let huge_control_none = format!("AUDIO{}_QUALITY_NONE", "\0".repeat(100_000));
    assert_eq!(
        quality_pick(&huge_control_none),
        None,
        "100k control chars inside NONE label must normalize to AUDIO_QUALITY_NONE"
    );

    let huge_fullwidth = "\u{FF21}".repeat(100_000);
    assert_eq!(
        quality_pick(&huge_fullwidth),
        None,
        "100k fullwidth letters must normalize to empty and be rejected"
    );
}

#[test]
fn youtube_music_repair2_audio_quality_residual_accepted_labels_are_bounded() {
    for quality in [
        "123",
        "___",
        "0",
        "ADUIO_QUALITY_NONE",
        "AUDIO_QUALITY_NONEXISTENT",
        "NONE_",
        "_NONE",
        "AUDIO_QUALITY_NONE_EXTRA",
        "N\u{041E}NE",
        "\u{0410}UDIO_QUALITY_NONE",
        "AUDIO_QUALITY_N\u{041E}NE",
        "AUDIO-QUALITY-NONE",
        "AUDIO QUALITY NONE",
        "AUDIOQUALITYNONE",
        "\u{FF21}\u{FF35}\u{FF24}\u{FF29}\u{FF2F}_\u{FF31}\u{FF35}\u{FF21}\u{FF2C}\u{FF29}\u{FF34}\u{FF39}_NONE",
        "-_NONE_-",
        "#SOME_AUDIO",
    ] {
        assert_eq!(
            quality_pick(quality),
            Some((URL.to_string(), None)),
            "residual malformed label {quality:?} is currently accepted as audio evidence"
        );
    }

    let huge_junk = format!("NONE{}", "a".repeat(100_000));
    let first = quality_pick(&huge_junk);
    assert_eq!(first, Some((URL.to_string(), None)));
    assert_eq!(first, quality_pick(&huge_junk));
}

#[test]
fn youtube_music_repair2_audio_field_boundaries_and_type_confusion() {
    for key in ["audioChannels", "audioSampleRate"] {
        for value in [json!(1), json!(2), json!(44100), json!(u64::MAX)] {
            assert_eq!(
                field_pick(key, value.clone()),
                Some((URL.to_string(), None)),
                "{key}={value} positive u64 must be accepted"
            );
        }
        for value in [json!(0), json!(-1), json!(-999), json!(0.0), json!(1.0), json!(1.5), json!(-2.5), json!(1e300)] {
            assert_eq!(
                field_pick(key, value.clone()),
                None,
                "{key}={value} non-positive/float/overflow number must be rejected"
            );
        }
        for value in [json!("44100"), json!("0"), json!(" -1 "), json!("abc"), json!("\u{0661}\u{0662}\u{0663}"), json!("  x  "), json!("\u{200B}")] {
            assert_eq!(
                field_pick(key, value.clone()),
                Some((URL.to_string(), None)),
                "{key}={value} non-empty trimmed string is accepted per wording"
            );
        }
        for value in [json!(""), json!("   "), json!("\t\n"), json!("\u{00A0}\u{2003}")] {
            assert_eq!(
                field_pick(key, value.clone()),
                None,
                "{key}={value} blank/unicode-whitespace string must be rejected"
            );
        }
        for value in [json!(null), json!(true), json!(false), json!({}), json!([]), json!({"1": 2}), json!(["1"]), json!([1])] {
            assert_eq!(
                field_pick(key, value.clone()),
                None,
                "{key}={value} non-string/non-number shape must be rejected"
            );
        }
    }
}

#[test]
fn youtube_music_repair2_evidence_interaction_and_malformed_containers() {
    let none_with_mp4a = both_pick(json!({
        "itag": 18,
        "mimeType": "video/mp4; codecs=\"avc1, mp4a.40.2\"",
        "audioQuality": "AUDIO_QUALITY_NONE",
        "url": URL
    }));
    assert_eq!(none_with_mp4a, Some((URL.to_string(), None)));

    let none_with_channels = both_pick(json!({
        "itag": 137,
        "mimeType": "video/mp4; codecs=\"avc1.640028\"",
        "audioQuality": "AUDIO_QUALITY_NONE",
        "audioChannels": 2,
        "url": URL
    }));
    assert_eq!(none_with_channels, Some((URL.to_string(), None)));

    let none_with_zero_channels = both_pick(json!({
        "itag": 137,
        "mimeType": "video/mp4; codecs=\"avc1.640028\"",
        "audioQuality": "AUDIO_QUALITY_NONE",
        "audioChannels": 0,
        "url": URL
    }));
    assert_eq!(none_with_zero_channels, None);

    let malformed_quality_with_channels = both_pick(json!({
        "itag": 137,
        "mimeType": "video/mp4; codecs=\"avc1.640028\"",
        "audioQuality": "AUDIO_QUALITY_NONEXISTENT",
        "audioChannels": 1,
        "url": URL
    }));
    assert_eq!(malformed_quality_with_channels, Some((URL.to_string(), None)));

    let malformed_quality_only = both_pick(json!({
        "itag": 137,
        "mimeType": "video/mp4; codecs=\"avc1.640028\"",
        "audioQuality": "AUDIO_QUALITY_NONEXISTENT",
        "url": URL
    }));
    assert_eq!(malformed_quality_only, Some((URL.to_string(), None)));

    let blank_quality_zero_channels = both_pick(json!({
        "itag": 137,
        "mimeType": "video/mp4; codecs=\"avc1.640028\"",
        "audioQuality": "   ",
        "audioChannels": 0,
        "url": URL
    }));
    assert_eq!(blank_quality_zero_channels, None);

    let hostile_entries = json!({
        "streamingData": {
            "formats": [
                null,
                5,
                "video/mp4",
                [],
                {},
                {"mimeType": "video/mp4", "audioQuality": "AUDIO_QUALITY_NONE", "audioChannels": 0, "url": URL},
                {"mimeType": "audio/mp4; codecs=\"mp4a.40.2\"", "url": URL},
                {"mimeType": "video/mp4; codecs=\"avc1.640028\"", "audioQuality": "AUDIO_QUALITY_NONE", "audioChannels": "0", "url": URL}
            ]
        }
    });
    let first = pick_video_format(&hostile_entries);
    assert_eq!(first, Some((URL.to_string(), None)), "string zero audioChannels is non-empty evidence");
    assert_eq!(first, pick_video_format(&hostile_entries));
    assert_eq!(first, pick_video_format(&hostile_entries));

    let only_hostile = json!({
        "streamingData": {
            "formats": [
                null,
                5,
                "video/mp4",
                [],
                {},
                {"mimeType": "video/mp4", "audioQuality": "AUDIO_QUALITY_NONE", "audioChannels": 0, "url": URL},
                {"mimeType": "audio/mp4; codecs=\"mp4a.40.2\"", "url": URL}
            ]
        }
    });
    assert_eq!(pick_video_format(&only_hostile), None);
}
