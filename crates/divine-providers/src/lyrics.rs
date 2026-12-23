//! Timed lyrics lookup across free public providers.
//!
//! Provider order (best-first): YouTube Music native timed lyrics, BetterLyrics,
//! YouLyPlus, SimpMusic, LRCLIB, lrc.red, Binimum, Unison, Zing MP3,
//! NetEase Cloud Music, QQ Music, Kugou, Megalobiz, Lyrics.ovh.
//! Every provider can also be queried individually so the UI can offer a
//! per-track source picker.

use base64::Engine;
use hmac::{Hmac, Mac};
use serde::Serialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256, Sha512};
use std::sync::mpsc;
use std::time::{Duration, Instant};

const LRCLIB: &str = "https://lrclib.net/api";
const SIMPMUSIC: &str = "https://api-lyrics.simpmusic.org/v1";
const SIMPMUSIC_UA: &str = "SimpMusicLyrics/1.0";
const ZING_URL: &str = "https://zingmp3.vn";
const ZING_VERSION: &str = "1.6.34";
const ZING_SECRET: &str = "2aa2d1c561e809b267f3638c4a307aab";
const ZING_API_KEY: &str = "88265e23d4284f25963e6eedac8fbfa3";
const YT_MUSIC: &str = "https://music.youtube.com";
const MAX_DURATION_DIFF: f64 = 3.0;
const PROVIDER_DURATION_DIFF: f64 = 5.0;
const UA: &str =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";
const REQUEST_TIMEOUT: Duration = Duration::from_secs(7);
const OPTIONS_REQUEST_TIMEOUT: Duration = Duration::from_secs(4);
const OPTIONS_SETTLE_GRACE: Duration = Duration::from_millis(2500);
const OPTIONS_MAX_WAIT: Duration = Duration::from_millis(5000);
const BETTERLYRICS: &str = "https://lyrics-api.boidu.dev";
const YOULYPLUS_MIRRORS: &[&str] = &[
    "https://lyricsplus.binimum.org/",
    "https://lyricsplus.prjktla.my.id/",
    "https://lyricsplus.prjktla.workers.dev/",
    "https://lyricsplus.atomix.one/",
    "https://lyricsplus-seven.vercel.app/",
];
const UNISON: &str = "https://unison.betterlyrics.org";
const LRCRED: &str = "https://lrc.red";
const BINIMUM: &str = "https://lyrics-api.binimum.org/";
const MEGALOBIZ: &str = "https://www.megalobiz.com";
const MEGALOBIZ_UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64)";

type HmacSha512 = Hmac<Sha512>;

