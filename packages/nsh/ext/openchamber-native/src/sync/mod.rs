//! The data boundary: opencode-kit runs here, against an OpenChamber server,
//! and what the screens show leaves as signals TSX reads.
//!
//! - opencode-kit's threads do the I/O (reads, writes, `/api/event`) and
//!   parse the JSON; each message they hand over wakes one engine task.
//! - That task applies the events to the transcript (opencode-kit's model)
//!   and writes signals, many events per wake.
//! - TSX reads coarse signals: the connection, a project's sessions, the open
//!   session's rows. They change when a message, a tool call or a session
//!   appears or changes state, never per streamed token.
//! - A row's text is a signal only Rust reads: [`MessageText`] binds it to a
//!   `TextView` inside a Rust component, so a token goes from the event
//!   stream to the view with no QuickJS in between.

mod attachments;
mod permissions;
pub(crate) mod live;
mod rows;
mod text;
mod timing;
mod workspace;
#[cfg(not(target_arch = "wasm32"))]
mod control_sync;
#[cfg(target_arch = "wasm32")]
pub(crate) mod page_fetch;

use std::cell::RefCell;
use std::collections::{HashMap, HashSet};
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
}

/// A project's sessions, newest first.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct Sessions {
    /// The sessions.
    pub items: Vec<SessionRow>,
    /// The list has been read at least once.
    pub loaded: bool,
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
    /// opencode-kit's request worker, which reads a session's latest
    /// messages; in a page `request_history` reads them itself.
    #[cfg(not(target_arch = "wasm32"))]
    requests: Sender<Request>,
    transcript: Option<KitTranscript>,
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
    /// does nothing.
    pub fn connect(server: Option<String>, project: Option<String>, token: Option<String>, _cx: &mut ModuleCx) {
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
        let client = match token.as_deref().filter(|token| !token.is_empty()) {
            Some(token) => Server::new(&server).with_authorization(&format!("Bearer {token}")),
            None => Server::new(&server),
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
                #[cfg(not(target_arch = "wasm32"))]
                requests,
                transcript: None,
                directories: HashMap::new(),
                gapped: None,
                texts: HashMap::new(),
                titles: HashMap::new(),
                timing: Timing::default(),
                listing: false,
                relist: false,
            })
        });
        list_sessions();
        spawn(pump(inbox, notify));
        #[cfg(not(target_arch = "wasm32"))]
        if let Some(server) = with_store(|store| store.server.clone()) {
            spawn(control_sync::follow(server));
        }
    }

    /// The connection's state.
    pub fn status(_cx: &mut ModuleCx) -> Signal<Status> {
        global::<Status>()
    }

    /// The project's sessions, newest first.
    pub fn sessions(_cx: &mut ModuleCx) -> Signal<Sessions> {
        global::<Sessions>()
    }

    /// The open session's rows; each row's text is drawn by `MessageText`.
    pub fn transcript(_cx: &mut ModuleCx) -> Signal<TranscriptState> {
        global::<TranscriptState>()
    }

    /// Opens session `id`: reads its latest messages and follows its events.
    pub fn open_session(id: String, _cx: &mut ModuleCx) {
        open(id);
    }

    /// Pending permission requests and active replies for the open session.
    pub fn permissions(_cx: &mut ModuleCx) -> Signal<permissions::PermissionAsks> {
        global()
    }

    /// Replies to an outstanding request in the open session.
    pub async fn respond_permission(session: String, id: String, reply: String) -> Result<(), String> {
        permissions::respond(session, id, reply).await
    }

    /// Sends `text` and its `attachments` to session `session` as a prompt,
    /// waiting for the server to accept it; an error means it did not.
    pub async fn prompt(session: String, text: String, attachments: Vec<PromptAttachment>) -> Result<(), String> {
        let (server, project, directory) = with_store(|store| {
            (store.server.clone(), store.project.clone(), store.directories.get(&session).cloned())
        })
        .ok_or("not connected")?;
        let directory = directory.unwrap_or(project);
        let files = attachments::files(&server, &directory, attachments).await?;
        let prompt = opencode_kit::prompt::Prompt { text, files, ..Default::default() };
        send_prompt(server, session, prompt).await
    }

    /// Starts a session in the project with `text` as its first prompt and
    /// opens it; resolves with its id.
    pub async fn start(text: String) -> Result<String, String> {
        let (server, project) = with_store(|store| (store.server.clone(), store.project.clone())).ok_or("not connected")?;
        let made = start_session(server, project, text).await?;
        let id = made.id.to_string();
        open(id.clone());
        list_sessions();
        Ok(id)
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

/// Opens session `id`: its rows empty until opencode-kit's page read lands.
fn open(id: String) {
    let sent = with_store(|store| {
        store.transcript = Some(KitTranscript { session: id.clone(), ..KitTranscript::default() });
        store.gapped = None;
        request_history(store, id.clone())
    });
    global::<TranscriptState>().set(TranscriptState { session: id, rows: Vec::new(), loaded: false });
    permissions::refresh(true);
    if sent == Some(false) {
        fail("the connection is closed");
    }
}

/// Asks for session `id`'s latest messages, which arrive as `Incoming::Messages`
/// through the drain; false when the connection is closed.
#[cfg(not(target_arch = "wasm32"))]
fn request_history(store: &Store, id: String) -> bool {
    store.requests.send(Request::Session(id)).is_ok()
}

/// In a page opencode-kit's request worker never runs (rune-core serves its queue
/// only when pumped, and NSH does not pump), and its blocking client cannot read
/// the streamed message page. The page's own fetch reads it instead and hands it
/// to the same drain.
#[cfg(target_arch = "wasm32")]
fn request_history(store: &Store, id: String) -> bool {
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
        let path = format!("/api/session/{}/message?limit=80&order=desc", encode(&id));
        let read = read_page(server, path).await;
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
                drained.take(Incoming::Messages { session: id, messages: page.messages });
                drained.publish();
            }
            Err(error) => fail(error),
        }
    });
    true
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

