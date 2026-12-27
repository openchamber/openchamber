//! Where an assistant reply carries UI blocks, as `packages/ui`
//! `components/chat/uiBlocks/taggedBlocks.ts` (`fenceUiBlocks`) finds them
//! before the reply renders: an `openui-lang` fence; an `openui` fence; a
//! bare fence at the top level whose program opens with `root = Stack(`;
//! and a block wrapped in `<openui-lang>` tags. Each becomes an
//! `openui-lang` fence whose info string carries the block's place among
//! the reply's blocks and whether its fence is still open, so the text view
//! hands it to TSX as a custom node (`PartUiBlock`) with a key that stays
//! while the reply streams. The scan runs in Rust with the streamed text;
//! JS only draws a block.
//!
//! One difference from React: a closed bare fence counts when its program
//! opens with `root = Stack(` (after `//` comments), where React asks the
//! OpenUI parser to accept the whole body. A bare fence that opens a stack
//! and still does not parse draws as a block (the block's own error state)
//! instead of code.

use std::borrow::Cow;

use nsh_base::{MarkdownExtension, text_view::CustomNode};
use nsh_core::prelude::*;

/// The language a UI block's fence names.
pub const LANGUAGE: &str = "openui-lang";
/// The language a diff's fence names, in any case.
pub const DIFF: &str = "diff";
/// The language a diagram's fence names.
pub const MERMAID: &str = "mermaid";
/// A UI block's own margin.
const MARGIN: f32 = 12.0;
const META: &str = "oc-ui-block:";
const OPEN: &str = ":open";
const FIRST: &str = ":first";
const LAST: &str = ":last";
const OPEN_TAG: &str = "<openui-lang>";
const CLOSE_TAG: &str = "</openui-lang>";

/// A UI block as TSX draws it (`renderUiBlock` of `PartText`).
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct PartUiBlock {
    /// The block's program: the fence's body.
    pub code: SharedString,
    /// Its fence is closed, or the reply stopped streaming (React's
    /// `!isIncomplete`).
    pub complete: bool,
    /// Its place among the text's blocks of its kind, from 1; 0 for a fence
    /// that was not counted.
    pub number: u32,
}

/// Which fences the text view hands to TSX: a reply's UI blocks, diffs, which
/// every part draws as a change, and diagrams.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Drawn {
    pub ui_blocks: bool,
    pub diffs: bool,
    pub mermaid: bool,
}

impl Drawn {
    pub fn extensions(self) -> Vec<MarkdownExtension> {
        let language = |on: bool, name: &'static str| on.then(|| MarkdownExtension::language(name, name));
        [language(self.ui_blocks, LANGUAGE), language(self.diffs, DIFF), language(self.mermaid, MERMAID)].into_iter().flatten().collect()
    }
}

/// What TSX draws the fences with.
pub struct FenceRenderers {
    pub ui_block: Option<Renderer<PartUiBlock>>,
    pub diff: Option<Renderer<PartUiBlock>>,
    pub mermaid: Option<Renderer<PartUiBlock>>,
}

/// A fence's custom node as TSX draws it. A UI block has its own 12 pt margin
/// (`my-3`) that stands for the blocks' `gap`, as React's margins collapse; at
/// the text's start and end it goes, as `.markdown-content`'s first and last
/// child. The others have none.
pub fn render_fence(node: &CustomNode, renderers: FenceRenderers, gap: f32) -> AnyElement {
    let render = match node.name.as_str() {
        DIFF => renderers.diff,
        MERMAID => renderers.mermaid,
        _ => renderers.ui_block,
    };
    let Some(render) = render else { return view().into_element() };
    let meta = read_meta(node.attributes.get("meta").map(String::as_str))
        .unwrap_or(Meta { index: u32::MAX, complete: true, first: false, last: false });
    let block = PartUiBlock { code: SharedString::from(node.text.clone()), complete: meta.complete, number: meta.index.wrapping_add(1) };
    let drawn = render.render(format!("{}:{}", node.name, meta.index), block);
    if node.name != LANGUAGE {
        return drawn.into_element();
    }
    let edge = |at_edge: bool| super::view::rem(if at_edge { -MARGIN } else { -gap });
    drawn.mt(edge(meta.first)).mb(edge(meta.last)).into_element()
}

