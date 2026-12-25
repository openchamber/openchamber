//! The links of a prompt that show as chips, as `packages/ui`
//! `components/chat/engine/native/user/userInlineText.ts` draws them: TSX
//! says which links have a chip (the prompt's context names their session or
//! issue) and draws it, and the text view keeps its place in the line.

use std::borrow::Cow;

use nsh_base::text_view::{CustomNode, Inline, MarkdownPlugin, ParseContext, mdast};
use nsh_core::prelude::*;

use super::prompt_text::{AGENT_HREF, FILE_HREF, SKILL_HREF};

/// The custom node a chip's link becomes.
const NAME: &str = "link-chip";
/// The link, when the text of the chip is another.
const HREF: &str = "href";
/// Where the link starts in the text: tells two chips of one link apart.
const AT: &str = "at";
const SCHEMES: [&str; 3] = ["openchamber://session/", "https://", "http://"];

/// A link as TSX draws its chip (`renderLinkChip` of `PartText`).
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct PartLinkChip {
    /// The link, as the text has it.
    pub href: SharedString,
}

/// Reads as chips the links it is told of, and the agent, skills and files
/// `prompt_text` made links of.
pub struct LinkChips<F>(pub F);

impl<F: Fn(&str) -> bool + 'static> MarkdownPlugin for LinkChips<F> {
    fn name(&self) -> &str {
        NAME
    }

    fn configure(&self, options: &mut markdown::ParseOptions) {
        super::prompt_text::literal(options);
    }

    fn inline(&self, node: &mdast::Node, _: &mut ParseContext<'_>) -> Option<Inline> {
        let mdast::Node::Link(link) = node else { return None };
        let label = if [AGENT_HREF, SKILL_HREF, FILE_HREF].iter().any(|start| link.url.starts_with(start)) {
            link.children.iter().map(ToString::to_string).collect()
        } else if (self.0)(&link.url) {
            link.url.clone()
        } else {
            return None;
        };
        let at = link.position.as_ref().map_or(0, |position| position.start.offset);
        Some(Inline::Custom(CustomNode::new(NAME).with_text(label).with_attribute(HREF, link.url.clone()).with_attribute(AT, at.to_string())))
    }
}

/// A chip's custom node as TSX draws it; `None` for another node.
pub fn render_chip(node: &CustomNode, render: Option<Renderer<PartLinkChip>>) -> Option<AnyElement> {
    if node.name != NAME {
        return None;
    }
    let at = node.attributes.get(AT).map_or("", String::as_str);
    let chip = PartLinkChip { href: SharedString::from(node.attributes.get(HREF).unwrap_or(&node.text).clone()) };
    Some(render.map_or_else(|| text(node.text.clone()).into_element(), |render| render.render(format!("{NAME}:{at}"), chip).into_element()))
}

fn starts_link(rest: &str) -> bool {
    SCHEMES.iter().any(|scheme| rest.get(..scheme.len()).is_some_and(|start| start.eq_ignore_ascii_case(scheme)))
}

fn ends_link(c: char) -> bool {
    c.is_whitespace() || matches!(c, '<' | '>' | '(' | ')' | '"' | '\'' | '`')
}

/// Punctuation that stays on the line of the chip before it
/// (`CHIP_TRAILING_PUNCTUATION`).
pub(super) fn joins_chip(c: char) -> bool {
    matches!(c, '.' | ',' | ';' | ':' | '!' | '?' | '…' | ')' | ']' | '}' | '»' | '”' | '’' | '"' | '\'' | '%')
}

/// The end of the code `rest` starts with: a fence, or a span closed by as
/// many backticks. `None` when nothing closes it.
fn code_end(rest: &str) -> Option<usize> {
    let mark = rest.chars().next().filter(|c| matches!(c, '`' | '~'))?;
    let run = rest.len() - rest.trim_start_matches(mark).len();
    if mark == '~' && run < 3 {
        return None;
    }
    let marks = &rest[..run.min(if run >= 3 { 3 } else { run })];
    rest[run..].find(marks).map(|at| run + at + marks.len())
}

/// `text` with the bare links `is_session` names in angle brackets, which
/// makes a link of them: Markdown reads no `openchamber:` address by itself
/// (React's `withSessionMentionLinks`). Code and links already written as
/// Markdown stay.
pub fn link_sessions(text: &str, is_session: impl Fn(&str) -> bool) -> Cow<'_, str> {
    let mut out = String::new();
    let mut copied = 0;
    let mut at = 0;
    while let Some(c) = text[at..].chars().next() {
        let rest = &text[at..];
        if let Some(end) = code_end(rest) {
            at += end;
            continue;
        }
        if !starts_link(rest) {
            at += c.len_utf8();
            continue;
        }
        let candidate = &rest[..rest.find(ends_link).unwrap_or(rest.len())];
        let link = candidate.trim_end_matches(['.', ',', ';', ':', '!', '?']);
        let written = text[..at].ends_with("](") || text[..at].ends_with('<');
        if !written && is_session(link) {
            out.push_str(&text[copied..at]);
            out.push('<');
            out.push_str(link);
            out.push('>');
            copied = at + link.len();
            if text[copied..].starts_with(joins_chip) {
                out.push('\u{2060}');
            }
        }
        at += candidate.len();
    }
    if copied == 0 {
        return Cow::Borrowed(text);
    }
    out.push_str(&text[copied..]);
    Cow::Owned(out)
}

#[cfg(test)]
mod tests {
    use nsh_base::text_view::{Block, Parser};

    use super::*;

    const LINK: &str = "openchamber://session/ses_1?message=msg_2";

    fn linked(text: &str) -> String {
        link_sessions(text, |link| link == LINK).into_owned()
    }

    #[test]
    fn a_bare_session_link_becomes_a_link_joined_to_its_punctuation() {
        assert_eq!(linked(&format!("See {LINK}, then {LINK} go")), format!("See <{LINK}>\u{2060}, then <{LINK}> go"));
        assert_eq!(linked("See openchamber://session/ses_3."), "See openchamber://session/ses_3.");
    }

    #[test]
    fn code_and_written_links_stay() {
        for text in [format!("`{LINK}`"), format!("```\n{LINK}\n```"), format!("[it]({LINK})"), format!("<{LINK}>")] {
            assert_eq!(linked(&text), text);
        }
        assert_eq!(linked(&format!("a ` b {LINK}")), format!("a ` b <{LINK}>"));
    }

    #[test]
    fn a_named_link_is_a_chip_in_its_paragraph() {
        let url = "https://github.com/o/r/issues/1";
        let parser = Parser::new().plugin(LinkChips(move |href: &str| href == url || href == LINK));
        let document = parser.markdown(&linked(&format!("Do {url} and {LINK}, not https://example.com")));
        let Some(Block::Paragraph { content, .. }) = document.blocks.first() else { panic!("no paragraph") };
        let chips: Vec<&str> = content.iter().filter_map(|inline| match inline {
            Inline::Custom(node) => Some(node.text.as_str()),
            _ => None,
        }).collect();
        assert_eq!(chips, [url, LINK]);
        assert!(content.iter().any(|inline| matches!(inline, Inline::Link { .. })));
    }
}
