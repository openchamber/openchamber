//! The data boundary: opencode-kit runs here, against an OpenChamber server,
//! and what the screens show leaves as signals TSX reads.
//!
//! - opencode-kit's threads do the I/O (reads, writes, `/api/event`) and
//!   parse the JSON; each message they hand over wakes one engine task.
//! - That task applies the events to the transcript (opencode-kit's model)
//!   and writes signals, many events per wake.
//! - TSX reads coarse signals: the connection, a project's sessions, which
//!   session is open. They change when a session appears or changes state,
//!   never per streamed token. The open session's rows have a signal of
//!   their own that only the data diagnostics screen reads.
//! - A row's text is a signal only Rust reads: [`MessageText`] binds it to a
//!   `TextView` inside a Rust component, so a token goes from the event
//!   stream to the view with no QuickJS in between.

mod attachments;
mod choices;
mod discover;
mod history_cache;
mod history_tail;
mod read_ahead;
mod history_page;
mod machines;
mod inbox;
mod permissions;
pub(crate) mod live;
mod rows;
mod session_events;
mod streamed_text;
mod text;
mod timing;
mod workspace;
mod control_sync;
#[cfg(target_arch = "wasm32")]
mod leaving;
#[cfg(target_arch = "wasm32")]
pub(crate) mod page_fetch;

use std::cell::RefCell;
use std::collections::{BTreeSet, HashMap, HashSet};
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::Receiver;

use nsh_core::prelude::*;
// `std`'s clocks panic in a page; NSH's work there and are `std`'s elsewhere.
use nsh_core::time::Instant;
use opencode_kit::client::{Incoming, Server};
use opencode_kit::model::{self, Message, SessionInfo, Transcript as KitTranscript};
use serde_json::Value;
use tokio::sync::Notify;

pub use attachments::PromptAttachment;
pub use machines::Machines;
use rows::Row;
use history_page::{PageError, read_page, read_page_retrying};
use history_tail::{Coverage, CursorUpdate, ReadPlan, Window, needs_read};
use streamed_text::{StreamedText, admit_materialization_read};
pub use text::MessageText;
pub use workspace::Workspace;
use timing::Timing;

/// The environment variable naming the OpenChamber server when `connect`
/// is given none.
const SERVER_ENV: &str = "OPENCHAMBER_NSH_SERVER";
/// The environment variable naming the project directory when `connect` is
/// given none.
const PROJECT_ENV: &str = "OPENCHAMBER_NSH_PROJECT";
/// How many of a project's sessions the list reads.
const SESSION_LIMIT: usize = 100;

/// The connection to the OpenChamber server.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct Status {
    /// `idle` (not connected), `connecting`, `open` or `down`.
    pub state: String,
    /// The server's address.
    pub server: String,
    /// The project directory whose sessions are listed.
    pub project: String,
    /// What failed last, empty when nothing did.
    pub error: String,
}

/// A session as the list shows it.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct SessionRow {
    /// The session's id.
    pub id: String,
    /// Its title.
    pub title: String,
    /// When it last changed, in milliseconds since the epoch.
    pub updated: f64,
    /// A turn is running in it.
    pub busy: bool,
    /// The session that started it, for a subagent's session.
    pub parent_id: Option<String>,
    /// Its project's id.
    pub project_id: String,
    /// The directory it runs in.
    pub directory: String,
    /// When it was created, in milliseconds since the epoch.
    pub created: f64,
    /// When it last went idle.
    pub idle: Option<f64>,
    /// When someone last viewed it.
    pub viewed: Option<f64>,
    /// When it was archived.
    pub archived: Option<f64>,
    /// How its last turn ended: `succeeded`, `failed` or `interrupted`.
    pub outcome: Option<String>,
    /// Its agent.
    pub agent: Option<String>,
    /// What its runs cost so far.
    pub cost: f64,
    /// Its model as `provider/model`, when the server names one.
    pub model: Option<String>,
    /// That model's effort variant, when one is set.
    pub variant: Option<String>,
    /// Its metadata as compact JSON (btw, workflow, review and source-session
    /// marks), absent when it has none.
    pub metadata: Option<String>,
    /// It has child sessions (subagents, forks), as far as the list that
    /// read it knows; `Workspace.loadSessions` sets it.
    pub has_children: bool,
}

/// A project's sessions, newest first.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct Sessions {
    /// The sessions.
    pub items: Vec<SessionRow>,
    /// The list has been read at least once.
    pub loaded: bool,
}

/// The open session as the screens read it: which one, and whether its
/// history has been read. Its own signal, apart from [`TranscriptState`]:
/// a signal handed to TSX converts its whole value on every write, and the
/// rows of a long session are thousands of objects.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct OpenTranscript {
    /// The open session's id, empty when none is open.
    pub session: String,
    /// Its messages have been read.
    pub loaded: bool,
    /// A persisted preview is visible while authoritative history is pending.
    pub cache_only: bool,
    /// The first read failed for good, and nothing is shown.
    pub failed: bool,
    /// The server answered that this session no longer exists.
    pub missing: bool,
    /// The server has another page before the loaded history.
    pub has_older: bool,
    /// A request for that page is in flight.
    pub loading_older: bool,
}

/// The open session's rows.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct TranscriptState {
    /// The open session's id, empty when none is open.
    pub session: String,
    /// Its messages, oldest first.
    pub rows: Vec<Row>,
    /// Its messages have been read.
    pub loaded: bool,
}

/// What the engine thread keeps of the connection.
struct Store {
    server: Server,
    project: String,
    project_revision: u64,
    history_cache: history_cache::HistoryCache,
    /// The histories being read before their sessions open, and whether events passed meanwhile.
    reading_ahead: HashMap<String, bool>,
    transcript: Option<KitTranscript>,
    revert: Option<String>,
    /// A boundary which Kit omits (e.g. a context carrier) cuts at the
    /// next displayed message in the server's page.
    revert_cut: Option<String>,
    revert_revision: u64,
    history_ready: bool,
    revert_checked: bool,
    /// IDs removed by a commit, which an already in-flight page can still hold.
    discarded_messages: HashSet<String>,
    /// Cached IDs to reconcile against a fresh page after an unresolved commit.
    revert_reload: Option<HashSet<String>>,
    history_revision: u64,
    paging: HistoryPaging,
    /// Each known session's directory, for a file saved for it.
    directories: HashMap<String, String>,
    /// Sessions the app shows before the server has them.
    uncreated: HashSet<String>,
    /// The open session's steps that were mid-text when the event stream
    /// dropped (opencode-kit's catching-up barrier): their deltas are held
    /// back until whole text arrives. `None` while nothing is caught up.
    gapped: Option<HashSet<String>>,
    texts: HashMap<String, Signal<SharedString>>,
    text_owner: Option<Owner>,
    titles: HashMap<String, String>,
    timing: Timing,
    /// A session list read is in flight; another was asked for meanwhile.
    listing: bool,
    relist: bool,
    /// The session followed beside the open one, for a floating panel.
    side: Option<Side>,
    side_revision: u64,
    side_requested: u64,
}

#[derive(Default)]
struct HistoryPaging {
    coverage: Coverage,
    revert_pending: bool,
    older_cursor: Option<String>,
    preview_ids: HashSet<String>,
    failure: Option<PageError>,
    loading_older: bool,
    tail_requested: u64,
    tail_applied: u64,
    missing_part_read_at: Option<Instant>,
    streamed: StreamedText,
}

/// A session the engine follows beside the open one (a /btw fork the
/// composer's panel shows): its history, events and revert state are scoped
/// independently from the open session.
#[derive(Default)]
struct Side {
    coverage: Coverage,
    history_ready: bool,
    tail_applied: u64,
    missing_part_read_at: Option<Instant>,
    streamed: StreamedText,
    transcript: KitTranscript,
    /// As [`Store::gapped`], for the side session's steps.
    gapped: Option<HashSet<String>>,
    revert: Option<String>,
    revert_revision: u64,
    discarded: HashSet<String>,
    reload: Option<HashSet<String>>,
}

thread_local! {
    static STORE: RefCell<Option<Store>> = const { RefCell::new(None) };
}

fn with_store<R>(f: impl FnOnce(&mut Store) -> R) -> Option<R> {
    STORE.with(|store| store.borrow_mut().as_mut().map(f))
}

/// The OpenChamber server `Data.connect` connected to, with its credential.
pub(crate) fn hub() -> Option<Server> {
    with_store(|store| store.server.clone())
}

/// When opencode-kit's threads first woke the engine since its last drain,
/// in nanoseconds after [`epoch`], 0 when nothing waits.
static WOKEN_AT: AtomicU64 = AtomicU64::new(0);

fn epoch() -> Instant {
    static EPOCH: std::sync::OnceLock<Instant> = std::sync::OnceLock::new();
    *EPOCH.get_or_init(Instant::now)
}

fn nanos(at: Instant) -> u64 {
    at.saturating_duration_since(epoch()).as_nanos().max(1) as u64
}

fn now_ms() -> i64 {
    nsh_core::time::unix_ms() as i64
}

/// OpenCode's data through the OpenChamber server.
#[module]
pub struct Data;

#[module]
impl Data {
    /// Connects to the OpenChamber server at `server` and lists the sessions
    /// of `project` (a directory); either defaults to the environment's
    /// `OPENCHAMBER_NSH_SERVER` and `OPENCHAMBER_NSH_PROJECT`. A second call
    /// does nothing. `token`, when given, is an OpenChamber client token
    /// (`oc_client_...`) sent as `Authorization: Bearer` on every request.
    pub fn connect(server: Option<String>, project: Option<String>, token: Option<String>, _cx: &mut ModuleCx) {
        connect_to(server, project, token, false);
    }

    /// Whether the environment names a server (`OPENCHAMBER_NSH_SERVER`),
    /// which then wins over the app's own one.
    pub fn has_configured_server() -> bool {
        std::env::var(SERVER_ENV).is_ok_and(|server| !server.trim().is_empty())
    }

    /// Connects to the app's own server at `server`, with the bearer the
    /// server service holds for that origin only.
    pub fn connect_sidecar(server: String, _cx: &mut ModuleCx) {
        connect_to(Some(server), None, None, true);
    }

    /// Shows that the app's own server could not start.
    pub fn sidecar_unavailable(_cx: &mut ModuleCx) {
        global::<Status>().set(Status {
            state: "error".into(),
            error: "The local OpenChamber server could not start".into(),
            ..Status::default()
        });
    }

    /// Asks the server again now instead of after the streams' waits: signing
    /// in made it answer. Streams that are up stay as they are.
    pub fn reconnect(_cx: &mut ModuleCx) {
        Server::wake_reconnects();
        control_sync::RETRY.notify_one();
    }

    /// The connection's state.
    pub fn status(_cx: &mut ModuleCx) -> Signal<Status> {
        global::<Status>()
    }

    /// The project's sessions, newest first.
    pub fn sessions(_cx: &mut ModuleCx) -> Signal<Sessions> {
        global::<Sessions>()
    }

    /// The open session and its history loading state, independent of the rows.
    pub fn transcript(_cx: &mut ModuleCx) -> Signal<OpenTranscript> {
        global::<OpenTranscript>()
    }

    /// The open session's rows; each row's text is drawn by `MessageText`.
    /// Every change converts all the rows for TSX: for the data diagnostics
    /// screen, not for a screen that stays up while a session streams.
    pub fn transcript_rows(_cx: &mut ModuleCx) -> Signal<TranscriptState> {
        global::<TranscriptState>()
    }

    /// Opens session `id`: reads its latest messages and follows its events.
    pub fn open_session(id: String, _cx: &mut ModuleCx) {
        open(id);
    }

    /// The settled end of a session held in memory, for the next visit's first paint.
    pub fn cacheable_history(session: String, _cx: &mut ModuleCx) -> history_cache::CacheableHistory {
        with_store(|store| store.cacheable_history(&session)).unwrap_or_default()
    }

    /// Shows what `cacheable_history` kept while the first read is out.
    pub fn seed_cached_history(session: String, bytes: Vec<u8>, _cx: &mut ModuleCx) -> bool {
        let wanted = |store: &Store| !store.history_ready && store.revert.is_none()
            && store.transcript.as_ref().is_some_and(|t| t.session == session && t.messages.is_empty());
        if with_store(|store| wanted(store)) != Some(true) { return false; }
        let Some(messages) = model::preview::decode(&bytes).filter(|messages| !messages.is_empty()) else { return false };
        with_store(|store| {
            store.paging.preview_ids = messages.iter().map(|message| message.id().to_owned()).collect();
            if let Some(transcript) = store.transcript.as_mut() { transcript.merge(messages); }
        });
        Drain { changed_from: Some(0), ..Drain::default() }.publish();
        true
    }

    /// Reads the end of a session likely to be opened next, so that opening it shows its history at once.
    /// Does nothing for one already held. Settles when the read is over, whatever became of it.
    pub async fn read_ahead(session: String) {
        read_ahead::read(session).await;
    }

