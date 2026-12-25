//! A prompt's text as the Markdown that shows what was typed, as
//! `packages/ui` `userTextPartContent.ts` (`prepareUserMarkdownContent`)
//! prepares it: typed line breaks stay, and the agent, skills and attachments
//! it names become links TSX draws as chips (`link_chips.rs`). [`literal`]
//! makes the text view read prompts without HTML, entities and `$x$`
//! formulas, as React's renderer does (`remarkLiteralText`, `markdownMath`).
//!
//! `prompt_text.cases.json` holds what the TS module answers
//! (`tools/prompt-text/record.ts`).

use std::borrow::Cow;
use std::collections::HashSet;
use std::ops::Range;

use nsh_base::text_view::mdast;
use nsh_core::prelude::*;

use super::link_chips::{joins_chip, link_sessions};

/// A prompt the store does not have yet, as `PartText` shows it.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct PendingText {
    pub text: SharedString,
    /// The names of the prompt's files.
    pub files: Vec<SharedString>,
}

/// What a prompt's text can name.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct PromptNames {
    /// The agent the prompt was sent to with `@name`.
    pub agent: Option<SharedString>,
    /// The skills there are.
    pub skills: Vec<SharedString>,
    /// The names of the prompt's files.
    pub files: Vec<SharedString>,
}

pub(super) const AGENT_HREF: &str = "#openchamber-agent:";
pub(super) const SKILL_HREF: &str = "#openchamber-skill:";
pub(super) const FILE_HREF: &str = "#openchamber-attachment:";
const SIGILS: [char; 5] = ['$', '/', '¥', '￥', '＄'];
const WORD_JOINER: char = '\u{2060}';

/// Turns off the syntax a prompt shows as typed.
pub fn literal(options: &mut markdown::ParseOptions) {
    options.constructs.html_flow = false;
    options.constructs.html_text = false;
    options.constructs.character_reference = false;
    options.math_text_single_dollar = false;
}

/// `text` as Markdown for the text view; `is_session` names the session links
/// that show as chips.
pub fn prepare<'t>(text: &'t str, names: &PromptNames, is_session: impl Fn(&str) -> bool) -> Cow<'t, str> {
    if let marker @ ("+" | "-" | "*") = text.trim_matches(js_space) {
        return Cow::Owned(format!("\\{marker}"));
    }
    let mut out = escape_backslashes(text);
    if let Cow::Owned(linked) = link_sessions(&out, is_session) {
        out = Cow::Owned(linked);
    }
    if !names.files.is_empty() && out.contains('[') {
        out = Cow::Owned(outside_fences(&out, |segment, into| link_files(segment, &names.files, into)));
    }
    if let Some(agent) = names.agent.as_deref().filter(|agent| !agent.is_empty()) {
        let token = format!("@{agent}");
        if out.contains(&token) {
            out = Cow::Owned(out.replacen(&token, &format!("[{token}]({AGENT_HREF}{})", encode(agent, false)), 1));
        }
    }
    if !names.skills.is_empty() && out.contains(SIGILS) {
        out = Cow::Owned(link_skills(&out, &names.skills));
    }
    if out.contains('\n') {
        out = Cow::Owned(outside_fences(&out, hard_breaks));
    }
    out
}

/// `\s` in a JavaScript regular expression.
fn js_space(c: char) -> bool {
    c == '\u{feff}' || (c != '\u{85}' && c.is_whitespace())
}

/// `text` with `map` writing what lies outside its closed fences.
fn outside_fences(text: &str, map: impl Fn(&str, &mut String)) -> String {
    let mut out = String::with_capacity(text.len() + 16);
    let mut rest = text;
    while let Some((start, end)) = next_fence(rest) {
        map(&rest[..start], &mut out);
        out.push_str(&rest[start..end]);
        rest = &rest[end..];
    }
    map(rest, &mut out);
    out
}

fn next_fence(text: &str) -> Option<(usize, usize)> {
    ["```", "~~~"]
        .iter()
        .filter_map(|marks| {
            let start = text.find(marks)?;
            let close = text[start + 3..].find(marks)?;
            Some((start, start + 3 + close + 3))
        })
        .min()
}

fn hard_breaks(segment: &str, out: &mut String) {
    let mut lines = segment.split('\n');
    let Some(mut line) = lines.next() else { return };
    for next in lines {
        out.push_str(line.trim_end_matches(' '));
        out.push_str("  \n");
        line = next;
    }
    out.push_str(line);
}

