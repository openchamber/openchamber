use std::collections::{BTreeSet, HashMap};
use std::future::{Future, poll_fn};
use std::task::Poll;
use std::time::Duration;
#[cfg(not(target_arch = "wasm32"))]
use std::time::Instant;

#[cfg(not(target_arch = "wasm32"))]
use nsh_core::prelude::blocking;
use nsh_core::prelude::timer;
#[cfg(not(target_arch = "wasm32"))]
use opencode_kit::client::PreviewAbort;
use opencode_kit::client::Server;
use tokio::sync::Notify;
#[cfg(not(target_arch = "wasm32"))]
use tokio::sync::mpsc;

use crate::routes::ControlEvent;
#[cfg(target_arch = "wasm32")]
use crate::routes::ControlEvents;
#[cfg(not(target_arch = "wasm32"))]
use crate::routes::{Client, Query};

use super::{Workspace, each_window, list_sessions, with_store, workspace};

/// Ends the follower's wait before its next attempt (`Data.reconnect`). `notify_one` keeps the wake
/// for a follower whose attempt is still being refused when the sign-in lands.
pub(super) static RETRY: Notify = Notify::const_new();

async fn wait_or_retry(wait: Duration) {
    let mut retry = std::pin::pin!(RETRY.notified());
    let mut elapsed = std::pin::pin!(timer(wait));
    poll_fn(|cx| if retry.as_mut().poll(cx).is_ready() { Poll::Ready(()) } else { elapsed.as_mut().poll(cx) }).await;
}

/// The control events the follower acts on; the stream's others are read past.
fn followed(kind: &str) -> bool {
    matches!(
        kind,
        "openchamber:event-stream-ready"
            | "openchamber:settings-changed"
            | "openchamber:themes-changed"
            | "openchamber:terminal-sessions-changed"
            | "openchamber:session-created"
            | "openchamber:session-archived"
            | "openchamber:session-metadata"
            | "openchamber:worktree-changed"
            | "openchamber:page-waiting"
            | "openchamber:page-settled"
    )
}

#[cfg(not(target_arch = "wasm32"))]
struct CancelAttempt(PreviewAbort);

#[cfg(not(target_arch = "wasm32"))]
impl Drop for CancelAttempt {
    fn drop(&mut self) {
        self.0.abort();
    }
}

#[derive(Default)]
struct Dirty {
    terminals: bool,
    themes: bool,
    ready: bool,
    settings: bool,
    sessions_without_directory: bool,
    sessions: BTreeSet<String>,
    worktrees: BTreeSet<String>,
    metadata: HashMap<String, String>,
    pages: Vec<ControlEvent>,
}

impl Dirty {
    fn take(&mut self, event: ControlEvent) {
        match event.kind.as_str() {
            "openchamber:terminal-sessions-changed" => self.terminals = true,
            "openchamber:themes-changed" => self.themes = true,
            "openchamber:event-stream-ready" => self.ready = true,
            "openchamber:settings-changed" => self.settings = true,
            "openchamber:session-created" | "openchamber:session-archived" => {
                if let Some(directory) = event.properties["directory"].as_str() {
                    self.sessions.insert(directory.to_owned());
                } else if event.kind == "openchamber:session-archived" {
                    self.sessions_without_directory = true;
                }
            }
            "openchamber:session-metadata" => {
                // As React's event pipeline: an event without a session id or
                // with metadata that is not an object is dropped, never applied.
                let id = event.properties["sessionID"].as_str().filter(|id| !id.is_empty());
                let metadata = event.properties.get("metadata").filter(|value| value.is_object());
                if let (Some(id), Some(Ok(metadata))) = (id, metadata.map(serde_json::to_string)) {
                    self.metadata.insert(id.to_owned(), metadata);
                }
            }
            "openchamber:worktree-changed" => {
                if let Some(directories) = event.properties["directories"].as_array() {
                    self.worktrees.extend(directories.iter().filter_map(|path| path.as_str().map(str::to_owned)));
                }
            }
            "openchamber:page-waiting" | "openchamber:page-settled" => self.pages.push(event),
            _ => {}
        }
    }

    async fn refresh(self) {
        if self.ready || self.terminals {
            super::workspace::invalidate_terminals();
        }
        if self.ready || self.themes {
            workspace::invalidate_themes();
        }
        workspace::apply_session_metadata(&self.metadata);
        workspace::tell_waiting_pages(&self.pages);
        let (sessions, git) = workspace::loaded_directories();
        let all_sessions = self.ready || self.sessions_without_directory;
        each_window(|| {
            if all_sessions || with_store(|store| self.sessions.contains(&store.chat.project)) == Some(true) {
                list_sessions();
            }
        });
        let sessions = sessions.into_iter()
            .filter(|directory| all_sessions || self.sessions.contains(directory))
            .filter(|directory| !workspace::invalidate_session_read(directory))
            .collect::<Vec<_>>();
        if self.ready || self.settings || !self.worktrees.is_empty() {
            let _ = Workspace::load_settings().await;
        }
        if !sessions.is_empty() {
            let _ = Workspace::load_sidebar_sessions(sessions).await;
        }
        for directory in git {
            if self.ready || self.worktrees.iter().any(|changed| same_tree(&directory, changed)) {
                let _ = Workspace::load_git(directory).await;
            }
        }
    }
}

