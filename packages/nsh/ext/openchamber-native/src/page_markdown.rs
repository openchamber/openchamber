//! Markdown for the page's own elements (`src/web/page/markdown`): the
//! documents `TextView` would draw, as JSON for JavaScript to draw. A reader
//! keeps what it gave last and answers with the blocks that differ from it,
//! so a streamed token costs its own block. Code comes with its tokens.
//!
//! `{"streaming": false, "from": 3, "blocks": [...], "footnotes": [...]}`: blocks before `from`
//! stay, the rest is replaced; footnotes only when they changed. A block is
//! `TextViewBlock`, a code block with `lines` beside it: each line's runs as
//! `[length, token type, ...]` in UTF-16 units.

use std::ops::Range;

use nsh_base::text_view::{Block, CodeBlock, Document, Footnote, MarkdownStream, Parser};
use nsh_base::{MarkdownExtension, MarkdownOptions};
use nsh_core::prelude::*;
use serde_json::{Value, json};

use crate::highlight::{self, Runs};
use crate::transcript::image_rows;
use crate::transcript::link_chips::LinkChips;
use crate::transcript::shown_text::{self, PartTextQuery, part_markdown};

fn units(text: &str) -> usize {
    text.encode_utf16().count()
}

/// Each line's runs of `code`, its line breaks left out.
fn lines(code: &str, tokens: &[(Range<usize>, u8)]) -> Vec<Vec<usize>> {
    let mut at = 0;
    let mut next = 0;
    code.split('\n')
        .map(|line| {
            let (start, end) = (at, at + line.len());
            at = end + 1;
            let mut runs = Vec::new();
            let mut done = start;
            while let Some((range, kind)) = tokens.get(next).filter(|(range, _)| range.start < end) {
                let (from, to) = (range.start.max(done), range.end.min(end));
                if from > done {
                    runs.extend([units(&code[done..from]), 0]);
                }
                if to > from {
                    runs.extend([units(&code[from..to]), usize::from(*kind)]);
                }
                done = done.max(to);
                if range.end > end {
                    break;
                }
                next += 1;
            }
            if done < end {
                runs.extend([units(&code[done..end]), 0]);
            }
            runs
        })
        .collect()
}

fn code_lines(block: &CodeBlock, streaming: bool) -> Option<Vec<Vec<usize>>> {
    let language = highlight::language_id(&highlight::fence_language(block.language.as_deref().unwrap_or("")));
    let tokens = if streaming { highlight::highlight_streamed(language, &block.code) } else { highlight::highlight(language, &block.code, Runs::Chat) };
    tokens.map(|tokens| lines(&block.code, &tokens))
}

fn each_child(block: &Block, value: &mut Value, visit: &mut impl FnMut(&Block, &mut Value)) {
    let mut all = |blocks: &[Block], value: &mut Value| {
        for (block, value) in blocks.iter().zip(value.as_array_mut().into_iter().flatten()) {
            visit(block, value);
        }
    };
    match block {
        Block::Blockquote { children, .. } | Block::Details { children, .. } => all(children, &mut value["children"]),
        Block::Custom(node) if !node.children.is_empty() => all(&node.children, &mut value["children"]),
        Block::List { items, .. } => {
            for (item, value) in items.iter().zip(value["items"].as_array_mut().into_iter().flatten()) {
                all(&item.children, &mut value["children"]);
            }
        }
        _ => {}
    }
}

fn add_lines(block: &Block, value: &mut Value, streaming: bool) {
    if let Block::CodeBlock(code) = block {
        if let Some(lines) = code_lines(code, streaming) {
            value["lines"] = json!(lines);
        }
        return;
    }
    each_child(block, value, &mut |block, value| add_lines(block, value, streaming));
}

fn holds_code(block: &Block) -> bool {
    match block {
        Block::CodeBlock(_) => true,
        Block::Blockquote { children, .. } | Block::Details { children, .. } => children.iter().any(holds_code),
        Block::List { items, .. } => items.iter().flat_map(|item| &item.children).any(holds_code),
        Block::Custom(node) => node.children.iter().any(holds_code),
        _ => false,
    }
}

fn values(blocks: &[Block], streaming: bool) -> Vec<Value> {
    blocks
        .iter()
        .map(|block| {
            let mut value = serde_json::to_value(block).unwrap_or(Value::Null);
            add_lines(block, &mut value, streaming);
            value
        })
        .collect()
}

#[derive(Default)]
struct Given {
    blocks: Vec<Block>,
    footnotes: Vec<Footnote>,
    streaming: bool,
}

impl Given {
    fn changes_to(&mut self, document: Document, streaming: bool) -> String {
        let mut from = self.blocks.iter().zip(&document.blocks).take_while(|(before, after)| before == after).count();
        // Finished code is lexed whole, and can get other tokens than while it grew.
        let settled = self.streaming && !streaming;
        if settled {
            from = document.blocks[..from].iter().position(holds_code).unwrap_or(from);
        }
        let mut out = json!({ "streaming": streaming, "from": from, "blocks": values(&document.blocks[from..], streaming) });
        if settled || self.footnotes != document.footnotes {
            out["footnotes"] = document
                .footnotes
                .iter()
                .map(|note| json!({ "label": note.label, "index": note.index, "children": values(&note.children, streaming) }))
                .collect();
        }
        if settled {
            highlight::release_streams();
        }
        *self = Self { blocks: document.blocks, footnotes: document.footnotes, streaming };
        out.to_string()
    }
}