    /// Prepends one older page to the open session. Duplicate clicks and
    /// requests for a session that has already been left do nothing.
    pub async fn load_older(session: String) -> Result<(), String> {
        load_older_history(session).await
    }

    /// Follows session `id` beside the open one: reads its latest messages
    /// and applies its events, for the side store (`Transcript.openSide`).
    /// Following another replaces it; the open session is untouched.
    pub fn follow_side(id: String, _cx: &mut ModuleCx) {
        follow_side(id);
    }

    /// Stops following the side session and empties its store.
    pub fn close_side(_cx: &mut ModuleCx) {
        with_store(|store| store.select_side_history(None));
        history_cache::schedule_expiry();
        permissions::refresh(permissions::Slot::Side, true);
        crate::transcript::store::store_of(crate::transcript::store::Slot::Side).borrow_mut().close();
    }

    /// Opens session `id` under the name the app gave it, before the server has it: an empty,
    /// complete history. Nothing about it is read until `register_session` says it exists.
    pub fn open_new_session(id: String, directory: String, _cx: &mut ModuleCx) {
        with_store(|store| {
            store.uncreated.insert(id.clone());
            store.directories.insert(id.clone(), directory);
        });
        open(id);
    }

    /// Records `directory` for session `id` and reads the session list again.
    pub fn register_session(id: String, directory: String, _cx: &mut ModuleCx) {
        register(id, directory);
    }

    /// The open session's prompts the server has not delivered.
    pub fn inbox(_cx: &mut ModuleCx) -> Signal<inbox::InboxPrompts> {
        global()
    }

    /// Pending permission requests and active replies for the open session.
    pub fn permissions(_cx: &mut ModuleCx) -> Signal<permissions::PermissionAsks> {
        global()
    }

    /// Pending permission requests and active replies for the side session
    /// (`followSide`).
    pub fn side_permissions(_cx: &mut ModuleCx) -> Signal<permissions::PermissionAsks> {
        permissions::asks(permissions::Slot::Side)
    }

    /// Bumped when a form of the side session appears or settles (and on
    /// follow and reconnect): the panel reads the fork's forms again then.
    pub fn side_forms(_cx: &mut ModuleCx) -> Signal<u32> {
        side_forms()
    }

    /// Replies to an outstanding request in the open or the side session;
    /// `note` tells the agent why it was refused.
    pub async fn respond_permission(session: String, id: String, reply: String, note: Option<String>) -> Result<(), String> {
        permissions::respond(session, id, reply, note).await
    }

    /// Sends `text` and its `attachments` to session `session` as a prompt,
    /// waiting for the server to accept it; an error means it did not.
    /// `agent` and `model` (`provider/model`, with its effort `variant`)
    /// switch the session first; absent, they stay as they are. Each of
    /// `synthetic` goes before it as a synthetic text part the model reads
    /// and the transcript does not show as typed (React's `synthetic`
    /// additional parts, such as a session goal's intro).
    pub async fn prompt(
        session: String,
        text: String,
        attachments: Vec<PromptAttachment>,
        agent: Option<String>,
        model: Option<String>,
        variant: Option<String>,
        synthetic: Option<Vec<String>>,
    ) -> Result<(), String> {
        let (server, project, directory) = with_store(|store| {
            (store.server.clone(), store.project.clone(), store.directories.get(&session).cloned())
        })
        .ok_or("not connected")?;
        let directory = directory.unwrap_or(project);
        let model = choices::model_ref(model, variant)?;
        let files = attachments::files(&server, &directory, attachments).await?;
        let prompt = opencode_kit::prompt::Prompt { text, files, agent: agent.filter(|a| !a.is_empty()), model, ..Default::default() };
        let synthetic = synthetic.unwrap_or_default().into_iter().filter(|text| !text.trim().is_empty()).collect();
        send_prompt(server, session, prompt, synthetic).await
    }

    /// Stops what `session` is working on (OpenCode's `POST /session/:id/interrupt`, as React's Stop).
    pub async fn abort(session: String) -> Result<(), String> {
        let server = with_store(|store| store.server.clone()).ok_or("not connected")?;
        if session.is_empty() {
            return Err("no session to stop".into());
        }
        hub_write(server, "POST", format!("/api/session/{}/interrupt", encode(&session)), None).await.map(|_| ())
    }

    /// Starts a session in `directory` (the connected project when absent)
    /// with `text` and its `attachments` as its first prompt, with `agent`
    /// and `model` as `prompt` takes them, and opens it; resolves with its id.
    pub async fn start(
        text: String,
        attachments: Vec<PromptAttachment>,
        directory: Option<String>,
        agent: Option<String>,
        model: Option<String>,
        variant: Option<String>,
        metadata: Option<String>,
    ) -> Result<String, String> {
        let (server, project) = with_store(|store| (store.server.clone(), store.project.clone())).ok_or("not connected")?;
        // `metadata` is the session's OpenChamber metadata as JSON text (draftSessionMetadata:
        // `{ openchamber: { lead, project_context_pins } }`), stored on the session it creates.
        let metadata: Option<Value> = match metadata.filter(|m| !m.trim().is_empty()) {
            Some(text) => Some(serde_json::from_str(&text).map_err(|e| format!("session metadata is not JSON: {e}"))?),
            None => None,
        };
        let directory = directory.filter(|d| !d.is_empty()).unwrap_or(project);
        if directory.is_empty() {
            return Err("choose a project for the new session".into());
        }
        let model = choices::model_ref(model, variant)?;
        let files = attachments::files(&server, &directory, attachments).await?;
        let prompt = opencode_kit::prompt::Prompt { text, files, agent: agent.filter(|a| !a.is_empty()), model, ..Default::default() };
        let made = start_session(server, directory.clone(), metadata, prompt).await?;
        let id = made.id.to_string();
        register(id.clone(), directory);
        open(id.clone());
        Ok(id)
    }

    /// Finds the OpenChamber server this machine's desktop app runs, from its
    /// settings file (read only), and signs in when it has a UI password.
    pub async fn discover_local() -> Result<discover::LocalServer, String> {
        #[cfg(not(target_arch = "wasm32"))]
        { off_thread(discover::find).await? }
        #[cfg(target_arch = "wasm32")]
        { Err("local server discovery is unavailable in a browser".into()) }
    }

    pub fn local_linux_native_frame() -> bool {
        discover::linux_native_frame()
    }

    /// Lists the sessions of `project` (every project when empty) from now
    /// on, without reconnecting; the open session stays open.
    pub fn switch_project(project: Option<String>, _cx: &mut ModuleCx) {
        if select_list_project(project.unwrap_or_default()) {
            list_sessions();
        }
    }

    /// The primary agents and enabled models of `directory` (the connected
    /// project when absent), for the composer's pickers.
    pub async fn choices(directory: Option<String>) -> Result<choices::Choices, String> {
        let (server, project) = with_store(|store| (store.server.clone(), store.project.clone())).ok_or("not connected")?;
        let directory = directory.filter(|d| !d.is_empty()).unwrap_or(project);
        let agents = hub_get(&server, &folder_route("/api/agent", &directory)).await?;
        let models = hub_get(&server, &folder_route("/api/model", &directory)).await?;
        Ok(choices::Choices { agents: choices::agents(&agents), models: choices::models(&models) })
    }

    /// How long streamed tokens took from opencode-kit's event thread to the
    /// views, per engine wake that carried text (the latest 4096).
    pub fn timing() -> Timing {
        with_store(|store| store.timing.clone()).unwrap_or_default()
    }

    /// Forgets the timing samples taken so far.
    pub fn reset_timing() {
        with_store(|store| store.timing = Timing::default());
    }
}

/// Legacy diagnostic row text, scoped to the current open transcript.
pub(crate) fn text_signal(id: &str) -> Signal<SharedString> {
    with_store(|store| {
        if let Some(text) = store.texts.get(id) {
            return *text;
        }
        let initial = store.transcript.as_ref()
            .and_then(|t| t.messages.iter().find(|m| m.id() == id))
            .map(|message| SharedString::from(rows::text(message)))
            .unwrap_or_default();
        let owner = store.text_owner.get_or_insert_with(Owner::detached);
        let made = owner.run(|| signal(initial));
        store.texts.insert(id.to_owned(), made);
        made
    }).unwrap_or_else(|| signal(SharedString::default()))
}

fn connect_to(server: Option<String>, project: Option<String>, token: Option<String>, sidecar: bool) {
    if with_store(|_| ()).is_some() {
        return;
    }
    let server = server.or_else(|| std::env::var(SERVER_ENV).ok()).unwrap_or_default();
    let project = project.or_else(|| std::env::var(PROJECT_ENV).ok()).unwrap_or_default();
    let status = global::<Status>();
    if server.is_empty() {
        status.set(Status { state: "idle".into(), error: format!("no server: set {SERVER_ENV}"), ..Status::default() });
        return;
    }
    #[cfg(target_arch = "wasm32")]
    leaving::watch();
    status.set(Status { state: "connecting".into(), server: server.clone(), project: project.clone(), error: String::new() });
    let client = if sidecar {
        match sidecar_client(&server) {
            Ok(client) => client,
            Err(error) => {
                fail(error);
                return;
            }
        }
    } else {
        match token.as_deref().map(str::trim).filter(|token| !token.is_empty()) {
            Some(token) => Server::new(&server).with_authorization(&format!("Bearer {token}")),
            None => Server::new(&server),
        }
    };
    #[cfg(target_arch = "wasm32")]
    let client = client.with_openchamber_websocket();
    let notify = Arc::new(Notify::new());
    // opencode-kit's `Waker` (rune-core's), called from its threads.
    let wake: Arc<dyn Fn() + Send + Sync> = {
        let notify = notify.clone();
        Arc::new(move || {
            let _ = WOKEN_AT.compare_exchange(0, nanos(Instant::now()), Ordering::AcqRel, Ordering::Relaxed);
            notify.notify_one();
        })
    };
    let (_requests, _writes, inbox) = opencode_kit::client::connect(client.clone(), wake);
    STORE.with(|store| {
        *store.borrow_mut() = Some(Store {
            server: client,
            project,
            project_revision: 0,
            history_cache: Default::default(),
            reading_ahead: Default::default(),
            transcript: None,
            revert: None,
            revert_cut: None,
            revert_revision: 0,
            history_ready: false,
            revert_checked: false,
            discarded_messages: HashSet::new(),
            revert_reload: None,
            history_revision: 0,
            paging: HistoryPaging::default(),
            directories: HashMap::new(),
            uncreated: HashSet::new(),
            gapped: None,
            texts: HashMap::new(),
            text_owner: None,
            titles: HashMap::new(),
            timing: Timing::default(),
            listing: false,
            relist: false,
            side: None,
            side_revision: 0,
            side_requested: 0,
        })
    });
    list_sessions();
    spawn(pump(inbox, notify));
    if let Some(server) = with_store(|store| store.server.clone()) {
        spawn(control_sync::follow(server));
    }
}

#[cfg(feature = "desktop-sidecar-bearer")]
fn sidecar_client(origin: &str) -> Result<Server, &'static str> {
    let token = crate::server_service::local_client_token(origin).ok_or("The local OpenChamber server is not ready")?;
    let approved = origin.to_owned();
    Server::from_loopback_bearer(origin, &token, move || crate::server_service::local_ready(&approved))
}

#[cfg(not(feature = "desktop-sidecar-bearer"))]
fn sidecar_client(_origin: &str) -> Result<Server, &'static str> {
    Err("This build does not carry the local OpenChamber server")
}

/// Records a session's directory so prompts and permissions address it, then reads the session list again.
fn register(id: String, directory: String) {
    if id.is_empty() {
        return;
    }
    let shown = with_store(|store| {
        let shown = store.uncreated.remove(&id) && store.transcript.as_ref().is_some_and(|t| t.session == id);
        if !directory.is_empty() {
            store.directories.insert(id, directory);
            store.prune_history_cache(Instant::now());
        }
        shown
    });
    if shown == Some(true) {
        permissions::refresh(permissions::Slot::Open, false);
        inbox::refresh(false);
    }
    list_sessions();
}

/// Writes [`OpenTranscript`] when it changes: a global notifies on every
/// write, and each notice reaches every TSX reader.
fn set_open_transcript(next: OpenTranscript) {
    let open = global::<OpenTranscript>();
    if open.with_untracked(|open| *open != next) {
        open.set(next);
    }
}

fn publish_open_transcript() {
    if let Some(Some(open)) = with_store(|store| {
        let session = store.transcript.as_ref()?.session.clone();
        let authoritative = store.history_ready && store.revert_checked;
        let cache_only = !store.paging.preview_ids.is_empty();
        Some(OpenTranscript {
            session,
            loaded: authoritative || cache_only,
            cache_only,
            failed: !authoritative && store.paging.failure.is_some(),
            missing: store.paging.failure.as_ref().is_some_and(|error| error.missing),
            has_older: authoritative && store.paging.older_cursor.is_some() && store.revert_reload.is_none(),
            loading_older: store.paging.loading_older,
        })
    }) {
        set_open_transcript(open);
    }
}

