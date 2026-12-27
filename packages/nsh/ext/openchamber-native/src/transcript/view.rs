//! The views of a part's body, in Rust: they bind to the part's signals in
//! the store, so streamed text reaches the screen without a JS turn. TSX
//! places them by part id (`<PartText partId=… />`); when a list recycles
//! the row and the id changes, they follow it.

use nsh_base::{
    MarkdownExtension, MarkdownOptions, TextViewClasses, TextViewCodeBlockSlot, TextViewCodePressEvent, TextViewFormulaSizes, TextViewLink, TextViewLinkLooks, TextViewLinkPressEvent, TextViewCodeAction, TextViewCodeActionEvent, TextViewPart,
    TextViewBlockWindow, TextViewGrowth, TextViewHighlight, TextViewHighlightRect, TextViewImageContext, TextViewParts, TextViewSearch, TextViewSearchMatch, TextViewSelectionEvent,
    text_view, theme,
};
use nsh_core::element::ImageSrc;
use nsh_core::prelude::*;

use super::image_rows::{self, ImageKeys};
use super::link_chips::{self, LinkChips, PartLinkChip};
use super::part_links::{self, PartLink, PartLinkPress};
use super::prompt_text::{self, PendingText, PromptNames};
use super::model::FileData;
use super::store::{PartSignals, part, part_signals, prompt_names, with_part};
use super::stream_commit::committed_len;
use super::tool_diff::ToolBodyProps;
use super::shown_stream::{PartShownText, shown_text};
use super::shown_text::{prompt_markdown, reply_markdown};
use super::ui_blocks::{self, Drawn, FenceRenderers, PartUiBlock};
use crate::highlight;
use crate::interface_theme::{chat_text_scale, interface_scale};

const BASE64: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const MAX_PREVIEW_BYTES: usize = 4 * 1024 * 1024;
/// The gap between the chat text's blocks (`--markdown-paragraph-spacing`).
const BLOCK_GAP: f32 = 10.4;

fn base64(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let a = chunk[0] as u32;
        let b = chunk.get(1).copied().unwrap_or(0) as u32;
        let c = chunk.get(2).copied().unwrap_or(0) as u32;
        let bits = (a << 16) | (b << 8) | c;
        out.push(BASE64[((bits >> 18) & 63) as usize] as char);
        out.push(BASE64[((bits >> 12) & 63) as usize] as char);
        out.push(if chunk.len() > 1 { BASE64[((bits >> 6) & 63) as usize] as char } else { '=' });
        out.push(if chunk.len() > 2 { BASE64[(bits & 63) as usize] as char } else { '=' });
    }
    out
}

/// A shown message's file, or one of a prompt that still waits in the inbox.
fn file_of(part_id: &str) -> Option<FileData> {
    with_part(part_id, |part| part.file.clone()).unwrap_or_else(|| crate::sync::inbox::file(part_id))
}

pub(super) fn attached_url(part_id: &str) -> Option<String> {
    let file = file_of(part_id).filter(|file| !file.bytes.is_empty())?;
    Some(format!("data:{};base64,{}", file.mime, base64(&file.bytes)))
}

pub(crate) fn file_url(part_id: &str) -> String {
    let Some(file) = file_of(part_id) else { return String::new() };
    if !file.mime.starts_with("image/") || file.bytes.is_empty() || file.bytes.len() > MAX_PREVIEW_BYTES {
        return String::new();
    }
    format!("data:{};base64,{}", file.mime, base64(&file.bytes))
}


use std::cell::{Cell, RefCell};
use std::rc::Rc;

use nsh_base::text_view::{CustomNode, Image, Inline, MarkdownPlugins, Parser, Table as MarkdownTable};
use nsh_base::{MenuPresentation, menu, menu_item};
use nsh_core::Checked;
use nsh_core::file_dialog::{FileFilter, SaveDialog};

pub(super) fn token(name: &'static str) -> impl Fn() -> AdaptiveColor + Copy + 'static {
    move || theme().color(name).unwrap_or_else(|| theme().foreground)
}

/// `color` over itself: the browser paints a focused quote's highlight on top
/// of its plain one.
fn painted_twice(mut color: AdaptiveColor) -> AdaptiveColor {
    for shade in [&mut color.light, &mut color.dark] {
        shade.a = 1.0 - (1.0 - shade.a).powi(2);
    }
    color
}

/// The props of [`PartText`].
#[derive(Debug, Clone, PartialEq, Props)]
pub struct PartTextProps {
    /// The text or reasoning part to show.
    pub part_id: Prop<SharedString>,
    /// `"assistant"` (default), `"user"` or `"reasoning"`: the typography.
    #[prop(default = SharedString::from("assistant"))]
    pub variant: Prop<SharedString>,
    /// The phone transcript uses mobile `--text-markdown` and `--text-meta`.
    #[prop(default)]
    pub phone: Prop<bool>,
    /// Code blocks wrap long lines: the app-wide setting the React chat
    /// keeps (`useUIStore.codeBlockLineWrap`), which the header's toggle
    /// asks to change (`onCodeWrapChange`).
    #[prop(default = true)]
    pub code_wrap: Prop<bool>,
    /// The localized accessible name of the code copy action at rest.
    pub code_copy_label: Prop<SharedString>,
    /// The localized accessible name while the code copy action confirms a copy.
    pub code_copied_label: Prop<SharedString>,
    /// Table cells wrap: the app-wide setting the React chat keeps
    /// (`useUIStore.tableCellWrap`), which the table's toggle asks to
    /// change (`onTableCellWrapChange`).
    #[prop(default = true)]
    pub table_cell_wrap: Prop<bool>,
    #[prop(default)]
    pub table_expand: Prop<bool>,
    #[prop(default)]
    pub table_expand_width: Prop<f32>,
    #[prop(default)]
    pub expanded_table_keys: Prop<Vec<SharedString>>,
    #[prop(default)]
    pub table_expand_label: Prop<SharedString>,
    #[prop(default)]
    pub table_fit_label: Prop<SharedString>,
    /// The terms of the chat's search, lowercase: their matches in the
    /// text are marked (React's `::highlight(oc-chat-search)`); none marks
    /// nothing.
    #[prop(default)]
    pub search_terms: Prop<Vec<SharedString>>,
    /// Which of the part's matches, in reading order, is the search's
    /// current one (`::highlight(oc-chat-search-current)`).
    pub search_current: Prop<Option<u32>>,
    /// The ranges of the part's text that are marked, a comment's quotes
    /// (React's `::highlight(oc-chat-quote)`), in units of what
    /// `Transcript.partText` reads.
    #[prop(default)]
    pub highlights: Prop<Vec<TextViewHighlight>>,
    /// Draws the reply's UI blocks (React's `MarkdownUiBlock`): each
    /// `openui-lang` fence, and what `taggedBlocks.ts` turns into one, is
    /// handed over with its program and whether it is complete, under a key
    /// that stays while the reply streams. Without it they show as code.
    pub render_ui_block: Prop<Option<Renderer<PartUiBlock>>>,
    /// Draws a `diff` fence as a change (React's `MarkdownDiff`).
    pub render_diff: Prop<Option<Renderer<PartUiBlock>>>,
    /// Draws a `mermaid` fence as a diagram (React's `MarkdownMermaid`).
    pub render_mermaid: Prop<Option<Renderer<PartUiBlock>>>,
    /// Draws the app's content in each settled code block's header just
    /// before its actions (`renderCodeBlockBeforeActions` of `TextView`).
    #[prop(default)]
    pub render_code_block_before_actions: Prop<Option<Renderer<TextViewCodeBlockSlot>>>,
    /// Draws the app's content inside each settled code block below its
    /// code (`renderCodeBlockBelow` of `TextView`).
    #[prop(default)]
    pub render_code_block_below: Prop<Option<Renderer<TextViewCodeBlockSlot>>>,
    /// The languages whose code blocks get those two; the others have no
    /// views for them.
    #[prop(default)]
    pub code_block_slot_languages: Prop<Vec<SharedString>>,
    /// The inline code that names a file TSX confirmed (React's
    /// `useConfirmedInlineFile`): drawn as a link and reported when
    /// pressed (`onCodePress`).
    #[prop(default)]
    pub pressable_codes: Prop<Vec<SharedString>>,
    /// Whether pressable code looks like any other code, as on React's phone
    /// surfaces, where a file is looked for only once its name is tapped.
    #[prop(default)]
    pub plain_pressable_codes: Prop<bool>,
    /// The links that open a file TSX confirmed: underlined, and reported when
    /// pressed (`onFileLinkPress`).
    #[prop(default)]
    pub file_links: Prop<Vec<PartLink>>,
    /// Draws the icon of its site before a web link that opens no file.
    pub render_link_icon: Prop<Option<Renderer<PartLink>>>,
    /// Draws the button an extension's install link is.
    pub render_install_link: Prop<Option<Renderer<PartLink>>>,
    /// The session links of a prompt that show as chips, as the text has
    /// them.
    #[prop(default)]
    pub session_links: Prop<Vec<SharedString>>,
    /// The issue and tracker links of a prompt that show as chips.
    #[prop(default)]
    pub reference_links: Prop<Vec<SharedString>>,
    /// The skills a prompt's `$name` and `/name` can name.
    #[prop(default)]
    pub skill_names: Prop<Vec<SharedString>>,
    /// The prompt while it is being sent, before the store has it.
    #[prop(default)]
    pub pending: Prop<Option<PendingText>>,
    /// A folded prompt: its blocks follow each other as lines, without
    /// margins and without the frames of its code (React's
    /// `data-user-message-collapsed`).
    #[prop(default)]
    pub folded: Prop<bool>,
    /// A folded prompt longer than its two lines: they end with "…".
    #[prop(default)]
    pub clamped: Prop<bool>,
    pub growing_block: Prop<Option<u32>>,
    #[prop(default)]
    pub growing_height: Prop<f32>,
    #[prop(default)]
    pub growing_feather: Prop<f32>,
    /// Draws a chip in place of its link.
    pub render_link_chip: Prop<Option<Renderer<PartLinkChip>>>,
    /// Draws an image. Without it an image is its alt text.
    pub render_image: Prop<Option<Renderer<InContext<Image, TextViewImageContext>>>>,
    /// The title above an alert's text, given its kind (`note`, `tip`, ...).
    pub render_alert_title: Prop<Option<Renderer<SharedString>>>,
    /// The arrow before a disclosure's summary, given whether it is open.
    pub render_summary_marker: Prop<Option<Renderer<bool>>>,
    /// Draws a settled reply's paragraph of several images from its Markdown.
    pub render_image_row: Prop<Option<Renderer<PartUiBlock>>>,
}

/// The chat's Markdown typography, as `packages/ui`'s `.markdown-content`
/// computes it: 14 pt text in 23 pt lines, blocks 10.4 pt apart (its
/// `--markdown-paragraph-spacing`, 0.65rem), headings in the foreground at
/// weight 600 (h1 20/26, h2 18/23.4, h3 16/20.8, h4 to h6 14/18.2), strong text at 700 (900 in
/// headings and table headers, a quote's in the quote's color), inline code 12 pt on a chip padded 5.6 by 1.6 with
/// a 6 pt radius, a numbered list's content 28 pt in and a bulleted list's
/// 20 pt, items 4 pt apart, a quote's text 12.8 pt past its 2 pt rule,
/// table cells 14/23 padded 10 by 16. A code block is a 16 pt card with a
/// 32 pt header (its language in 13/17.33 mono, its actions 24 pt ghost
/// buttons with a 5 pt radius, 6 pt from the end), its lines numbered in a
/// 44 pt column (each number 13 pt before its end), code 12/23 padded 12 by
/// 10. The phone's code is 14 pt, its code and table lines the prose's.
/// Off the phone a 10 pt scrollbar has its room at the code's end. The
/// text's own color is `PartText`'s, by variant.
/// Colors are passed as closures: bound, they win over the text view's own
/// bound colors (a link's primary, a quote's 80% foreground) and follow
/// the theme. The margins that depend on a block's place are classes
/// ([`chat_classes`]).
/// Reasoning uses `--text-meta` and the same rounded 1.625em line height.
fn prose_size(variant: &str, phone: bool) -> f32 {
    match (variant, phone) {
        ("reasoning", false) => 12.5,
        ("assistant" | "user", true) => 16.0,
        _ => 14.0,
    }
}

/// Code takes React's `--text-code`, which grows on the phone. Inline code's
/// line is the prose's, as in React, where the shorter span sits inside it.
fn code_size(phone: bool) -> f32 {
    if phone { 14.0 } else { 12.0 }
}

/// The size whose line the lines of code blocks take: on the phone they
/// inherit the prose's, as in React.
fn block_line_size(prose_size: f32, phone: bool) -> f32 {
    if phone { prose_size } else { 14.0 }
}

/// React's `round(1.625em, 1px)` of a text of `size` at an interface `scale`.
fn snapped_line(size: f32, scale: f32) -> f32 {
    (size * scale * 1.625).round()
}

/// `size` points at the default interface size, as React's `rem`.
pub(super) fn rem(size: f32) -> impl Fn() -> Points + Copy + 'static {
    move || px(size * interface_scale())
}

