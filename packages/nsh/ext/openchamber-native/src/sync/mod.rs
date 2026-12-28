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
mod connection;
pub(crate) mod switch;
mod discover;
mod history_cache;
mod history_tail;
mod read_ahead;
#[cfg(any(test, target_arch = "wasm32"))]
mod read_page;
mod history_page;
mod machines;
mod open_read;
pub(crate) mod inbox;
mod permissions;
pub(crate) mod live;
mod rows;
mod session_events;
mod streamed_text;
mod text;
mod timing;
mod unread_history;
mod workspace;
mod control_sync;
#[cfg(target_arch = "wasm32")]
mod leaving;
#[cfg(target_arch = "wasm32")]
pub(crate) mod page_fetch;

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

use crate::app_window::{self, window_global};

use connection::{Here, PerLine};
pub use attachments::PromptAttachment;
pub use machines::Machines;
use rows::Row;
use history_page::{PageError, read_page, read_page_retrying};
use history_tail::{Coverage, CursorUpdate, ReadPlan, Window, needs_read};
use open_read::reread_open_session;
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
    /// The session and message it was forked at, as compact JSON. Only the
    /// directory lists carry it.
    pub fork: Option<String>,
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
    history_cache: history_cache::HistoryCache,
    /// The histories being read before their sessions open, and whether events passed meanwhile.
    reading_ahead: HashMap<String, bool>,
    /// The chat of window `window`, the one that asked last; `others` has the rest.
    chat: Chat,
    window: u32,
    others: HashMap<u32, Chat>,
    /// Each known session's directory, for a file saved for it.
    directories: HashMap<String, String>,
    /// Sessions the app shows before the server has them.
    uncreated: HashSet<String>,
    titles: HashMap<String, String>,
    timing: Timing,
}

/// What one window shows: its project's sessions, its open session and the one beside it.
#[derive(Default)]
struct Chat {
    project: String,
    project_revision: u64,
    /// A session list read is in flight; another was asked for meanwhile.
    listing: bool,
    relist: bool,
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
    /// The open session's steps that were mid-text when the event stream
    /// dropped (opencode-kit's catching-up barrier): their deltas are held
    /// back until whole text arrives. `None` while nothing is caught up.
    gapped: Option<HashSet<String>>,
    texts: HashMap<String, Signal<SharedString>>,
    text_owner: Option<Owner>,
    /// The session each [`Place`] beside the open chat follows.
    sides: [SideVisit; Place::ALL.len()],
    /// The latest read of each [`permissions::Slot`]'s requests.
    permission_reads: [u64; 1 + Place::ALL.len()],
    inbox_reads: u64,
    /// An event changed the inbox since its latest read began.
    inbox_changed: bool,
}

impl Chat {
    fn transcripts(&self) -> impl Iterator<Item = &KitTranscript> {
        self.transcript.iter().chain(Place::ALL.into_iter().filter_map(|place| Some(&self.side(place)?.transcript)))
    }

    fn side(&self, place: Place) -> Option<&Side> {
        self.sides[place as usize].side.as_ref()
    }

    fn side_mut(&mut self, place: Place) -> Option<&mut Side> {
        self.sides[place as usize].side.as_mut()
    }

    /// The places that follow `session`: both can.
    fn places_of(&self, session: &str) -> impl Iterator<Item = Place> {
        Place::ALL.into_iter().filter(move |&place| self.side(place).is_some_and(|side| side.transcript.session == session))
    }
}

impl Store {
    fn new(server: Server, project: String) -> Self {
        Self {
            server,
            history_cache: Default::default(),
            reading_ahead: HashMap::new(),
            chat: Chat { project, ..Chat::default() },
            window: connection::a_window(),
            others: HashMap::new(),
            directories: HashMap::new(),
            uncreated: HashSet::new(),
            titles: HashMap::new(),
            timing: Timing::default(),
        }
    }

    /// Puts window `window`'s chat in `chat`; a new one starts on the project of a window already
    /// there. One that closed or went to another server has none: what still runs for it finds no
    /// open session, and nothing of it stays.
    fn enter(&mut self, window: u32) {
        if self.window == window {
            return;
        }
        let next = self.others.remove(&window).unwrap_or_else(|| {
            let lowest = self.others.keys().min().filter(|other| **other < self.window);
            let first = lowest.map_or(&self.chat, |window| &self.others[window]);
            Chat { project: first.project.clone(), ..Chat::default() }
        });
        let left = std::mem::replace(&mut self.chat, next);
        let from = std::mem::replace(&mut self.window, window);
        if connection::of(from) == connection::current() {
            self.others.insert(from, left);
        }
    }

    /// Every session a window shows.
    fn shown(&self) -> impl Iterator<Item = &KitTranscript> {
        self.chat.transcripts().chain(self.others.values().flat_map(Chat::transcripts))
    }

    /// Drops the chat of the window that asks, which is about to leave this server; its history
    /// stays for the next visit as when it is left.
    fn leave(&mut self) -> Chat {
        self.park_main_history();
        for place in Place::ALL {
            self.select_side_history(place, None);
        }
        let chat = std::mem::take(&mut self.chat);
        self.prune_history_cache(Instant::now());
        chat
    }
}

#[derive(Default)]
struct HistoryPaging {
    coverage: Coverage,
    revert_pending: bool,
    older_cursor: Option<String>,
    preview_ids: HashSet<String>,
    preview_shown: bool,
    failure: Option<PageError>,
    loading_older: bool,
    tail_requested: u64,
    tail_applied: u64,
    missing_part_read_at: Option<Instant>,
    streamed: StreamedText,
    /// The folder the last read of the tail named.
    asked_folder: Option<String>,
}

/// Where a session shows beside the open one. Each place follows a session of its own.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Place {
    /// The /btw panel over the open chat's composer.
    Btw,
    /// The side panel's chat.
    Panel,
}

impl Place {
    pub(crate) const ALL: [Self; 2] = [Self::Btw, Self::Panel];

    pub(crate) fn of(in_panel: bool) -> Self {
        if in_panel { Self::Panel } else { Self::Btw }
    }
}

/// What a [`Place`] follows now.
#[derive(Default)]
struct SideVisit {
    side: Option<Side>,
    revision: u64,
    requested: u64,
}

/// A session the engine follows beside the open one: its history, events and revert state are
/// scoped independently from the open session and from the other place's.
#[derive(Clone, Default)]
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
    older_cursor: Option<String>,
    loading_older: bool,
    /// Moves when a fresh tail replaces the loaded window: an older page asked
    /// for before it would prepend a disconnected one.
    window_revision: u64,
    /// The last read did not find the session.
    missing: bool,
    /// The folder that read named.
    asked_folder: Option<String>,
}

thread_local! {
    static STORE: PerLine<Option<Store>> = PerLine::default();
}

/// Runs `f` on the store of the connection of now, with the chat of the window that asks in `chat`.
fn with_store<R>(f: impl FnOnce(&mut Store) -> R) -> Option<R> {
    let window = app_window::id();
    STORE.with_borrow_mut(|store| {
        let store = store.as_mut()?;
        store.enter(window);
        Some(f(store))
    })
}

/// Runs `f` for each window on the server of now, before the connection for each one without any.
fn each_window(mut f: impl FnMut()) {
    // What runs is for this connection, also when its window has gone to another one.
    let number = connection::current();
    for window in connection::windows() {
        app_window::run_for(window, || connection::run_for(number, &mut f));
    }
}

/// The connection as this window shows it: the same for all windows on its server but for the project.
fn status() -> Signal<Status> {
    shared()
}

/// The sessions of this window's project.
fn sessions() -> Signal<Sessions> {
    shared()
}

/// This window's `G`, which every window on its server has alike ([`publish`]) and a new one takes
/// over from another. Each has a signal of its own: TSX keeps the one it was given, and a window
/// may go to another server. Work whose window did reads the copy of one that stayed.
fn shared<G: Clone + Default + 'static>() -> Signal<G> {
    app_window::run_for(connection::a_window(), || {
        app_window::own(global::<G>, || {
            let first = value_there::<G>().unwrap_or_default();
            app_window::owned(|| signal_with(first, SignalEquals::Never))
        })
    })
}

/// The `G` of another window on this window's server.
fn value_there<G: Clone + Default + 'static>() -> Option<G> {
    let own = app_window::id();
    connection::windows().into_iter().filter(|window| *window != own).find_map(|window| {
        let signal = if window == 0 { Some(global::<G>()) } else { app_window::kept::<Signal<G>>(window) };
        signal.map(|signal| signal.get_untracked())
    })
}

/// Gives every window on the server of now `value`, unless it has that already.
fn publish<G: Clone + Default + PartialEq + 'static>(value: G) {
    each_window(|| {
        let own = shared::<G>();
        if own.with_untracked(|current| *current != value) {
            own.set(value.clone());
        }
    });
}

/// Changes the `G` of every window on the server of now.
fn update_shared<G: Clone + Default + 'static>(f: impl Fn(&mut G)) {
    each_window(|| shared::<G>().update(&f));
}

/// Takes the shared data over from the windows that are on this window's server already.
fn take_over<G: Clone + Default + PartialEq + 'static>() {
    let value = value_there::<G>().unwrap_or_default();
    let own = shared::<G>();
    if own.with_untracked(|current| *current != value) {
        own.set(value);
    }
}

/// A number no connection has given out, for what windows compare across a change of server.
fn next_number() -> f64 {
    thread_local!(static LAST: std::cell::Cell<f64> = const { std::cell::Cell::new(0.0) });
    LAST.set(LAST.get() + 1.0);
    LAST.get()
}

/// Changes the rows each window's session list has.
fn update_session_lists(f: impl Fn(&mut Vec<SessionRow>)) {
    each_window(|| {
        let list = sessions();
        let mut next = list.get_untracked();
        f(&mut next.items);
        if list.with_untracked(|current| *current != next) {
            list.set(next);
        }
    });
}

fn update_status(f: impl Fn(&mut Status)) {
    update_shared(f);
}