/// What [`fence_blocks`] wrote in a block's info string.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Meta {
    /// The block's place among the text's blocks; diagrams count apart.
    pub index: u32,
    /// Its fence is closed, or the text stopped streaming.
    pub complete: bool,
    /// Nothing but blank lines comes before it.
    pub first: bool,
    /// Nothing but blank lines comes after it.
    pub last: bool,
}

/// A custom node's `meta` as [`fence_blocks`] wrote it: `None` for a
/// fence it did not write.
pub fn read_meta(meta: Option<&str>) -> Option<Meta> {
    let mut rest = meta?.trim().strip_prefix(META)?;
    let mut flag = |name: &str| match rest.strip_suffix(name) {
        Some(left) => {
            rest = left;
            true
        }
        None => false,
    };
    let last = flag(LAST);
    let first = flag(FIRST);
    let open = flag(OPEN);
    rest.parse().ok().map(|index| Meta { index, complete: !open, first, last })
}

/// `/root[ \t]*=[ \t]*Stack[ \t]*\(/` at the start of `text` (after
/// spaces).
fn opens_program(text: &str) -> bool {
    let after = |text: &str, word: &str| text.trim_start_matches([' ', '\t']).strip_prefix(word).map(str::to_owned);
    let Some(rest) = after(text.trim_start(), "root") else { return false };
    let Some(rest) = after(&rest, "=") else { return false };
    let Some(rest) = after(&rest, "Stack") else { return false };
    after(&rest, "(").is_some()
}

/// Whether `text` holds `root = Stack(` anywhere (React's quick check).
fn mentions_program(text: &str) -> bool {
    text.match_indices("root").any(|(at, _)| opens_program(&text[at..]))
}

/// React's `streamingStartsUiProgram`: the first statement past `//`
/// comments opens the root stack.
fn starts_program(body: &[&str]) -> bool {
    let label = body.iter().position(|line| !line.trim().is_empty()).filter(|&at| body[at].trim() == LANGUAGE);
    let program = &body[label.map_or(0, |at| at + 1)..];
    for line in program {
        let statement = line.trim();
        if statement.is_empty() || statement.starts_with("//") || (label.is_some() && statement.starts_with('#')) {
            continue;
        }
        return opens_program(line);
    }
    false
}

/// A line split at its containers: the quote marks, list markers and
/// indentation before its content.
struct Line<'a> {
    prefix: &'a str,
    rest: &'a str,
    top_level: bool,
}

fn split(line: &str) -> Line<'_> {
    let bytes = line.as_bytes();
    let mut at = 0;
    let mut top_level = true;
    loop {
        let start = at;
        while at < bytes.len() && bytes[at] == b' ' {
            at += 1;
        }
        if at - start > 3 {
            top_level = false;
        }
        if at < bytes.len() && bytes[at] == b'>' {
            top_level = false;
            at += 1;
            if at < bytes.len() && bytes[at] == b' ' {
                at += 1;
            }
            continue;
        }
        let digits = bytes[at..].iter().take_while(|b| b.is_ascii_digit()).count();
        let marker = if matches!(bytes.get(at), Some(b'-' | b'*' | b'+')) {
            1
        } else if (1..=9).contains(&digits) && matches!(bytes.get(at + digits), Some(b'.' | b')')) {
            digits + 1
        } else {
            0
        };
        if marker > 0 && matches!(bytes.get(at + marker), Some(b' ' | b'\t')) {
            top_level = false;
            at += marker + 1;
            continue;
        }
        break;
    }
    Line { prefix: &line[..at], rest: &line[at..], top_level }
}