fn chat_text(size: f32) -> impl Fn() -> Points + Copy + 'static {
    move || px(size * interface_scale() * chat_text_scale())
}

fn line_of(size: f32) -> impl Fn() -> Points + Copy + 'static {
    move || px(snapped_line(size, interface_scale() * chat_text_scale()))
}

const BULLET_INDENT: f32 = 20.0;
/// A browser's checkbox, which does not grow with the interface.
const TASK_BOX: f32 = 13.0;

/// The width of a space, which a browser leaves after a list number.
const SPACE_EM: f32 = 0.26;

/// Where a task's first line starts, from its item's `indent`: after the box,
/// React's 0.35em margin and a space.
fn task_text(prose_size: f32, indent: impl Fn() -> Points + Copy + 'static) -> impl Fn() -> Points + Copy + 'static {
    move || px(TASK_BOX + chat_text((0.35 + SPACE_EM) * prose_size)().0 - indent().0)
}

/// The points per em of a formula in the text of `part`: KaTeX's stylesheet
/// sets formulas 1.21 times the size of the text around them.
fn formula_size(part: TextViewPart, prose_size: f32) -> f32 {
    let text = match part {
        TextViewPart::Heading1 => 20.0,
        TextViewPart::Heading2 => 18.0,
        TextViewPart::Heading3 => 16.0,
        TextViewPart::Heading4 | TextViewPart::Heading5 | TextViewPart::Heading6 | TextViewPart::TableCell => 14.0,
        _ => prose_size * chat_text_scale(),
    };
    text * 1.21
}

fn chat_parts(prose_size: f32, code_size: f32, phone: bool, reasoning: bool, plain_code_links: bool, folded: impl Fn() -> bool + Copy + 'static) -> TextViewParts {
    let unfolded = move |size: f32| move || if folded() { px(0.0) } else { rem(size)() };
    let (prose_line, block_line) = (line_of(prose_size), line_of(block_line_size(prose_size, phone)));
    let hairline = move || px(if folded() { 0.0 } else { 1.0 });
    let ink = |normal| token(if reasoning { "surface-muted-foreground" } else { normal });
    let heading = ink("foreground");
    let bold = ink("markdown-bold");
    let nested_strong = if reasoning { FontWeight::SEMIBOLD } else { FontWeight::BLACK };
    let border = token("border");
    let (table_frame, table_line) = (move || border().opacity(0.8), move || border().opacity(0.6));
    let code_bg = token("surface-elevated");
    let inline = token("markdown-inline-code");
    let chip = token("markdown-inline-code-chip");
    let link = ink("markdown-link");
    let code_link = ink("markdown-inline-code");
    let quote = ink("markdown-blockquote");
    let quote_border = token("markdown-blockquote-border");
    let cell = ink("markdown-table-cell");
    let line_number = token("markdown-code-line-number");
    // Reasoning removes the bottom margin, but the next block still has its top margin.
    let parts = TextViewParts::new()
        .part(TextViewPart::Root, move |s| s.gap(unfolded(BLOCK_GAP)).text_size(chat_text(prose_size)).line_height(prose_line).font_family(sans_font))
        .part(TextViewPart::Paragraph, move |s| s.text_size(chat_text(prose_size)).line_height(prose_line))
        // React's headings keep the font's own spacing; the text view
        // tightens them by 0.012 em.
        .part(TextViewPart::Heading, |s| s.letter_spacing(px(0.0)))
        .part(TextViewPart::Heading1, move |s| s.text_size(rem(20.0)).line_height(rem(26.0)).font_weight(FontWeight::SEMIBOLD).text_color(heading))
        .part(TextViewPart::Heading2, move |s| s.text_size(rem(18.0)).line_height(rem(23.4)).font_weight(FontWeight::SEMIBOLD).text_color(heading))
        .part(TextViewPart::Heading3, move |s| s.text_size(rem(16.0)).line_height(rem(20.8)).font_weight(FontWeight::SEMIBOLD).text_color(heading))
        .part(TextViewPart::Heading4, move |s| s.text_size(rem(14.0)).line_height(rem(18.2)).font_weight(FontWeight::SEMIBOLD).text_color(heading))
        .part(TextViewPart::Heading5, move |s| s.text_size(rem(14.0)).line_height(rem(18.2)).font_weight(FontWeight::SEMIBOLD).text_color(heading))
        .part(TextViewPart::Heading6, move |s| s.text_size(rem(14.0)).line_height(rem(18.2)).font_weight(FontWeight::SEMIBOLD).text_color(heading))
        .part(TextViewPart::Strong, move |s| s.font_weight(if reasoning { FontWeight::NORMAL } else { FontWeight::BOLD }).text_color(bold))
        .part(TextViewPart::BlockquoteStrong, move |s| s.text_color(quote))
        // `bolder` inside React's semibold text; reasoning's inherits it.
        .part(TextViewPart::HeadingStrong, move |s| s.font_weight(nested_strong))
        .part(TextViewPart::TableHeaderStrong, move |s| s.font_weight(nested_strong))
        .part(TextViewPart::List, |s| s.gap(rem(4.0)))
        .part(TextViewPart::LooseList, |s| s.gap(rem(BLOCK_GAP)))
        .part(TextViewPart::LooseListItemContent, |s| s.gap(rem(BLOCK_GAP)))
        // React's list indents: 2em for numbers, 1.25rem for bullets.
        .part(TextViewPart::OrderedListItem, move |s| s.ps(chat_text(prose_size * 2.0)))
        .part(TextViewPart::UnorderedListItem, |s| s.ps(rem(BULLET_INDENT)))
        // A task's box lies in the indent, and only its first line starts after it. Its size is a
        // closure because a fixed one loses to the marker's own padding below.
        .part(TextViewPart::TaskMarker, move |s| s.absolute().inset_start(px(0.0)).mt(move || px((prose_line().0 - TASK_BOX) / 2.0)).w(|| px(TASK_BOX)).h(|| px(TASK_BOX)).pe(|| px(0.0)).rounded(px(2.0)))
        .part(TextViewPart::UnorderedTaskText, move |s| s.text_indent(task_text(prose_size, rem(BULLET_INDENT))))
        .part(TextViewPart::OrderedTaskText, move |s| s.ms(task_text(prose_size, chat_text(prose_size * 2.0))))
        .part(TextViewPart::ListMarker, move |s| s.pe(chat_text(SPACE_EM * prose_size)))
        .part(TextViewPart::CodeBlock, move |s| s.rounded(rem(16.0)).border_t(hairline).border_b(hairline).border_l(hairline).border_r(hairline).border_color(border).bg(move || if folded() { AdaptiveColor::TRANSPARENT } else { code_bg() }))
        .part(TextViewPart::CodeBlockHeader, |s| s.h(rem(32.0)).pl(rem(12.0)).pr(rem(6.0)))
        .part(TextViewPart::CodeBlockAction, move |s| {
            let size = if phone { 36.0 } else { 24.0 };
            s.min_w(rem(size)).h(rem(size)).px(px(0.0)).rounded(rem(5.0))
        })
        .part(TextViewPart::CodeBlockLanguage, move |s| {
            // 1 pt above the header's middle, where React's label line sits.
            s.font_family(mono_font).text_size(rem(13.0)).line_height(rem(13.0 * 4.0 / 3.0)).mb(rem(2.0)).text_color(heading)
        })
        .part(TextViewPart::CodeBlockCode, move |s| {
            let end = if phone { 12.0 } else { 22.0 };
            s.text_size(chat_text(code_size)).line_height(block_line).pl(unfolded(12.0)).pr(unfolded(end)).py(unfolded(10.0))
        })
        .part(TextViewPart::CodeBlockLineNumbers, |s| s.w(rem(44.0)))
        .part(TextViewPart::CodeBlockLineNumber, move |s| {
            s.text_size(chat_text(code_size)).line_height(block_line).pr(rem(13.0)).mt(rem(10.0)).text_color(line_number)
        })
        // React's code is a box of its own, which a link's underline skips.
        .part(TextViewPart::Code, move |s| {
            s.no_underline().text_color(inline).bg(chip).rounded(rem(6.0)).text_size(chat_text(code_size)).px(rem(5.6)).py(rem(1.6))
        })
        .part(TextViewPart::CodeLink, move |s| {
            if plain_code_links {
                return s
                    .text_color(inline)
                    .text_decoration_color(|| AdaptiveColor::TRANSPARENT)
                    .bg(chip)
                    .rounded(rem(6.0))
                    .text_size(chat_text(code_size))
                    .px(rem(5.6))
                    .py(rem(1.6));
            }
            s.font_family(mono_font).text_size(chat_text(code_size)).text_color(code_link).text_decoration_color(code_link).underline_offset(rem(2.0))
        })
        .part(TextViewPart::RangeHighlight, |s| s.bg(token("interactive-selection")))
        .part(TextViewPart::RangeHighlightCurrent, |s| s.bg(|| painted_twice(token("interactive-selection")())))
        .part(TextViewPart::Link, move |s| s.text_color(link).no_underline())
        .part(TextViewPart::AppLink, move |s| s.underline().text_decoration_color(link).underline_offset(rem(2.0)))
        .part(TextViewPart::Blockquote, move |s| s.gap(unfolded(BLOCK_GAP)).text_color(quote).border_color(quote_border).ps(rem(12.8)))
        .part(TextViewPart::Alert, move |s| s.text_color(if reasoning { quote } else { heading }))
        .part(TextViewPart::AlertNote, |s| s.border_color(token("status-info")))
        .part(TextViewPart::AlertTip, |s| s.border_color(token("status-success")))
        .part(TextViewPart::AlertImportant, |s| s.border_color(token("status-info")))
        .part(TextViewPart::AlertWarning, |s| s.border_color(token("status-warning")))
        .part(TextViewPart::AlertCaution, |s| s.border_color(token("status-error")))
        .part(TextViewPart::Details, move |s| s.gap(unfolded(BLOCK_GAP)))
        .part(TextViewPart::Summary, move |s| s.gap(rem(6.0)).py(rem(6.0)).font_weight(FontWeight::MEDIUM))
        // React's own text color of a reply: a paragraph's, a quote's or an alert's covers it.
        .part(TextViewPart::OuterSummary, move |s| s.text_color(move || heading().opacity(0.9)))
        // The grid clips its header row and cells to its 8 pt corners, as
        // React's table frame does (`overflow: hidden` on a rounded box).
        .part(TextViewPart::TableGrid, move |s| s.rounded(rem(8.0)).overflow_hidden().border_color(table_frame).bg(code_bg))
        .part(TextViewPart::TableHead, |s| s.bg(|| AdaptiveColor::TRANSPARENT))
        .part(TextViewPart::TableHeaderCell, move |s| {
            s.text_size(rem(14.0)).line_height(prose_line).font_weight(FontWeight::SEMIBOLD).text_color(heading).px(rem(16.0)).py(rem(10.0))
        })
        .part(TextViewPart::TableCell, move |s| {
            s.text_size(rem(14.0)).line_height(prose_line).text_color(cell).border_color(table_line).px(rem(16.0)).py(rem(10.0))
        });
    if !reasoning {
        return parts;
    }
    parts
        .part(TextViewPart::Emphasis, move |s| s.text_color(bold))
        .part(TextViewPart::Strikethrough, move |s| s.text_color(bold))
}

/// The theme's sans font list, as React's `.markdown-content` takes
/// `--font-sans`: its generic `sans-serif` is where a character the first
/// font lacks comes from (NSH's GTK host follows Chromium there).
fn sans_font() -> SharedString {
    theme().font_sans.clone().unwrap_or_else(|| SharedString::from("sans-serif"))
}

/// The theme's monospaced font, as the text view's code takes it.
fn mono_font() -> SharedString {
    theme().font_mono.clone().unwrap_or_else(|| SharedString::from("monospace"))
}

/// The margins of `.markdown-content` that depend on a block's place, as
/// classes (a typed part style has no `first:`). A heading's 1.25rem above
/// collapses with the block before's 0.65rem: 20 pt in all, 9.6 past the
/// blocks' gap; none first. A code block keeps its 0.65rem margin first too
/// (the first-block reset does not reach it in the React chat). A quote that
/// starts or ends the reply keeps its margin too, which collapses with the
/// reply's own 0.25rem: 0.4rem more. A table and
/// its toolbar take its content's width (`w-fit`), the toolbar's buttons
/// at the table's end, up to the column's width, past which it scrolls.
fn chat_classes(phone: bool, folded: bool, clamped: bool, (starts, ends): (bool, bool)) -> TextViewClasses {
    if folded {
        let lines = clamped.then(|| "line-clamp-1 first:line-clamp-2".into());
        return TextViewClasses { table: Some("w-fit max-w-full".into()), paragraph: lines.clone(), heading: lines, ..TextViewClasses::default() };
    }
    TextViewClasses {
        heading: Some("mt-[0.6rem] first:mt-0".into()),
        root: match (starts, ends) {
            (true, true) => Some("py-[0.4rem]".into()),
            (true, false) => Some("pt-[0.4rem]".into()),
            (false, true) => Some("pb-[0.4rem]".into()),
            (false, false) => None,
        },
        code_block: Some("first:mt-[0.65rem]".into()),
        code_block_header: Some("border-b border-border/70".into()),
        list_marker: Some("text-current tabular-nums".into()),
        task_marker: Some("border-foreground/19 bg-foreground/[0.04] dark:bg-foreground/15".into()),
        task_marker_checked: Some("bg-foreground/10 dark:bg-foreground/45".into()),
        task_checkmark: Some("border-black/75".into()),
        table: Some(if phone { "mt-[0.5px] w-fit max-w-full".into() } else { "w-fit max-w-full".into() }),
        ..TextViewClasses::default()
    }
}

/// Whether `text`'s first and last blocks are quotes.
fn quoted_ends(text: &str) -> (bool, bool) {
    let quoted = |line: &str| line.trim_start_matches(' ').starts_with('>') && !line.starts_with("    ");
    let filled = |line: &&str| !line.trim().is_empty();
    let last = text.trim_end().lines().rev().take_while(filled).last();
    (text.lines().find(filled).is_some_and(quoted), last.is_some_and(quoted))
}

/// Remix's `text-wrap`, as the React chat's code block header draws it.
const TEXT_WRAP: &str = r#"<path d="M15 18H16.5C17.8807 18 19 16.8807 19 15.5C19 14.1193 17.8807 13 16.5 13H3V11H16.5C18.9853 11 21 13.0147 21 15.5C21 17.9853 18.9853 20 16.5 20H15V22L11 19L15 16V18ZM3 4H21V6H3V4ZM9 18V20H3V18H9Z" fill="currentColor"/>"#;

fn wrap_button(phone: bool, wrap: impl Fn() -> bool + Copy + 'static) -> impl IntoElement {
    let size = if phone { 36.0 } else { 24.0 };
    view()
        .w(rem(size))
        .h(rem(size))
        .items_center()
        .justify_center()
        .child(table_icon(TEXT_WRAP, move || if wrap() { token("interactive-selection-foreground")() } else { token("foreground")() }))
}

/// The events of a [`PartText`].
#[derive(Debug, Clone, PartialEq, Event)]
pub enum PartTextEvent {
    /// The selection in the part changed: the selected text, empty once
    /// nothing is selected, and the box around it in the window (an
    /// `Overlay`'s coordinates), all zero when the platform does not say.
    #[args(text, left, top, width, height)]
    SelectionChange(SharedString, f32, f32, f32, f32),
    /// A code block's wrap toggle was pressed: the setting it asks for.
    #[args(wrap)]
    CodeWrapChange(bool),
    /// A table's cell wrap toggle was pressed: the setting it asks for.
    #[args(wrap)]
    TableCellWrapChange(bool),
    /// The reader changed a table's presentation for this part.
    #[args(key, expanded)]
    TableExpansionChange(SharedString, bool),
    /// Where the search's current match is laid out in the part: the top of
    /// its line from the part's top, and the line's height.
    #[args(top, height)]
    SearchMatchLayout(f32, f32),
    /// Where the ranges of `highlights` are in the part.
    #[args(rects)]
    HighlightsLayout(Vec<TextViewHighlightRect>),
    #[args(index, width, height)]
    LastBlockLayout(u32, f32, f32),
    /// Inline code listed in `pressableCodes` was pressed: its code and the
    /// modifier keys held.
    #[args(event)]
    CodePress(TextViewCodePressEvent),
    /// A link was pressed: its URL and the modifier keys held. The app
    /// decides what opens.
    #[args(event)]
    LinkPress(TextViewLinkPressEvent),
    /// A link listed in `fileLinks` was pressed.
    #[args(event)]
    FileLinkPress(PartLinkPress),
}

/// A text or reasoning part's Markdown, live while it streams: each delta
/// re-reads only the block being written.
#[component]
pub fn PartText(props: PartTextProps, cx: Scope<PartTextEvent>) -> impl IntoElement {
    let phone = props.phone.get_untracked();
    let kind = props.variant.get_untracked();
    let prose = prose_size(&kind, phone);
    provide_context(chat_parts(prose, code_size(phone), phone, kind.as_ref() == "reasoning", props.plain_pressable_codes.get_untracked(), move || props.folded.get()));
    if kind.as_ref() == "assistant" {
        provide_context(TextViewGrowth::new(
            move || {
                Some(TextViewBlockWindow {
                    index: props.growing_block.get()? as usize,
                    height: props.growing_height.get(),
                    feather: props.growing_feather.get(),
                })
            },
            move |index, size| cx.emit(PartTextEvent::LastBlockLayout(index as u32, size.width.0, size.height.0)),
        ));
    }
    let has_link = |links: Prop<Vec<SharedString>>| move |href: &str| links.with(|links| links.iter().any(|link| link.as_ref() == href));
    let is_session = has_link(props.session_links);
    let is_reference = has_link(props.reference_links);
    // Text read with a plugin is read from its start on each change, so only
    // prompts, which do not stream, have one.
    if kind.as_ref() == "user" {
        provide_context(MarkdownPlugins::new().with(LinkChips(move |href: &str| is_session(href) || is_reference(href))));
    }
    provide_context(TextViewFormulaSizes::new(move |part| formula_size(part, prose) * interface_scale()));
    let link_keys = ImageKeys::default();
    provide_context(TextViewLinkLooks::new(move |link: &TextViewLink| {
        part_links::look(link, &link_keys, props.file_links, props.render_link_icon, props.render_install_link, move |press| cx.emit(PartTextEvent::FileLinkPress(press)))
    }));
    let user = kind.as_ref() == "user";
    let signals = computed(move || part_signals(&props.part_id.get()));
    let variant = move || props.variant.get();
    let muted = token("surface-muted-foreground");
    // The view streams while the part is live, and its code blocks are lexed
    // on as they grow (the view tells the highlighter); when it stops, or
    // the part goes, the instances that lexed them on are freed.
    let streaming = signal(untracked(|| signals.get().is_some_and(|s| s.live.get())));
    // The cleanup reads a plain cell: it runs after the component's own signals
    // are disposed, so reading `streaming` there failed on every unmount.
    let streaming_at_cleanup = Rc::new(Cell::new(untracked(|| streaming.get())));
    let tracked = Rc::clone(&streaming_at_cleanup);
    effect(move || {
        let live = signals.get().is_some_and(|s| s.live.get());
        if untracked(|| streaming.get()) && !live {
            highlight::release_streams();
        }
        streaming.set(live);
        tracked.set(live);
    });
    cleanup(move || {
        if streaming_at_cleanup.get() {
            highlight::release_streams();
        }
    });
    // While an assistant part streams, the view takes the text up to its
    // last committed point (`stream_commit`), not a half-written construct.
    // The fences TSX draws are found here (`ui_blocks`).
    let drawn = move || Drawn {
        ui_blocks: props.render_ui_block.with(Option::is_some),
        diffs: props.render_diff.with(Option::is_some),
        mermaid: props.render_mermaid.with(Option::is_some),
    };
    let reveal = signal(None::<SharedString>);
    let timer = Rc::new(RefCell::new(None::<nsh_core::element::Spawned<()>>));
    let pending_timer = Rc::clone(&timer);
    let last_reveal = Rc::new(Cell::new(None::<nsh_core::time::Instant>));
    let mut_identity = RefCell::new(None::<SharedString>);
    effect(move || {
        let id = props.part_id.get();
        let changed_identity = mut_identity.borrow().as_ref() != Some(&id);
        if changed_identity {
            *mut_identity.borrow_mut() = Some(id);
            last_reveal.set(None);
        }
        if let Some(task) = pending_timer.borrow_mut().take() { task.cancel(); }
        let Some(signals) = signals.get() else { reveal.set(None); return; };
        let text = signals.text.get();
        let live = signals.live.get() && matches!(variant().as_ref(), "assistant" | "reasoning");
        if !live || changed_identity {
            let visible = if live { SharedString::from(text[..committed_len(&text)].to_owned()) } else { text };
            last_reveal.set((live && !super::stream_commit::is_invisible_text(&visible)).then(nsh_core::time::Instant::now));
            reveal.set(Some(visible));
            return;
        }
        let remaining = last_reveal.get().map_or(std::time::Duration::ZERO, |last| {
            std::time::Duration::from_millis(400).saturating_sub(last.elapsed())
        });
        let last = Rc::clone(&last_reveal);
        let emit = move || {
            let prefix = &text[..committed_len(&text)];
            if super::stream_commit::is_invisible_text(prefix) { return; }
            let shown = reveal.get_untracked();
            if shown.is_none_or(|shown| prefix != shown.as_ref() && prefix.encode_utf16().count() >= shown.encode_utf16().count()) {
                last.set(Some(nsh_core::time::Instant::now()));
                reveal.set(Some(SharedString::from(prefix.to_owned())));
            }
        };
        if remaining.is_zero() { emit(); }
        else { *pending_timer.borrow_mut() = Some(set_timeout(remaining, emit)); }
    });
    cleanup(move || {
        if let Some(task) = timer.borrow_mut().take() { task.cancel(); }
    });
    let shown = computed(move || {
        if let Some(pending) = props.pending.get() {
            let names = PromptNames { agent: None, skills: props.skill_names.get(), files: pending.files };
            return Some(prompt_markdown(&pending.text, &names, is_session));
        }
        let signals = signals.get()?;
        let live = signals.live.get();
        let text = if live && matches!(variant().as_ref(), "assistant" | "reasoning") {
            reveal.get().unwrap_or_default()
        } else {
            signals.text.get()
        };
        if user {
            signals.revision.get();
            let names = PromptNames { skills: props.skill_names.get(), ..prompt_names(&props.part_id.get()).unwrap_or_default() };
            return Some(prompt_markdown(&text, &names, is_session));
        }
        Some(reply_markdown(&text, live, drawn(), props.render_image_row.with(Option::is_some)))
    });
    let wrap = move || props.code_wrap.get();
    let image_keys = ImageKeys::default();
    let row_keys = image_keys.clone();
    let hook_keys = image_keys.clone();
    let marker_keys = image_keys.clone();
    let reasoning = kind.as_ref() == "reasoning";
    // Reasoning gives its paragraphs no margin below.
    let quoted = computed(move || {
        let (starts, ends) = shown.with(|shown| shown.as_ref().map_or((false, false), |text| quoted_ends(text)));
        (starts, ends && !reasoning)
    });
    text_view()
        .classes(move || chat_classes(phone, props.folded.get(), props.clamped.get(), quoted.get()))
        .markdown(move || shown.get())
        .extensions(move || {
            let mut extensions = drawn().extensions();
            if props.render_image_row.with(Option::is_some) {
                extensions.push(MarkdownExtension::language(image_rows::LANGUAGE, image_rows::LANGUAGE));
            }
            extensions
        })
        .render_custom(move |node: &CustomNode| {
            link_chips::render_chip(node, props.render_link_chip.get())
                .or_else(|| image_rows::render_row(node, &row_keys, props.render_image_row.get()))
                .unwrap_or_else(|| {
                    let renderers = FenceRenderers { ui_block: props.render_ui_block.get(), diff: props.render_diff.get(), mermaid: props.render_mermaid.get() };
                    ui_blocks::render_fence(node, renderers, BLOCK_GAP)
                })
        })
        .render_image(move |image: &InContext<Image, TextViewImageContext>| match props.render_image.get() {
            Some(render) => render.render(image_keys.take(&format!("image:{}", image.0.src)), image.clone()).into_element(),
            None => text(image.0.alt.clone()).into_element(),
        })
        .render_alert_title(move |kind: &SharedString| match props.render_alert_title.get() {
            Some(render) => render.render(hook_keys.take(&format!("alert:{kind}")), kind.clone()).into_element(),
            None => view().into_element(),
        })
        .render_summary_marker(move |open: &bool| match props.render_summary_marker.get() {
            Some(render) => render.render(marker_keys.take(&format!("marker:{open}")), *open).into_element(),
            None => view().into_element(),
        })
        .code_block_header(move || !props.folded.get())
        .code_block_line_numbers(move || !props.folded.get())
        .code_block_wrap(wrap)
        .code_block_actions(move || {
            vec![
                TextViewCodeAction::new("wrap").with_label(if wrap() { "Disable line wrap" } else { "Enable line wrap" }),
                TextViewCodeAction::new("copy")
                    .with_label(props.code_copy_label.get())
                    .with_confirmed_label(props.code_copied_label.get()),
            ]
        })
        .render_code_block_action(move |action: &TextViewCodeAction| if action.id.as_ref() == "wrap" { wrap_button(phone, wrap).into_element() } else { view().into_element() })
        .render_code_block_before_actions(move |slot: &TextViewCodeBlockSlot| {
            match props.render_code_block_before_actions.get() {
                Some(render) => render.render(format!("before:{}", slot.key), slot.clone()).into_element(),
                None => view().into_element(),
            }
        })
        .render_code_block_below(move |slot: &TextViewCodeBlockSlot| {
            match props.render_code_block_below.get() {
                Some(render) => render.render(format!("below:{}", slot.key), slot.clone()).into_element(),
                None => view().into_element(),
            }
        })
        .code_block_slot_languages(move || props.code_block_slot_languages.get())
        .on_code_block_action(move |event: &TextViewCodeActionEvent| {
            if event.id.as_ref() == "wrap" {
                cx.emit(PartTextEvent::CodeWrapChange(!props.code_wrap.get_untracked()));
            }
        })
        .pressable_codes(move || props.pressable_codes.get())
        .on_code_press(move |event: &TextViewCodePressEvent| cx.emit(PartTextEvent::CodePress(event.clone())))
        .on_link_press(move |event: &TextViewLinkPressEvent| cx.emit(PartTextEvent::LinkPress(event.clone())))
        .table_cell_wrap(move || props.table_cell_wrap.get())
        .table_expand(move || props.table_expand.get())
        .table_expand_width(move || props.table_expand_width.get())
        .expanded_table_keys(move || props.expanded_table_keys.get())
        .on_table_expansion_change(move |event: &nsh_base::text_view::TextViewEvent| {
            if let nsh_base::text_view::TextViewEvent::TableExpansionChange(key, expanded) = event {
                cx.emit(PartTextEvent::TableExpansionChange(key.clone(), *expanded));
            }
        })
        .table_expand_label(move || props.table_expand_label.get())
        .table_fit_label(move || props.table_fit_label.get())
        .table_word_floor(true)
        .table_heading_scale(prose / 14.0)
        .unbroken_code(32u32)
        .defer_table_actions_while_streaming(true)
        .render_table_expand(move |expanded: &bool| table_expand(phone, *expanded))
        .render_table_actions(move |table: &MarkdownTable| {
            table_actions(
                table.clone(),
                phone,
                move || props.table_cell_wrap.get(),
                move |wrap| cx.emit(PartTextEvent::TableCellWrapChange(wrap)),
            )
        })
        .search(move || {
            let terms = props.search_terms.get();
            (!terms.is_empty()).then(|| TextViewSearch::new(terms, props.search_current.get()))
        })
        .on_search_match_layout(move |found: &TextViewSearchMatch| cx.emit(PartTextEvent::SearchMatchLayout(found.top, found.height)))
        .highlights(move || props.highlights.get())
        .on_highlights_layout(move |rects: &Vec<TextViewHighlightRect>| cx.emit(PartTextEvent::HighlightsLayout(rects.clone())))
        .options(move || part_options(streaming.get()))
        .selectable(true)
        .on_selection_change(move |event: &TextViewSelectionEvent| {
            if !event.dragging {
                let (left, top, width, height) = event
                    .page_bounds
                    .map(|b| (b.origin.x.0, b.origin.y.0, b.size.width.0, b.size.height.0))
                    .unwrap_or_default();
                cx.emit(PartTextEvent::SelectionChange(event.text.clone(), left, top, width, height));
            }
        })
        .text_color(move || match variant().as_ref() {
            "reasoning" => muted(),
            _ => token("markdown-prose")(),
        })
        .line_height(move || if !phone && variant().as_ref() == "user" { rem(24.0)() } else { line_of(prose)() })
}

/// How a part's Markdown is read: HTML tags show as text, as React shows them,
/// except a disclosure's.
pub fn part_options(streaming: bool) -> MarkdownOptions {
    MarkdownOptions { streaming, html: false, disclosures: true, ..Default::default() }
}

/// How many matches of `terms` the assistant's or user's text part
/// `part_id` shows, as [`PartText`] counts them, drawn or not.
pub(super) fn count_matches(part_id: &str, terms: Vec<SharedString>, skills: Vec<SharedString>) -> u32 {
    let Some(part) = part(part_id) else { return 0 };
    let drawn = Drawn { ui_blocks: false, diffs: true, mermaid: true };
    if let Some(names) = prompt_names(part_id) {
        let prepared = prompt_text::prepare(&part.text, &PromptNames { skills, ..names }, |_| false);
        return TextViewSearch::new(terms, None).matches(&Parser::new().plugin(LinkChips(|_: &str| false)).extensions(drawn.extensions()).markdown(&prepared));
    }
    let shown = if part.live { &part.text[..committed_len(&part.text)] } else { part.text.as_str() };
    TextViewSearch::new(terms, None).matches(&Parser::new().options(part_options(part.live)).extensions(drawn.extensions()).markdown(shown))
}

/// The text the assistant's part `part_id` shows, as [`PartText`]'s
/// `highlights` count in it.
pub(super) fn part_shown_text(part_id: &str) -> PartShownText {
    let Some(part) = part(part_id) else { return PartShownText::default() };
    let drawn = Drawn { ui_blocks: true, diffs: true, mermaid: true };
    let shown = if part.live { &part.text[..committed_len(&part.text)] } else { part.text.as_str() };
    let shown = SharedString::from(shown.to_owned());
    let mut extensions = drawn.extensions();
    extensions.push(MarkdownExtension::language(image_rows::LANGUAGE, image_rows::LANGUAGE));
    let shown = reply_markdown(&shown, part.live, drawn, true);
    shown_text(&Parser::new().options(part_options(part.live)).extensions(extensions).markdown(&shown))
}

/// The code in a settled part's text, each once, in reading order, outside
/// links and code blocks: what TSX checks for file names before it makes
/// some of it pressable (the text view's `inlineCodes`, read from the
/// store so TSX never holds the text). None while the part streams.
pub(super) fn inline_codes(part_id: &str) -> Vec<String> {
    let Some(part) = part(part_id) else { return Vec::new() };
    if part.live {
        return Vec::new();
    }
    let mut out = Vec::new();
    each_text(&part.text, &mut |content| inline_code_texts(content, &mut out));
    out
}

/// The links in a settled part's text, each once, in reading order: what TSX
/// checks for files (`fileLinks`). None while the part streams.
pub(super) fn links(part_id: &str) -> Vec<PartLink> {
    let Some(part) = part(part_id).filter(|part| !part.live) else { return Vec::new() };
    let mut out = Vec::new();
    each_text(&part.text, &mut |content| part_links::collect(content, &mut out));
    out
}

/// Calls `read` with each run of text in the Markdown `text`, its notes last.
fn each_text(text: &str, read: &mut dyn FnMut(&[Inline])) {
    let document = Parser::new().options(part_options(false)).markdown(text);
    let notes = document.footnotes.iter().flat_map(|note| note.children.iter());
    for block in document.blocks.iter().chain(notes) {
        block_texts(block, read);
    }
}

fn block_texts(block: &nsh_base::text_view::Block, read: &mut dyn FnMut(&[Inline])) {
    use nsh_base::text_view::Block;
    match block {
        Block::Paragraph { content, .. } | Block::Heading { content, .. } => read(content),
        Block::Blockquote { children, .. } => children.iter().for_each(|b| block_texts(b, read)),
        Block::List { items, .. } => items.iter().flat_map(|item| item.children.iter()).for_each(|b| block_texts(b, read)),
        Block::Table(table) => table.head.iter().chain(table.rows.iter().flatten()).for_each(|cell| {
            read(&cell.content);
            cell.children.iter().for_each(|b| block_texts(b, read));
        }),
        Block::Details { summary, children, .. } => {
            read(summary);
            children.iter().for_each(|b| block_texts(b, read));
        }
        Block::Custom(node) => {
            read(&node.content);
            node.children.iter().for_each(|b| block_texts(b, read));
        }
        _ => {}
    }
}

fn inline_code_texts(inlines: &[Inline], out: &mut Vec<String>) {
    for inline in inlines {
        match inline {
            Inline::Code { code } => {
                if !code.is_empty() && !out.contains(code) {
                    out.push(code.clone());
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
            | Inline::Small { content } => inline_code_texts(content, out),
            Inline::Custom(node) => inline_code_texts(&node.content, out),
            _ => {}
        }
    }
}

/// Remix's `file-copy`, `download`, `check` and `expand-horizontal`, as the React chat's table
/// toolbar draws them.
const FILE_COPY: &str = r#"<path d="M6.9998 6V3C6.9998 2.44772 7.44752 2 7.9998 2H19.9998C20.5521 2 20.9998 2.44772 20.9998 3V17C20.9998 17.5523 20.5521 18 19.9998 18H16.9998V20.9991C16.9998 21.5519 16.5499 22 15.993 22H4.00666C3.45059 22 3 21.5554 3 20.9991L3.0026 7.00087C3.0027 6.44811 3.45264 6 4.00942 6H6.9998ZM5.00242 8L5.00019 20H14.9998V8H5.00242ZM8.9998 6H16.9998V16H18.9998V4H8.9998V6Z" fill="currentColor"/>"#;
const DOWNLOAD: &str = r#"<path d="M3 19H21V21H3V19ZM13 13.1716L19.0711 7.1005L20.4853 8.51472L12 17L3.51472 8.51472L4.92893 7.1005L11 13.1716V2H13V13.1716Z" fill="currentColor"/>"#;
const CHECK: &str = r#"<path d="M9.9997 15.1709L19.1921 5.97852L20.6063 7.39273L9.9997 17.9993L3.63574 11.6354L5.04996 10.2212L9.9997 15.1709Z" fill="currentColor"/>"#;
const EXPAND: &str = r#"<path d="M0.5 12L5.44975 7.05029L6.86396 8.46451L4.32843 11H10V13H4.32843L6.86148 15.5331L5.44727 16.9473L0.5 12ZM14 13H19.6708L17.1358 15.535L18.55 16.9493L23.5 11.9996L18.5503 7.0498L17.136 8.46402L19.6721 11H14V13Z" fill="currentColor"/>"#;

/// The popup and item classes of the app's dropdown menus
/// (`src/ui/dropdown-menu`), opened below the trigger and lined up with its
/// end, as the React table's `DropdownMenuContent align="end"`.
const MENU_POPUP_CLASS: &str = "min-w-[8rem] rounded-xl p-1 bg-dropdown-popup-bg text-surface-elevated-foreground antialiased backdrop-blur-[22px] dark:backdrop-blur-[26px] shadow-[inset_0_1px_0_0_rgba(255,255,255,0.7),0_0_0_0.5px_rgba(0,0,0,0.14),0_1px_2px_-0.5px_rgba(0,0,0,0.08),0_4px_10px_-2px_rgba(0,0,0,0.11),0_14px_28px_-6px_rgba(0,0,0,0.12)] dark:shadow-[inset_0_1px_0_0_rgba(255,255,255,0.04),inset_0_0_0_0.5px_rgba(255,255,255,0.08),0_0_0_0.5px_rgba(0,0,0,0.55),0_8px_16px_0_rgba(0,0,0,0.25),0_4px_8px_0_rgba(0,0,0,0.25)] transition duration-[251ms] ease-[cubic-bezier(0.26,0.2,0.13,1)] motion-reduce:transition-opacity origin-top-right rtl:origin-top-left";
const MENU_POPUP_STARTING_CLASS: &str = "opacity-0 scale-95";
const MENU_POPUP_ENDING_CLASS: &str = "opacity-0 scale-95 duration-[110ms] ease-in";
const MENU_ITEM_CLASS: &str = "group relative flex-row gap-2 rounded-[9px] text-[13.5px] leading-[20px] pointer-coarse:text-[16px] pointer-coarse:leading-[23px] hover:bg-interactive-hover focus-visible:bg-interactive-hover items-center px-2 py-1 disabled:bg-transparent disabled:opacity-50";

/// How long the copy button shows its check, as the React table's
/// `useMarkdownCopyFeedback`.
const COPIED_FOR: std::time::Duration = std::time::Duration::from_millis(2000);

/// A format a table is copied or saved in.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum TableFormat {
    Csv,
    Tsv,
    Markdown,
}

impl TableFormat {
    fn label(self) -> &'static str {
        match self {
            TableFormat::Csv => "CSV",
            TableFormat::Tsv => "TSV",
            TableFormat::Markdown => "Markdown",
        }
    }

    fn extension(self) -> &'static str {
        match self {
            TableFormat::Csv => "csv",
            TableFormat::Tsv => "tsv",
            TableFormat::Markdown => "md",
        }
    }
}

