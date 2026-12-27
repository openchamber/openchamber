//! The app's Tailwind theme while it runs (`nsh.json`'s `"tailwind"` is the
//! one it starts with).

use nsh_core::prelude::*;

const ROOT_SIZE: f32 = 16.0;

#[derive(Clone, PartialEq)]
struct InterfaceScale(f32);

impl Default for InterfaceScale {
    fn default() -> Self {
        Self(1.0)
    }
}

/// How much larger than the default the interface is drawn: what is sized in
/// Rust multiplies by it, as classes in `rem` do.
pub fn interface_scale() -> f32 {
    global::<InterfaceScale>().get().0
}

#[derive(Clone, PartialEq)]
struct ChatTextScale(f32);

impl Default for ChatTextScale {
    fn default() -> Self {
        Self(1.0)
    }
}

pub fn chat_text_scale() -> f32 {
    global::<ChatTextScale>().get().0
}

/// What the interface size and weight settings change of the Tailwind theme.
#[module]
pub struct InterfaceTheme;

#[module]
impl InterfaceTheme {
    /// Lays `theme`, an object as `nsh.json`'s `"tailwind"`, over the app's
    /// own; a later one replaces it and `null` gives the app's back. Views
    /// keep their state, their focus included.
    pub fn set(theme: Option<nsh_core::JsonValue>, chat_text: f64, cx: &mut ModuleCx) {
        let rem = theme.as_ref().and_then(|theme| theme.get("rem")?.as_f64());
        global::<InterfaceScale>().set(InterfaceScale(rem.map_or(1.0, |rem| rem as f32 / ROOT_SIZE)));
        global::<ChatTextScale>().set(ChatTextScale(chat_text as f32));
        cx.set_tailwind_theme(theme);
    }
}
