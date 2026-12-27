//! Code highlighting with the lexer React runs (`@pierre/highlights`'
//! `highlights.wasm`, embedded), so a code block, a tool's output and a
//! tool's diff get React's tokens, in React's colors from the theme.
//!
//! [`install`] hands it to nsh-base (`set_code_syntax`,
//! `patches/nsh/code-highlighter-hook.patch`), which then highlights every
//! `TextView` code block, `DiffView` side and `Editor` with it; our own
//! views call [`highlight`]. It all runs in Rust, never in QuickJS. A block
//! that grows by appending (an answer streaming its code) is lexed on from
//! where it was, in a Wasm instance of its own, and lexed whole once its
//! view stops streaming; one that changes otherwise starts over. Natively
//! the module runs in wasmi, on the web on the page's own WebAssembly
//! (DOCUMENTATION.md, *Code highlighting*).

mod engine;
#[cfg(not(target_arch = "wasm32"))]
mod native;
mod service;
mod tables;
#[cfg(target_arch = "wasm32")]
mod web;

use std::{ops::Range, sync::Arc};

use nsh_base::theme;
use nsh_core::{element::StyleRefinement, prelude::*};

pub use tables::{LOOKS, TOKEN_TYPES};

/// Byte ranges of a text in order, not overlapping, each with its token
/// type (an index of [`TOKEN_TYPES`]); what they leave out is a line
/// break. The same code highlighted again gives the same `Arc`.
pub type Tokens = Arc<[(Range<usize>, u8)]>;

/// The Wasm id of a name or alias of `dist/languages.js` (any case, as
/// `langIdOf`).
fn lang_id(name: &str) -> Option<u8> {
    let name = name.to_lowercase();
    tables::LANGS
        .binary_search_by(|(n, _)| (*n).cmp(name.as_str()))
        .ok()
        .map(|i| tables::LANGS[i].1)
}

fn text_id() -> u8 {
    lang_id("text").unwrap_or(0)
}

/// `highlightsLanguage` (packages/ui `highlightsEngine.ts`) of a language
/// as the chat's callers pass it, already lowercased: `ansi` as text, a
/// language the lexer has, else its relative, else text.
pub fn language_id(language: &str) -> u8 {
    if language == "ansi" {
        return text_id();
    }
    if let Some(id) = lang_id(language) {
        return id;
    }
    tables::RELATIVES
        .binary_search_by(|(n, _)| (*n).cmp(language))
        .ok()
        .and_then(|i| lang_id(tables::RELATIVES[i].1))
        .unwrap_or_else(text_id)
}

/// The language a Markdown fence's info string names in the chat: its
/// first word (`language-…` of the code element), lowercased, `text` for
/// none (`streamdownCode.ts` `nativeLanguage`).
pub fn fence_language(info: &str) -> String {
    info.split_whitespace().next().unwrap_or("text").to_lowercase()
}

fn file_entry(table: &[(&'static str, &'static str)], key: &str) -> Option<&'static str> {
    table.binary_search_by(|(n, _)| (*n).cmp(key)).ok().map(|i| table[i].1)
}

/// `matchFiletypeFromName` (@pierre/diffs): packages/ui's custom names
/// first, then the package's, by whole name, by the extensions after the
/// first dot of the last path segment, then by the last extension.
fn match_filetype(name: &str) -> Option<&'static str> {
    let find = |key: &str| file_entry(tables::DIFF_CUSTOM_FILES, key).or_else(|| file_entry(tables::DIFF_FILES, key));
    if let Some(found) = find(name) {
        return Some(found);
    }
    // `/\.([^/\\]+\.[^/\\]+)$/`: the leftmost dot after which the rest of
    // the segment holds another dot with something on both sides.
    let segment = name.rsplit(['/', '\\']).next().unwrap_or(name);
    for (at, _) in segment.match_indices('.') {
        let rest = &segment[at + 1..];
        if rest.match_indices('.').any(|(dot, _)| dot > 0 && dot + 1 < rest.len()) {
            if let Some(found) = find(rest) {
                return Some(found);
            }
            break;
        }
    }
    // `/\.([^.]+)$/`
    let simple = name.rfind('.').map_or("", |at| &name[at + 1..]);
    find(simple)
}

