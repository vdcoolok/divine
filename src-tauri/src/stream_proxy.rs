//! Loopback HTTP proxy for remote audio streams.
//!
//! Android WebView cannot stream the raw googlevideo URL directly (the media
//! server binds the URL to the client UA and rejects cross-origin requests).
//! The app resolves the URL in Rust, registers it here under an opaque token,
//! and exposes it to the WebView as http://127.0.0.1:<port>/stream/<token>.
//! The proxy replays the provider's required headers and forwards Range
//! requests so seeking and streaming work unchanged.

use std::collections::HashMap;
use std::fs::File;
use std::io::{BufRead, BufReader, Read, Seek, SeekFrom, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

const MAX_HEADER_BYTES: usize = 16 * 1024;
const MAX_HEADERS: usize = 64;
const BUFFER_SIZE: usize = 32 * 1024;
const STREAM_CHUNK: u64 = 1_000_000;
const MAX_ENTRIES: usize = 1024;
const CORS_HEADERS: &str = "Access-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: GET, HEAD, OPTIONS\r\nAccess-Control-Allow-Headers: Range, Content-Type\r\nAccess-Control-Expose-Headers: Content-Length, Content-Range, Accept-Ranges, Content-Type, X-Bitrate, X-Source\r\n";
const FALLBACK_UA: &str = "Mozilla/5.0 (Linux; Android 14; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36";

#[derive(Clone)]
struct StreamEntry {
    url: String,
    user_agent: Option<String>,
    referer: Option<String>,
    local_path: Option<PathBuf>,
}

#[derive(Clone)]
pub struct StreamProxy {
    base: String,
    entries: Arc<Mutex<HashMap<String, (StreamEntry, u64)>>>,
    counter: Arc<AtomicU64>,
}

impl StreamProxy {
    pub fn start() -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind stream proxy listener");
        let addr = listener.local_addr().expect("stream proxy address");
        let base = format!("http://127.0.0.1:{}", addr.port());
        crate::logging::push("info", "DivineStream", format!("loopback proxy listening on {base}"));
        let entries: Arc<Mutex<HashMap<String, (StreamEntry, u64)>>> =
            Arc::new(Mutex::new(HashMap::new()));
        let client = reqwest::blocking::Client::builder()
            .connect_timeout(Duration::from_secs(15))
            .redirect(reqwest::redirect::Policy::limited(6))
            .pool_max_idle_per_host(8)
            .build()
            .expect("build stream proxy client");

        let bg_entries = entries.clone();
        let bg_client = client.clone();
        std::thread::Builder::new()
            .name("divine-stream-proxy".into())
            .spawn(move || {
                for conn in listener.incoming() {
                    let Ok(stream) = conn else { break };
                    let entries = bg_entries.clone();
                    let client = bg_client.clone();
                    let _ = std::thread::Builder::new()
                        .name("divine-stream-conn".into())
                        .spawn(move || {
                            let _ = handle_connection(stream, entries, client);
                        });
                }
            })
            .expect("spawn stream proxy listener");

        Self {
            base,
            entries,
            counter: Arc::new(AtomicU64::new(1)),
        }
    }

    pub fn register(&self, url: &str, user_agent: Option<&str>, referer: Option<&str>) -> String {
        self.insert(StreamEntry {
            url: url.to_string(),
            user_agent: user_agent.map(|s| s.to_string()),
            referer: referer.map(|s| s.to_string()),
            local_path: None,
        })
    }

    pub fn register_file(&self, path: &Path) -> String {
        self.insert(StreamEntry {
            url: String::new(),
            user_agent: None,
            referer: None,
            local_path: Some(path.to_path_buf()),
        })
    }

    /// True when the URL belongs to this proxy instance and its token is still
    /// live. Persisted URLs from a previous process have a dead port/token and
    /// must be re-resolved instead of reused.
    pub fn owns_url(&self, url: &str) -> bool {
        let Some(rest) = url.strip_prefix(&self.base) else {
            return false;
        };
        let Some(token) = rest.strip_prefix("/stream/") else {
            return false;
        };
        let token = token.split('?').next().unwrap_or("").trim_end_matches('/');
        if token.is_empty() {
            return false;
        }
        let map = self.entries.lock().unwrap_or_else(|e| e.into_inner());
        map.contains_key(token)
    }

    fn insert(&self, entry: StreamEntry) -> String {
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos() as u64)
            .unwrap_or(0);
        let seq = self.counter.fetch_add(1, Ordering::Relaxed);
        let token = format!("{seq:x}{now:x}");
        {
            let mut map = self.entries.lock().unwrap_or_else(|e| e.into_inner());
            if map.len() >= MAX_ENTRIES {
                if let Some(oldest) = map
                    .iter()
                    .min_by_key(|(_, (_, order))| *order)
                    .map(|(key, _)| key.clone())
                {
                    map.remove(&oldest);
                }
            }
            map.insert(token.clone(), (entry, seq));
        }
        format!("{}/stream/{}", self.base, token)
    }
}