/// The workspace sidebar also knows sessions outside the selected data project's list.
fn remember_history_directory(id: &str) {
    let missing = with_store(|store| store.directories.get(id).is_none_or(String::is_empty));
    if missing == Some(true) && let Some(directory) = workspace::loaded_session_directory(id) {
        with_store(|store| store.directories.insert(id.to_owned(), directory));
    }
}

/// Publishes retained history in the same turn as the session selection.
fn open(id: String) {
    remember_history_directory(&id);
    let selected = with_store(|store| {
        let switched = store.transcript.as_ref().is_none_or(|t| t.session != id);
        let mut warm = store.select_main_history(id.clone());
        if store.uncreated.contains(&id) {
            store.history_ready = true;
            store.revert_checked = true;
            warm = true;
        }
        let previous_texts = if switched {
            store.texts.clear();
            store.text_owner.take()
        } else {
            None
        };
        let read = needs_read(warm && store.revert_checked, &store.paging.coverage)
            || store.paging.revert_pending || store.revert_reload.is_some();
        (warm, read, previous_texts)
    });
    let (warm, read) = if let Some((warm, read, previous_texts)) = selected {
        if let Some(owner) = previous_texts {
            nsh_core::element::after_render(move || owner.dispose());
        }
        Drain { changed_from: Some(0), ..Drain::default() }.publish();
        history_cache::schedule_expiry();
        (warm, read)
    } else {
        set_open_transcript(OpenTranscript { session: id.clone(), ..OpenTranscript::default() });
        global::<TranscriptState>().set(TranscriptState { session: id, rows: Vec::new(), loaded: false });
        (false, false)
    };
    if read {
        reread_open_session();
        refresh_open_revert(warm);
    }
    permissions::refresh(permissions::Slot::Open, true);
    inbox::refresh(true);
}

/// Follows `id` beside the open session and refreshes its latest messages.
fn follow_side(id: String) {
    if id.is_empty() {
        return;
    }
    remember_history_directory(&id);
    let read = with_store(|store| {
        let already_followed = store.side.as_ref().is_some_and(|side| side.transcript.session == id);
        store.select_side_history(Some(id));
        // The panel's explicit refetch calls followSide again for the same ID.
        already_followed || store.side.as_ref().is_some_and(|side| needs_read(side.history_ready, &side.coverage))
    });
    history_cache::schedule_expiry();
    live::mirror_side(0);
    if read == Some(true) {
        reread_side();
    } else {
        refresh_side_revert();
    }
    permissions::refresh(permissions::Slot::Side, true);
    bump_side_forms();
}

thread_local! {
    static SIDE_FORMS: Signal<u32> = Owner::detached().run(|| signal(0_u32));
}

fn side_forms() -> Signal<u32> {
    SIDE_FORMS.with(|forms| *forms)
}

fn bump_side_forms() {
    side_forms().update(|revision| *revision = revision.wrapping_add(1));
}

/// The session a form event is about: `form.created` carries the form, `form.settled` its ids.
fn form_session(data: &Value) -> Option<&str> {
    data["sessionID"].as_str().or_else(|| data.pointer("/form/sessionID").and_then(Value::as_str))
}

/// Read through the same page path on both platforms. The Kit request
/// worker's side answer carries only a session ID: it cannot distinguish
/// A → B → A or close → reopen while a request for A is still in flight.
fn refresh_side_revert() {
    let Some((server, session, visit, revision)) = with_store(|store| {
        let side = store.side.as_mut()?;
        side.revert_revision += 1;
        Some((store.server.clone(), side.transcript.session.clone(), store.side_revision, side.revert_revision))
    }).flatten() else { return };
    spawn(async move {
        let path = format!("/api/session/{}", encode(&session));
        let Ok(value) = hub_get(&server, &path).await else { return };
        let info = value.get("data").unwrap_or(&value);
        if info["id"].as_str() != Some(session.as_str()) { return; }
        let marker = info.pointer("/revert/messageID").or_else(|| info.pointer("/revert/messageId"))
            .and_then(Value::as_str).filter(|id| !id.is_empty()).map(str::to_owned);
        let changed = with_store(|store| {
            if store.side_revision != visit { return false; }
            let Some(side) = store.side.as_mut().filter(|side| side.revert_revision == revision) else { return false };
            if side.revert == marker { return false; }
            side.revert = marker;
            true
        });
        if changed == Some(true) { live::mirror_side(0); }
    });
}

fn reread_side() {
    refresh_side_revert();
    let Some((server, id, revision, ticket, plan)) = with_store(|store| {
        let side = store.side.as_ref()?;
        let id = side.transcript.session.clone();
        let plan = ReadPlan::new(&side.transcript, side.history_ready, &side.coverage, side.streamed.epoch());
        store.side_requested += 1;
        Some((store.server.clone(), id, store.side_revision, store.side_requested, plan))
    }).flatten() else { return };
    spawn(async move {
        let result = history_tail::read_window(server, &id, &plan, || {
            with_store(|store| store.side_revision == revision && store.side_requested == ticket) == Some(true)
        }).await;
        let applied = with_store(|store| store.apply_side_window(&id, revision, ticket, plan, result));
        match applied {
            Some(Ok(true)) => live::mirror_side(0),
            Some(Err(error)) => fail(error),
            _ => {}
        }
        if with_store(|store| store.side.as_mut().is_some_and(|side| side.streamed.take_reread())) == Some(true) { reread_side(); }
    });
}

const TAIL_PAGE_SIZE: usize = 100;
const OLDER_PAGE_SIZE: usize = 100;

fn history_path(session: &str, before: Option<&str>) -> String {
    match before {
        Some(cursor) => page_path(session, OLDER_PAGE_SIZE, cursor),
        None => format!("/api/session/{}/message?limit={TAIL_PAGE_SIZE}&order=desc", encode(session)),
    }
}

fn page_path(session: &str, limit: usize, cursor: &str) -> String {
    format!("/api/session/{}/message?limit={limit}&cursor={}", encode(session), encode(cursor))
}

fn older_cursor(page: &model::WireMessagePage, limit: usize) -> Option<String> {
    // OpenCode returns a cursor even on a short last page. Count wire
    // records, since Kit can omit entries from the displayed messages.
    (page.stubs.len() >= limit).then(|| page.next_cursor.clone()).flatten().filter(|cursor| !cursor.is_empty())
}

const HISTORY_TURN_ALIGNMENT_EXTRA_PAGES: usize = 2;

async fn read_aligned_older_history(
    server: Server, session: &str, cursor: &str, revision: u64,
) -> Result<model::WireMessagePage, PageError> {
    let is_current = || with_store(|store| store.is_open_history(session, revision)).unwrap_or(false);
    let mut page = read_page_retrying(&server, &history_path(session, Some(cursor)), &is_current).await?;
    let mut visited = HashSet::from([cursor.to_owned()]);
    let mut extra = 0;
    loop {
        let Some(next) = older_cursor(&page, OLDER_PAGE_SIZE) else {
            page.next_cursor = None;
            return Ok(page);
        };
        if !visited.insert(next.clone()) || page.stubs.is_empty() {
            return Err("Session history pagination made no progress".into());
        }
        if !is_current() || page.messages.is_empty() || matches!(page.messages.first(), Some(Message::User { .. }))
            || (extra >= HISTORY_TURN_ALIGNMENT_EXTRA_PAGES && page.messages.iter().any(|message| matches!(message, Message::User { .. })))
        {
            return Ok(page);
        }
        let mut older = read_page_retrying(&server, &history_path(session, Some(&next)), &is_current).await?;
        let continuation = older_cursor(&older, OLDER_PAGE_SIZE);
        if older.messages.is_empty() && continuation.is_some() {
            return Err("Session history pagination made no progress".into());
        }
        older.messages.append(&mut page.messages);
        page.stubs.append(&mut older.stubs);
        page.messages = older.messages;
        page.next_cursor = continuation;
        extra += 1;
    }
}

async fn load_older_history(session: String) -> Result<(), String> {
    let Some((server, revision, cursor)) = with_store(|store| {
        if store.transcript.as_ref()?.session != session
            || !store.history_ready || !store.revert_checked
            || store.revert_reload.is_some() || store.paging.loading_older
        {
            return None;
        }
        let cursor = store.paging.older_cursor.clone()?;
        store.paging.loading_older = true;
        Some((store.server.clone(), store.history_revision, cursor))
    }).flatten() else { return Ok(()) };

    publish_open_transcript();
    let result = read_aligned_older_history(server, &session, &cursor, revision).await;
    let Some(result) = with_store(|store| {
        if !store.is_open_history(&session, revision) {
            store.release_detached_page(&session, result.as_ref().ok());
            return None;
        }
        store.paging.loading_older = false;
        Some(result.map_err(String::from).and_then(|page| store.prepend_history(page, &cursor)))
    }).flatten() else { return Ok(()) };
    if matches!(result, Ok(true)) {
        Drain { changed_from: Some(0), prepended: true, ..Drain::default() }.publish();
    } else {
        publish_open_transcript();
    }
    result.map(|_| ())
}

/// A write to the hub (`Server::write`); its answer's JSON.
#[cfg(not(target_arch = "wasm32"))]
pub(crate) async fn hub_write(server: Server, method: &'static str, path: String, body: Option<Value>) -> Result<Value, String> {
    off_thread(move || server.write(method, &path, body).map_err(|error| error.to_string())).await?
}

/// In a page through the browser's own `fetch` (`page_fetch`), so the page
/// is not held while the hub answers.
#[cfg(target_arch = "wasm32")]
pub(crate) async fn hub_write(server: Server, method: &'static str, path: String, body: Option<Value>) -> Result<Value, String> {
    page_fetch::json(&server, method, &path, body.map(|body| body.to_string().into_bytes()), std::time::Duration::from_secs(15)).await
}

/// Sends `prompt` to `session` after the `synthetic` text parts, its agent
/// and model switches first, and waits for the server to admit it
/// (`Server::send`).
#[cfg(not(target_arch = "wasm32"))]
async fn send_prompt(server: Server, session: String, prompt: opencode_kit::prompt::Prompt, synthetic: Vec<String>) -> Result<(), String> {
    off_thread(move || {
        for text in synthetic {
            server.write("POST", &synthetic_path(&session), Some(synthetic_body(text))).map_err(|error| error.to_string())?;
        }
        server.send(&session, &prompt).map(|_| ()).map_err(|error| error.to_string())
    })
    .await?
}

fn synthetic_path(session: &str) -> String {
    format!("/api/session/{}/synthetic", encode(session))
}

/// A synthetic text part as React admits one (`session.synthetic`): its own
/// message, which starts no turn.
fn synthetic_body(text: String) -> Value {
    serde_json::json!({ "id": opencode_kit::client::message_id(), "text": text, "resume": false })
}

/// `Server::send`'s requests through the browser's own `fetch`, after the
/// `synthetic` parts: the agent and model switches, then the prompt, taken
/// only on an answer naming a message.
#[cfg(target_arch = "wasm32")]
async fn send_prompt(server: Server, session: String, prompt: opencode_kit::prompt::Prompt, synthetic: Vec<String>) -> Result<(), String> {
    for text in synthetic {
        hub_write(server.clone(), "POST", synthetic_path(&session), Some(synthetic_body(text))).await?;
    }
    if let Some(agent) = &prompt.agent {
        hub_write(server.clone(), "POST", format!("/api/session/{session}/agent"), Some(serde_json::json!({ "agent": agent }))).await?;
    }
    if let Some(m) = &prompt.model {
        let mut choice = serde_json::json!({ "id": m.id, "providerID": m.provider });
        if !m.variant.is_empty() && m.variant != "default" {
            choice["variant"] = m.variant.clone().into();
        }
        hub_write(server.clone(), "POST", format!("/api/session/{session}/model"), Some(serde_json::json!({ "model": choice }))).await?;
    }
    post_prompt(&server, &session, &prompt).await
}

#[cfg(target_arch = "wasm32")]
async fn post_prompt(server: &Server, session: &str, prompt: &opencode_kit::prompt::Prompt) -> Result<(), String> {
    let body = prompt.body_bytes();
    let path = format!("/api/session/{session}/prompt");
    // opencode-kit's admission cap: 15 s plus a second per 256 KiB of body.
    let timeout = std::time::Duration::from_secs(15 + body.len() as u64 / (256 << 10));
    let answer = page_fetch::json(server, "POST", &path, Some(body), timeout).await?;
    match (answer["data"]["id"].as_str(), prompt.id.as_deref()) {
        (Some(got), Some(want)) if got != want => Err(format!("POST {path}: the server named message {got}, not {want}")),
        (Some(_), _) => Ok(()),
        (None, _) => Err(format!("POST {path}: the server's answer names no message")),
    }
}