/// The web host's follower: the same stream, events and refresh as the native
/// one, read in the page through the browser's own `fetch` (`page_fetch::stream`),
/// since a page runs no blocking worker. A stream silent for longer than the
/// server's heartbeat allows (`STREAM_IDLE` natively, 75 s) is dropped and opened again.
#[cfg(target_arch = "wasm32")]
pub(super) async fn follow(server: Server) {
    const IDLE: Duration = Duration::from_secs(75);
    let headers = [("Accept".to_owned(), "text/event-stream".to_owned())];
    let mut delay = Duration::from_secs(1);
    loop {
        let mut ready_at: Option<f64> = None;
        let mut refused = false;
        if let Ok(mut stream) = super::page_fetch::stream(&server, "/api/openchamber/events", &headers).await {
            let event_stream = stream.content_type.split(';').next().is_some_and(|value| value.trim().eq_ignore_ascii_case("text/event-stream"));
            if stream.status != 200 || !event_stream {
                refused = (400..500).contains(&stream.status) && stream.status != 408 && stream.status != 429;
            } else {
                let mut decoder = ControlEvents::default();
                loop {
                    let chunk = {
                        let mut next = std::pin::pin!(stream.next());
                        let mut idle = std::pin::pin!(timer(IDLE));
                        poll_fn(|cx| match next.as_mut().poll(cx) {
                            Poll::Ready(chunk) => Poll::Ready(chunk),
                            Poll::Pending => idle.as_mut().poll(cx).map(|_| Err("idle".to_owned())),
                        })
                        .await
                    };
                    let Ok(Some(bytes)) = chunk else { break };
                    let mut dirty = Dirty::default();
                    let mut seen = false;
                    let fed = decoder.feed(&bytes, |event| {
                        if followed(&event.kind) {
                            seen = true;
                            dirty.take(event);
                        }
                        true
                    });
                    if dirty.ready {
                        ready_at = Some(js_sys::Date::now());
                    }
                    if seen {
                        dirty.refresh().await;
                    }
                    if fed.is_err() {
                        break;
                    }
                }
            }
        }
        if ready_at.is_some_and(|ready| js_sys::Date::now() - ready >= 5_000.0) {
            delay = Duration::from_secs(1);
        }
        wait_or_retry(if refused { Duration::from_secs(30) } else { delay }).await;
        delay = (delay * 2).min(Duration::from_secs(30));
    }
}

fn same_tree(a: &str, b: &str) -> bool {
    a == b
        || a.strip_prefix(b).is_some_and(|tail| tail.starts_with('/'))
        || b.strip_prefix(a).is_some_and(|tail| tail.starts_with('/'))
}

/// One connection per Data store. Re-read known scopes at every ready
/// boundary, because the control stream has no replay cursor.
#[cfg(not(target_arch = "wasm32"))]
pub(super) async fn follow(server: Server) {
    let mut delay = Duration::from_secs(1);
    loop {
        let cancel = CancelAttempt(PreviewAbort::new());
        let abort = cancel.0.clone();
        let (send, mut receive) = mpsc::channel(64);
        let client = Client::from_hub(server.clone());
        let worker = blocking(move || {
            client.read_control_events(&Query::default(), &abort, |event| {
                if followed(&event.kind) { send.blocking_send(event).is_ok() } else { !send.is_closed() }
            })
        });
        let mut ready_at = None;
        while let Some(event) = receive.recv().await {
            let mut dirty = Dirty::default();
            dirty.take(event);
            for _ in 1..64 {
                let Ok(event) = receive.try_recv() else { break };
                dirty.take(event);
            }
            if dirty.ready {
                ready_at = Some(Instant::now());
            }
            dirty.refresh().await;
        }
        let result = worker.await;
        drop(cancel);
        if ready_at.is_some_and(|ready| ready.elapsed() >= Duration::from_secs(5)) {
            delay = Duration::from_secs(1);
        }
        let refused = matches!(result, Ok(Err(crate::routes::Error::ControlStatus(status))) if (400..500).contains(&status) && status != 408 && status != 429);
        wait_or_retry(if refused { Duration::from_secs(30) } else { delay }).await;
        delay = (delay * 2).min(Duration::from_secs(30));
    }
}

#[cfg(test)]
mod tests {
    use super::Dirty;
    use crate::routes::ControlEvent;
    use serde_json::json;

    fn event(properties: serde_json::Value) -> ControlEvent {
        ControlEvent { kind: "openchamber:session-metadata".into(), properties }
    }

    #[test]
    fn a_metadata_event_keeps_the_latest_whole_metadata_of_each_session() {
        let mut dirty = Dirty::default();
        dirty.take(event(json!({ "sessionID": "ses_a", "metadata": { "openchamber": { "work": { "state": "open" } } } })));
        dirty.take(event(json!({ "sessionID": "ses_a", "metadata": { "openchamber": { "work": { "state": "done" } } } })));
        assert_eq!(dirty.metadata.len(), 1);
        assert_eq!(dirty.metadata["ses_a"], r#"{"openchamber":{"work":{"state":"done"}}}"#);
    }

    #[test]
    fn a_metadata_event_without_an_object_is_dropped() {
        let mut dirty = Dirty::default();
        dirty.take(event(json!({ "sessionID": "ses_a", "metadata": { "pinned": true } })));
        for properties in [
            json!({ "sessionID": "ses_a" }),
            json!({ "sessionID": "ses_a", "metadata": null }),
            json!({ "sessionID": "ses_a", "metadata": "pinned" }),
            json!({ "sessionID": "ses_a", "metadata": [] }),
            json!({ "sessionID": "", "metadata": {} }),
            json!({ "metadata": {} }),
        ] {
            dirty.take(event(properties));
        }
        assert_eq!(dirty.metadata.len(), 1);
        assert_eq!(dirty.metadata["ses_a"], r#"{"pinned":true}"#);
    }
}