/// A fence's run of marks at the start of `rest`, and its info string.
fn opener(rest: &str) -> Option<(&str, &str)> {
    let mark = rest.chars().next().filter(|c| *c == '`' || *c == '~')?;
    let run = rest.len() - rest.trim_start_matches(mark).len();
    if run < 3 {
        return None;
    }
    let info = &rest[run..];
    if mark == '`' && info.contains('`') {
        return None;
    }
    Some((&rest[..run], info.trim().trim_end_matches('\r')))
}

fn closes(rest: &str, marks: &str) -> bool {
    let close = rest.trim().trim_end_matches('\r');
    let mark = marks.as_bytes()[0] as char;
    !close.is_empty() && close.len() >= marks.len() && close.chars().all(|c| c == mark)
}

struct Fence {
    first: usize,
    last: Option<usize>,
    /// The last line of its body: its closing line, or the line before its
    /// container ends (an unclosed fence runs to there).
    end: usize,
    marks: String,
    prefix: String,
    block: Option<&'static str>,
}

/// The fences of `lines`: where each opens and closes, and the language TSX
/// draws it as.
fn fences(lines: &[&str], drawn: Drawn) -> Vec<Fence> {
    let mut found: Vec<Fence> = Vec::new();
    let mut in_container = false;
    let mut index = 0;
    while index < lines.len() {
        let line = split(lines[index]);
        let indented = lines[index].starts_with([' ', '\t']);
        let nested = !line.top_level || (in_container && indented);
        if !line.top_level {
            in_container = true;
        } else if !indented && !lines[index].trim().is_empty() {
            in_container = false;
        }
        let Some((marks, info)) = opener(line.rest) else {
            index += 1;
            continue;
        };
        let mut words = info.splitn(2, char::is_whitespace);
        let language = words.next().unwrap_or("");
        let meta = words.next().unwrap_or("").trim();
        // A nested fence ends with its container: a quote's fence at the
        // first line without as many quote marks, a list item's at the first
        // text indented less than the item's content.
        let quotes = line.prefix.matches('>').count();
        let width = line.prefix.len();
        let inside = |at: usize| {
            let text = lines[at];
            if line.top_level {
                true
            } else if quotes > 0 {
                split(text).prefix.matches('>').count() >= quotes
            } else {
                text.trim().is_empty() || text.len() - text.trim_start_matches(' ').len() >= width
            }
        };
        let bound = (index + 1..lines.len()).find(|&at| !inside(at)).unwrap_or(lines.len());
        let last = (index + 1..bound).find(|&at| closes(split(lines[at]).rest, marks));
        let body_end = last.unwrap_or(bound);
        let ui_block = language == LANGUAGE
            || (language == "openui" && meta.is_empty())
            || (language.is_empty() && !nested && starts_program(&lines[index + 1..body_end]));
        let diff = drawn.diffs && language.eq_ignore_ascii_case(DIFF);
        let block = if diff {
            Some(DIFF)
        } else if drawn.mermaid && language == MERMAID {
            Some(MERMAID)
        } else {
            (drawn.ui_blocks && ui_block).then_some(LANGUAGE)
        };
        found.push(Fence { first: index, last, end: body_end.saturating_sub(usize::from(last.is_none())).max(index), marks: marks.to_owned(), prefix: line.prefix.to_owned(), block });
        index = last.map_or(bound, |close| close + 1);
    }
    found
}

/// A tagged block's line: its body up to `</openui-lang>`, which closes
/// the fence (what follows the tag on that line goes on after it). Whether
/// the tag closed.
fn take_body<'a>(body: &'a str, out: &mut Vec<Cow<'a, str>>) -> bool {
    let Some(at) = body.find(CLOSE_TAG) else {
        out.push(Cow::Borrowed(body));
        return false;
    };
    let (inside, after) = (&body[..at], body[at + CLOSE_TAG.len()..].trim());
    if !inside.trim().is_empty() {
        out.push(Cow::Borrowed(inside));
    }
    out.push(Cow::Borrowed("```"));
    if !after.is_empty() {
        out.push(Cow::Borrowed(after));
    }
    true
}

