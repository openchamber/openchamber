//! What a key types on the layout in use, where no field has the keyboard.
//! `keymap.bind` names keys by their place on the US layout, so a letter of
//! another alphabet has no name there; the engine tells typed characters to
//! Rust only ([`on_key_char`]).

use nsh_core::prelude::*;

/// The events of a [`TypedText`].
#[derive(Debug, Clone, PartialEq, Event)]
pub enum TypedTextEvent {
    /// A key typed `text`. The key goes nowhere else.
    #[args(text)]
    Text(SharedString),
}

/// The props of [`TypedText`]: none.
#[derive(Debug, Clone, PartialEq, Props)]
pub struct TypedTextProps {}

/// While mounted, takes the characters typed in its window as long as no
/// text field has the keyboard, a held key's repeats included. A shortcut of
/// the same key wins. The newest one mounted takes them, and a view that
/// wants its keys gets none meanwhile, so mount it only while its owner
/// would use the text. It draws nothing.
#[component]
pub fn TypedText(_props: TypedTextProps, cx: Scope<TypedTextEvent>) -> impl IntoElement {
    on_key_char(KeyOptions { repeat: true, ..KeyOptions::default() }, move |text| {
        cx.emit(TypedTextEvent::Text(SharedString::from(text.to_owned())));
    });
    Children::default()
}