/// The row above each table, as the React chat's `MarkdownTable` has it:
/// ghost buttons at its end, 4 pt apart and 8 pt above the table. The cell
/// wrap toggle (pressed while cells wrap) asks for the other setting
/// through `on_wrap`; Copy opens CSV, TSV and Markdown, copies the table
/// in the one chosen and shows a check for a moment; Download opens CSV
/// and Markdown and saves `table.<ext>` where the save dialog says.
fn table_actions(table: MarkdownTable, phone: bool, wrap: impl Fn() -> bool + Copy + 'static, on_wrap: impl Fn(bool) + 'static) -> impl IntoElement {
    let table = Rc::new(table);
    let selection = token("interactive-selection");
    let wrap_button = table_button(
        phone,
        move || if wrap() { selection() } else { AdaptiveColor::TRANSPARENT },
        move || if wrap() { selection() } else { token("interactive-hover")() },
    )
    .label(move || SharedString::from(if wrap() { "Disable cell wrap" } else { "Enable cell wrap" }))
    .accessibility_state(move || AccessibilityState {
        pressed: Some(if wrap() { Checked::True } else { Checked::False }),
        ..AccessibilityState::default()
    })
    .on_press(move || on_wrap(!wrap()))
    .child(table_icon(TEXT_WRAP, move || {
        if wrap() { token("interactive-selection-foreground")() } else { token("foreground")() }
    }));

    let copied = signal(false);
    let copies = signal(0u32);
    let copy_trigger = table_button(phone, || AdaptiveColor::TRANSPARENT, token("interactive-hover"))
        .label(move || SharedString::from(if copied.get() { "Copied" } else { "Copy table" }))
        .child(dynamic(move || table_icon(if copied.get() { CHECK } else { FILE_COPY }, token("foreground"))));
    let copy_source = table.clone();
    let copy = format_menu(
        copy_trigger,
        &[TableFormat::Csv, TableFormat::Tsv, TableFormat::Markdown],
        Rc::new(move |format| copy_table(table_text(&copy_source, format), copied, copies)),
    );

    let download_trigger = table_button(phone, || AdaptiveColor::TRANSPARENT, token("interactive-hover"))
        .label("Download table")
        .child(table_icon(DOWNLOAD, token("foreground")));
    let download = format_menu(
        download_trigger,
        &[TableFormat::Csv, TableFormat::Markdown],
        Rc::new(move |format| save_table(table_text(&table, format), format)),
    );

    view()
        .w_full()
        .flex_row()
        .items_center()
        .justify_end()
        .gap(rem(4.0))
        .mb(rem(8.0))
        .child(wrap_button)
        .child(copy)
        .child(download)
}

