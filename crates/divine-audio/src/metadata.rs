//! Audio file metadata probing for local libraries and M3U imports.

use base64::Engine as _;
use image::codecs::jpeg::JpegEncoder;
use std::fs::File;
use std::path::{Path, PathBuf};
use symphonia::core::codecs::audio::well_known::CODEC_ID_ALAC;
use symphonia::core::formats::probe::Hint;
use symphonia::core::formats::FormatOptions;
use symphonia::core::io::MediaSourceStream;
use symphonia::core::meta::{MetadataOptions, StandardTag, StandardVisualKey, Visual};
use symphonia::default::get_probe;

#[derive(Debug, Clone, serde::Serialize)]
pub struct AudioFileInfo {
    pub path: String,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub duration_ms: u32,
    pub sample_rate: u32,
    pub bit_depth: u16,
    pub channels: u16,
    pub codec: String,
    pub thumbnail: Option<String>,
}

fn fallback_info(path: &Path) -> AudioFileInfo {
    let stem = path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("Untitled")
        .trim()
        .to_string();
    let (artist, title) = split_artist_title(&stem);
    AudioFileInfo {
        path: path.to_string_lossy().to_string(),
        title,
        artist,
        album: path
            .parent()
            .and_then(|p| p.file_name())
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_string(),
        duration_ms: 0,
        sample_rate: 0,
        bit_depth: 0,
        channels: 0,
        codec: path
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_ascii_uppercase(),
        thumbnail: folder_cover_data_url(path),
    }
}

pub fn split_artist_title(stem: &str) -> (String, String) {
    let cleaned = strip_track_number(stem);
    match cleaned.split_once(" - ") {
        Some((artist, title)) if !artist.trim().is_empty() && !title.trim().is_empty() => {
            (artist.trim().to_string(), title.trim().to_string())
        }
        _ => (String::new(), cleaned),
    }
}

fn strip_track_number(stem: &str) -> String {
    let trimmed = stem.trim();
    let mut chars = trimmed.char_indices();
    let mut digits = 0usize;
    let mut end = 0usize;
    for (index, ch) in chars.by_ref() {
        if ch.is_ascii_digit() {
            digits += 1;
            end = index + ch.len_utf8();
        } else {
            break;
        }
    }
    if digits > 0 && digits <= 3 {
        let rest = &trimmed[end..];
        let rest = rest
            .trim_start_matches([' ', '.', '-', '_', ')', ']'])
            .trim();
        if !rest.is_empty() {
            return rest.to_string();
        }
    }
    trimmed.to_string()
}


const COVER_NAMES: &[&str] = &[
    "cover.jpg",
    "cover.jpeg",
    "cover.png",
    "cover.webp",
    "folder.jpg",
    "folder.jpeg",
    "folder.png",
    "folder.webp",
    "front.jpg",
    "front.jpeg",
    "front.png",
    "front.webp",
    "album.jpg",
    "album.jpeg",
    "album.png",
    "album.webp",
    "albumart.jpg",
    "albumart.jpeg",
    "albumart.png",
    "artwork.jpg",
    "artwork.jpeg",
    "artwork.png",
];

fn cover_data_url(bytes: &[u8], media_type: Option<&str>) -> Option<String> {
    let img = image::load_from_memory(bytes).ok();
    if let Some(img) = img {
        let thumb = img.thumbnail(512, 512);
        let rgb = thumb.to_rgb8();
        let mut encoded = Vec::new();
        let mut encoder = JpegEncoder::new_with_quality(&mut encoded, 82);
        if encoder
            .encode_image(&rgb)
            .is_ok()
            && !encoded.is_empty()
        {
            let b64 = base64::engine::general_purpose::STANDARD.encode(encoded);
            return Some(format!("data:image/jpeg;base64,{b64}"));
        }
    }
    let mime = media_type.unwrap_or("").to_ascii_lowercase();
    if mime.starts_with("image/") && bytes.len() <= 512 * 1024 {
        let b64 = base64::engine::general_purpose::STANDARD.encode(bytes);
        return Some(format!("data:{mime};base64,{b64}"));
    }
    None
}

fn visual_cover_data_url(visuals: &[Visual]) -> Option<String> {
    let visual = visuals
        .iter()
        .find(|visual| visual.usage == Some(StandardVisualKey::FrontCover))
        .or_else(|| visuals.first())?;
    cover_data_url(&visual.data, visual.media_type.as_deref())
}

