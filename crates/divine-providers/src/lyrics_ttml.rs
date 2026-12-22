use crate::lyrics::{LyricBackground, LyricLine, LyricWord};

#[derive(Debug, Clone)]
enum XmlNode {
    Element(Element),
    Text(String),
}

#[derive(Debug, Clone)]
struct Element {
    name: String,
    attrs: Vec<(String, String)>,
    children: Vec<XmlNode>,
}

impl Element {
    fn attr(&self, name: &str) -> Option<&str> {
        self.attrs
            .iter()
            .find(|(key, _)| key == name)
            .map(|(_, value)| value.as_str())
    }

    fn child_elements(&self) -> impl Iterator<Item = &Element> {
        self.children.iter().filter_map(|child| match child {
            XmlNode::Element(element) => Some(element),
            XmlNode::Text(_) => None,
        })
    }

    fn text_content(&self) -> String {
        let mut out = String::new();
        collect_text(self, &mut out);
        out
    }

    fn direct_text(&self) -> String {
        let mut out = String::new();
        for child in &self.children {
            if let XmlNode::Text(text) = child {
                out.push_str(text);
            }
        }
        out
    }

    fn find_first(&self, name: &str) -> Option<&Element> {
        if self.name == name {
            return Some(self);
        }
        for child in self.child_elements() {
            if let Some(found) = child.find_first(name) {
                return Some(found);
            }
        }
        None
    }

    fn collect_descendants<'a>(&'a self, name: &str, out: &mut Vec<&'a Element>) {
        if self.name == name {
            out.push(self);
            return;
        }
        for child in self.child_elements() {
            child.collect_descendants(name, out);
        }
    }
}

fn collect_text(element: &Element, out: &mut String) {
    for child in &element.children {
        match child {
            XmlNode::Text(text) => out.push_str(text),
            XmlNode::Element(element) => collect_text(element, out),
        }
    }
}

fn local_name(name: &str) -> String {
    name.rsplit(':').next().unwrap_or(name).to_ascii_lowercase()
}

fn unescape_xml(input: &str) -> String {
    if !input.contains('&') {
        return input.to_string();
    }
    let mut out = String::with_capacity(input.len());
    let mut rest = input;
    while let Some(amp) = rest.find('&') {
        out.push_str(&rest[..amp]);
        let tail = &rest[amp + 1..];
        let Some(semi) = tail.find(';') else {
            out.push_str(&rest[amp..]);
            return out;
        };
        let entity = &tail[..semi];
        let decoded = match entity {
            "amp" => Some('&'),
            "lt" => Some('<'),
            "gt" => Some('>'),
            "quot" => Some('"'),
            "apos" => Some('\''),
            "nbsp" => Some('\u{a0}'),
            _ if entity.starts_with("#x") || entity.starts_with("#X") => {
                u32::from_str_radix(&entity[2..], 16)
                    .ok()
                    .and_then(char::from_u32)
            }
            _ if entity.starts_with('#') => entity[1..]
                .parse::<u32>()
                .ok()
                .and_then(char::from_u32),
            _ => None,
        };
        if let Some(ch) = decoded {
            out.push(ch);
        } else {
            out.push('&');
            out.push_str(entity);
            out.push(';');
        }
        rest = &tail[semi + 1..];
    }
    out.push_str(rest);
    out
}