/// What the engine's button that expands a table shows: the wrap button's
/// look, pressed while the table is `expanded`.
fn table_expand(phone: bool, expanded: bool) -> AnyElement {
    let selection = token("interactive-selection");
    table_button_face(
        phone,
        move || if expanded { selection() } else { AdaptiveColor::TRANSPARENT },
        move || if expanded { selection() } else { token("interactive-hover")() },
    )
    .child(table_icon(EXPAND, token(if expanded { "interactive-selection-foreground" } else { "foreground" })))
    .into_element()
}

/// A ghost xs button of the React chat (26 by 24, a 5 pt radius, 36 square on
/// the phone) on `bg`, `hover` under the pointer.
fn table_button(phone: bool, bg: impl Fn() -> AdaptiveColor + Copy + 'static, hover: impl Fn() -> AdaptiveColor + Copy + 'static) -> View {
    table_button_face(phone, bg, hover).role(AccessibilityRole::Button)
}

fn table_button_face(phone: bool, bg: impl Fn() -> AdaptiveColor + Copy + 'static, hover: impl Fn() -> AdaptiveColor + Copy + 'static) -> View {
    let (width, height) = if phone { (36.0, 36.0) } else { (26.0, 24.0) };
    view()
        .flex_none()
        .w(rem(width))
        .h(rem(height))
        .rounded(rem(5.0))
        .items_center()
        .justify_center()
        .bg(bg)
        .hover(move |s| s.bg(hover))
}

