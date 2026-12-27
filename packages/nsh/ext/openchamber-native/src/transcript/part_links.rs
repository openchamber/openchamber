//! How the links of a chat's text show, as `packages/ui`'s `MarkdownLink`
//! tells them apart: a web link has its site's icon before it, a link TSX
//! confirmed as a file's is underlined and opens the file, and an extension's
//! install link is a button.

use nsh_base::{TextViewLink, TextViewLinkLook, TextViewLinkLooks};
use nsh_base::text_view::Inline;
use nsh_core::keymap::Modifiers;
use nsh_core::prelude::*;

use super::image_rows::ImageKeys;
use crate::files::percent_decode;

const INSTALL: &str = "openchamber://extensions/install?";

/// A link of a part's text.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct PartLink {
    pub url: SharedString,
    /// Its text, without markup.
    pub text: SharedString,
}

/// A press on a file's link, with the modifier keys held.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct PartLinkPress {
    pub url: SharedString,
    pub text: SharedString,
    pub modifiers: Modifiers,
}

pub(super) fn look(
    link: &TextViewLink,
    keys: &ImageKeys,
    files: Prop<Vec<PartLink>>,
    icon: Prop<Option<Renderer<PartLink>>>,
    install: Prop<Option<Renderer<PartLink>>>,
    press: impl Fn(PartLinkPress) + 'static,
) -> TextViewLinkLook {
    let TextViewLink { url, text, .. } = link.clone();
    let link = PartLink { url: url.clone(), text: text.clone() };
    if is_install_link(&url)
        && let Some(render) = install.get()
    {
        return TextViewLinkLook { instead: Some(render.render(keys.take(&format!("install:{url}")), link).into_element()), ..Default::default() };
    }
    if files.with(|files| files.contains(&link)) {
        let press = move |modifiers| press(PartLinkPress { url: url.clone(), text: text.clone(), modifiers });
        return TextViewLinkLook { press: Some(std::rc::Rc::new(press)), ..Default::default() };
    }
    TextViewLinkLook { before: icon_before(&link, keys, icon), ..Default::default() }
}

/// The props of [`LinkIcons`].
#[derive(Debug, Clone, PartialEq, Props)]
pub struct LinkIconsProps {
    /// The content whose text views show the icons.
    pub children: Prop<Children>,
    /// Draws the icon of its site before a web link.
    pub render_link_icon: Prop<Option<Renderer<PartLink>>>,
}

/// Shows the site's icon before each web link of the `TextView`s inside it,
/// as a [`PartText`](super::PartText) does for a chat's text.
#[component]
pub fn LinkIcons(props: LinkIconsProps) -> impl IntoElement {
    let keys = ImageKeys::default();
    provide_context(TextViewLinkLooks::new(move |link: &TextViewLink| TextViewLinkLook {
        before: icon_before(&PartLink { url: link.url.clone(), text: link.text.clone() }, &keys, props.render_link_icon),
        ..Default::default()
    }));
    view().child(props.children)
}

fn icon_before(link: &PartLink, keys: &ImageKeys, icon: Prop<Option<Renderer<PartLink>>>) -> Option<AnyElement> {
    let render = icon.get().filter(|_| is_web_link(&link.url))?;
    Some(render.render(keys.take(&format!("icon:{}", link.url)), link.clone()).into_element())
}

/// Adds the links of `content` to `out`, each once.
pub(super) fn collect(content: &[Inline], out: &mut Vec<PartLink>) {
    for inline in content {
        match inline {
            Inline::Link { url, content, .. } => {
                let link = PartLink { url: url.clone().into(), text: TextViewLink::text_of(content).into() };
                if !out.contains(&link) {
                    out.push(link);
                }
            }
            Inline::Strong { content }
            | Inline::Emphasis { content }
            | Inline::Strikethrough { content }
            | Inline::Underline { content }
            | Inline::Highlight { content, .. }
            | Inline::TextStyle { content, .. }
            | Inline::Superscript { content }
            | Inline::Subscript { content }
            | Inline::Small { content } => collect(content, out),
            Inline::Custom(node) => collect(&node.content, out),
            _ => {}
        }
    }
}

fn after<'a>(text: &'a str, start: &str) -> Option<&'a str> {
    text.get(..start.len()).filter(|found| found.eq_ignore_ascii_case(start))?;
    text.get(start.len()..)
}

fn is_web_link(url: &str) -> bool {
    after(url, "https://").or_else(|| after(url, "http://")).is_some()
}

/// Whether `href` installs an extension from a folder of this machine or an
/// `https:` address (`parseExtensionInstallLink`).
fn is_install_link(href: &str) -> bool {
    let Some(query) = after(href, INSTALL) else { return false };
    let value = |name: &str| {
        let found = query.split('&').filter_map(|pair| pair.split_once('=')).find(|(key, _)| *key == name);
        found.map(|(_, value)| percent_decode(&value.replace('+', " "))).filter(|value| !value.is_empty())
    };
    if let Some(path) = value("path") {
        let drive = path.as_bytes();
        return path.starts_with('/') || matches!(drive, [letter, b':', b'\\' | b'/', ..] if letter.is_ascii_alphabetic());
    }
    value("url").is_some_and(|url| after(url.trim(), "https://").is_some_and(|host| !host.is_empty()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_install_link_names_a_folder_or_a_secure_address() {
        for query in ["url=https%3A%2F%2Fexample.com%2Fext", "path=/home/me/ext", "path=C%3A%5Cext", "a=b&url=https://example.com"] {
            assert!(is_install_link(&format!("OpenChamber://extensions/install?{query}")), "{query}");
        }
        for query in ["", "url=http://example.com", "path=ext", "path=ext&url=https://example.com", "url=https://"] {
            assert!(!is_install_link(&format!("{INSTALL}{query}")), "{query}");
        }
        assert!(!is_install_link("openchamber://session/ses_1"));
    }

    #[test]
    fn links_are_listed_once_with_their_plain_text() {
        let mut out = Vec::new();
        let link = |text: &str| Inline::Link { url: "https://a.test".into(), title: None, content: vec![Inline::Code { code: text.into() }] };
        collect(&[link("a.ts"), Inline::Strong { content: vec![link("a.ts"), link("b.ts")] }], &mut out);
        assert_eq!(out.iter().map(|link| link.text.as_ref()).collect::<Vec<_>>(), ["a.ts", "b.ts"]);
    }
}
