//! Reads a session's history before the session is opened (React's `prefetchSession`).

use std::collections::HashSet;
use std::future::Future;
use std::pin::pin;
use std::task::Poll;

use super::history_page::PageError;
use super::history_tail::{Coverage, CursorUpdate, ReadPlan, Window, read_window};
use super::streamed_text::seal_followed;
use super::{Drain, KitTranscript, Store, encode, history_cache, hub_get, in_session_folder, model, remember_history_directory, reread_open_session, with_store};

pub(super) async fn read(id: String) {
    remember_history_directory(&id);
    let Some(server) = with_store(|store| {
        if id.is_empty() || store.holds_history(&id) || store.reading_ahead.contains_key(&id) || !store.has_room_ahead(&id) {
            return None;
        }
        store.reading_ahead.insert(id.clone(), false);
        Some(store.server.clone())
    }).flatten() else { return };
    let server = in_session_folder(server, &id);
    let plan = plan(&id);
    let path = format!("/api/session/{}", encode(&id));
    let wanted = || with_store(|store| store.reading_ahead.contains_key(&id)) == Some(true);
    let (window, info) = both(read_window(server.clone(), &id, &plan, wanted), hub_get(&server, &path)).await;
    let reverted = info.map(|info| model::parse_session(info.get("data").unwrap_or(&info)).revert().is_some());
    if with_store(|store| store.finish_read_ahead(&id, plan, window, reverted)) == Some(true) {
        Drain { changed_from: Some(0), ..Drain::default() }.publish();
        // Replaces the read the opening began: that one planned for an empty chat, and would misplace
        // older pages loaded before it lands.
        reread_open_session();
    }
    history_cache::schedule_expiry();
}

pub(super) fn plan(id: &str) -> ReadPlan {
    ReadPlan::new(&KitTranscript { session: id.to_owned(), ..KitTranscript::default() }, false, &Coverage::Fresh, 0)
}

/// Waits for two answers asked for at once.
async fn both<A, B>(first: impl Future<Output = A>, second: impl Future<Output = B>) -> (A, B) {
    let (mut first, mut second) = (pin!(first), pin!(second));
    let (mut one, mut other) = (None, None);
    std::future::poll_fn(|cx| {
        if one.is_none() && let Poll::Ready(answer) = first.as_mut().poll(cx) {
            one = Some(answer);
        }
        if other.is_none() && let Poll::Ready(answer) = second.as_mut().poll(cx) {
            other = Some(answer);
        }
        if one.is_some() && other.is_some() { Poll::Ready(()) } else { Poll::Pending }
    }).await;
    (one.unwrap(), other.unwrap())
}

impl Store {
    /// Parks what was read. True when the session was opened meanwhile and shows it now: it is then
    /// read again, which settles whatever passed in between.
    pub(super) fn finish_read_ahead(&mut self, id: &str, plan: ReadPlan, window: Result<Window, PageError>, reverted: Result<bool, String>) -> bool {
        let stale = self.reading_ahead.remove(id);
        let Ok(mut window) = window else { return false };
        // A staged revert hides messages, which only opening the session works out.
        let (Some(stale), Ok(false)) = (stale, reverted) else {
            self.release_detached_messages(id, Some(&window.messages));
            return false;
        };
        if self.chat.transcript.as_ref().is_some_and(|open| open.session == id) {
            // An event passed: it may have staged a revert. The opening's own read is still out.
            if stale || self.chat.history_ready || self.chat.revert.is_some() || self.chat.revert_reload.is_some() {
                return false;
            }
            self.drop_persisted_preview();
            self.commit_open_window(plan, window);
            self.mark_main_gap();
            self.chat.revert_checked = true;
            return true;
        }
        let mut transcript = KitTranscript { session: id.to_owned(), ..KitTranscript::default() };
        for message in &mut window.messages {
            seal_followed(&transcript, message, false);
        }
        let (cursor, _) = plan.commit(&mut transcript, &mut None, &HashSet::new(), window);
        let CursorUpdate::Replace(cursor) = cursor else { return false };
        self.park_ahead(id.to_owned(), transcript, cursor, stale);
        false
    }
}