#[derive(Debug, Clone, Serialize)]
pub struct LyricWord {
    pub t: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub end: Option<f64>,
    pub text: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct LyricBackground {
    pub t: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub end: Option<f64>,
    pub text: String,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub words: Vec<LyricWord>,
}

#[derive(Debug, Clone, Serialize)]
pub struct LyricLine {
    pub t: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub end: Option<f64>,
    pub text: String,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub words: Vec<LyricWord>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub background: Vec<LyricBackground>,
}

impl LyricLine {
    pub(crate) fn new(t: Option<f64>, text: String) -> Self {
        Self {
            t,
            end: None,
            text,
            words: Vec::new(),
            background: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct LyricsResult {
    pub provider: String,
    pub label: String,
    pub synced: bool,
    pub lines: Vec<LyricLine>,
    pub source: Option<String>,
}

type ProviderFn =
    fn(&reqwest::blocking::Client, &str, &str, &str, f64) -> Option<LyricsResult>;

const PROVIDERS: &[(&str, &str, ProviderFn)] = &[
    ("youtube_music", "YouTube Music", provider_youtube_music),
    ("betterlyrics", "BetterLyrics", provider_betterlyrics),
    ("youlyplus", "YouLyPlus", provider_youlyplus),
    ("simpmusic", "SimpMusic", provider_simpmusic),
    ("lrclib", "LRCLIB", provider_lrclib),
    ("lrc_red", "lrc.red", provider_lrcred),
    ("bini_lyrics", "Binimum", provider_binimum),
    ("unison", "Unison", provider_unison),
    ("zing", "Zing MP3", provider_zing),
    ("netease", "NetEase Cloud Music", provider_netease),
    ("qqmusic", "QQ Music", provider_qqmusic),
    ("kugou", "Kugou Music", provider_kugou),
    ("megalobiz", "Megalobiz", provider_megalobiz),
    ("lyricsovh", "Lyrics.ovh", provider_lyricsovh),
];

pub fn provider_ids() -> Vec<&'static str> {
    PROVIDERS.iter().map(|(id, _, _)| *id).collect()
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct LyricsProviderInfo {
    pub id: &'static str,
    pub label: &'static str,
    pub word_sync: bool,
}

pub fn provider_catalog() -> Vec<LyricsProviderInfo> {
    PROVIDERS
        .iter()
        .map(|(id, label, _)| LyricsProviderInfo {
            id,
            label,
            word_sync: matches!(
                *id,
                "simpmusic"
                    | "zing"
                    | "netease"
                    | "betterlyrics"
                    | "youlyplus"
                    | "lrc_red"
                    | "bini_lyrics"
                    | "unison"
            ),
        })
        .collect()
}

pub fn ordered_provider_ids(enabled: &[String], order: &[String]) -> Vec<&'static str> {
    let enabled_filtered: Vec<&str> = PROVIDERS
        .iter()
        .map(|(id, _, _)| *id)
        .filter(|id| enabled.is_empty() || enabled.iter().any(|e| e == id))
        .collect();
    let mut ordered: Vec<&'static str> = Vec::new();
    for id in order {
        if enabled_filtered.contains(&id.as_str()) && !ordered.contains(&id.as_str()) {
            ordered.push(
                PROVIDERS
                    .iter()
                    .find(|(pid, _, _)| *pid == id.as_str())
                    .map(|(pid, _, _)| *pid)
                    .unwrap_or(""),
            );
        }
    }
    for id in enabled_filtered {
        if !ordered.contains(&id) {
            ordered.push(id);
        }
    }
    ordered
}

pub fn offset_lyrics(result: &mut LyricsResult, offset_ms: i64) {
    if offset_ms == 0 {
        return;
    }
    let delta = offset_ms as f64 / 1000.0;
    let shift = |value: &mut f64| {
        *value = (*value + delta).max(0.0);
    };
    for line in &mut result.lines {
        if let Some(t) = line.t.as_mut() {
            shift(t);
        }
        if let Some(end) = line.end.as_mut() {
            shift(end);
        }
        for word in &mut line.words {
            shift(&mut word.t);
            if let Some(end) = word.end.as_mut() {
                shift(end);
            }
        }
        for group in &mut line.background {
            shift(&mut group.t);
            if let Some(end) = group.end.as_mut() {
                shift(end);
            }
            for word in &mut group.words {
                shift(&mut word.t);
                if let Some(end) = word.end.as_mut() {
                    shift(end);
                }
            }
        }
    }
}

fn client() -> reqwest::blocking::Client {
    client_with_timeout(REQUEST_TIMEOUT)
}

fn client_with_timeout(timeout: Duration) -> reqwest::blocking::Client {
    reqwest::blocking::Client::builder()
        .timeout(timeout)
        .user_agent(UA)
        .build()
        .unwrap_or_else(|_| reqwest::blocking::Client::new())
}

fn get_text(
    client: &reqwest::blocking::Client,
    url: &str,
    headers: &[(&str, &str)],
) -> Option<String> {
    let mut req = client.get(url);
    for (k, v) in headers {
        req = req.header(*k, *v);
    }
    let response = req.send().ok()?;
    if !response.status().is_success() {
        return None;
    }
    response.text().ok()
}

fn get_json(
    client: &reqwest::blocking::Client,
    url: &str,
    headers: &[(&str, &str)],
) -> Option<Value> {
    let text = get_text(client, url, headers)?;
    let text = text.trim_start_matches('\u{feff}');
    serde_json::from_str::<Value>(text).ok()
}

fn post_json(
    client: &reqwest::blocking::Client,
    url: &str,
    body: &Value,
    headers: &[(&str, &str)],
) -> Option<Value> {
    let mut req = client.post(url).json(body);
    for (k, v) in headers {
        req = req.header(*k, *v);
    }
    let response = req.send().ok()?;
    if !response.status().is_success() {
        return None;
    }
    let text = response.text().ok()?;
    serde_json::from_str::<Value>(text.trim_start_matches('\u{feff}')).ok()
}

fn clean_title(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    let mut rest = value;
    loop {
        let open = rest.find(['(', '[']);
        let Some(start) = open else {
            out.push_str(rest);
            break;
        };
        out.push_str(&rest[..start]);
        let open_ch = rest[start..].chars().next().unwrap_or('(');
        let close_ch = if open_ch == '(' { ')' } else { ']' };
        let Some(rel_end) = rest[start..].find(close_ch) else {
            break;
        };
        let end = start + rel_end + 1;
        let inner = rest[start + 1..end - 1].to_lowercase();
        let is_tag = ["feat", "ft", "with", "remaster", "live", "version", "remix", "edit"]
            .iter()
            .any(|tag| inner.contains(tag));
        if !is_tag {
            out.push_str(&rest[start..end]);
        }
        rest = &rest[end..];
    }
    out.trim().to_string()
}

fn normalize(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    let mut prev_space = false;
    for ch in value.chars().flat_map(|c| c.to_lowercase()) {
        if ch.is_alphanumeric() {
            out.push(ch);
            prev_space = false;
        } else if !prev_space {
            out.push(' ');
            prev_space = true;
        }
    }
    out.trim().to_string()
}

fn normalize_line_text(text: &str) -> String {
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn is_credit_line(text: &str) -> bool {
    let lower = text.trim().to_lowercase();
    if lower.is_empty() {
        return false;
    }
    const LATIN: &[&str] = &[
        "lyrics by",
        "lyric by",
        "written by",
        "composed by",
        "arranged by",
        "produced by",
        "mixed by",
        "mastered by",
        "recorded by",
        "performed by",
        "music by",
        "words by",
        "vocals by",
        "composer",
        "producer",
        "publisher",
    ];
    if LATIN.iter().any(|p| lower.starts_with(p)) {
        return true;
    }
    const CJK: &[&str] = &[
        "作词", "作曲", "编曲", "填词", "制作人", "监制", "出品", "发行", "混音", "母带",
        "和声", "录音", "配唱", "统筹", "企划", "策划", "吉他", "贝斯", "键盘", "弦乐",
        "词：", "曲：", "词:", "曲:",
    ];
    for role in CJK {
        if let Some(rest) = lower.strip_prefix(role) {
            let after = lower.as_bytes().get(role.len()).copied();
            let rest_trimmed = rest.trim_start();
            if rest_trimmed.is_empty()
                || rest_trimmed.starts_with(':')
                || rest_trimmed.starts_with('：')
                || role.contains('：')
                || role.contains(':')
                || after.map(|b| b.is_ascii_whitespace()).unwrap_or(false)
            {
                return true;
            }
        }
    }
    false
}

fn split_parenthetical(text: &str) -> (String, Vec<String>) {
    let mut main = String::new();
    let mut groups: Vec<String> = Vec::new();
    let mut current = String::new();
    let mut depth = 0usize;
    for ch in text.chars() {
        match ch {
            '(' | '（' => {
                if depth == 0 {
                    depth = 1;
                    current.clear();
                } else {
                    depth += 1;
                    current.push(ch);
                }
            }
            ')' | '）' => {
                if depth > 0 {
                    depth -= 1;
                    if depth == 0 {
                        let group = normalize_line_text(&current);
                        if !group.is_empty() {
                            groups.push(group);
                        }
                        current.clear();
                    } else {
                        current.push(ch);
                    }
                } else {
                    main.push(ch);
                }
            }
            _ => {
                if depth > 0 {
                    current.push(ch);
                } else {
                    main.push(ch);
                }
            }
        }
    }
    if depth > 0 {
        main.push_str(&current);
    }
    (normalize_line_text(&main), groups)
}

fn assign_line_ends(lines: &mut [LyricLine]) {
    for i in 0..lines.len() {
        if lines[i].end.is_some() {
            continue;
        }
        let Some(start) = lines[i].t else {
            continue;
        };
        let next = lines[i + 1..]
            .iter()
            .filter_map(|line| line.t)
            .find(|t| *t > start);
        if let Some(end) = next {
            lines[i].end = Some(end);
        }
    }
}

fn attach_lrc_backgrounds(lines: &mut Vec<LyricLine>) {
    let mut out: Vec<LyricLine> = Vec::with_capacity(lines.len());
    for mut line in lines.drain(..) {
        if line.words.is_empty() {
            let (main, groups) = split_parenthetical(&line.text);
            if groups.is_empty() {
                line.text = normalize_line_text(&line.text);
            } else if main.is_empty() {
                let t = line.t.unwrap_or(0.0);
                if let Some(prev) = out.last_mut() {
                    let prev_t = prev.t.unwrap_or(t);
                    if t + 0.5 >= prev_t && t - prev_t <= 15.0 {
                        for group in groups {
                            prev.background.push(LyricBackground {
                                t,
                                end: line.end,
                                text: group,
                                words: Vec::new(),
                            });
                        }
                        continue;
                    }
                }
                line.text = groups.join(" ");
            } else {
                line.text = main;
                let t = line.t.unwrap_or(0.0);
                for group in groups {
                    line.background.push(LyricBackground {
                        t,
                        end: line.end,
                        text: group,
                        words: Vec::new(),
                    });
                }
            }
        }
        out.push(line);
    }
    *lines = out;
}

fn parse_lrc(lrc: &str) -> Vec<LyricLine> {
    let mut offset = 0.0f64;
    for raw in lrc.lines() {
        let line = raw.trim_start_matches('\u{feff}').trim_start();
        if let Some(inner) = line.strip_prefix("[offset:") {
            if let Some(end) = inner.find(']') {
                if let Ok(value) = inner[..end].trim().parse::<f64>() {
                    offset = value / 1000.0;
                }
            }
        }
    }
    let mut out = Vec::new();
    for raw in lrc.lines() {
        let line = raw.trim_start_matches('\u{feff}').trim_start();
        if !line.starts_with('[') {
            continue;
        }
        let mut rest = line;
        let mut stamps: Vec<f64> = Vec::new();
        loop {
            let Some(close) = rest.find(']') else {
                break;
            };
            if !rest.starts_with('[') {
                break;
            }
            let inner = &rest[1..close];
            if let Some((min, sec)) = inner.split_once(':') {
                if let (Ok(m), Ok(s)) = (min.trim().parse::<f64>(), sec.trim().parse::<f64>()) {
                    stamps.push(m * 60.0 + s + offset);
                    rest = &rest[close + 1..];
                    continue;
                }
            }
            break;
        }
        if stamps.is_empty() {
            continue;
        }
        let text = normalize_line_text(rest);
        if is_credit_line(&text) {
            continue;
        }
        for t in stamps {
            out.push(LyricLine::new(Some(t.max(0.0)), text.clone()));
        }
    }
    out.sort_by(|a, b| {
        a.t.unwrap_or(0.0)
            .partial_cmp(&b.t.unwrap_or(0.0))
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    assign_line_ends(&mut out);
    attach_lrc_backgrounds(&mut out);
    out
}

fn parse_rich_lrc(rich: &str) -> Vec<LyricLine> {
    let mut out = Vec::new();
    for raw in rich.lines() {
        let line = raw.trim_start_matches('\u{feff}').trim_start();
        if !line.starts_with('[') {
            continue;
        }
        let Some(close) = line.find(']') else {
            continue;
        };
        let header = &line[1..close];
        let Some((min, sec)) = header.split_once(':') else {
            continue;
        };
        let (Ok(m), Ok(s)) = (min.trim().parse::<f64>(), sec.trim().parse::<f64>()) else {
            continue;
        };
        let line_start = m * 60.0 + s;
        let mut segments: Vec<(f64, String)> = Vec::new();
        let mut cursor = &line[close + 1..];
        let mut current_t = line_start;
        let mut current_text = String::new();
        while let Some(open) = cursor.find('<') {
            current_text.push_str(&cursor[..open]);
            let Some(rel_close) = cursor[open..].find('>') else {
                current_text.push_str(&cursor[open..]);
                cursor = "";
                break;
            };
            let stamp = &cursor[open + 1..open + rel_close];
            let parsed = stamp.split_once(':').and_then(|(m, s)| {
                Some((
                    m.trim().parse::<f64>().ok()?,
                    s.trim().parse::<f64>().ok()?,
                ))
            });
            if let Some((m, s)) = parsed {
                if !current_text.is_empty() || segments.is_empty() {
                    segments.push((current_t, std::mem::take(&mut current_text)));
                }
                current_t = m * 60.0 + s;
            } else {
                current_text.push_str(&cursor[open..open + rel_close + 1]);
            }
            cursor = &cursor[open + rel_close + 1..];
        }
        current_text.push_str(cursor);
        if !current_text.is_empty() || segments.is_empty() {
            segments.push((current_t, current_text));
        }
        let mut raw_words: Vec<LyricWord> = Vec::with_capacity(segments.len());
        for (index, (t, text)) in segments.iter().enumerate() {
            let end = segments
                .get(index + 1)
                .map(|(next, _)| *next)
                .filter(|next| *next > *t);
            raw_words.push(LyricWord {
                t: t.max(0.0),
                end,
                text: text.clone(),
            });
        }
        let (main_words, backgrounds) = split_parenthetical_timed(raw_words);
        let joined = main_words
            .iter()
            .map(|word| word.text.as_str())
            .collect::<String>();
        let text = normalize_line_text(&joined);
        if text.is_empty() && backgrounds.is_empty() {
            continue;
        }
        if !text.is_empty() && is_credit_line(&text) {
            continue;
        }
        let mut parsed = LyricLine::new(Some(line_start.max(0.0)), text);
        parsed.words = main_words;
        parsed.background = backgrounds;
        out.push(parsed);
    }
    out.sort_by(|a, b| {
        a.t.unwrap_or(0.0)
            .partial_cmp(&b.t.unwrap_or(0.0))
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    attach_orphan_backgrounds(&mut out);
    assign_line_ends(&mut out);
    assign_word_ends(&mut out);
    out
}

fn assign_word_ends(lines: &mut [LyricLine]) {
    for line in lines.iter_mut() {
        let line_end = line.end;
        let word_count = line.words.len();
        for index in 0..word_count {
            if line.words[index].end.is_some() {
                continue;
            }
            let start = line.words[index].t;
            let end = line
                .words
                .get(index + 1)
                .map(|word| word.t)
                .filter(|next| *next > start)
                .or_else(|| line_end.filter(|next| *next > start));
            line.words[index].end = end;
        }
    }
}

fn trim_word_edges(words: &mut Vec<LyricWord>) {
    words.retain(|word| !word.text.is_empty());
    if let Some(first) = words.first_mut() {
        first.text = first.text.trim_start().to_string();
    }
    if let Some(last) = words.last_mut() {
        last.text = last.text.trim_end().to_string();
    }
    words.retain(|word| !word.text.is_empty());
}

fn finalize_background_group(words: &mut Vec<LyricWord>, out: &mut Vec<LyricBackground>) {
    if words.is_empty() {
        return;
    }
    let raw = words.iter().map(|w| w.text.as_str()).collect::<String>();
    let text = normalize_line_text(&raw);
    let t = words.first().map(|w| w.t).unwrap_or(0.0);
    let end = words.last().and_then(|w| w.end).filter(|e| *e > t);
    let mut group = std::mem::take(words);
    trim_word_edges(&mut group);
    if !text.is_empty() {
        out.push(LyricBackground {
            t,
            end,
            text,
            words: group,
        });
    }
}

fn attach_orphan_backgrounds(lines: &mut Vec<LyricLine>) {
    let mut out: Vec<LyricLine> = Vec::with_capacity(lines.len());
    for mut line in lines.drain(..) {
        if line.text.trim().is_empty() && !line.background.is_empty() {
            let t = line.t.unwrap_or(0.0);
            if let Some(prev) = out.last_mut() {
                let prev_t = prev.t.unwrap_or(t);
                if t + 0.5 >= prev_t && t - prev_t <= 15.0 {
                    prev.background.extend(line.background);
                    continue;
                }
            }
            line.text = line
                .background
                .iter()
                .map(|group| group.text.as_str())
                .collect::<Vec<_>>()
                .join(" ");
            line.background.clear();
        }
        out.push(line);
    }
    *lines = out;
}

fn parse_yrc(yrc: &str) -> Vec<LyricLine> {
    let mut out: Vec<LyricLine> = Vec::new();
    for raw in yrc.lines() {
        let line = raw.trim_start_matches('\u{feff}').trim();
        if !line.starts_with('[') {
            continue;
        }
        let Some(close) = line.find(']') else {
            continue;
        };
        let header = &line[1..close];
        let mut parts = header.split(',');
        let start_ms = parts.next().and_then(|v| v.trim().parse::<f64>().ok());
        let dur_ms = parts.next().and_then(|v| v.trim().parse::<f64>().ok());
        let Some(start_ms) = start_ms else {
            continue;
        };
        let start = start_ms / 1000.0;
        let end = dur_ms.map(|d| (start_ms + d) / 1000.0).filter(|e| *e > start);
        let mut rest = &line[close + 1..];
        let mut main_words: Vec<LyricWord> = Vec::new();
        let mut backgrounds: Vec<LyricBackground> = Vec::new();
        let mut bg_words: Vec<LyricWord> = Vec::new();
        let mut in_bg = false;
        while let Some(open) = rest.find('(') {
            let Some(rel_close) = rest[open..].find(')') else {
                break;
            };
            let marker = &rest[open + 1..open + rel_close];
            let marker_parts: Vec<&str> = marker.split(',').map(|s| s.trim()).collect();
            let word_start = marker_parts
                .first()
                .and_then(|v| v.parse::<f64>().ok())
                .unwrap_or(start_ms);
            let word_dur = marker_parts
                .get(1)
                .and_then(|v| v.parse::<f64>().ok());
            let after = &rest[open + rel_close + 1..];
            let next_open = after.find('(').unwrap_or(after.len());
            let token = &after[..next_open];
            rest = &after[next_open..];
            if token.is_empty() {
                continue;
            }
            let mut main_buf = String::new();
            let mut bg_buf = String::new();
            let mut closed = false;
            for ch in token.chars() {
                match ch {
                    '（' | '(' => in_bg = true,
                    '）' | ')' => {
                        if in_bg {
                            closed = true;
                        }
                        in_bg = false;
                    }
                    _ => {
                        if in_bg {
                            bg_buf.push(ch);
                        } else {
                            main_buf.push(ch);
                        }
                    }
                }
            }
            let t = word_start / 1000.0;
            let wend = word_dur
                .map(|d| (word_start + d) / 1000.0)
                .filter(|e| *e >= t);
            if !main_buf.is_empty() {
                main_words.push(LyricWord {
                    t,
                    end: wend,
                    text: main_buf,
                });
            }
            if !bg_buf.is_empty() {
                bg_words.push(LyricWord {
                    t,
                    end: wend,
                    text: bg_buf,
                });
            }
            if closed {
                finalize_background_group(&mut bg_words, &mut backgrounds);
            }
        }
        if in_bg {
            finalize_background_group(&mut bg_words, &mut backgrounds);
        }
        trim_word_edges(&mut main_words);
        let joined = main_words
            .iter()
            .map(|word| word.text.as_str())
            .collect::<String>();
        let text = normalize_line_text(&joined);
        if text.is_empty() && backgrounds.is_empty() {
            continue;
        }
        if !text.is_empty() && is_credit_line(&text) {
            continue;
        }
        let mut parsed = LyricLine::new(Some(start), text);
        parsed.end = end;
        parsed.words = main_words;
        parsed.background = backgrounds;
        out.push(parsed);
    }
    out.sort_by(|a, b| {
        a.t.unwrap_or(0.0)
            .partial_cmp(&b.t.unwrap_or(0.0))
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    attach_orphan_backgrounds(&mut out);
    assign_line_ends(&mut out);
    attach_lrc_backgrounds(&mut out);
    out
}

fn split_parenthetical_timed(raw_words: Vec<LyricWord>) -> (Vec<LyricWord>, Vec<LyricBackground>) {
    let mut main_words: Vec<LyricWord> = Vec::new();
    let mut backgrounds: Vec<LyricBackground> = Vec::new();
    let mut bg_words: Vec<LyricWord> = Vec::new();
    let mut in_bg = false;
    let is_punct_start = |text: &str| {
        text.chars()
            .next()
            .map(|c| !c.is_alphanumeric() && !matches!(c, '(' | '（'))
            .unwrap_or(true)
    };
    let push_word = |list: &mut Vec<LyricWord>, mut text: String, t: f64, end: Option<f64>| {
        if list.is_empty() {
            text = text.trim_start().to_string();
        } else if !text.starts_with(char::is_whitespace)
            && !list
                .last()
                .map(|w| w.text.ends_with(char::is_whitespace))
                .unwrap_or(false)
            && !is_punct_start(&text)
        {
            text.insert(0, ' ');
        }
        if !text.is_empty() {
            list.push(LyricWord { t, end, text });
        }
    };
    for word in raw_words {
        let mut main_buf = String::new();
        let mut bg_buf = String::new();
        let mut closed = false;
        for ch in word.text.chars() {
            match ch {
                '(' | '（' => in_bg = true,
                ')' | '）' => {
                    if in_bg {
                        closed = true;
                    }
                    in_bg = false;
                }
                _ => {
                    if in_bg {
                        bg_buf.push(ch);
                    } else {
                        main_buf.push(ch);
                    }
                }
            }
        }
        if !main_buf.is_empty() {
            push_word(&mut main_words, main_buf, word.t, word.end);
        }
        if !bg_buf.is_empty() {
            push_word(&mut bg_words, bg_buf, word.t, word.end);
        }
        if closed {
            finalize_background_group(&mut bg_words, &mut backgrounds);
        }
    }
    if in_bg {
        finalize_background_group(&mut bg_words, &mut backgrounds);
    }
    trim_word_edges(&mut main_words);
    (main_words, backgrounds)
}

fn plain_lines(text: &str) -> Vec<LyricLine> {
    text.replace("\r\n", "\n")
        .replace('\r', "\n")
        .lines()
        .map(normalize_line_text)
        .filter(|l| !l.is_empty() && !is_credit_line(l))
        .map(|l| LyricLine::new(None, l))
        .collect()
}

fn has_text(lines: &[LyricLine]) -> bool {
    lines.iter().any(|l| !l.text.trim().is_empty())
}

fn make_result(
    provider: &str,
    label: &str,
    lines: Vec<LyricLine>,
    source: Option<String>,
) -> Option<LyricsResult> {
    if !has_text(&lines) {
        return None;
    }
    let synced = lines.iter().any(|l| l.t.is_some());
    Some(LyricsResult {
        provider: provider.to_string(),
        label: label.to_string(),
        synced,
        lines,
        source,
    })
}

fn force_plain(mut result: LyricsResult) -> LyricsResult {
    result.synced = false;
    result.lines = result
        .lines
        .into_iter()
        .filter(|l| !l.text.trim().is_empty())
        .map(|l| LyricLine::new(None, l.text))
        .collect();
    result
}

fn find_subslice(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    if needle.is_empty() || haystack.len() < needle.len() {
        return None;
    }
    haystack.windows(needle.len()).position(|window| window == needle)
}

fn syncsafe_to_usize(bytes: &[u8]) -> Option<usize> {
    if bytes.len() < 4 {
        return None;
    }
    if bytes[..4].iter().any(|b| b & 0x80 != 0) {
        return None;
    }
    Some(
        ((bytes[0] as usize & 0x7f) << 21)
            | ((bytes[1] as usize & 0x7f) << 14)
            | ((bytes[2] as usize & 0x7f) << 7)
            | (bytes[3] as usize & 0x7f),
    )
}

fn decode_utf16_units(units: &[u16]) -> String {
    String::from_utf16_lossy(units)
}

fn decode_id3_text(encoding: u8, data: &[u8]) -> String {
    match encoding {
        0 => data.iter().map(|&b| b as char).collect(),
        1 => {
            let (units, little_endian) = if data.starts_with(&[0xff, 0xfe]) {
                (&data[2..], true)
            } else if data.starts_with(&[0xfe, 0xff]) {
                (&data[2..], false)
            } else {
                (data, true)
            };
            let mut values = Vec::with_capacity(units.len() / 2);
            for pair in units.chunks_exact(2) {
                let value = if little_endian {
                    u16::from_le_bytes([pair[0], pair[1]])
                } else {
                    u16::from_be_bytes([pair[0], pair[1]])
                };
                values.push(value);
            }
            decode_utf16_units(&values)
        }
        2 => {
            let values = data
                .chunks_exact(2)
                .map(|pair| u16::from_be_bytes([pair[0], pair[1]]))
                .collect::<Vec<_>>();
            decode_utf16_units(&values)
        }
        3 => String::from_utf8_lossy(data).into_owned(),
        _ => String::new(),
    }
}

fn decode_uslt(data: &[u8]) -> Option<String> {
    if data.len() < 4 {
        return None;
    }
    let encoding = data[0];
    let rest = &data[4..];
    let lyrics_start = match encoding {
        0 | 3 => rest.iter().position(|&b| b == 0)? + 1,
        1 | 2 => {
            let mut pos = None;
            let mut i = 0;
            while i + 1 < rest.len() {
                if rest[i] == 0 && rest[i + 1] == 0 {
                    pos = Some(i + 2);
                    break;
                }
                i += 2;
            }
            pos?
        }
        _ => return None,
    };
    let lyrics = rest.get(lyrics_start..)?;
    Some(
        decode_id3_text(encoding, lyrics)
            .trim_matches('\0')
            .trim()
            .to_string(),
    )
}

fn extract_id3_uslt(bytes: &[u8]) -> Vec<String> {
    let mut out = Vec::new();
    if bytes.len() < 10 || &bytes[..3] != b"ID3" {
        return out;
    }
    let version = bytes[3];
    if version != 3 && version != 4 {
        return out;
    }
    let Some(tag_size) = syncsafe_to_usize(&bytes[6..10]) else {
        return out;
    };
    let tag_end = 10usize.saturating_add(tag_size).min(bytes.len());
    let mut pos = 10usize;
    while pos + 10 <= tag_end {
        let frame_id = &bytes[pos..pos + 4];
        if frame_id == [0, 0, 0, 0] {
            break;
        }
        if !frame_id
            .iter()
            .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit())
        {
            break;
        }
        let size = if version == 4 {
            match syncsafe_to_usize(&bytes[pos + 4..pos + 8]) {
                Some(size) => size,
                None => break,
            }
        } else {
            u32::from_be_bytes([
                bytes[pos + 4],
                bytes[pos + 5],
                bytes[pos + 6],
                bytes[pos + 7],
            ]) as usize
        };
        let data_start = pos + 10;
        let Some(data_end) = data_start.checked_add(size) else {
            break;
        };
        if data_end > tag_end {
            break;
        }
        if size > 0 && frame_id == b"USLT" {
            if let Some(text) = decode_uslt(&bytes[data_start..data_end]) {
                if !text.is_empty() {
                    out.push(text);
                }
            }
        }
        pos = data_end;
    }
    out
}

fn extract_vorbis_lyrics(bytes: &[u8]) -> Vec<String> {
    let mut out = Vec::new();
    const NAMES: &[&[u8]] = &[b"LYRICS", b"UNSYNCEDLYRICS", b"UNSYNCED LYRICS"];
    for (i, &byte) in bytes.iter().enumerate() {
        if byte != b'=' {
            continue;
        }
        for name in NAMES {
            let Some(start) = i.checked_sub(name.len()) else {
                continue;
            };
            if !bytes[start..i].eq_ignore_ascii_case(name) {
                continue;
            }
            if start > 0 {
                let prev = bytes[start - 1];
                if prev.is_ascii_alphanumeric() || prev == b' ' {
                    continue;
                }
            }
            let value_start = i + 1;
            let mut value_end = value_start;
            while value_end < bytes.len()
                && bytes[value_end] != 0
                && bytes[value_end] != b'\n'
                && bytes[value_end] != b'\r'
            {
                value_end += 1;
            }
            let value = String::from_utf8_lossy(&bytes[value_start..value_end])
                .trim()
                .to_string();
            if !value.is_empty() {
                out.push(value);
            }
        }
    }
    out
}

fn extract_mp4_lyrics(bytes: &[u8]) -> Vec<String> {
    let mut out = Vec::new();
    let marker = b"\xa9lyr";
    let mut pos = 0usize;
    while let Some(rel) = find_subslice(&bytes[pos..], marker) {
        let after_marker = pos + rel + marker.len();
        let search_end = (after_marker + 256).min(bytes.len());
        let mut cursor = after_marker;
        if let Some(data_rel) = find_subslice(&bytes[after_marker..search_end], b"data") {
            let data_type_pos = after_marker + data_rel;
            if data_type_pos >= 4 {
                let size_pos = data_type_pos - 4;
                let atom_size = u32::from_be_bytes([
                    bytes[size_pos],
                    bytes[size_pos + 1],
                    bytes[size_pos + 2],
                    bytes[size_pos + 3],
                ]) as usize;
                let payload_start = data_type_pos + 12;
                if atom_size >= 16 {
                    if let Some(atom_end) = size_pos.checked_add(atom_size) {
                        if atom_end <= bytes.len() && payload_start <= atom_end {
                            let text = String::from_utf8_lossy(&bytes[payload_start..atom_end])
                                .trim_matches('\0')
                                .trim()
                                .to_string();
                            if !text.is_empty() {
                                out.push(text);
                            }
                            cursor = atom_end;
                            pos = cursor;
                            continue;
                        }
                    }
                }
            }
        }
        pos = cursor.max(after_marker);
    }
    out
}

fn parse_embedded_text(text: &str) -> Option<LyricsResult> {
    let mut lines = parse_lrc(text);
    if lines.is_empty() {
        lines = plain_lines(text);
    }
    if !has_text(&lines) {
        return None;
    }
    let synced = lines.iter().any(|line| line.t.is_some());
    Some(LyricsResult {
        provider: "embedded".to_string(),
        label: "Embedded lyrics".to_string(),
        synced,
        lines,
        source: Some("local file".to_string()),
    })
}

pub fn read_embedded_lyrics(path: &str) -> Option<LyricsResult> {
    let bytes = std::fs::read(path).ok()?;
    let mut candidates = Vec::new();
    candidates.extend(extract_id3_uslt(&bytes));
    candidates.extend(extract_vorbis_lyrics(&bytes));
    candidates.extend(extract_mp4_lyrics(&bytes));
    let best = candidates
        .into_iter()
        .filter(|text| !text.trim().is_empty())
        .max_by_key(|text| text.len())?;
    parse_embedded_text(&best)
}

fn collect_translatable_texts(result: &LyricsResult) -> Vec<String> {
    let mut out = Vec::new();
    for line in &result.lines {
        if !line.text.trim().is_empty() {
            out.push(line.text.clone());
        }
        for group in &line.background {
            if !group.text.trim().is_empty() {
                out.push(group.text.clone());
            }
        }
    }
    out
}

fn translated_chunks(value: &Value) -> Option<String> {
    let segments = value.get(0)?.as_array()?;
    let mut out = String::new();
    for segment in segments {
        if let Some(text) = segment.get(0).and_then(Value::as_str) {
            out.push_str(text);
        }
    }
    if out.is_empty() {
        None
    } else {
        Some(out)
    }
}

fn apply_translated_texts(
    result: &mut LyricsResult,
    input_count: usize,
    translated_joined: &str,
) -> bool {
    if input_count == 0 {
        return false;
    }
    let parts: Vec<&str> = translated_joined.split('\n').collect();
    if parts.len() != input_count {
        return false;
    }
    if collect_translatable_texts(result).len() != input_count {
        return false;
    }
    let mut index = 0usize;
    for line in &mut result.lines {
        if !line.text.trim().is_empty() {
            line.text = parts[index].to_string();
            line.words.clear();
            index += 1;
        }
        for group in &mut line.background {
            if !group.text.trim().is_empty() {
                group.text = parts[index].to_string();
                group.words.clear();
                index += 1;
            }
        }
    }
    index == input_count
}

pub fn translate_lyrics_result(result: &mut LyricsResult, language: &str) -> bool {
    let language = language.trim();
    if language.is_empty() {
        return false;
    }
    let texts = collect_translatable_texts(result);
    if texts.is_empty() {
        return false;
    }
    let joined = texts.join("\n");
    let url = format!(
        "https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl={}&dt=t&q={}",
        urlencoding::encode(language),
        urlencoding::encode(&joined)
    );
    let Some(body) = get_text(&client(), &url, &[]) else {
        return false;
    };
    let Ok(value) = serde_json::from_str::<Value>(&body) else {
        return false;
    };
    let Some(translated) = translated_chunks(&value) else {
        return false;
    };
    apply_translated_texts(result, texts.len(), &translated)
}

fn video_id_of(track_id: &str) -> Option<&str> {
    let id = track_id.strip_prefix("ytmusic:").unwrap_or(track_id);
    if id.is_empty() || id.contains(':') || track_id.starts_with("spotify:") || track_id.starts_with("local:") {
        return None;
    }
    Some(id)
}

fn find_key_value<'a>(value: &'a Value, key: &str) -> Option<&'a Value> {
    match value {
        Value::Object(map) => {
            if let Some(found) = map.get(key) {
                return Some(found);
            }
            for child in map.values() {
                if let Some(found) = find_key_value(child, key) {
                    return Some(found);
                }
            }
            None
        }
        Value::Array(items) => {
            for child in items {
                if let Some(found) = find_key_value(child, key) {
                    return Some(found);
                }
            }
            None
        }
        _ => None,
    }
}

fn find_string_prefix(value: &Value, key: &str, prefix: &str) -> Option<String> {
    match value {
        Value::Object(map) => {
            if let Some(Value::String(text)) = map.get(key) {
                if text.starts_with(prefix) {
                    return Some(text.clone());
                }
            }
            for child in map.values() {
                if let Some(found) = find_string_prefix(child, key, prefix) {
                    return Some(found);
                }
            }
            None
        }
        Value::Array(items) => {
            for child in items {
                if let Some(found) = find_string_prefix(child, key, prefix) {
                    return Some(found);
                }
            }
            None
        }
        _ => None,
    }
}

fn f64_value(value: Option<&Value>) -> Option<f64> {
    match value? {
        Value::Number(n) => n.as_f64(),
        Value::String(s) => s.trim().parse::<f64>().ok(),
        _ => None,
    }
}

fn str_value(value: Option<&Value>) -> Option<&str> {
    value?.as_str()
}

fn duration_matches(item_duration: f64, duration: f64, tolerance: f64) -> bool {
    duration <= 0.0 || item_duration <= 0.0 || (item_duration - duration).abs() <= tolerance
}

fn title_artist_match(
    candidate_title: &str,
    candidate_artist: &str,
    title: &str,
    artist: &str,
) -> bool {
    let nt = normalize(title);
    let st = normalize(candidate_title);
    let ok_title = nt.is_empty() || st == nt || st.contains(&nt) || nt.contains(&st);
    let na = normalize(artist);
    let sa = normalize(candidate_artist);
    let first_artist = na.split(' ').next().unwrap_or("");
    let ok_artist =
        na.is_empty() || sa.contains(&na) || sa.contains(first_artist) || first_artist.is_empty();
    ok_title && ok_artist
}

// ---------- 1. YouTube Music native timed lyrics ----------

fn provider_youtube_music(
    client: &reqwest::blocking::Client,
    track_id: &str,
    _title: &str,
    _artist: &str,
    _duration: f64,
) -> Option<LyricsResult> {
    let video_id = video_id_of(track_id)?;
    let next_headers = [
        ("Origin", YT_MUSIC),
        ("Referer", "https://music.youtube.com/"),
        ("X-YouTube-Client-Name", "67"),
        ("X-YouTube-Client-Version", "1.20260707.12.00"),
        ("X-Goog-Api-Format-Version", "1"),
    ];
    let next = post_json(
        client,
        &format!("{YT_MUSIC}/youtubei/v1/next?prettyPrint=false"),
        &json!({
            "context": {
                "client": {
                    "clientName": "WEB_REMIX",
                    "clientVersion": "1.20260707.12.00",
                    "hl": "en",
                    "gl": "US"
                }
            },
            "videoId": video_id
        }),
        &next_headers,
    )?;
    let browse_id = find_string_prefix(&next, "browseId", "MPLYt")?;
    let browse_headers = [
        ("Origin", YT_MUSIC),
        ("Referer", "https://music.youtube.com/"),
        ("X-YouTube-Client-Name", "67"),
        ("X-YouTube-Client-Version", "1.20260707.12.00"),
    ];
    let browse = post_json(
        client,
        &format!("{YT_MUSIC}/youtubei/v1/browse?prettyPrint=false"),
        &json!({
            "context": {
                "client": {
                    "clientName": "ANDROID_MUSIC",
                    "clientVersion": "7.21.50",
                    "hl": "en",
                    "gl": "US"
                }
            },
            "browseId": browse_id
        }),
        &browse_headers,
    )?;
    let timed_model = find_key_value(&browse, "timedLyricsModel")?;
    let data = timed_model.get("lyricsData")?;
    let source = data
        .get("sourceMessage")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let raw = data.get("timedLyricsData")?.as_array()?;
    if raw.is_empty() {
        return None;
    }
    let timed = raw.iter().all(|item| {
        item.get("cueRange")
            .and_then(|c| c.get("startTimeMilliseconds"))
            .is_some()
    });
    let mut lines: Vec<LyricLine> = raw
        .iter()
        .filter_map(|item| {
            let text = normalize_line_text(
                item.get("lyricLine")
                    .and_then(|v| v.as_str())
                    .unwrap_or(""),
            );
            if text.is_empty() || is_credit_line(&text) {
                return None;
            }
            let cue = item.get("cueRange");
            let t = if timed {
                cue.and_then(|c| c.get("startTimeMilliseconds"))
                    .and_then(|v| f64_value(Some(v)))
                    .map(|ms| ms / 1000.0)
            } else {
                None
            };
            let end = if timed {
                cue.and_then(|c| c.get("endTimeMilliseconds"))
                    .and_then(|v| f64_value(Some(v)))
                    .map(|ms| ms / 1000.0)
                    .filter(|e| t.map(|s| *e > s).unwrap_or(false))
            } else {
                None
            };
            let mut line = LyricLine::new(t, text);
            line.end = end;
            Some(line)
        })
        .collect();
    assign_line_ends(&mut lines);
    attach_lrc_backgrounds(&mut lines);
    make_result("youtube_music", "YouTube Music", lines, source)
}

// ---------- 2. SimpMusic community timings ----------

fn provider_simpmusic(
    client: &reqwest::blocking::Client,
    track_id: &str,
    _title: &str,
    _artist: &str,
    _duration: f64,
) -> Option<LyricsResult> {
    let video_id = video_id_of(track_id)?;
    let url = format!("{SIMPMUSIC}/{}", urlencoding::encode(video_id));
    let raw = get_json(
        client,
        &url,
        &[
            ("Accept", "application/json"),
            ("User-Agent", SIMPMUSIC_UA),
        ],
    )?;
    let item = match raw.get("data") {
        Some(Value::Array(arr)) => arr.first()?,
        Some(other) => other,
        None => return None,
    };
    if let Some(rich) = item.get("richSyncLyrics").and_then(|v| v.as_str()) {
        let lines = parse_rich_lrc(rich);
        if has_text(&lines) {
            return make_result("simpmusic", "SimpMusic", lines, None);
        }
    }
    if let Some(synced) = item.get("syncedLyrics").and_then(|v| v.as_str()) {
        let lines = parse_lrc(synced);
        if has_text(&lines) {
            return make_result("simpmusic", "SimpMusic", lines, None);
        }
    }
    let plain = item
        .get("plainLyric")
        .or_else(|| item.get("plainLyrics"))
        .and_then(|v| v.as_str());
    if let Some(plain) = plain {
        return make_result("simpmusic", "SimpMusic", plain_lines(plain), None);
    }
    None
}

// ---------- 3. LRCLIB ----------

fn from_lrclib_item(item: &Value, provider: &str, label: &str) -> Option<LyricsResult> {
    if let Some(synced) = item.get("syncedLyrics").and_then(|v| v.as_str()) {
        let lines = parse_lrc(synced);
        if has_text(&lines) {
            return make_result(provider, label, lines, None);
        }
    }
    if let Some(plain) = item.get("plainLyrics").and_then(|v| v.as_str()) {
        let lines = plain_lines(plain);
        if has_text(&lines) {
            return make_result(provider, label, lines, None);
        }
    }
    None
}

fn provider_lrclib(
    client: &reqwest::blocking::Client,
    _track_id: &str,
    title: &str,
    artist: &str,
    duration: f64,
) -> Option<LyricsResult> {
    let title = clean_title(title);
    let artist = artist.split(',').next().unwrap_or("").trim().to_string();
    let duration = if duration > 0.0 { duration } else { 0.0 };
    if title.is_empty() {
        return None;
    }
    let query = format!(
        "track_name={}&artist_name={}",
        urlencoding::encode(&title),
        urlencoding::encode(&artist),
    );
    let mut plain_fallback: Option<LyricsResult> = None;
    let exact_url = if duration > 0.0 {
        format!("{LRCLIB}/get?{query}&duration={}", duration.round() as i64)
    } else {
        format!("{LRCLIB}/get?{query}")
    };
    if let Some(exact) = get_json(client, &exact_url, &[]) {
        if let Some(parsed) = from_lrclib_item(&exact, "lrclib", "LRCLIB") {
            let item_duration = exact.get("duration").and_then(|v| v.as_f64()).unwrap_or(duration);
            if parsed.synced
                && (duration <= 0.0 || (item_duration - duration).abs() <= MAX_DURATION_DIFF)
            {
                return Some(parsed);
            }
            plain_fallback = Some(force_plain(parsed));
        }
    }
    let search_url = format!("{LRCLIB}/search?{query}");
    if let Some(Value::Array(list)) = get_json(client, &search_url, &[]) {
        let diff = |item: &Value| {
            (item.get("duration").and_then(|v| v.as_f64()).unwrap_or(0.0) - duration).abs()
        };
        let mut near: Vec<&Value> = if duration > 0.0 {
            list.iter()
                .filter(|item| diff(item) <= MAX_DURATION_DIFF)
                .collect()
        } else {
            Vec::new()
        };
        near.sort_by(|a, b| {
            diff(a)
                .partial_cmp(&diff(b))
                .unwrap_or(std::cmp::Ordering::Equal)
        });
        for item in near.iter().take(8) {
            if let Some(parsed) = from_lrclib_item(item, "lrclib", "LRCLIB") {
                if parsed.synced {
                    return Some(parsed);
                }
            }
        }
        let mut tail: Vec<&Value> = list.iter().collect();
        tail.sort_by(|a, b| {
            let na = near.iter().any(|n| std::ptr::eq(*n, *a));
            let nb = near.iter().any(|n| std::ptr::eq(*n, *b));
            nb.cmp(&na).then_with(|| {
                diff(a)
                    .partial_cmp(&diff(b))
                    .unwrap_or(std::cmp::Ordering::Equal)
            })
        });
        for item in tail.iter().take(8) {
            if let Some(parsed) = from_lrclib_item(item, "lrclib", "LRCLIB") {
                if plain_fallback.is_none() {
                    plain_fallback = Some(force_plain(parsed));
                }
            }
        }
    }
    plain_fallback
}

// ---------- 4. Zing MP3 ----------

fn zing_sign(path: &str, params: &str) -> String {
    let params_hash = hex::encode(Sha256::digest(params.as_bytes()));
    let input = format!("{path}{params_hash}");
    let mut mac = HmacSha512::new_from_slice(ZING_SECRET.as_bytes()).expect("hmac key");
    mac.update(input.as_bytes());
    hex::encode(mac.finalize().into_bytes())
}

fn zing_warm(client: &reqwest::blocking::Client) -> String {
    let Ok(response) = client
        .get(ZING_URL)
        .header("Accept-Encoding", "identity")
        .header("Referer", "https://zingmp3.vn/")
        .send()
    else {
        return String::new();
    };
    let mut cookies = Vec::new();
    for value in response.headers().get_all("set-cookie").iter() {
        if let Ok(text) = value.to_str() {
            if let Some(pair) = text.split(';').next() {
                let pair = pair.trim();
                if !pair.is_empty() {
                    cookies.push(pair.to_string());
                }
            }
        }
    }
    cookies.join("; ")
}

fn zing_call(
    client: &reqwest::blocking::Client,
    path: &str,
    query: &str,
    sig_params: &str,
    ctime: &str,
    cookie: &str,
) -> Option<Value> {
    let sig = zing_sign(path, sig_params);
    let url = format!(
        "{ZING_URL}{path}?{query}&ctime={ctime}&version={ZING_VERSION}&sig={sig}&apiKey={ZING_API_KEY}"
    );
    let mut headers = vec![
        ("Accept-Encoding", "identity"),
        ("Referer", "https://zingmp3.vn/"),
        ("Origin", "https://zingmp3.vn"),
    ];
    if !cookie.is_empty() {
        headers.push(("Cookie", cookie));
    }
    let raw = get_json(client, &url, &headers)?;
    if raw.get("err").and_then(|v| v.as_i64()).unwrap_or(-1) != 0 {
        return None;
    }
    raw.get("data").cloned()
}

fn provider_zing(
    client: &reqwest::blocking::Client,
    _track_id: &str,
    title: &str,
    artist: &str,
    duration: f64,
) -> Option<LyricsResult> {
    let cookie = zing_warm(client);
    let ctime = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
        .to_string();
    let query = format!(
        "q={}",
        urlencoding::encode(&format!("{title} {artist}").trim())
    );
    let sig_params = format!("ctime={ctime}version={ZING_VERSION}");
    let found = zing_call(
        client,
        "/api/v2/search/multi",
        &query,
        &sig_params,
        &ctime,
        &cookie,
    )?;
    let songs = found.get("songs")?.as_array()?;
    let nt = normalize(title);
    let na = normalize(artist);
    let first_artist = na.split(' ').next().unwrap_or("");
    let candidates: Vec<&Value> = songs
        .iter()
        .filter(|song| {
            let st = normalize(str_value(song.get("title")).unwrap_or(""));
            let sa = normalize(str_value(song.get("artistsNames")).unwrap_or(""));
            let len = song.get("duration").and_then(|v| v.as_f64()).unwrap_or(0.0);
            let ok_title = !st.is_empty() && (st == nt || st.contains(&nt) || nt.contains(&st));
            let ok_artist =
                na.is_empty() || sa.contains(&na) || sa.contains(first_artist);
            let ok_len = duration <= 0.0 || len <= 0.0 || (len - duration).abs() <= 4.0;
            ok_title && ok_artist && ok_len
        })
        .take(2)
        .collect();
    if candidates.is_empty() {
        return None;
    }
    for song in candidates {
        let id = song.get("encodeId").and_then(|v| v.as_str())?;
        let lyric_query = format!("id={}", urlencoding::encode(id));
        let lyric_sig = format!("ctime={ctime}id={id}version={ZING_VERSION}");
        let Some(data) = zing_call(
            client,
            "/api/v2/lyric/get/lyric",
            &lyric_query,
            &lyric_sig,
            &ctime,
            &cookie,
        ) else {
            continue;
        };
        if let Some(sentences) = data.get("sentences").and_then(|v| v.as_array()) {
            let mut lines: Vec<LyricLine> = Vec::new();
            for sentence in sentences {
                let Some(words) = sentence.get("words").and_then(|v| v.as_array()) else {
                    continue;
                };
                let mut raw_words: Vec<LyricWord> = Vec::new();
                for word in words {
                    let Some(data) = word.get("data").and_then(|v| v.as_str()) else {
                        continue;
                    };
                    if data.trim().is_empty() {
                        continue;
                    }
                    let Some(start_ms) = word
                        .get("startTime")
                        .and_then(|v| f64_value(Some(v)))
                    else {
                        continue;
                    };
                    let t = start_ms / 1000.0;
                    let end = word
                        .get("endTime")
                        .and_then(|v| f64_value(Some(v)))
                        .map(|ms| ms / 1000.0)
                        .filter(|e| *e >= t);
                    raw_words.push(LyricWord {
                        t,
                        end,
                        text: data.trim().to_string(),
                    });
                }
                if raw_words.is_empty() {
                    continue;
                }
                let Some(start) = raw_words.first().map(|w| w.t) else {
                    continue;
                };
                let max_end = raw_words
                    .iter()
                    .filter_map(|w| w.end)
                    .fold(start, f64::max);
                let end = (max_end > start).then_some(max_end);
                let (main_words, backgrounds) = split_parenthetical_timed(raw_words);
                let joined = main_words
                    .iter()
                    .map(|w| w.text.as_str())
                    .collect::<String>();
                let text = normalize_line_text(&joined);
                if text.is_empty() && backgrounds.is_empty() {
                    continue;
                }
                if !text.is_empty() && is_credit_line(&text) {
                    continue;
                }
                let mut line = LyricLine::new(Some(start), text);
                line.end = end;
                line.words = main_words;
                line.background = backgrounds;
                lines.push(line);
            }
            lines.sort_by(|a, b| {
                a.t.unwrap_or(0.0)
                    .partial_cmp(&b.t.unwrap_or(0.0))
                    .unwrap_or(std::cmp::Ordering::Equal)
            });
            attach_orphan_backgrounds(&mut lines);
            assign_line_ends(&mut lines);
            if has_text(&lines) {
                return make_result("zing", "Zing MP3", lines, None);
            }
        }
        if let Some(file) = data.get("file").and_then(|v| v.as_str()) {
            if file.starts_with("http") {
                if let Some(text) = get_text(client, file, &[]) {
                    let lines = parse_lrc(&text);
                    if has_text(&lines) {
                        return make_result("zing", "Zing MP3", lines, None);
                    }
                }
            }
        }
    }
    None
}

// ---------- 5. NetEase Cloud Music ----------

fn provider_netease(
    client: &reqwest::blocking::Client,
    _track_id: &str,
    title: &str,
    artist: &str,
    duration: f64,
) -> Option<LyricsResult> {
    let headers = [("Referer", "https://music.163.com/")];
    let query = format!(
        "s={}&type=1&limit=6",
        urlencoding::encode(&format!("{} {}", title, artist).trim())
    );
    let search = get_json(
        client,
        &format!("https://music.163.com/api/search/get?{query}"),
        &headers,
    )?;
    let songs = search
        .get("result")
        .and_then(|r| r.get("songs"))
        .and_then(|v| v.as_array())?;
    let mut candidates: Vec<(i64, f64)> = Vec::new();
    for song in songs {
        let Some(id) = song.get("id").and_then(|v| v.as_i64()) else {
            continue;
        };
        let name = str_value(song.get("name")).unwrap_or("");
        let artist_names = song
            .get("artists")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|a| a.get("name").and_then(|v| v.as_str()))
                    .collect::<Vec<_>>()
                    .join(", ")
            })
            .unwrap_or_default();
        let item_duration = song
            .get("duration")
            .and_then(|v| v.as_f64())
            .map(|ms| ms / 1000.0)
            .unwrap_or(0.0);
        if title_artist_match(name, &artist_names, title, artist)
            && duration_matches(item_duration, duration, PROVIDER_DURATION_DIFF)
        {
            candidates.push((id, item_duration));
        }
    }
    if candidates.is_empty() {
        for song in songs {
            if let Some(id) = song.get("id").and_then(|v| v.as_i64()) {
                let item_duration = song
                    .get("duration")
                    .and_then(|v| v.as_f64())
                    .map(|ms| ms / 1000.0)
                    .unwrap_or(0.0);
                if duration_matches(item_duration, duration, PROVIDER_DURATION_DIFF) {
                    candidates.push((id, item_duration));
                }
            }
        }
    }
    for (id, _) in candidates.into_iter().take(2) {
        let lyric_url = format!(
            "https://music.163.com/api/song/lyric?id={id}&lv=1&kv=1&tv=-1&yv=1"
        );
        let Some(data) = get_json(client, &lyric_url, &headers) else {
            continue;
        };
        if let Some(yrc) = data
            .get("yrc")
            .and_then(|v| v.get("lyric"))
            .and_then(|v| v.as_str())
        {
            let lines = parse_yrc(yrc);
            if has_text(&lines) {
                return make_result("netease", "NetEase Cloud Music", lines, None);
            }
        }
        for key in ["lrc", "tlyric"] {
            let Some(lrc) = data
                .get(key)
                .and_then(|v| v.get("lyric"))
                .and_then(|v| v.as_str())
            else {
                continue;
            };
            let lines = parse_lrc(lrc);
            if has_text(&lines) {
                return make_result("netease", "NetEase Cloud Music", lines, None);
            }
        }
    }
    None
}

// ---------- 6. QQ Music ----------

fn decode_qq_lyric(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    if trimmed.contains("[00:") || trimmed.contains("[ti:") || trimmed.contains("[ar:") {
        return trimmed.to_string();
    }
    if let Ok(bytes) = base64::engine::general_purpose::STANDARD.decode(trimmed) {
        if let Ok(text) = String::from_utf8(bytes) {
            return text;
        }
    }
    trimmed.to_string()
}

fn qq_search_candidates(songs: &[Value], title: &str, artist: &str, duration: f64) -> Vec<String> {
    let mut candidates: Vec<String> = Vec::new();
    for song in songs {
        let Some(mid) = song.get("songmid").and_then(|v| v.as_str()) else {
            continue;
        };
        let name = str_value(song.get("songname")).unwrap_or("");
        let artist_names = song
            .get("singer")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|a| a.get("name").and_then(|v| v.as_str()))
                    .collect::<Vec<_>>()
                    .join(", ")
            })
            .unwrap_or_default();
        let item_duration = song.get("interval").and_then(|v| v.as_f64()).unwrap_or(0.0);
        if title_artist_match(name, &artist_names, title, artist)
            && duration_matches(item_duration, duration, PROVIDER_DURATION_DIFF)
        {
            candidates.push(mid.to_string());
        }
    }
    if candidates.is_empty() {
        for song in songs {
            if let Some(mid) = song.get("songmid").and_then(|v| v.as_str()) {
                let item_duration = song.get("interval").and_then(|v| v.as_f64()).unwrap_or(0.0);
                if duration_matches(item_duration, duration, PROVIDER_DURATION_DIFF) {
                    candidates.push(mid.to_string());
                }
            }
        }
    }
    candidates
}

fn qq_smartbox_candidates(items: &[Value], title: &str, artist: &str) -> Vec<String> {
    let mut candidates: Vec<String> = Vec::new();
    for item in items {
        let Some(mid) = item.get("mid").and_then(|v| v.as_str()) else {
            continue;
        };
        let name = str_value(item.get("name")).unwrap_or("");
        let artist_name = str_value(item.get("singer")).unwrap_or("");
        if title_artist_match(name, artist_name, title, artist) {
            candidates.push(mid.to_string());
        }
    }
    if candidates.is_empty() {
        for item in items {
            if let Some(mid) = item.get("mid").and_then(|v| v.as_str()) {
                candidates.push(mid.to_string());
            }
        }
    }
    candidates
}

fn provider_qqmusic(
    client: &reqwest::blocking::Client,
    _track_id: &str,
    title: &str,
    artist: &str,
    duration: f64,
) -> Option<LyricsResult> {
    let search_headers = [("Referer", "https://y.qq.com/")];
    let keyword = format!("{} {}", title, artist).trim().to_string();
    let query = format!("w={}&format=json&p=1&n=6", urlencoding::encode(&keyword));
    let songs: Vec<Value> = get_json(
        client,
        &format!("https://c.y.qq.com/soso/fcgi-bin/client_search_cp?{query}"),
        &search_headers,
    )
    .and_then(|search| {
        search
            .get("data")?
            .get("song")?
            .get("list")?
            .as_array()
            .cloned()
    })
    .unwrap_or_default();
    let mut candidates = qq_search_candidates(&songs, title, artist, duration);
    if candidates.is_empty() {
        let smart_url = format!(
            "https://c.y.qq.com/splcloud/fcgi-bin/smartbox_new.fcg?key={}&format=json",
            urlencoding::encode(&keyword)
        );
        if let Some(items) = get_json(client, &smart_url, &search_headers).and_then(|smart| {
            smart
                .get("data")?
                .get("song")?
                .get("itemlist")?
                .as_array()
                .cloned()
        }) {
            candidates = qq_smartbox_candidates(&items, title, artist);
        }
    }
    if candidates.is_empty() {
        return None;
    }
    let lyric_headers = [("Referer", "https://y.qq.com/portal/player.html")];
    for mid in candidates.into_iter().take(2) {
        let url = format!(
            "https://c.y.qq.com/lyric/fcgi-bin/fcg_query_lyric_new.fcg?songmid={}&format=json&nobase64=1",
            urlencoding::encode(&mid)
        );
        let Some(data) = get_json(client, &url, &lyric_headers) else {
            continue;
        };
        let Some(raw) = data.get("lyric").and_then(|v| v.as_str()) else {
            continue;
        };
        let lrc = decode_qq_lyric(raw);
        let lines = parse_lrc(&lrc);
        if has_text(&lines) {
            return make_result("qqmusic", "QQ Music", lines, None);
        }
        let plain = plain_lines(&lrc);
        if has_text(&plain) {
            return make_result("qqmusic", "QQ Music", plain, None);
        }
    }
    None
}

// ---------- 7. Kugou Music ----------

fn provider_kugou(
    client: &reqwest::blocking::Client,
    _track_id: &str,
    title: &str,
    artist: &str,
    duration: f64,
) -> Option<LyricsResult> {
    let query = format!(
        "keyword={}&page=1&pagesize=8",
        urlencoding::encode(&format!("{} {}", title, artist).trim())
    );
    let search = get_json(
        client,
        &format!("http://mobilecdn.kugou.com/api/v3/search/song?{query}"),
        &[],
    )?;
    let info = search
        .get("data")
        .and_then(|d| d.get("info"))
        .and_then(|v| v.as_array())?;
    let nt = normalize(title);
    let na = normalize(artist);
    let first_artist = na.split(' ').next().unwrap_or("");
    let mut picked: Option<(String, String, f64)> = None;
    for item in info {
        let Some(hash) = item.get("hash").and_then(|v| v.as_str()) else {
            continue;
        };
        let filename = str_value(item.get("filename")).unwrap_or("");
        let songname = str_value(item.get("songname")).unwrap_or(filename);
        let singername = str_value(item.get("singername")).unwrap_or("");
        let item_duration = item
            .get("duration")
            .and_then(|v| v.as_f64())
            .unwrap_or(0.0);
        let combined = format!("{} {} {}", filename, songname, singername);
        let norm_combined = normalize(&combined);
        let ok_title = !nt.is_empty() && norm_combined.contains(&nt);
        let ok_artist = na.is_empty()
            || norm_combined.contains(&na)
            || norm_combined.contains(first_artist);
        if ok_title
            && ok_artist
            && duration_matches(item_duration, duration, PROVIDER_DURATION_DIFF)
        {
            picked = Some((hash.to_string(), filename.to_string(), item_duration));
            break;
        }
    }
    if picked.is_none() {
        for item in info {
            if let Some(hash) = item.get("hash").and_then(|v| v.as_str()) {
                let filename = str_value(item.get("filename")).unwrap_or("");
                let item_duration = item.get("duration").and_then(|v| v.as_f64()).unwrap_or(0.0);
                let norm_combined = normalize(filename);
                let ok_title = !nt.is_empty() && norm_combined.contains(&nt);
                let ok_artist = na.is_empty()
                    || norm_combined.contains(&na)
                    || norm_combined.contains(first_artist);
                if ok_title
                    && ok_artist
                    && duration_matches(item_duration, duration, PROVIDER_DURATION_DIFF)
                {
                    picked = Some((hash.to_string(), filename.to_string(), item_duration));
                    break;
                }
            }
        }
    }
    let (hash, filename, item_duration) = picked?;
    let title_artist = format!("{} {}", title, artist);
    let duration_ms = if item_duration > 0.0 {
        (item_duration * 1000.0).round() as i64
    } else {
        0
    };
    let mut words: Vec<String> = vec![
        title_artist.clone(),
        filename.clone(),
        title.to_string(),
    ];
    words.dedup();
    let mut candidate: Option<(String, String)> = None;
    for keyword in words {
        if keyword.trim().is_empty() {
            continue;
        }
        let krcs_query = format!(
            "ver=1&man=yes&client=mobi&keyword={}&duration={duration_ms}&hash={}",
            urlencoding::encode(&keyword),
            urlencoding::encode(&hash)
        );
        let Some(found) = get_json(
            client,
            &format!("https://krcs.kugou.com/search?{krcs_query}"),
            &[],
        ) else {
            continue;
        };
        if let Some(first) = found
            .get("candidates")
            .and_then(|v| v.as_array())
            .and_then(|arr| arr.first())
        {
            if let (Some(id), Some(accesskey)) = (
                first.get("id").and_then(|v| v.as_str()),
                first.get("accesskey").and_then(|v| v.as_str()),
            ) {
                candidate = Some((id.to_string(), accesskey.to_string()));
                break;
            }
        }
    }
    let (id, accesskey) = candidate?;
    let download_url = format!(
        "https://krcs.kugou.com/download?ver=1&client=pc&id={}&accesskey={}&fmt=lrc&charset=utf8",
        urlencoding::encode(&id),
        urlencoding::encode(&accesskey)
    );
    let data = get_json(client, &download_url, &[])?;
    let content = data.get("content").and_then(|v| v.as_str())?;
    let bytes = base64::engine::general_purpose::STANDARD.decode(content).ok()?;
    let lrc = String::from_utf8_lossy(&bytes);
    let lrc = lrc.trim_start_matches('\u{feff}');
    let lines = parse_lrc(lrc);
    if has_text(&lines) {
        return make_result("kugou", "Kugou Music", lines, None);
    }
    None
}

// ---------- 8. Lyrics.ovh (plain) ----------

fn provider_lyricsovh(
    client: &reqwest::blocking::Client,
    _track_id: &str,
    title: &str,
    artist: &str,
    _duration: f64,
) -> Option<LyricsResult> {
    let artist = artist.split(',').next().unwrap_or("").trim();
    let title = clean_title(title);
    if artist.is_empty() || title.is_empty() {
        return None;
    }
    let url = format!(
        "https://api.lyrics.ovh/v1/{}/{}",
        urlencoding::encode(artist),
        urlencoding::encode(&title)
    );
    let data = get_json(client, &url, &[])?;
    let lyrics = data.get("lyrics").and_then(|v| v.as_str())?;
    make_result("lyricsovh", "Lyrics.ovh", plain_lines(lyrics), None)
}

// ---------- new TTML/JSON providers ----------

fn looks_like_ttml(text: &str) -> bool {
    let trimmed = text.trim_start_matches('\u{feff}').trim_start();
    if !trimmed.starts_with('<') {
        return false;
    }
    let head = &trimmed[..trimmed.len().min(4096)];
    head.to_ascii_lowercase().contains("<tt")
}

fn decode_ttml_value(value: &Value, depth: usize) -> Option<String> {
    if depth > 4 {
        return None;
    }
    match value {
        Value::String(text) => {
            let trimmed = text.trim_start_matches('\u{feff}').trim();
            if looks_like_ttml(trimmed) {
                return Some(trimmed.to_string());
            }
            if depth < 4 {
                if let Ok(nested) = serde_json::from_str::<Value>(trimmed) {
                    return decode_ttml_value(&nested, depth + 1);
                }
            }
            None
        }
        Value::Object(map) => {
            for key in ["ttml", "lyrics", "data", "result", "response"] {
                if let Some(child) = map.get(key) {
                    if let Some(found) = decode_ttml_value(child, depth + 1) {
                        return Some(found);
                    }
                }
            }
            None
        }
        _ => None,
    }
}

fn decode_ttml_response(text: &str) -> Option<String> {
    let trimmed = text.trim_start_matches('\u{feff}').trim();
    if trimmed.is_empty() {
        return None;
    }
    if looks_like_ttml(trimmed) {
        return Some(trimmed.to_string());
    }
    let value: Value = serde_json::from_str(trimmed).ok()?;
    decode_ttml_value(&value, 0)
}

fn ttml_result(provider: &str, label: &str, ttml: &str) -> Option<LyricsResult> {
    let lines = crate::lyrics_ttml::parse_ttml(ttml);
    make_result(provider, label, lines, None)
}

fn provider_betterlyrics(
    client: &reqwest::blocking::Client,
    _track_id: &str,
    title: &str,
    artist: &str,
    duration: f64,
) -> Option<LyricsResult> {
    let title = clean_title(title);
    let artist = artist.split(',').next().unwrap_or("").trim().to_string();
    if title.is_empty() || artist.is_empty() {
        return None;
    }
    let mut query = format!(
        "s={}&a={}",
        urlencoding::encode(&title),
        urlencoding::encode(&artist)
    );
    if duration > 0.0 {
        query.push_str(&format!("&d={}", duration.round() as i64));
    }
    for path in ["getLyrics", "kugou/getLyrics"] {
        let url = format!("{BETTERLYRICS}/{path}?{query}");
        let Some(text) = get_text(client, &url, &[("Accept", "application/json")]) else {
            continue;
        };
        let Some(ttml) = decode_ttml_response(&text) else {
            continue;
        };
        if let Some(result) = ttml_result("betterlyrics", "BetterLyrics", &ttml) {
            return Some(result);
        }
    }
    None
}

fn parse_youlyplus_v2(value: &Value) -> Vec<LyricLine> {
    let word_mode = value
        .get("type")
        .and_then(|v| v.as_str())
        .map(|value| value.eq_ignore_ascii_case("word"))
        .unwrap_or(false);
    let Some(items) = value.get("lyrics").and_then(|v| v.as_array()) else {
        return Vec::new();
    };
    let mut out: Vec<LyricLine> = Vec::new();
    for item in items {
        let raw_text = item.get("text").and_then(|v| v.as_str()).unwrap_or("");
        let time_ms = item.get("time").and_then(|v| v.as_f64());
        let dur_ms = item.get("duration").and_then(|v| v.as_f64());
        let mut main_words: Vec<LyricWord> = Vec::new();
        let mut background: Vec<LyricBackground> = Vec::new();
        let mut bg_run: Vec<LyricWord> = Vec::new();
        if word_mode {
            if let Some(syllables) = item.get("syllabus").and_then(|v| v.as_array()) {
                for syllable in syllables {
                    let text = syllable
                        .get("text")
                        .and_then(|v| v.as_str())
                        .unwrap_or("");
                    if text.is_empty() {
                        continue;
                    }
                    let Some(t_ms) = syllable
                        .get("time")
                        .and_then(|v| v.as_f64())
                        .or(time_ms)
                    else {
                        continue;
                    };
                    let d_ms = syllable
                        .get("duration")
                        .and_then(|v| v.as_f64())
                        .or(dur_ms)
                        .filter(|d| *d > 0.0);
                    let word = LyricWord {
                        t: (t_ms / 1000.0).max(0.0),
                        end: d_ms.map(|d| ((t_ms + d) / 1000.0).max(0.0)),
                        text: text.to_string(),
                    };
                    let is_bg = syllable
                        .get("isBackground")
                        .and_then(|v| v.as_bool())
                        .unwrap_or(false);
                    if is_bg {
                        bg_run.push(word);
                    } else {
                        if !bg_run.is_empty() {
                            push_background_group(&mut bg_run, &mut background);
                        }
                        main_words.push(word);
                    }
                }
                if !bg_run.is_empty() {
                    push_background_group(&mut bg_run, &mut background);
                }
            }
        }
        let joined_main: String = main_words.iter().map(|w| w.text.as_str()).collect();
        let text = if !raw_text.trim().is_empty() {
            normalize_line_text(raw_text)
        } else {
            normalize_line_text(&joined_main)
        };
        if text.is_empty() && background.is_empty() {
            continue;
        }
        if !text.is_empty() && is_credit_line(&text) {
            continue;
        }
        let start = time_ms
            .map(|ms| ms / 1000.0)
            .or_else(|| main_words.first().map(|w| w.t));
        let end = start.and_then(|start| {
            dur_ms
                .map(|ms| start + ms / 1000.0)
                .or_else(|| {
                    main_words
                        .last()
                        .and_then(|w| w.end)
                        .filter(|end| *end > start)
                })
                .filter(|end| *end > start)
        });
        let mut line = LyricLine::new(start, text);
        line.end = end;
        line.words = main_words;
        line.background = background;
        out.push(line);
    }
    out.sort_by(|a, b| {
        a.t.unwrap_or(f64::MAX)
            .partial_cmp(&b.t.unwrap_or(f64::MAX))
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    out
}

fn push_background_group(words: &mut Vec<LyricWord>, out: &mut Vec<LyricBackground>) {
    if words.is_empty() {
        return;
    }
    let raw: String = words.iter().map(|w| w.text.as_str()).collect();
    let text = normalize_line_text(&raw);
    let t = words.first().map(|w| w.t).unwrap_or(0.0);
    let end = words.last().and_then(|w| w.end).filter(|e| *e > t);
    let mut group = std::mem::take(words);
    trim_word_edges(&mut group);
    if !text.is_empty() {
        out.push(LyricBackground {
            t,
            end,
            text,
            words: group,
        });
    }
}

fn provider_youlyplus(
    client: &reqwest::blocking::Client,
    _track_id: &str,
    title: &str,
    artist: &str,
    duration: f64,
) -> Option<LyricsResult> {
    let title = clean_title(title);
    let artist = artist.split(',').next().unwrap_or("").trim().to_string();
    if title.is_empty() || artist.is_empty() {
        return None;
    }
    let mut query = format!(
        "title={}&artist={}",
        urlencoding::encode(&title),
        urlencoding::encode(&artist)
    );
    if duration > 0.0 {
        query.push_str(&format!("&duration={}", duration.round() as i64));
    }
    let deadline = Instant::now() + Duration::from_secs(12);
    for base in YOULYPLUS_MIRRORS {
        if Instant::now() >= deadline {
            break;
        }
        let url = format!("{base}v1/ttml/get?{query}");
        let Some(text) = get_text(
            client,
            &url,
            &[("Accept", "application/json"), ("User-Agent", "Divine")],
        ) else {
            continue;
        };
        let trimmed = text.trim_start_matches('\u{feff}').trim();
        let ttml = if trimmed.starts_with('<') {
            Some(trimmed.to_string())
        } else {
            serde_json::from_str::<Value>(trimmed)
                .ok()
                .and_then(|value| {
                    value
                        .get("ttml")
                        .and_then(|v| v.as_str())
                        .map(|s| s.trim().to_string())
                })
                .filter(|s| s.starts_with('<'))
        };
        if let Some(ttml) = ttml {
            if let Some(result) = ttml_result("youlyplus", "YouLyPlus", &ttml) {
                return Some(result);
            }
        }
    }
    for base in YOULYPLUS_MIRRORS {
        if Instant::now() >= deadline {
            break;
        }
        let url = format!("{base}v2/lyrics/get?{query}");
        let Some(text) = get_text(
            client,
            &url,
            &[("Accept", "application/json"), ("User-Agent", "Divine")],
        ) else {
            continue;
        };
        let Some(value) = serde_json::from_str::<Value>(text.trim_start_matches('\u{feff}')).ok()
        else {
            continue;
        };
        let lines = parse_youlyplus_v2(&value);
        if let Some(result) = make_result("youlyplus", "YouLyPlus", lines, None) {
            return Some(result);
        }
    }
    None
}

fn fetch_unison_entry(client: &reqwest::blocking::Client, url: &str) -> Option<Value> {
    let value = get_json(client, url, &[("Accept", "application/json")])?;
    if !value.get("success").and_then(|v| v.as_bool()).unwrap_or(false) {
        return None;
    }
    let data = value.get("data")?;
    if data.is_object() {
        Some(data.clone())
    } else {
        None
    }
}

fn provider_unison(
    client: &reqwest::blocking::Client,
    track_id: &str,
    title: &str,
    artist: &str,
    duration: f64,
) -> Option<LyricsResult> {
    let mut entry = video_id_of(track_id).and_then(|video_id| {
        let url = format!("{UNISON}/lyrics?v={}", urlencoding::encode(video_id));
        fetch_unison_entry(client, &url)
    });
    if entry.is_none() {
        let title = clean_title(title);
        let artist = artist.split(',').next().unwrap_or("").trim().to_string();
        if !title.is_empty() && !artist.is_empty() {
            let mut url = format!(
                "{UNISON}/lyrics?song={}&artist={}",
                urlencoding::encode(&title),
                urlencoding::encode(&artist)
            );
            if duration > 0.0 {
                url.push_str(&format!("&duration={}", duration.round() as i64));
            }
            entry = fetch_unison_entry(client, &url);
        }
    }
    let data = entry?;
    if data
        .get("hidden")
        .and_then(|v| v.as_bool())
        .unwrap_or(false)
    {
        return None;
    }
    let lyrics = data
        .get("lyrics")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|value| !value.is_empty())?;
    let format = data
        .get("format")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    let sync_type = data
        .get("syncType")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    let lines = if lyrics.starts_with('<') && looks_like_ttml(lyrics)
        || format.contains("ttml")
    {
        crate::lyrics_ttml::parse_ttml(lyrics)
    } else if lyrics.contains('[') && lyrics.contains('<') && sync_type.contains("word") {
        let rich = parse_rich_lrc(lyrics);
        if has_text(&rich) {
            rich
        } else {
            parse_lrc(lyrics)
        }
    } else if lyrics.contains('[') {
        let parsed = parse_lrc(lyrics);
        if has_text(&parsed) {
            parsed
        } else {
            plain_lines(lyrics)
        }
    } else {
        plain_lines(lyrics)
    };
    make_result("unison", "Unison", lines, None)
}

fn lrcred_clean_title(title: &str) -> String {
    let mut out = String::with_capacity(title.len());
    let mut depth = 0usize;
    for ch in title.chars() {
        match ch {
            '(' | '[' | '【' => depth += 1,
            ')' | ']' | '】' => {
                if depth > 0 {
                    depth -= 1;
                }
            }
            _ if depth == 0 => out.push(ch),
            _ => {}
        }
    }
    let trimmed = out.trim();
    let mut result = trimmed.split(" - ").next().unwrap_or(trimmed).trim().to_string();
    let lower = result.to_ascii_lowercase();
    for marker in [" feat.", " feat ", " ft.", " ft ", " featuring "] {
        if let Some(idx) = lower.find(marker) {
            result = result[..idx].trim().to_string();
            break;
        }
    }
    if result.is_empty() {
        title.trim().to_string()
    } else {
        result
    }
}

fn lrcred_normalize(value: &str) -> String {
    value
        .chars()
        .flat_map(|ch| ch.to_lowercase())
        .filter(|ch| !('\u{0300}'..='\u{036f}').contains(ch))
        .filter(|ch| ch.is_alphanumeric())
        .collect()
}

fn lrcred_primary_artist(artist: &str) -> String {
    let first = artist
        .split([',', '&', '/'])
        .next()
        .unwrap_or(artist)
        .trim();
    let mut kept: Vec<&str> = Vec::new();
    for token in first.split_whitespace() {
        let lower = token.to_ascii_lowercase();
        if matches!(
            lower.as_str(),
            "feat." | "feat" | "ft." | "ft" | "featuring" | "and" | "x" | "with"
        ) {
            break;
        }
        kept.push(token);
    }
    if kept.is_empty() {
        first.to_string()
    } else {
        kept.join(" ")
    }
}

fn lrcred_split_artists(artist: &str) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for chunk in artist.split([',', '&', '/']) {
        let mut kept: Vec<&str> = Vec::new();
        for token in chunk.split_whitespace() {
            let lower = token.to_ascii_lowercase();
            if matches!(
                lower.as_str(),
                "feat." | "feat" | "ft." | "ft" | "featuring" | "and" | "x" | "with"
            ) {
                break;
            }
            kept.push(token);
        }
        let normalized = lrcred_normalize(&kept.join(" "));
        if !normalized.is_empty() && !out.contains(&normalized) {
            out.push(normalized);
        }
    }
    out
}

fn lrcred_artist_matches(wanted: &[String], candidate: &str) -> bool {
    let joined = lrcred_normalize(candidate);
    if wanted.iter().any(|artist| joined.contains(artist)) {
        return true;
    }
    let candidates = lrcred_split_artists(candidate);
    wanted.iter().any(|artist| {
        candidates
            .iter()
            .any(|candidate| candidate.contains(artist) || artist.contains(candidate))
    })
}

fn valid_isrc(value: &str) -> bool {
    value.len() == 12
        && value
            .bytes()
            .all(|byte| byte.is_ascii_uppercase() || byte.is_ascii_digit())
}

fn provider_lrcred(
    client: &reqwest::blocking::Client,
    _track_id: &str,
    title: &str,
    artist: &str,
    duration: f64,
) -> Option<LyricsResult> {
    let query_title = lrcred_clean_title(title);
    let query_artist = lrcred_primary_artist(artist);
    if query_title.is_empty() || query_artist.is_empty() {
        return None;
    }
    let query = format!("{} {}", query_title, query_artist).trim().to_string();
    let url = format!("{LRCRED}/search.json?q={}", urlencoding::encode(&query));
    let data = get_json(
        client,
        &url,
        &[("Accept", "application/json"), ("User-Agent", UA)],
    )?;
    let hits = data.get("hits").and_then(|v| v.as_array())?;
    let wanted_title = lrcred_normalize(&query_title);
    let wanted_artists = lrcred_split_artists(artist);
    if wanted_title.is_empty() || wanted_artists.is_empty() {
        return None;
    }
    let mut ranked: Vec<(i32, bool, f64, String)> = Vec::new();
    for hit in hits {
        let Some(isrc) = hit.get("isrc").and_then(|v| v.as_str()) else {
            continue;
        };
        if !valid_isrc(isrc) {
            continue;
        }
        let hit_title = hit.get("title").and_then(|v| v.as_str()).unwrap_or("");
        let candidate_title = lrcred_normalize(&lrcred_clean_title(hit_title));
        let title_score = if candidate_title == wanted_title {
            2
        } else if !candidate_title.is_empty()
            && (candidate_title.contains(&wanted_title) || wanted_title.contains(&candidate_title))
        {
            1
        } else {
            0
        };
        if title_score == 0 {
            continue;
        }
        let hit_artist = hit.get("artist").and_then(|v| v.as_str()).unwrap_or("");
        if !lrcred_artist_matches(&wanted_artists, hit_artist) {
            continue;
        }
        let delta = if duration > 0.0 {
            match hit.get("duration").and_then(|v| v.as_f64()) {
                Some(hit_duration) => {
                    let delta = (hit_duration - duration).abs();
                    if delta > MAX_DURATION_DIFF {
                        continue;
                    }
                    delta
                }
                None => f64::MAX,
            }
        } else {
            f64::MAX
        };
        let by_model = hit
            .get("byModel")
            .and_then(|v| v.as_bool())
            .unwrap_or(false);
        if !ranked.iter().any(|(_, _, _, existing)| existing == isrc) {
            ranked.push((title_score, by_model, delta, isrc.to_string()));
        }
    }
    ranked.sort_by(|a, b| {
        b.0.cmp(&a.0)
            .then_with(|| a.1.cmp(&b.1))
            .then_with(|| a.2.partial_cmp(&b.2).unwrap_or(std::cmp::Ordering::Equal))
    });
    for (_, _, _, isrc) in ranked.into_iter().take(3) {
        let url = format!("{LRCRED}/s/{isrc}.ttml");
        let Some(text) = get_text(
            client,
            &url,
            &[
                ("Accept", "application/ttml+xml, application/xml, text/xml"),
                ("User-Agent", UA),
            ],
        ) else {
            continue;
        };
        if let Some(result) = ttml_result("lrc_red", "lrc.red", &text) {
            return Some(result);
        }
    }
    None
}

fn provider_binimum(
    client: &reqwest::blocking::Client,
    _track_id: &str,
    title: &str,
    artist: &str,
    duration: f64,
) -> Option<LyricsResult> {
    let title = title.trim();
    let artist = artist.trim();
    if title.is_empty() || artist.is_empty() {
        return None;
    }
    let mut url = format!(
        "{BINIMUM}?track={}&artist={}",
        urlencoding::encode(title),
        urlencoding::encode(artist)
    );
    if duration > 0.0 {
        url.push_str(&format!("&duration={}", duration.round() as i64));
    }
    let data = get_json(client, &url, &[("Accept", "application/json")])?;
    let results = data.get("results").and_then(|v| v.as_array())?;
    let mut ranked: Vec<(bool, f64, String)> = Vec::new();
    for item in results {
        let Some(link) = item.get("lyricsUrl").and_then(|v| v.as_str()) else {
            continue;
        };
        if !link.starts_with("https://") {
            continue;
        }
        let word = item
            .get("timing_type")
            .and_then(|v| v.as_str())
            .map(|value| value.eq_ignore_ascii_case("word"))
            .unwrap_or(false);
        let delta = if duration > 0.0 {
            item.get("duration")
                .and_then(|v| v.as_f64())
                .map(|item_duration| (item_duration - duration).abs())
                .unwrap_or(f64::MAX)
        } else {
            f64::MAX
        };
        if !ranked.iter().any(|(_, _, existing)| existing == link) {
            ranked.push((word, delta, link.to_string()));
        }
    }
    ranked.sort_by(|a, b| {
        b.0.cmp(&a.0)
            .then_with(|| a.1.partial_cmp(&b.1).unwrap_or(std::cmp::Ordering::Equal))
    });
    for (_, _, link) in ranked.into_iter().take(2) {
        let Some(text) = get_text(
            client,
            &link,
            &[("Accept", "application/ttml+xml, application/xml, text/xml")],
        ) else {
            continue;
        };
        if let Some(result) = ttml_result("bini_lyrics", "Binimum", &text) {
            return Some(result);
        }
    }
    None
}

fn find_megalobiz_download_path(html: &str) -> Option<String> {
    for quote in ['"', '\''] {
        let needle = format!("{quote}/lrc/maker/download/");
        if let Some(idx) = html.find(&needle) {
            let rest = &html[idx + 1..];
            if let Some(end) = rest.find(quote) {
                return Some(rest[..end].to_string());
            }
        }
    }
    None
}

fn extract_megalobiz_lrc(html: &str) -> String {
    let mut search_from = 0usize;
    while let Some(rel) = html[search_from..].find("id=") {
        let idx = search_from + rel;
        let rest = &html[idx + 3..];
        let Some(quote) = rest.chars().next() else {
            break;
        };
        if quote != '"' && quote != '\'' {
            search_from = idx + 3;
            continue;
        }
        let Some(end_quote) = rest[1..].find(quote) else {
            break;
        };
        let id_value = &rest[1..1 + end_quote];
        if id_value.starts_with("lrc_") && id_value.ends_with("_details") {
            if let Some(tag_end) = rest.find('>') {
                let content_start = idx + 3 + tag_end + 1;
                if let Some(close_rel) = html[content_start..].find("</span>") {
                    return html[content_start..content_start + close_rel].to_string();
                }
            }
        }
        search_from = idx + 3;
    }
    html.to_string()
}

fn strip_html_tags(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    let mut in_tag = false;
    for ch in value.chars() {
        match ch {
            '<' => in_tag = true,
            '>' if in_tag => in_tag = false,
            _ if !in_tag => out.push(ch),
            _ => {}
        }
    }
    out
}

fn decode_megalobiz_text(raw: &str) -> String {
    let mut text = raw
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&amp;", "&")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&apos;", "'")
        .replace("&nbsp;", " ");
    for br in ["<br>", "<br/>", "<br />", "<BR>", "<BR/>", "<BR />"] {
        text = text.replace(br, "\n");
    }
    strip_html_tags(&text).trim().to_string()
}

