use std::collections::BTreeSet;
use std::time::{Duration, Instant};

use nsh_core::prelude::{blocking, timer};
use opencode_kit::client::{PreviewAbort, Server};
use tokio::sync::mpsc;

use crate::routes::{Client, ControlEvent, Query};

use super::{Workspace, list_sessions, with_store, workspace};

struct CancelAttempt(PreviewAbort);

impl Drop for CancelAttempt {
    fn drop(&mut self) {
        self.0.abort();
    }
}

#[derive(Default)]
struct Dirty {
    terminals: bool,
    ready: bool,
    settings: bool,
    sessions_without_directory: bool,
    sessions: BTreeSet<String>,
    worktrees: BTreeSet<String>,
}

impl Dirty {
    fn take(&mut self, event: ControlEvent) {
        match event.kind.as_str() {
            "openchamber:terminal-sessions-changed" => self.terminals = true,
            "openchamber:event-stream-ready" => self.ready = true,
            "openchamber:settings-changed" => self.settings = true,
            "openchamber:session-created" | "openchamber:session-archived" => {
                if let Some(directory) = event.properties["directory"].as_str() {
                    self.sessions.insert(directory.to_owned());
                } else if event.kind == "openchamber:session-archived" {
                    self.sessions_without_directory = true;
                }
            }
            "openchamber:worktree-changed" => {
                if let Some(directories) = event.properties["directories"].as_array() {
                    self.worktrees.extend(directories.iter().filter_map(|path| path.as_str().map(str::to_owned)));
                }
            }
            _ => {}
        }
    }

    async fn refresh(self) {
        if self.ready || self.terminals {
            super::workspace::invalidate_terminals();
        }
        let (sessions, git) = workspace::loaded_directories();
        let selected = with_store(|store| store.project.clone());
        let all_sessions = self.ready || self.sessions_without_directory;
        if all_sessions || selected.as_ref().is_some_and(|path| self.sessions.contains(path)) {
            list_sessions();
        }
        if self.ready || self.settings || !self.worktrees.is_empty() {
            let _ = Workspace::load_settings().await;
        }
        for directory in sessions {
            if all_sessions || self.sessions.contains(&directory) {
                let _ = Workspace::load_sessions(directory).await;
            }
        }
        for directory in git {
            if self.ready || self.worktrees.iter().any(|changed| same_tree(&directory, changed)) {
                let _ = Workspace::load_git(directory).await;
            }
        }
    }
}

fn same_tree(a: &str, b: &str) -> bool {
    a == b
        || a.strip_prefix(b).is_some_and(|tail| tail.starts_with('/'))
        || b.strip_prefix(a).is_some_and(|tail| tail.starts_with('/'))
}

/// One connection per Data store. Re-read known scopes at every ready
/// boundary, because the control stream has no replay cursor.
pub(super) async fn follow(server: Server) {
    let mut delay = Duration::from_secs(1);
    loop {
        let cancel = CancelAttempt(PreviewAbort::new());
        let abort = cancel.0.clone();
        let (send, mut receive) = mpsc::channel(64);
        let client = Client::from_hub(server.clone());
        let worker = blocking(move || {
            client.read_control_events(&Query::default(), &abort, |event| {
                match event.kind.as_str() {
                    "openchamber:event-stream-ready"
                    | "openchamber:settings-changed"
                    | "openchamber:terminal-sessions-changed"
                    | "openchamber:session-created"
                    | "openchamber:session-archived"
                    | "openchamber:worktree-changed" => send.blocking_send(event).is_ok(),
                    _ => !send.is_closed(),
                }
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
        timer(if refused { Duration::from_secs(30) } else { delay }).await;
        delay = (delay * 2).min(Duration::from_secs(30));
    }
}