fn parse_xml(source: &str) -> Result<Element, String> {
    let bytes = source.as_bytes();
    let mut pos = 0usize;
    let mut stack: Vec<Element> = Vec::new();
    let mut root: Option<Element> = None;

    while pos < bytes.len() {
        if bytes[pos] != b'<' {
            let next = source[pos..]
                .find('<')
                .map(|offset| pos + offset)
                .unwrap_or(bytes.len());
            let text = unescape_xml(&source[pos..next]);
            if let Some(current) = stack.last_mut() {
                current.children.push(XmlNode::Text(text));
            } else if !text.trim().is_empty() {
                return Err("text outside root".to_string());
            }
            pos = next;
            continue;
        }

        let rest = &source[pos..];
        if rest.starts_with("<!--") {
            let Some(end) = rest.find("-->") else {
                return Err("unterminated comment".to_string());
            };
            pos += end + 3;
            continue;
        }
        if rest.starts_with("<![CDATA[") {
            let Some(end) = rest.find("]]>") else {
                return Err("unterminated cdata".to_string());
            };
            let text = rest[9..end].to_string();
            if let Some(current) = stack.last_mut() {
                current.children.push(XmlNode::Text(text));
            }
            pos += end + 3;
            continue;
        }
        if rest.starts_with("<?") {
            let Some(end) = rest.find("?>") else {
                return Err("unterminated processing instruction".to_string());
            };
            pos += end + 2;
            continue;
        }
        if rest.starts_with("<!") {
            let bytes = rest.as_bytes();
            let is_prefix = |prefix: &[u8]| {
                bytes.len() >= prefix.len() && bytes[..prefix.len()].eq_ignore_ascii_case(prefix)
            };
            if is_prefix(b"<!doctype") || is_prefix(b"<!entity") {
                return Err("unsafe xml declaration".to_string());
            }
            let Some(end) = rest.find('>') else {
                return Err("unterminated declaration".to_string());
            };
            pos += end + 1;
            continue;
        }
        if rest.starts_with("</") {
            let Some(end) = rest.find('>') else {
                return Err("unterminated closing tag".to_string());
            };
            let closing = local_name(rest[2..end].trim());
            let Some(element) = stack.pop() else {
                return Err("unexpected closing tag".to_string());
            };
            if element.name != closing {
                return Err(format!("mismatched closing tag: {closing}"));
            }
            attach_element(element, &mut stack, &mut root)?;
            pos += end + 1;
            continue;
        }

        let mut cursor = pos + 1;
        let name_start = cursor;
        while cursor < bytes.len()
            && !bytes[cursor].is_ascii_whitespace()
            && bytes[cursor] != b'>'
            && bytes[cursor] != b'/'
        {
            cursor += 1;
        }
        if cursor == name_start {
            return Err("missing tag name".to_string());
        }
        let name = local_name(&source[name_start..cursor]);
        let mut attrs: Vec<(String, String)> = Vec::new();
        let mut self_closing = false;
        loop {
            while cursor < bytes.len() && bytes[cursor].is_ascii_whitespace() {
                cursor += 1;
            }
            if cursor >= bytes.len() {
                return Err("unterminated tag".to_string());
            }
            if bytes[cursor] == b'>' {
                cursor += 1;
                break;
            }
            if bytes[cursor] == b'/' {
                if cursor + 1 < bytes.len() && bytes[cursor + 1] == b'>' {
                    self_closing = true;
                    cursor += 2;
                    break;
                }
                cursor += 1;
                continue;
            }
            let attr_start = cursor;
            while cursor < bytes.len()
                && !bytes[cursor].is_ascii_whitespace()
                && bytes[cursor] != b'='
                && bytes[cursor] != b'>'
                && bytes[cursor] != b'/'
            {
                cursor += 1;
            }
            let attr_name = local_name(&source[attr_start..cursor]);
            while cursor < bytes.len() && bytes[cursor].is_ascii_whitespace() {
                cursor += 1;
            }
            let mut value = String::new();
            if cursor < bytes.len() && bytes[cursor] == b'=' {
                cursor += 1;
                while cursor < bytes.len() && bytes[cursor].is_ascii_whitespace() {
                    cursor += 1;
                }
                if cursor >= bytes.len() {
                    return Err("unterminated attribute".to_string());
                }
                if bytes[cursor] == b'"' || bytes[cursor] == b'\'' {
                    let quote = bytes[cursor];
                    cursor += 1;
                    let value_start = cursor;
                    while cursor < bytes.len() && bytes[cursor] != quote {
                        cursor += 1;
                    }
                    if cursor >= bytes.len() {
                        return Err("unterminated attribute quote".to_string());
                    }
                    value = unescape_xml(&source[value_start..cursor]);
                    cursor += 1;
                } else {
                    let value_start = cursor;
                    while cursor < bytes.len()
                        && !bytes[cursor].is_ascii_whitespace()
                        && bytes[cursor] != b'>'
                    {
                        cursor += 1;
                    }
                    value = unescape_xml(&source[value_start..cursor]);
                }
            }
            if !attr_name.starts_with("xmlns") {
                attrs.push((attr_name, value.trim().to_string()));
            }
        }
        let element = Element {
            name,
            attrs,
            children: Vec::new(),
        };
        if self_closing {
            attach_element(element, &mut stack, &mut root)?;
        } else {
            stack.push(element);
        }
        pos = cursor;
    }

    if !stack.is_empty() {
        return Err("unclosed xml elements".to_string());
    }
    root.ok_or_else(|| "missing root element".to_string())
}