/// Creates a session in `directory` with `metadata` and admits `prompt` as
/// its first.
#[cfg(not(target_arch = "wasm32"))]
async fn start_session(server: Server, directory: String, metadata: Option<Value>, prompt: opencode_kit::prompt::Prompt) -> Result<SessionInfo, String> {
    off_thread(move || -> Result<SessionInfo, String> {
        let info = match metadata {
            Some(metadata) => {
                let body = serde_json::json!({ "location": { "directory": opencode_directory(&directory) }, "metadata": metadata });
                let reply = server.write("POST", "/api/session", Some(body)).map_err(|e| e.to_string())?;
                let info = model::parse_session(reply.get("data").unwrap_or(&reply));
                if info.id.is_empty() {
                    return Err("the server created no session".into());
                }
                info
            }
            None => server.create_session(&directory).map_err(|e| e.to_string())?,
        };
        server.send(&info.id, &prompt).map_err(|e| e.to_string())?;
        Ok(info)
    })
    .await?
}

#[cfg(target_arch = "wasm32")]
async fn start_session(server: Server, directory: String, metadata: Option<Value>, prompt: opencode_kit::prompt::Prompt) -> Result<SessionInfo, String> {
    let mut body = serde_json::json!({ "location": { "directory": opencode_directory(&directory) } });
    if let Some(metadata) = metadata {
        body["metadata"] = metadata;
    }
    let reply = hub_write(server.clone(), "POST", "/api/session".into(), Some(body)).await?;
    let info = model::parse_session(reply.get("data").unwrap_or(&reply));
    if info.id.is_empty() {
        return Err("the server created no session".into());
    }
    send_prompt(server, info.id.to_string(), prompt, Vec::new()).await?;
    Ok(info)
}

fn fail(error: impl Into<String>) {
    global::<Status>().update(|s| s.error = error.into());
}

#[cfg(not(target_arch = "wasm32"))]
async fn hub_get(server: &Server, path: &str) -> Result<Value, String> {
    let (server, path) = (server.clone(), path.to_owned());
    off_thread(move || server.get(&path).map_err(|error| error.to_string())).await?
}

#[cfg(target_arch = "wasm32")]
async fn hub_get(server: &Server, path: &str) -> Result<Value, String> {
    page_fetch::json(server, "GET", path, None, std::time::Duration::from_secs(30)).await
}

/// `directory` as OpenCode takes it: it finds a Windows network share only by
/// its backslashes.
fn opencode_directory(directory: &str) -> String {
    let share = directory.starts_with("//") && !directory.starts_with("///") && directory.len() > 2;
    if share { directory.replace('/', "\\") } else { directory.to_owned() }
}

/// The query that names `directory` to OpenCode's folder-scoped routes. They
/// ignore a plain `directory` and answer for the server's home folder.
fn location_query(directory: &str) -> String {
    format!("location%5Bdirectory%5D={}", encode(&opencode_directory(directory)))
}

fn folder_route(path: &str, directory: &str) -> String {
    if directory.is_empty() { path.to_owned() } else { format!("{path}?{}", location_query(directory)) }
}

fn parse_project_sessions(response: Value) -> Result<Vec<SessionInfo>, String> {
    if !response.get("data").unwrap_or(&response).is_array() {
        return Err("session page has no data array".into());
    }
    Ok(model::parse_sessions(&response))
}

async fn read_project_sessions(server: Server, path: String) -> Result<Vec<SessionInfo>, String> {
    hub_get(&server, &path).await.and_then(parse_project_sessions)
}

fn select_list_project(project: String) -> bool {
    let changed = with_store(|store| {
        if store.project == project {
            return false;
        }
        store.project = project.clone();
        store.project_revision += 1;
        true
    });
    if changed != Some(true) {
        return false;
    }
    batch(|| {
        global::<Status>().update(|status| status.project = project);
        global::<Sessions>().set(Sessions::default());
    });
    true
}

/// Reads the project's sessions again, at most one read at a time.
fn list_sessions() {
    let Some((server, project, revision)) = with_store(|store| {
        if store.listing {
            store.relist = true;
            return None;
        }
        store.listing = true;
        Some((store.server.clone(), store.project.clone(), store.project_revision))
    })
    .flatten() else {
        return;
    };
    let started = workspace::read_mark();
    spawn(async move {
        let mut path = format!("/api/session?parentID=null&archived=false&order=desc&limit={SESSION_LIMIT}");
        if !project.is_empty() {
            path.push_str("&directory=");
            path.push_str(&encode(&project));
        }
        let read = read_project_sessions(server, path).await;
        if finish_project_sessions(revision, started, read) {
            list_sessions();
        }
    });
}

fn finish_project_sessions(revision: u64, started: workspace::ReadMark, read: Result<Vec<SessionInfo>, String>) -> bool {
    let Some((current, again)) = with_store(|store| {
        store.listing = false;
        (store.project_revision == revision, std::mem::take(&mut store.relist))
    }) else {
        return false;
    };
    if !current {
        return again;
    }
    match read {
        Ok(list) => {
            with_store(|store| {
                store.titles = list.iter().map(|info| (info.id.to_string(), info.title.to_string())).collect();
                for info in &list {
                    if !info.directory.is_empty() {
                        store.directories.insert(info.id.to_string(), info.directory.to_string());
                    }
                }
                store.prune_history_cache(Instant::now());
            });
            // A global notifies on every write, and each write converts the whole list for TSX:
            // a read that changed nothing (a relist on a session's step) writes nothing.
            let mut next = Sessions { items: list.iter().map(session_row).collect(), loaded: true };
            workspace::reconcile_metadata(&mut next.items, started);
            let sessions = global::<Sessions>();
            if sessions.with_untracked(|current| *current != next) {
                sessions.set(next);
            }
        }
        Err(e) => fail(e),
    }
    again
}

fn session_row(info: &SessionInfo) -> SessionRow {
    SessionRow {
        id: info.id.to_string(),
        title: info.title.to_string(),
        updated: info.updated as f64,
        busy: match (info.busy.get(), info.idle.get()) {
            (Some(busy), Some(idle)) => idle < busy,
            (Some(_), None) => true,
            _ => false,
        },
        parent_id: info.parent.as_deref().map(str::to_owned),
        project_id: info.project.as_str().to_owned(),
        directory: info.directory.as_str().to_owned(),
        created: info.created as f64,
        idle: info.idle.get().map(|at| at as f64),
        viewed: info.viewed.get().map(|at| at as f64),
        archived: info.archived.get().map(|at| at as f64),
        outcome: info.outcome_str().map(str::to_owned),
        agent: Some(info.agent.as_str()).filter(|agent| !agent.is_empty()).map(str::to_owned),
        cost: info.cost,
        model: info.model.as_deref().map(|model| format!("{}/{}", model.provider, model.id)),
        variant: info.model.as_deref().map(|model| model.variant.clone()).filter(|variant| !variant.is_empty()),
        metadata: info.metadata.as_json().map(str::to_owned),
        has_children: false,
    }
}

/// Runs opencode-kit's blocking call `f` off the engine thread, on the
/// runtime's blocking threads.
#[cfg(not(target_arch = "wasm32"))]
pub(crate) async fn off_thread<R: Send + 'static>(f: impl FnOnce() -> R + Send + 'static) -> Result<R, String> {
    blocking(f).await.map_err(|e| e.to_string())
}

/// Native-only operations must not fall back to running on the page thread.
#[cfg(target_arch = "wasm32")]
pub(crate) async fn off_thread<R>(_work: impl FnOnce() -> R) -> Result<R, String> {
    Err("native blocking work is unavailable in a browser".into())
}