/// A read from the hub (`Server::get`); its answer's JSON.
#[cfg(not(target_arch = "wasm32"))]
async fn hub_get(server: &Server, path: &str) -> Result<Value, String> {
    let (server, path) = (server.clone(), path.to_owned());
    off_thread(move || server.get(&path).map_err(|error| error.to_string())).await?
}

/// In a page through the browser's own `fetch` (`page_fetch`), so the page
/// is not held while the hub answers.
#[cfg(target_arch = "wasm32")]
async fn hub_get(server: &Server, path: &str) -> Result<Value, String> {
    page_fetch::json(server, "GET", path, None, std::time::Duration::from_secs(30)).await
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

/// Sends `prompt` to `session` and waits for the server to admit it
/// (`Server::send`).
#[cfg(not(target_arch = "wasm32"))]
async fn send_prompt(server: Server, session: String, prompt: opencode_kit::prompt::Prompt) -> Result<(), String> {
    off_thread(move || server.send(&session, &prompt).map(|_| ()).map_err(|error| error.to_string())).await?
}

/// `Server::send`'s prompt through the browser's own `fetch`, taken only on
/// an answer naming a message.
#[cfg(target_arch = "wasm32")]
async fn send_prompt(server: Server, session: String, prompt: opencode_kit::prompt::Prompt) -> Result<(), String> {
    let body = prompt.body_bytes();
    let path = format!("/api/session/{session}/prompt");
    // opencode-kit's admission cap: 15 s plus a second per 256 KiB of body.
    let timeout = std::time::Duration::from_secs(15 + body.len() as u64 / (256 << 10));
    let answer = page_fetch::json(&server, "POST", &path, Some(body), timeout).await?;
    match (answer["data"]["id"].as_str(), prompt.id.as_deref()) {
        (Some(got), Some(want)) if got != want => Err(format!("POST {path}: the server named message {got}, not {want}")),
        (Some(_), _) => Ok(()),
        (None, _) => Err(format!("POST {path}: the server's answer names no message")),
    }
}

/// Creates a session in `directory` and sends `text` as its first prompt.
#[cfg(not(target_arch = "wasm32"))]
async fn start_session(server: Server, directory: String, text: String) -> Result<SessionInfo, String> {
    off_thread(move || -> Result<SessionInfo, String> {
        let info = server.create_session(&directory).map_err(|e| e.to_string())?;
        server.send_prompt(&info.id, &text).map_err(|e| e.to_string())?;
        Ok(info)
    })
    .await?
}

/// `Server::create_session` and `Server::send_prompt` through the browser's
/// own `fetch`.
#[cfg(target_arch = "wasm32")]
async fn start_session(server: Server, directory: String, text: String) -> Result<SessionInfo, String> {
    let body = serde_json::json!({ "location": { "directory": directory } });
    let reply = hub_write(server.clone(), "POST", "/api/session".into(), Some(body)).await?;
    let info = model::parse_session(reply.get("data").unwrap_or(&reply));
    if info.id.is_empty() {
        return Err("the server created no session".into());
    }
    hub_write(server, "POST", format!("/api/session/{}/prompt", info.id), Some(serde_json::json!({ "text": text }))).await?;
    Ok(info)
}

fn fail(error: impl Into<String>) {
    global::<Status>().update(|s| s.error = error.into());
}

/// Reads the project's sessions again, at most one read at a time.
fn list_sessions() {
    let Some((server, project)) = with_store(|store| {
        if store.listing {
            store.relist = true;
            return None;
        }
        store.listing = true;
        Some((store.server.clone(), store.project.clone()))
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
        let read = hub_get(&server, &path).await.map(|v| model::parse_sessions(&v));
        let again = with_store(|store| {
            store.listing = false;
            std::mem::take(&mut store.relist)
        })
        .unwrap_or(false);
        match read {
            Ok(list) => {
                with_store(|store| {
                    store.titles = list.iter().map(|info| (info.id.to_string(), info.title.to_string())).collect();
                    for info in &list {
                        store.directories.insert(info.id.to_string(), info.directory.to_string());
                    }
                });
                global::<Sessions>().set(Sessions { items: list.iter().map(session_row).collect(), loaded: true });
            }
            Err(e) => fail(e),
        }
        if again {
            list_sessions();
        }
    });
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
    /// The session list needs reading again.
    relist: bool,
}

impl Drain {
    fn take(&mut self, incoming: Incoming) {
        match incoming {
            Incoming::Opened | Incoming::Reconnected => {
                global::<Status>().update(|s| {
                    s.state = "open".into();
                    s.error.clear();
                });
                if matches!(incoming, Incoming::Reconnected) {
                    self.relist = true;
                    reread_open_session();
                    permissions::refresh(false);
                }
            }
            Incoming::StreamDown(e) | Incoming::Unanswered(e) => {
                with_store(|store| {
                    if store.gapped.is_none()
                        && let Some(t) = &store.transcript
                    {
                        store.gapped = Some(t.open_steps());
                    }
                });
                global::<Status>().update(|s| {
                    s.state = "down".into();
                    s.error = e.to_string();
                });
            }
            Incoming::Failed(e) => fail(e.to_string()),
            Incoming::Messages { session, messages } => self.page(session, messages),
            Incoming::Event { ty, data } => self.event(&ty, &data),
            _ => {}
        }
    }

    fn page(&mut self, session: String, messages: Vec<Message>) {
        let same = with_store(|store| match store.transcript.as_mut() {
            Some(t) if t.session == session => {
                match store.gapped.as_mut() {
                    Some(gapped) => {
                        t.merge_caught(messages, gapped);
                        if gapped.is_empty() {
                            store.gapped = None;
                        }
                    }
                    None => t.merge(messages),
                }
                true
            }
            _ => false,
        });
        if same == Some(true) {
            self.changed_from = Some(0);
            global::<TranscriptState>().update(|t| t.loaded = true);
        }
    }

    fn event(&mut self, ty: &str, data: &Value) {
        permissions::event(ty, data);
        if matches!(ty, "session.execution.started" | "session.inbox.delivered") {
            reread_open_session();
        }
        if KitTranscript::may_apply(ty) {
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
        }
        if ty.starts_with("session.") && !ty.contains(".delta") && !ty.starts_with("session.tool.") {
            self.relist |= matches!(
                ty,
                "session.created" | "session.updated" | "session.deleted" | "session.archived" | "session.unarchived"
                    | "session.renamed" | "session.prompted" | "session.execution.succeeded" | "session.execution.failed"
                    | "session.execution.interrupted"
            );
        }
    }

    /// Writes what changed since the last write: the rows TSX reads when
    /// their structure changed, and the text of every changed message.
    fn publish(&mut self) {
        let Some(from) = self.changed_from.take() else { return };
        let Some((from, rows, texts)) = with_store(|store| {
            let t = store.transcript.as_ref()?;
            let (from, rows) = rows::project_suffix(&t.messages, from);
            let texts: Vec<(Signal<SharedString>, String)> = t.messages[from..]
                .iter()
                .filter_map(|m| store.texts.get(m.id()).map(|s| (*s, rows::text(m))))
                .collect();
            Some((from, rows, texts))
        })
        .flatten() else {
            return;
        };
        batch(|| {
            // A global notifies on every write: write the rows only when
            // they differ, so a token that changes no row reaches no TSX.
            let state = global::<TranscriptState>();
            if state.with_untracked(|t| t.rows.get(from..) != Some(rows.as_slice())) {
                state.update(|t| {
                    t.rows.truncate(from);
                    t.rows.extend(rows);
                });
            }
            for (signal, text) in texts {
                if signal.with_untracked(|s| s.as_ref() != text.as_str()) {
                    signal.set(SharedString::from(text));
                }
            }
        });
        live::mirror(from);
    }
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
    with_store(|store| {
        if let Some(t) = &store.transcript {
            let _ = request_history(store, t.session.clone());
        }
    });
}

#[cfg(test)]
mod tests {
    use super::{KitTranscript, apply_event, rows};
    use opencode_kit::model::Message;
    use serde_json::json;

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
}