/// `[name]` of the prompt's files as links (`withAttachmentCitations`).
fn link_files(segment: &str, files: &[SharedString], out: &mut String) {
    let key = |name: &str| name.trim_matches(js_space).to_lowercase();
    let mut copied = 0;
    let mut at = 0;
    while let Some(start) = segment[at..].find('[').map(|found| at + found) {
        let Some(end) = segment[start..].find(']').map(|found| start + found) else { break };
        at = end + 1;
        if segment[at..].starts_with('(') {
            continue;
        }
        let cited = key(&segment[start + 1..end]);
        let Some(file) = files.iter().rev().find(|file| key(file) == cited) else { continue };
        out.push_str(&segment[copied..start]);
        out.push('[');
        for c in file.chars() {
            if matches!(c, '\\' | '`' | '*' | '_' | '~' | '[' | ']') {
                out.push('\\');
            }
            out.push(c);
        }
        out.push_str(&format!("]({FILE_HREF}file:{})", encode(file, true)));
        join(&segment[at..], out);
        copied = at;
    }
    out.push_str(&segment[copied..]);
}

/// Keeps the punctuation in `rest` on the line of the chip before it.
fn join(rest: &str, out: &mut String) {
    if rest.starts_with(joins_chip) {
        out.push(WORD_JOINER);
    }
}

/// `encodeURIComponent`, and with `strict` the characters it leaves that end
/// a Markdown link (`encodeHrefPart`).
fn encode(value: &str, strict: bool) -> String {
    let mut out = String::with_capacity(value.len());
    for byte in value.bytes() {
        let plain = byte.is_ascii_alphanumeric()
            || matches!(byte, b'-' | b'_' | b'.' | b'~')
            || (!strict && matches!(byte, b'!' | b'\'' | b'(' | b')' | b'*'));
        if plain {
            out.push(char::from(byte));
        } else {
            out.push_str(&format!("%{byte:02X}"));
        }
    }
    out
}

/// The length of the skill name `text` starts with (`SKILL_TOKEN_PATTERN`
/// after its sigil).
fn skill_token(text: &str) -> Option<usize> {
    let name = |text: &str| {
        let len = text.bytes().take_while(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-')).count();
        text.starts_with(|c: char| c.is_ascii_alphanumeric()).then_some(len)
    };
    let server = name(text)?;
    if let Some(skill) = text[server..].strip_prefix(':').and_then(name) {
        let mut end = server + 1 + skill;
        while let Some(more) = text[end..].strip_prefix('.').and_then(name) {
            end += 1 + more;
        }
        return Some(end);
    }
    let run = text.bytes().take(64).take_while(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || *b == b'-').count();
    let token = text[..run].trim_end_matches('-');
    (!token.is_empty() && !token.starts_with('-')).then_some(token.len())
}

/// `$name` and `/name` of a known skill as links.
fn link_skills(text: &str, skills: &[SharedString]) -> String {
    let known: HashSet<&str> = skills.iter().map(AsRef::as_ref).collect();
    let mut out = String::with_capacity(text.len() + 32);
    let mut copied = 0;
    let mut at = 0;
    let mut free = true;
    while let Some(c) = text[at..].chars().next() {
        let start = at;
        at += c.len_utf8();
        let opens = free && SIGILS.contains(&c);
        free = js_space(c);
        if !opens {
            continue;
        }
        let Some(token) = skill_token(&text[at..]).map(|len| &text[at..at + len]) else { continue };
        let server = token.split_once(':').map(|(server, _)| server);
        let Some(skill) = [Some(token), server].into_iter().flatten().find(|name| known.contains(name)) else { continue };
        out.push_str(&text[copied..start]);
        out.push_str(&format!("[/{skill}]({SKILL_HREF}{})", encode(skill, false)));
        at += skill.len();
        join(&text[at..], &mut out);
        copied = at;
    }
    out.push_str(&text[copied..]);
    out
}

/// Where a prompt's Markdown is read as written: code, formulas, images,
/// bare addresses and the targets of links (`literalSourceRanges`).
fn literal_ranges(text: &str) -> Vec<Range<usize>> {
    let mut options = markdown::ParseOptions::gfm();
    options.constructs.math_flow = true;
    options.constructs.math_text = true;
    literal(&mut options);
    let mut found = Vec::new();
    if let Ok(root) = markdown::to_mdast(text, &options) {
        note_literals(&root, text, &mut found);
    }
    note_formulas(text, &mut found);
    found
}

/// The formulas in TeX's own delimiters outside `found`: `\(…\)` within a
/// paragraph, and `\[…\]` on lines of its own (`remarkMathCompatibility.ts`).
fn note_formulas(text: &str, found: &mut Vec<Range<usize>>) {
    let mut at = 0;
    let mut formulas = Vec::new();
    while let Some(start) = text[at..].find('\\').map(|next| at + next) {
        if let Some(literal) = found.iter().find(|range| range.contains(&start)) {
            at = literal.end;
            continue;
        }
        let rest = &text[start..];
        let len = if rest.starts_with("\\(") {
            rest.find("\\)").filter(|end| !rest[..*end].split('\n').skip(1).any(|line| line.trim().is_empty())).map(|end| end + 2)
        } else if rest.starts_with("\\[") && text[..start].rsplit('\n').next().is_some_and(|before| before.trim().is_empty()) {
            display_len(rest)
        } else {
            None
        };
        at = match len {
            Some(len) => {
                formulas.push(start..start + len);
                start + len
            }
            None => start + 1 + rest[1..].chars().next().map_or(0, char::len_utf8),
        };
    }
    found.append(&mut formulas);
}

/// The length of the display formula `rest` opens.
fn display_len(rest: &str) -> Option<usize> {
    let mut at = 0;
    for (index, line) in rest.split_inclusive('\n').enumerate() {
        let shown = line.trim_end();
        let ends = if index == 0 { shown.len() > 2 && shown.ends_with("\\]") } else { shown.trim_start() == "\\]" };
        if ends {
            return Some(at + shown.len());
        }
        if index == 0 && shown != "\\[" {
            return None;
        }
        at += line.len();
    }
    None
}

fn note_literals(node: &mdast::Node, text: &str, found: &mut Vec<Range<usize>>) {
    use mdast::Node;
    let place = |node: &Node| node.position().map(|position| position.start.offset..position.end.offset);
    let Some(range) = place(node) else { return };
    let written = matches!(node, Node::Link(_)) && text[range.start..].starts_with('[');
    match node {
        Node::Code(_) | Node::InlineCode(_) | Node::Math(_) | Node::InlineMath(_) | Node::Image(_) | Node::Definition(_) => return found.push(range),
        Node::Link(_) if !written => return found.push(range),
        _ => {}
    }
    let children = node.children().map_or(&[][..], Vec::as_slice);
    for child in children {
        note_literals(child, text, found);
    }
    if written {
        found.push(children.last().and_then(place).map_or(range.start + 1, |last| last.end)..range.end);
    }
}

/// `text` with the backslashes before `.` and `?` doubled, so they show
/// (`escapeBackslashesBeforePunctuation`).
fn escape_backslashes(text: &str) -> Cow<'_, str> {
    if !text.contains("\\.") && !text.contains("\\?") {
        return Cow::Borrowed(text);
    }
    let mut literals = literal_ranges(text);
    literals.sort_by_key(|range| range.start);
    let mut out = String::with_capacity(text.len() + 16);
    let mut at = 0;
    for range in literals.into_iter().filter(|range| range.end <= text.len()) {
        if range.start >= at {
            double_backslashes(&text[at..range.start], &mut out);
            out.push_str(&text[range.clone()]);
            at = range.end;
        }
    }
    double_backslashes(&text[at..], &mut out);
    Cow::Owned(out)
}

