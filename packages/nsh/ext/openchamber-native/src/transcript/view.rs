//! The views of a part's body, in Rust: they bind to the part's signals in
//! the store, so streamed text reaches the screen without a JS turn. TSX
//! places them by part id (`<PartText partId=… />`); when a list recycles
//! the row and the id changes, they follow it.

use nsh_base::{
    DiffLayout, MarkdownOptions, TextViewPart, TextViewParts, TextViewSelectionEvent, diff_view, text_view, theme,
};
use nsh_core::prelude::*;

use super::store::{PartSignals, part, part_signals};
use super::stream_commit::committed_len;

const BASE64: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const MAX_PREVIEW_BYTES: usize = 4 * 1024 * 1024;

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

fn file_url(part_id: &str) -> String {
    let Some(file) = part(part_id).and_then(|part| part.file) else { return String::new() };
    if !file.mime.starts_with("image/") || file.bytes.is_empty() || file.bytes.len() > MAX_PREVIEW_BYTES {
        return String::new();
    }
    format!("data:{};base64,{}", file.mime, base64(&file.bytes))
}

fn token(name: &'static str) -> impl Fn() -> AdaptiveColor + Copy + 'static {
    move || theme().color(name).unwrap_or_else(|| theme().foreground)
}

/// The props of [`PartText`].
#[derive(Debug, Clone, PartialEq, Props)]
pub struct PartTextProps {
    /// The text or reasoning part to show.
    pub part_id: Prop<SharedString>,
    /// `"assistant"` (default), `"user"` or `"reasoning"`: the typography.
    #[prop(default = SharedString::from("assistant"))]
    pub variant: Prop<SharedString>,
}

/// The chat's Markdown typography: 14 pt text in 23 pt lines, blocks
/// 9 pt apart, code in 12 pt mono on the sidebar surface in a bordered,
/// rounded card (`packages/ui` `typography-markdown-body`).
fn chat_parts() -> TextViewParts {
    let prose = token("markdown-prose");
    let border = token("border");
    let code_bg = token("surface-muted");
    let inline = token("markdown-inline-code");
    let inline_bg = token("markdown-inline-code-bg");
    let link = token("markdown-link");
    let muted = token("muted-foreground");
    TextViewParts::new()
        .part(TextViewPart::Root, move |s| s.gap(px(9.0)).text_size(px(14.0)).line_height(px(23.0)).text_color(prose()))
        .part(TextViewPart::Paragraph, |s| s.text_size(px(14.0)).line_height(px(23.0)))
        .part(TextViewPart::Heading1, |s| s.text_size(px(20.0)).line_height(px(28.0)))
        .part(TextViewPart::Heading2, |s| s.text_size(px(17.0)).line_height(px(25.0)))
        .part(TextViewPart::Heading3, |s| s.text_size(px(15.0)).line_height(px(23.0)))
        .part(TextViewPart::CodeBlock, move |s| {
            s.rounded(px(12.0)).border_1().border_color(border()).bg(code_bg()).p(px(8.0)).my(px(7.0))
        })
        .part(TextViewPart::CodeBlockCode, |s| s.text_size(px(12.0)).line_height(px(16.0)))
        .part(TextViewPart::Code, move |s| s.text_color(inline()).bg(inline_bg()).rounded(px(4.0)).text_size(px(12.5)))
        .part(TextViewPart::Link, move |s| s.text_color(link()))
        .part(TextViewPart::Blockquote, move |s| s.text_color(muted()).border_color(border()))
        .part(TextViewPart::TableCell, move |s| s.border_color(border()))
        .part(TextViewPart::TableGrid, move |s| s.border_color(border()))
}

/// The events of a [`PartText`].
#[derive(Debug, Clone, PartialEq, Event)]
pub enum PartTextEvent {
    /// The selection in the part changed: the selected text, empty once
    /// nothing is selected.
    #[args(text)]
    SelectionChange(SharedString),
}

/// A text or reasoning part's Markdown, live while it streams. An answer
/// shows whole blocks only while it streams, as React's
/// `commitStreamedText` does; the view re-reads only the block that grew.
#[component]
pub fn PartText(props: PartTextProps, cx: Scope<PartTextEvent>) -> impl IntoElement {
    provide_context(chat_parts());
    let signals = computed(move || part_signals(&props.part_id.get()));
    let variant = move || props.variant.get();
    let foreground = token("foreground");
    let muted = token("tools-description");
    let shown = computed(move || {
        let signals = signals.get()?;
        let text = signals.text.get();
        if signals.live.get() && variant().as_ref() == "assistant" {
            let committed = committed_len(&text);
            if committed < text.len() {
                return Some(SharedString::from(text[..committed].to_owned()));
            }
        }
        Some(text)
    });
    text_view()
        .markdown(move || shown.get())
        .options(move || MarkdownOptions { streaming: signals.get().is_some_and(|s| s.live.get()), ..Default::default() })
        .selectable(true)
        .on_selection_change(move |event: &TextViewSelectionEvent| {
            if !event.dragging {
                cx.emit(PartTextEvent::SelectionChange(event.text.clone()));
            }
        })
        .text_color(move || match variant().as_ref() {
            "user" => foreground(),
            "reasoning" => muted(),
            _ => token("markdown-prose")(),
        })
        .line_height(move || px(if variant().as_ref() == "user" { 24.0 } else { 23.0 }))
}

/// A file part's image, from the bytes the message carries.
#[component]
pub fn PartImage(props: ToolBodyProps) -> impl IntoElement {
    let source = computed(move || file_url(&props.part_id.get()));
    image(move || source.get())
        .w(px(128.0))
        .h(px(96.0))
        .rounded(px(8.0))
}

/// The props of [`ToolDiff`] and [`ToolOutput`].
#[derive(Debug, Clone, PartialEq, Props)]
pub struct ToolBodyProps {
    /// The tool part whose body to show.
    pub part_id: Prop<SharedString>,
}

/// Rows a diff of `patch` shows, for its height.
fn diff_rows(patch: &str) -> usize {
    patch.lines().filter(|line| !line.starts_with("---") && !line.starts_with("+++") && !line.starts_with("diff ") && !line.starts_with("index ")).count()
}

/// A file tool's change, unified, in 12 pt mono rows of 24 pt, at most
/// 480 pt tall with its own scroll (the React row's `max-h-[60vh]`).
#[component]
pub fn ToolDiff(props: ToolBodyProps) -> impl IntoElement {
    let revision = computed(move || part_signals(&props.part_id.get()).map(|s| s.revision.get()));
    let patch = computed(move || {
        revision.get();
        part(&props.part_id.get()).and_then(|part| part.tool.and_then(|tool| tool.patch())).map(SharedString::from)
    });
    let height = move || px((patch.get().map(|p| diff_rows(&p)).unwrap_or(0) as f32 * 24.0 + 8.0).min(480.0));
    diff_view()
        .patch(move || patch.get())
        .layout(DiffLayout::Unified)
        .font_size(px(12.0))
        .line_height(px(24.0))
        .h(height)
        .rounded(px(6.0))
        .border_1()
        .border_color(token("tools-border"))
        .overflow_hidden()
}

/// A tool's output (or error) in 12 pt mono, at most 368 pt tall with its
/// own scroll (the React shell row's `max-h-[46vh]`).
#[component]
pub fn ToolOutput(props: ToolBodyProps) -> impl IntoElement {
    let signals = computed(move || part_signals(&props.part_id.get()));
    scroll()
        .max_h(px(368.0))
        .rounded(px(6.0))
        .bg(token("surface-muted"))
        .border_1()
        .border_color(token("tools-border"))
        .child(
            text(move || signals.get().map(|s| s.text.get()).unwrap_or_default())
                .font_family(move || theme().font_mono.clone().unwrap_or_else(|| "Menlo".into()))
                .text_size(px(12.0))
                .line_height(px(16.0))
                .text_color(token("muted-foreground"))
                .p(px(8.0))
                .select_text(),
        )
}

impl PartialEq for PartSignals {
    fn eq(&self, other: &Self) -> bool {
        self.text == other.text && self.live == other.live && self.revision == other.revision
    }
}
