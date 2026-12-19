//! The composer's prompt language, read on every edit: Markdown marks,
//! fences, code, links, mentions, `~` paths, `/` commands, `$` skills, `#`
//! snippets and `[name]` attachment citations. It gives the segments of the
//! text in the style that wins there and the ranges shown as chips; TSX
//! turns both into the input's `decorations`. A port of packages/ui's
//! `composerHighlight.ts`, `composer/language/*` and
//! `findAttachmentCitationRanges`, in Rust because it reads the whole
//! prompt on each key.
//!
//! Offsets are UTF-16 units, as the input and JS count them.

use std::collections::HashSet;

use nsh_core::prelude::*;

use crate::code_fence::{self, Code};

/// What the composer knows that the text alone does not say.
#[derive(Clone, Debug, Default, JsObject)]
pub struct LanguageContext {
    /// The prompt goes to the shell: nothing is styled.
    pub shell: bool,
    /// Agents an `@name` names (lowercase).
    pub agents: Vec<String>,
    /// File mentions picked from the list (`@src/a.ts`, as picked).
    pub mentions: Vec<String>,
    /// Commands a leading `/name` runs (lowercase).
    pub commands: Vec<String>,
    /// Skills a `$name` names (lowercase).
    pub skills: Vec<String>,
    /// Snippets a `#name` names (lowercase).
    pub snippets: Vec<String>,
    /// Files attached to the draft, cited as `[name]`.
    pub attachments: Vec<String>,
    /// Files the draft cites that are lost, shown as chips that say so.
    pub missing: Vec<String>,
    /// Sessions linked in the text (`openchamber://session/<id>`), shown as
    /// chips with their titles.
    pub sessions: Vec<SessionLink>,
    /// Where the edit being typed ends: a mention or a token ending there
    /// is still being typed and shows as text, not as a chip.
    pub typing_end: Option<u32>,
}

/// A session link and the title its chip shows.
#[derive(Clone, Debug, Default, JsObject)]
pub struct SessionLink {
    /// The link as it is in the text.
    pub link: String,
    /// The session's title.
    pub title: String,
}

/// A run of the text in one style.
#[derive(Clone, Debug, PartialEq, JsObject)]
pub struct Segment {
    /// Where it starts.
    pub start: u32,
    /// Where it ends.
    pub end: u32,
    /// The style that wins over it: `mentionFile`, `mentionAgent`,
    /// `mentionCommand`, `mentionSnippet`, `code`, `codeFence`, `path`,
    /// `link`, `linkUrl`, `heading`, `attention`, `blockquote`,
    /// `listMarker`, `marker`, or `""` for plain text; in a fence of a
    /// language with colors, `codeText`, or what the code is:
    /// `syntaxKeyword`, `syntaxString`, `syntaxNumber`, `syntaxComment`,
    /// `syntaxFunction`, `syntaxType`, `syntaxVariable`, `syntaxOperator`.
    pub style: String,
    /// Inside `**strong**` text.
    pub strong: bool,
    /// Inside `*emphasis*`.
    pub emphasis: bool,
}

/// A range shown as a chip.
#[derive(Clone, Debug, PartialEq, JsObject)]
pub struct Chip {
    /// Where it starts.
    pub start: u32,
    /// Where it ends.
    pub end: u32,
    /// `attachment`, `missing` (an attachment that is lost), `file`,
    /// `folder`, `agent`, `skill`, `snippet` or `session`.
    pub kind: String,
    /// What the chip shows when it is not text of its own range (a
    /// session's title); empty otherwise.
    pub label: String,
    /// Where its label starts in the text: what comes before it from
    /// `start` is not shown (`@`, a path's folders, `[`).
    pub label_start: u32,
    /// Where its label ends: what comes after it up to `end` is not shown
    /// (`]`).
    pub label_end: u32,
}

/// What [`Composer::read`] found.
#[derive(Clone, Debug, Default, JsObject)]
pub struct Reading {
    /// Styled runs, in order; plain text between them is not listed.
    pub segments: Vec<Segment>,
    /// Chips, in order, not overlapping.
    pub chips: Vec<Chip>,
}

/// The composer's prompt language.
#[module]
pub struct ComposerLanguage;