fn handle_connection(
    stream: TcpStream,
    entries: Arc<Mutex<HashMap<String, (StreamEntry, u64)>>>,
    client: reqwest::blocking::Client,
) -> std::io::Result<()> {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(15)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(60)));
    let _ = stream.set_nodelay(true);

    let mut writer = stream.try_clone()?;
    let mut reader = BufReader::new(stream);

    let mut request_line = String::new();
    if reader.read_line(&mut request_line)? == 0 {
        return Ok(());
    }
    let mut parts = request_line.trim().split_whitespace();
    let method = parts.next().unwrap_or("").to_ascii_uppercase();
    let target = parts.next().unwrap_or("").to_string();

    let mut headers: Vec<(String, String)> = Vec::new();
    let mut total = request_line.len();
    loop {
        let mut line = String::new();
        let n = reader.read_line(&mut line)?;
        if n == 0 || line == "\r\n" || line == "\n" {
            break;
        }
        total += n;
        if total > MAX_HEADER_BYTES || headers.len() >= MAX_HEADERS {
            break;
        }
        if let Some((name, value)) = line.split_once(':') {
            headers.push((name.trim().to_ascii_lowercase(), value.trim().to_string()));
        }
    }

    if method == "OPTIONS" {
        write_empty(&mut writer, 204, "No Content")?;
        return Ok(());
    }
    if method != "GET" && method != "HEAD" {
        write_empty(&mut writer, 405, "Method Not Allowed")?;
        return Ok(());
    }

    let path = target.split('?').next().unwrap_or("");
    let Some(token) = path.strip_prefix("/stream/") else {
        write_empty(&mut writer, 404, "Not Found")?;
        return Ok(());
    };
    let token = token.trim_end_matches('/');
    let entry = {
        let map = entries.lock().unwrap_or_else(|e| e.into_inner());
        map.get(token).map(|(entry, _)| entry.clone())
    };
    let Some(entry) = entry else {
        crate::logging::push(
            "warn",
            "DivineStream",
            format!("unknown or expired stream token {}", token.chars().take(10).collect::<String>()),
        );
        write_empty(&mut writer, 404, "Not Found")?;
        return Ok(());
    };

    if let Some(path) = entry.local_path.as_deref() {
        return serve_local_file(&mut writer, path, &headers, method == "HEAD");
    }

    let requested = headers
        .iter()
        .find(|(k, _)| k == "range")
        .and_then(|(_, v)| parse_range(v));

    let (client_start, client_end, has_range) = match requested {
        Some(RequestedRange::From { start, end }) => (start, end, true),
        Some(RequestedRange::Suffix(n)) => {
            let probe_end = (n.min(STREAM_CHUNK)).saturating_sub(1);
            let probe = match request_range(&client, &entry, 0, probe_end) {
                Ok(resp) => resp,
                Err(err) => {
                    crate::logging::push(
                        "error",
                        "DivineStream",
                        format!("upstream probe failed ({}) for {method} stream: {err}", url_host(&entry.url)),
                    );
                    let body = format!("upstream error: {err}");
                    let _ = write_plain(&mut writer, 502, "Bad Gateway", body.as_bytes());
                    return Ok(());
                }
            };
            if !probe.status().is_success() {
                crate::logging::push(
                    "error",
                    "DivineStream",
                    format!("upstream probe returned HTTP {} ({})", probe.status().as_u16(), url_host(&entry.url)),
                );
                return write_error_passthrough(&mut writer, probe);
            }
            let total = content_range_total(probe.headers()).or_else(|| probe.content_length());
            let Some(total) = total.filter(|t| *t > 0) else {
                crate::logging::push("error", "DivineStream", "upstream did not report a valid stream size");
                let _ = write_plain(&mut writer, 502, "Bad Gateway", b"unknown stream size");
                return Ok(());
            };
            let start = total.saturating_sub(n);
            (start, Some(total - 1), true)
        }
        None => (0, None, false),
    };

    let first_end = client_end
        .map(|e| e.min(client_start.saturating_add(STREAM_CHUNK - 1)))
        .unwrap_or(client_start.saturating_add(STREAM_CHUNK - 1));
    let mut upstream = match request_range(&client, &entry, client_start, first_end) {
        Ok(resp) => resp,
        Err(err) => {
            crate::logging::push(
                "error",
                "DivineStream",
                format!("upstream request failed ({}) bytes {client_start}-{first_end}: {err}", url_host(&entry.url)),
            );
            let body = format!("upstream error: {err}");
            let _ = write_plain(&mut writer, 502, "Bad Gateway", body.as_bytes());
            return Ok(());
        }
    };

    let status = upstream.status();
    if !status.is_success() {
        crate::logging::push(
            "error",
            "DivineStream",
            format!("upstream returned HTTP {} ({})", status.as_u16(), url_host(&entry.url)),
        );
        return write_error_passthrough(&mut writer, upstream);
    }

    let (resp_code, resp_reason, length, total) = if status.as_u16() == 206 {
        let Some(total) = content_range_total(upstream.headers()) else {
            crate::logging::push("error", "DivineStream", "upstream 206 response missing Content-Range total");
            let _ = write_plain(&mut writer, 502, "Bad Gateway", b"missing content-range");
            return Ok(());
        };
        if client_start >= total {
            let head = format!(
                "HTTP/1.1 416 Range Not Satisfiable\r\nAccess-Control-Allow-Origin: *\r\nContent-Range: bytes */{total}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
            );
            writer.write_all(head.as_bytes())?;
            writer.flush()?;
            return Ok(());
        }
        let resolved_end = client_end.unwrap_or(total - 1).min(total - 1);
        let length = resolved_end - client_start + 1;
        if has_range {
            (206, "Partial Content", length, Some((resolved_end, total)))
        } else {
            (200, "OK", length, Some((resolved_end, total)))
        }
    } else if client_start == 0 {
        match upstream.content_length() {
            Some(total) => (200, "OK", total, Some((total.saturating_sub(1), total))),
            None => (200, "OK", 0, None),
        }
    } else {
        let _ = write_plain(&mut writer, 502, "Bad Gateway", b"upstream ignored range");
        return Ok(());
    };

    let mut head = format!("HTTP/1.1 {resp_code} {resp_reason}\r\n");
    head.push_str(CORS_HEADERS);
    head.push_str("Connection: close\r\n");
    let content_type = upstream
        .headers()
        .get("content-type")
        .and_then(|v| v.to_str().ok())
        .filter(|v| !v.contains('\r') && !v.contains('\n'))
        .unwrap_or("application/octet-stream");
    head.push_str(&format!("Content-Type: {content_type}\r\n"));
    head.push_str("Accept-Ranges: bytes\r\n");
    if let Some((resolved_end, total)) = total {
        if has_range {
            head.push_str(&format!(
                "Content-Range: bytes {client_start}-{resolved_end}/{total}\r\n"
            ));
        }
        head.push_str(&format!("Content-Length: {length}\r\n"));
    }
    for name in [
        "cache-control",
        "etag",
        "last-modified",
        "x-bitrate",
        "x-source",
    ] {
        if let Some(value) = upstream.headers().get(name) {
            if let Ok(text) = value.to_str() {
                if !text.contains('\r') && !text.contains('\n') {
                    head.push_str(&format!("{name}: {text}\r\n"));
                }
            }
        }
    }
    head.push_str("\r\n");
    writer.write_all(head.as_bytes())?;
    writer.flush()?;

    if method == "HEAD" {
        return Ok(());
    }

    let end_target = total.map(|(resolved_end, _)| resolved_end);
    let mut buf = vec![0u8; BUFFER_SIZE];
    let mut written: u64 = 0;
    loop {
        let before = written;
        loop {
            match upstream.read(&mut buf) {
                Ok(0) => break,
                Ok(n) => {
                    let take = if total.is_some() {
                        (n as u64).min(length.saturating_sub(written)) as usize
                    } else {
                        n
                    };
                    if take > 0 {
                        writer.write_all(&buf[..take])?;
                        writer.flush()?;
                        written += take as u64;
                    }
                    if total.is_some() && written >= length {
                        return Ok(());
                    }
                }
                Err(_) => break,
            }
        }
        if total.is_some() && written >= length {
            return Ok(());
        }
        if written == before {
            return Ok(());
        }
        let Some(resolved_end) = end_target else {
            return Ok(());
        };
        let next_start = client_start + written;
        if next_start > resolved_end {
            return Ok(());
        }
        let next_end = (next_start + STREAM_CHUNK - 1).min(resolved_end);
        let next = match request_range(&client, &entry, next_start, next_end) {
            Ok(resp) => resp,
            Err(err) => {
                crate::logging::push(
                    "error",
                    "DivineStream",
                    format!("upstream chunk failed ({}) bytes {next_start}-{next_end}: {err}", url_host(&entry.url)),
                );
                return Ok(());
            }
        };
        if next.status().as_u16() != 206 {
            crate::logging::push(
                "error",
                "DivineStream",
                format!("upstream chunk returned HTTP {} ({})", next.status().as_u16(), url_host(&entry.url)),
            );
            return Ok(());
        }
        upstream = next;
    }
}