/// Lets go of what a window that closed had in Rust.
pub(crate) fn window_closed(window: u32) {
    crate::routes::close_window(window);
    crate::documents::window_closed(window);
    app_window::run_for(window, || {
        crate::transcript::store::forget_window();
        with_store(Store::leave);
        history_cache::schedule_expiry();
    });
    if let Some(empty) = connection::remove(window) {
        end_connection(empty);
    }
    switch::window_closed(window);
    app_window::close(window);
    app_window::left(window);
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
        update_status(|status| {
            *status = Status { state: "error".into(), error: "The local OpenChamber server could not start".into(), ..Status::default() };
        });
    }

    /// Asks the server again now instead of after the streams' waits: signing
    /// in made it answer. Streams that are up stay as they are.
    pub fn reconnect(_cx: &mut ModuleCx) {
        Server::wake_reconnects();
        connection::retry().notify_one();
    }

    /// The connection's state.
    pub fn status(_cx: &mut ModuleCx) -> Signal<Status> {
        status()
    }

    /// The project's sessions, newest first.
    pub fn sessions(_cx: &mut ModuleCx) -> Signal<Sessions> {
        sessions()
    }

    /// The open session and its history loading state, independent of the rows.
    pub fn transcript(_cx: &mut ModuleCx) -> Signal<OpenTranscript> {
        window_global::<OpenTranscript>()
    }

    /// Which of the two shown histories the server is still asked about.
    pub fn unread_history(_cx: &mut ModuleCx) -> Signal<unread_history::UnreadHistory> {
        window_global::<unread_history::UnreadHistory>()
    }

    /// The open session's rows; each row's text is drawn by `MessageText`.
    /// Every change converts all the rows for TSX: for the data diagnostics
    /// screen, not for a screen that stays up while a session streams.
    pub fn transcript_rows(_cx: &mut ModuleCx) -> Signal<TranscriptState> {
        window_global::<TranscriptState>()
    }

    /// Opens session `id`: reads its latest messages and follows its events.
    pub fn open_session(id: String, _cx: &mut ModuleCx) {
        open(id);
    }

    pub async fn read_session_again(id: String) {
        let _ = connection::bound(open_read::read_again(id)).await;
    }

    /// The settled end of a session held in memory, for the next visit's first paint.
    pub fn cacheable_history(session: String, _cx: &mut ModuleCx) -> history_cache::CacheableHistory {
        with_store(|store| store.cacheable_history(&session)).unwrap_or_default()
    }

    /// Shows what `cacheable_history` kept while the first read is out.
    pub fn seed_cached_history(session: String, bytes: Vec<u8>, _cx: &mut ModuleCx) -> bool {
        let wanted = |store: &Store| !store.chat.history_ready && store.chat.revert.is_none()
            && store.chat.transcript.as_ref().is_some_and(|t| t.session == session && t.messages.is_empty());
        if with_store(|store| wanted(store)) != Some(true) { return false; }
        let Some(messages) = model::preview::decode(&bytes).filter(|messages| !messages.is_empty()) else { return false };
        with_store(|store| {
            store.chat.paging.preview_ids = messages.iter().map(|message| message.id().to_owned()).collect();
            store.chat.paging.preview_shown = false;
            if let Some(transcript) = store.chat.transcript.as_mut() { transcript.merge(messages); }
        });
        Drain { changed_from: Some(0), ..Drain::default() }.publish();
        true
    }

    /// A frame with the rows of `seed_cached_history` is out, so the server's history may take their place.
    pub fn cached_history_shown(session: String, _cx: &mut ModuleCx) {
        with_store(|store| store.preview_shown(&session));
    }

    /// Reads the end of a session likely to be opened next, so that opening it shows its history at once.
    /// Does nothing for one already held. Settles when the read is over, whatever became of it.
    pub async fn read_ahead(session: String) {
        #[cfg(target_arch = "wasm32")]
        let reading = read_page::announced(newest_page_url(&session), read_ahead::read(session));
        #[cfg(not(target_arch = "wasm32"))]
        let reading = read_ahead::read(session);
        let _ = connection::bound_shared(reading).await;
    }

    /// The newest history page of `session` as the server sent it, if it was read a moment ago or is
    /// under way: then this waits for that page, and for nothing after it.
    /// Given once, and only in a page: elsewhere the readers ask the server.
    pub async fn take_history_page(session: String) -> Option<String> {
        #[cfg(target_arch = "wasm32")]
        return read_page::arriving(&newest_page_url(&session)?).await;
        #[cfg(not(target_arch = "wasm32"))]
        return { drop(session); None };
    }

    /// A page of `session` that was read or asked for before now is not given any more.
    pub fn forget_history_page(session: String, _cx: &mut ModuleCx) {
        #[cfg(target_arch = "wasm32")]
        if let Some(url) = newest_page_url(&session) { read_page::forget(&url); }
        #[cfg(not(target_arch = "wasm32"))]
        drop(session);
    }

    /// Prepends one older page to the open session. Duplicate clicks and
    /// requests for a session that has already been left do nothing.
    pub async fn load_older(session: String) -> Result<(), String> {
        connection::bound(load_older_history(session)).await?
    }

    /// [`Self::load_older`] for the side session (`followSide`).
    pub async fn load_older_side(in_panel: bool, session: String) -> Result<(), String> {
        load_older_side_history(Place::of(in_panel), session).await
    }

    /// The side session's loaded window, as [`Self::open_session`]'s transcript
    /// reports the open one's.
    pub fn side_history(in_panel: bool, _cx: &mut ModuleCx) -> Signal<OpenTranscript> {
        side_history(Place::of(in_panel))
    }

    /// Follows session `id` beside the open one: reads its latest messages
    /// and applies its events, for the side store (`Transcript.openSide`).
    /// Following another replaces it; the open session is untouched.
    pub fn follow_side(in_panel: bool, id: String, _cx: &mut ModuleCx) {
        follow_side(Place::of(in_panel), id);
    }

    /// Stops following the side session and empties its store.
    pub fn close_side(in_panel: bool, _cx: &mut ModuleCx) {
        let place = Place::of(in_panel);
        with_store(|store| store.select_side_history(place, None));
        history_cache::schedule_expiry();
        permissions::refresh(permissions::Slot::Side(place), true);
        crate::transcript::store::close_in(crate::transcript::store::Slot::Side(place));
        publish_side_history(place);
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
        window_global()
    }

    /// Pending permission requests and active replies for the open session.
    pub fn permissions(_cx: &mut ModuleCx) -> Signal<permissions::PermissionAsks> {
        window_global()
    }

    /// Pending permission requests and active replies for the side session
    /// (`followSide`).
    pub fn side_permissions(in_panel: bool, _cx: &mut ModuleCx) -> Signal<permissions::PermissionAsks> {
        permissions::asks(permissions::Slot::Side(Place::of(in_panel)))
    }

    /// Bumped when a form of the side session appears or settles (and on
    /// follow and reconnect): the panel reads the fork's forms again then.
    pub fn side_forms(in_panel: bool, _cx: &mut ModuleCx) -> Signal<u32> {
        side_forms(Place::of(in_panel))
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
        let server = with_store(|store| store.server.clone()).ok_or("not connected")?;
        let model = choices::model_ref(model, variant)?;
        let directory = match session_folder(&session) {
            Some(directory) => directory,
            None if attachments::need_folder(&attachments) => read_session_folder(&server, &session).await?,
            None => String::new(),
        };
        let server = naming_folder(server, &directory);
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
        hub_write(in_session_folder(server, &session), "POST", format!("/api/session/{}/interrupt", encode(&session)), None).await.map(|_| ())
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
        let (server, project) = with_store(|store| (store.server.clone(), store.chat.project.clone())).ok_or("not connected")?;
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
        let number = connection::current();
        let here = || if connection::is_current(number) { Ok(()) } else { Err(switch::MOVED.to_owned()) };
        let files = attachments::files(&server, &directory, attachments).await?;
        here()?;
        let prompt = opencode_kit::prompt::Prompt { text, files, agent: agent.filter(|a| !a.is_empty()), model, ..Default::default() };
        let made = start_session(naming_folder(server, &directory), directory.clone(), metadata, prompt).await?;
        let id = made.id.to_string();
        // The session is on the server left behind; its id means nothing on this one.
        here()?;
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
        let (server, project) = with_store(|store| (store.server.clone(), store.chat.project.clone())).ok_or("not connected")?;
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
        if let Some(text) = store.chat.texts.get(id) {
            return *text;
        }
        let initial = store.chat.transcript.as_ref()
            .and_then(|t| t.messages.iter().find(|m| m.id() == id))
            .map(|message| SharedString::from(rows::text(message)))
            .unwrap_or_default();
        let owner = store.chat.text_owner.get_or_insert_with(Owner::detached);
        let made = owner.run(|| signal(initial));
        store.chat.texts.insert(id.to_owned(), made);
        made
    }).unwrap_or_else(|| signal(SharedString::default()))
}

fn connect_to(server: Option<String>, project: Option<String>, token: Option<String>, sidecar: bool) {
    if with_store(|_| ()).is_some() {
        return;
    }
    let server = server.or_else(|| std::env::var(SERVER_ENV).ok()).unwrap_or_default();
    let project = project.or_else(|| std::env::var(PROJECT_ENV).ok()).unwrap_or_default();
    if server.is_empty() {
        update_status(|status| *status = Status { state: "idle".into(), error: format!("no server: set {SERVER_ENV}"), ..Status::default() });
        return;
    }
    #[cfg(target_arch = "wasm32")]
    leaving::watch();
    let client = if sidecar {
        match sidecar_client(&server) {
            Ok(client) => client,
            Err(error) => {
                update_status(|status| *status = Status { state: "connecting".into(), server: server.clone(), project: project.clone(), error: error.into() });
                return;
            }
        }
    } else {
        match token.as_deref().map(str::trim).filter(|token| !token.is_empty()) {
            Some(token) => Server::new(&server).with_authorization(&format!("Bearer {token}")),
            None => Server::new(&server),
        }
    };
    // With the windows opened before there was a connection.
    let base = client.base.clone();
    let number = connect_client(client, project, &connection::windows());
    if sidecar { switch::started(number, "local", &base); }
}

/// Connects `windows` to `client`'s server. What each of them had of its server before goes first,
/// and that connection ends when no other window is on it.
fn connect_client(client: Server, project: String, windows: &[u32]) -> u64 {
    let number = connection::begin();
    batch(|| {
        for window in windows {
            leave_server(*window, number);
        }
    });
    connection::run_for(number, || open_connection(client, project));
    number
}

/// Shows `window` the server of connection `number`, which another window is on.
fn join_connection(window: u32, number: u64) {
    batch(|| {
        leave_server(window, number);
        app_window::run_for(window, || {
            take_over::<Status>();
            with_store(|_| ());
            workspace::take_over_all();
            take_over::<machines::MachineFeed>();
            list_sessions();
        });
    });
    // What this window saw of its last server's machines may be numbered higher than all it got.
    connection::run_for(number, machines::read_global);
}

fn open_connection(client: Server, project: String) {
    let server = client.base.clone();
    update_status(|status| *status = Status { state: "connecting".into(), server: server.clone(), project: project.clone(), error: String::new() });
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
    let (_requests, _writes, inbox) = opencode_kit::client::connect(while_connected(client.clone()), wake);
    STORE.with_borrow_mut(|store| *store = Some(Store::new(client.clone(), project)));
    each_window(list_sessions);
    receive(inbox, notify);
    connection::spawn_shared(control_sync::follow(client));
}

/// Applies what a server sends for as long as its connection lasts.
fn receive(inbox: Receiver<Incoming>, notify: Arc<Notify>) {
    connection::spawn_shared(pump(inbox, notify));
}

/// `client` for the threads that outlive a switch: it sends nothing once the connection of now ended.
fn while_connected(client: Server) -> Server {
    client.while_open(connection::lasting())
}

/// Empties what `window` had of its server and moves it to connection `number`. The connection it
/// left ends when no other window is on it.
fn leave_server(window: u32, number: u64) {
    crate::routes::close_window(window);
    app_window::run_for(window, || {
        if let Some(owner) = with_store(|store| store.leave().text_owner).flatten() {
            nsh_core::element::after_render(move || owner.dispose());
        }
        crate::transcript::store::forget_window();
        live::forget_retry_body();
        sessions().set(Sessions::default());
        window_global::<OpenTranscript>().set(OpenTranscript::default());
        window_global::<unread_history::UnreadHistory>().set(Default::default());
        window_global::<TranscriptState>().set(TranscriptState::default());
        window_global::<inbox::InboxPrompts>().set(inbox::InboxPrompts::default());
        for slot in permissions::Slot::ALL {
            permissions::asks(slot).set(permissions::PermissionAsks::default());
        }
        Place::ALL.into_iter().for_each(bump_side_forms);
    });
    let empty = connection::put(window, number);
    app_window::run_for(window, || {
        workspace::forget_window();
        machines::forget_window();
    });
    if let Some(empty) = empty {
        end_connection(empty);
    }
}

/// Ends a connection no window is on, with all that was read from its server.
fn end_connection(number: u64) {
    #[cfg(not(target_arch = "wasm32"))]
    crate::dev_tunnel::close_all(number);
    connection::end(number);
    switch::connection_ended(number);
    let mut gone = connection::run_for(number, || with_store(|store| store.message_ids())).unwrap_or_default();
    STORE.forget(number);
    workspace::forget_connection(number);
    machines::forget_connection(number);
    // The kit and the views keep these for the whole app, by message.
    let mut last = true;
    STORE.each(|store| {
        if let Some(store) = store {
            last = false;
            for id in store.message_ids() {
                gone.remove(&id);
            }
        }
    });
    model::forget_messages(&|id| last || gone.contains(id));
    if last {
        crate::transcript::store::forget_missed();
    }
}

/// The app's own server at `origin`, with the bearer bound to that origin.
pub(crate) fn own_server(origin: &str) -> Result<Server, &'static str> {
    sidecar_client(origin)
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
        let shown = store.uncreated.remove(&id) && store.chat.transcript.as_ref().is_some_and(|t| t.session == id);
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
    session_folders_listed();
    list_sessions();
}

/// Writes [`OpenTranscript`] when it changes: a global notifies on every
/// write, and each notice reaches every TSX reader.
fn set_open_transcript(next: OpenTranscript) {
    let open = window_global::<OpenTranscript>();
    if open.with_untracked(|open| *open != next) {
        open.set(next);
    }
}

fn publish_open_transcript() {
    unread_history::publish();
    if let Some(Some(open)) = with_store(|store| {
        let session = store.chat.transcript.as_ref()?.session.clone();
        let authoritative = store.chat.history_ready && store.chat.revert_checked;
        let cache_only = !store.chat.paging.preview_ids.is_empty();
        Some(OpenTranscript {
            session,
            loaded: authoritative || cache_only,
            cache_only,
            failed: !authoritative && store.chat.paging.failure.is_some(),
            missing: store.chat.paging.failure.as_ref().is_some_and(|error| error.missing),
            has_older: authoritative && store.chat.paging.older_cursor.is_some() && store.chat.revert_reload.is_none(),
            loading_older: store.chat.paging.loading_older,
        })
    }) {
        set_open_transcript(open);
    }
}