fn provider_megalobiz(
    client: &reqwest::blocking::Client,
    _track_id: &str,
    title: &str,
    artist: &str,
    _duration: f64,
) -> Option<LyricsResult> {
    let query = format!("{} {}", artist.trim(), title.trim()).trim().to_string();
    if query.is_empty() {
        return None;
    }
    let search_url = format!("{MEGALOBIZ}/searchall?qry={}", urlencoding::encode(&query));
    let search_html = get_text(client, &search_url, &[("User-Agent", MEGALOBIZ_UA)])?;
    let path = find_megalobiz_download_path(&search_html)?;
    let detail_url = format!("{MEGALOBIZ}{path}");
    let detail_html = get_text(client, &detail_url, &[("User-Agent", MEGALOBIZ_UA)])?;
    let raw = extract_megalobiz_lrc(&detail_html);
    let text = decode_megalobiz_text(&raw);
    if text.is_empty() {
        return None;
    }
    let lines = if text.contains('[') && text.contains(':') {
        let parsed = parse_lrc(&text);
        if has_text(&parsed) {
            parsed
        } else {
            plain_lines(&text)
        }
    } else {
        plain_lines(&text)
    };
    make_result("megalobiz", "Megalobiz", lines, None)
}

// ---------- public API ----------

fn has_word_sync(result: &LyricsResult) -> bool {
    result.lines.iter().any(|line| {
        !line.words.is_empty()
            || line
                .background
                .iter()
                .any(|group| !group.words.is_empty())
    })
}