fn url_host(url: &str) -> String {
    url.split("://")
        .nth(1)
        .unwrap_or(url)
        .split('/')
        .next()
        .unwrap_or("unknown")
        .to_string()
}

fn audio_mime_for_extension(ext: &str) -> Option<&'static str> {
    match ext {
        "m4a" | "m4b" => Some("audio/mp4"),
        "mp4" => Some("video/mp4"),
        "webm" | "weba" => Some("audio/webm"),
        "mp3" => Some("audio/mpeg"),
        "ogg" | "oga" => Some("audio/ogg"),
        "opus" => Some("audio/opus"),
        "flac" => Some("audio/flac"),
        "wav" | "wave" => Some("audio/wav"),
        "aac" => Some("audio/aac"),
        "3gp" | "3gpp" => Some("audio/3gpp"),
        "amr" => Some("audio/amr"),
        "aif" | "aiff" => Some("audio/aiff"),
        "mka" => Some("audio/x-matroska"),
        "caf" => Some("audio/x-caf"),
        _ => None,
    }
}

fn audio_mime_for_magic(bytes: &[u8]) -> Option<&'static str> {
    if bytes.len() >= 12 && &bytes[4..8] == b"ftyp" {
        return Some("audio/mp4");
    }
    if bytes.starts_with(&[0x1A, 0x45, 0xDF, 0xA3]) {
        return Some("audio/webm");
    }
    if bytes.starts_with(b"OggS") {
        return Some("audio/ogg");
    }
    if bytes.len() >= 12 && bytes.starts_with(b"RIFF") && &bytes[8..12] == b"WAVE" {
        return Some("audio/wav");
    }
    if bytes.starts_with(b"fLaC") {
        return Some("audio/flac");
    }
    if bytes.starts_with(b"ID3") || bytes.starts_with(b"ADIF") {
        return Some(if bytes.starts_with(b"ID3") { "audio/mpeg" } else { "audio/aac" });
    }
    if bytes.len() >= 2 && bytes[0] == 0xFF && (bytes[1] & 0xE0) == 0xE0 {
        let layer = (bytes[1] >> 1) & 0x03;
        return Some(if layer == 0 { "audio/aac" } else { "audio/mpeg" });
    }
    None
}