fn attach_element(
    element: Element,
    stack: &mut [Element],
    root: &mut Option<Element>,
) -> Result<(), String> {
    if let Some(parent) = stack.last_mut() {
        parent.children.push(XmlNode::Element(element));
    } else if root.is_some() {
        return Err("multiple root elements".to_string());
    } else {
        *root = Some(element);
    }
    Ok(())
}

#[derive(Debug, Clone, Copy)]
struct TimingContext {
    frame_rate: f64,
    tick_rate: f64,
}

#[derive(Debug, Clone)]
struct RawSegment {
    text: String,
    begin: Option<f64>,
    end: Option<f64>,
    dur: Option<f64>,
}

#[derive(Debug, Clone)]
struct RawTrack {
    text: String,
    segments: Vec<RawSegment>,
    begin: Option<f64>,
    end: Option<f64>,
    dur: Option<f64>,
}

#[derive(Debug, Clone)]
struct RawLine {
    order: usize,
    begin: Option<f64>,
    end: Option<f64>,
    dur: Option<f64>,
    main: RawTrack,
    backgrounds: Vec<RawTrack>,
}

#[derive(Debug, Clone)]
struct ResolvedSegment {
    text: String,
    start: Option<f64>,
    end: Option<f64>,
}

#[derive(Debug, Clone)]
struct ResolvedTrack {
    text: String,
    start: f64,
    end: f64,
    segments: Vec<ResolvedSegment>,
}

struct TrackBuilder {
    text: String,
    segments: Vec<RawSegment>,
    pending: String,
}

impl TrackBuilder {
    fn new() -> Self {
        Self {
            text: String::new(),
            segments: Vec::new(),
            pending: String::new(),
        }
    }

    fn push_segment(&mut self, mut segment: RawSegment) {
        let original = segment.text.clone();
        if !self.pending.is_empty() {
            segment.text = format!("{}{}", self.pending, segment.text);
            self.pending.clear();
        }
        self.segments.push(segment);
        self.text.push_str(&original);
    }

    fn append_inter(&mut self, value: &str) {
        let content = if value.contains('\n') || value.contains('\r') {
            value.trim()
        } else {
            value
        };
        if content.is_empty() {
            return;
        }
        if let Some(last) = self.segments.last_mut() {
            last.text.push_str(content);
        } else {
            self.pending.push_str(content);
        }
        self.text.push_str(content);
    }
}

fn parse_ttml_time(raw: &str, context: TimingContext) -> Option<f64> {
    let value = raw.trim();
    if value.is_empty() {
        return None;
    }
    let lower = value.to_ascii_lowercase();
    if !lower.chars().any(|c| c.is_ascii_digit()) {
        return None;
    }
    if let Some(ch) = lower.chars().last() {
        if ch.is_ascii_alphabetic() {
            let split = lower
                .find(|c: char| c.is_ascii_alphabetic())
                .unwrap_or(lower.len());
            let number = lower[..split].trim();
            let unit = &lower[split..];
            let amount = number.parse::<f64>().ok()?;
            if !amount.is_finite() || amount < 0.0 {
                return None;
            }
            let seconds = match unit {
                "h" => amount * 3600.0,
                "m" => amount * 60.0,
                "s" => amount,
                "ms" => amount / 1000.0,
                "f" => amount / context.frame_rate,
                "t" => amount / context.tick_rate,
                _ => return None,
            };
            return Some(seconds * 1000.0);
        }
    }
    let parts: Vec<&str> = value.split(':').collect();
    if parts.is_empty() || parts.len() > 4 {
        return None;
    }
    let mut numbers = Vec::with_capacity(parts.len());
    for part in &parts {
        let number = part.trim().parse::<f64>().ok()?;
        if !number.is_finite() || number < 0.0 {
            return None;
        }
        numbers.push(number);
    }
    if numbers.len() >= 2 {
        let middle_end = if numbers.len() == 4 {
            numbers.len() - 1
        } else {
            numbers.len()
        };
        if numbers[1..middle_end].iter().any(|value| *value >= 60.0) {
            return None;
        }
    }
    let seconds = match numbers.len() {
        1 => numbers[0],
        2 => numbers[0] * 60.0 + numbers[1],
        3 => numbers[0] * 3600.0 + numbers[1] * 60.0 + numbers[2],
        4 => {
            numbers[0] * 3600.0
                + numbers[1] * 60.0
                + numbers[2]
                + numbers[3] / context.frame_rate
        }
        _ => return None,
    };
    Some(seconds * 1000.0)
}