/// `encodeURIComponent`.
fn encode(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'!' | b'~' | b'*' | b'\'' | b'(' | b')' => out.push(b as char),
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

/// The engine task: waits for opencode-kit's wake, then drains everything
/// its threads handed over and writes the signals once per drain.
async fn pump(inbox: Receiver<Incoming>, notify: Arc<Notify>) {
    // Kept across reconnects, so a replayed boundary is known for a copy.
    let mut newest = HashMap::new();
    loop {
        notify.notified().await;
        let woken = WOKEN_AT.swap(0, Ordering::AcqRel);
        let started = Instant::now();
        let mut drained = Drain::default();
        let disconnected = loop {
            match inbox.try_recv() {
                Ok(Incoming::Event { ty, data }) if stale_boundary(&mut newest, &ty, &data) => {}
                Ok(incoming) => drained.take(incoming),
                Err(std::sync::mpsc::TryRecvError::Empty) => break false,
                Err(std::sync::mpsc::TryRecvError::Disconnected) => break true,
            }
        };
        drained.publish();
        if drained.recover_open { reread_open_session(); }
        if drained.recover_side { reread_side(); }
        std::mem::take(&mut drained.session_events).publish();
        for directory in drained.session_directories {
            workspace::session_directory_changed(directory);
        }
        let applied = Instant::now();
        if drained.deltas > 0 && woken > 0 {
            let (wait_ns, apply_ns) = (nanos(started).saturating_sub(woken), nanos(applied).saturating_sub(nanos(started)));
            let deltas = drained.deltas;
            nsh_core::element::after_render(move || {
                let render_ns = nanos(Instant::now()).saturating_sub(nanos(applied));
                with_store(|store| store.timing.record(wait_ns, apply_ns, render_ns, deltas));
            });
        }
        if disconnected {
            #[cfg(target_arch = "wasm32")]
            if leaving::leaving() { return; }
            global::<Status>().update(|s| s.state = "down".into());
            return;
        }
        if drained.recover {
            recover_after_gap();
        }
        if drained.relist {
            list_sessions();
        }
    }
}

/// Whether a turn boundary is not newer than the newest durable event seen for its session: a
/// replayed copy must not end or start the turn running now (`createTurnBoundaryOrder` in packages/ui).
fn stale_boundary(newest: &mut HashMap<String, u64>, ty: &str, data: &Value) -> bool {
    let durable = &data["eventDurable"];
    let (Some(id), Some(seq)) = (durable["aggregateID"].as_str(), durable["seq"].as_u64()) else { return false };
    if data["sessionID"].as_str() != Some(id) {
        return false;
    }
    if ty == "session.deleted" {
        newest.remove(id);
        return false;
    }
    if newest.get(id).is_none_or(|last| seq > *last) {
        newest.insert(id.to_owned(), seq);
        return false;
    }
    matches!(ty, "session.execution.started" | "session.execution.succeeded" | "session.execution.failed" | "session.execution.interrupted")
}

/// Events are missing from here on. A read that is already out still lands:
/// the reconnect asks for a newer one.
fn mark_stream_gap() {
    with_store(|store| {
        store.mark_parked_gap(None);
        store.mark_main_gap();
        if let Some(side) = &mut store.side { side.mark_gap(); }
    });
}

fn recover_after_gap() {
    reread_open_session();
    reread_side();
    refresh_open_revert(true);
    permissions::refresh(permissions::Slot::Open, false);
    inbox::refresh(false);
    permissions::refresh(permissions::Slot::Side, false);
    bump_side_forms();
}

/// What one drain of the inbox changed.
#[derive(Default)]
struct Drain {
    /// Text deltas applied.
    deltas: u32,
    /// The earliest message whose row may have changed.
    changed_from: Option<usize>,
    /// This replacement adds older history without adding a newly sent prompt.
    prepended: bool,
    /// Events reached the first message: not a history read, though `changed_from` is 0.
    streamed: bool,
    /// The same for the side session.
    side_changed_from: Option<usize>,
    /// The session list needs reading again.
    relist: bool,
    recover: bool,
    session_directories: BTreeSet<String>,
    recover_open: bool,
    recover_side: bool,
    session_events: workspace::SessionEvents,
}

impl Drain {
    fn take(&mut self, incoming: Incoming) {
        match incoming {
            Incoming::Opened | Incoming::Reconnected => {
                global::<Status>().update(|s| {
                    s.state = "open".into();
                    s.error.clear();
                });
                machines::read_global();
                if matches!(incoming, Incoming::Reconnected) {
                    mark_stream_gap();
                    self.recover = true;
                    self.relist = true;
                } else {
                    let (open, side) = with_store(Store::stream_opened).unwrap_or_default();
                    self.recover_open |= open;
                    self.recover_side |= side;
                }
            }
            // Everything missed arrives as events, so the text a reply shows keeps growing.
            #[cfg(target_arch = "wasm32")]
            Incoming::Replayed => {
                permissions::refresh(permissions::Slot::Open, false);
                inbox::refresh(false);
                permissions::refresh(permissions::Slot::Side, false);
                bump_side_forms();
                let (open, side) = with_store(|store| (store.paging.coverage.is_stale(),
                    store.side.as_ref().is_some_and(|side| side.coverage.is_stale()))).unwrap_or_default();
                if open { reread_open_session(); }
                if side { reread_side(); } else { refresh_side_revert(); }
                global::<Status>().update(|s| {
                    s.state = "open".into();
                    s.error.clear();
                });
            }
            #[cfg(target_arch = "wasm32")]
            Incoming::StreamDown(_) | Incoming::Unanswered(_) if leaving::leaving() => {}
            Incoming::StreamDown(e) | Incoming::Unanswered(e) => {
                // The web socket says on its return whether it replays what was missed.
                #[cfg(not(target_arch = "wasm32"))]
                mark_stream_gap();
                global::<Status>().update(|s| {
                    s.state = "down".into();
                    s.error = e.to_string();
                });
            }
            Incoming::Failed(e) => fail(e.to_string()),
            Incoming::Event { ty, data } => self.event(&ty, &data),
            _ => {}
        }
    }

    fn event(&mut self, ty: &str, data: &Value) {
        let state = &data[if ty == "openchamber:space-stream" { "status" } else { "state" }];
        if matches!(ty, "openchamber:node-stream" | "openchamber:space-stream")
            && (state == "gap" || (state == "connected" && data["wasReady"] == true))
        {
            let (kind, field) = if ty == "openchamber:node-stream" { ("node", "nodeId") } else { ("space", "spaceId") };
            if let Some(id) = data[field].as_str().filter(|id| !id.is_empty()) {
                let prefix = format!("/{kind}s/{id}");
                let (open, side) = with_store(|store| {
                    let matches = |session: &String| {
                        let path = store.directories.get(session).unwrap_or(&store.project);
                        path.strip_prefix(&prefix).is_some_and(|rest| rest.is_empty() || rest.starts_with('/') || rest == "@settings")
                    };
                    let open = store.transcript.as_ref().is_some_and(|t| matches(&t.session));
                    let side = store.side.as_ref().is_some_and(|slot| matches(&slot.transcript.session));
                    let parked: Vec<_> = store.directories.keys().filter(|id| matches(id)).cloned().collect();
                    for id in parked { store.mark_parked_gap(Some(&id)); }
                    if open { store.mark_main_gap(); }
                    if side && let Some(slot) = &mut store.side { slot.mark_gap(); }
                    (open, side)
                }).unwrap_or_default();
                if open {
                    reread_open_session();
                    refresh_open_revert(true);
                    permissions::refresh(permissions::Slot::Open, false);
                    inbox::refresh(false);
                }
                if side {
                    reread_side();
                    permissions::refresh(permissions::Slot::Side, false);
                    bump_side_forms();
                }
            }
        }
        permissions::event(ty, data);
        inbox::event(ty, data);
        machines::event(ty, data);
        self.session_events.take(ty, data);
        if ty.starts_with("form.")
            && let Some(session) = form_session(data)
            && with_store(|store| store.side.as_ref().is_some_and(|side| side.transcript.session == session)) == Some(true)
        {
            bump_side_forms();
        }
        if ty == "session.created" && data["parentID"].is_null()
            && let Some(directory) = data.pointer("/location/directory").and_then(Value::as_str)
                .or_else(|| data.pointer("/eventLocation/directory").and_then(Value::as_str))
                .filter(|directory| !directory.is_empty())
        {
            self.session_directories.insert(directory.to_owned());
        }
        #[cfg(target_arch = "wasm32")]
        if matches!(ty, "session.archived" | "session.unarchived")
            && let Some(id) = data["sessionID"].as_str().filter(|id| !id.is_empty())
        {
            let directory = data.pointer("/eventLocation/directory").and_then(Value::as_str)
                .filter(|directory| !directory.is_empty())
                .map(str::to_owned)
                .or_else(|| workspace::loaded_session_directory(id));
            if let Some(directory) = directory {
                self.session_directories.insert(directory);
            } else {
                workspace::invalidate_pending_session_reads();
            }
        }
        let session = data["sessionID"].as_str();
        if let Some(id) = session
            && (KitTranscript::may_apply(ty) || matches!(ty,
                "session.execution.started" | "session.inbox.delivered" | "session.revert.staged" | "session.revert.cleared"))
        {
            with_store(|store| store.mark_parked_gap(Some(id)));
        }
        if matches!(ty, "session.execution.started" | "session.inbox.delivered")
            && session.is_some_and(|id| with_store(|store| store.transcript.as_ref().is_some_and(|t| t.session == id)) == Some(true))
        {
            reread_open_session();
        }
        if matches!(ty, "session.deleted" | "session.revert.committed")
            && let Some(id) = data["sessionID"].as_str()
        {
            with_store(|store| store.invalidate_parked_history(id));
        }
        if matches!(ty, "session.revert.staged" | "session.revert.cleared" | "session.revert.committed") {
            if with_store(|store| store.apply_side_revert(ty, data)) == Some(true) {
                self.side_changed_from = Some(0);
                self.recover_side |= ty == "session.revert.committed";
            }
            if with_store(|store| store.apply_revert(ty, data)) == Some(true) {
                self.changed_from = Some(0);
                self.streamed = false;
                if ty == "session.revert.staged" {
                    refresh_open_revert(false);
                } else if ty == "session.revert.committed" {
                    reread_open_session();
                }
            }
        } else if KitTranscript::may_apply(ty) {
            let (at, reread) = with_store(|store| {
                let Some(t) = store.transcript.as_mut() else { return (None, false) };
                if ["assistantMessageID", "messageID"].into_iter().any(|key| data[key].as_str().is_some_and(|id| store.discarded_messages.contains(id) || store.revert_reload.as_ref().is_some_and(|ids| ids.contains(id)))) {
                    return (None, false);
                }
                let (at, reread) = store.paging.streamed.follow(t, &mut store.gapped, store.history_ready, ty, data);
                (at, reread && admit_materialization_read(&mut store.paging.missing_part_read_at, ty, Instant::now()))
            })
            .unwrap_or((None, false));
            self.recover_open |= reread;
            if let Some(at) = at {
                if ty == "session.text.delta" {
                    self.deltas += 1;
                }
                self.streamed |= self.changed_from.is_none_or(|from| from > 0);
                self.changed_from = Some(self.changed_from.map_or(at, |from| from.min(at)));
            }
            let (at, reread) = with_store(|store| {
                let Some(side) = store.side.as_mut() else { return (None, false) };
                if ["assistantMessageID", "messageID"].into_iter().any(|key| data[key].as_str().is_some_and(|id| side.discarded.contains(id) || side.reload.as_ref().is_some_and(|ids| ids.contains(id)))) {
                    return (None, false);
                }
                let (at, reread) = side.streamed.follow(&mut side.transcript, &mut side.gapped, side.history_ready, ty, data);
                (at, reread && admit_materialization_read(&mut side.missing_part_read_at, ty, Instant::now()))
            })
            .unwrap_or((None, false));
            self.recover_side |= reread;
            if let Some(at) = at {
                self.side_changed_from = Some(self.side_changed_from.map_or(at, |from| from.min(at)));
            }
        }
        if matches!(ty, "session.execution.started" | "session.inbox.delivered")
            && with_store(|store| store.side.as_ref().is_some_and(|side| data["sessionID"].as_str() == Some(side.transcript.session.as_str())))
                == Some(true)
        {
            reread_side();
        }
        if ty.starts_with("session.") && !ty.contains(".delta") && !ty.starts_with("session.tool.") {
            self.relist |= matches!(
                ty,
                "session.created" | "session.updated" | "session.deleted" | "session.archived" | "session.unarchived"
                    | "session.renamed" | "session.prompted" | "session.execution.succeeded" | "session.execution.failed"
                    | "session.execution.interrupted"
                    | "session.revert.staged" | "session.revert.cleared" | "session.revert.committed"
            );
        }
    }

    /// Writes what changed since the last write: the rows TSX reads when
    /// their structure changed, and the text of every changed message.
    fn publish(&mut self) {
        if let Some(from) = self.side_changed_from.take() {
            live::mirror_side(from);
        }
        let Some(from) = self.changed_from.take() else { return };
        let Some((session, from, rows, texts, loaded)) = with_store(|store| {
            let t = store.transcript.as_ref()?;
            let end = visible_end(&t.messages, store.revert.as_deref(), store.revert_cut.as_deref());
            let (from, rows) = rows::project_suffix(&t.messages[..end], from.min(end));
            let texts: Vec<(Signal<SharedString>, String)> = t.messages[from..]
                .iter()
                .filter_map(|m| store.texts.get(m.id()).map(|s| (*s, rows::text(m))))
                .collect();
            Some((t.session.clone(), from, rows, texts, store.history_ready && store.revert_checked))
        })
        .flatten() else {
            return;
        };
        batch(|| {
            // A global notifies on every write: write the rows only when
            // they differ, so a token that changes no row reaches no TSX.
            let state = global::<TranscriptState>();
            if state.with_untracked(|t| t.session != session || t.rows.get(from..) != Some(rows.as_slice()) || t.loaded != loaded) {
                state.update(|t| {
                    t.session = session;
                    t.rows.truncate(from);
                    t.rows.extend(rows);
                    t.loaded = loaded;
                });
            }
            publish_open_transcript();
            for (signal, text) in texts {
                if signal.with_untracked(|s| s.as_ref() != text.as_str()) {
                    signal.set(SharedString::from(text));
                }
            }
        });
        live::mirror(from, self.prepended, std::mem::take(&mut self.streamed));
    }
}

fn revert_index(messages: &[Message], marker: &str, projected_cut: Option<&str>) -> Option<usize> {
    let index_of = |id: &str| messages.iter().position(|message| message.id() == id);
    index_of(marker).or_else(|| projected_cut.and_then(index_of))
}

fn visible_end(messages: &[Message], revert: Option<&str>, projected_cut: Option<&str>) -> usize {
    revert.and_then(|marker| revert_index(messages, marker, projected_cut)).unwrap_or(messages.len())
}

fn projected_revert_cut(page: &model::WireMessagePage, id: &str) -> Option<String> {
    let at = page.stubs.iter().position(|stub| stub.id == id)?;
    // The wire stubs are newest first. Walk from the marker toward newer
    // stubs to find the first displayed message at or after the boundary.
    page.stubs[..=at].iter().rev().find(|stub| page.messages.iter().any(|message| message.id() == stub.id))
        .map(|stub| stub.id.clone())
}

impl Store {
    fn is_open_history(&self, session: &str, revision: u64) -> bool {
        self.history_revision == revision && self.transcript.as_ref().is_some_and(|t| t.session == session)
    }

    fn main_read_plan(&self) -> Option<ReadPlan> {
        Some(ReadPlan::new(self.transcript.as_ref()?, self.history_ready, &self.paging.coverage, self.paging.streamed.epoch()))
    }

    fn drop_persisted_preview(&mut self) -> bool {
        let cached = std::mem::take(&mut self.paging.preview_ids);
        if cached.is_empty() { return false; }
        if let Some(transcript) = self.transcript.as_mut() {
            transcript.messages.retain(|message| !cached.contains(message.id()));
        }
        true
    }

    fn apply_open_window(
        &mut self,
        session: &str,
        revision: u64,
        ticket: u64,
        plan: ReadPlan,
        result: Result<Window, PageError>,
    ) -> Result<bool, PageError> {
        if !self.is_open_history(session, revision) {
            self.release_detached_messages(session, result.as_ref().ok().map(|window| window.messages.as_slice()));
            return Ok(false);
        }
        // A busy session asks again before its first page lands: show that page anyway.
        if (self.history_ready && self.paging.tail_requested > ticket) || self.paging.tail_applied >= ticket {
            return Ok(false);
        }
        let mut window = result.inspect_err(|error| self.paging.failure = Some(error.clone()))?;
        self.paging.failure = None;
        self.drop_persisted_preview();
        if let Some(transcript) = self.transcript.as_mut() {
            self.paging.streamed.land(transcript, &mut self.gapped, self.history_ready, plan.stream, &mut window.messages);
        }
        self.paging.tail_applied = ticket;
        if self.revert_reload.is_some() {
            self.paging.older_cursor = window.cursor;
            let reconciled = self.reconcile_committed_history(session, revision, window.messages);
            if reconciled {
                self.paging.coverage = Coverage::Fresh;
            }
            Ok(reconciled)
        } else {
            self.commit_open_window(plan, window);
            Ok(true)
        }
    }

    fn apply_side_revert(&mut self, ty: &str, data: &Value) -> bool {
        let Some(side) = self.side.as_mut().filter(|side| data["sessionID"].as_str() == Some(side.transcript.session.as_str())) else { return false };
        match ty {
            "session.revert.staged" => {
                let Some(marker) = data.pointer("/revert/messageID").and_then(Value::as_str) else { return false };
                side.revert = Some(marker.to_owned());
            }
            "session.revert.cleared" => side.revert = None,
            "session.revert.committed" => {
                let Some(to) = data["to"].as_str() else { return false };
                self.side_revision += 1;
                if let Some(at) = revert_index(&side.transcript.messages, to, None) {
                    side.discarded.extend(side.transcript.messages[at..].iter().map(|message| message.id().to_owned()));
                    if side.transcript.apply_from(ty, data, now_ms()).is_none() { side.transcript.messages.truncate(at); }
                } else {
                    side.reload.get_or_insert_with(HashSet::new).extend(side.transcript.messages.iter().map(|message| message.id().to_owned()));
                    if side.revert.as_deref() == Some(to) { side.transcript.messages.clear(); }
                }
                side.discarded.insert(to.to_owned());
                side.revert = None;
                side.gapped = None;
            }
            _ => return false,
        }
        side.revert_revision += 1;
        true
    }

    fn commit_open_window(&mut self, plan: ReadPlan, window: Window) {
        let Some(transcript) = self.transcript.as_mut() else { return };
        let (cursor, dropped) = plan.commit(transcript, &mut self.gapped, &self.discarded_messages, window);
        if let CursorUpdate::Replace(cursor) = cursor {
            self.paging.older_cursor = cursor;
            if self.history_ready {
                // An older request started at the previous cursor must not prepend
                // a disconnected window after the fresh tail replaces coverage.
                self.history_revision += 1;
                self.paging.loading_older = false;
            }
        }
        self.history_ready = true;
        self.paging.coverage = Coverage::Fresh;
        self.release_user_extras(dropped);
    }

    fn apply_side_window(
        &mut self,
        session: &str,
        revision: u64,
        ticket: u64,
        plan: ReadPlan,
        result: Result<Window, PageError>,
    ) -> Result<bool, PageError> {
        if self.side_revision != revision {
            self.release_detached_messages(session, result.as_ref().ok().map(|window| window.messages.as_slice()));
            return Ok(false);
        }
        let Some(side) = self.side.as_mut().filter(|side| side.transcript.session == session) else {
            return Ok(false);
        };
        if self.side_requested > ticket || side.tail_applied >= ticket {
            return Ok(false);
        }
        let mut window = result?;
        side.tail_applied = ticket;
        side.streamed.land(&mut side.transcript, &mut side.gapped, side.history_ready, plan.stream, &mut window.messages);
        if let Some(mut obsolete) = side.reload.take() {
            for message in &window.messages { obsolete.remove(message.id()); }
            side.discarded.extend(obsolete);
            side.transcript.messages.retain(|message| !side.discarded.contains(message.id()));
        }
        let (_, dropped) = plan.commit(&mut side.transcript, &mut side.gapped, &side.discarded, window);
        side.history_ready = true;
        side.coverage = Coverage::Fresh;
        self.release_user_extras(dropped);
        Ok(true)
    }

    #[cfg(test)]
    fn apply_open_tail(&mut self, session: &str, revision: u64, ticket: u64, result: Result<model::WireMessagePage, PageError>) -> Result<bool, PageError> {
        let plan = self.main_read_plan().unwrap();
        self.apply_open_window(session, revision, ticket, plan, result.map(Window::from_tail))
    }

    #[cfg(test)]
    fn apply_side_history(&mut self, session: &str, revision: u64, ticket: u64, result: Result<model::WireMessagePage, PageError>) -> Result<bool, PageError> {
        let side = self.side.as_ref().unwrap();
        let plan = ReadPlan::new(&side.transcript, side.history_ready, &side.coverage, side.streamed.epoch());
        self.apply_side_window(session, revision, ticket, plan, result.map(Window::from_tail))
    }

    fn prepend_history(&mut self, page: model::WireMessagePage, cursor: &str) -> Result<bool, String> {
        let next = older_cursor(&page, OLDER_PAGE_SIZE);
        if next.as_deref() == Some(cursor) {
            return Err("Session history pagination made no progress".into());
        }
        let Some(transcript) = self.transcript.as_mut() else { return Ok(false) };
        let cut = self.revert.as_deref().and_then(|marker| projected_revert_cut(&page, marker));
        let current: HashSet<&str> = transcript.messages.iter().map(Message::id).collect();
        let older = page.messages.into_iter()
            .filter(|message| !current.contains(message.id()) && !self.discarded_messages.contains(message.id()))
            .collect();
        let mut prefix = KitTranscript::default();
        prefix.merge(older);
        let changed = !prefix.messages.is_empty() || cut.is_some();
        transcript.messages.splice(..0, prefix.messages);
        if cut.is_some() {
            self.revert_cut = cut;
        }
        self.paging.older_cursor = next;
        Ok(changed)
    }

    #[cfg(test)]
    fn merge_tail(&mut self, page: model::WireMessagePage) {
        if let Some(plan) = self.main_read_plan() {
            self.commit_open_window(plan, Window::from_tail(page));
        }
    }

    fn apply_revert(&mut self, ty: &str, data: &Value) -> bool {
        let Some(transcript) = self.transcript.as_mut() else { return false };
        if data["sessionID"].as_str() != Some(transcript.session.as_str()) {
            return false;
        }
        let next = match ty {
            "session.revert.staged" => {
                let Some(id) = data.pointer("/revert/messageID").and_then(Value::as_str) else { return false };
                Some(id.to_owned())
            }
            "session.revert.committed" => {
                let Some(to) = data["to"].as_str() else { return false };
                let cut = self.revert_cut.as_deref().filter(|_| self.revert.as_deref() == Some(to));
                if let Some(at) = revert_index(&transcript.messages, to, cut) {
                    self.discarded_messages.extend(transcript.messages[at..].iter().map(|message| message.id().to_owned()));
                    self.discarded_messages.insert(to.to_owned());
                    if transcript.apply_from(ty, data, now_ms()).is_none() {
                        transcript.messages.truncate(at);
                    }
                    self.gapped = None;
                    if at == 0 && self.paging.older_cursor.is_some() {
                        // The server cursor may name the deleted boundary.
                        self.revert_reload.get_or_insert_with(HashSet::new);
                    }
                } else {
                    self.revert_reload.get_or_insert_with(HashSet::new)
                        .extend(transcript.messages.iter().map(|message| message.id().to_owned()));
                    if self.revert.as_deref() == Some(to) {
                        transcript.messages.clear();
                        self.gapped = None;
                    }
                }
                if self.revert_reload.is_some() {
                    self.history_revision += 1;
                    self.paging.loading_older = false;
                }
                None
            }
            _ => None,
        };
        self.revert_revision += 1;
        self.revert_checked = true;
        self.paging.revert_pending = false;
        if self.revert != next {
            self.revert_cut = None;
        }
        self.revert = next;
        true
    }

    fn reconcile_committed_history(&mut self, session: &str, revision: u64, messages: Vec<Message>) -> bool {
        if self.history_revision != revision {
            return false;
        }
        let Some(transcript) = self.transcript.as_mut().filter(|t| t.session == session) else { return false };
        let Some(mut obsolete) = self.revert_reload.take() else { return false };
        for message in &messages {
            obsolete.remove(message.id());
        }
        self.discarded_messages.extend(obsolete);
        transcript.messages.retain(|message| !self.discarded_messages.contains(message.id()));
        transcript.merge(messages);
        self.history_ready = true;
        self.gapped = None;
        true
    }
}

fn refresh_open_revert(reconnected: bool) {
    let Some((server, session, revision, previous)) = with_store(|store| {
        let session = store.transcript.as_ref()?.session.clone();
        if store.uncreated.contains(&session) { return None; }
        store.revert_revision += 1;
        store.paging.revert_pending = true;
        Some((store.server.clone(), session, store.revert_revision, store.revert.clone()))
    }).flatten() else { return };
    spawn(async move {
        let path = format!("/api/session/{}", encode(&session));
        let expected_session = session.clone();
        let fetched = async {
            let staged = !reconnected && previous.is_some();
            let (id, marker) = if staged {
                // A staged event already owns the marker. Only resolve its
                // projection through the page when that event named a carrier.
                (Some(expected_session), previous.clone())
            } else {
                let info = hub_get(&server, &path).await?;
                let info = info.get("data").unwrap_or(&info);
                (info["id"].as_str().map(str::to_owned), model::parse_session(info).revert().map(str::to_owned))
            };
            // A clear and a commit look identical in the session record. Read
            // the new tail before showing anything previously hidden.
            let page = if marker.is_some() || (reconnected && previous.is_some()) {
                Some(read_page(server, history_path(&session, None)).await?)
            } else {
                None
            };
            Ok::<_, String>((id, marker, page))
        }
        .await;
        let changed = with_store(|store| {
            if store.revert_revision != revision {
                if let Ok((_, _, page)) = &fetched {
                    store.release_detached_page(&session, page.as_ref());
                }
                return false;
            }
            let Some(transcript) = store.transcript.as_mut().filter(|t| t.session == session) else { return false };
            let was_checked = std::mem::replace(&mut store.revert_checked, true);
            let Ok((Some(id), marker, page)) = fetched else { return !was_checked };
            if id != session {
                return !was_checked;
            }
            store.paging.revert_pending = false;
            let cut = page.as_ref().zip(marker.as_deref()).and_then(|(page, id)| projected_revert_cut(page, id))
                .or_else(|| (marker.is_some() && marker == store.revert).then(|| store.revert_cut.clone()).flatten());
            let changed = !was_checked || store.revert != marker || store.revert_cut != cut;
            if let Some(page) = page.filter(|_| marker.is_none() && store.revert.is_some()) {
                let fresh: HashSet<&str> = page.messages.iter().map(Message::id).collect();
                let end = visible_end(&transcript.messages, store.revert.as_deref(), store.revert_cut.as_deref());
                store.discarded_messages.extend(transcript.messages[end..].iter().filter(|msg| !fresh.contains(msg.id())).map(|msg| msg.id().to_owned()));
                transcript.messages.clear();
                store.history_revision += 1;
                store.paging.loading_older = false;
                store.paging.older_cursor = older_cursor(&page, TAIL_PAGE_SIZE);
                store.history_ready = true;
                transcript.merge(page.messages);
                store.gapped = None;
            }
            store.revert = marker;
            store.revert_cut = cut;
            changed
        }).unwrap_or(false);
        if changed {
            Drain { changed_from: Some(0), ..Drain::default() }.publish();
        }
    });
}

fn reread_open_session() {
    let Some((server, session, revision, ticket, plan)) = with_store(|store| {
        let session = store.transcript.as_ref()?.session.clone();
        if store.uncreated.contains(&session) { return None; }
        let plan = store.main_read_plan()?;
        store.paging.tail_requested += 1;
        store.paging.failure = None;
        Some((store.server.clone(), session, store.history_revision, store.paging.tail_requested, plan))
    }).flatten() else { return };
    publish_open_transcript();
    spawn(async move {
        let current = || with_store(|store| store.is_open_history(&session, revision)
            && store.paging.tail_requested == ticket) == Some(true);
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
            // Only rows from the last visit keep asking: without them the reader gets a button.
            if with_store(|store| store.paging.preview_ids.is_empty()) != Some(false) { break; }
            timer(std::time::Duration::from_secs(seconds)).await;
            if !current() { return; }
            result = history_tail::read_window(server.clone(), &session, &plan, current).await;
        }
        let changed = with_store(|store| store.apply_open_window(&session, revision, ticket, plan, result));
        match changed {
            Some(Ok(true)) => Drain { changed_from: Some(0), ..Drain::default() }.publish(),
            Some(Err(error)) => {
                publish_open_transcript();
                fail(error);
            }
            _ => {}
        }
        if with_store(|store| store.paging.streamed.take_reread()) == Some(true) { reread_open_session(); }
    });
}