fn audio_content_type(path: &Path) -> &'static str {
    let ext = path
        .extension()
        .and_then(|ext| ext.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if let Some(mime) = audio_mime_for_extension(&ext) {
        return mime;
    }
    let mut sample = [0u8; 32];
    let read = File::open(path)
        .and_then(|mut file| file.read(&mut sample))
        .unwrap_or(0);
    audio_mime_for_magic(&sample[..read]).unwrap_or("application/octet-stream")
}

fn serve_local_file(
    writer: &mut TcpStream,
    path: &Path,
    headers: &[(String, String)],
    head_only: bool,
) -> std::io::Result<()> {
    let Ok(mut file) = File::open(path) else {
        return write_empty(writer, 404, "Not Found");
    };
    let total = match file.metadata() {
        Ok(meta) => meta.len(),
        Err(_) => return write_empty(writer, 500, "Internal Server Error"),
    };
    let requested = headers
        .iter()
        .find(|(k, _)| k == "range")
        .and_then(|(_, v)| parse_range(v));

    let (code, reason, start, end, has_range) = match requested {
        Some(RequestedRange::From { start, end }) => {
            if total == 0 || start >= total {
                return write_range_not_satisfiable(writer, total);
            }
            let end = end.unwrap_or(total - 1).min(total - 1);
            if end < start {
                return write_range_not_satisfiable(writer, total);
            }
            (206, "Partial Content", start, end, true)
        }
        Some(RequestedRange::Suffix(n)) => {
            if total == 0 || n == 0 {
                return write_range_not_satisfiable(writer, total);
            }
            (206, "Partial Content", total.saturating_sub(n), total - 1, true)
        }
        None => (200, "OK", 0, total.saturating_sub(1), false),
    };
    let length = if total == 0 { 0 } else { end - start + 1 };
    let mut head = format!("HTTP/1.1 {code} {reason}\r\n");
    head.push_str(CORS_HEADERS);
    head.push_str("Connection: close\r\n");
    head.push_str(&format!("Content-Type: {}\r\n", audio_content_type(path)));
    head.push_str("X-Source: Local\r\n");
    head.push_str("Accept-Ranges: bytes\r\n");
    if has_range {
        head.push_str(&format!("Content-Range: bytes {start}-{end}/{total}\r\n"));
    }
    head.push_str(&format!("Content-Length: {length}\r\n\r\n"));
    writer.write_all(head.as_bytes())?;
    writer.flush()?;
    if head_only || length == 0 {
        return Ok(());
    }
    file.seek(SeekFrom::Start(start))?;
    let mut limited = file.take(length);
    std::io::copy(&mut limited, writer)?;
    writer.flush()
}