/// The language of a `DiffView`'s or an `Editor`'s `language`: a file's
/// name or path as @pierre/diffs' `getFiletypeFromFileName` takes it (also
/// by its base name), else a language's name (`toDiffsLanguage`).
pub fn named_language(name: &str) -> u8 {
    let base = name.rsplit(['/', '\\']).next().unwrap_or(name);
    match match_filetype(name).or_else(|| (base != name).then(|| match_filetype(base)).flatten()) {
        Some(filetype) => lang_id(filetype).unwrap_or_else(text_id),
        None => language_id(&name.to_lowercase()),
    }
}

/// A token type's look in the chat's theme (React's `TOKEN_RULES` through
/// `prepareTheme`): the theme token of its color, bold, italic, struck through. Read in a
/// view's render, so it follows the theme.
pub fn look(kind: u8) -> StyleRefinement {
    let look = tables::LOOKS.get(kind as usize).unwrap_or(&tables::LOOKS[0]);
    let current = theme();
    let color = current
        .color(look.color)
        .or_else(|| current.color("syntax-foreground"))
        .unwrap_or(current.foreground);
    let mut style = StyleRefinement::default().text_color(color);
    if look.bold {
        style = style.font_weight(FontWeight::BOLD);
    }
    if look.italic {
        style = style.italic();
    }
    if look.strike {
        style = style.line_through();
    }
    style
}

/// How the lexer's records become the runs a view draws, as each React
/// renderer makes them.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Runs {
    /// The lexer's records as they are.
    Records,
    /// The chat's code blocks (`markdownCodeHighlighter.ts` `toRows`): a
    /// run of whitespace joins the run after it when both have the same
    /// font style.
    Chat,
    /// A diff's lines (@pierre/diffs `renderTokenLines`, merging whitespace
    /// always): a run of whitespace joins the run after it, but a line's
    /// last run stays.
    Diff,
    /// `HighlightedCode`'s HTML (the module's own emitter): a line break
    /// stays in the run before it, and runs of one token type next to each
    /// other are one.
    Html,
}

/// `/^\s+$/` of JavaScript for a run's text.
fn js_blank(text: &str) -> bool {
    !text.is_empty() && text.chars().all(|c| c == '\u{feff}' || (c != '\u{85}' && c.is_whitespace()))
}

/// Italic 1, bold 2, struck through 8 (`FontStyle`), as the chat compares runs.
fn font_style(kind: u8) -> u8 {
    let look = tables::LOOKS.get(kind as usize).unwrap_or(&tables::LOOKS[0]);
    look.italic as u8 | (look.bold as u8) << 1 | (look.strike as u8) << 3
}

impl Runs {
    /// The runs of `code` from its records `spans` (in order, within lines).
    fn apply(self, code: &str, spans: &[(Range<usize>, u8)]) -> Vec<(Range<usize>, u8)> {
        let mut out: Vec<(Range<usize>, u8)> = Vec::with_capacity(spans.len());
        match self {
            Runs::Records => out.extend_from_slice(spans),
            Runs::Chat => {
                for (range, kind) in spans {
                    match out.last_mut() {
                        Some((last, last_kind))
                            if last.end == range.start
                                && js_blank(&code[last.clone()])
                                && font_style(*last_kind) == font_style(*kind) =>
                        {
                            last.end = range.end;
                            *last_kind = *kind;
                        }
                        _ => out.push((range.clone(), *kind)),
                    }
                }
            }
            Runs::Diff => {
                let mut pending: Option<usize> = None;
                for (i, (range, kind)) in spans.iter().enumerate() {
                    let last_in_line = spans.get(i + 1).is_none_or(|(next, _)| next.start != range.end);
                    if !last_in_line && js_blank(&code[range.clone()]) {
                        pending.get_or_insert(range.start);
                        continue;
                    }
                    out.push((pending.take().unwrap_or(range.start)..range.end, *kind));
                }
            }
            Runs::Html => {
                for (range, kind) in spans {
                    if let Some((last, last_kind)) = out.last_mut() {
                        let gap = &code[last.end..range.start];
                        if gap.chars().all(|c| c == '\n' || c == '\r') {
                            last.end = range.start;
                            if *last_kind == *kind {
                                last.end = range.end;
                                continue;
                            }
                        }
                    }
                    out.push((range.clone(), *kind));
                }
                if let Some((last, _)) = out.last_mut()
                    && code[last.end..].chars().all(|c| c == '\n' || c == '\r')
                {
                    last.end = code.len();
                }
            }
        }
        out
    }
}