fn opener_line(blocks: &mut u32, language: &str, prefix: &str, marks: &str, complete: bool, first: bool, last: bool) -> String {
    let line = format!(
        "{prefix}{marks}{language} {META}{blocks}{}{}{}",
        if complete { "" } else { OPEN },
        if first { FIRST } else { "" },
        if last { LAST } else { "" },
    );
    *blocks += 1;
    line
}

fn blank(lines: &[&str]) -> bool {
    lines.iter().all(|line| line.trim().is_empty())
}

/// Whether a text holds a UI block fence (React's `hasUiBlock`).
pub fn has_ui_block(text: &str) -> bool {
    fence_ui_blocks(text, false).contains("openui-lang oc-ui-block:")
}

/// How many UI blocks of a streaming text are closed.
pub fn closed_blocks(text: &str) -> usize {
    let Cow::Owned(fenced) = fence_ui_blocks(text, true) else { return 0 };
    fenced.lines().filter(|line| line.contains("openui-lang oc-ui-block:") && !line.contains(OPEN)).count()
}

/// `text` with every UI block as an `openui-lang` fence that names its
/// place and whether it is complete: closed, or `live` is off. The text as
/// it is when it holds no block.
pub fn fence_ui_blocks(text: &str, live: bool) -> Cow<'_, str> {
    fence_blocks(text, live, Drawn { ui_blocks: true, ..Drawn::default() })
}

/// Whether a line opens a fence of `language`, in any case, or may (in a quote
/// or a list item).
fn mentions(text: &str, language: &str) -> bool {
    text.lines().any(|line| {
        let Some(at) = line.find("```").or_else(|| line.find("~~~")) else { return false };
        let info = line[at..].trim_start_matches(['`', '~']).trim_start();
        info.get(..language.len()).is_some_and(|word| word.eq_ignore_ascii_case(language))
    })
}