#[cfg(test)]
mod tests {
    use super::history_page::PageError;
    use super::history_tail::{Coverage, CursorUpdate, ReadPlan, Window, needs_read};
    use super::{
        Drain, HistoryPaging, Instant, KitTranscript, OLDER_PAGE_SIZE, OpenTranscript, STORE, Server, Store, TAIL_PAGE_SIZE, form_session, history_path, projected_revert_cut, revert_index, rows,
        set_open_transcript, visible_end, with_store,
    };
    use super::streamed_text::{admit_materialization_read, apply_event};
    use std::collections::HashMap;
    use crate::transcript::source::SideSource;
    use crate::transcript::store::{Slot, store_of};
    use nsh_core::prelude::*;
    use opencode_kit::model::{Message, MessageStub, MessageStubKind, WireMessagePage};
    use serde_json::json;

    #[test]
    fn a_folder_scoped_read_names_the_folder_as_opencode_expects() {
        assert_eq!(super::folder_route("/api/agent", "/work/a b"), "/api/agent?location%5Bdirectory%5D=%2Fwork%2Fa%20b");
        assert_eq!(super::folder_route("/api/agent", ""), "/api/agent");
        assert_eq!(super::folder_route("/api/agent", "//server/share"), "/api/agent?location%5Bdirectory%5D=%5C%5Cserver%5Cshare");
    }

    #[test]
    fn only_the_current_project_selection_can_publish_its_session_list() {
        let runtime = nsh_core::element::Runtime::default();
        let _entered = runtime.enter();
        let mut store = store_with_open("open");
        store.listing = true;
        let first_revision = store.project_revision;
        STORE.with(|slot| *slot.borrow_mut() = Some(store));

        assert!(super::select_list_project("/other".into()));
        super::list_sessions();
        assert!(super::select_list_project("/p".into()));
        super::list_sessions();
        assert!(super::finish_project_sessions(first_revision, Default::default(), Ok(vec![])));
        assert!(!global::<super::Sessions>().get_untracked().loaded);

        let current_revision = with_store(|store| store.project_revision).unwrap();
        assert!(!super::finish_project_sessions(current_revision, Default::default(), Ok(vec![])));
        assert!(global::<super::Sessions>().get_untracked().loaded);
        STORE.with(|slot| *slot.borrow_mut() = None);
    }

