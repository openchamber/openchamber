//! The text an answer's part shows, in the units `PartText`'s `highlights`
//! count in, and where its blocks are in a copy of it. A selection says where
//! it is in the copy, so TSX tells one of several equal passages by these.

use nsh_base::TextViewHighlight;
use nsh_base::text_view::{Block, Document};
use nsh_core::prelude::*;

/// Where a block starts, in UTF-16 units.
#[derive(Debug, Clone, Copy, Default, PartialEq, JsObject)]
pub struct PartTextBlock {
    /// In the part's text.
    pub at: u32,
    /// In a copy of the part.
    pub copied: u32,
}

/// The text an answer's text part shows.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct PartShownText {
    /// Its texts one after another, with nothing between blocks.
    pub text: String,
    pub blocks: Vec<PartTextBlock>,
}

pub(super) fn shown_text(document: &Document) -> PartShownText {
    let mut walk = Walk::default();
    walk.each(&document.blocks);
    document.footnotes.iter().for_each(|note| walk.each(&note.children));
    PartShownText { text: TextViewHighlight::text(document), blocks: walk.blocks }
}

#[derive(Default)]
struct Walk {
    at: u32,
    copied: u32,
    /// The length of the list marker before the next block in a copy.
    marker: u32,
    blocks: Vec<PartTextBlock>,
}

impl Walk {
    fn each(&mut self, blocks: &[Block]) {
        blocks.iter().for_each(|block| self.block(block));
    }

    fn block(&mut self, block: &Block) {
        match block {
            Block::Blockquote { children, .. } => self.each(children),
            Block::List { ordered, start, items, .. } => {
                for (number, item) in (*start..).zip(items) {
                    // A bullet or "12.", then a space.
                    self.marker = if *ordered { number.to_string().len() as u32 + 2 } else { 2 };
                    self.each(&item.children);
                }
            }
            _ => {
                self.copied += u32::from(!self.blocks.is_empty()) + std::mem::take(&mut self.marker);
                self.blocks.push(PartTextBlock { at: self.at, copied: self.copied });
                let len = TextViewHighlight::text(&Document::new(vec![block.clone()])).encode_utf16().count() as u32;
                self.at += len;
                self.copied += len;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use nsh_base::text_view::Parser;

    use super::*;

    #[test]
    fn blocks_are_placed_in_the_text_and_in_its_copy() {
        let shown = shown_text(&Parser::new().markdown("One `two` three\n\n- four\n- five\n\n1. six"));
        assert_eq!(shown.text, "One two threefourfivesix");
        let places: Vec<_> = shown.blocks.iter().map(|block| (block.at, block.copied)).collect();
        // One two three⏎• four⏎• five⏎1. six
        assert_eq!(places, [(0, 0), (13, 16), (17, 23), (21, 31)]);
    }
}
