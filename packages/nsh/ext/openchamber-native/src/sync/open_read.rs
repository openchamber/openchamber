use std::future::Future;

use nsh_core::prelude::*;

use super::{Drain, Store, connection, fail, history_tail, naming_folder, publish_open_transcript, read_open_where_it_runs, session_folder, unread_history, with_store};

pub(super) fn reread_open_session() {
    if let Some(read) = open_read() {
        connection::spawn(read);
    }
}

pub(super) async fn read_again(session: String) {
    if with_store(|store| store.chat.transcript.as_ref().is_some_and(|open| open.session == session)) == Some(true)
        && let Some(read) = open_read()
    {
        read.await;
    }
}

/// The whole history takes several frames to lay out. When it arrives just before the saved rows are drawn,
/// those frames show nothing, so it waits for them, but not for long: a hidden window draws no frame.
async fn preview_frame(current: impl Fn() -> bool) {
    for _ in 0..30 {
        if !current() || with_store(|store| store.preview_awaits_frame()) != Some(true) { return; }
        timer(std::time::Duration::from_millis(4)).await;
    }
}

fn open_read() -> Option<impl Future<Output = ()>> {
    let Some((server, session, revision, ticket, plan)) = with_store(|store| {
        let session = store.chat.transcript.as_ref()?.session.clone();
        if store.uncreated.contains(&session) { return None; }
        let plan = store.main_read_plan()?;
        store.chat.paging.tail_requested += 1;
        store.chat.paging.failure = None;
        Some((store.server.clone(), session, store.chat.history_revision, store.chat.paging.tail_requested, plan))
    }).flatten() else { return None };
    let folder = session_folder(&session);
    let server = naming_folder(server, folder.as_deref().unwrap_or_default());
    with_store(|store| store.chat.paging.asked_folder = folder);
    publish_open_transcript();
    Some(async move {
        let current = || with_store(|store| store.is_open_history(&session, revision)
            && store.chat.paging.tail_requested == ticket) == Some(true);
        let mut result = history_tail::read_window(server.clone(), &session, &plan, current).await;
        for seconds in [1, 2, 4, 8, 16, 30] {
            let Err(error) = &result else { break };
            if !current() { return; }
            if error.missing {
                if with_store(Store::drop_persisted_preview) == Some(true) {
                    Drain { changed_from: Some(0), ..Drain::default() }.publish();
                }
                break;
            }
            if with_store(|store| store.chat.paging.preview_ids.is_empty()) != Some(false) { break; }
            timer(std::time::Duration::from_secs(seconds)).await;
            if !current() { return; }
            result = history_tail::read_window(server.clone(), &session, &plan, current).await;
        }
        if result.is_ok() && !cfg!(target_arch = "wasm32") { preview_frame(current).await; }
        let changed = with_store(|store| store.apply_open_window(&session, revision, ticket, plan, result));
        match changed {
            Some(Ok(true)) => Drain { changed_from: Some(0), ..Drain::default() }.publish(),
            Some(Err(error)) => {
                publish_open_transcript();
                fail(error);
                read_open_where_it_runs();
            }
            _ => {}
        }
        unread_history::publish();
        if with_store(|store| store.chat.paging.streamed.take_reread()) == Some(true) { reread_open_session(); }
    })
}
