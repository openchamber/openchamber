//! A settled reply's paragraphs of several images and nothing else, which
//! React's `MarkdownParagraph` lays out as a row. Each becomes a fence that
//! keeps the paragraph's Markdown, so the text view hands it to TSX as a
//! custom node.

use std::borrow::Cow;
use std::cell::RefCell;
use std::collections::HashSet;
use std::rc::Rc;

use nsh_base::text_view::{CustomNode, mdast};
use nsh_core::prelude::*;

use super::ui_blocks::PartUiBlock;

/// The language an image row's fence names.
pub const LANGUAGE: &str = "oc-image-row";
const OPEN: &str = "![";
const MARKS: &str = "~~~";

fn is_row(paragraph: &mdast::Paragraph) -> bool {
    let mut images = 0;
    let only_images = paragraph.children.iter().all(|node| match node {
        mdast::Node::Image(_) => {
            images += 1;
            true
        }
        mdast::Node::Text(text) => text.value.trim().is_empty(),
        mdast::Node::Break(_) => true,
        _ => false,
    });
    only_images && images > 1
}

/// `text` with its image rows as fences; the text as it is without one.
pub fn fence_image_rows(text: &str) -> Cow<'_, str> {
    if text.matches(OPEN).count() < 2 {
        return Cow::Borrowed(text);
    }
    let Ok(mdast::Node::Root(root)) = markdown::to_mdast(text, &markdown::ParseOptions::gfm()) else { return Cow::Borrowed(text) };
    let mut out = String::new();
    let mut copied = 0;
    for node in &root.children {
        let mdast::Node::Paragraph(paragraph) = node else { continue };
        let Some(position) = paragraph.position.as_ref().filter(|_| is_row(paragraph)) else { continue };
        let (start, end) = (position.start.offset, position.end.offset);
        out.push_str(&text[copied..start]);
        out.push_str(&format!("{MARKS}{LANGUAGE}\n{}\n{MARKS}", text[start..end].trim_end()));
        copied = end;
    }
    if copied == 0 {
        return Cow::Borrowed(text);
    }
    out.push_str(&text[copied..]);
    Cow::Owned(out)
}

/// Gives each drawn image its own render key: one a text names twice draws
/// in both places.
#[derive(Clone, Default)]
pub struct ImageKeys(Rc<RefCell<HashSet<String>>>);

impl ImageKeys {
    pub fn take(&self, name: &str) -> String {
        let mut used = self.0.borrow_mut();
        let key = (0..).map(|at| format!("{name}:{at}")).find(|key| !used.contains(key)).unwrap_or_default();
        used.insert(key.clone());
        let (keys, taken) = (Rc::clone(&self.0), key.clone());
        cleanup(move || {
            keys.borrow_mut().remove(&taken);
        });
        key
    }
}

/// An image row's custom node as TSX draws it; `None` for another node.
pub fn render_row(node: &CustomNode, keys: &ImageKeys, render: Option<Renderer<PartUiBlock>>) -> Option<AnyElement> {
    if node.name != LANGUAGE {
        return None;
    }
    let row = PartUiBlock { code: SharedString::from(node.text.clone()), complete: true, number: 0 };
    Some(render.map_or_else(|| view().into_element(), |render| render.render(keys.take(&format!("{LANGUAGE}:{}", node.text)), row).into_element()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_paragraph_of_images_becomes_a_fence() {
        assert_eq!(
            fence_image_rows("Two:\n\n![a](a.png) ![b](b.png)\n\n![c](c.png)\n![](d.png \"D\")\n\nEnd"),
            "Two:\n\n~~~oc-image-row\n![a](a.png) ![b](b.png)\n~~~\n\n~~~oc-image-row\n![c](c.png)\n![](d.png \"D\")\n~~~\n\nEnd"
        );
    }

    #[test]
    fn a_row_needs_no_blank_line_around_it_and_code_before_it_does_not_hide_it() {
        assert_eq!(
            fence_image_rows("## Shots\n![a](a.png) ![b](b.png)\n- item\n- ```\n  x\n  ```\n\n![c](c.png) ![d](d.png)"),
            "## Shots\n~~~oc-image-row\n![a](a.png) ![b](b.png)\n~~~\n- item\n- ```\n  x\n  ```\n\n~~~oc-image-row\n![c](c.png) ![d](d.png)\n~~~"
        );
    }

    #[test]
    fn other_text_stays() {
        for text in [
            "![a](a.png)",
            "![a](a.png)\n\n![b](b.png)",
            "![a](a.png) and ![b](b.png)",
            "![a](a.png) [![b](b.png)](https://example.com)",
            "Before\n![a](a.png) ![b](b.png)",
            "```md\n\n![a](a.png) ![b](b.png)\n\n```",
            "```md\n```sh\n\n![a](a.png) ![b](b.png)\n```",
            "- one\n  ![a](a.png) ![b](b.png)",
        ] {
            assert!(matches!(fence_image_rows(text), Cow::Borrowed(_)), "{text}");
        }
    }
}