/// [`fence_ui_blocks`] for the fences `drawn` names.
pub fn fence_blocks(text: &str, live: bool, drawn: Drawn) -> Cow<'_, str> {
    let ui_blocks = drawn.ui_blocks && (text.contains("openui") || mentions_program(text));
    if !ui_blocks && !(drawn.diffs && mentions(text, DIFF)) && !(drawn.mermaid && mentions(text, MERMAID)) {
        return Cow::Borrowed(text);
    }
    let lines: Vec<&str> = text.split('\n').collect();
    let fences = fences(&lines, drawn);
    let tagged = ui_blocks && text.contains(OPEN_TAG);
    if !fences.iter().any(|f| f.block.is_some()) && !tagged {
        return Cow::Borrowed(text);
    }
    let mut out: Vec<Cow<'_, str>> = Vec::with_capacity(lines.len() + 2);
    let mut blocks = 0u32;
    let mut diagrams = 0u32;
    let mut next = fences.iter().peekable();
    let mut index = 0;
    while index < lines.len() {
        if let Some(fence) = next.peek()
            && fence.first == index
        {
            let fence = next.next().expect("peeked");
            let end = fence.end;
            if let Some(language) = fence.block {
                let first = blank(&lines[..index]);
                let last = blank(&lines[fence.end + 1..]);
                let count = if language == MERMAID { &mut diagrams } else { &mut blocks };
                out.push(Cow::Owned(opener_line(count, language, &fence.prefix, &fence.marks, fence.last.is_some() || !live, first, last)));
            } else {
                out.push(Cow::Borrowed(lines[index]));
            }
            out.extend(lines[index + 1..=end].iter().map(|l| Cow::Borrowed(*l)));
            index = end + 1;
            continue;
        }
        let line = lines[index];
        let indent = line.len() - line.trim_start_matches(' ').len();
        if !tagged || indent > 3 || !line[indent..].starts_with(OPEN_TAG) {
            out.push(Cow::Borrowed(line));
            index += 1;
            continue;
        }
        let close = (index..lines.len()).find(|&at| {
            let from = if at == index { indent + OPEN_TAG.len() } else { 0 };
            lines[at][from..].contains(CLOSE_TAG)
        });
        let first = blank(&lines[..index]);
        let last = close.is_none_or(|at| {
            let from = if at == index { indent + OPEN_TAG.len() } else { 0 };
            let tail = &lines[at][from..];
            let after = &tail[tail.find(CLOSE_TAG).map_or(0, |found| found + CLOSE_TAG.len())..];
            after.trim().is_empty() && blank(&lines[at + 1..])
        });
        out.push(Cow::Owned(opener_line(&mut blocks, LANGUAGE, "", "```", close.is_some() || !live, first, last)));
        let first = &line[indent + OPEN_TAG.len()..];
        let mut done = !first.trim().is_empty() && take_body(first, &mut out);
        index += 1;
        while !done && index < lines.len() {
            done = take_body(lines[index], &mut out);
            index += 1;
        }
        while next.peek().is_some_and(|fence| fence.first < index) {
            next.next();
        }
    }
    Cow::Owned(out.join("\n"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn blocks(text: &str, live: bool) -> String {
        fence_ui_blocks(text, live).into_owned()
    }

    #[test]
    fn text_without_blocks_stays() {
        let text = "Hello\n\n```rust\nfn main() {}\n```\n";
        assert!(matches!(fence_ui_blocks(text, false), Cow::Borrowed(_)));
    }

    #[test]
    fn a_labeled_fence_names_its_place_and_state() {
        let text = "Intro\n\n```openui-lang\nroot = Stack([a])\n```\n\nMore\n\n```openui-lang\nroot = Stack([b])";
        assert_eq!(
            blocks(text, true),
            "Intro\n\n```openui-lang oc-ui-block:0\nroot = Stack([a])\n```\n\nMore\n\n```openui-lang oc-ui-block:1:open:last\nroot = Stack([b])"
        );
        assert!(blocks(text, false).ends_with("```openui-lang oc-ui-block:1:last\nroot = Stack([b])"));
    }

    #[test]
    fn an_openui_fence_and_a_bare_program_become_blocks() {
        assert_eq!(blocks("```openui\nroot = Stack([])\n```", false), "```openui-lang oc-ui-block:0:first:last\nroot = Stack([])\n```");
        assert_eq!(
            blocks("```\n// a page\nroot = Stack([a])\n```", false),
            "```openui-lang oc-ui-block:0:first:last\n// a page\nroot = Stack([a])\n```"
        );
        assert_eq!(
            blocks("```\n\n openui-lang\n# a page\nroot = Stack([a])\n```", false),
            "```openui-lang oc-ui-block:0:first:last\n\n openui-lang\n# a page\nroot = Stack([a])\n```"
        );
        assert_eq!(blocks("```\n# a page\nroot = Stack([a])\n```", false), "```\n# a page\nroot = Stack([a])\n```");
        assert_eq!(blocks("```\nopenui-lang\nnpm install\n```", false), "```\nopenui-lang\nnpm install\n```");
        assert_eq!(blocks("```\nconst root = Stack()\n```", false), "```\nconst root = Stack()\n```");
        assert_eq!(blocks("```text\nroot = Stack([])\n```", false), "```text\nroot = Stack([])\n```");
        assert_eq!(blocks("- item\n  ```\n  root = Stack([])\n  ```", false), "- item\n  ```\n  root = Stack([])\n  ```");
    }

    #[test]
    fn a_fence_inside_code_stays_code() {
        let text = "````md\n```openui-lang\nroot = Stack([])\n```\n````";
        assert_eq!(blocks(text, false), text);
        let tagged = "```\n<openui-lang>\nroot\n</openui-lang>\n```";
        assert_eq!(blocks(tagged, false), tagged);
    }

    #[test]
    fn tags_become_a_fence() {
        assert_eq!(
            blocks("Pick:\n<openui-lang>\nroot = Stack([a])\n</openui-lang> done", false),
            "Pick:\n```openui-lang oc-ui-block:0\nroot = Stack([a])\n```\ndone"
        );
        assert_eq!(blocks("<openui-lang>root = Stack([a])</openui-lang>", false), "```openui-lang oc-ui-block:0:first:last\nroot = Stack([a])\n```");
        assert_eq!(blocks("<openui-lang>\nroot = Stack([", true), "```openui-lang oc-ui-block:0:open:first:last\nroot = Stack([");
    }

    #[test]
    fn only_finished_blocks_of_a_streaming_text_are_closed() {
        let open = "Intro\n\n```openui-lang\nroot = Stack([a])";
        assert_eq!(closed_blocks(open), 0);
        assert_eq!(closed_blocks(&format!("{open}\n```\n\n```openui-lang\nroot")), 1);
        assert_eq!(closed_blocks("```rust\nfn main() {}\n```"), 0);
    }

    #[test]
    fn a_quoted_fence_keeps_its_marks() {
        assert_eq!(blocks("> ```openui-lang\n> root = Stack([])\n> ```", false), "> ```openui-lang oc-ui-block:0:first:last\n> root = Stack([])\n> ```");
    }

    #[test]
    fn a_quoted_fence_ends_with_its_quote() {
        assert_eq!(
            blocks("> ```text\n> example\n\n```openui\nroot = Stack([])\n```", false),
            "> ```text\n> example\n\n```openui-lang oc-ui-block:0:last\nroot = Stack([])\n```"
        );
    }

    #[test]
    fn a_diff_fence_names_its_place_and_state() {
        let drawn = Drawn { diffs: true, ..Drawn::default() };
        let text = "See:\n\n```diff\n-old\n+new\n```\n\n```openui-lang\nroot = Stack([])\n```\n\n- item\n  ```Diff\n  +more";
        assert_eq!(
            fence_blocks(text, true, drawn),
            "See:\n\n```diff oc-ui-block:0\n-old\n+new\n```\n\n```openui-lang\nroot = Stack([])\n```\n\n- item\n  ```diff oc-ui-block:1:open:last\n  +more"
        );
        assert!(matches!(fence_blocks("```rust\nlet diff = 1;\n```", false, drawn), Cow::Borrowed(_)));
        assert!(!has_ui_block("```diff\n-old\n+new\n```"));
    }

    #[test]
    fn diagrams_count_apart_and_keep_their_language() {
        let drawn = Drawn { ui_blocks: true, diffs: true, mermaid: true };
        let text = "```diff\n+a\n```\n\n```mermaid\ngraph TD\n```\n\n- item\n  ```mermaid theme=x\n  graph LR\n  ```\n\n```Mermaid\ngraph TD\n```\n\n~~~mermaid\npie";
        assert_eq!(
            fence_blocks(text, true, drawn),
            "```diff oc-ui-block:0:first\n+a\n```\n\n```mermaid oc-ui-block:0\ngraph TD\n```\n\n- item\n  ```mermaid oc-ui-block:1\n  graph LR\n  ```\n\n```Mermaid\ngraph TD\n```\n\n~~~mermaid oc-ui-block:2:open:last\npie"
        );
        assert!(matches!(fence_blocks("```mermaid\ngraph TD\n```", false, Drawn { mermaid: false, ..drawn }), Cow::Borrowed(_)));
        let inside = "````md\n```mermaid\ngraph TD\n```\n````";
        assert_eq!(fence_blocks(inside, false, drawn), inside);
    }

    #[test]
    fn meta_reads_back() {
        assert_eq!(read_meta(Some("oc-ui-block:3")), Some(Meta { index: 3, complete: true, first: false, last: false }));
        assert_eq!(read_meta(Some("oc-ui-block:0:open:first:last")), Some(Meta { index: 0, complete: false, first: true, last: true }));
        assert_eq!(read_meta(Some("literal")), None);
        assert_eq!(read_meta(None), None);
    }
}