#[module]
impl ComposerLanguage {
    /// Reads `text` in `context`: its styled segments and its chips.
    pub fn read(text: String, context: LanguageContext) -> Reading {
        read(&text, &context)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Style {
    MentionFile,
    MentionAgent,
    MentionCommand,
    MentionSnippet,
    Code,
    CodeFence,
    CodeText,
    Syntax(Code),
    Path,
    Link,
    LinkUrl,
    Heading,
    Attention,
    Blockquote,
    ListMarker,
    Marker,
    Strong,
    Emphasis,
}

impl Style {
    fn priority(self) -> u32 {
        match self {
            Style::MentionFile | Style::MentionAgent | Style::MentionCommand | Style::MentionSnippet => 100,
            Style::Syntax(_) => 94,
            Style::CodeText => 91,
            Style::Code | Style::CodeFence => 90,
            Style::Path => 85,
            Style::Link => 80,
            Style::LinkUrl => 78,
            Style::Heading => 70,
            Style::Attention => 60,
            Style::Strong | Style::Emphasis => 50,
            Style::Blockquote => 40,
            Style::ListMarker => 35,
            Style::Marker => 10,
        }
    }

    fn name(self) -> &'static str {
        match self {
            Style::MentionFile => "mentionFile",
            Style::MentionAgent => "mentionAgent",
            Style::MentionCommand => "mentionCommand",
            Style::MentionSnippet => "mentionSnippet",
            Style::Code => "code",
            Style::CodeFence => "codeFence",
            Style::CodeText => "codeText",
            Style::Syntax(Code::Keyword) => "syntaxKeyword",
            Style::Syntax(Code::String) => "syntaxString",
            Style::Syntax(Code::Number) => "syntaxNumber",
            Style::Syntax(Code::Comment) => "syntaxComment",
            Style::Syntax(Code::Function) => "syntaxFunction",
            Style::Syntax(Code::Type) => "syntaxType",
            Style::Syntax(Code::Variable) => "syntaxVariable",
            Style::Syntax(Code::Operator) => "syntaxOperator",
            Style::Path => "path",
            Style::Link => "link",
            Style::LinkUrl => "linkUrl",
            Style::Heading => "heading",
            Style::Attention => "attention",
            Style::Blockquote => "blockquote",
            Style::ListMarker => "listMarker",
            Style::Marker => "marker",
            Style::Strong => "strong",
            Style::Emphasis => "emphasis",
        }
    }
}

#[derive(Clone, Copy, Debug)]
struct Range {
    start: usize,
    end: usize,
    style: Style,
}

fn is_space(c: u16) -> bool {
    matches!(c, 0x20 | 0x09 | 0x0a | 0x0d | 0x0b | 0x0c | 0xa0 | 0x2028 | 0x2029 | 0x3000)
        || (0x2000..=0x200a).contains(&c)
}

fn is_word(c: u16) -> bool {
    c == u16::from(b'_') || (c < 128 && (c as u8).is_ascii_alphanumeric())
}

fn find(units: &[u16], needle: &[u16], from: usize) -> Option<usize> {
    if needle.is_empty() || from >= units.len() {
        return None;
    }
    units[from..]
        .windows(needle.len())
        .position(|w| w == needle)
        .map(|i| i + from)
}

fn find_unit(units: &[u16], unit: u16, from: usize) -> Option<usize> {
    units.get(from..)?.iter().position(|&u| u == unit).map(|i| i + from)
}

fn string(units: &[u16]) -> String {
    String::from_utf16_lossy(units)
}

const fn u(c: u8) -> u16 {
    c as u16
}

// --- Markdown -------------------------------------------------------------

fn opens_emphasis(s: &[u16], i: usize, run: usize) -> bool {
    let before = i.checked_sub(1).map(|b| s[b]);
    let Some(&after) = s.get(i + run) else {
        return false;
    };
    if is_space(after) {
        return false;
    }
    if s[i] == u(b'_') && before.is_some_and(is_word) {
        return false;
    }
    before.is_none_or(|b| !is_word(b)) || s[i] == u(b'*')
}

fn closes_emphasis(s: &[u16], i: usize, run: usize) -> bool {
    let Some(before) = i.checked_sub(1).map(|b| s[b]) else {
        return false;
    };
    if is_space(before) {
        return false;
    }
    if s[i] == u(b'_') && s.get(i + run).is_some_and(|&a| is_word(a)) {
        return false;
    }
    true
}

fn match_emphasis(s: &[u16], i: usize) -> Option<(usize, usize)> {
    let c = s[i];
    let run = s[i..].iter().take(3).take_while(|&&x| x == c).count();
    if run == 0 || !opens_emphasis(s, i, run) {
        return None;
    }
    let marker = vec![c; run];
    let mut search = i + run;
    while search < s.len() {
        let close = find(s, &marker, search)?;
        if s.get(close + run) == Some(&c) {
            search = close + run + 1;
            continue;
        }
        if closes_emphasis(s, close, run) {
            return Some((close + run, run));
        }
        search = close + run;
    }
    None
}

fn scan_inline(s: &[u16], base: usize, out: &mut Vec<Range>) {
    let mut i = 0;
    while i < s.len() {
        let c = s[i];
        if c == u(b'`') {
            let run = s[i..].iter().take_while(|&&x| x == c).count();
            if let Some(close) = find(s, &vec![c; run], i + run) {
                let end = close + run;
                out.push(Range { start: base + i, end: base + end, style: Style::Code });
                i = end;
                continue;
            }
        }
        if c == u(b'[')
            && let Some(len) = link_at(s, i, out, base)
        {
            i += len;
            continue;
        }
        if (c == u(b'*') || c == u(b'_'))
            && let Some((end, run)) = match_emphasis(s, i)
        {
            let content_start = base + i + run;
            let content_end = base + end - run;
            out.push(Range { start: base + i, end: content_start, style: Style::Marker });
            if run >= 2 {
                out.push(Range { start: content_start, end: content_end, style: Style::Strong });
            }
            if run != 2 {
                out.push(Range { start: content_start, end: content_end, style: Style::Emphasis });
            }
            out.push(Range { start: content_end, end: base + end, style: Style::Marker });
            scan_inline(&s[i + run..end - run], content_start, out);
            i = end;
            continue;
        }
        i += 1;
    }
}

/// `[text](url)` at `i`: its ranges and its length.
fn link_at(s: &[u16], i: usize, out: &mut Vec<Range>, base: usize) -> Option<usize> {
    let mut j = i + 1;
    while j < s.len() && s[j] != u(b']') && s[j] != u(b'\n') {
        j += 1;
    }
    if s.get(j) != Some(&u(b']')) || s.get(j + 1) != Some(&u(b'(')) {
        return None;
    }
    let mut k = j + 2;
    while k < s.len() && s[k] != u(b')') && s[k] != u(b'\n') {
        k += 1;
    }
    if s.get(k) != Some(&u(b')')) {
        return None;
    }
    let p = base + i;
    let text_end = base + j;
    let url_start = base + j + 2;
    let url_end = base + k;
    out.push(Range { start: p, end: p + 1, style: Style::Marker });
    if text_end > p + 1 {
        out.push(Range { start: p + 1, end: text_end, style: Style::Link });
    }
    out.push(Range { start: text_end, end: url_start, style: Style::Marker });
    if url_end > url_start {
        out.push(Range { start: url_start, end: url_end, style: Style::LinkUrl });
    }
    out.push(Range { start: url_end, end: url_end + 1, style: Style::Marker });
    Some(k + 1 - i)
}

fn leading_space(line: &[u16]) -> usize {
    line.iter().take_while(|&&c| is_space(c)).count()
}

/// A fence's marker (``` or ~~~, 3 or more) opening `line`.
fn fence_open(line: &[u16]) -> Option<(u16, usize)> {
    let lead = leading_space(line);
    let c = *line.get(lead)?;
    if c != u(b'`') && c != u(b'~') {
        return None;
    }
    let run = line[lead..].iter().take_while(|&&x| x == c).count();
    (run >= 3).then_some((c, run))
}

fn fence_close(line: &[u16], marker: (u16, usize)) -> bool {
    let lead = leading_space(line);
    let run = line[lead..].iter().take_while(|&&x| x == marker.0).count();
    run >= marker.1 && line[lead + run..].iter().all(|&c| is_space(c))
}

/// A line's block marker: the spaces before it, its length and the spaces
/// after it, when `matches` takes the characters after the indent.
fn block_marker(line: &[u16], marker: impl Fn(&[u16]) -> usize, space_needed: bool) -> Option<(usize, usize, usize)> {
    let lead = leading_space(line);
    let len = marker(&line[lead..]);
    if len == 0 {
        return None;
    }
    let gap = line[lead + len..].iter().take_while(|&&c| is_space(c)).count();
    if space_needed && gap == 0 {
        return None;
    }
    Some((lead, len, gap))
}

/// The language a fence's opening `line` names.
fn fence_info(line: &[u16]) -> String {
    let at = leading_space(line);
    let at = at + line.get(at).map_or(0, |&c| line[at..].iter().take_while(|&&x| x == c).count());
    string(&line[at..]).split_whitespace().next().unwrap_or_default().to_owned()
}

/// The colors of the code `s[start..end]` between the marks of a fence of
/// the language `info`.
fn fence_code(
    s: &[u16], start: usize, end: usize, info: &str, budget: &mut FenceBudget, out: &mut Vec<Range>,
) {
    if start >= end {
        return;
    }
    let Some(syntax) = code_fence::syntax(info) else {
        out.push(Range { start, end, style: Style::CodeFence });
        return;
    };
    out.push(Range { start, end, style: Style::CodeText });
    if budget.pieces == 0 || end - start > budget.bytes {
        return;
    }
    let code = string(&s[start..end]);
    if code.len() > budget.bytes {
        return;
    }
    budget.bytes -= code.len();
    let pieces = code_fence::read(syntax, &code);
    if pieces.len() > budget.pieces {
        return;
    }
    budget.pieces -= pieces.len();
    let units = |text: &str| text.encode_utf16().count();
    let (mut byte, mut unit) = (0, start);
    for (piece, kind) in pieces {
        let start = unit + units(&code[byte..piece.start]);
        let end = start + units(&code[piece.clone()]);
        out.push(Range { start, end, style: Style::Syntax(kind) });
        (byte, unit) = (piece.end, end);
    }
}

/// Bounds the syntax work and the ranges sent to the native input per draft.
struct FenceBudget {
    bytes: usize,
    pieces: usize,
}

fn tokenize_markdown(s: &[u16], out: &mut Vec<Range>) {
    let mut line_start = 0;
    let mut fence: Option<(u16, usize)> = None;
    let mut body = (0, String::new());
    let mut budget = FenceBudget { bytes: code_fence::MAX_LENGTH, pieces: 512 };
    while line_start <= s.len() {
        let line_end = find_unit(s, u(b'\n'), line_start).unwrap_or(s.len());
        let line = &s[line_start..line_end];
        let next = line_end + 1;
        if let Some(marker) = fence {
            if fence_close(line, marker) {
                fence = None;
                fence_code(s, body.0, line_start - 1, &body.1, &mut budget, out);
                out.push(Range { start: line_start, end: line_end, style: Style::CodeFence });
            }
        } else if let Some(marker) = fence_open(line) {
            fence = Some(marker);
            body = (next, fence_info(line));
            out.push(Range { start: line_start, end: line_end, style: Style::CodeFence });
        } else {
            block_line(line, line_start, line_end, out);
        }
        line_start = next;
    }
    if fence.is_some() {
        fence_code(s, body.0, s.len(), &body.1, &mut budget, out);
    }
}

fn block_line(line: &[u16], line_start: usize, line_end: usize, out: &mut Vec<Range>) {
    let run_of = |c: u8, max: usize| {
        move |rest: &[u16]| {
            let n = rest.iter().take_while(|&&x| x == u(c)).count();
            if n >= 1 && n <= max { n } else { 0 }
        }
    };
    let blocks: [(Box<dyn Fn(&[u16]) -> usize>, bool, Option<Style>, Style); 3] = [
        (Box::new(|rest: &[u16]| if rest.starts_with(&[u(b'!'); 3]) { 3 } else { 0 }), true, Some(Style::Attention), Style::Marker),
        (Box::new(run_of(b'#', 6)), true, Some(Style::Heading), Style::Marker),
        (Box::new(run_of(b'>', usize::MAX)), false, Some(Style::Blockquote), Style::Marker),
    ];
    for (marker, space_needed, content, marker_style) in blocks.iter() {
        if let Some((lead, len, gap)) = block_marker(line, marker, *space_needed) {
            // `>` takes one optional space after it.
            let gap = if *space_needed { gap } else { gap.min(1) };
            let marker_start = line_start + lead;
            let marker_end = marker_start + len;
            out.push(Range { start: marker_start, end: marker_end, style: *marker_style });
            let content_start = marker_end + gap;
            if line_end > content_start {
                if let Some(style) = content {
                    out.push(Range { start: content_start, end: line_end, style: *style });
                }
                scan_inline(&line[content_start - line_start..], content_start, out);
            }
            return;
        }
    }
    let list = |rest: &[u16]| {
        if let Some(&c) = rest.first()
            && (c == u(b'-') || c == u(b'*') || c == u(b'+'))
        {
            return 1;
        }
        let digits = rest.iter().take(9).take_while(|&&c| c < 128 && (c as u8).is_ascii_digit()).count();
        if digits > 0 && matches!(rest.get(digits), Some(&c) if c == u(b'.') || c == u(b')')) {
            digits + 1
        } else {
            0
        }
    };
    if let Some((lead, len, gap)) = block_marker(line, list, true) {
        let marker_start = line_start + lead;
        let marker_end = marker_start + len;
        out.push(Range { start: marker_start, end: marker_end, style: Style::ListMarker });
        let content_start = marker_end + gap;
        scan_inline(&line[content_start - line_start..], content_start, out);
        return;
    }
    scan_inline(line, line_start, out);
}

// --- Mentions, paths, tokens ----------------------------------------------

fn mention_boundary(s: &[u16], i: usize) -> bool {
    i == 0 || {
        let c = s[i - 1];
        is_space(c) || "()[]{}<>\"'`,.;:".encode_utf16().any(|b| b == c)
    }
}

fn trim_noise(name: &[u16]) -> (usize, usize) {
    let leading = "`\"'<([{";
    let trailing = ")]},.;:!?`\"'>";
    let mut a = 0;
    while a < name.len() && leading.encode_utf16().any(|c| c == name[a]) {
        a += 1;
    }
    let mut b = name.len();
    while b > a && trailing.encode_utf16().any(|c| c == name[b - 1]) {
        b -= 1;
    }
    (a, b)
}

struct Mention {
    start: usize,
    end: usize,
    name: String,
    name_start: usize,
}

fn scan_mentions(s: &[u16], confirmed: &[String]) -> Vec<Mention> {
    let mut spaced: Vec<Vec<u16>> = confirmed
        .iter()
        .filter(|m| m.chars().any(char::is_whitespace))
        .map(|m| m.encode_utf16().collect())
        .collect();
    spaced.sort_by_key(|p| std::cmp::Reverse(p.len()));
    let end_boundary = |c: u16| is_space(c) || ")]},.;:!?`\"'>".encode_utf16().any(|b| b == c);
    let mut out = Vec::new();
    let mut i = 0;
    while let Some(at) = find_unit(s, u(b'@'), i) {
        i = at + 1;
        if !mention_boundary(s, at) {
            continue;
        }
        if let Some(path) = spaced.iter().find(|p| {
            s[at + 1..].starts_with(p) && s.get(at + 1 + p.len()).is_none_or(|&c| end_boundary(c))
        }) {
            let end = at + 1 + path.len();
            out.push(Mention { start: at, end, name: string(path), name_start: at + 1 });
            i = end;
            continue;
        }
        let raw_end = s[at + 1..].iter().position(|&c| is_space(c)).map_or(s.len(), |p| at + 1 + p);
        let (a, b) = trim_noise(&s[at + 1..raw_end]);
        if a >= b {
            continue;
        }
        out.push(Mention {
            start: at,
            end: at + 1 + b,
            name: string(&s[at + 1 + a..at + 1 + b]),
            name_start: at + 1 + a,
        });
        i = raw_end.max(at + 1);
    }
    out
}

fn path_boundary(c: u16) -> bool {
    is_space(c) || "()[]{}<>\"'`,;:".encode_utf16().any(|b| b == c)
}

fn scan_paths(s: &[u16], out: &mut Vec<Range>) {
    let mut i = 0;
    while let Some(at) = find_unit(s, u(b'~'), i) {
        i = at + 1;
        if at > 0 && !path_boundary(s[at - 1]) {
            continue;
        }
        let raw_end = s[at + 1..]
            .iter()
            .position(|&c| is_space(c) || c == u(b'~'))
            .map_or(s.len(), |p| at + 1 + p);
        let mut end = raw_end;
        while end > at + 1 && ")]},.;:!?`\"'>".encode_utf16().any(|c| c == s[end - 1]) {
            end -= 1;
        }
        let path = &s[at + 1..end];
        let has_ext = path.windows(2).any(|w| w[0] == u(b'.') && w[1] < 128 && (w[1] as u8).is_ascii_alphabetic());
        if path.is_empty() || !(path.contains(&u(b'/')) || path.contains(&u(b'\\')) || has_ext) {
            continue;
        }
        out.push(Range { start: at, end, style: Style::Path });
    }
}

struct Token {
    start: usize,
    end: usize,
}

fn token_name_len(s: &[u16], from: usize, skill: bool) -> usize {
    let alnum = |c: u16| c < 128 && (c as u8).is_ascii_alphanumeric();
    let word = |c: u16| alnum(c) || c == u(b'_') || c == u(b'-');
    let part = |at: usize| -> usize {
        if s.get(at).is_none_or(|&c| !alnum(c)) {
            return 0;
        }
        1 + s[at + 1..].iter().take_while(|&&c| word(c)).count()
    };
    let mut len = part(from);
    if len == 0 || !skill {
        return len;
    }
    if s.get(from + len) == Some(&u(b':')) {
        let more = part(from + len + 1);
        if more > 0 {
            len += 1 + more;
            while s.get(from + len) == Some(&u(b'.')) {
                let next = part(from + len + 1);
                if next == 0 {
                    break;
                }
                len += 1 + next;
            }
        }
    }
    len
}

/// Tokens `sigil name` after a space or at the start, whose name (or the
/// part before its first `:`) is in `known`, case-insensitively.
fn known_tokens(s: &[u16], sigils: &[u16], known: &HashSet<String>, skill: bool) -> Vec<Token> {
    if known.is_empty() {
        return Vec::new();
    }
    let mut out = Vec::new();
    for (i, &c) in s.iter().enumerate() {
        if !sigils.contains(&c) || (i > 0 && !is_space(s[i - 1])) {
            continue;
        }
        let len = token_name_len(s, i + 1, skill);
        if len == 0 {
            continue;
        }
        let name = string(&s[i + 1..i + 1 + len]);
        if known.contains(&name.to_lowercase()) {
            out.push(Token { start: i, end: i + 1 + len });
        } else if let Some(colon) = name.find(':')
            && colon > 0
            && known.contains(&name[..colon].to_lowercase())
        {
            out.push(Token { start: i, end: i + 1 + name[..colon].encode_utf16().count() });
        }
    }
    out
}

fn citations(s: &[u16], names: &HashSet<String>) -> Vec<(usize, usize)> {
    let mut out = Vec::new();
    if names.is_empty() {
        return out;
    }
    let mut cursor = 0;
    while let Some(start) = find_unit(s, u(b'['), cursor) {
        let Some(end) = find_unit(s, u(b']'), start + 1) else {
            break;
        };
        if s.get(end + 1) != Some(&u(b'(')) && names.contains(&string(&s[start + 1..end]).trim().to_lowercase()) {
            out.push((start, end + 1));
        }
        cursor = end + 1;
    }
    out
}

// --- Resolution -----------------------------------------------------------

fn resolve(len: usize, ranges: &[Range]) -> Vec<Segment> {
    let mut bounds: Vec<usize> = ranges
        .iter()
        .flat_map(|r| [r.start, r.end])
        .chain([0, len])
        .filter(|&b| b <= len)
        .collect();
    bounds.sort_unstable();
    bounds.dedup();
    let mut by_start: Vec<(usize, &Range)> = ranges.iter().enumerate().filter(|(_, r)| r.end > r.start).collect();
    by_start.sort_by_key(|(i, r)| (r.start, *i));
    let mut active: Vec<(usize, &Range)> = Vec::new();
    let mut next = 0;
    let mut out: Vec<Segment> = Vec::new();
    for w in bounds.windows(2) {
        let (a, b) = (w[0], w[1]);
        while next < by_start.len() && by_start[next].1.start <= a {
            active.push(by_start[next]);
            next += 1;
        }
        active.retain(|(_, r)| r.end > a);
        let mut best: Option<(u32, usize, Style)> = None;
        let (mut strong, mut emphasis) = (false, false);
        for &(index, r) in &active {
            match r.style {
                Style::Strong => strong = true,
                Style::Emphasis => emphasis = true,
                style => {
                    let p = style.priority();
                    if best.is_none_or(|(bp, bi, _)| p > bp || (p == bp && index < bi)) {
                        best = Some((p, index, style));
                    }
                }
            }
        }
        let style = best.map_or("", |(_, _, s)| s.name());
        if style.is_empty() && !strong && !emphasis {
            continue;
        }
        if let Some(last) = out.last_mut()
            && last.end == a as u32
            && last.style == style
            && last.strong == strong
            && last.emphasis == emphasis
        {
            last.end = b as u32;
            continue;
        }
        out.push(Segment { start: a as u32, end: b as u32, style: style.to_owned(), strong, emphasis });
    }
    out
}

fn lower_set(list: &[String]) -> HashSet<String> {
    list.iter().map(|n| n.to_lowercase()).collect()
}

/// Reads `text`: the work of [`ComposerLanguage::read`].
pub fn read(text: &str, context: &LanguageContext) -> Reading {
    if text.is_empty() || context.shell {
        return Reading::default();
    }
    let s: Vec<u16> = text.encode_utf16().collect();
    let mut ranges = Vec::new();
    tokenize_markdown(&s, &mut ranges);
    let agents = lower_set(&context.agents);
    let confirmed: HashSet<&str> = context.mentions.iter().map(String::as_str).collect();
    let mut chips: Vec<Chip> = Vec::new();
    let typing = context.typing_end.map(|e| e as usize);
    let chip = |start: usize, end: usize, kind: &str, label_start: usize, label_end: usize| Chip {
        start: start as u32,
        end: end as u32,
        kind: kind.to_owned(),
        label: String::new(),
        label_start: label_start as u32,
        label_end: label_end as u32,
    };
    if s.contains(&u(b'@')) {
        for m in scan_mentions(&s, &context.mentions) {
            if m.name.contains(['<', '>']) {
                continue;
            }
            let agent = agents.contains(&m.name.to_lowercase());
            let picked = confirmed.contains(m.name.as_str());
            if !agent && !picked {
                continue;
            }
            ranges.push(Range {
                start: m.start,
                end: m.end,
                style: if agent { Style::MentionAgent } else { Style::MentionFile },
            });
            if typing == Some(m.end) {
                continue;
            }
            let (kind, label_start) = if agent {
                ("agent", m.name_start)
            } else {
                let trimmed = m.name.trim_end_matches(['/', '\\']);
                let folder = trimmed.len() < m.name.len();
                let base = trimmed.rfind(['/', '\\']).map_or(0, |p| p + 1);
                let base_units = m.name[..base].encode_utf16().count();
                (if folder { "folder" } else { "file" }, m.name_start + base_units)
            };
            chips.push(chip(m.start, m.end, kind, label_start, m.end));
        }
    }
    scan_paths(&s, &mut ranges);
    for t in known_tokens(&s, &[u(b'/')], &lower_set(&context.commands), false) {
        ranges.push(Range { start: t.start, end: t.end, style: Style::MentionCommand });
    }
    let skills = lower_set(&context.skills);
    let dollar: Vec<u16> = "$¥￥＄".encode_utf16().collect();
    for t in known_tokens(&s, &dollar, &skills, true) {
        ranges.push(Range { start: t.start, end: t.end, style: Style::MentionCommand });
        if typing != Some(t.end) {
            chips.push(chip(t.start, t.end, "skill", t.start + 1, t.end));
        }
    }
    for t in known_tokens(&s, &[u(b'#')], &lower_set(&context.snippets), false) {
        ranges.push(Range { start: t.start, end: t.end, style: Style::MentionSnippet });
        if typing != Some(t.end) {
            chips.push(chip(t.start, t.end, "snippet", t.start + 1, t.end));
        }
    }
    for (names, kind) in [(&context.attachments, "attachment"), (&context.missing, "missing")] {
        for (start, end) in citations(&s, &lower_set(names)) {
            ranges.push(Range { start, end, style: Style::MentionFile });
            let inner = &s[start + 1..end - 1];
            let lead = leading_space(inner);
            let trail = inner.iter().rev().take_while(|&&c| is_space(c)).count();
            chips.push(chip(start, end, kind, start + 1 + lead, end - 1 - trail.min(inner.len() - lead)));
        }
    }
    for session in &context.sessions {
        let link: Vec<u16> = session.link.encode_utf16().collect();
        let mut from = 0;
        while let Some(at) = find(&s, &link, from) {
            from = at + link.len();
            let end = from;
            if s.get(end).is_some_and(|&c| !is_space(c) && !".,;:!?)".encode_utf16().any(|p| p == c)) {
                continue;
            }
            ranges.push(Range { start: at, end, style: Style::Link });
            let mut c = chip(at, end, "session", at, end);
            c.label = session.title.clone();
            chips.push(c);
        }
    }
    chips.sort_by_key(|c| c.start);
    let mut last_end = 0;
    chips.retain(|c| {
        let keep = c.start >= last_end;
        if keep {
            last_end = c.end;
        }
        keep
    });
    Reading { segments: resolve(s.len(), &ranges), chips }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn styles(text: &str, context: &LanguageContext) -> Vec<(String, String)> {
        let units: Vec<u16> = text.encode_utf16().collect();
        read(text, context)
            .segments
            .into_iter()
            .map(|s| (string(&units[s.start as usize..s.end as usize]), s.style))
            .collect()
    }

    #[test]
    fn code_marks_and_links() {
        let c = LanguageContext::default();
        assert_eq!(
            styles("run `cargo test` now", &c),
            [("`cargo test`".to_owned(), "code".to_owned())]
        );
        let s = styles("see [docs](https://x.dev)", &c);
        assert!(s.contains(&("docs".to_owned(), "link".to_owned())), "{s:?}");
        assert!(s.contains(&("https://x.dev".to_owned(), "linkUrl".to_owned())), "{s:?}");
    }

    #[test]
    fn strong_and_emphasis_add_to_the_winner() {
        let reading = read("a **bold** and *it*", &LanguageContext::default());
        let strong: Vec<_> = reading.segments.iter().filter(|s| s.strong).collect();
        assert_eq!(strong.len(), 1);
        assert_eq!((strong[0].start, strong[0].end), (4, 8));
        assert!(reading.segments.iter().any(|s| s.emphasis && s.start == 16 && s.end == 18));
    }

    #[test]
    fn fences_headings_lists_and_quotes() {
        let c = LanguageContext::default();
        let text = "# Title\n- item\n> quote\n```ts\nlet a = `x`\n```\nafter `y`";
        let s = styles(text, &c);
        assert!(s.contains(&("#".to_owned(), "marker".to_owned())), "{s:?}");
        assert!(s.contains(&("Title".to_owned(), "heading".to_owned())), "{s:?}");
        assert!(s.contains(&("-".to_owned(), "listMarker".to_owned())), "{s:?}");
        assert!(s.contains(&("quote".to_owned(), "blockquote".to_owned())), "{s:?}");
        assert!(s.contains(&("```ts".to_owned(), "codeFence".to_owned())), "{s:?}");
        assert!(s.contains(&("let".to_owned(), "syntaxKeyword".to_owned())), "{s:?}");
        assert!(s.contains(&("`x`".to_owned(), "syntaxString".to_owned())), "{s:?}");
        assert!(s.contains(&("`y`".to_owned(), "code".to_owned())), "{s:?}");
    }

    #[test]
    fn fences_of_a_known_language_color_their_code() {
        let c = LanguageContext::default();
        let s = styles("```ts title=x\nconst é = 1\n```\n```rust\nlet b\n```", &c);
        assert!(s.contains(&("const".to_owned(), "syntaxKeyword".to_owned())), "{s:?}");
        assert!(s.contains(&("1".to_owned(), "syntaxNumber".to_owned())), "{s:?}");
        assert!(s.iter().any(|(t, st)| t.contains("let b") && st == "codeFence"), "{s:?}");
        // Still being typed, and with nothing in it.
        let s = styles("```ts\nconst", &c);
        assert!(s.contains(&("const".to_owned(), "syntaxKeyword".to_owned())), "{s:?}");
        let s = styles("```ts\n```", &c);
        assert!(s.iter().all(|(_, st)| st == "codeFence"), "{s:?}");
        assert!(styles("```ts", &c).iter().all(|(_, st)| st == "codeFence"));

        let many = "```ts\nlet x = 1;\n```\n".repeat(250);
        let spans = styles(&many, &c);
        let syntax = spans.iter().filter(|(_, style)| style.starts_with("syntax")).count();
        assert!((1..=512).contains(&syntax), "{syntax} syntax spans");
        assert!(spans.contains(&("let x = 1;".to_owned(), "codeText".to_owned())));
        let dense = format!("```ts\n{}```", "let x = 1;\n".repeat(1800));
        let spans = styles(&dense, &c);
        assert_eq!(spans.len(), 3, "a dense fence keeps its background and base color");
    }

    #[test]
    fn a_lost_attachment_is_a_chip_that_says_so() {
        let c = LanguageContext {
            attachments: vec!["a.png".into()],
            missing: vec!["b.png".into()],
            ..Default::default()
        };
        let chips = read("[a.png] [b.png]", &c).chips;
        let kinds: Vec<&str> = chips.iter().map(|c| c.kind.as_str()).collect();
        assert_eq!(kinds, ["attachment", "missing"]);
    }

    #[test]
    fn known_mentions_tokens_and_citations_become_chips() {
        let c = LanguageContext {
            mentions: vec!["src/api/retry.ts".into()],
            agents: vec!["build".into()],
            skills: vec!["openchamber-extensions".into()],
            snippets: vec!["review".into()],
            attachments: vec!["shot.png".into()],
            commands: vec!["init".into()],
            ..Default::default()
        };
        let text = "/init @src/api/retry.ts and @build, $openchamber-extensions #review [shot.png] @other.ts";
        let reading = read(text, &c);
        let kinds: Vec<&str> = reading.chips.iter().map(|c| c.kind.as_str()).collect();
        assert_eq!(kinds, ["file", "agent", "skill", "snippet", "attachment"]);
        let units: Vec<u16> = text.encode_utf16().collect();
        let labels: Vec<String> = reading
            .chips
            .iter()
            .map(|c| string(&units[c.label_start as usize..c.label_end as usize]))
            .collect();
        assert_eq!(labels, ["retry.ts", "build", "openchamber-extensions", "review", "shot.png"]);
        assert!(reading.segments.iter().any(|s| s.style == "mentionCommand" && s.start == 0));
    }

    #[test]
    fn a_mention_the_caret_types_at_stays_text() {
        let c = LanguageContext { mentions: vec!["a.ts".into()], typing_end: Some(5), ..Default::default() };
        assert!(read("@a.ts", &c).chips.is_empty());
        assert_eq!(read("@a.ts ", &LanguageContext { typing_end: Some(6), ..c }).chips.len(), 1);
        let c = LanguageContext { agents: vec!["build".into()], typing_end: Some(6), ..Default::default() };
        assert!(read("@build", &c).chips.is_empty());
    }

    #[test]
    fn offsets_are_utf16() {
        let c = LanguageContext { attachments: vec!["x.png".into()], ..Default::default() };
        let reading = read("😀 [x.png]", &c);
        assert_eq!((reading.chips[0].start, reading.chips[0].end), (3, 10));
    }

    #[test]
    fn a_long_prompt_reads_in_well_under_a_frame() {
        let text = "lorem `ipsum` **dolor** sit @src/a.ts amet\n".repeat(1200);
        let c = LanguageContext { mentions: vec!["src/a.ts".into()], ..Default::default() };
        let start = std::time::Instant::now();
        let reading = read(&text, &c);
        assert!(reading.chips.len() == 1200);
        assert!(start.elapsed().as_millis() < 200, "{:?}", start.elapsed());
    }
}