fn read_timing_context(root: &Element) -> TimingContext {
    let base_frame = root
        .attr("framerate")
        .and_then(|v| v.parse::<f64>().ok())
        .filter(|v| v.is_finite() && *v > 0.0)
        .unwrap_or(30.0);
    let multiplier = root
        .attr("framerateMultiplier")
        .and_then(|value| {
            let parts: Vec<f64> = value
                .split_whitespace()
                .filter_map(|part| part.parse::<f64>().ok())
                .collect();
            if parts.len() == 2 && parts[0] > 0.0 && parts[1] > 0.0 {
                Some(parts[0] / parts[1])
            } else {
                None
            }
        })
        .unwrap_or(1.0);
    let frame_rate = (base_frame * multiplier).max(1.0);
    let tick_rate = root
        .attr("tickrate")
        .and_then(|v| v.parse::<f64>().ok())
        .filter(|v| v.is_finite() && *v > 0.0)
        .unwrap_or(frame_rate);
    TimingContext {
        frame_rate,
        tick_rate,
    }
}

fn attr_time(element: &Element, name: &str, context: TimingContext) -> Option<f64> {
    element.attr(name).and_then(|value| parse_ttml_time(value, context))
}

fn is_supplementary_role(role: Option<&str>) -> bool {
    matches!(
        role.map(|value| value.to_ascii_lowercase()).as_deref(),
        Some("x-bg") | Some("x-translation") | Some("x-roman")
    )
}

fn parse_generic_track(element: &Element, context: TimingContext) -> RawTrack {
    let mut builder = TrackBuilder::new();
    parse_generic_nodes(element, &mut builder, context, true);
    RawTrack {
        text: builder.text,
        segments: builder.segments,
        begin: attr_time(element, "begin", context),
        end: attr_time(element, "end", context),
        dur: attr_time(element, "dur", context),
    }
}

fn parse_generic_nodes(
    element: &Element,
    builder: &mut TrackBuilder,
    context: TimingContext,
    include_element_timing: bool,
) {
    let span_children: Vec<&Element> = element
        .child_elements()
        .filter(|child| child.name == "span")
        .collect();
    let begin = attr_time(element, "begin", context);
    let end = attr_time(element, "end", context);
    let dur = attr_time(element, "dur", context);

    if include_element_timing && span_children.is_empty() && begin.is_some() {
        let text = element.text_content();
        if !text.is_empty() {
            builder.push_segment(RawSegment {
                text,
                begin,
                end,
                dur,
            });
        }
        return;
    }

    for child in &element.children {
        match child {
            XmlNode::Text(text) => builder.append_inter(text),
            XmlNode::Element(child) => {
                if child.name == "span" {
                    parse_generic_nodes(child, builder, context, true);
                }
            }
        }
    }
}

fn parse_main_span(
    element: &Element,
    main: &mut TrackBuilder,
    backgrounds: &mut Vec<RawTrack>,
    context: TimingContext,
) {
    let direct_spans: Vec<&Element> = element
        .child_elements()
        .filter(|child| child.name == "span")
        .collect();
    for child in &direct_spans {
        match child
            .attr("role")
            .map(|value| value.to_ascii_lowercase())
            .as_deref()
        {
            Some("x-bg") => backgrounds.push(parse_generic_track(child, context)),
            Some("x-translation") | Some("x-roman") => {}
            _ => {}
        }
    }
    let main_spans: Vec<&Element> = direct_spans
        .iter()
        .copied()
        .filter(|child| !is_supplementary_role(child.attr("role")))
        .collect();
    let begin = attr_time(element, "begin", context);
    let end = attr_time(element, "end", context);
    let dur = attr_time(element, "dur", context);

    if main_spans.is_empty() {
        let text = if direct_spans.is_empty() {
            element.text_content()
        } else {
            element.direct_text()
        };
        if !text.is_empty() {
            main.push_segment(RawSegment {
                text,
                begin,
                end,
                dur,
            });
        }
        return;
    }

    for child in &element.children {
        match child {
            XmlNode::Text(text) => main.append_inter(text),
            XmlNode::Element(child) => {
                if child.name == "span" && !is_supplementary_role(child.attr("role")) {
                    parse_main_span(child, main, backgrounds, context);
                }
            }
        }
    }
}