/// The workspace sidebar also knows sessions outside the selected data project's list.
fn remember_history_directory(id: &str) {
    if let Some(directory) = workspace::loaded_session_directory(id).filter(|directory| !directory.is_empty()) {
        with_store(|store| store.directories.insert(id.to_owned(), directory));
    }
}

/// The folder `session` runs in, if anything says so: its row in the lists, which follows a move, or what
/// it was registered with. Never the window's project, which may belong to another machine.
fn session_folder(session: &str) -> Option<String> {
    workspace::loaded_session_directory(session)
        .or_else(|| with_store(|store| store.directories.get(session).cloned()).flatten())
        .filter(|directory| !directory.is_empty())
}

/// `server` with `directory` named on each request, as React's client does (`directoryHeaders`).
/// OpenChamber finds an isolated space only by the folder; without it the host answers.
fn naming_folder(server: Server, directory: &str) -> Server {
    if directory.is_empty() { return server; }
    let mut headers: Vec<_> = server.request_headers().iter()
        .filter(|(name, _)| !name.eq_ignore_ascii_case(FOLDER_HEADER)).cloned().collect();
    headers.push((FOLDER_HEADER.to_owned(), encode(&opencode_directory(directory))));
    server.with_request_headers(headers)
}

const FOLDER_HEADER: &str = "x-opencode-directory";

/// `server` for requests about `session`. An unknown folder stays unnamed: a wrong one would keep the
/// server from finding the session's machine by its id.
fn in_session_folder(server: Server, session: &str) -> Server {
    let directory = session_folder(session).unwrap_or_default();
    naming_folder(server, &directory)
}

/// The folder the server says `session` runs in, for one that nothing here knows.
async fn read_session_folder(server: &Server, session: &str) -> Result<String, String> {
    let answer = hub_get(server, &format!("/api/session/{}", encode(session))).await?;
    answer.pointer("/data/location/directory").and_then(Value::as_str).map(str::to_owned)
        .ok_or_else(|| "the server names no folder for this session".into())
}

/// Reads the open and the side session again when it was not found and its folder became known, or changed, since.
fn read_where_it_runs() {
    read_open_where_it_runs();
    Place::ALL.into_iter().for_each(read_side_where_it_runs);
}

fn read_side_where_it_runs(place: Place) {
    let Some((session, asked)) = with_store(|store| {
        let side = store.chat.side(place).filter(|side| side.missing)?;
        Some((side.transcript.session.clone(), side.asked_folder.clone()))
    }).flatten() else { return };
    let folder = session_folder(&session);
    if folder.is_none() || folder == asked { return; }
    reread_side(place);
    refresh_side_requests(place);
}

/// Reads again what the side session waits on.
fn refresh_side_requests(place: Place) {
    permissions::refresh(permissions::Slot::Side(place), false);
    bump_side_forms(place);
}

fn read_open_where_it_runs() {
    let Some((session, asked)) = with_store(|store| {
        let missing = store.chat.paging.failure.as_ref().is_some_and(|error| error.missing);
        let session = store.chat.transcript.as_ref()?.session.clone();
        missing.then(|| (session, store.chat.paging.asked_folder.clone()))
    }).flatten() else { return };
    let folder = session_folder(&session);
    if folder.is_none() || folder == asked { return; }
    reread_open_session();
    refresh_open_revert(false);
    permissions::refresh(permissions::Slot::Open, false);
    inbox::refresh(false);
}

/// The session lists of this server changed, for every window on it.
fn session_folders_listed() {
    each_window(read_where_it_runs);
}

/// Publishes retained history in the same turn as the session selection.
fn open(id: String) {
    remember_history_directory(&id);
    let selected = with_store(|store| {
        let switched = store.chat.transcript.as_ref().is_none_or(|t| t.session != id);
        let mut warm = store.select_main_history(id.clone());
        if store.uncreated.contains(&id) {
            store.chat.history_ready = true;
            store.chat.revert_checked = true;
            warm = true;
        }
        let previous_texts = if switched {
            store.chat.texts.clear();
            store.chat.text_owner.take()
        } else {
            None
        };
        let read = needs_read(warm && store.chat.revert_checked, &store.chat.paging.coverage)
            || store.chat.paging.revert_pending || store.chat.revert_reload.is_some();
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
        window_global::<TranscriptState>().set(TranscriptState { session: id, rows: Vec::new(), loaded: false });
        (false, false)
    };
    if read {
        reread_open_session();
        refresh_open_revert(warm);
    }
    permissions::refresh(permissions::Slot::Open, true);
    inbox::refresh(true);
}

/// Follows `id` in `place` and refreshes its latest messages.
fn follow_side(place: Place, id: String) {
    if id.is_empty() {
        return;
    }
    remember_history_directory(&id);
    let read = with_store(|store| {
        let already_followed = store.chat.side(place).is_some_and(|side| side.transcript.session == id);
        store.select_side_history(place, Some(id));
        // The panel's explicit refetch calls followSide again for the same ID.
        already_followed || store.chat.side(place).is_some_and(|side| needs_read(side.history_ready, &side.coverage))
    });
    history_cache::schedule_expiry();
    live::mirror_side(place, 0, false);
    unread_history::publish();
    if read == Some(true) {
        reread_side(place);
    } else {
        refresh_side_revert(place);
    }
    permissions::refresh(permissions::Slot::Side(place), true);
    bump_side_forms(place);
}

/// What TSX reads of a side session.
#[derive(Clone, Copy)]
struct SideSignals {
    history: Signal<OpenTranscript>,
    forms: Signal<u32>,
}

impl SideSignals {
    fn new() -> Self {
        Self { history: signal(OpenTranscript::default()), forms: signal(0_u32) }
    }
}

thread_local! {
    static SIDE_SIGNALS: [SideSignals; Place::ALL.len()] = Owner::detached().run(|| Place::ALL.map(|_| SideSignals::new()));
}

fn side_signals(place: Place) -> SideSignals {
    app_window::own(|| SIDE_SIGNALS.with(|all| *all), || app_window::owned(|| Place::ALL.map(|_| SideSignals::new())))[place as usize]
}

fn side_history(place: Place) -> Signal<OpenTranscript> {
    side_signals(place).history
}

fn publish_side_history(place: Place) {
    let next = with_store(|store| store.chat.side(place).map(|side| OpenTranscript {
        session: side.transcript.session.clone(),
        loaded: side.history_ready,
        has_older: side.history_ready && side.older_cursor.is_some() && side.reload.is_none(),
        loading_older: side.loading_older,
        ..OpenTranscript::default()
    })).flatten().unwrap_or_default();
    let history = side_history(place);
    if history.with_untracked(|history| *history != next) {
        history.set(next);
    }
}

fn side_forms(place: Place) -> Signal<u32> {
    side_signals(place).forms
}

fn bump_side_forms(place: Place) {
    side_forms(place).update(|revision| *revision = revision.wrapping_add(1));
}

/// The session a form event is about: `form.created` carries the form, `form.settled` its ids.
fn form_session(data: &Value) -> Option<&str> {
    data["sessionID"].as_str().or_else(|| data.pointer("/form/sessionID").and_then(Value::as_str))
}

/// Read through the same page path on both platforms. The Kit request
/// worker's side answer carries only a session ID: it cannot distinguish
/// A → B → A or close → reopen while a request for A is still in flight.
fn refresh_side_revert(place: Place) {
    let Some((server, session, visit, revision)) = with_store(|store| {
        let visit = &mut store.chat.sides[place as usize];
        let side = visit.side.as_mut()?;
        side.revert_revision += 1;
        Some((store.server.clone(), side.transcript.session.clone(), visit.revision, side.revert_revision))
    }).flatten() else { return };
    let server = in_session_folder(server, &session);
    connection::spawn(async move {
        let path = format!("/api/session/{}", encode(&session));
        let Ok(value) = hub_get(&server, &path).await else { return };
        let info = value.get("data").unwrap_or(&value);
        if info["id"].as_str() != Some(session.as_str()) { return; }
        let marker = info.pointer("/revert/messageID").or_else(|| info.pointer("/revert/messageId"))
            .and_then(Value::as_str).filter(|id| !id.is_empty()).map(str::to_owned);
        let changed = with_store(|store| {
            let now = &mut store.chat.sides[place as usize];
            if now.revision != visit { return false; }
            let Some(side) = now.side.as_mut().filter(|side| side.revert_revision == revision) else { return false };
            if side.revert == marker { return false; }
            side.revert = marker;
            true
        });
        if changed == Some(true) { live::mirror_side(place, 0, false); }
    });
}

fn reread_side(place: Place) {
    unread_history::publish();
    refresh_side_revert(place);
    let Some((server, id, revision, ticket, plan)) = with_store(|store| {
        let visit = &mut store.chat.sides[place as usize];
        let side = visit.side.as_ref()?;
        let id = side.transcript.session.clone();
        let plan = ReadPlan::new(&side.transcript, side.history_ready, &side.coverage, side.streamed.epoch());
        visit.requested += 1;
        Some((store.server.clone(), id, visit.revision, visit.requested, plan))
    }).flatten() else { return };
    let folder = session_folder(&id);
    let server = naming_folder(server, folder.as_deref().unwrap_or_default());
    with_store(|store| if let Some(side) = store.chat.side_mut(place) {
        side.missing = false;
        side.asked_folder = folder;
    });
    connection::spawn(async move {
        let result = history_tail::read_window(server, &id, &plan, || {
            with_store(|store| {
                let visit = &store.chat.sides[place as usize];
                visit.revision == revision && visit.requested == ticket
            }) == Some(true)
        }).await;
        let applied = with_store(|store| store.apply_side_window(place, &id, revision, ticket, plan, result));
        match applied {
            Some(Ok(true)) => live::mirror_side(place, 0, false),
            Some(Err(error)) => {
                with_store(|store| if let Some(side) = store.chat.side_mut(place) { side.missing = error.missing; });
                fail(error);
                read_side_where_it_runs(place);
            }
            _ => {}
        }
        unread_history::publish();
        if with_store(|store| store.chat.side_mut(place).is_some_and(|side| side.streamed.take_reread())) == Some(true) { reread_side(place); }
    });
}

const TAIL_PAGE_SIZE: usize = 100;
const OLDER_PAGE_SIZE: usize = 100;

/// The address of a session's newest page, by which `read_page` knows it.
#[cfg(target_arch = "wasm32")]
fn newest_page_url(session: &str) -> Option<String> {
    let base = with_store(|store| store.server.base.clone())?;
    Some(format!("{base}{}", history_path(session, None)))
}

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
    server: Server, session: &str, cursor: &str, is_current: impl Fn() -> bool,
) -> Result<model::WireMessagePage, PageError> {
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
        if store.chat.transcript.as_ref()?.session != session
            || !store.chat.history_ready || !store.chat.revert_checked
            || store.chat.revert_reload.is_some() || store.chat.paging.loading_older
        {
            return None;
        }
        let cursor = store.chat.paging.older_cursor.clone()?;
        store.chat.paging.loading_older = true;
        Some((store.server.clone(), store.chat.history_revision, cursor))
    }).flatten() else { return Ok(()) };

    publish_open_transcript();
    let server = in_session_folder(server, &session);
    let result = read_aligned_older_history(server, &session, &cursor, || {
        with_store(|store| store.is_open_history(&session, revision)).unwrap_or(false)
    }).await;
    let Some(result) = with_store(|store| {
        if !store.is_open_history(&session, revision) {
            store.release_detached_page(&session, result.as_ref().ok());
            return None;
        }
        store.chat.paging.loading_older = false;
        Some(result.map_err(String::from).and_then(|page| store.prepend_history(page, &cursor)))
    }).flatten() else { return Ok(()) };
    if matches!(result, Ok(true)) {
        Drain { changed_from: Some(0), prepended: true, ..Drain::default() }.publish();
    } else {
        publish_open_transcript();
    }
    result.map(|_| ())
}