    #[test]
    fn announced_metadata_reaches_the_project_list_and_outlives_an_older_read() {
        let runtime = nsh_core::element::Runtime::default();
        let _entered = runtime.enter();
        STORE.with(|slot| *slot.borrow_mut() = Some(store_with_open("open")));
        let read = |mode: &str| {
            super::parse_project_sessions(json!({ "data": [{
                "id": "open", "title": "Open", "location": { "directory": "/p" },
                "time": { "created": 1, "updated": 1 }, "metadata": { "permissions": { "mode": mode } },
            }] }))
        };
        let shown = || global::<super::Sessions>().get_untracked().items[0].metadata.clone().unwrap();
        let revision = with_store(|store| store.project_revision).unwrap();
        super::finish_project_sessions(revision, super::workspace::read_mark(), read("ask"));
        assert!(shown().contains("ask"));

        let started = super::workspace::read_mark();
        let change = json!({ "permissions": { "mode": "auto" } }).to_string();
        super::workspace::apply_session_metadata(&HashMap::from([("open".to_owned(), change.clone())]));
        assert_eq!(shown(), change);

        super::finish_project_sessions(revision, started, read("ask"));
        assert_eq!(shown(), change);

        super::finish_project_sessions(revision, super::workspace::read_mark(), read("ask"));
        assert!(shown().contains("ask"));
        STORE.with(|slot| *slot.borrow_mut() = None);
    }

    #[test]
    fn the_open_transcript_notifies_only_when_its_summary_changes() {
        let runtime = nsh_core::element::Runtime::default();
        let _entered = runtime.enter();
        let open = global::<OpenTranscript>();
        let writes = std::rc::Rc::new(std::cell::Cell::new(0_u32));
        let counted = writes.clone();
        let (_owner, ()) = nsh_core::element::create_root(|| {
            effect(move || {
                open.with(|_| ());
                counted.set(counted.get() + 1);
            });
        });
        let start = writes.get();
        let closed = |session: &str| OpenTranscript { session: session.into(), ..OpenTranscript::default() };
        let loaded = OpenTranscript { loaded: true, has_older: true, ..closed("ses_a") };
        set_open_transcript(closed("ses_a"));
        set_open_transcript(closed("ses_a"));
        set_open_transcript(loaded.clone());
        set_open_transcript(loaded.clone());
        set_open_transcript(OpenTranscript { loading_older: true, ..loaded });
        set_open_transcript(closed("ses_b"));
        assert_eq!(writes.get() - start, 4);
        assert_eq!(open.get_untracked(), closed("ses_b"));
    }

    #[test]
    fn carrier_cut_in_newest_first_page_starts_at_the_next_displayed_message() {
        let page = WireMessagePage {
            stubs: ["new-answer", "target-prompt", "other-carrier", "marker", "previous-answer"]
                .into_iter()
                .map(|id| MessageStub { id: id.into(), kind: MessageStubKind::Other, created: 1 })
                .collect(),
            messages: ["previous-answer", "target-prompt", "new-answer"].into_iter()
                .map(|id| Message::User { id: id.into(), text: String::new() }).collect(),
            ..WireMessagePage::default()
        };
        let cut = projected_revert_cut(&page, "marker");
        assert_eq!(cut.as_deref(), Some("target-prompt"));
        assert_eq!(visible_end(&page.messages, Some("marker"), cut.as_deref()), 1);
        assert_eq!(revert_index(&page.messages, "marker", cut.as_deref()), Some(1));
    }

    #[test]
    fn unresolved_revert_keeps_loaded_messages_visible() {
        let messages = [Message::User { id: "loaded".into(), text: String::new() }];
        assert_eq!(visible_end(&messages, Some("missing-marker"), None), messages.len());
        assert_eq!(revert_index(&messages, "missing-marker", Some("missing-alias")), None);
    }

    #[test]
    fn unresolved_commit_respects_a_matching_staged_marker() {
        for matching in [true, false] {
        let user = |id: &str| Message::User { id: id.into(), text: String::new() };
        let mut store = Store {
            server: Server::anonymous("http://127.0.0.1:1"),
            project: String::new(),
            project_revision: 0,
            history_cache: Default::default(),
            reading_ahead: Default::default(),
            transcript: Some(KitTranscript {
                session: "open".into(),
                messages: vec![user("kept"), user("discarded")],
                ..KitTranscript::default()
            }),
            revert: Some(if matching { "missing-marker" } else { "other-marker" }.into()),
            revert_cut: None,
            revert_revision: 0,
            history_ready: true,
            revert_checked: true,
            discarded_messages: Default::default(),
            revert_reload: None,
            history_revision: 1,
            paging: HistoryPaging::default(),
            directories: Default::default(),
            uncreated: Default::default(),
            gapped: None,
            texts: Default::default(),
            text_owner: None,
            titles: Default::default(),
            timing: Default::default(),
            listing: false,
            relist: false,
            side: None,
            side_revision: 0,
            side_requested: 0,
        };
        assert!(store.apply_revert("session.revert.committed", &json!({"sessionID": "open", "to": "missing-marker"})));
        let transcript = store.transcript.as_mut().unwrap();
        assert_eq!(transcript.messages.iter().map(Message::id).collect::<Vec<_>>(), if matching { vec![] } else { vec!["kept", "discarded"] });
        transcript.messages.push(user("new-streaming-message"));

        assert!(!store.reconcile_committed_history("open", 0, vec![]));
        assert!(store.reconcile_committed_history("open", 2, vec![user("kept")]));
        let transcript = store.transcript.as_ref().unwrap();
        assert_eq!(transcript.messages.iter().map(Message::id).collect::<Vec<_>>(), ["kept", "new-streaming-message"]);
        assert!(store.discarded_messages.contains("discarded"));
        }
    }

    #[test]
    fn resumed_deltas_do_not_join_across_a_dropped_stream() {
        let mut transcript = KitTranscript {
            session: "open".into(),
            messages: (0..924)
                .map(|index| Message::User {
                    id: format!("msg_{index}"),
                    text: "History".into(),
                })
                .collect(),
            ..KitTranscript::default()
        };
        let mut gap = None;
        let event = |extra: serde_json::Value| {
            let mut data = json!({"sessionID":"open","assistantMessageID":"msg_tail"});
            data.as_object_mut().unwrap().extend(extra.as_object().unwrap().clone());
            data
        };
        for (ty, payload) in [
            ("session.step.started", json!({})),
            ("session.text.started", json!({})),
            ("session.text.delta", json!({"delta":"Before "})),
        ] {
            assert_eq!(apply_event(&mut transcript, &mut gap, ty, &event(payload)), (Some(924), false));
        }

        gap = Some(transcript.open_steps());
        let old = rows::text(&transcript.messages[924]);
        assert_eq!(old, "Before ");
        assert_eq!(
            apply_event(&mut transcript, &mut gap, "session.text.delta", &event(json!({"delta":"after"}))),
            (None, false),
        );
        assert_eq!(rows::text(&transcript.messages[924]), old);
        assert_eq!(
            apply_event(&mut transcript, &mut gap, "session.text.ended", &event(json!({"text":"Before missing after"}))),
            (Some(924), false),
        );
        assert_eq!(rows::text(&transcript.messages[924]), "Before missing after");
        assert_eq!(
            apply_event(&mut transcript, &mut gap, "session.step.ended", &event(json!({}))),
            (Some(924), true),
        );
    }

    fn store_with_open(session: &str) -> Store {
        Store {
            server: Server::anonymous("http://127.0.0.1:1"),
            project: "/p".into(),
            project_revision: 0,
            history_cache: Default::default(),
            reading_ahead: Default::default(),
            transcript: Some(KitTranscript { session: session.into(), ..KitTranscript::default() }),
            revert: None,
            revert_cut: None,
            revert_revision: 0,
            history_ready: true,
            revert_checked: true,
            discarded_messages: Default::default(),
            revert_reload: None,
            history_revision: 0,
            paging: HistoryPaging::default(),
            directories: Default::default(),
            uncreated: Default::default(),
            gapped: None,
            texts: Default::default(),
            text_owner: None,
            titles: Default::default(),
            timing: Default::default(),
            listing: false,
            relist: false,
            side: None,
            side_revision: 0,
            side_requested: 0,
        }
    }

    fn user_page(id: &str) -> WireMessagePage {
        WireMessagePage {
            messages: vec![Message::User { id: id.into(), text: id.into() }],
            ..WireMessagePage::default()
        }
    }

    #[test]
    fn returning_restores_loaded_history_and_cursor_without_reusing_inflight_reads() {
        let mut store = store_with_open("a");
        store.merge_tail(user_page("tail"));
        store.prepend_history(user_page("older"), "previous").unwrap();
        store.paging.older_cursor = Some("next".into());
        store.paging.loading_older = true;
        store.revert = Some("tail".into());
        store.discarded_messages.insert("rolled_back".into());
        let before = store.history_revision;
        let revert_before = store.revert_revision;
        assert!(!store.select_main_history("b".into()));
        assert!(store.select_main_history("a".into()));

        assert!(store.history_ready && store.revert_checked);
        assert_eq!(store.paging.older_cursor.as_deref(), Some("next"));
        assert!(!store.paging.loading_older);
        assert_eq!(store.revert.as_deref(), Some("tail"));
        assert!(store.discarded_messages.contains("rolled_back"));
        assert!(store.revert_revision > revert_before);
        assert!(!store.is_open_history("a", before));
        assert_eq!(store.apply_open_tail("a", before, 9, Ok(user_page("stale"))), Ok(false));
        assert_eq!(store.apply_open_tail("a", before, 10, Err(PageError::other("stale error"))), Ok(false));
        let current = store.history_revision;
        assert!(store.apply_open_tail("a", current, 1, Err(PageError::other("offline"))).is_err());
        let mut tail = user_page("tail");
        tail.stubs = vec![MessageStub { id: "tail".into(), kind: MessageStubKind::Prompt, created: 0 }; TAIL_PAGE_SIZE];
        tail.next_cursor = Some("fresh".into());
        assert_eq!(store.apply_open_tail("a", current, 2, Ok(tail)), Ok(true));
        assert_eq!(store.apply_open_tail("a", current, 1, Ok(user_page("out_of_order"))), Ok(false));
        let messages = &store.transcript.as_ref().unwrap().messages;
        assert_eq!(messages.iter().map(Message::id).collect::<Vec<_>>(), ["older", "tail"]);
        assert_eq!(store.paging.older_cursor.as_deref(), Some("next"));
    }

    #[test]
    fn ready_history_skips_a_read_until_its_parked_session_misses_an_event() {
        let mut store = store_with_open("a");
        store.merge_tail(user_page("old"));
        assert!(!store.select_main_history("b".into()));
        store.mark_parked_gap(Some("unrelated"));
        assert!(store.select_main_history("a".into()));
        assert!(!super::needs_read(store.history_ready, &store.paging.coverage));

        assert!(!store.select_main_history("b".into()));
        store.mark_parked_gap(Some("a"));
        assert!(store.select_main_history("a".into()));
        assert!(super::needs_read(store.history_ready, &store.paging.coverage));
        assert!(matches!(&store.paging.coverage, super::Coverage::Gap(Some(id)) if id == "old"));
        assert_eq!(store.transcript.as_ref().unwrap().messages[0].id(), "old");
        let revision = store.history_revision;
        assert!(store.apply_open_tail("a", revision, 1, Err(PageError::other("offline"))).is_err());
        assert!(super::needs_read(store.history_ready, &store.paging.coverage));
    }

    fn finish_reading_ahead(store: &mut Store, id: &str, reverted: bool) -> bool {
        store.finish_read_ahead(id, super::read_ahead::plan(id), Ok(super::Window::from_tail(user_page(id))), Ok(reverted))
    }

    #[test]
    fn a_history_read_ahead_opens_at_once_and_asks_again_only_after_a_missed_event() {
        let mut store = store_with_open("open");
        store.reading_ahead.extend([("quiet".into(), false), ("busy".into(), false), ("reverted".into(), false)]);
        store.mark_parked_gap(Some("busy"));
        assert!(!finish_reading_ahead(&mut store, "quiet", false));
        assert!(!finish_reading_ahead(&mut store, "busy", false));
        assert!(!finish_reading_ahead(&mut store, "reverted", true));
        assert!(!finish_reading_ahead(&mut store, "unasked", false));
        assert!(store.reading_ahead.is_empty());
        assert!(!store.holds_history("reverted") && !store.holds_history("unasked"));

        assert!(store.select_main_history("quiet".into()));
        assert_eq!(store.transcript.as_ref().unwrap().messages[0].id(), "quiet");
        assert!(!super::needs_read(store.history_ready, &store.paging.coverage));
        assert!(store.select_main_history("busy".into()));
        assert!(super::needs_read(store.history_ready, &store.paging.coverage));
    }