fn folder_cover_data_url(path: &Path) -> Option<String> {
    let dir = path.parent()?;
    let entries = std::fs::read_dir(dir).ok()?;
    let files: Vec<(String, PathBuf)> = entries
        .flatten()
        .filter(|entry| entry.path().is_file())
        .filter_map(|entry| {
            let name = entry.file_name().to_string_lossy().to_ascii_lowercase();
            Some((name, entry.path()))
        })
        .collect();
    for wanted in COVER_NAMES {
        if let Some((_, cover_path)) = files.iter().find(|(name, _)| name == wanted) {
            let bytes = std::fs::read(cover_path).ok()?;
            let mime = match cover_path
                .extension()
                .and_then(|e| e.to_str())
                .unwrap_or("")
                .to_ascii_lowercase()
                .as_str()
            {
                "png" => Some("image/png"),
                "webp" => Some("image/webp"),
                _ => Some("image/jpeg"),
            };
            if let Some(url) = cover_data_url(&bytes, mime) {
                return Some(url);
            }
        }
    }
    None
}

fn alac_bit_depth(extra: Option<&[u8]>) -> Option<u16> {
    let mut buf = extra?;
    if buf.len() >= 12 && &buf[4..8] == b"frma" {
        buf = &buf[12..];
    }
    if buf.len() >= 12 && &buf[4..8] == b"alac" {
        buf = &buf[12..];
    }
    let depth = *buf.get(5)?;
    (1..=32).contains(&depth).then_some(u16::from(depth))
}

pub fn probe_audio_file(path: &Path) -> AudioFileInfo {
    let fallback = fallback_info(path);
    let Ok(file) = File::open(path) else {
        return fallback;
    };
    let mss = MediaSourceStream::new(Box::new(file), Default::default());
    let mut hint = Hint::new();
    if let Some(ext) = path.extension().and_then(|e| e.to_str()) {
        hint.with_extension(ext);
    }
    let Ok(mut format) = get_probe().probe(
        &hint,
        mss,
        FormatOptions::default(),
        MetadataOptions::default(),
    ) else {
        return fallback;
    };

    let mut sample_rate = 0u32;
    let mut bit_depth = 0u16;
    let mut channels = 0u16;
    let mut duration_ms = 0u32;

    for track in format.tracks() {
        let Some(params) = track.codec_params.as_ref() else {
            continue;
        };
        let Some(audio) = params.audio() else {
            continue;
        };
        sample_rate = audio.sample_rate.unwrap_or(0);
        bit_depth = audio
            .bits_per_sample
            .or(audio.bits_per_coded_sample)
            .map(|b| b as u16)
            .or_else(|| {
                if audio.codec == CODEC_ID_ALAC {
                    alac_bit_depth(audio.extra_data.as_deref())
                } else {
                    None
                }
            })
            .unwrap_or(0);
        channels = audio.channels.as_ref().map(|c| c.count() as u16).unwrap_or(0);
        if let Some(frames) = track.num_frames {
            if sample_rate > 0 {
                duration_ms = (frames.saturating_mul(1000) / sample_rate as u64) as u32;
            }
        }
        break;
    }

    let mut title = String::new();
    let mut artist = String::new();
    let mut album = String::new();
    let mut thumbnail: Option<String> = None;
    {
        let metadata = format.metadata();
        if let Some(revision) = metadata.current() {
            for tag in &revision.media.tags {
                match &tag.std {
                    Some(StandardTag::TrackTitle(value)) => title = value.to_string(),
                    Some(StandardTag::Artist(value)) => artist = value.to_string(),
                    Some(StandardTag::Album(value)) => album = value.to_string(),
                    Some(StandardTag::AlbumArtist(value)) if artist.is_empty() => {
                        artist = value.to_string()
                    }
                    _ => {}
                }
            }
            thumbnail = visual_cover_data_url(&revision.media.visuals);
        }
    }
    if thumbnail.is_none() {
        thumbnail = folder_cover_data_url(path);
    }

    let (fallback_artist, fallback_title) = split_artist_title(&fallback.title);
    AudioFileInfo {
        path: fallback.path,
        title: if title.trim().is_empty() {
            fallback_title
        } else {
            title
        },
        artist: if artist.trim().is_empty() {
            fallback_artist
        } else {
            artist
        },
        album: if album.trim().is_empty() {
            fallback.album
        } else {
            album
        },
        duration_ms,
        sample_rate,
        bit_depth,
        channels,
        codec: fallback.codec,
        thumbnail,
    }
}