/// A 14 pt icon of the app's set in `color`: `paths` on a 24 unit grid.
fn table_icon(paths: &str, color: impl Fn() -> AdaptiveColor + 'static) -> AnyElement {
    let markup = format!(r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">{paths}</svg>"#);
    svg(ImageSrc::svg_markup(&markup)).w(rem(14.0)).h(rem(14.0)).text_color(color).into_element()
}

/// The app's dropdown menu of `formats` opened by `trigger`, each item
/// handing its format to `choose`.
fn format_menu(trigger: View, formats: &[TableFormat], choose: Rc<dyn Fn(TableFormat)>) -> impl IntoElement {
    let mut m = menu()
        .presentation(MenuPresentation::Popover)
        .placement(Placement::Bottom)
        .align(Align::End)
        .offset(px(4.0))
        .popup_class(MENU_POPUP_CLASS)
        .popup_starting_class(MENU_POPUP_STARTING_CLASS)
        .popup_ending_class(MENU_POPUP_ENDING_CLASS)
        .trigger(trigger);
    for &format in formats {
        let choose = choose.clone();
        m = m.child(menu_item().app_class(MENU_ITEM_CLASS).on_select(move || choose(format)).child(text(format.label())));
    }
    m
}

/// Puts `text` on the clipboard; once the system took it, the copy button
/// shows its check (`copied`) for [`COPIED_FOR`] after the latest copy
/// (`copies` counts them).
fn copy_table(text: String, copied: Signal<bool>, copies: Signal<u32>) {
    spawn(async move {
        if matches!(set_clipboard_text(text).await, ClipboardWrite::Failed) {
            return;
        }
        let copy = copies.get_untracked().wrapping_add(1);
        copies.set(copy);
        copied.set(true);
        set_timeout(COPIED_FOR, move || {
            if copies.get_untracked() == copy {
                copied.set(false);
            }
        });
    });
}

/// Asks where to save `text` (`table.<ext>`, as the React table names its
/// download) and writes it there.
fn save_table(text: String, format: TableFormat) {
    let extension = format.extension();
    let dialog = SaveDialog::new()
        .file_name(format!("table.{extension}"))
        .filter(FileFilter::new(format.label(), [extension]));
    spawn(async move {
        match pick_save_path(dialog).await {
            Ok(Some(path)) => {
                if let Err(error) = std::fs::write(&path, text) {
                    eprintln!("openchamber-native: could not save the table to {}: {error}", path.display());
                }
            }
            Ok(None) => {}
            Err(error) => eprintln!("openchamber-native: no save dialog for the table: {error}"),
        }
    });
}

/// `table` in `format`, as the React table serializes its rendered rows:
/// the first row is the header (the header row, or the first body row of a
/// table without one), each cell's text trimmed; links are their URLs, and
/// in Markdown `[label](url)` with `\` and `|` escaped.
fn table_text(table: &MarkdownTable, format: TableFormat) -> String {
    let markdown = format == TableFormat::Markdown;
    let head = (!table.head.is_empty()).then_some(&table.head);
    let mut rows: Vec<Vec<String>> = head
        .into_iter()
        .chain(&table.rows)
        .map(|row| {
            row.iter()
                .map(|cell| {
                    let mut text = String::new();
                    cell_text(&cell.content, markdown, &mut text);
                    for block in &cell.children {
                        block_texts(block, &mut |content| cell_text(content, markdown, &mut text));
                    }
                    text.trim().to_owned()
                })
                .collect()
        })
        .collect();
    let headers = if rows.is_empty() { Vec::new() } else { rows.remove(0) };
    match format {
        TableFormat::Csv => delimited(&headers, &rows, ",", csv_cell),
        TableFormat::Tsv => delimited(&headers, &rows, "\t", tsv_cell),
        TableFormat::Markdown => {
            let rule: Vec<String> = headers.iter().map(|_| "---".to_owned()).collect();
            std::iter::once(&headers)
                .chain(std::iter::once(&rule))
                .chain(&rows)
                .map(|row| format!("| {} |", row.join(" | ")))
                .collect::<Vec<_>>()
                .join("\n")
        }
    }
}

/// The text of a cell's `content`, as the React table reads a cell's DOM:
/// text as it is (escaped in Markdown), links as above, images and line
/// breaks as nothing.
fn cell_text(content: &[Inline], markdown: bool, out: &mut String) {
    let push = |out: &mut String, text: &str| {
        if markdown {
            out.push_str(&escape_cell(text));
        } else {
            out.push_str(text);
        }
    };
    for inline in content {
        match inline {
            Inline::Text { text } | Inline::Keyboard { text } => push(out, text),
            Inline::Code { code } => push(out, code),
            Inline::Math { tex, .. } => push(out, tex),
            Inline::Link { url, content, .. } if !url.is_empty() => out.push_str(&link_text(url, content, markdown)),
            Inline::Strong { content }
            | Inline::Emphasis { content }
            | Inline::Strikethrough { content }
            | Inline::Underline { content }
            | Inline::Highlight { content, .. }
            | Inline::TextStyle { content, .. }
            | Inline::Superscript { content }
            | Inline::Subscript { content }
            | Inline::Small { content }
            | Inline::Link { content, .. } => cell_text(content, markdown, out),
            Inline::Image(_) | Inline::Break => {}
            Inline::FootnoteReference { index, .. } => out.push_str(&index.to_string()),
            other => push(out, &other.plain_text()),
        }
    }
}

/// A link in a cell: its URL (spaces as `%20`), or in Markdown
/// `[label](url)`, the URL in `<…>` when it has parentheses.
fn link_text(url: &str, content: &[Inline], markdown: bool) -> String {
    let url = url.replace(' ', "%20");
    if !markdown {
        return url;
    }
    let label: String = content.iter().map(Inline::plain_text).collect();
    let label = escape_cell(&label).replace('[', "\\[").replace(']', "\\]");
    let destination = url.replace('|', "%7C");
    let destination = if destination.contains(['(', ')']) {
        format!("<{}>", destination.replace('<', "%3C").replace('>', "%3E"))
    } else {
        destination
    };
    format!("[{label}]({destination})")
}

fn escape_cell(text: &str) -> String {
    text.replace('\\', "\\\\").replace('|', "\\|")
}

/// Rows of cells joined by `separator`, each cell through `escape`; the
/// header row only when there is one (streamdown's `tableDataToCSV` and
/// `tableDataToTSV`).
fn delimited(headers: &[String], rows: &[Vec<String>], separator: &str, escape: fn(&str) -> String) -> String {
    let line = |row: &[String]| row.iter().map(|cell| escape(cell.as_str())).collect::<Vec<_>>().join(separator);
    (!headers.is_empty())
        .then(|| line(headers))
        .into_iter()
        .chain(rows.iter().map(|row| line(row.as_slice())))
        .collect::<Vec<_>>()
        .join("\n")
}

/// A CSV cell: quoted, its quotes doubled, when it holds a comma, a quote
/// or a line break.
fn csv_cell(cell: &str) -> String {
    if cell.contains([',', '"', '\n', '\r']) {
        format!("\"{}\"", cell.replace('"', "\"\""))
    } else {
        cell.to_owned()
    }
}

/// A TSV cell: tabs and line breaks written as `\t`, `\n`, `\r`.
fn tsv_cell(cell: &str) -> String {
    cell.replace('\t', "\\t").replace('\n', "\\n").replace('\r', "\\r")
}

/// A file part's image, from the bytes the message carries. Fills its card, as React's thumbnail does.
#[component]
pub fn PartImage(props: ToolBodyProps) -> impl IntoElement {
    let source = computed(move || file_url(&props.part_id.get()));
    image(move || source.get()).w_full().h_full().object_fit(nsh_core::ResizeMode::Cover)
}

/// The props of [`ToolOutput`].
#[derive(Debug, Clone, PartialEq, Props)]
pub struct ToolOutputProps {
    /// The tool part whose output to show.
    pub part_id: Prop<SharedString>,
    /// The language React highlights the output in (`getToolOutputLanguage`);
    /// plain without one.
    pub language: Prop<Option<SharedString>>,
    /// Shell output sits directly on the transcript canvas.
    #[prop(default)]
    pub plain_surface: Prop<bool>,
}

fn without_last_break(text: &str) -> &str {
    text.strip_suffix("\r\n").or_else(|| text.strip_suffix('\n')).unwrap_or(text)
}

/// The text [`ToolOutput`] shows, and whether it still grows.
pub(crate) fn shown_output(part_id: &str, plain: bool) -> Option<(String, bool)> {
    with_part(part_id, |part| {
        (if plain { without_last_break(&part.text) } else { &part.text }.to_owned(), part.live)
    })
}

/// A tool's output (or error) in 12 pt mono with its own scroll.
/// Shell follows the React row's `max-h-[46vh]`. Once the tool is done
/// it is highlighted in `language`, as React's `HighlightedCode` shows it
/// (plain text in the code's foreground); while it runs it is plain and
/// muted (React's `StreamingPlainTextOutput`).
#[component]
pub fn ToolOutput(props: ToolOutputProps) -> impl IntoElement {
    let signals = computed(move || part_signals(&props.part_id.get()));
    let output = computed(move || {
        let text = signals.get().map(|s| s.text.get()).unwrap_or_default();
        if props.plain_surface.get() && text.ends_with('\n') { without_last_break(&text).to_owned().into() } else { text }
    });
    let tokens = computed(move || {
        let language = props.language.get()?;
        if signals.get().is_none_or(|s| s.live.get()) {
            return None;
        }
        highlight::highlight(highlight::language_id(&language.to_lowercase()), &output.get(), highlight::Runs::Html)
    });
    let muted = token("muted-foreground");
    let code = token("syntax-foreground");
    dynamic(move || {
        let plain = props.plain_surface.get();
        let body = scroll().max_h(move || {
            Length::from(if plain { nsh_core::element::window().height * 0.46 } else { px(368.0) })
        }).child(
            text("")
                .children(vec![dynamic(move || {
                    let output = output.get();
                    match tokens.get() {
                        Some(tokens) => highlight::spans(&output, &tokens),
                        None => vec![text(output).into_element()],
                    }
                })])
                .font_family(move || theme().font_mono.clone().unwrap_or_else(|| "Menlo".into()))
                .text_size(chat_text(12.0))
                .line_height(rem(if plain { 22.0 } else { 16.0 }))
                .text_color(move || if tokens.with(Option::is_some) { code() } else { muted() })
                .p(rem(if plain { 0.0 } else { 8.0 }))
                .select_text(),
        );
        if plain {
            body.into_element()
        } else {
            body.rounded(rem(6.0))
                .bg(token("surface-muted"))
                .border_1()
                .border_color(token("tools-border"))
                .into_element()
        }
    })
}

impl PartialEq for PartSignals {
    fn eq(&self, other: &Self) -> bool {
        self.text == other.text && self.live == other.live && self.revision == other.revision
    }
}

#[cfg(test)]
mod tests {
    use super::{block_line_size, code_size, prose_size, snapped_line};

    #[test]
    fn a_reply_that_starts_or_ends_with_a_quote_is_known() {
        assert_eq!(super::quoted_ends("> [!NOTE]\n> first\n\nmiddle\n\n> last\nlazy line\n"), (true, true));
        assert_eq!(super::quoted_ends("text\n\n> middle\n\nend"), (false, false));
        assert_eq!(super::quoted_ends("- item\n\n    > in a list"), (false, false));
        assert_eq!(super::quoted_ends(""), (false, false));
    }

    #[test]
    fn transcript_prose_matches_desktop_and_mobile() {
        let prose = |variant, phone| (prose_size(variant, phone), snapped_line(prose_size(variant, phone), 1.0));
        assert_eq!(prose("assistant", true), (16.0, 26.0));
        assert_eq!(prose("assistant", false), (14.0, 23.0));
        assert_eq!(prose("reasoning", true), (14.0, 23.0));
        assert_eq!(prose("reasoning", false), (12.5, 20.0));
        assert_eq!(prose("user", true), (16.0, 26.0));
        assert_eq!(prose("user", false), (14.0, 23.0));
        assert_eq!(code_size(true), 14.0);
        assert_eq!(code_size(false), 12.0);
        assert_eq!(block_line_size(prose_size("assistant", true), true), 16.0);
        assert_eq!(block_line_size(prose_size("reasoning", false), false), 14.0);
    }

    #[test]
    fn lines_grow_with_the_interface_and_stay_whole_pixels() {
        assert_eq!(snapped_line(14.0, 1.3), 30.0);
        assert_eq!(snapped_line(12.5, 1.3), 26.0);
        assert_eq!(snapped_line(16.0, 1.3), 34.0);
    }
}
