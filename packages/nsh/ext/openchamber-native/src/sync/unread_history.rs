//! Whether a chat's rows may miss what the server has: only a saved copy or nothing is shown, or
//! events were missed while the chat was away. A chat without them can look unanswered.

use nsh_core::prelude::*;

use crate::app_window::window_global;

use super::{Place, Store, history_tail::needs_read, with_store};

#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct UnreadHistory {
    /// The open session's.
    pub open: bool,
    /// The /btw fork's.
    pub btw: bool,
    /// The side panel chat's.
    pub side_panel: bool,
}

pub(super) fn of(store: &Store) -> UnreadHistory {
    let side = |place| store.chat.side(place).is_some_and(|side| needs_read(side.history_ready, &side.coverage));
    UnreadHistory {
        open: needs_read(store.chat.history_ready && store.chat.revert_checked, &store.chat.paging.coverage),
        btw: side(Place::Btw),
        side_panel: side(Place::Panel),
    }
}

pub(super) fn publish() {
    let Some(next) = with_store(|store| of(store)) else { return };
    let unread = window_global::<UnreadHistory>();
    if unread.with_untracked(|held| *held != next) {
        unread.set(next);
    }
}