fn write_range_not_satisfiable(writer: &mut TcpStream, total: u64) -> std::io::Result<()> {
    let head = format!(
        "HTTP/1.1 416 Range Not Satisfiable\r\nAccess-Control-Allow-Origin: *\r\nContent-Range: bytes */{total}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
    );
    writer.write_all(head.as_bytes())?;
    writer.flush()
}

fn write_error_passthrough(
    writer: &mut TcpStream,
    mut upstream: reqwest::blocking::Response,
) -> std::io::Result<()> {
    let status = upstream.status();
    let reason = status.canonical_reason().unwrap_or("");
    let mut head = format!("HTTP/1.1 {} {}\r\n", status.as_u16(), reason);
    head.push_str(CORS_HEADERS);
    head.push_str("Connection: close\r\n");
    let content_type = upstream
        .headers()
        .get("content-type")
        .and_then(|v| v.to_str().ok())
        .filter(|v| !v.contains('\r') && !v.contains('\n'))
        .unwrap_or("text/plain");
    head.push_str(&format!("Content-Type: {content_type}\r\n"));
    if let Some(len) = upstream.content_length() {
        head.push_str(&format!("Content-Length: {len}\r\n"));
    }
    head.push_str("\r\n");
    writer.write_all(head.as_bytes())?;
    writer.flush()?;
    let mut buf = vec![0u8; BUFFER_SIZE];
    let mut remaining: usize = 1 << 20;
    while remaining > 0 {
        match upstream.read(&mut buf) {
            Ok(0) => break,
            Ok(n) => {
                let take = n.min(remaining);
                writer.write_all(&buf[..take])?;
                remaining -= take;
            }
            Err(_) => break,
        }
    }
    writer.flush()
}

enum RequestedRange {
    From { start: u64, end: Option<u64> },
    Suffix(u64),
}

