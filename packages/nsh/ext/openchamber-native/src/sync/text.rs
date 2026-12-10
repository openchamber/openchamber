//! A message's text, bound to its signal inside Rust: a streamed token
//! reaches the `TextView` with no QuickJS turn.

use nsh_base::{MarkdownOptions, text_view, theme};
use nsh_core::prelude::*;

/// The props of [`MessageText`].
#[derive(Debug, Clone, PartialEq, Props)]
pub struct MessageTextProps {
    /// The message's id (a row's `id`).
    pub id: Prop<SharedString>,
    /// The message is still streaming: syntax its end leaves open shows as
    /// closed.
    #[prop(default)]
    pub streaming: Prop<bool>,
}

/// The Markdown of message `id`, as the transcript has it now. It follows
/// the event stream by itself: the app passes the id, never the text.
#[component]
pub fn MessageText(props: MessageTextProps) -> impl IntoElement {
    text_view()
        .markdown(move || Some(super::text_signal(&props.id.get()).get()))
        .options(move || MarkdownOptions { streaming: props.streaming.get(), ..MarkdownOptions::default() })
        .selectable(true)
        .text_color(move || theme().foreground)
}
