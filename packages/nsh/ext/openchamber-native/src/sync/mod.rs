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
mod machines;
mod permissions;
pub(crate) mod live;
mod rows;
mod text;
mod timing;
mod workspace;
mod control_sync;
#[cfg(target_arch = "wasm32")]
pub(crate) mod page_fetch;

use std::cell::RefCell;
use std::collections::{BTreeSet, HashMap, HashSet};
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::Receiver;
#[cfg(not(target_arch = "wasm32"))]
use std::sync::mpsc::Sender;

use nsh_core::prelude::*;
// `std`'s clocks panic in a page; NSH's work there and are `std`'s elsewhere.
use nsh_core::time::Instant;
use opencode_kit::client::{Incoming, Server};
#[cfg(not(target_arch = "wasm32"))]
use opencode_kit::client::Request;
use opencode_kit::model::{self, Message, SessionInfo, Transcript as KitTranscript};
use serde_json::Value;
use tokio::sync::Notify;

pub use attachments::PromptAttachment;
pub use machines::Machines;
use rows::Row;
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
    /// opencode-kit's request worker, used for the side session's history.
    #[cfg(not(target_arch = "wasm32"))]
    requests: Sender<Request>,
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
    /// The open session's steps that were mid-text when the event stream
    /// dropped (opencode-kit's catching-up barrier): their deltas are held
    /// back until whole text arrives. `None` while nothing is caught up.
    gapped: Option<HashSet<String>>,
    texts: HashMap<String, Signal<SharedString>>,
    titles: HashMap<String, String>,
    timing: Timing,
    /// A session list read is in flight; another was asked for meanwhile.
    listing: bool,
    relist: bool,
    /// The session followed beside the open one, for a floating panel.
    side: Option<Side>,
}

#[derive(Default)]
struct HistoryPaging {
    older_cursor: Option<String>,
    loading_older: bool,
    tail_requested: u64,
    tail_applied: u64,
}