fn parse_range(value: &str) -> Option<RequestedRange> {
    let spec = value.trim().strip_prefix("bytes=")?;
    let first = spec.split(',').next()?.trim();
    let (a, b) = first.split_once('-')?;
    if a.trim().is_empty() {
        let n: u64 = b.trim().parse().ok()?;
        return if n > 0 {
            Some(RequestedRange::Suffix(n))
        } else {
            None
        };
    }
    let start: u64 = a.trim().parse().ok()?;
    let end = if b.trim().is_empty() {
        None
    } else {
        Some(b.trim().parse::<u64>().ok()?)
    };
    if let Some(e) = end {
        if e < start {
            return None;
        }
    }
    Some(RequestedRange::From { start, end })
}

fn content_range_total(headers: &reqwest::header::HeaderMap) -> Option<u64> {
    let value = headers.get(reqwest::header::CONTENT_RANGE)?.to_str().ok()?;
    value.rsplit('/').next()?.trim().parse().ok()
}

fn request_range(
    client: &reqwest::blocking::Client,
    entry: &StreamEntry,
    start: u64,
    end: u64,
) -> reqwest::Result<reqwest::blocking::Response> {
    let mut req = client
        .get(&entry.url)
        .header(
            reqwest::header::USER_AGENT,
            entry.user_agent.as_deref().unwrap_or(FALLBACK_UA),
        )
        .header(reqwest::header::ACCEPT, "*/*")
        .header(reqwest::header::ACCEPT_ENCODING, "identity")
        .header(reqwest::header::RANGE, format!("bytes={start}-{end}"));
    if let Some(referer) = entry.referer.as_deref() {
        req = req.header(reqwest::header::REFERER, referer);
    }
    req.send()
}

fn write_empty(writer: &mut TcpStream, code: u16, reason: &str) -> std::io::Result<()> {
    let head = format!(
        "HTTP/1.1 {code} {reason}\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: GET, HEAD, OPTIONS\r\nAccess-Control-Allow-Headers: Range, Content-Type\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
    );
    writer.write_all(head.as_bytes())?;
    writer.flush()
}

