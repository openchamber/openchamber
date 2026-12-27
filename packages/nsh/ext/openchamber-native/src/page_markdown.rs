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

use nsh_base::text_view::{Block, CodeBlock, Document, Footnote, MarkdownStream, Parser, TableCell};
use nsh_base::{MarkdownExtension, MarkdownOptions};
use nsh_core::prelude::*;
use serde_json::{Value, json};

use crate::highlight::{self, Runs};
use crate::transcript::image_rows;
use crate::transcript::link_chips::LinkChips;
use crate::transcript::shown_text::{self, PartTextQuery, part_markdown};
use crate::transcript::view::part_options;

fn units(text: &str) -> usize {
    text.encode_utf16().count()
}

/// Each line's runs of `code`, its line breaks left out.
pub(crate) fn lines(code: &str, tokens: &[(Range<usize>, u8)]) -> Vec<Vec<usize>> {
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
        Block::Table(table) => {
            let mut row = |cells: &[TableCell], value: &mut Value| {
                for (cell, value) in cells.iter().zip(value.as_array_mut().into_iter().flatten()) {
                    if !cell.children.is_empty() {
                        all(&cell.children, &mut value["children"]);
                    }
                }
            };
            row(&table.head, &mut value["head"]);
            for (cells, value) in table.rows.iter().zip(value["rows"].as_array_mut().into_iter().flatten()) {
                row(cells, value);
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
        Block::Table(table) => table.head.iter().chain(table.rows.iter().flatten()).flat_map(|cell| &cell.children).any(holds_code),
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
            self.options = part_options(streaming);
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

    fn reply(text: &str) -> Value {
        serde_json::to_value(Parser::new().options(part_options(false)).markdown(text).blocks).expect("JSON")
    }

    #[test]
    fn a_reply_shows_html_tags_as_text() {
        let shown = |text: &str| Parser::new().options(part_options(false)).markdown(text).plain_text();
        assert_eq!(shown("one<br>two <b>bold **md**</b> <!-- c -->"), "one<br>two <b>bold md</b> <!-- c -->");
        assert_eq!(shown("<div align=\"center\">\n\n**in**\n\n</div>"), "<div align=\"center\">\n\nin\n\n</div>");
        assert_eq!(shown("<p>\nraw\n</p>"), "<p> raw </p>");
        assert_eq!(shown("<details><p>no summary</p></details>"), "<details><p>no summary</p></details>");
    }

    #[test]
    fn a_reply_folds_disclosures_with_markdown_inside() {
        let parts = |text: &str| {
            let blocks = reply(text);
            blocks.as_array().expect("blocks").iter().map(|block| block["type"].as_str().unwrap_or_default().to_owned()).collect::<Vec<_>>()
        };
        let tight = reply("<details open><summary>s **b**</summary>\nx **y** <i>z</i>\n</details>\nafter");
        assert_eq!(tight[0]["open"], json!(true));
        assert_eq!(tight[0]["children"], reply("x **y** <i>z</i>"));
        assert_eq!(tight[1], reply("after")[0]);
        let nested = reply("<details>\n<summary>o</summary>\n\n```\n</details>\n```\n\n<details><summary>i</summary>\n\n- d\n\n</details>\n\nend `</details>` \\</details>\n\n</details>\n\nafter");
        assert_eq!(nested.as_array().map(Vec::len), Some(2));
        assert_eq!(nested[0]["children"].as_array().map(Vec::len), Some(3));
        let quote = reply("> [!NOTE]\n> t\n>\n> <details><summary>q</summary>\n>\n> in **q**\n>\n> </details>");
        assert_eq!(quote[0]["alert"], json!("note"));
        assert_eq!(quote[0]["children"][1]["children"], reply("in **q**"));
        assert_eq!(parts("<details><summary>never closed</summary>\n\na\n\nb"), ["details"]);
        assert_eq!(parts("- a\n\n  <details><summary>s</summary>\n\n  b\n\n  </details>\n\nafter"), ["list", "paragraph"]);
    }

    #[test]
    fn disclosures_on_adjacent_lines_all_fold() {
        let kinds = |text: &str| reply(text).as_array().expect("blocks").iter().map(|block| block["type"].as_str().unwrap_or_default().to_owned()).collect::<Vec<_>>();
        let three = "<details><summary>a</summary>\n\nx\n\n</details>\n<details><summary>b</summary>\n\ny\n\n</details>\n<details><summary>c</summary>\n\nz\n\n</details>";
        assert_eq!(kinds(three), ["details"; 3]);
        assert_eq!(reply(three)[1]["children"], reply("y"));
        assert_eq!(kinds(&"<details><summary>Q</summary>A</details>\n".repeat(40)), ["details"; 40]);
        assert_eq!(kinds("<details><summary>a</summary>x</details>\nbetween\n<details><summary>b</summary>\n\ny\n\n</details>"), ["details", "paragraph", "details"]);
        assert_eq!(kinds("Step <details><summary>more</summary>body</details> then"), ["paragraph", "details", "paragraph"]);
    }

    #[test]
    fn a_disclosure_in_a_table_cell_folds_there() {
        let table = reply("| a | b |\n|---|---|\n| lead <details open><summary>s</summary>x **y**</details> tail | <b>z</b> |\n| <details><summary>t</summary>w</details> | v |");
        let cell = &table[0]["rows"][0][0];
        assert_eq!(cell["content"], json!([{ "type": "text", "text": "lead " }]));
        assert_eq!(cell["children"][0]["type"], json!("details"));
        assert_eq!(cell["children"][0]["open"], json!(true));
        assert_eq!(cell["children"][0]["children"], reply("x **y**"));
        assert_eq!(cell["children"][1], reply("tail")[0]);
        assert_eq!(table[0]["rows"][0][1], json!({ "content": [{ "type": "text", "text": "<b>z</b>" }] }));
        assert_eq!(table[0]["rows"][1][0]["content"], json!([]));
        assert_eq!(table[0]["rows"][1][0]["children"].as_array().map(Vec::len), Some(1));
    }

    #[test]
    fn a_disclosure_summary_reads_a_heading_tag() {
        let summary = |text: &str| reply(&format!("<details><summary>{text}</summary>\n\nx\n\n</details>"))[0]["summary"].clone();
        assert_eq!(summary("<h3 id=\"b\">Build *it*</h3>"), summary("Build *it*"));
        let level = |text: &str| reply(&format!("<details><summary>{text}</summary>\n\nx\n\n</details>"))[0]["level"].clone();
        assert_eq!([level("<h3>T</h3>"), level("<H1>T</H1>"), level("T")], [json!(3), json!(1), json!(null)]);
        assert_eq!(summary("# Title")[0]["text"], json!("# Title"));
        assert_eq!(summary("<h3>Їжак</h2>")[0]["text"], json!("<h3>Їжак</h2>"));
    }

    #[test]
    fn an_alert_with_a_disclosure_drops_its_marker() {
        let alert = reply(">\n> [!NOTE]\n> t\n>\n> <details><summary>q</summary>\n>\n> x\n>\n> </details>");
        assert_eq!(alert[0]["children"][0], reply("t")[0]);
    }

    #[test]
    fn a_growing_reply_reads_as_the_whole_one() {
        let texts = [
            "Start <b>x</b>\n\n<details><summary>a</summary>\n\none\n\ntwo </details>\n\nmid\n\n<details>\n<summary>b</summary>\n\n<details><summary>c</summary>\n\n# h\n\n</details>\n\nthree\n\n</details>\n\n# h\n\nlast\n\nend\n",
            "<details><summary>S</summary>\n```html\n</details>\n```\n\nb\n\nc\n\n</details>\n\nafter\n\nlast\n",
            "<details><summary>S</summary>\n\nThe <details> tag folds text.\n\n</details>\n\nAfter one.\n\nAfter two.\n",
            "<details><summary>Їжак</summary>\n\na ` b\n\n</details>\n<details><summary>two\n\nlines</summary>\n\ny\n\n</details>\n\nafter ` tick\n\nStep <details><summary>m</summary>\n\nbody\n\n</details>\n\nlast\n\nend\n",
        ];
        for text in texts {
            for streaming in [true, false] {
                let parser = || Parser::new().options(part_options(streaming));
                let mut stream = MarkdownStream::new(parser());
                for end in (1..=text.len()).filter(|end| text.is_char_boundary(*end)) {
                    let shown = &text[..end];
                    assert_eq!(stream.update(shown.to_owned()), parser().markdown(shown), "{shown:?}");
                    assert_eq!(MarkdownStream::new(parser()).update(shown.to_owned()), parser().markdown(shown), "{shown:?}");
                }
            }
        }
    }

    #[test]
    fn deep_disclosures_end() {
        let text = format!("{}deep", "<details><summary>s</summary>\n\n".repeat(300));
        assert_eq!(reply(&text).as_array().map(Vec::len), Some(1));
    }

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