/// One document, as it was given last.
#[class]
#[derive(Default)]
pub struct PageMarkdown {
    options: MarkdownOptions,
    extensions: Vec<MarkdownExtension>,
    query: PartTextQuery,
    shown: Option<String>,
    stream: Option<MarkdownStream>,
    given: Given,
}

/// What of `query` a parser depends on.
fn syntax_of(query: &PartTextQuery) -> PartTextQuery {
    PartTextQuery { part_id: SharedString::default(), skill_names: Vec::new(), pending: None, ..query.clone() }
}

fn part_parser(query: &PartTextQuery, options: MarkdownOptions) -> Parser {
    let mut extensions = query.drawn().extensions();
    if query.image_rows {
        extensions.push(MarkdownExtension::language(image_rows::LANGUAGE, image_rows::LANGUAGE));
    }
    let parser = Parser::new().options(options).extensions(extensions);
    if !query.is_user() {
        return parser;
    }
    let chips: Vec<SharedString> = query.session_links.iter().chain(&query.reference_links).cloned().collect();
    parser.plugin(LinkChips(move |href: &str| chips.iter().any(|link| link.as_ref() == href)))
}

#[class]
impl PageMarkdown {
    /// What changes when the document is `markdown`.
    pub fn read(&mut self, markdown: String, options: MarkdownOptions, extensions: Vec<MarkdownExtension>) -> String {
        if self.options != options || self.extensions != extensions {
            self.stream = None;
            self.options = options;
            self.extensions.clone_from(&extensions);
        }
        let stream = self.stream.get_or_insert_with(|| MarkdownStream::new(Parser::new().options(options).extensions(extensions)));
        let document = stream.update(markdown);
        self.given.changes_to(document, options.streaming)
    }

    /// What changes when the document is one the app made.
    pub fn show(&mut self, document: Document, streaming: bool) -> String {
        self.given.changes_to(document, streaming)
    }

    /// What changes when the document is a transcript's part, as `PartText`
    /// shows it; empty while a streaming reply has nothing more to show.
    pub fn read_part(&mut self, query: PartTextQuery) -> String {
        if self.query.part_id != query.part_id {
            self.shown = None;
        }
        let Some((text, streaming)) = part_markdown(&query, &mut self.shown) else { return String::new() };
        if self.stream.is_none() || self.options.streaming != streaming || syntax_of(&self.query) != syntax_of(&query) {
            self.options = MarkdownOptions { streaming, ..Default::default() };
            self.stream = Some(MarkdownStream::new(part_parser(&query, self.options)));
        }
        self.query = query;
        let document = self.stream.as_mut().map(|stream| stream.update(text)).unwrap_or_default();
        self.given.changes_to(document, streaming)
    }
}

impl Drop for PageMarkdown {
    fn drop(&mut self) {
        if self.given.streaming {
            highlight::release_streams();
        }
    }
}

/// How a token type of `lines` looks.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct TokenLook {
    /// The theme's color.
    pub color: SharedString,
    pub bold: bool,
    pub italic: bool,
}

#[module]
pub struct MarkdownPages;

#[module]
impl MarkdownPages {
    pub fn document() -> PageMarkdown {
        PageMarkdown::default()
    }

    /// Calls `listener` with whether the part still streams each time what it
    /// shows may differ.
    pub fn watch_part(part_id: SharedString, #[args(streaming)] listener: Callback<bool>) -> Stop {
        shown_text::watch(part_id, listener)
    }

    /// How each token type looks, by its number.
    pub fn token_looks() -> Vec<TokenLook> {
        highlight::LOOKS.iter().map(|look| TokenLook { color: look.color.into(), bold: look.bold, italic: look.italic }).collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn read(page: &mut PageMarkdown, text: &str, streaming: bool) -> Value {
        let options = MarkdownOptions { streaming, ..Default::default() };
        serde_json::from_str(&page.read(text.to_owned().into(), options, Vec::new())).expect("JSON")
    }

    #[test]
    fn a_growing_text_gives_only_its_last_block_again() {
        let mut page = MarkdownPages::document();
        assert_eq!(read(&mut page, "One\n\nTwo", true)["blocks"].as_array().map(Vec::len), Some(2));
        let grown = read(&mut page, "One\n\nTwo more", true);
        assert_eq!((&grown["from"], &grown["blocks"][0]["content"][0]["text"]), (&json!(1), &json!("Two more")));
        assert!(grown.get("footnotes").is_none());
        assert_eq!(read(&mut page, "One\n\nTwo more", true)["blocks"], json!([]));
        assert_eq!(read(&mut page, "One", true), json!({ "streaming": true, "from": 1, "blocks": [] }));
    }

    #[test]
    fn settling_gives_finished_code_again_with_the_tokens_of_the_whole() {
        let mut page = MarkdownPages::document();
        let text = "Intro\n\n- a\n  ```ts\n  const a = 1\n  ```\n\nEnd";
        read(&mut page, text, true);
        let settled = read(&mut page, text, false);
        assert_eq!(settled["from"], json!(1));
        assert!(settled["blocks"][0]["items"][0]["children"][1]["lines"].is_array());
    }

    #[test]
    fn lines_cover_every_character_in_utf16_units() {
        let code = "aé\n\n😀b c";
        let runs = lines(code, &[(0..3, 4), (5..9, 2), (11..12, 3)]);
        assert_eq!(runs, vec![vec![2, 4], vec![], vec![2, 2, 2, 0, 1, 3]]);
    }
}