fn synced_outranks(
    candidate_idx: usize,
    candidate_words: bool,
    best_idx: usize,
    best_words: bool,
    prioritize_word_sync: bool,
) -> bool {
    if prioritize_word_sync && candidate_words != best_words {
        candidate_words
    } else {
        candidate_idx < best_idx
    }
}

fn fetch_lyrics_selected(
    track_id: &str,
    title: &str,
    artist: &str,
    duration_seconds: f64,
    selected: &[&'static str],
    prioritize_word_sync: bool,
) -> Option<LyricsResult> {
    let funcs: Vec<ProviderFn> = selected
        .iter()
        .filter_map(|id| {
            PROVIDERS
                .iter()
                .find(|(provider_id, _, _)| provider_id == id)
                .map(|(_, _, func)| *func)
        })
        .collect();
    if funcs.is_empty() {
        return None;
    }
    let client = client();
    let (tx, rx) = mpsc::channel::<(usize, Option<LyricsResult>)>();
    for (idx, func) in funcs.iter().enumerate() {
        let func = *func;
        let tx = tx.clone();
        let client = client.clone();
        let track_id = track_id.to_string();
        let title = title.to_string();
        let artist = artist.to_string();
        std::thread::spawn(move || {
            let result = func(&client, &track_id, &title, &artist, duration_seconds);
            let _ = tx.send((idx, result));
        });
    }
    drop(tx);

    let total = funcs.len();
    let mut pending = total;
    let mut answered = vec![false; total];
    let mut best_synced: Option<(usize, bool, LyricsResult)> = None;
    let mut plain_fallback: Option<(usize, LyricsResult)> = None;
    let mut deadline: Option<Instant> = None;
    while pending > 0 {
        let received = match deadline {
            Some(limit) => {
                let remaining = limit.saturating_duration_since(Instant::now());
                if remaining.is_zero() {
                    break;
                }
                match rx.recv_timeout(remaining) {
                    Ok(value) => Some(value),
                    Err(mpsc::RecvTimeoutError::Timeout) => break,
                    Err(mpsc::RecvTimeoutError::Disconnected) => None,
                }
            }
            None => match rx.recv() {
                Ok(value) => Some(value),
                Err(_) => None,
            },
        };
        let Some((idx, maybe_result)) = received else {
            break;
        };
        pending -= 1;
        answered[idx] = true;
        let Some(result) = maybe_result else {
            continue;
        };
        if result.synced {
            let words = has_word_sync(&result);
            let replace = match &best_synced {
                Some((best_idx, best_words, _)) => synced_outranks(
                    idx,
                    words,
                    *best_idx,
                    *best_words,
                    prioritize_word_sync,
                ),
                None => true,
            };
            if replace {
                best_synced = Some((idx, words, result));
            }
            if deadline.is_none() {
                deadline = Some(Instant::now() + Duration::from_millis(2000));
            }
            let ready = best_synced.as_ref().is_some_and(|(best_idx, best_words, _)| {
                (!prioritize_word_sync || *best_words)
                    && answered[..*best_idx].iter().all(|done| *done)
            });
            if ready {
                return best_synced.map(|(_, _, result)| result);
            }
        } else {
            let replace = plain_fallback
                .as_ref()
                .map(|(best_idx, _)| idx < *best_idx)
                .unwrap_or(true);
            if replace {
                plain_fallback = Some((idx, force_plain(result)));
            }
        }
    }
    best_synced
        .map(|(_, _, result)| result)
        .or_else(|| plain_fallback.map(|(_, result)| result))
}

pub fn fetch_lyrics_with_provider(
    track_id: &str,
    title: &str,
    artist: &str,
    duration_seconds: f64,
    provider: Option<&str>,
) -> Option<LyricsResult> {
    if let Some(wanted) = provider.map(str::trim).filter(|p| !p.is_empty()) {
        let (_, _, func) = PROVIDERS.iter().find(|(id, _, _)| *id == wanted)?;
        let client = client();
        return func(&client, track_id, title, artist, duration_seconds);
    }
    let selected: Vec<&'static str> = PROVIDERS.iter().map(|(id, _, _)| *id).collect();
    fetch_lyrics_selected(track_id, title, artist, duration_seconds, &selected, true)
}

pub fn fetch_lyrics_with_options(
    track_id: &str,
    title: &str,
    artist: &str,
    duration_seconds: f64,
    enabled: &[String],
    order: &[String],
    prioritize_syllable_sync: bool,
) -> Option<LyricsResult> {
    let selected = ordered_provider_ids(enabled, order);
    fetch_lyrics_selected(
        track_id,
        title,
        artist,
        duration_seconds,
        &selected,
        prioritize_syllable_sync,
    )
}

pub fn fetch_lyrics(
    track_id: &str,
    title: &str,
    artist: &str,
    duration_seconds: f64,
) -> Option<LyricsResult> {
    fetch_lyrics_with_provider(track_id, title, artist, duration_seconds, None)
}

pub fn fetch_lyrics_options(
    track_id: &str,
    title: &str,
    artist: &str,
    duration_seconds: f64,
) -> Vec<LyricsResult> {
    fetch_lyrics_options_stream(track_id, title, artist, duration_seconds, |_| {})
}

/// Queries every provider with bounded wait and invokes `on_result` as each
/// provider answers. The returned list preserves provider priority order.
pub fn fetch_lyrics_options_stream<F>(
    track_id: &str,
    title: &str,
    artist: &str,
    duration_seconds: f64,
    mut on_result: F,
) -> Vec<LyricsResult>
where
    F: FnMut(&LyricsResult),
{
    let client = client_with_timeout(OPTIONS_REQUEST_TIMEOUT);
    let total = PROVIDERS.len();
    let (tx, rx) = mpsc::channel::<(usize, Option<LyricsResult>)>();
    for (idx, (_, _, func)) in PROVIDERS.iter().enumerate() {
        let tx = tx.clone();
        let client = client.clone();
        let track_id = track_id.to_string();
        let title = title.to_string();
        let artist = artist.to_string();
        std::thread::spawn(move || {
            let result = func(&client, &track_id, &title, &artist, duration_seconds);
            let _ = tx.send((idx, result));
        });
    }
    drop(tx);

    let started = Instant::now();
    let hard_deadline = started + OPTIONS_MAX_WAIT;
    let mut settle_deadline: Option<Instant> = None;
    let mut pending = total;
    let mut results: Vec<Option<LyricsResult>> = (0..total).map(|_| None).collect();
    while pending > 0 {
        let deadline = settle_deadline
            .map(|settle| settle.min(hard_deadline))
            .unwrap_or(hard_deadline);
        let remaining = deadline.saturating_duration_since(Instant::now());
        if remaining.is_zero() {
            break;
        }
        let received = match rx.recv_timeout(remaining) {
            Ok(value) => value,
            Err(mpsc::RecvTimeoutError::Timeout) => break,
            Err(mpsc::RecvTimeoutError::Disconnected) => break,
        };
        let (idx, maybe_result) = received;
        pending -= 1;
        if let Some(result) = maybe_result {
            if settle_deadline.is_none() {
                settle_deadline = Some(Instant::now() + OPTIONS_SETTLE_GRACE);
            }
            on_result(&result);
            results[idx] = Some(result);
        }
    }
    results.into_iter().flatten().collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;
    use std::sync::atomic::{AtomicU64, Ordering};

    static TEMP_COUNTER: AtomicU64 = AtomicU64::new(0);

    fn temp_file(extension: &str) -> PathBuf {
        let unique = TEMP_COUNTER.fetch_add(1, Ordering::Relaxed);
        std::env::temp_dir().join(format!(
            "divine-lyrics-{}-{}.{}",
            std::process::id(),
            unique,
            extension
        ))
    }

    fn syncsafe_bytes(value: usize) -> [u8; 4] {
        [
            ((value >> 21) & 0x7f) as u8,
            ((value >> 14) & 0x7f) as u8,
            ((value >> 7) & 0x7f) as u8,
            (value & 0x7f) as u8,
        ]
    }

    fn id3v23_uslt_tag(language: &str, text: &str) -> Vec<u8> {
        let mut payload = Vec::new();
        payload.push(3u8);
        let mut lang = [b' '; 3];
        for (slot, byte) in lang.iter_mut().zip(language.bytes()) {
            *slot = byte;
        }
        payload.extend_from_slice(&lang);
        payload.push(0u8);
        payload.extend_from_slice(text.as_bytes());
        let mut frame = Vec::new();
        frame.extend_from_slice(b"USLT");
        frame.extend_from_slice(&(payload.len() as u32).to_be_bytes());
        frame.extend_from_slice(&[0, 0]);
        frame.extend_from_slice(&payload);
        let mut tag = Vec::new();
        tag.extend_from_slice(b"ID3");
        tag.extend_from_slice(&[3, 0]);
        tag.push(0);
        tag.extend_from_slice(&syncsafe_bytes(frame.len()));
        tag.extend_from_slice(&frame);
        tag
    }

    #[test]
    fn embedded_parse_timed_lrc_handles_stamps_and_metadata() {
        let text = "[ar:Someone]\n[ti:Title]\n[00:01.50][00:12.250]Hello\n[00:05]World\nplain line";
        let result = parse_embedded_text(text).expect("embedded result");
        assert_eq!(result.provider, "embedded");
        assert_eq!(result.label, "Embedded lyrics");
        assert_eq!(result.source.as_deref(), Some("local file"));
        assert!(result.synced);
        assert_eq!(result.lines.len(), 3);
        assert_eq!(result.lines[0].t, Some(1.5));
        assert_eq!(result.lines[0].text, "Hello");
        assert_eq!(result.lines[1].t, Some(5.0));
        assert_eq!(result.lines[1].text, "World");
        assert_eq!(result.lines[2].t, Some(12.25));
        assert_eq!(result.lines[2].text, "Hello");
        assert_eq!(result.lines[0].end, Some(5.0));
        assert_eq!(result.lines[1].end, Some(12.25));
    }

    #[test]
    fn embedded_parse_plain_text_is_unsynced() {
        let result = parse_embedded_text("First line\n\nSecond line\nThird line").expect("result");
        assert!(!result.synced);
        assert_eq!(result.lines.len(), 3);
        assert!(result.lines.iter().all(|line| line.t.is_none()));
        assert_eq!(result.lines[0].text, "First line");
        assert_eq!(result.lines[2].text, "Third line");
    }

    #[test]
    fn embedded_reads_id3v23_uslt_lyrics() {
        let path = temp_file("mp3");
        let tag = id3v23_uslt_tag("eng", "[00:10.00]Hello\n[00:20.50]World");
        std::fs::write(&path, &tag).expect("write temp file");
        let result = read_embedded_lyrics(path.to_str().expect("path")).expect("embedded lyrics");
        let _ = std::fs::remove_file(&path);
        assert_eq!(result.provider, "embedded");
        assert_eq!(result.label, "Embedded lyrics");
        assert_eq!(result.source.as_deref(), Some("local file"));
        assert!(result.synced);
        assert_eq!(result.lines.len(), 2);
        assert_eq!(result.lines[0].t, Some(10.0));
        assert_eq!(result.lines[0].text, "Hello");
        assert_eq!(result.lines[1].t, Some(20.5));
        assert_eq!(result.lines[1].text, "World");
    }

    #[test]
    fn embedded_extracts_vorbis_and_mp4_lyrics() {
        let vorbis = b"\x08\x00\x00\x00LYRICS=Plain vorbis line\x00TITLE=Song";
        assert_eq!(extract_vorbis_lyrics(vorbis), vec!["Plain vorbis line"]);
        let unsynced = b"UNSYNCEDLYRICS=Other line\n";
        assert_eq!(extract_vorbis_lyrics(unsynced), vec!["Other line"]);
        let spaced = b"UNSYNCED LYRICS=Spaced line\x00";
        assert_eq!(extract_vorbis_lyrics(spaced), vec!["Spaced line"]);

        let payload = b"MP4 lyrics line";
        let atom_size = (16 + payload.len()) as u32;
        let mut mp4 = Vec::new();
        mp4.extend_from_slice(&[(32 + payload.len()) as u8]);
        mp4.extend_from_slice(b"\xa9lyr");
        mp4.extend_from_slice(&atom_size.to_be_bytes());
        mp4.extend_from_slice(b"data");
        mp4.extend_from_slice(&[0, 0, 0, 1]);
        mp4.extend_from_slice(&[0, 0, 0, 0]);
        mp4.extend_from_slice(payload);
        assert_eq!(
            extract_mp4_lyrics(&mp4),
            vec!["MP4 lyrics line"]
        );
    }

    #[test]
    fn apply_translated_texts_updates_lines_and_background_groups() {
        let synthetic = r#"[[["你好\n","Hello\n",null,null,10],["哦\n","ooh\n",null,null,10],["世界","World",null,null,10]],null,"en"]"#;
        let value: Value = serde_json::from_str(synthetic).expect("json");
        let joined = translated_chunks(&value).expect("chunks");
        let mut result = LyricsResult {
            provider: "test".to_string(),
            label: "Test".to_string(),
            synced: true,
            source: None,
            lines: vec![
                LyricLine {
                    t: Some(1.0),
                    end: Some(2.0),
                    text: "Hello".to_string(),
                    words: vec![LyricWord {
                        t: 1.0,
                        end: Some(1.5),
                        text: "Hello".to_string(),
                    }],
                    background: vec![LyricBackground {
                        t: 1.2,
                        end: Some(1.8),
                        text: "ooh".to_string(),
                        words: vec![LyricWord {
                            t: 1.2,
                            end: Some(1.4),
                            text: "ooh".to_string(),
                        }],
                    }],
                },
                LyricLine {
                    t: Some(3.0),
                    end: Some(4.0),
                    text: "World".to_string(),
                    words: vec![LyricWord {
                        t: 3.0,
                        end: Some(3.5),
                        text: "World".to_string(),
                    }],
                    background: Vec::new(),
                },
            ],
        };
        assert!(apply_translated_texts(&mut result, 3, &joined));
        assert_eq!(result.lines[0].text, "你好");
        assert_eq!(result.lines[0].background[0].text, "哦");
        assert_eq!(result.lines[1].text, "世界");
        assert!(result.lines[0].words.is_empty());
        assert!(result.lines[0].background[0].words.is_empty());
        assert!(result.lines[1].words.is_empty());
        assert_eq!(result.lines[0].t, Some(1.0));
        assert_eq!(result.lines[0].end, Some(2.0));
        assert_eq!(result.lines[0].background[0].t, 1.2);
        assert_eq!(result.lines[1].t, Some(3.0));
        assert_eq!(result.lines[1].end, Some(4.0));
        assert!(result.synced);

        let mut untouched = result.clone();
        assert!(!apply_translated_texts(&mut untouched, 2, "only one"));
        assert_eq!(untouched.lines[0].text, "你好");
        assert!(!translate_lyrics_result(&mut untouched, "  "));
        assert_eq!(untouched.lines[0].text, "你好");
    }

    #[test]
    fn parse_lrc_attaches_parenthetical_background() {
        let lines = parse_lrc(
            "[00:10.00]Main line (ooh yeah)\n[00:12.00](background only)\n[00:20.00]Next",
        );
        assert_eq!(lines.len(), 2);
        assert_eq!(lines[0].text, "Main line");
        assert_eq!(lines[0].end, Some(12.0));
        assert_eq!(lines[0].background.len(), 2);
        assert_eq!(lines[0].background[0].text, "ooh yeah");
        assert_eq!(lines[0].background[1].text, "background only");
        assert_eq!(lines[0].background[1].t, 12.0);
        assert_eq!(lines[1].text, "Next");
    }

    #[test]
    fn parse_yrc_splits_background_vocals() {
        let yrc = "[1000,3000](1000,500,0)Hello (1500,500,0)world(2000,0,0)（(2000,300,0)ooh (2300,300,0)ah(2600,0,0)）";
        let lines = parse_yrc(yrc);
        assert_eq!(lines.len(), 1);
        let line = &lines[0];
        assert_eq!(line.t, Some(1.0));
        assert_eq!(line.end, Some(4.0));
        assert_eq!(line.text, "Hello world");
        assert!(!line.words.is_empty());
        assert_eq!(line.words[0].text, "Hello ");
        assert_eq!(line.background.len(), 1);
        assert_eq!(line.background[0].text, "ooh ah");
        assert_eq!(line.background[0].words.len(), 2);
        assert_eq!(line.background[0].words[0].text, "ooh ");
        assert_eq!(line.background[0].words[1].text, "ah");
    }

    #[test]
    fn parse_yrc_filters_credit_lines() {
        let yrc = "[0,1000](0,1000,0) 作词 : Someone\n[1000,1000](1000,500,0)La (1500,500,0)la";
        let lines = parse_yrc(yrc);
        assert_eq!(lines.len(), 1);
        assert_eq!(lines[0].text, "La la");
        assert_eq!(lines[0].words.len(), 2);
    }

    #[test]
    fn parse_lrc_handles_multiple_stamps_and_offset() {
        let lines = parse_lrc("[offset:500]\n[00:01.00][00:02.50]hello\n[ar:x]\n[00:03.00]world");
        assert_eq!(lines.len(), 3);
        assert!((lines[0].t.unwrap() - 1.5).abs() < 1e-6);
        assert!((lines[1].t.unwrap() - 3.0).abs() < 1e-6);
        assert_eq!(lines[2].text, "world");
    }

    #[test]
    fn clean_title_strips_feature_tags() {
        assert_eq!(clean_title("Trees (feat. Someone) [Remix]"), "Trees");
        assert_eq!(clean_title("Hello (Live)"), "Hello");
    }

    #[test]
    fn zing_signature_is_stable() {
        let sig = zing_sign("/api/v2/search/multi", "ctime=1700000000version=1.6.34");
        assert_eq!(sig.len(), 128);
    }

    #[test]
    fn parse_rich_lrc_builds_word_timed_lines() {
        let rich = "[00:16.13] <00:16.13>Let <00:16.55>me <00:17.00>know\n[00:19.50] <00:19.50>When";
        let lines = parse_rich_lrc(rich);
        assert_eq!(lines.len(), 2);
        assert_eq!(lines[0].text, "Let me know");
        assert_eq!(lines[0].end, Some(19.5));
        assert_eq!(lines[0].words.len(), 3);
        assert!((lines[0].words[0].t - 16.13).abs() < 1e-6);
        assert!((lines[0].words[1].t - 16.55).abs() < 1e-6);
        assert!((lines[0].words[2].t - 17.0).abs() < 1e-6);
        assert_eq!(lines[0].words[2].end, Some(19.5));
        assert_eq!(lines[1].text, "When");
    }

    #[test]
    fn provider_catalog_marks_word_sync_sources() {
        let catalog = provider_catalog();
        assert_eq!(catalog.len(), PROVIDERS.len());
        assert!(catalog.iter().find(|p| p.id == "netease").unwrap().word_sync);
        assert!(catalog.iter().find(|p| p.id == "simpmusic").unwrap().word_sync);
        assert!(catalog.iter().find(|p| p.id == "zing").unwrap().word_sync);
        assert!(!catalog.iter().find(|p| p.id == "lrclib").unwrap().word_sync);
    }

    #[test]
    fn provider_catalog_matches_settings_ids() {
        let ids = provider_ids();
        assert_eq!(ids, divine_core::settings::LYRICS_SOURCE_ORDER.to_vec());
        let catalog_ids: Vec<&str> = provider_catalog().into_iter().map(|p| p.id).collect();
        assert_eq!(catalog_ids, ids);
    }

    #[test]
    fn ordered_provider_ids_supports_reported_toggles() {
        let enabled: Vec<String> = ["zing", "netease", "qqmusic", "lyricsovh"]
            .into_iter()
            .map(str::to_string)
            .collect();
        let order: Vec<String> = ["lyricsovh", "qqmusic", "netease", "zing"]
            .into_iter()
            .map(str::to_string)
            .collect();
        assert_eq!(
            ordered_provider_ids(&enabled, &order),
            vec!["lyricsovh", "qqmusic", "netease", "zing"]
        );
    }

    #[test]
    fn synced_outranks_prefers_word_sync_then_priority() {
        assert!(synced_outranks(4, true, 1, false, true));
        assert!(!synced_outranks(4, false, 1, true, true));
        assert!(synced_outranks(1, false, 4, false, true));
        assert!(synced_outranks(1, true, 4, true, true));
        assert!(synced_outranks(1, false, 4, true, false));
        assert!(!synced_outranks(5, false, 2, false, false));
    }

    #[test]
    fn qq_candidates_match_search_and_smartbox_results() {
        let songs = vec![
            serde_json::json!({"songmid":"bad","songname":"Other","singer":[{"name":"X"}],"interval":200}),
            serde_json::json!({"songmid":"good","songname":"Bohemian Rhapsody","singer":[{"name":"Queen"}],"interval":355}),
        ];
        assert_eq!(
            qq_search_candidates(&songs, "Bohemian Rhapsody", "Queen", 355.0),
            vec!["good"]
        );
        let smart = vec![serde_json::json!({"mid":"m1","name":"Bohemian Rhapsody","singer":"Queen"})];
        assert_eq!(
            qq_smartbox_candidates(&smart, "Bohemian Rhapsody", "Queen"),
            vec!["m1"]
        );
    }

    #[test]
    fn ordered_provider_ids_honors_enabled_and_priority() {
        let enabled = vec!["lrclib".to_string(), "kugou".to_string(), "bogus".to_string()];
        let order = vec![
            "kugou".to_string(),
            "netease".to_string(),
            "lrclib".to_string(),
            "lyricsovh".to_string(),
        ];
        let ordered = ordered_provider_ids(&enabled, &order);
        assert_eq!(ordered, vec!["kugou", "lrclib"]);
        assert_eq!(
            ordered_provider_ids(&[], &["lyricsovh".to_string()]),
            provider_ids()
                .into_iter()
                .filter(|id| *id == "lyricsovh")
                .chain(
                    provider_ids()
                        .into_iter()
                        .filter(|id| *id != "lyricsovh")
                )
                .collect::<Vec<_>>()
        );
        assert!(ordered_provider_ids(&["bogus".to_string()], &[]).is_empty());
    }

    #[test]
    fn offset_lyrics_clamps_at_zero_and_shifts_words() {
        let mut result = LyricsResult {
            provider: "test".to_string(),
            label: "Test".to_string(),
            synced: true,
            source: None,
            lines: vec![LyricLine {
                t: Some(10.0),
                end: Some(12.0),
                text: "hello".to_string(),
                words: vec![LyricWord {
                    t: 10.5,
                    end: Some(11.0),
                    text: "hello".to_string(),
                }],
                background: vec![],
            }],
        };
        offset_lyrics(&mut result, 500);
        assert!((result.lines[0].t.unwrap() - 10.5).abs() < 1e-9);
        assert!((result.lines[0].words[0].t - 11.0).abs() < 1e-9);
        offset_lyrics(&mut result, -20_000);
        assert_eq!(result.lines[0].t, Some(0.0));
        assert_eq!(result.lines[0].end, Some(0.0));
        assert_eq!(result.lines[0].words[0].t, 0.0);
    }

    #[test]
    fn parse_ttml_builds_words_and_backgrounds() {
        let ttml = r#"<?xml version="1.0" encoding="UTF-8"?>
<tt xmlns="http://www.w3.org/ns/ttml" xmlns:ttm="http://www.w3.org/ns/ttml#metadata" xmlns:itunes="http://music.apple.com/lyric-ttml-internal" itunes:timing="Word" xml:lang="en">
  <head><metadata><ttm:agent type="person" xml:id="v1"><ttm:name type="full">Artist</ttm:name></ttm:agent></metadata></head>
  <body dur="0:03:00.000">
    <div>
      <p begin="0:00:10.000" end="0:00:14.000" itunes:key="L1" ttm:agent="v1">
        <span begin="0:00:10.000" end="0:00:10.500">Hello</span> <span begin="0:00:10.500" end="0:00:11.000">world</span>
        <span ttm:role="x-bg"><span begin="0:00:11.000" end="0:00:12.000">(ooh</span><span begin="0:00:12.000" end="0:00:13.000"> yeah)</span></span>
      </p>
      <p begin="0:00:14.000" end="0:00:17.000" itunes:key="L2"><span begin="0:00:14.000" end="0:00:15.000">Second</span> <span begin="0:00:15.000" end="0:00:17.000">line</span></p>
    </div>
  </body>
</tt>"#;
        let lines = crate::lyrics_ttml::parse_ttml(ttml);
        assert_eq!(lines.len(), 2);
        assert_eq!(lines[0].text, "Hello world");
        assert_eq!(lines[0].words.len(), 2);
        assert!((lines[0].words[0].t - 10.0).abs() < 1e-6);
        assert!((lines[0].words[1].t - 10.5).abs() < 1e-6);
        assert_eq!(lines[0].background.len(), 1);
        assert_eq!(lines[0].background[0].text, "(ooh yeah)");
        assert_eq!(lines[0].background[0].words.len(), 2);
        assert_eq!(lines[1].text, "Second line");
        assert_eq!(lines[1].end, Some(17.0));
    }

    #[test]
    fn parse_ttml_handles_relative_span_offsets_and_entities() {
        let ttml = r#"<tt xmlns="http://www.w3.org/ns/ttml"><body><div>
            <p begin="0:00:05.000" end="0:00:08.000">
              <span begin="0.000" end="1.000">Rock &amp; roll</span>
              <span begin="1.000" end="2.500">tonight</span>
            </p>
        </div></body></tt>"#;
        let lines = crate::lyrics_ttml::parse_ttml(ttml);
        assert_eq!(lines.len(), 1);
        assert_eq!(lines[0].text, "Rock & rolltonight");
        assert_eq!(lines[0].words.len(), 2);
        assert!((lines[0].words[0].t - 5.0).abs() < 1e-6);
        assert!((lines[0].words[1].t - 6.0).abs() < 1e-6);
        assert_eq!(lines[0].words[1].end, Some(7.5));
    }

    #[test]
    fn parse_ttml_rejects_unsafe_declarations() {
        let ttml = r#"<!DOCTYPE tt [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><tt><body><p begin="1s"><span>hi</span></p></body></tt>"#;
        assert!(crate::lyrics_ttml::parse_ttml(ttml).is_empty());
    }

    #[test]
    fn parse_youlyplus_v2_builds_word_sync_and_backgrounds() {
        let value = serde_json::json!({
            "type": "Word",
            "lyrics": [
                {
                    "time": 1000,
                    "duration": 2000,
                    "text": "Hello world",
                    "syllabus": [
                        {"time": 1000, "duration": 500, "text": "Hello ", "isBackground": false},
                        {"time": 1500, "duration": 500, "text": "world", "isBackground": false},
                        {"time": 2000, "duration": 800, "text": "(ooh)", "isBackground": true}
                    ]
                },
                {
                    "time": 4000,
                    "duration": 1000,
                    "text": "Plain line",
                    "syllabus": []
                }
            ]
        });
        let lines = parse_youlyplus_v2(&value);
        assert_eq!(lines.len(), 2);
        assert_eq!(lines[0].text, "Hello world");
        assert_eq!(lines[0].t, Some(1.0));
        assert_eq!(lines[0].end, Some(3.0));
        assert_eq!(lines[0].words.len(), 2);
        assert_eq!(lines[0].words[1].t, 1.5);
        assert_eq!(lines[0].words[1].end, Some(2.0));
        assert_eq!(lines[0].background.len(), 1);
        assert_eq!(lines[0].background[0].text, "(ooh)");
        assert_eq!(lines[1].text, "Plain line");
        assert!(lines[1].words.is_empty());
    }

    #[test]
    fn decode_ttml_response_unwraps_nested_payloads() {
        let raw = serde_json::json!({"data": {"ttml": "<tt><body><p begin=\"1s\"><span>Hi</span></p></body></tt>"}});
        let decoded = decode_ttml_response(&raw.to_string()).unwrap();
        assert!(decoded.starts_with("<tt>"));
        let nested_string = serde_json::json!({"lyrics": raw.to_string()});
        assert!(decode_ttml_response(&nested_string.to_string()).is_some());
    }

    #[test]
    #[ignore]
    fn live_probe() {
        for (id, title, artist, dur) in [
            ("ytmusic:CBQsLKcLeUU", "Trees", "McCafferty", 183.0),
            ("ytmusic:fJ9rUzIMcZQ", "Bohemian Rhapsody", "Queen", 355.0),
        ] {
            let started = std::time::Instant::now();
            let best = fetch_lyrics(id, title, artist, dur);
            eprintln!("BEST {id} {:?} in {:?}", best.as_ref().map(|r| (&r.provider, r.synced, r.lines.len())), started.elapsed());
            let opts = fetch_lyrics_options(id, title, artist, dur);
            for r in &opts {
                eprintln!("  OPT {} {} synced={} lines={} first={:?}", r.provider, r.label, r.synced, r.lines.len(), r.lines.first().map(|l| (&l.t, &l.text)));
            }
        }
    }
}
