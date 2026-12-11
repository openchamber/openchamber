//! packages/ui's file type icons as SVG documents, out of the sprite its
//! browser draws them from (`assets/icons/file-types/sprite.svg`).

use nsh_core::prelude::*;

/// A page has them already; the runtime there leaves them out.
#[cfg(not(target_arch = "wasm32"))]
const SPRITE: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../../ui/src/assets/icons/file-types/sprite.svg"
));
#[cfg(target_arch = "wasm32")]
const SPRITE: &str = "";

/// File type icons.
#[module]
pub struct FileIcons;

#[module]
impl FileIcons {
    /// Icon `id` (packages/ui's `FILE_TYPE_ICON_IDS`) as an SVG document in
    /// its own colors; empty when there is none.
    pub fn svg(id: String) -> String {
        document(SPRITE, &id).unwrap_or_default()
    }
}

/// The symbol `id` of `sprite`: its `viewBox` and what it draws.
fn symbol<'a>(sprite: &'a str, id: &str) -> Option<(&'a str, &'a str)> {
    let (_, rest) = sprite.split_once(&format!("<symbol id=\"{id}\" viewBox=\""))?;
    let (view_box, rest) = rest.split_once("\">")?;
    let (body, _) = rest.split_once("</symbol>")?;
    Some((view_box, body.trim()))
}

fn document(sprite: &str, id: &str) -> Option<String> {
    let (mut view_box, mut body) = symbol(sprite, id)?;
    // A light icon that is the dark one only names it.
    if let Some(other) = body
        .strip_prefix("<use href=\"#")
        .and_then(|rest| rest.split_once("\" />"))
        .filter(|(_, rest)| rest.is_empty())
        .map(|(other, _)| other)
    {
        (view_box, body) = symbol(sprite, other)?;
    }
    let mut size = view_box.split_whitespace().skip(2);
    let (width, height) = (size.next()?, size.next()?);
    Some(format!(
        "<svg xmlns=\"http://www.w3.org/2000/svg\" xmlns:xlink=\"http://www.w3.org/1999/xlink\" \
         width=\"{width}\" height=\"{height}\" viewBox=\"{view_box}\">{body}</svg>"
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_symbol_is_a_document_of_its_own() {
        let sprite = "<symbol id=\"a\" viewBox=\"0 0 24 16\">\n  <path d=\"M0 0\"/>\n</symbol>\
                      <symbol id=\"a_light\" viewBox=\"0 0 24 16\">\n  <use href=\"#a\" />\n</symbol>";
        let a = document(sprite, "a").expect("a");
        assert!(a.contains("width=\"24\" height=\"16\" viewBox=\"0 0 24 16\"><path d=\"M0 0\"/></svg>"), "{a}");
        assert_eq!(document(sprite, "a_light"), Some(a));
        assert_eq!(document(sprite, "b"), None);
    }

    #[test]
    fn the_sprite_has_the_icons_files_get() {
        for id in ["typescript", "react_ts", "document", "image", "markdown"] {
            let icon = document(SPRITE, id).expect(id);
            assert!(icon.contains("<path") || icon.contains("<g"), "{id}: {icon}");
        }
    }
}