fn parse_paragraph(
    paragraph: &Element,
    order: usize,
    context: TimingContext,
) -> Option<RawLine> {
    let mut main = TrackBuilder::new();
    let mut backgrounds = Vec::new();
    for child in &paragraph.children {
        match child {
            XmlNode::Text(text) => main.append_inter(text),
            XmlNode::Element(element) => {
                if element.name != "span" {
                    continue;
                }
                match element
                    .attr("role")
                    .map(|value| value.to_ascii_lowercase())
                    .as_deref()
                {
                    Some("x-bg") => backgrounds.push(parse_generic_track(element, context)),
                    Some("x-translation") | Some("x-roman") => {}
                    _ => parse_main_span(element, &mut main, &mut backgrounds, context),
                }
            }
        }
    }
    let main_track = RawTrack {
        text: main.text,
        segments: main.segments,
        begin: attr_time(paragraph, "begin", context),
        end: attr_time(paragraph, "end", context),
        dur: attr_time(paragraph, "dur", context),
    };
    let main_visible = collapse_ws(&main_track.text);
    let background_visible = backgrounds
        .iter()
        .map(|track| collapse_ws(&track.text))
        .filter(|text| !text.is_empty())
        .collect::<Vec<_>>()
        .join(" ");
    if main_visible.is_empty() && background_visible.is_empty() {
        return None;
    }
    Some(RawLine {
        order,
        begin: main_track.begin,
        end: main_track.end,
        dur: main_track.dur,
        main: main_track,
        backgrounds: backgrounds
            .into_iter()
            .filter(|track| !collapse_ws(&track.text).is_empty())
            .collect(),
    })
}