/// [`load_older_history`] for the side session in `place`.
async fn load_older_side_history(place: Place, session: String) -> Result<(), String> {
    let Some((server, visit, window, cursor)) = with_store(|store| {
        let visit = &mut store.chat.sides[place as usize];
        let side = visit.side.as_mut()?;
        if side.transcript.session != session || !side.history_ready || side.reload.is_some() || side.loading_older {
            return None;
        }
        let cursor = side.older_cursor.clone()?;
        side.loading_older = true;
        Some((store.server.clone(), visit.revision, side.window_revision, cursor))
    }).flatten() else { return Ok(()) };

    publish_side_history(place);
    let server = in_session_folder(server, &session);
    let result = read_aligned_older_history(server, &session, &cursor, || {
        with_store(|store| store.is_side_window(place, visit, window)).unwrap_or(false)
    }).await;
    let Some(result) = with_store(|store| store.apply_older_side_page(place, &session, visit, window, &cursor, result)).flatten() else {
        return Ok(());
    };
    if result == Ok(true) {
        live::mirror_side(place, 0, true);
    } else {
        publish_side_history(place);
    }
    result.map(|_| ())
}

/// Puts an older page in front of `transcript`, without what it already holds
/// and what a revert dropped: whether anything came, and the cursor after it.
fn prepend_page(
    transcript: &mut KitTranscript, discarded: &HashSet<String>, page: model::WireMessagePage, cursor: &str,
) -> Result<(bool, Option<String>), String> {
    let next = older_cursor(&page, OLDER_PAGE_SIZE);
    if next.as_deref() == Some(cursor) {
        return Err("Session history pagination made no progress".into());
    }
    let current: HashSet<&str> = transcript.messages.iter().map(Message::id).collect();
    let older = page.messages.into_iter()
        .filter(|message| !current.contains(message.id()) && !discarded.contains(message.id()))
        .collect();
    let mut prefix = KitTranscript::default();
    prefix.merge(older);
    let changed = !prefix.messages.is_empty();
    transcript.messages.splice(..0, prefix.messages);
    Ok((changed, next))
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
            None => server.create_session(&opencode_directory(&directory)).map_err(|e| e.to_string())?,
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
    status().update(|s| s.error = error.into());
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
        if store.chat.project == project {
            return false;
        }
        store.chat.project = project.clone();
        store.chat.project_revision += 1;
        true
    });
    if changed != Some(true) {
        return false;
    }
    batch(|| {
        status().update(|status| status.project = project);
        sessions().set(Sessions::default());
    });
    true
}