/// A session the engine follows beside the open one (a /btw fork the
/// composer's panel shows): its history and events, without the open
/// session's revert and diagnostics state.
struct Side {
    transcript: KitTranscript,
    /// As [`Store::gapped`], for the side session's steps.
    gapped: Option<HashSet<String>>,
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
        with_store(|store| store.side = None);
        permissions::refresh(permissions::Slot::Side, true);
        crate::transcript::store::store_of(crate::transcript::store::Slot::Side).borrow_mut().close();
    }

    /// Records `directory` for session `id` and reads the session list again.
    pub fn register_session(id: String, directory: String, _cx: &mut ModuleCx) {
        register(id, directory);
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

    /// Replies to an outstanding request in the open or the side session.
    pub async fn respond_permission(session: String, id: String, reply: String) -> Result<(), String> {
        permissions::respond(session, id, reply).await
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
        let suffix = if directory.is_empty() { String::new() } else { format!("?directory={}", encode(&directory)) };
        let agents = hub_get(&server, &format!("/api/agent{suffix}")).await?;
        let models = hub_get(&server, &format!("/api/model{suffix}")).await?;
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

/// The text signal of message `id`, made on first use. Made with no owner:
/// it outlives the row that first asked, as the store does.
pub(crate) fn text_signal(id: &str) -> Signal<SharedString> {
    let existing = with_store(|store| store.texts.get(id).copied()).flatten();
    if let Some(signal) = existing {
        return signal;
    }
    let made = Owner::detached().run(|| signal(SharedString::default()));
    let text = with_store(|store| {
        store
            .transcript
            .as_ref()
            .and_then(|t| t.messages.iter().find(|m| m.id() == id))
            .map(rows::text)
    })
    .flatten();
    if let Some(text) = text {
        made.set(SharedString::from(text));
    }
    with_store(|store| store.texts.insert(id.to_owned(), made));
    made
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
    let notify = Arc::new(Notify::new());
    // opencode-kit's `Waker` (rune-core's), called from its threads.
    let wake: Arc<dyn Fn() + Send + Sync> = {
        let notify = notify.clone();
        Arc::new(move || {
            let _ = WOKEN_AT.compare_exchange(0, nanos(Instant::now()), Ordering::AcqRel, Ordering::Relaxed);
            notify.notify_one();
        })
    };
    #[cfg_attr(target_arch = "wasm32", allow(unused_variables))]
    let (requests, _writes, inbox) = opencode_kit::client::connect(client.clone(), wake);
    STORE.with(|store| {
        *store.borrow_mut() = Some(Store {
            server: client,
            project,
            project_revision: 0,
            #[cfg(not(target_arch = "wasm32"))]
            requests,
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
            gapped: None,
            texts: HashMap::new(),
            titles: HashMap::new(),
            timing: Timing::default(),
            listing: false,
            relist: false,
            side: None,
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
    if !directory.is_empty() {
        with_store(|store| store.directories.insert(id, directory));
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
        let loaded = store.history_ready && store.revert_checked;
        Some(OpenTranscript {
            session,
            loaded,
            has_older: loaded && store.paging.older_cursor.is_some() && store.revert_reload.is_none(),
            loading_older: store.paging.loading_older,
        })
    }) {
        set_open_transcript(open);
    }
}

/// Opens session `id`: its rows empty until the first page read lands.
fn open(id: String) {
    with_store(|store| {
        store.transcript = Some(KitTranscript { session: id.clone(), ..KitTranscript::default() });
        store.revert = None;
        store.revert_cut = None;
        store.revert_revision += 1;
        store.history_ready = false;
        store.revert_checked = false;
        store.discarded_messages.clear();
        store.revert_reload = None;
        store.history_revision += 1;
        store.paging = HistoryPaging::default();
        store.gapped = None;
    });
    set_open_transcript(OpenTranscript { session: id.clone(), ..OpenTranscript::default() });
    global::<TranscriptState>().set(TranscriptState { session: id, rows: Vec::new(), loaded: false });
    reread_open_session();
    refresh_open_revert(false);
    permissions::refresh(permissions::Slot::Open, true);
}

/// Follows `id` beside the open session; its rows fill once the page read
/// lands. Following the session already followed reads it again.
fn follow_side(id: String) {
    if id.is_empty() {
        return;
    }
    let sent = with_store(|store| {
        if store.side.as_ref().is_none_or(|side| side.transcript.session != id) {
            store.side = Some(Side { transcript: KitTranscript { session: id.clone(), ..KitTranscript::default() }, gapped: None });
        }
        request_side_history(store, id)
    });
    permissions::refresh(permissions::Slot::Side, true);
    bump_side_forms();
    if sent == Some(false) {
        fail("the connection is closed");
    }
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

/// Reads the side session's latest messages again.
fn reread_side() {
    with_store(|store| {
        if let Some(side) = &store.side {
            let _ = request_side_history(store, side.transcript.session.clone());
        }
    });
}

const TAIL_PAGE_SIZE: usize = 80;
const OLDER_PAGE_SIZE: usize = 100;

fn history_path(session: &str, before: Option<&str>) -> String {
    let session = encode(session);
    match before {
        Some(cursor) => format!("/api/session/{session}/message?limit={OLDER_PAGE_SIZE}&cursor={}", encode(cursor)),
        None => format!("/api/session/{session}/message?limit={TAIL_PAGE_SIZE}&order=desc"),
    }
}

fn older_cursor(page: &model::WireMessagePage, limit: usize) -> Option<String> {
    // OpenCode returns a cursor even on a short last page. Count wire
    // records, since Kit can omit entries from the displayed messages.
    (page.stubs.len() >= limit).then(|| page.next_cursor.clone()).flatten().filter(|cursor| !cursor.is_empty())
}

/// Asks for session `id`'s latest messages, which arrive as `Incoming::Messages`
/// through the drain; false when the connection is closed.
#[cfg(not(target_arch = "wasm32"))]
fn request_side_history(store: &Store, id: String) -> bool {
    store.requests.send(Request::Session(id)).is_ok()
}

/// In a page opencode-kit's request worker never runs (rune-core serves its queue
/// only when pumped, and NSH does not pump), and its blocking client cannot read
/// the streamed message page. The page's own fetch reads it instead and hands it
/// to the same drain.
#[cfg(target_arch = "wasm32")]
fn request_side_history(store: &Store, id: String) -> bool {
    thread_local! {
        static ASKED: std::cell::Cell<u64> = const { std::cell::Cell::new(0) };
        static APPLIED: RefCell<HashMap<String, u64>> = RefCell::new(HashMap::new());
    }
    let server = store.server.clone();
    let ticket = ASKED.with(|asked| {
        asked.set(asked.get() + 1);
        asked.get()
    });
    spawn(async move {
        let read = read_page(server, history_path(&id, None)).await;
        // The worker reads one page at a time; these reads overlap, and a page
        // older than one already merged would turn finished steps back.
        let current = APPLIED.with(|applied| {
            let mut applied = applied.borrow_mut();
            let last = applied.entry(id.clone()).or_default();
            if *last > ticket {
                return false;
            }
            if read.is_ok() {
                *last = ticket;
            }
            true
        });
        if !current {
            return;
        }
        match read {
            Ok(page) => {
                let mut drained = Drain::default();
                drained.side_page(&id, page.messages);
                drained.publish();
            }
            Err(error) => fail(error),
        }
    });
    true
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
    let result = read_page(server, history_path(&session, Some(&cursor))).await;
    let Some(result) = with_store(|store| {
        if store.history_revision != revision { return None; }
        store.paging.loading_older = false;
        Some(result.and_then(|page| store.prepend_history(page, &cursor)))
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
                let body = serde_json::json!({ "location": { "directory": directory }, "metadata": metadata });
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
    let mut body = serde_json::json!({ "location": { "directory": directory } });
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

/// Reads a page of a session's messages at `path`, as opencode-kit's request
/// worker does.
#[cfg(not(target_arch = "wasm32"))]
async fn read_page(server: Server, path: String) -> Result<model::WireMessagePage, String> {
    off_thread(move || server.read_message_page(&path, true, false)).await?.map(|(page, _)| page).map_err(|e| e.to_string())
}

/// In a page the browser's own `fetch` (`page_fetch`): opencode-kit's blocking
/// client refuses a message page outside task work, which NSH never runs.
#[cfg(target_arch = "wasm32")]
async fn read_page(server: Server, path: String) -> Result<model::WireMessagePage, String> {
    let headers = [("X-OpenCode-Capabilities".to_owned(), opencode_kit::client::MEDIA_CAPABILITY.to_owned())];
    let url = format!("{}{path}", server.base);
    let answer = page_fetch::send(&server, "GET", &url, &headers, None, std::time::Duration::from_secs(30), 32 << 20).await?;
    if !answer.ok() {
        return Err(format!("Could not read the session's messages (HTTP {})", answer.status));
    }
    model::parse_wire_page(&answer.body).map_err(|error| error.to_string())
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
    spawn(async move {
        let mut path = format!("/api/session?parentID=null&archived=false&order=desc&limit={SESSION_LIMIT}");
        if !project.is_empty() {
            path.push_str("&directory=");
            path.push_str(&encode(&project));
        }
        let read = read_project_sessions(server, path).await;
        if finish_project_sessions(revision, read) {
            list_sessions();
        }
    });
}

fn finish_project_sessions(revision: u64, read: Result<Vec<SessionInfo>, String>) -> bool {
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
                    store.directories.insert(info.id.to_string(), info.directory.to_string());
                }
            });
            // A global notifies on every write, and each write converts the whole list for TSX:
            // a read that changed nothing (a relist on a session's step) writes nothing.
            let next = Sessions { items: list.iter().map(session_row).collect(), loaded: true };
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
    loop {
        notify.notified().await;
        let woken = WOKEN_AT.swap(0, Ordering::AcqRel);
        let started = Instant::now();
        let mut drained = Drain::default();
        loop {
            match inbox.try_recv() {
                Ok(incoming) => drained.take(incoming),
                Err(std::sync::mpsc::TryRecvError::Empty) => break,
                Err(std::sync::mpsc::TryRecvError::Disconnected) => {
                    global::<Status>().update(|s| s.state = "down".into());
                    return;
                }
            }
        }
        drained.publish();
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
        if drained.relist {
            list_sessions();
        }
    }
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
    /// The same for the side session.
    side_changed_from: Option<usize>,
    /// The session list needs reading again.
    relist: bool,
    session_directories: BTreeSet<String>,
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
                    self.relist = true;
                    reread_open_session();
                    reread_side();
                    refresh_open_revert(true);
                    permissions::refresh(permissions::Slot::Open, false);
                    permissions::refresh(permissions::Slot::Side, false);
                    bump_side_forms();
                }
            }
            Incoming::StreamDown(e) | Incoming::Unanswered(e) => {
                with_store(|store| {
                    if store.gapped.is_none()
                        && let Some(t) = &store.transcript
                    {
                        store.gapped = Some(t.open_steps());
                    }
                    if let Some(side) = store.side.as_mut()
                        && side.gapped.is_none()
                    {
                        side.gapped = Some(side.transcript.open_steps());
                    }
                });
                global::<Status>().update(|s| {
                    s.state = "down".into();
                    s.error = e.to_string();
                });
            }
            Incoming::Failed(e) => fail(e.to_string()),
            Incoming::Messages { session, messages } => self.side_page(&session, messages),
            Incoming::Event { ty, data } => self.event(&ty, &data),
            _ => {}
        }
    }

    fn side_page(&mut self, session: &str, messages: Vec<Message>) {
        let side = with_store(|store| {
            let side = store.side.as_mut().filter(|side| side.transcript.session == session)?;
            match side.gapped.as_mut() {
                Some(gapped) => {
                    side.transcript.merge_caught(messages, gapped);
                    if gapped.is_empty() {
                        side.gapped = None;
                    }
                }
                None => side.transcript.merge(messages),
            }
            Some(())
        })
        .flatten();
        if side.is_some() {
            self.side_changed_from = Some(0);
        }
    }

    fn event(&mut self, ty: &str, data: &Value) {
        permissions::event(ty, data);
        machines::event(ty, data);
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
        if matches!(ty, "session.execution.started" | "session.inbox.delivered") {
            reread_open_session();
        }
        if matches!(ty, "session.revert.staged" | "session.revert.cleared" | "session.revert.committed") {
            if with_store(|store| store.apply_revert(ty, data)) == Some(true) {
                self.changed_from = Some(0);
                if ty == "session.revert.staged" {
                    refresh_open_revert(false);
                } else if ty == "session.revert.committed" {
                    reread_open_session();
                }
            }
        } else if KitTranscript::may_apply(ty) {
            let (at, reread) = with_store(|store| {
                let Some(t) = store.transcript.as_mut() else { return (None, false) };
                apply_event(t, &mut store.gapped, ty, data)
            })
            .unwrap_or((None, false));
            if reread {
                reread_open_session();
            }
            if let Some(at) = at {
                if ty == "session.text.delta" {
                    self.deltas += 1;
                }
                self.changed_from = Some(self.changed_from.map_or(at, |from| from.min(at)));
            }
            let (at, reread) = with_store(|store| {
                let Some(side) = store.side.as_mut() else { return (None, false) };
                apply_event(&mut side.transcript, &mut side.gapped, ty, data)
            })
            .unwrap_or((None, false));
            if reread {
                reread_side();
            }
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
        let Some((from, rows, texts, loaded)) = with_store(|store| {
            let t = store.transcript.as_ref()?;
            let end = visible_end(&t.messages, store.revert.as_deref(), store.revert_cut.as_deref());
            let (from, rows) = rows::project_suffix(&t.messages[..end], from.min(end));
            let texts: Vec<(Signal<SharedString>, String)> = t.messages[from..]
                .iter()
                .filter_map(|m| store.texts.get(m.id()).map(|s| (*s, rows::text(m))))
                .collect();
            Some((from, rows, texts, store.history_ready && store.revert_checked))
        })
        .flatten() else {
            return;
        };
        batch(|| {
            // A global notifies on every write: write the rows only when
            // they differ, so a token that changes no row reaches no TSX.
            let state = global::<TranscriptState>();
            if state.with_untracked(|t| t.rows.get(from..) != Some(rows.as_slice()) || t.loaded != loaded) {
                state.update(|t| {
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
        live::mirror(from, self.prepended);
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

    fn merge_tail(&mut self, page: model::WireMessagePage) {
        if !self.history_ready {
            self.paging.older_cursor = older_cursor(&page, TAIL_PAGE_SIZE);
        }
        let Some(transcript) = self.transcript.as_mut() else { return };
        let mut messages = page.messages;
        messages.retain(|message| !self.discarded_messages.contains(message.id()));
        match self.gapped.as_mut() {
            Some(gapped) => {
                transcript.merge_caught(messages, gapped);
                if gapped.is_empty() {
                    self.gapped = None;
                }
            }
            None => transcript.merge(messages),
        }
        self.history_ready = true;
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
        store.revert_revision += 1;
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
                return false;
            }
            let Some(transcript) = store.transcript.as_mut().filter(|t| t.session == session) else { return false };
            let was_checked = std::mem::replace(&mut store.revert_checked, true);
            let Ok((Some(id), marker, page)) = fetched else { return !was_checked };
            if id != session {
                return !was_checked;
            }
            let cut = page.as_ref().zip(marker.as_deref()).and_then(|(page, id)| projected_revert_cut(page, id));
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

fn apply_event(
    transcript: &mut KitTranscript,
    gap: &mut Option<HashSet<String>>,
    ty: &str,
    data: &Value,
) -> (Option<usize>, bool) {
    if data["sessionID"].as_str() != Some(transcript.session.as_str()) {
        return (None, false);
    }
    let Some(gapped) = gap else {
        return (transcript.apply_from(ty, data, now_ms()), false);
    };
    let applied = transcript.apply_caught_from(ty, data, now_ms(), gapped);
    if gapped.is_empty() {
        *gap = None;
    }
    applied
}

fn reread_open_session() {
    let Some((server, session, revision, ticket)) = with_store(|store| {
        let session = store.transcript.as_ref()?.session.clone();
        store.paging.tail_requested += 1;
        Some((store.server.clone(), session, store.history_revision, store.paging.tail_requested))
    }).flatten() else { return };
    spawn(async move {
        let result = read_page(server, history_path(&session, None)).await;
        let changed = with_store(|store| -> Result<bool, String> {
            if store.history_revision != revision || store.paging.tail_applied > ticket {
                return Ok(false);
            }
            let page = result?;
            store.paging.tail_applied = ticket;
            if store.revert_reload.is_some() {
                store.paging.older_cursor = older_cursor(&page, TAIL_PAGE_SIZE);
                Ok(store.reconcile_committed_history(&session, revision, page.messages))
            } else {
                store.merge_tail(page);
                Ok(true)
            }
        });
        match changed {
            Some(Ok(true)) => Drain { changed_from: Some(0), ..Drain::default() }.publish(),
            Some(Err(error)) => fail(error),
            _ => {}
        }
    });
}

#[cfg(test)]
mod tests {
    use super::{
        Drain, HistoryPaging, KitTranscript, OLDER_PAGE_SIZE, OpenTranscript, STORE, Server, Store, TAIL_PAGE_SIZE, apply_event, follow_side, form_session, history_path, projected_revert_cut, revert_index, rows,
        set_open_transcript, visible_end, with_store,
    };
    use crate::transcript::source::SideSource;
    use crate::transcript::store::{Slot, store_of};
    use opencode_kit::client::Request;
    use nsh_core::prelude::*;
    use opencode_kit::model::{Message, MessageStub, MessageStubKind, WireMessagePage};
    use serde_json::json;

    #[test]
    fn only_the_current_project_selection_can_publish_its_session_list() {
        let runtime = nsh_core::element::Runtime::default();
        let _entered = runtime.enter();
        let (requests, _) = std::sync::mpsc::channel();
        let mut store = store_with_open("open", requests);
        store.listing = true;
        let first_revision = store.project_revision;
        STORE.with(|slot| *slot.borrow_mut() = Some(store));

        assert!(super::select_list_project("/other".into()));
        super::list_sessions();
        assert!(super::select_list_project("/p".into()));
        super::list_sessions();
        assert!(super::finish_project_sessions(first_revision, Ok(vec![])));
        assert!(!global::<super::Sessions>().get_untracked().loaded);

        let current_revision = with_store(|store| store.project_revision).unwrap();
        assert!(!super::finish_project_sessions(current_revision, Ok(vec![])));
        assert!(global::<super::Sessions>().get_untracked().loaded);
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
    fn unresolved_commit_keeps_old_rows_until_an_authoritative_page_replaces_them() {
        let user = |id: &str| Message::User { id: id.into(), text: String::new() };
        let (requests, _) = std::sync::mpsc::channel();
        let mut store = Store {
            server: Server::anonymous("http://127.0.0.1:1"),
            project: String::new(),
            project_revision: 0,
            requests,
            transcript: Some(KitTranscript {
                session: "open".into(),
                messages: vec![user("kept"), user("discarded")],
                ..KitTranscript::default()
            }),
            revert: Some("missing-marker".into()),
            revert_cut: None,
            revert_revision: 0,
            history_ready: true,
            revert_checked: true,
            discarded_messages: Default::default(),
            revert_reload: None,
            history_revision: 1,
            paging: HistoryPaging::default(),
            directories: Default::default(),
            gapped: None,
            texts: Default::default(),
            titles: Default::default(),
            timing: Default::default(),
            listing: false,
            relist: false,
            side: None,
        };
        assert!(store.apply_revert("session.revert.committed", &json!({"sessionID": "open", "to": "missing-marker"})));
        let transcript = store.transcript.as_mut().unwrap();
        assert_eq!(transcript.messages.iter().map(Message::id).collect::<Vec<_>>(), ["kept", "discarded"]);
        transcript.messages.push(user("new-streaming-message"));

        assert!(!store.reconcile_committed_history("open", 0, vec![]));
        assert!(store.reconcile_committed_history("open", 1, vec![user("kept")]));
        let transcript = store.transcript.as_ref().unwrap();
        assert_eq!(transcript.messages.iter().map(Message::id).collect::<Vec<_>>(), ["kept", "new-streaming-message"]);
        assert!(store.discarded_messages.contains("discarded"));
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

    fn store_with_open(session: &str, requests: std::sync::mpsc::Sender<Request>) -> Store {
        Store {
            server: Server::anonymous("http://127.0.0.1:1"),
            project: "/p".into(),
            project_revision: 0,
            requests,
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
            gapped: None,
            texts: Default::default(),
            titles: Default::default(),
            timing: Default::default(),
            listing: false,
            relist: false,
            side: None,
        }
    }

    #[test]
    fn a_form_event_names_its_session_either_way() {
        assert_eq!(form_session(&json!({"form": {"id": "frm_1", "sessionID": "ses_fork"}})), Some("ses_fork"));
        assert_eq!(form_session(&json!({"sessionID": "ses_fork", "formID": "frm_1"})), Some("ses_fork"));
        assert_eq!(form_session(&json!({"formID": "frm_1"})), None);
    }

    #[test]
    fn a_side_session_fills_its_own_store_and_leaves_the_open_one_alone() {
        let mut core = nsh_core::Core::new(nsh_core::ApproxTextEngine, nsh_core::Size::default());
        let mut registry = Registry::new();
        registry.setup(check_side_session_isolation);
        core.set_components(registry);
    }

    fn check_side_session_isolation() {
        let (requests, asked) = std::sync::mpsc::channel();
        STORE.with(|store| *store.borrow_mut() = Some(store_with_open("open", requests)));

        follow_side("fork".into());
        assert!(matches!(asked.try_recv(), Ok(Request::Session(id)) if id == "fork"));
        store_of(Slot::Side).borrow_mut().open(&SideSource).unwrap();
        assert_eq!(store_of(Slot::Side).borrow().session().unwrap().id.as_ref(), "fork");

        let mut drain = Drain::default();
        drain.side_page("fork", vec![Message::User { id: "msg_q".into(), text: "Why?".into() }]);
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
        let (requests, _) = std::sync::mpsc::channel();
        let mut store = store_with_open("open", requests);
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