fn collapse_ws(value: &str) -> String {
    value.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn trim_edge_ws(value: &str) -> &str {
    value.trim_matches(|c: char| c.is_whitespace() || c == '\u{a0}')
}

impl RawLine {
    fn min_raw_begin(&self) -> Option<f64> {
        let mut min: Option<f64> = None;
        let mut consider = |value: Option<f64>| {
            if let Some(value) = value {
                if value >= 0.0 && min.map(|current| value < current).unwrap_or(true) {
                    min = Some(value);
                }
            }
        };
        for track in std::iter::once(&self.main).chain(self.backgrounds.iter()) {
            consider(track.begin);
            for segment in &track.segments {
                consider(segment.begin);
            }
        }
        min
    }

    fn max_raw_end(&self, line_start: f64) -> Option<f64> {
        let mut max: Option<f64> = None;
        let mut consider = |value: Option<f64>| {
            if let Some(value) = value {
                if max.map(|current| value > current).unwrap_or(true) {
                    max = Some(value);
                }
            }
        };
        for track in std::iter::once(&self.main).chain(self.backgrounds.iter()) {
            consider(
                track
                    .end
                    .or_else(|| track.begin.and_then(|begin| track.dur.map(|dur| begin + dur))),
            );
            for segment in &track.segments {
                consider(
                    segment.end.or_else(|| {
                        segment
                            .begin
                            .and_then(|begin| segment.dur.map(|dur| begin + dur))
                    }),
                );
            }
        }
        max.map(|value| if value < line_start { line_start + value } else { value })
    }
}

fn determine_track_offset(track: &RawTrack, line_start: f64, line_end: f64) -> f64 {
    let mut ranges: Vec<(f64, f64)> = track
        .segments
        .iter()
        .filter_map(|segment| {
            segment.begin.map(|begin| {
                let end = segment
                    .end
                    .or_else(|| segment.dur.map(|dur| begin + dur))
                    .unwrap_or(begin);
                (begin, end)
            })
        })
        .collect();
    if ranges.is_empty() {
        let Some(begin) = track.begin else {
            return 0.0;
        };
        let end = track
            .end
            .or_else(|| track.dur.map(|dur| begin + dur))
            .unwrap_or(begin);
        ranges.push((begin, end));
    }
    if ranges.is_empty() || line_start == 0.0 {
        return 0.0;
    }
    let absolute_fits = ranges
        .iter()
        .all(|(start, end)| *start >= line_start && *end <= line_end);
    if absolute_fits {
        return 0.0;
    }
    let relative_fits = ranges.iter().all(|(start, end)| {
        *start >= 0.0 && line_start + *start >= line_start && line_start + *end <= line_end
    });
    if relative_fits {
        line_start
    } else {
        0.0
    }
}

fn resolve_track(track: &RawTrack, line_start: f64, line_end: f64) -> ResolvedTrack {
    let offset = determine_track_offset(track, line_start, line_end);
    let track_start = track.begin.map(|begin| begin + offset).unwrap_or(line_start);
    let track_end = track
        .end
        .map(|end| end + offset)
        .or_else(|| track.dur.map(|dur| track_start + dur))
        .unwrap_or(line_end);
    let starts: Vec<Option<f64>> = track
        .segments
        .iter()
        .map(|segment| segment.begin.map(|begin| begin + offset))
        .collect();
    let mut segments: Vec<ResolvedSegment> = Vec::with_capacity(track.segments.len());
    for (index, segment) in track.segments.iter().enumerate() {
        let start = starts[index];
        let explicit_end = segment
            .end
            .map(|end| end + offset)
            .or_else(|| segment.dur.and_then(|dur| start.map(|start| start + dur)));
        let next_start = starts
            .iter()
            .skip(index + 1)
            .filter_map(|value| *value)
            .next();
        let end = explicit_end
            .or(next_start)
            .or_else(|| start.and_then(|_| Some(track_end)));
        let timing = match (start, end) {
            (Some(start), Some(end)) if end > start && start >= 0.0 => Some((start, end)),
            _ => None,
        };
        segments.push(ResolvedSegment {
            text: segment.text.clone(),
            start: timing.map(|(start, _)| start),
            end: timing.map(|(_, end)| end),
        });
    }
    if !segments.is_empty()
        && segments.iter().all(|segment| segment.start.is_none())
        && track.begin.is_some()
        && (track.end.is_some() || track.dur.is_some())
        && track_end > track_start
    {
        segments = vec![ResolvedSegment {
            text: track.text.clone(),
            start: Some(track_start),
            end: Some(track_end),
        }];
    }
    ResolvedTrack {
        text: trim_edge_ws(&track.text).to_string(),
        start: track_start,
        end: track_end,
        segments,
    }
}

fn timed_words(track: &ResolvedTrack) -> Vec<LyricWord> {
    let mut words: Vec<LyricWord> = track
        .segments
        .iter()
        .filter_map(|segment| match (segment.start, segment.end) {
            (Some(start), Some(end)) if end > start && !segment.text.is_empty() => Some(LyricWord {
                t: (start / 1000.0).max(0.0),
                end: Some((end / 1000.0).max(0.0)),
                text: segment.text.clone(),
            }),
            _ => None,
        })
        .collect();
    words.retain(|word| !word.text.is_empty());
    if let Some(first) = words.first_mut() {
        first.text = first.text.trim_start().to_string();
    }
    if let Some(last) = words.last_mut() {
        last.text = last.text.trim_end().to_string();
    }
    words.retain(|word| !word.text.is_empty());
    words
}

fn track_text(track: &ResolvedTrack, words: &[LyricWord]) -> String {
    if !words.is_empty() {
        let joined: String = words.iter().map(|word| word.text.as_str()).collect();
        let normalized = collapse_ws(&joined);
        if !normalized.is_empty() {
            return normalized;
        }
    }
    collapse_ws(&track.text)
}

pub(crate) fn parse_ttml(ttml: &str) -> Vec<LyricLine> {
    let source = ttml.trim_start_matches('\u{feff}').trim_start();
    if source.is_empty() {
        return Vec::new();
    }
    let Ok(root) = parse_xml(source) else {
        return Vec::new();
    };
    if root.name != "tt" {
        return Vec::new();
    }
    let context = read_timing_context(&root);
    let body = root.find_first("body");
    let body_start = body
        .and_then(|element| attr_time(element, "begin", context))
        .unwrap_or(0.0);
    let body_end = body.and_then(|element| {
        attr_time(element, "end", context).or_else(|| {
            attr_time(element, "dur", context).map(|dur| body_start + dur)
        })
    });
    let mut paragraphs: Vec<&Element> = Vec::new();
    root.collect_descendants("p", &mut paragraphs);
    let raw_lines: Vec<RawLine> = paragraphs
        .iter()
        .enumerate()
        .filter_map(|(index, paragraph)| parse_paragraph(paragraph, index, context))
        .collect();
    if raw_lines.is_empty() {
        return Vec::new();
    }

    let starts: Vec<Option<f64>> = raw_lines
        .iter()
        .map(|line| line.begin.or_else(|| line.min_raw_begin()))
        .collect();

    let mut out: Vec<(Option<f64>, usize, LyricLine)> = Vec::with_capacity(raw_lines.len());
    for (index, raw) in raw_lines.iter().enumerate() {
        let Some(line_start) = starts[index] else {
            let main_text = collapse_ws(&raw.main.text);
            let background_text = raw
                .backgrounds
                .iter()
                .map(|track| collapse_ws(&track.text))
                .filter(|text| !text.is_empty())
                .collect::<Vec<_>>()
                .join(" ");
            let text = if main_text.is_empty() {
                background_text
            } else {
                main_text
            };
            if text.is_empty() {
                continue;
            }
            out.push((None, raw.order, LyricLine::new(None, text)));
            continue;
        };
        let next_start = starts
            .iter()
            .skip(index + 1)
            .filter_map(|value| *value)
            .find(|value| *value > line_start);
        let declared_end = raw
            .end
            .or_else(|| raw.dur.map(|dur| line_start + dur));
        let preliminary_end = declared_end
            .or_else(|| raw.max_raw_end(line_start))
            .or(next_start)
            .or_else(|| body_end.filter(|end| *end > line_start))
            .unwrap_or(line_start + 4000.0);
        let preliminary_end = if preliminary_end <= line_start {
            line_start + 4000.0
        } else {
            preliminary_end
        };

        let main = resolve_track(&raw.main, line_start, preliminary_end);
        let backgrounds: Vec<ResolvedTrack> = raw
            .backgrounds
            .iter()
            .map(|track| resolve_track(track, line_start, preliminary_end))
            .collect();

        let mut min_segment_start: Option<f64> = None;
        let mut max_segment_end: Option<f64> = None;
        for track in std::iter::once(&main).chain(backgrounds.iter()) {
            for segment in &track.segments {
                if let Some(start) = segment.start {
                    if start >= 0.0
                        && min_segment_start
                            .map(|current| start < current)
                            .unwrap_or(true)
                    {
                        min_segment_start = Some(start);
                    }
                }
                if let Some(end) = segment.end {
                    if max_segment_end
                        .map(|current| end > current)
                        .unwrap_or(true)
                    {
                        max_segment_end = Some(end);
                    }
                }
            }
        }
        let effective_start = min_segment_start
            .map(|value| value.min(line_start))
            .unwrap_or(line_start)
            .max(0.0);
        let effective_end = max_segment_end
            .map(|value| value.max(preliminary_end))
            .unwrap_or(preliminary_end);
        if effective_end <= effective_start {
            continue;
        }

        let main_words = timed_words(&main);
        let mut main_text = track_text(&main, &main_words);
        let mut background_groups: Vec<LyricBackground> = Vec::new();
        for track in &backgrounds {
            let words = timed_words(track);
            let text = track_text(track, &words);
            if text.is_empty() {
                continue;
            }
            let t = words
                .first()
                .map(|word| word.t)
                .unwrap_or((track.start / 1000.0).max(0.0));
            let end = words
                .last()
                .and_then(|word| word.end)
                .or_else(|| Some((track.end / 1000.0).max(0.0)))
                .filter(|end| *end > t);
            background_groups.push(LyricBackground {
                t,
                end,
                text,
                words,
            });
        }
        if main_text.is_empty() && !background_groups.is_empty() {
            main_text = background_groups
                .iter()
                .map(|group| group.text.as_str())
                .collect::<Vec<_>>()
                .join(" ");
        }
        if main_text.is_empty() && background_groups.is_empty() {
            continue;
        }
        let mut line = LyricLine::new(
            Some((effective_start / 1000.0).max(0.0)),
            main_text,
        );
        line.end = Some((effective_end / 1000.0).max(0.0));
        line.words = main_words;
        line.background = background_groups;
        out.push((line.t, raw.order, line));
    }

    out.sort_by(|a, b| {
        let at = a.0.unwrap_or(f64::MAX);
        let bt = b.0.unwrap_or(f64::MAX);
        at.partial_cmp(&bt)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then_with(|| a.1.cmp(&b.1))
    });
    out.into_iter().map(|(_, _, line)| line).collect()
}