/// Reads the project's sessions again, at most one read at a time.
fn list_sessions() {
    let Some((server, project, revision)) = with_store(|store| {
        if store.chat.listing {
            store.chat.relist = true;
            return None;
        }
        store.chat.listing = true;
        Some((store.server.clone(), store.chat.project.clone(), store.chat.project_revision))
    })
    .flatten() else {
        return;
    };
    let started = workspace::read_mark();
    connection::spawn(async move {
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
        store.chat.listing = false;
        (store.chat.project_revision == revision, std::mem::take(&mut store.chat.relist))
    }) else {
        return false;
    };
    if !current {
        return again;
    }
    match read {
        Ok(list) => {
            with_store(|store| {
                store.titles.extend(list.iter().map(|info| (info.id.to_string(), info.title.to_string())));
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
            let sessions = sessions();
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
        fork: None,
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
        let mut drained = Received::default();
        let disconnected = loop {
            match inbox.try_recv() {
                Ok(Incoming::Event { ty, data }) if stale_boundary(&mut newest, &ty, &data) => {}
                Ok(incoming) => drained.take(incoming),
                Err(std::sync::mpsc::TryRecvError::Empty) => break false,
                Err(std::sync::mpsc::TryRecvError::Disconnected) => break true,
            }
        };
        for (window, mut chat) in std::mem::take(&mut drained.chats) {
            drained.deltas = drained.deltas.max(chat.deltas);
            app_window::run_for(window, || {
                chat.publish();
                if chat.recover_open { reread_open_session(); }
                for place in Place::ALL {
                    if chat.sides[place as usize].recover { reread_side(place); }
                }
            });
        }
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
            update_status(|s| s.state = "down".into());
            return;
        }
        if drained.recover {
            each_window(recover_after_gap);
        }
        if drained.relist {
            each_window(list_sessions);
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
    with_store(|store| store.mark_parked_gap(None));
    each_window(|| {
        with_store(|store| {
            store.mark_main_gap();
            for side in store.chat.sides.iter_mut().filter_map(|visit| visit.side.as_mut()) { side.mark_gap(); }
        });
    });
}

fn recover_after_gap() {
    reread_open_session();
    refresh_open_revert(true);
    permissions::refresh(permissions::Slot::Open, false);
    inbox::refresh(false);
    for place in Place::ALL {
        reread_side(place);
        refresh_side_requests(place);
    }
}

/// What one drain of the inbox changed.
#[derive(Default)]
struct Received {
    /// The chat of each window, by its id; filled at the first event.
    chats: Vec<(u32, Drain)>,
    /// Text deltas applied.
    deltas: u32,
    /// The session list needs reading again.
    relist: bool,
    recover: bool,
    session_directories: BTreeSet<String>,
    session_events: workspace::SessionEvents,
}

/// What it changed in one window's chat.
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
    recover_open: bool,
    /// The same for the side session of each [`Place`].
    sides: [SideDrain; Place::ALL.len()],
}

#[derive(Default)]
struct SideDrain {
    changed_from: Option<usize>,
    recover: bool,
}

/// The folders of a machine or a space whose stream missed events.
fn gapped_scope(ty: &str, data: &Value) -> Option<String> {
    let (kind, field, state) = match ty {
        "openchamber:node-stream" => ("node", "nodeId", &data["state"]),
        "openchamber:space-stream" => ("space", "spaceId", &data["status"]),
        _ => return None,
    };
    if state != "gap" && !(state == "connected" && data["wasReady"] == true) {
        return None;
    }
    data[field].as_str().filter(|id| !id.is_empty()).map(|id| format!("/{kind}s/{id}"))
}

impl Store {
    fn is_in_scope(&self, session: &str, prefix: &str) -> bool {
        let path = self.directories.get(session).unwrap_or(&self.chat.project);
        path.strip_prefix(prefix).is_some_and(|rest| rest.is_empty() || rest.starts_with('/') || rest == "@settings")
    }
}

impl Received {
    /// Runs `f` for the chat of each window.
    fn each_chat(&mut self, mut f: impl FnMut(&mut Drain)) {
        if self.chats.is_empty() {
            self.chats = connection::windows().into_iter().map(|window| (window, Drain::default())).collect();
        }
        for (window, chat) in &mut self.chats {
            app_window::run_for(*window, || f(chat));
        }
    }

    fn take(&mut self, incoming: Incoming) {
        match incoming {
            Incoming::Opened | Incoming::Reconnected => {
                update_status(|s| {
                    s.state = "open".into();
                    s.error.clear();
                });
                machines::read_global();
                if matches!(incoming, Incoming::Reconnected) {
                    mark_stream_gap();
                    self.recover = true;
                    self.relist = true;
                } else {
                    // Histories read before the first handshake missed what happened until now.
                    with_store(|store| store.mark_parked_gap(None));
                    self.each_chat(|chat| {
                        let (open, sides) = with_store(Store::stream_opened).unwrap_or_default();
                        chat.recover_open |= open;
                        for (side, running) in chat.sides.iter_mut().zip(sides) { side.recover |= running; }
                    });
                }
            }
            // Everything missed arrives as events, so the text a reply shows keeps growing.
            #[cfg(target_arch = "wasm32")]
            Incoming::Replayed => {
                permissions::refresh(permissions::Slot::Open, false);
                inbox::refresh(false);
                if with_store(|store| store.chat.paging.coverage.is_stale()) == Some(true) { reread_open_session(); }
                for place in Place::ALL {
                    refresh_side_requests(place);
                    let stale = with_store(|store| store.chat.side(place).is_some_and(|side| side.coverage.is_stale())) == Some(true);
                    if stale { reread_side(place); } else { refresh_side_revert(place); }
                }
                update_status(|s| {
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
                update_status(|s| {
                    s.state = "down".into();
                    s.error = e.to_string();
                });
            }
            Incoming::Failed(e) => update_status(|s| s.error = e.to_string()),
            Incoming::Event { ty, data } => self.event(&ty, &data),
            _ => {}
        }
    }

    fn event(&mut self, ty: &str, data: &Value) {
        if let Some(prefix) = gapped_scope(ty, data) {
            with_store(|store| {
                let parked: Vec<_> = store.directories.keys().filter(|id| store.is_in_scope(id, &prefix)).cloned().collect();
                for id in parked { store.mark_parked_gap(Some(&id)); }
            });
        }
        machines::event(ty, data);
        self.session_events.take(ty, data);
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
        if let Some(id) = data["sessionID"].as_str() {
            if KitTranscript::may_apply(ty) || matches!(ty,
                "session.execution.started" | "session.inbox.delivered" | "session.revert.staged" | "session.revert.cleared")
            {
                with_store(|store| store.mark_parked_gap(Some(id)));
            }
            if matches!(ty, "session.deleted" | "session.revert.committed") {
                with_store(|store| store.invalidate_parked_history(id));
            }
        }
        self.each_chat(|chat| chat.event(ty, data));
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
}

fn places_of(session: &str) -> Vec<Place> {
    with_store(|store| store.chat.places_of(session).collect()).unwrap_or_default()
}

impl Drain {
    fn event(&mut self, ty: &str, data: &Value) {
        if let Some(prefix) = gapped_scope(ty, data) {
            let (open, sides) = with_store(|store| {
                let open = store.chat.transcript.as_ref().is_some_and(|t| store.is_in_scope(&t.session, &prefix));
                if open { store.mark_main_gap(); }
                let sides: Vec<Place> = Place::ALL.into_iter()
                    .filter(|&place| store.chat.side(place).is_some_and(|side| store.is_in_scope(&side.transcript.session, &prefix)))
                    .collect();
                for &place in &sides {
                    if let Some(side) = store.chat.side_mut(place) { side.mark_gap(); }
                }
                (open, sides)
            }).unwrap_or_default();
            if open {
                reread_open_session();
                refresh_open_revert(true);
                permissions::refresh(permissions::Slot::Open, false);
                inbox::refresh(false);
            }
            for place in sides {
                reread_side(place);
                refresh_side_requests(place);
            }
        }
        permissions::event(ty, data);
        inbox::event(ty, data);
        if ty.starts_with("form.") && let Some(session) = form_session(data) {
            places_of(session).into_iter().for_each(bump_side_forms);
        }
        if matches!(ty, "session.execution.started" | "session.inbox.delivered")
            && data["sessionID"].as_str().is_some_and(|id| with_store(|store| store.chat.transcript.as_ref().is_some_and(|t| t.session == id)) == Some(true))
        {
            reread_open_session();
        }
        if matches!(ty, "session.revert.staged" | "session.revert.cleared" | "session.revert.committed") {
            for place in Place::ALL {
                if with_store(|store| store.apply_side_revert(place, ty, data)) == Some(true) {
                    let side = &mut self.sides[place as usize];
                    side.changed_from = Some(0);
                    side.recover |= ty == "session.revert.committed";
                }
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
            if ty == "session.retry.scheduled" { live::note_retry_body(data); }
            let (at, reread) = with_store(|store| {
                let Some(t) = store.chat.transcript.as_mut() else { return (None, false) };
                if ["assistantMessageID", "messageID"].into_iter().any(|key| data[key].as_str().is_some_and(|id| store.chat.discarded_messages.contains(id) || store.chat.revert_reload.as_ref().is_some_and(|ids| ids.contains(id)))) {
                    return (None, false);
                }
                let (at, reread) = store.chat.paging.streamed.follow(t, &mut store.chat.gapped, store.chat.history_ready, ty, data);
                (at, reread && admit_materialization_read(&mut store.chat.paging.missing_part_read_at, ty, Instant::now()))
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
            for place in Place::ALL {
                let (at, reread) = with_store(|store| {
                    let Some(side) = store.chat.side_mut(place) else { return (None, false) };
                    if ["assistantMessageID", "messageID"].into_iter().any(|key| data[key].as_str().is_some_and(|id| side.discarded.contains(id) || side.reload.as_ref().is_some_and(|ids| ids.contains(id)))) {
                        return (None, false);
                    }
                    let (at, reread) = side.streamed.follow(&mut side.transcript, &mut side.gapped, side.history_ready, ty, data);
                    (at, reread && admit_materialization_read(&mut side.missing_part_read_at, ty, Instant::now()))
                })
                .unwrap_or((None, false));
                let side = &mut self.sides[place as usize];
                side.recover |= reread;
                if let Some(at) = at {
                    side.changed_from = Some(side.changed_from.map_or(at, |from| from.min(at)));
                }
            }
        }
        if matches!(ty, "session.execution.started" | "session.inbox.delivered") && let Some(session) = data["sessionID"].as_str() {
            places_of(session).into_iter().for_each(reread_side);
        }
    }

    /// Writes what changed since the last write: the rows TSX reads when
    /// their structure changed, and the text of every changed message.
    fn publish(&mut self) {
        for place in Place::ALL {
            if let Some(from) = self.sides[place as usize].changed_from.take() {
                live::mirror_side(place, from, false);
            }
        }
        let Some(from) = self.changed_from.take() else { return };
        let Some((session, from, rows, texts, loaded)) = with_store(|store| {
            let t = store.chat.transcript.as_ref()?;
            let end = visible_end(&t.messages, store.chat.revert.as_deref(), store.chat.revert_cut.as_deref());
            let (from, rows) = rows::project_suffix(&t.messages[..end], from.min(end));
            let texts: Vec<(Signal<SharedString>, String)> = t.messages[from..]
                .iter()
                .filter_map(|m| store.chat.texts.get(m.id()).map(|s| (*s, rows::text(m))))
                .collect();
            Some((t.session.clone(), from, rows, texts, store.chat.history_ready && store.chat.revert_checked))
        })
        .flatten() else {
            return;
        };
        batch(|| {
            // A global notifies on every write: write the rows only when
            // they differ, so a token that changes no row reaches no TSX.
            let state = window_global::<TranscriptState>();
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
        self.chat.history_revision == revision && self.chat.transcript.as_ref().is_some_and(|t| t.session == session)
    }

    fn main_read_plan(&self) -> Option<ReadPlan> {
        Some(ReadPlan::new(self.chat.transcript.as_ref()?, self.chat.history_ready, &self.chat.paging.coverage, self.chat.paging.streamed.epoch()))
    }

    fn preview_shown(&mut self, session: &str) {
        if self.chat.transcript.as_ref().is_some_and(|open| open.session == session) { self.chat.paging.preview_shown = true; }
    }

    fn preview_awaits_frame(&self) -> bool {
        !self.chat.paging.preview_ids.is_empty() && !self.chat.paging.preview_shown
    }

    fn drop_persisted_preview(&mut self) -> bool {
        let cached = std::mem::take(&mut self.chat.paging.preview_ids);
        if cached.is_empty() { return false; }
        if let Some(transcript) = self.chat.transcript.as_mut() {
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
        if (self.chat.history_ready && self.chat.paging.tail_requested > ticket) || self.chat.paging.tail_applied >= ticket {
            return Ok(false);
        }
        let mut window = result.inspect_err(|error| self.chat.paging.failure = Some(error.clone()))?;
        self.chat.paging.failure = None;
        self.drop_persisted_preview();
        if let Some(transcript) = self.chat.transcript.as_mut() {
            self.chat.paging.streamed.land(transcript, &mut self.chat.gapped, self.chat.history_ready, plan.stream, &mut window.messages);
        }
        self.chat.paging.tail_applied = ticket;
        if self.chat.revert_reload.is_some() {
            self.chat.paging.older_cursor = window.cursor;
            let reconciled = self.reconcile_committed_history(session, revision, window.messages);
            if reconciled {
                self.chat.paging.coverage = Coverage::Fresh;
            }
            Ok(reconciled)
        } else {
            self.commit_open_window(plan, window);
            Ok(true)
        }
    }

    fn apply_side_revert(&mut self, place: Place, ty: &str, data: &Value) -> bool {
        let visit = &mut self.chat.sides[place as usize];
        let Some(side) = visit.side.as_mut().filter(|side| data["sessionID"].as_str() == Some(side.transcript.session.as_str())) else { return false };
        match ty {
            "session.revert.staged" => {
                let Some(marker) = data.pointer("/revert/messageID").and_then(Value::as_str) else { return false };
                side.revert = Some(marker.to_owned());
            }
            "session.revert.cleared" => side.revert = None,
            "session.revert.committed" => {
                let Some(to) = data["to"].as_str() else { return false };
                visit.revision += 1;
                side.loading_older = false;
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
        let Some(transcript) = self.chat.transcript.as_mut() else { return };
        let (cursor, dropped) = plan.commit(transcript, &mut self.chat.gapped, &self.chat.discarded_messages, window);
        if let CursorUpdate::Replace(cursor) = cursor {
            self.chat.paging.older_cursor = cursor;
            if self.chat.history_ready {
                // An older request started at the previous cursor must not prepend
                // a disconnected window after the fresh tail replaces coverage.
                self.chat.history_revision += 1;
                self.chat.paging.loading_older = false;
            }
        }
        self.chat.history_ready = true;
        self.chat.paging.coverage = Coverage::Fresh;
        self.release_user_extras(dropped);
    }

    fn apply_side_window(
        &mut self,
        place: Place,
        session: &str,
        revision: u64,
        ticket: u64,
        plan: ReadPlan,
        result: Result<Window, PageError>,
    ) -> Result<bool, PageError> {
        let visit = &mut self.chat.sides[place as usize];
        if visit.revision != revision {
            self.release_detached_messages(session, result.as_ref().ok().map(|window| window.messages.as_slice()));
            return Ok(false);
        }
        let Some(side) = visit.side.as_mut().filter(|side| side.transcript.session == session) else {
            return Ok(false);
        };
        if visit.requested > ticket || side.tail_applied >= ticket {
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
        let (cursor, dropped) = plan.commit(&mut side.transcript, &mut side.gapped, &side.discarded, window);
        if let CursorUpdate::Replace(cursor) = cursor {
            side.older_cursor = cursor;
            side.window_revision += 1;
            side.loading_older = false;
        }
        side.history_ready = true;
        side.coverage = Coverage::Fresh;
        self.release_user_extras(dropped);
        Ok(true)
    }

    fn is_side_window(&self, place: Place, visit: u64, window: u64) -> bool {
        self.chat.sides[place as usize].revision == visit && self.chat.side(place).is_some_and(|side| side.window_revision == window)
    }

    /// Applies an older page to the side window it was asked for; `None` when that window is gone.
    fn apply_older_side_page(
        &mut self, place: Place, session: &str, visit: u64, window: u64, cursor: &str, result: Result<model::WireMessagePage, PageError>,
    ) -> Option<Result<bool, String>> {
        if !self.is_side_window(place, visit, window) {
            self.release_detached_page(session, result.as_ref().ok());
            return None;
        }
        let side = self.chat.side_mut(place)?;
        side.loading_older = false;
        Some(result.map_err(String::from).and_then(|page| {
            let (changed, next) = prepend_page(&mut side.transcript, &side.discarded, page, cursor)?;
            side.older_cursor = next;
            Ok(changed)
        }))
    }

    #[cfg(test)]
    fn apply_open_tail(&mut self, session: &str, revision: u64, ticket: u64, result: Result<model::WireMessagePage, PageError>) -> Result<bool, PageError> {
        let plan = self.main_read_plan().unwrap();
        self.apply_open_window(session, revision, ticket, plan, result.map(Window::from_tail))
    }

    #[cfg(test)]
    fn apply_side_history(&mut self, place: Place, session: &str, revision: u64, ticket: u64, result: Result<model::WireMessagePage, PageError>) -> Result<bool, PageError> {
        let side = self.chat.side(place).unwrap();
        let plan = ReadPlan::new(&side.transcript, side.history_ready, &side.coverage, side.streamed.epoch());
        self.apply_side_window(place, session, revision, ticket, plan, result.map(Window::from_tail))
    }

    fn prepend_history(&mut self, page: model::WireMessagePage, cursor: &str) -> Result<bool, String> {
        let Some(transcript) = self.chat.transcript.as_mut() else { return Ok(false) };
        let cut = self.chat.revert.as_deref().and_then(|marker| projected_revert_cut(&page, marker));
        let (prepended, next) = prepend_page(transcript, &self.chat.discarded_messages, page, cursor)?;
        let changed = prepended || cut.is_some();
        if cut.is_some() {
            self.chat.revert_cut = cut;
        }
        self.chat.paging.older_cursor = next;
        Ok(changed)
    }

    #[cfg(test)]
    fn merge_tail(&mut self, page: model::WireMessagePage) {
        if let Some(plan) = self.main_read_plan() {
            self.commit_open_window(plan, Window::from_tail(page));
        }
    }

    fn apply_revert(&mut self, ty: &str, data: &Value) -> bool {
        let Some(transcript) = self.chat.transcript.as_mut() else { return false };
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
                let cut = self.chat.revert_cut.as_deref().filter(|_| self.chat.revert.as_deref() == Some(to));
                if let Some(at) = revert_index(&transcript.messages, to, cut) {
                    self.chat.discarded_messages.extend(transcript.messages[at..].iter().map(|message| message.id().to_owned()));
                    self.chat.discarded_messages.insert(to.to_owned());
                    if transcript.apply_from(ty, data, now_ms()).is_none() {
                        transcript.messages.truncate(at);
                    }
                    self.chat.gapped = None;
                    if at == 0 && self.chat.paging.older_cursor.is_some() {
                        // The server cursor may name the deleted boundary.
                        self.chat.revert_reload.get_or_insert_with(HashSet::new);
                    }
                } else {
                    self.chat.revert_reload.get_or_insert_with(HashSet::new)
                        .extend(transcript.messages.iter().map(|message| message.id().to_owned()));
                    if self.chat.revert.as_deref() == Some(to) {
                        transcript.messages.clear();
                        self.chat.gapped = None;
                    }
                }
                if self.chat.revert_reload.is_some() {
                    self.chat.history_revision += 1;
                    self.chat.paging.loading_older = false;
                }
                None
            }
            _ => None,
        };
        self.chat.revert_revision += 1;
        self.chat.revert_checked = true;
        self.chat.paging.revert_pending = false;
        if self.chat.revert != next {
            self.chat.revert_cut = None;
        }
        self.chat.revert = next;
        true
    }

    fn reconcile_committed_history(&mut self, session: &str, revision: u64, messages: Vec<Message>) -> bool {
        if self.chat.history_revision != revision {
            return false;
        }
        let Some(transcript) = self.chat.transcript.as_mut().filter(|t| t.session == session) else { return false };
        let Some(mut obsolete) = self.chat.revert_reload.take() else { return false };
        for message in &messages {
            obsolete.remove(message.id());
        }
        self.chat.discarded_messages.extend(obsolete);
        transcript.messages.retain(|message| !self.chat.discarded_messages.contains(message.id()));
        transcript.merge(messages);
        self.chat.history_ready = true;
        self.chat.gapped = None;
        true
    }
}

fn refresh_open_revert(reconnected: bool) {
    let Some((server, session, revision, previous)) = with_store(|store| {
        let session = store.chat.transcript.as_ref()?.session.clone();
        if store.uncreated.contains(&session) { return None; }
        store.chat.revert_revision += 1;
        store.chat.paging.revert_pending = true;
        Some((store.server.clone(), session, store.chat.revert_revision, store.chat.revert.clone()))
    }).flatten() else { return };
    let server = in_session_folder(server, &session);
    connection::spawn(async move {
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
            if store.chat.revert_revision != revision {
                if let Ok((_, _, page)) = &fetched {
                    store.release_detached_page(&session, page.as_ref());
                }
                return false;
            }
            let Some(transcript) = store.chat.transcript.as_mut().filter(|t| t.session == session) else { return false };
            let was_checked = std::mem::replace(&mut store.chat.revert_checked, true);
            let Ok((Some(id), marker, page)) = fetched else { return !was_checked };
            if id != session {
                return !was_checked;
            }
            store.chat.paging.revert_pending = false;
            let cut = page.as_ref().zip(marker.as_deref()).and_then(|(page, id)| projected_revert_cut(page, id))
                .or_else(|| (marker.is_some() && marker == store.chat.revert).then(|| store.chat.revert_cut.clone()).flatten());
            let changed = !was_checked || store.chat.revert != marker || store.chat.revert_cut != cut;
            if let Some(page) = page.filter(|_| marker.is_none() && store.chat.revert.is_some()) {
                let fresh: HashSet<&str> = page.messages.iter().map(Message::id).collect();
                let end = visible_end(&transcript.messages, store.chat.revert.as_deref(), store.chat.revert_cut.as_deref());
                store.chat.discarded_messages.extend(transcript.messages[end..].iter().filter(|msg| !fresh.contains(msg.id())).map(|msg| msg.id().to_owned()));
                transcript.messages.clear();
                store.chat.history_revision += 1;
                store.chat.paging.loading_older = false;
                store.chat.paging.older_cursor = older_cursor(&page, TAIL_PAGE_SIZE);
                store.chat.history_ready = true;
                transcript.merge(page.messages);
                store.chat.gapped = None;
                store.chat.paging.coverage = Coverage::Fresh;
            }
            store.chat.revert = marker;
            store.chat.revert_cut = cut;
            changed
        }).unwrap_or(false);
        if changed {
            Drain { changed_from: Some(0), ..Drain::default() }.publish();
        }
    });
}

#[cfg(test)]
mod session_folder_tests;

#[cfg(test)]
mod tests {
    use super::connection::Here as _;
    use super::history_page::PageError;
    use super::{
        Chat, Drain, Instant, KitTranscript, OLDER_PAGE_SIZE, OpenTranscript, STORE, Server, Store, TAIL_PAGE_SIZE, form_session, history_path, projected_revert_cut, revert_index, rows,
        set_open_transcript, visible_end, with_store,
    };
    use crate::app_window::{self, window_global};
    use super::Place;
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
        store.chat.listing = true;
        let first_revision = store.chat.project_revision;
        STORE.with_borrow_mut(|slot| *slot = Some(store));

        assert!(super::select_list_project("/other".into()));
        super::list_sessions();
        assert!(super::select_list_project("/p".into()));
        super::list_sessions();
        assert!(super::finish_project_sessions(first_revision, Default::default(), Ok(vec![])));
        assert!(!global::<super::Sessions>().get_untracked().loaded);

        let current_revision = with_store(|store| store.chat.project_revision).unwrap();
        assert!(!super::finish_project_sessions(current_revision, Default::default(), Ok(vec![])));
        assert!(global::<super::Sessions>().get_untracked().loaded);
        STORE.with_borrow_mut(|slot| *slot = None);
    }

    #[test]
    fn a_servers_history_waits_for_a_frame_only_while_saved_rows_have_had_none() {
        let mut store = store_with_open("open");
        assert!(!store.preview_awaits_frame(), "without saved rows there is nothing to wait for");
        store.chat.paging.preview_ids.insert("saved".into());
        store.preview_shown("left");
        assert!(store.preview_awaits_frame(), "another chat's frame shows none of these rows");
        store.preview_shown("open");
        assert!(!store.preview_awaits_frame());
        store.chat.paging.preview_shown = false;
        store.drop_persisted_preview();
        assert!(!store.preview_awaits_frame());
    }

    #[test]
    fn announced_metadata_reaches_the_project_list_and_outlives_an_older_read() {
        let runtime = nsh_core::element::Runtime::default();
        let _entered = runtime.enter();
        STORE.with_borrow_mut(|slot| *slot = Some(store_with_open("open")));
        let read = |mode: &str| {
            super::parse_project_sessions(json!({ "data": [{
                "id": "open", "title": "Open", "location": { "directory": "/p" },
                "time": { "created": 1, "updated": 1 }, "metadata": { "permissions": { "mode": mode } },
            }] }))
        };
        let shown = || global::<super::Sessions>().get_untracked().items[0].metadata.clone().unwrap();
        let revision = with_store(|store| store.chat.project_revision).unwrap();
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
        STORE.with_borrow_mut(|slot| *slot = None);
    }

    #[test]
    fn the_open_transcript_notifies_only_when_its_summary_changes() {
        let runtime = nsh_core::element::Runtime::default();
        let _entered = runtime.enter();
        let open = window_global::<OpenTranscript>();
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
            chat: Chat {
                transcript: Some(KitTranscript {
                    session: "open".into(),
                    messages: vec![user("kept"), user("discarded")],
                    ..KitTranscript::default()
                }),
                revert: Some(if matching { "missing-marker" } else { "other-marker" }.into()),
                history_ready: true,
                revert_checked: true,
                history_revision: 1,
                ..Chat::default()
            },
            ..Store::new(Server::anonymous("http://127.0.0.1:1"), String::new())
        };
        assert!(store.apply_revert("session.revert.committed", &json!({"sessionID": "open", "to": "missing-marker"})));
        let transcript = store.chat.transcript.as_mut().unwrap();
        assert_eq!(transcript.messages.iter().map(Message::id).collect::<Vec<_>>(), if matching { vec![] } else { vec!["kept", "discarded"] });
        transcript.messages.push(user("new-streaming-message"));

        assert!(!store.reconcile_committed_history("open", 0, vec![]));
        assert!(store.reconcile_committed_history("open", 2, vec![user("kept")]));
        let transcript = store.chat.transcript.as_ref().unwrap();
        assert_eq!(transcript.messages.iter().map(Message::id).collect::<Vec<_>>(), ["kept", "new-streaming-message"]);
        assert!(store.chat.discarded_messages.contains("discarded"));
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
            chat: Chat {
                transcript: Some(KitTranscript { session: session.into(), ..KitTranscript::default() }),
                history_ready: true,
                revert_checked: true,
                ..Chat::default()
            },
            ..Store::new(Server::anonymous("http://127.0.0.1:1"), "/p".into())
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
        store.chat.paging.older_cursor = Some("next".into());
        store.chat.paging.loading_older = true;
        store.chat.revert = Some("tail".into());
        store.chat.discarded_messages.insert("rolled_back".into());
        let before = store.chat.history_revision;
        let revert_before = store.chat.revert_revision;
        assert!(!store.select_main_history("b".into()));
        assert!(store.select_main_history("a".into()));

        assert!(store.chat.history_ready && store.chat.revert_checked);
        assert_eq!(store.chat.paging.older_cursor.as_deref(), Some("next"));
        assert!(!store.chat.paging.loading_older);
        assert_eq!(store.chat.revert.as_deref(), Some("tail"));
        assert!(store.chat.discarded_messages.contains("rolled_back"));
        assert!(store.chat.revert_revision > revert_before);
        assert!(!store.is_open_history("a", before));
        assert_eq!(store.apply_open_tail("a", before, 9, Ok(user_page("stale"))), Ok(false));
        assert_eq!(store.apply_open_tail("a", before, 10, Err(PageError::other("stale error"))), Ok(false));
        let current = store.chat.history_revision;
        assert!(store.apply_open_tail("a", current, 1, Err(PageError::other("offline"))).is_err());
        let mut tail = user_page("tail");
        tail.stubs = vec![MessageStub { id: "tail".into(), kind: MessageStubKind::Prompt, created: 0 }; TAIL_PAGE_SIZE];
        tail.next_cursor = Some("fresh".into());
        assert_eq!(store.apply_open_tail("a", current, 2, Ok(tail)), Ok(true));
        assert_eq!(store.apply_open_tail("a", current, 1, Ok(user_page("out_of_order"))), Ok(false));
        let messages = &store.chat.transcript.as_ref().unwrap().messages;
        assert_eq!(messages.iter().map(Message::id).collect::<Vec<_>>(), ["older", "tail"]);
        assert_eq!(store.chat.paging.older_cursor.as_deref(), Some("next"));
    }

    #[test]
    fn ready_history_skips_a_read_until_its_parked_session_misses_an_event() {
        let mut store = store_with_open("a");
        store.merge_tail(user_page("old"));
        assert!(!store.select_main_history("b".into()));
        store.mark_parked_gap(Some("unrelated"));
        assert!(store.select_main_history("a".into()));
        assert!(!super::needs_read(store.chat.history_ready, &store.chat.paging.coverage));

        assert!(!store.select_main_history("b".into()));
        store.mark_parked_gap(Some("a"));
        assert!(store.select_main_history("a".into()));
        assert!(super::needs_read(store.chat.history_ready, &store.chat.paging.coverage));
        assert!(matches!(&store.chat.paging.coverage, super::Coverage::Gap(Some(id)) if id == "old"));
        assert_eq!(store.chat.transcript.as_ref().unwrap().messages[0].id(), "old");
        let revision = store.chat.history_revision;
        assert!(store.apply_open_tail("a", revision, 1, Err(PageError::other("offline"))).is_err());
        assert!(super::needs_read(store.chat.history_ready, &store.chat.paging.coverage));
    }

    #[test]
    fn a_history_is_unread_until_its_page_lands_and_again_after_a_missed_event() {
        let unread = super::unread_history::of;
        let mut store = store_with_open("a");
        store.merge_tail(user_page("old"));
        store.chat.revert_checked = true;
        assert!(!unread(&store).open);
        store.select_main_history("b".into());
        assert!(unread(&store).open);
        store.mark_parked_gap(Some("a"));
        store.select_main_history("a".into());
        assert!(unread(&store).open);
        let revision = store.chat.history_revision;
        assert!(store.apply_open_tail("a", revision, 1, Err(PageError::other("offline"))).is_err());
        assert!(unread(&store).open);
        assert_eq!(store.apply_open_tail("a", revision, 2, Ok(user_page("new"))), Ok(true));
        assert!(!unread(&store).open);

        assert!(!unread(&store).side_panel);
        store.select_side_history(Place::Panel, Some("fork".into()));
        assert!(unread(&store).side_panel);
        let side = store.chat.sides[Place::Panel as usize].revision;
        assert_eq!(store.apply_side_history(Place::Panel, "fork", side, 1, Ok(user_page("prompt"))), Ok(true));
        assert!(!unread(&store).side_panel);
    }

    #[test]
    fn the_side_panel_and_btw_follow_their_own_sessions_and_one_closes_without_the_other() {
        let mut store = store_with_open("open");
        let first = |store: &Store, place: Place| store.chat.side(place).map(|side| (side.transcript.session.clone(), side.transcript.messages.len()));
        for (place, id) in [(Place::Panel, "review"), (Place::Btw, "fork")] {
            store.select_side_history(place, Some(id.into()));
            let revision = store.chat.sides[place as usize].revision;
            assert_eq!(store.apply_side_history(place, id, revision, 1, Ok(user_page(id))), Ok(true));
        }
        assert_eq!(first(&store, Place::Panel), Some(("review".into(), 1)));
        assert_eq!(first(&store, Place::Btw), Some(("fork".into(), 1)));
        assert_eq!(store.chat.places_of("review").collect::<Vec<_>>(), [Place::Panel]);

        store.select_side_history(Place::Btw, None);
        assert_eq!(first(&store, Place::Btw), None);
        assert_eq!(first(&store, Place::Panel), Some(("review".into(), 1)));
    }

    #[test]
    fn a_fork_handed_to_the_side_panel_shows_its_history_there_before_btw_lets_go() {
        let mut store = store_with_open("open");
        store.select_side_history(Place::Btw, Some("fork".into()));
        let revision = store.chat.sides[Place::Btw as usize].revision;
        assert_eq!(store.apply_side_history(Place::Btw, "fork", revision, 1, Ok(user_page("prompt"))), Ok(true));

        store.select_side_history(Place::Panel, Some("fork".into()));
        assert_eq!(store.chat.places_of("fork").collect::<Vec<_>>(), Place::ALL);
        assert_eq!(store.chat.side(Place::Panel).unwrap().transcript.messages.len(), 1);
        store.select_side_history(Place::Btw, None);
        assert_eq!(store.chat.side(Place::Panel).unwrap().transcript.messages.len(), 1);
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
        assert_eq!(store.chat.transcript.as_ref().unwrap().messages[0].id(), "quiet");
        assert!(!super::needs_read(store.chat.history_ready, &store.chat.paging.coverage));
        assert!(store.select_main_history("busy".into()));
        assert!(super::needs_read(store.chat.history_ready, &store.chat.paging.coverage));
    }

    #[test]
    fn a_text_before_a_running_tool_has_ended_in_a_chat_read_ahead() {
        let running = json!({"type": "tool", "id": "call_quiet", "name": "read", "time": {"created": 1}, "state": {"status": "running", "input": {}}});
        for (id, tool, ends) in [("working", Some(running), true), ("writing", None, false)] {
            let mut store = store_with_open("open");
            store.reading_ahead.insert(id.into(), false);
            let content: Vec<_> = [json!({"type": "text", "text": "Reading the notes."})].into_iter().chain(tool).collect();
            let step = json!({"id": "msg_running", "type": "assistant", "time": {"created": 1}, "content": content});
            let page = WireMessagePage { messages: vec![super::model::parse_message(&step).unwrap()], ..WireMessagePage::default() };
            assert!(!store.finish_read_ahead(id, super::read_ahead::plan(id), Ok(super::Window::from_tail(page)), Ok(false)));
            assert!(store.select_main_history(id.into()));
            assert!(!super::needs_read(store.chat.history_ready, &store.chat.paging.coverage), "nothing reads it again");
            let Message::Assistant(step) = &store.chat.transcript.as_ref().unwrap().messages[0] else { panic!("no step") };
            let super::model::Part::Text { text, completed } = &step.parts[0] else { panic!("no text") };
            assert_eq!((text.as_str(), completed.get().is_some()), ("Reading the notes.", ends), "{id}");
        }
    }

    #[test]
    fn a_history_read_ahead_shows_in_a_session_opened_meanwhile_but_never_replaces_what_it_read() {
        let mut store = store_with_open("before");
        store.reading_ahead.insert("open".into(), false);
        assert!(!store.select_main_history("open".into()));
        assert!(finish_reading_ahead(&mut store, "open", false));
        assert!(store.chat.history_ready && store.chat.revert_checked);
        assert!(super::needs_read(store.chat.history_ready, &store.chat.paging.coverage));

        store.merge_tail(user_page("own read"));
        store.reading_ahead.insert("open".into(), false);
        assert!(!finish_reading_ahead(&mut store, "open", false));
        assert!(store.chat.transcript.as_ref().unwrap().messages.iter().any(|message| message.id() == "own read"));

        store.reading_ahead.insert("reverted meanwhile".into(), false);
        assert!(!store.select_main_history("reverted meanwhile".into()));
        store.mark_parked_gap(Some("reverted meanwhile"));
        assert!(!finish_reading_ahead(&mut store, "reverted meanwhile", false));
        assert!(!store.chat.history_ready && !store.chat.revert_checked);
    }

    #[test]
    fn a_history_read_ahead_never_takes_the_place_of_a_chat_that_was_open() {
        let mut store = store_with_open("first");
        for next in 0..18 {
            store.select_main_history(format!("left_{next}"));
            store.merge_tail(user_page("tail"));
            store.chat.revert_checked = true;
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
        store.mark_parked_gap(None);
        store.stream_opened();
        assert!(store.select_main_history("early".into()));
        assert!(super::needs_read(store.chat.history_ready, &store.chat.paging.coverage));
    }

    #[test]
    fn unjoined_fresh_tail_replaces_the_old_cursor_and_rejects_an_older_read() {
        let mut store = store_with_open("open");
        store.merge_tail(user_page("old"));
        store.chat.paging.older_cursor = Some("old cursor".into());
        store.chat.paging.loading_older = true;
        let revision = store.chat.history_revision;
        let plan = store.main_read_plan().unwrap();
        store.prepend_history(user_page("arrived via older"), "old cursor").unwrap();
        let transcript = store.chat.transcript.as_mut().unwrap();
        transcript.messages.push(Message::User { id: "live arrival".into(), text: String::new() });
        let mut tail = user_page("new");
        tail.stubs = vec![MessageStub { id: "new".into(), kind: MessageStubKind::Prompt, created: 0 }; TAIL_PAGE_SIZE];
        tail.next_cursor = Some("new cursor".into());
        assert_eq!(store.apply_open_window("open", revision, 1, plan, Ok(super::Window::from_tail(tail))), Ok(true));
        assert_eq!(store.chat.paging.older_cursor.as_deref(), Some("new cursor"));
        assert!(!store.chat.paging.loading_older);
        assert!(!store.is_open_history("open", revision));
        let messages = &store.chat.transcript.as_ref().unwrap().messages;
        assert_eq!(messages.iter().map(Message::id).collect::<Vec<_>>(), ["new", "live arrival"]);
    }

    #[test]
    fn evicted_history_drops_kit_extras_and_late_tail_cannot_restore_it() {
        let mut store = store_with_open("evicted_session");
        let old_revision = store.chat.history_revision;
        let id = "msg_history_cache_eviction_test";
        super::model::set_user_created(id, 1);
        store.merge_tail(user_page(id));
        for next in 0..=20 {
            assert!(!store.select_main_history(format!("session_{next}")));
            store.merge_tail(WireMessagePage::default());
            store.chat.revert_checked = true;
        }
        assert_eq!(super::model::user_created(id), None);
        assert!(!store.select_main_history("evicted_session".into()));
        assert_eq!(store.apply_open_tail("evicted_session", old_revision, 1, Ok(user_page(id))), Ok(false));
        assert!(store.chat.transcript.as_ref().unwrap().messages.is_empty());
    }

    #[test]
    fn side_close_and_return_restore_history_and_reject_the_old_visit() {
        let mut store = store_with_open("main");
        store.select_side_history(Place::Panel, Some("fork".into()));
        let before = store.chat.sides[Place::Panel as usize].revision;
        assert_eq!(store.apply_side_history(Place::Panel, "fork", before, 1, Ok(user_page("fork_prompt"))), Ok(true));
        store.select_side_history(Place::Panel, None);
        store.select_side_history(Place::Panel, Some("fork".into()));
        assert_eq!(store.apply_side_history(Place::Panel, "fork", before, 9, Ok(user_page("stale"))), Ok(false));
        assert_eq!(store.apply_side_history(Place::Panel, "fork", before, 10, Err(PageError::other("stale"))), Ok(false));
        let current = store.chat.sides[Place::Panel as usize].revision;
        assert_eq!(store.apply_side_history(Place::Panel, "fork", current, 11, Ok(user_page("fork_prompt"))), Ok(true));
        assert_eq!(store.apply_side_history(Place::Panel, "fork", current, 10, Ok(user_page("older request"))), Ok(false));
        let side = store.chat.side(Place::Panel).unwrap();
        assert!(side.history_ready);
        assert_eq!(side.transcript.messages.iter().map(Message::id).collect::<Vec<_>>(), ["fork_prompt"]);
        assert_eq!(store.chat.transcript.as_ref().unwrap().session, "main");
    }

    #[test]
    fn older_side_pages_prepend_to_the_window_they_were_asked_for() {
        let page = |records, cursor: &str, ids: &[&str]| WireMessagePage {
            messages: ids.iter().map(|&id| Message::User { id: id.into(), text: String::new() }).collect(),
            stubs: vec![MessageStub { id: String::new(), kind: MessageStubKind::Other, created: 0 }; records],
            next_cursor: Some(cursor.into()),
        };
        let ids = |store: &Store| store.chat.side(Place::Panel).unwrap().transcript.messages.iter().map(|m| m.id().to_owned()).collect::<Vec<_>>();
        let mut store = store_with_open("main");
        store.select_side_history(Place::Panel, Some("side".into()));
        let visit = store.chat.sides[Place::Panel as usize].revision;
        store.apply_side_history(Place::Panel, "side", visit, 1, Ok(page(TAIL_PAGE_SIZE, "first", &["tail"]))).unwrap();
        assert_eq!(store.chat.side(Place::Panel).unwrap().older_cursor.as_deref(), Some("first"));
        let window = store.chat.side(Place::Panel).unwrap().window_revision;
        let older = page(OLDER_PAGE_SIZE, "second", &["old", "tail"]);
        assert_eq!(store.apply_older_side_page(Place::Panel, "side", visit, window, "first", Ok(older)), Some(Ok(true)));
        assert_eq!(ids(&store), ["old", "tail"]);

        store.apply_side_history(Place::Panel, "side", visit, 2, Ok(page(TAIL_PAGE_SIZE, "refresh", &["tail", "new"]))).unwrap();
        assert_eq!(store.chat.side(Place::Panel).unwrap().older_cursor.as_deref(), Some("second"), "a joined tail keeps the older cursor");

        store.select_side_history(Place::Panel, None);
        store.select_side_history(Place::Panel, Some("side".into()));
        assert_eq!(store.chat.side(Place::Panel).unwrap().older_cursor.as_deref(), Some("second"), "the cursor is parked with the session");
        let late = page(1, "", &["late"]);
        assert_eq!(store.apply_older_side_page(Place::Panel, "side", visit, window, "second", Ok(late)), None);
        assert_eq!(ids(&store), ["old", "tail", "new"]);
        assert!(store.chat.transcript.as_ref().unwrap().messages.is_empty(), "the open session is untouched");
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
        store.select_side_history(Place::Panel, Some("side".into()));
        let revision = store.chat.sides[Place::Panel as usize].revision;
        assert_eq!(store.apply_side_history(Place::Panel, "side", revision, 1, Ok(user_page("side_a"))), Ok(true));
        assert_eq!(store.apply_side_history(Place::Panel, "side", revision, 2, Ok(user_page("side_b"))), Ok(true));
        assert!(store.apply_side_revert(Place::Panel, "session.revert.committed", &json!({"sessionID":"side", "to":"side_b"})));
        assert_eq!(store.apply_side_history(Place::Panel, "side", revision, 3, Ok(user_page("side_b"))), Ok(false));
        assert!(store.chat.side(Place::Panel).unwrap().discarded.contains("side_b"));
        assert!(!store.chat.side(Place::Panel).unwrap().transcript.contains_id("side_b"));
        assert!(store.chat.transcript.as_ref().unwrap().contains_id("main_prompt"));
    }

    #[test]
    fn an_answer_streaming_into_an_empty_chat_is_not_a_history_read() {
        let mut core = nsh_core::Core::new(nsh_core::ApproxTextEngine, nsh_core::Size::default());
        let mut registry = Registry::new();
        registry.setup(|| {
            STORE.with_borrow_mut(|store| *store = Some(store_with_open("open")));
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
    fn two_windows_follow_their_own_chats_over_one_stream() {
        let mut core = nsh_core::Core::new(nsh_core::ApproxTextEngine, nsh_core::Size::default());
        let mut registry = Registry::new();
        registry.setup(check_two_windows);
        core.set_components(registry);
    }

    fn check_two_windows() {
        STORE.with_borrow_mut(|store| *store = Some(store_with_open("first")));
        let second = |f: &dyn Fn()| app_window::run_for(2, f);
        second(&|| {
            with_store(|store| {
                store.select_main_history("second".into());
                store.merge_tail(user_page("asked"));
                store.chat.revert_checked = true;
            });
        });

        let mut received = super::Received::default();
        for session in ["first", "second", "second"] {
            received.event("session.step.started", &json!({"sessionID": session, "assistantMessageID": format!("answer in {session}")}));
        }
        for (window, mut chat) in std::mem::take(&mut received.chats) {
            app_window::run_for(window, || chat.publish());
        }
        let ids = || with_store(|store| store.chat.transcript.as_ref().unwrap().messages.iter().map(|m| m.id().to_owned()).collect::<Vec<_>>()).unwrap();
        assert_eq!(ids(), ["answer in first"]);
        second(&|| assert_eq!(ids(), ["asked", "answer in second"]));
        assert_eq!(window_global::<OpenTranscript>().get_untracked().session, "first");
        second(&|| assert_eq!(window_global::<OpenTranscript>().get_untracked().session, "second"));

        // The chat another window shows opens with what that one has.
        assert_eq!(with_store(|store| store.select_main_history("second".into())), Some(true));
        assert_eq!(ids(), ["asked", "answer in second"]);
        second(&|| assert_eq!(ids(), ["asked", "answer in second"]));

        // Each window lists its own project; a new one starts on the first one's.
        second(&|| {
            assert_eq!(super::status().get_untracked().project, "");
            assert!(super::select_list_project("/other".into()));
            assert_eq!(super::status().get_untracked().project, "/other");
        });
        assert_eq!(with_store(|store| store.chat.project.clone()).as_deref(), Some(""));
        super::update_status(|status| status.state = "open".into());
        second(&|| assert_eq!(super::status().get_untracked().state, "open"));
        assert_eq!((super::status().get_untracked().state.as_str(), super::status().get_untracked().project.as_str()), ("open", ""));

        with_store(|store| store.select_main_history("first".into()));
        super::window_closed(2);
        assert_eq!(with_store(|_| super::connection::windows()), Some(vec![0]));
        // What a closed window still awaits finds nothing open, and leaves nothing behind.
        second(&|| assert_eq!(with_store(|store| store.chat.transcript.is_none()), Some(true)));
        assert_eq!(with_store(|store| (super::connection::windows(), store.holds_history("second"))), Some((vec![0], true)));
        STORE.with_borrow_mut(|store| *store = None);
    }

    /// The thread that reads the old server's stream may still hand over what it had read.
    #[test]
    fn what_the_old_server_still_sends_changes_nothing_after_a_switch() {
        use super::{Incoming, Status, connection, status, update_status};
        thread_local! {
            static SEEN: std::cell::RefCell<Vec<(String, String, usize)>> = const { std::cell::RefCell::new(Vec::new()) };
        }
        fn server(state: &str) {
            let number = connection::begin();
            if let Some(left) = connection::put(0, number) { super::end_connection(left); }
            STORE.with_borrow_mut(|store| *store = Some(store_with_open("open")));
            update_status(|now| *now = Status { state: state.into(), ..Status::default() });
        }
        async fn after_an_event(old: &std::sync::mpsc::Sender<Incoming>, notify: &super::Notify) {
            // After a switch nobody may be left to take them.
            let _ = old.send(Incoming::Event { ty: "session.step.started".into(), data: json!({"sessionID": "open", "assistantMessageID": "of the old one"}) });
            let _ = old.send(Incoming::Failed("of the old one".into()));
            notify.notify_one();
            for _ in 0..8 {
                let mut waited = false;
                std::future::poll_fn(|cx| {
                    if std::mem::replace(&mut waited, true) { return std::task::Poll::Ready(()); }
                    cx.waker().wake_by_ref();
                    std::task::Poll::Pending
                }).await;
            }
            let messages = with_store(|store| store.chat.transcript.as_ref().map_or(0, |transcript| transcript.messages.len())).unwrap();
            let now = status().get_untracked();
            SEEN.with_borrow_mut(|seen| seen.push((now.state, now.error, messages)));
        }
        let mut core = nsh_core::Core::new(nsh_core::ApproxTextEngine, nsh_core::Size::default());
        let mut registry = Registry::new();
        registry.setup(|| {
            nsh_core::prelude::spawn(async {
                server("first");
                let (old, inbox) = std::sync::mpsc::channel();
                let notify = std::sync::Arc::new(super::Notify::new());
                super::receive(inbox, notify.clone());
                after_an_event(&old, &notify).await;
                server("second");
                after_an_event(&old, &notify).await;
            });
        });
        core.set_components(registry);
        core.run_component_tasks();
        assert_eq!(SEEN.take(), [("first".into(), "of the old one".into(), 1), ("second".into(), String::new(), 0)]);
        STORE.with_borrow_mut(|store| *store = None);
    }

    #[test]
    fn leaving_a_server_empties_every_window() {
        let mut core = nsh_core::Core::new(nsh_core::ApproxTextEngine, nsh_core::Size::default());
        let mut registry = Registry::new();
        registry.setup(check_server_switch);
        core.set_components(registry);
    }

    fn check_server_switch() {
        use crate::app_window::run_for;
        use super::{connection, permissions, workspace};
        STORE.with_borrow_mut(|store| *store = None);
        let first = || Server::anonymous("http://127.0.0.1:9").with_authorization("Bearer first");
        super::connect_client(first(), "/first".into(), &[0]);
        let old = connection::current();
        for (window, session) in [(0, "one"), (4, "two")] {
            run_for(window, || {
                super::open(session.into());
                with_store(|store| store.merge_tail(user_page("secret")));
                Drain { changed_from: Some(0), ..Drain::default() }.publish();
                super::sessions().set(super::Sessions { items: vec![Default::default()], loaded: true });
                assert_eq!(window_global::<OpenTranscript>().get_untracked().session, session);
            });
        }
        workspace::fill_for_test();
        assert!(!workspace::is_empty_for_test());
        let note = json!({ "data": [{ "id": "msg_note", "type": "synthetic", "text": "secret", "time": { "created": 1 } }] });
        // The notes are one list for the whole process, and a test beside this one may empty it.
        assert!((0..100).any(|_| {
            opencode_kit::model::parse_wire_page(note.to_string().as_bytes()).unwrap();
            super::model::synthetic_record("msg_note").is_some()
        }));

        // The same address: only the number tells the connections apart.
        super::connect_client(Server::anonymous("http://127.0.0.1:9"), String::new(), &[0, 4]);
        assert!(!connection::is_current(old));
        assert!(workspace::is_empty_for_test());
        assert!(super::model::synthetic_record("msg_note").is_none());
        assert_eq!(with_store(|store| store.server.auth_header().map(str::to_owned)), Some(None));
        for window in [0, 4] {
            run_for(window, || {
                assert_eq!(window_global::<OpenTranscript>().get_untracked(), OpenTranscript::default());
                assert_eq!(super::sessions().get_untracked(), super::Sessions::default());
                assert!(store_of(Slot::Main).borrow().session().is_none());
                assert!(permissions::asks(permissions::Slot::Open).get_untracked().items.is_empty());
                assert_eq!(super::status().get_untracked().project, "");
                assert_eq!(with_store(|store| (store.chat.transcript.is_none(), store.holds_history("one"))), Some((true, false)));
            });
        }
        super::window_closed(4);
        STORE.with_borrow_mut(|store| *store = None);
    }

    #[test]
    fn a_session_started_during_a_switch_reaches_neither_server() {
        let mut core = nsh_core::Core::new(nsh_core::ApproxTextEngine, nsh_core::Size::default());
        let mut registry = Registry::new();
        registry.setup(|| {
            let runtime = tokio::runtime::Builder::new_current_thread().build().unwrap();
            runtime.block_on(check_start_during_a_switch());
        });
        core.set_components(registry);
    }

    async fn check_start_during_a_switch() {
        use std::io::{Read, Write};
        STORE.with_borrow_mut(|store| *store = None);
        // One address for both servers, as with a forwarded port used again.
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let (uploading, upload) = tokio::sync::oneshot::channel::<()>();
        let (switched, go_on) = std::sync::mpsc::channel::<()>();
        let (seen, requests) = std::sync::mpsc::channel::<String>();
        std::thread::spawn(move || {
            let mut uploading = Some(uploading);
            for stream in listener.incoming() {
                let mut stream = stream.unwrap();
                // The whole request: closing on unread bytes resets the connection.
                let mut asked = Vec::new();
                let whole = |asked: &[u8]| {
                    let text = String::from_utf8_lossy(asked).to_lowercase();
                    let Some(end) = text.find("\r\n\r\n") else { return false };
                    let length = text.lines().find_map(|line| line.strip_prefix("content-length:")?.trim().parse::<usize>().ok());
                    text.contains("\r\n0\r\n\r\n") || (!text.contains("transfer-encoding: chunked") && asked.len() >= end + 4 + length.unwrap_or(0))
                };
                while !whole(&asked) {
                    let mut part = [0; 4096];
                    match stream.read(&mut part) {
                        Ok(read) if read > 0 => asked.extend_from_slice(&part[..read]),
                        _ => break,
                    }
                }
                let line = String::from_utf8_lossy(&asked).lines().next().unwrap_or_default().to_owned();
                if line.starts_with("GET /api/event") {
                    continue;
                }
                let writes = line.contains("/fs/write");
                if writes && let Some(uploading) = uploading.take() {
                    let _ = uploading.send(());
                    let _ = go_on.recv();
                }
                let _ = seen.send(line);
                let body = if writes { r#"{"data":{"path":"/tmp/a.zip"}}"# } else { r#"{"paths":{"tmp":"/tmp"},"data":{"id":"ses_new"}}"# };
                let _ = write!(stream, "HTTP/1.1 200 OK\r\nConnection: close\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{body}", body.len());
            }
        });
        super::connect_client(Server::anonymous(&base), "/work".into(), &[0]);
        let file = super::attachments::PromptAttachment { filename: "a.zip".into(), mime: "application/zip".into(), size: 1.0, bytes: vec![1], restored_url: None };
        let mut start = std::pin::pin!(super::Data::start("hi".into(), vec![file], None, None, None, None, None));
        let mut upload = std::pin::pin!(upload);
        std::future::poll_fn(|cx| {
            assert!(start.as_mut().poll(cx).is_pending());
            upload.as_mut().poll(cx).map(|_| ())
        }).await;
        super::connect_client(Server::anonymous(&base), "/work".into(), &[0]);
        switched.send(()).unwrap();
        assert_eq!(start.await, Err(super::switch::MOVED.into()));
        assert!(with_store(|store| store.chat.transcript.is_none()) == Some(true));
        let writes: Vec<String> = requests.try_iter().filter(|line| line.starts_with("POST /api/session")).collect();
        assert!(writes.is_empty(), "{writes:?}");
        STORE.with_borrow_mut(|store| *store = None);
    }

    #[test]
    fn a_window_opened_before_the_connection_follows_it() {
        let mut core = nsh_core::Core::new(nsh_core::ApproxTextEngine, nsh_core::Size::default());
        let mut registry = Registry::new();
        registry.setup(|| {
            STORE.with_borrow_mut(|store| *store = None);
            let state = || app_window::run_for(7, || super::status().get_untracked().state);
            assert_eq!(state(), "");
            super::update_status(|status| status.state = "connecting".into());
            assert_eq!(state(), "connecting");
            super::window_closed(7);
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
        STORE.with_borrow_mut(|store| *store = Some(store_with_open("open")));

        with_store(|store| store.select_side_history(Place::Panel, Some("fork".into())));
        store_of(Slot::Side(Place::Panel)).borrow_mut().open(&SideSource(Place::Panel)).unwrap();
        assert_eq!(store_of(Slot::Side(Place::Panel)).borrow().session().unwrap().id.as_ref(), "fork");

        let mut drain = Drain::default();
        let applied = with_store(|store| store.apply_side_history(Place::Panel, "fork", store.chat.sides[Place::Panel as usize].revision, 1, Ok(WireMessagePage {
            messages: vec![Message::User { id: "msg_q".into(), text: "Why?".into() }],
            ..WireMessagePage::default()
        })));
        assert_eq!(applied, Some(Ok(true)));
        drain.sides[Place::Panel as usize].changed_from = Some(0);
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

        let side = store_of(Slot::Side(Place::Panel)).borrow().messages();
        assert_eq!(side.iter().map(|m| m.id.as_ref()).collect::<Vec<_>>(), ["msg_q", "msg_a"]);
        assert!(store_of(Slot::Side(Place::Panel)).borrow().busy());
        assert!(store_of(Slot::Main).borrow().messages().is_empty());
        let open = with_store(|store| store.chat.transcript.as_ref().unwrap().messages.len()).unwrap();
        assert_eq!(open, 0);

        with_store(|store| store.merge_tail(WireMessagePage {
            messages: vec![Message::User { id: "msg_main".into(), text: "Main".into() }],
            ..WireMessagePage::default()
        }));
        let side = with_store(|store| store.chat.side(Place::Panel).unwrap().transcript.messages.len()).unwrap();
        assert_eq!(side, 2);

        with_store(|store| store.chat.sides[Place::Panel as usize].side = None);
        crate::transcript::store::close_in(Slot::Side(Place::Panel));
        assert!(store_of(Slot::Side(Place::Panel)).borrow().session().is_none());
        STORE.with_borrow_mut(|store| *store = None);
    }

    #[test]
    fn paging_prepends_once_and_preserves_live_messages_and_the_older_cursor_across_tail_refresh() {
        let mut store = store_with_open("open");
        store.chat.history_ready = false;
        let page = |records, cursor: &str, items: &[(&str, &str)]| WireMessagePage {
            messages: items.iter().map(|&(id, text)| Message::User { id: id.into(), text: text.into() }).collect(),
            stubs: vec![MessageStub { id: String::new(), kind: MessageStubKind::Other, created: 0 }; records],
            next_cursor: Some(cursor.into()),
        };
        store.merge_tail(page(TAIL_PAGE_SIZE, "first+/", &[("tail", "first copy")]));
        assert_eq!(history_path("open", store.chat.paging.older_cursor.as_deref()), "/api/session/open/message?limit=100&cursor=first%2B%2F");

        assert!(store.prepend_history(page(OLDER_PAGE_SIZE, "first+/", &[("old", "before")]), "first+/").is_err());
        assert!(store.prepend_history(page(OLDER_PAGE_SIZE, "second", &[("old", "before"), ("tail", "stale copy")]), "first+/").unwrap());
        store.merge_tail(page(TAIL_PAGE_SIZE, "refresh", &[("tail", "fresh copy"), ("tail-2", "new")]));
        assert_eq!(store.chat.paging.older_cursor.as_deref(), Some("second"));

        assert!(store.prepend_history(page(1, "terminal", &[("eldest", "start")]), "second").unwrap());
        assert!(store.chat.paging.older_cursor.is_none(), "a short page is terminal even if it returns a cursor");
        let messages = &store.chat.transcript.as_ref().unwrap().messages;
        assert_eq!(messages.iter().map(Message::id).collect::<Vec<_>>(), ["eldest", "old", "tail", "tail-2"]);
        assert!(matches!(&messages[2], Message::User { text, .. } if text == "fresh copy"));
    }
}