    #[test]
    fn a_history_read_ahead_shows_in_a_session_opened_meanwhile_but_never_replaces_what_it_read() {
        let mut store = store_with_open("before");
        store.reading_ahead.insert("open".into(), false);
        assert!(!store.select_main_history("open".into()));
        assert!(finish_reading_ahead(&mut store, "open", false));
        assert!(store.history_ready && store.revert_checked);
        assert!(super::needs_read(store.history_ready, &store.paging.coverage));

        store.merge_tail(user_page("own read"));
        store.reading_ahead.insert("open".into(), false);
        assert!(!finish_reading_ahead(&mut store, "open", false));
        assert!(store.transcript.as_ref().unwrap().messages.iter().any(|message| message.id() == "own read"));

        store.reading_ahead.insert("reverted meanwhile".into(), false);
        assert!(!store.select_main_history("reverted meanwhile".into()));
        store.mark_parked_gap(Some("reverted meanwhile"));
        assert!(!finish_reading_ahead(&mut store, "reverted meanwhile", false));
        assert!(!store.history_ready && !store.revert_checked);
    }

    #[test]
    fn a_history_read_ahead_never_takes_the_place_of_a_chat_that_was_open() {
        let mut store = store_with_open("first");
        for next in 0..18 {
            store.select_main_history(format!("left_{next}"));
            store.merge_tail(user_page("tail"));
            store.revert_checked = true;
        }
        assert!(store.has_room_ahead("ahead"));
        store.reading_ahead.insert("ahead".into(), false);
        assert!(!finish_reading_ahead(&mut store, "ahead", false));
        assert!(!store.has_room_ahead("another"));
        store.select_main_history("last".into());
        assert!(store.holds_history("first") && !store.holds_history("ahead"));
    }

    #[test]
    fn a_history_read_ahead_of_the_first_handshake_is_read_again() {
        let mut store = store_with_open("open");
        store.reading_ahead.insert("early".into(), false);
        assert!(!finish_reading_ahead(&mut store, "early", false));
        store.stream_opened();
        assert!(store.select_main_history("early".into()));
        assert!(super::needs_read(store.history_ready, &store.paging.coverage));
    }

    #[test]
    fn unjoined_fresh_tail_replaces_the_old_cursor_and_rejects_an_older_read() {
        let mut store = store_with_open("open");
        store.merge_tail(user_page("old"));
        store.paging.older_cursor = Some("old cursor".into());
        store.paging.loading_older = true;
        let revision = store.history_revision;
        let plan = store.main_read_plan().unwrap();
        store.prepend_history(user_page("arrived via older"), "old cursor").unwrap();
        let transcript = store.transcript.as_mut().unwrap();
        transcript.messages.push(Message::User { id: "live arrival".into(), text: String::new() });
        let mut tail = user_page("new");
        tail.stubs = vec![MessageStub { id: "new".into(), kind: MessageStubKind::Prompt, created: 0 }; TAIL_PAGE_SIZE];
        tail.next_cursor = Some("new cursor".into());
        assert_eq!(store.apply_open_window("open", revision, 1, plan, Ok(super::Window::from_tail(tail))), Ok(true));
        assert_eq!(store.paging.older_cursor.as_deref(), Some("new cursor"));
        assert!(!store.paging.loading_older);
        assert!(!store.is_open_history("open", revision));
        let messages = &store.transcript.as_ref().unwrap().messages;
        assert_eq!(messages.iter().map(Message::id).collect::<Vec<_>>(), ["new", "live arrival"]);
    }

    #[test]
    fn evicted_history_drops_kit_extras_and_late_tail_cannot_restore_it() {
        let mut store = store_with_open("evicted_session");
        let old_revision = store.history_revision;
        let id = "msg_history_cache_eviction_test";
        super::model::set_user_created(id, 1);
        store.merge_tail(user_page(id));
        for next in 0..=20 {
            assert!(!store.select_main_history(format!("session_{next}")));
            store.merge_tail(WireMessagePage::default());
            store.revert_checked = true;
        }
        assert_eq!(super::model::user_created(id), None);
        assert!(!store.select_main_history("evicted_session".into()));
        assert_eq!(store.apply_open_tail("evicted_session", old_revision, 1, Ok(user_page(id))), Ok(false));
        assert!(store.transcript.as_ref().unwrap().messages.is_empty());
    }

    #[test]
    fn side_close_and_return_restore_history_and_reject_the_old_visit() {
        let mut store = store_with_open("main");
        store.select_side_history(Some("fork".into()));
        let before = store.side_revision;
        assert_eq!(store.apply_side_history("fork", before, 1, Ok(user_page("fork_prompt"))), Ok(true));
        store.select_side_history(None);
        store.select_side_history(Some("fork".into()));
        assert_eq!(store.apply_side_history("fork", before, 9, Ok(user_page("stale"))), Ok(false));
        assert_eq!(store.apply_side_history("fork", before, 10, Err(PageError::other("stale"))), Ok(false));
        let current = store.side_revision;
        assert_eq!(store.apply_side_history("fork", current, 11, Ok(user_page("fork_prompt"))), Ok(true));
        assert_eq!(store.apply_side_history("fork", current, 10, Ok(user_page("older request"))), Ok(false));
        let side = store.side.as_ref().unwrap();
        assert!(side.history_ready);
        assert_eq!(side.transcript.messages.iter().map(Message::id).collect::<Vec<_>>(), ["fork_prompt"]);
        assert_eq!(store.transcript.as_ref().unwrap().session, "main");
    }

    #[test]
    fn a_form_event_names_its_session_either_way() {
        assert_eq!(form_session(&json!({"form": {"id": "frm_1", "sessionID": "ses_fork"}})), Some("ses_fork"));
        assert_eq!(form_session(&json!({"sessionID": "ses_fork", "formID": "frm_1"})), Some("ses_fork"));
        assert_eq!(form_session(&json!({"formID": "frm_1"})), None);
    }

    #[test]
    fn a_replayed_turn_boundary_is_dropped_and_a_deleted_session_starts_over() {
        let mut newest = std::collections::HashMap::new();
        let mut stale = |ty: &str, session: &str, seq: u64| super::stale_boundary(&mut newest, ty,
            &json!({"sessionID": session, "eventDurable": {"aggregateID": "s", "seq": seq}}));
        assert!(!stale("session.execution.started", "s", 1));
        assert!(!stale("session.text.ended", "s", 4));
        assert!(stale("session.execution.failed", "s", 3));
        assert!(!stale("session.text.ended", "s", 2));
        assert!(!stale("session.execution.failed", "other", 1));
        assert!(!stale("session.deleted", "s", 5));
        assert!(!stale("session.execution.started", "s", 1));
        assert!(!super::stale_boundary(&mut std::collections::HashMap::new(), "session.execution.started", &json!({"sessionID": "s"})));
    }

    #[test]
    fn missing_part_reads_share_a_cooldown_but_a_terminal_step_can_recover() {
        let mut previous = None;
        let at = Instant::now();
        assert!(admit_materialization_read(&mut previous, "session.tool.input.delta", at));
        assert!(!admit_materialization_read(&mut previous, "session.text.delta", at));
        assert!(admit_materialization_read(&mut previous, "session.step.ended", at));
        assert!(admit_materialization_read(&mut previous, "session.text.delta", at + std::time::Duration::from_secs(5)));
    }

    #[test]
    fn side_rollback_rejects_late_pages_and_keeps_open_history() {
        let mut store = store_with_open("main");
        store.merge_tail(user_page("main_prompt"));
        store.select_side_history(Some("side".into()));
        let revision = store.side_revision;
        assert_eq!(store.apply_side_history("side", revision, 1, Ok(user_page("side_a"))), Ok(true));
        assert_eq!(store.apply_side_history("side", revision, 2, Ok(user_page("side_b"))), Ok(true));
        assert!(store.apply_side_revert("session.revert.committed", &json!({"sessionID":"side", "to":"side_b"})));
        assert_eq!(store.apply_side_history("side", revision, 3, Ok(user_page("side_b"))), Ok(false));
        assert!(store.side.as_ref().unwrap().discarded.contains("side_b"));
        assert!(!store.side.as_ref().unwrap().transcript.contains_id("side_b"));
        assert!(store.transcript.as_ref().unwrap().contains_id("main_prompt"));
    }

    #[test]
    fn an_answer_streaming_into_an_empty_chat_is_not_a_history_read() {
        let mut core = nsh_core::Core::new(nsh_core::ApproxTextEngine, nsh_core::Size::default());
        let mut registry = Registry::new();
        registry.setup(|| {
            STORE.with(|store| *store.borrow_mut() = Some(store_with_open("open")));
            let mut drain = Drain::default();
            drain.event("session.step.started", &json!({"sessionID": "open", "assistantMessageID": "msg_a"}));
            assert_eq!((drain.changed_from, drain.streamed), (Some(0), true));
            let mut read = Drain { changed_from: Some(0), ..Drain::default() };
            read.event("session.step.started", &json!({"sessionID": "open", "assistantMessageID": "msg_b"}));
            assert!(!read.streamed);
        });
        core.set_components(registry);
    }

    #[test]
    fn a_side_session_fills_its_own_store_and_leaves_the_open_one_alone() {
        let mut core = nsh_core::Core::new(nsh_core::ApproxTextEngine, nsh_core::Size::default());
        let mut registry = Registry::new();
        registry.setup(check_side_session_isolation);
        core.set_components(registry);
    }

    fn check_side_session_isolation() {
        STORE.with(|store| *store.borrow_mut() = Some(store_with_open("open")));

        with_store(|store| store.select_side_history(Some("fork".into())));
        store_of(Slot::Side).borrow_mut().open(&SideSource).unwrap();
        assert_eq!(store_of(Slot::Side).borrow().session().unwrap().id.as_ref(), "fork");

        let mut drain = Drain::default();
        let applied = with_store(|store| store.apply_side_history("fork", store.side_revision, 1, Ok(WireMessagePage {
            messages: vec![Message::User { id: "msg_q".into(), text: "Why?".into() }],
            ..WireMessagePage::default()
        })));
        assert_eq!(applied, Some(Ok(true)));
        drain.side_changed_from = Some(0);
        let mut step = |ty: &str, extra: serde_json::Value| {
            let mut data = json!({"sessionID": "fork", "assistantMessageID": "msg_a"});
            data.as_object_mut().unwrap().extend(extra.as_object().unwrap().clone());
            drain.event(ty, &data);
        };
        step("session.step.started", json!({}));
        step("session.text.started", json!({}));
        step("session.text.delta", json!({"delta": "Because"}));
        assert_eq!(drain.changed_from, None, "the fork's page and events never touch the open session");
        drain.publish();

        let side = store_of(Slot::Side).borrow().messages();
        assert_eq!(side.iter().map(|m| m.id.as_ref()).collect::<Vec<_>>(), ["msg_q", "msg_a"]);
        assert!(store_of(Slot::Side).borrow().busy());
        assert!(store_of(Slot::Main).borrow().messages().is_empty());
        let open = with_store(|store| store.transcript.as_ref().unwrap().messages.len()).unwrap();
        assert_eq!(open, 0);

        with_store(|store| store.merge_tail(WireMessagePage {
            messages: vec![Message::User { id: "msg_main".into(), text: "Main".into() }],
            ..WireMessagePage::default()
        }));
        let side = with_store(|store| store.side.as_ref().unwrap().transcript.messages.len()).unwrap();
        assert_eq!(side, 2);

        with_store(|store| store.side = None);
        store_of(Slot::Side).borrow_mut().close();
        assert!(store_of(Slot::Side).borrow().session().is_none());
        STORE.with(|store| *store.borrow_mut() = None);
    }

    #[test]
    fn paging_prepends_once_and_preserves_live_messages_and_the_older_cursor_across_tail_refresh() {
        let mut store = store_with_open("open");
        store.history_ready = false;
        let page = |records, cursor: &str, items: &[(&str, &str)]| WireMessagePage {
            messages: items.iter().map(|&(id, text)| Message::User { id: id.into(), text: text.into() }).collect(),
            stubs: vec![MessageStub { id: String::new(), kind: MessageStubKind::Other, created: 0 }; records],
            next_cursor: Some(cursor.into()),
        };
        store.merge_tail(page(TAIL_PAGE_SIZE, "first+/", &[("tail", "first copy")]));
        assert_eq!(history_path("open", store.paging.older_cursor.as_deref()), "/api/session/open/message?limit=100&cursor=first%2B%2F");

        assert!(store.prepend_history(page(OLDER_PAGE_SIZE, "first+/", &[("old", "before")]), "first+/").is_err());
        assert!(store.prepend_history(page(OLDER_PAGE_SIZE, "second", &[("old", "before"), ("tail", "stale copy")]), "first+/").unwrap());
        store.merge_tail(page(TAIL_PAGE_SIZE, "refresh", &[("tail", "fresh copy"), ("tail-2", "new")]));
        assert_eq!(store.paging.older_cursor.as_deref(), Some("second"));

        assert!(store.prepend_history(page(1, "terminal", &[("eldest", "start")]), "second").unwrap());
        assert!(store.paging.older_cursor.is_none(), "a short page is terminal even if it returns a cursor");
        let messages = &store.transcript.as_ref().unwrap().messages;
        assert_eq!(messages.iter().map(Message::id).collect::<Vec<_>>(), ["eldest", "old", "tail", "tail-2"]);
        assert!(matches!(&messages[2], Message::User { text, .. } if text == "fresh copy"));
    }
}
