//! Timed lyrics lookup across free public providers.
//!
//! Provider order (best-first): YouTube Music native timed lyrics, SimpMusic,
//! LRCLIB, Zing MP3, NetEase Cloud Music, QQ Music, Kugou, Lyrics.ovh.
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
    fn new(t: Option<f64>, text: String) -> Self {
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
    ("simpmusic", "SimpMusic", provider_simpmusic),
    ("lrclib", "LRCLIB", provider_lrclib),
    ("zing", "Zing MP3", provider_zing),
    ("netease", "NetEase Cloud Music", provider_netease),
    ("qqmusic", "QQ Music", provider_qqmusic),
    ("kugou", "Kugou Music", provider_kugou),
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
            word_sync: *id == "netease",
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
    reqwest::blocking::Client::builder()
        .timeout(REQUEST_TIMEOUT)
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
    let raw = get_json(client, &url, &[("Accept", "application/json")])?;
    let item = match raw.get("data") {
        Some(Value::Array(arr)) => arr.first()?,
        Some(other) => other,
        None => return None,
    };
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

fn provider_qqmusic(
    client: &reqwest::blocking::Client,
    _track_id: &str,
    title: &str,
    artist: &str,
    duration: f64,
) -> Option<LyricsResult> {
    let search_headers = [("Referer", "https://y.qq.com/")];
    let query = format!(
        "w={}&format=json&p=1&n=6",
        urlencoding::encode(&format!("{} {}", title, artist).trim())
    );
    let search = get_json(
        client,
        &format!("https://c.y.qq.com/soso/fcgi-bin/client_search_cp?{query}"),
        &search_headers,
    )?;
    let songs = search
        .get("data")
        .and_then(|d| d.get("song"))
        .and_then(|s| s.get("list"))
        .and_then(|v| v.as_array())?;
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

// ---------- public API ----------

pub fn fetch_lyrics_with_provider(
    track_id: &str,
    title: &str,
    artist: &str,
    duration_seconds: f64,
    provider: Option<&str>,
) -> Option<LyricsResult> {
    let client = client();
    if let Some(wanted) = provider.filter(|p| !p.trim().is_empty()) {
        let (_, _, func) = PROVIDERS.iter().find(|(id, _, _)| *id == wanted)?;
        let result = func(&client, track_id, title, artist, duration_seconds)?;
        return Some(result);
    }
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

    let total = PROVIDERS.len();
    let mut pending = total;
    let mut best_synced: Option<(usize, LyricsResult)> = None;
    let mut plain_fallback: Option<LyricsResult> = None;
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
        let Some(result) = maybe_result else {
            continue;
        };
        if result.synced {
            let has_words = result.lines.iter().any(|line| {
                !line.words.is_empty()
                    || line
                        .background
                        .iter()
                        .any(|group| !group.words.is_empty())
            });
            if has_words {
                return Some(result);
            }
            if deadline.is_none() {
                deadline = Some(Instant::now() + Duration::from_millis(2000));
            }
            let replace = match &best_synced {
                Some((best_idx, _)) => idx < *best_idx,
                None => true,
            };
            if replace {
                best_synced = Some((idx, result));
            }
        } else if plain_fallback.is_none() {
            plain_fallback = Some(force_plain(result));
        }
    }
    if let Some((_, result)) = best_synced {
        return Some(result);
    }
    plain_fallback
}

fn has_word_sync(result: &LyricsResult) -> bool {
    result.lines.iter().any(|line| {
        !line.words.is_empty()
            || line
                .background
                .iter()
                .any(|group| !group.words.is_empty())
    })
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
    if selected.is_empty() {
        return None;
    }
    let client = client();
    let (tx, rx) = mpsc::channel::<(usize, Option<LyricsResult>)>();
    for (idx, id) in selected.iter().enumerate() {
        let Some((_, _, func)) = PROVIDERS.iter().find(|(pid, _, _)| pid == id) else {
            continue;
        };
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

    let total = selected.len();
    let mut pending = total;
    let mut best_synced: Option<(usize, LyricsResult)> = None;
    let mut plain_fallback: Option<LyricsResult> = None;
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
        let Some(result) = maybe_result else {
            continue;
        };
        if result.synced {
            if prioritize_syllable_sync && has_word_sync(&result) {
                return Some(result);
            }
            if deadline.is_none() {
                deadline = Some(Instant::now() + Duration::from_millis(2000));
            }
            let replace = match &best_synced {
                Some((best_idx, _)) => idx < *best_idx,
                None => true,
            };
            if replace {
                best_synced = Some((idx, result));
            }
        } else if plain_fallback.is_none() {
            plain_fallback = Some(force_plain(result));
        }
    }
    if let Some((_, result)) = best_synced {
        return Some(result);
    }
    plain_fallback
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
    let client = client();
    std::thread::scope(|scope| {
        let mut handles = Vec::with_capacity(PROVIDERS.len());
        for (_, _, func) in PROVIDERS {
            let client = client.clone();
            handles.push(scope.spawn(move || {
                func(&client, track_id, title, artist, duration_seconds)
            }));
        }
        handles
            .into_iter()
            .filter_map(|handle| handle.join().ok().flatten())
            .collect()
    })
}

#[cfg(test)]
mod tests {
    use super::*;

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
    fn provider_catalog_marks_word_sync_sources() {
        let catalog = provider_catalog();
        assert_eq!(catalog.len(), PROVIDERS.len());
        assert!(catalog.iter().find(|p| p.id == "netease").unwrap().word_sync);
        assert!(!catalog.iter().find(|p| p.id == "lrclib").unwrap().word_sync);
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