/// The tokens of `code` in the language with Wasm id `lang`, in the runs
/// `runs` makes, lexed whole; `None` where the module cannot run (a page
/// that refuses it).
pub fn highlight(lang: u8, code: &str, runs: Runs) -> Option<Tokens> {
    service::available().then(|| service::tokens(lang, code, runs, false))
}

/// The tokens of a chat code block whose view is streaming (`Runs::Chat`):
/// a block that grew since it was last highlighted is lexed on from where
/// it was.
pub fn highlight_streamed(lang: u8, code: &str) -> Option<Tokens> {
    service::available().then(|| service::tokens(lang, code, Runs::Chat, true))
}

/// Frees the instances of blocks that were growing: a part stopped
/// streaming or went away.
pub fn release_streams() {
    service::release_streams();
}

/// Makes this the highlighting of every code block, diff and editor
/// (nsh-base's `set_code_syntax`). Where the module cannot run, it takes no
/// language and nsh-base keeps its own. With `OPENCHAMBER_NSH_HIGHLIGHT=off`
/// in the environment every block stays plain and nothing is lexed, nsh-base's
/// own highlighter included: the control a highlighting cost is measured
/// against, on the same build.
pub fn install() {
    if std::env::var_os("OPENCHAMBER_NSH_HIGHLIGHT").is_some_and(|value| value == "off") {
        nsh_base::set_code_syntax(Plain);
        return;
    }
    nsh_base::set_code_syntax(Syntax);
}

/// Every language, no tokens.
struct Plain;

impl nsh_base::CodeSyntax for Plain {
    fn tokens(&self, _: nsh_base::CodeLanguage<'_>, _: &str) -> Tokens {
        Arc::from([])
    }

    fn style(&self, _: u8) -> StyleRefinement {
        StyleRefinement::default()
    }
}

struct Syntax;

impl nsh_base::CodeSyntax for Syntax {
    fn handles(&self, _: nsh_base::CodeLanguage<'_>) -> bool {
        service::available()
    }

    fn tokens(&self, language: nsh_base::CodeLanguage<'_>, code: &str) -> Tokens {
        match language {
            nsh_base::CodeLanguage::Fence { info, streaming } => {
                service::tokens(language_id(&fence_language(info)), code, Runs::Chat, streaming)
            }
            nsh_base::CodeLanguage::Named(name) => service::tokens(named_language(name), code, Runs::Diff, false),
        }
    }

    fn style(&self, kind: u8) -> StyleRefinement {
        look(kind)
    }

    fn markdown_editor_link_style(&self, kind: Option<u8>) -> StyleRefinement {
        let style = kind.map(look).unwrap_or_default();
        if let Some(color) = theme().color("markdown-link") {
            return style.text_color(color);
        }
        style
    }

    fn text(&self, kind: u8) -> Option<nsh_base::CodeText> {
        match TOKEN_TYPES.get(kind as usize)?.split('.').next()? {
            "string" => Some(nsh_base::CodeText::String),
            "comment" => Some(nsh_base::CodeText::Comment),
            _ => None,
        }
    }
}

/// `code` in spans styled by its tokens: a text's children.
pub fn spans(code: &str, tokens: &[(Range<usize>, u8)]) -> Vec<AnyElement> {
    let mut out = Vec::with_capacity(tokens.len() + 1);
    let mut at = 0;
    for (range, kind) in tokens {
        let Some(part) = code.get(range.clone()).filter(|_| range.start >= at) else { continue };
        if range.start > at {
            out.push(text(code[at..range.start].to_owned()).into_element());
        }
        let mut span = text(part.to_owned());
        *span.style() = look(*kind);
        out.push(span.into_element());
        at = range.end;
    }
    if at < code.len() {
        out.push(text(code[at..].to_owned()).into_element());
    }
    out
}

#[cfg(test)]
mod tests;