fn write_plain(writer: &mut TcpStream, code: u16, reason: &str, body: &[u8]) -> std::io::Result<()> {
    let head = format!(
        "HTTP/1.1 {code} {reason}\r\nAccess-Control-Allow-Origin: *\r\nContent-Type: text/plain\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        body.len()
    );
    writer.write_all(head.as_bytes())?;
    writer.write_all(body)?;
    writer.flush()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::net::TcpStream;

    fn raw_request(authority: &str, path: &str, extra_headers: &str) -> String {
        let mut stream = TcpStream::connect(authority).expect("connect proxy");
        let request = format!(
            "GET {path} HTTP/1.1\r\nHost: {authority}\r\n{extra_headers}Connection: close\r\n\r\n"
        );
        stream.write_all(request.as_bytes()).expect("write request");
        let mut raw = Vec::new();
        stream.read_to_end(&mut raw).expect("read response");
        String::from_utf8_lossy(&raw).into_owned()
    }

    #[test]
    fn serves_local_file_with_range() {
        let proxy = StreamProxy::start();
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let path = std::env::temp_dir().join(format!("divine-proxy-{}-{stamp}.m4a", std::process::id()));
        fs::write(&path, b"0123456789abcdef").expect("write fixture");
        let url = proxy.register_file(&path);
        let rest = url.strip_prefix("http://").expect("http url");
        let (authority, path_part) = rest.split_once('/').expect("path");

        let response = raw_request(authority, &format!("/{path_part}"), "Range: bytes=4-7\r\n");
        assert!(response.starts_with("HTTP/1.1 206 Partial Content"), "{response}");
        assert!(response.contains("Content-Range: bytes 4-7/16"), "{response}");
        assert!(response.contains("Content-Type: audio/mp4"), "{response}");
        assert!(response.ends_with("\r\n\r\n4567"), "{response}");

        let full = raw_request(authority, &format!("/{path_part}"), "");
        assert!(full.starts_with("HTTP/1.1 200 OK"), "{full}");
        assert!(full.ends_with("\r\n\r\n0123456789abcdef"), "{full}");

        let _ = fs::remove_file(&path);
    }

    #[test]
    fn serves_local_mp4_as_video_mp4() {
        let proxy = StreamProxy::start();
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let path = std::env::temp_dir().join(format!("divine-proxy-{}-{stamp}.mp4", std::process::id()));
        fs::write(&path, b"0123456789abcdef").expect("write fixture");
        let url = proxy.register_file(&path);
        let rest = url.strip_prefix("http://").expect("http url");
        let (authority, path_part) = rest.split_once('/').expect("path");

        let response = raw_request(authority, &format!("/{path_part}"), "");
        assert!(response.starts_with("HTTP/1.1 200 OK"), "{response}");
        assert!(response.contains("Content-Type: video/mp4"), "{response}");

        let _ = fs::remove_file(&path);
    }

    #[test]
    fn serves_local_flac_with_range_and_cors() {
        let proxy = StreamProxy::start();
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let path = std::env::temp_dir().join(format!("divine-proxy-{}-{stamp}.flac", std::process::id()));
        let mut bytes = Vec::from(*b"fLaC");
        bytes.extend_from_slice(&[0u8; 12]);
        fs::write(&path, &bytes).expect("write flac fixture");
        let url = proxy.register_file(&path);
        let rest = url.strip_prefix("http://").expect("http url");
        let (authority, path_part) = rest.split_once('/').expect("path");

        let response = raw_request(authority, &format!("/{path_part}"), "Range: bytes=0-3\r\n");
        assert!(response.starts_with("HTTP/1.1 206 Partial Content"), "{response}");
        assert!(response.contains("Content-Type: audio/flac"), "{response}");
        assert!(response.contains("Accept-Ranges: bytes"), "{response}");
        assert!(response.contains("Content-Range: bytes 0-3/16"), "{response}");
        assert!(response.contains("Access-Control-Allow-Origin: *"), "{response}");
        assert!(response.contains("X-Source: Local"), "{response}");
        assert!(response.contains("X-Bitrate"), "{response}");
        assert!(response.ends_with("\r\n\r\nfLaC"), "{response}");

        let full = raw_request(authority, &format!("/{path_part}"), "");
        assert!(full.starts_with("HTTP/1.1 200 OK"), "{full}");
        assert!(full.contains("Content-Length: 16"), "{full}");
        assert!(full.ends_with(&*String::from_utf8_lossy(&bytes)), "{full}");

        let _ = fs::remove_file(&path);
    }

    #[test]
    fn local_audio_content_type_expands_and_sniffs() {
        assert_eq!(audio_content_type(Path::new("song.flac")), "audio/flac");
        assert_eq!(audio_content_type(Path::new("song.wav")), "audio/wav");
        assert_eq!(audio_content_type(Path::new("song.aac")), "audio/aac");
        assert_eq!(audio_content_type(Path::new("song.opus")), "audio/opus");
        assert_eq!(audio_content_type(Path::new("song.m4b")), "audio/mp4");
        assert_eq!(audio_content_type(Path::new("song.3gp")), "audio/3gpp");
        assert_eq!(audio_content_type(Path::new("song.mp4")), "video/mp4");
        assert_eq!(audio_content_type(Path::new("song.m4a")), "audio/mp4");

        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let dir = std::env::temp_dir();
        let ogg = dir.join(format!("divine-proxy-{}-{stamp}.bin", std::process::id()));
        fs::write(&ogg, b"OggS\x00\x02audio").expect("write ogg sample");
        assert_eq!(audio_content_type(&ogg), "audio/ogg");
        let flac = dir.join(format!("divine-proxy-{}-{stamp}.data", std::process::id()));
        fs::write(&flac, b"fLaC\x00\x00\x00\x22").expect("write flac sample");
        assert_eq!(audio_content_type(&flac), "audio/flac");
        let unknown = dir.join(format!("divine-proxy-{}-{stamp}.raw", std::process::id()));
        fs::write(&unknown, b"plainbytes").expect("write unknown sample");
        assert_eq!(audio_content_type(&unknown), "application/octet-stream");
        let _ = fs::remove_file(&ogg);
        let _ = fs::remove_file(&flac);
        let _ = fs::remove_file(&unknown);
    }
}