fn double_backslashes(text: &str, out: &mut String) {
    let mut rest = text;
    while let Some(start) = rest.find('\\') {
        let run = rest[start..].len() - rest[start..].trim_start_matches('\\').len();
        let end = start + run;
        out.push_str(&rest[..end]);
        if rest[end..].starts_with(['.', '?']) {
            out.push_str(&rest[start..end]);
        }
        rest = &rest[end..];
    }
    out.push_str(rest);
}

#[cfg(test)]
mod tests {
    use nsh_base::text_view::{Block, Inline, Parser};
    use serde_json::Value;

    use super::super::link_chips::LinkChips;
    use super::*;

    fn strings(value: &Value) -> Vec<SharedString> {
        value.as_array().into_iter().flatten().filter_map(Value::as_str).map(|name| SharedString::from(name.to_owned())).collect()
    }

    #[test]
    fn prepares_what_react_prepares() {
        let cases: Value = serde_json::from_str(include_str!("prompt_text.cases.json")).unwrap();
        let cases = cases.as_array().unwrap();
        assert!(cases.len() > 40, "only {} cases", cases.len());
        for case in cases {
            let text = case["text"].as_str().unwrap();
            let names = PromptNames {
                agent: case["agent"].as_str().map(|agent| SharedString::from(agent.to_owned())),
                skills: strings(&case["skills"]),
                files: strings(&case["files"]),
            };
            assert_eq!(prepare(text, &names, |_| false), case["prepared"].as_str().unwrap(), "{text:?}");
        }
    }

    fn shown(text: &str) -> Vec<Inline> {
        let document = Parser::new().plugin(LinkChips(|_: &str| false)).markdown(&prepare(text, &PromptNames::default(), |_| false));
        document.blocks.into_iter().flat_map(|block| match block {
            Block::Paragraph { content, .. } => content,
            other => panic!("{other:?}"),
        }).collect()
    }

    #[test]
    fn html_entities_and_dollars_show_as_typed() {
        for text in ["Use <b>bold</b> here", "<div>", "a &amp; b &#39;", "$HOME/$USER", "from $a$ to b", "C:\\.ssh", "why\\?"] {
            assert_eq!(shown(text), [Inline::text(text)], "{text}");
        }
    }

    #[test]
    fn typed_lines_stay_apart() {
        assert_eq!(shown("one\ntwo"), [Inline::text("one"), Inline::Break, Inline::text("two")]);
    }
}
